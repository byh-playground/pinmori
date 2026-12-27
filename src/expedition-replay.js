import { serializeMultiplayerCheckpoint } from '@game/sim';
import { hashBytes, DETERMINISTIC_MATH_VERSION } from './simulation-sdk.js';
import { MULTIPLAYER_PROTOCOL, PINMORI_NETWORK_SETTINGS } from './multiplayer-protocol.js';

// A region is authoritative only over its own confirmed command stream. Single
// player, observers and recovery catch-up never own a recording.
export const SEGMENT_TICKS = 300;
export const SIMULATION = MULTIPLAYER_PROTOCOL + '-math-' + DETERMINISTIC_MATH_VERSION;
export const TICK_RATE = PINMORI_NETWORK_SETTINGS.tickRate;
const encoder = new TextEncoder();
export function checkpointHash(text) {
    return hashBytes(encoder.encode(text));
}

const fields = new Map([
    ['move', ['x', 'y']], ['attack', ['x', 'y', 'targetId', 'targetPart']], ['recall', []],
    ['buildRect', ['buildingType', 'col', 'row', 'w', 'h']],
    ['moveFacility', ['buildingId', 'col', 'row']], ['demolish', ['buildingId']],
    ['expand-village', ['level']], ['repair', []], ['portal', ['to']], ['rebuild', []],
    ['village-jump-aim', ['x', 'y']], ['village-jump', ['heldMs']], ['village-jump-cancel', []],
]);

// Do not retain extension properties, arbitrary strings, display profiles, tickets or resume keys.
export function gameCommand(data, playerId) {
    const keys = fields.get(data.type);
    if (!keys) return null;
    const command = { type: data.type, playerId };
    for (const k of keys) {
        const value = data[k];
        if ((k === 'targetId' || k === 'targetPart') && value == null) continue;
        if (k === 'buildingType' ? typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(value)
            : !Number.isFinite(value)) return null;
        command[k] = value;
    }
    return command;
}

// Server-issued player UUIDs, region IDs and profile labels have no place in
// a replay. Use stable slots within this segment only, including portal travel
// references and region tags on entities which survive a roster change.
function anonymousSlots() {
    const aliases = new Map();
    function slot(id) {
        if (!aliases.has(id)) aliases.set(id, 'seat-' + (aliases.size + 1));
        return aliases.get(id);
    }
    function snapshot(world) {
        for (const p of world.multiplayer.players) slot(p.id);
        return serializeMultiplayerCheckpoint(world, function(key, value) {
            if (key === 'id' && this === world.multiplayer.region) return 'region';
            if (key === 'regionPlayer' || key === 'playerId') return slot(value);
            if (key === 'id' && aliases.has(value)) return aliases.get(value);
            return value;
        });
    }
    return { slot, snapshot };
}

// Called immediately before and after the confirmed simulation step. No compression,
// network, clock reads or awaits are allowed on the simulation's hot path.
export function createRegionRecorder(emit) {
    let current = null;
    function finish(world, reason) {
        const part = current;
        current = null;
        if (!part || !world || world.tick <= part.start) return;
        const final = part.slots.snapshot(world);
        const ticks = world.tick - part.start;
        emit({
            type: 'region-replay',
            id: part.id,
            replay: {
                format: 1, simulationVersion: SIMULATION, math: DETERMINISTIC_MATH_VERSION,
                tickRate: TICK_RATE, start: part.start, ticks,
                initial: part.initial, changes: part.changes, hash: checkpointHash(final),
                reason, truncated: ticks !== SEGMENT_TICKS,
            },
        });
    }
    function before(world, localId, join, leaving, commands) {
        // Server IDs are ephemeral. Stable roster order elects exactly one recorder;
        // a live join never preempts the current owner.
        const first = world.multiplayer.players.find(p => !leaving?.includes(p.id))?.id ?? join?.playerId;
        if (first !== localId) {
            if (current) finish(world, 'handoff');
            return;
        }
        if (!current) {
            const start = world.tick;
            const slots = anonymousSlots();
            const initial = slots.snapshot(world);
            // The single elected writer allocates once. GameKit retries the
            // original batch verbatim, even if a new expedition starts at tick 0.
            const id = crypto.randomUUID();
            current = { id, start, slots, initial, changes: [] };
            emit({ type: 'region-start', id, seed: world.seed });
        }
        if (join || leaving?.length || commands.length) {
            current.changes.push({
                tick: world.tick,
                ...(join ? { join: { playerId: current.slots.slot(join.playerId), faction: join.faction } } : {}),
                ...(leaving?.length ? { leave: leaving.map(current.slots.slot) } : {}),
                ...(commands.length ? { commands: commands.map(c => ({ ...c, playerId: current.slots.slot(c.playerId) })) } : {}),
            });
        }
    }
    // A failed observer must not terminate a live multiplayer session.
    function guarded(fn) {
        return (...args) => {
            try { fn(...args); }
            catch { current = null; console.warn('원정 기록을 준비하지 못했습니다.'); }
        };
    }
    return {
        before: guarded(before),
        after: guarded(world => {
            if (current && world.tick - current.start === SEGMENT_TICKS) finish(world, 'interval');
        }),
        finish: guarded(finish),
    };
}
