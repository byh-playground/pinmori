import { serializeMultiplayerCheckpoint } from '@game/sim';
import { hashBytes, DETERMINISTIC_MATH_VERSION } from './simulation-sdk.js';
import { MULTIPLAYER_PROTOCOL, PINMORI_NETWORK_SETTINGS } from './multiplayer-protocol.js';

// A region is authoritative only over its own confirmed command stream. Single
// player, observers and recovery catch-up never own a recording.
export const SEGMENT_TICKS = 300;
export const SIMULATION = MULTIPLAYER_PROTOCOL + '-math-' + DETERMINISTIC_MATH_VERSION;
export const TICK_RATE = PINMORI_NETWORK_SETTINGS.tickRate;
const encoder = new TextEncoder();


const fields = new Map([
    ['move', ['x', 'y']], ['attack', ['x', 'y', 'targetId', 'targetPart']], ['recall', []],
    ['buildRect', ['buildingType', 'col', 'row', 'w', 'h']],
    ['moveFacility', ['buildingId', 'col', 'row']], ['demolish', ['buildingId']],
    ['expand-village', ['level']], ['repair', []], ['portal', ['to']], ['rebuild', []],
    ['village-jump-aim', ['x', 'y']], ['village-jump', ['heldMs']], ['village-jump-cancel', []],
]);

// Do not retain extension properties, arbitrary strings, display profiles, tickets or resume keys.
export class ReplayEnvelope {
    static checkpointHash(text) {
        return hashBytes(encoder.encode(text));
    }
    static command(data, playerId) {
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
}

// Server-issued player UUIDs, region IDs and profile labels have no place in
// a replay. Use stable slots within this segment only, including portal travel
// references and region tags on entities which survive a roster change.
class ReplaySeatAliases {
    #aliases = new Map();
    slot(id) {
        if (!this.#aliases.has(id)) this.#aliases.set(id, 'seat-' + (this.#aliases.size + 1));
        return this.#aliases.get(id);
    }
    snapshot(world) {
        for (const player of world.multiplayer.players) this.slot(player.id);
        const registry = this;
        // JSON's replacer deliberately receives the current property's holder as its receiver.
        return serializeMultiplayerCheckpoint(world, function(key, value) {
            if (key === 'id' && this === world.multiplayer.region) return 'region';
            if (key === 'regionPlayer' || key === 'playerId') return registry.slot(value);
            if (key === 'id' && registry.#aliases.has(value)) return registry.#aliases.get(value);
            return value;
        });
    }
}

// Called immediately before and after the confirmed simulation step. No compression,
// network, clock reads or awaits are allowed on the simulation's hot path.
export class RegionReplayRecorder {
    #current = null;
    #emit;
    constructor(emit) { this.#emit = emit; }

    // Recording is observational: failure cannot interrupt a confirmed game tick.
    #resetOnFailure() { this.#current = null; console.warn('원정 기록을 준비하지 못했습니다.'); }
    before(world, localId, join, leaving, commands) {
        try { this.#before(world, localId, join, leaving, commands); } catch { this.#resetOnFailure(); }
    }
    after(world) {
        try {
            if (this.#current && world.tick - this.#current.start === SEGMENT_TICKS) this.#finish(world, 'interval');
        } catch { this.#resetOnFailure(); }
    }
    finish(world, reason) {
        try { this.#finish(world, reason); } catch { this.#resetOnFailure(); }
    }
    #finish(world, reason) {
        const part = this.#current;
        this.#current = null;
        if (!part || !world || world.tick <= part.start) return;
        const final = part.slots.snapshot(world);
        const ticks = world.tick - part.start;
        this.#emit({
            type: 'region-replay',
            id: part.id,
            replay: {
                format: 1, simulationVersion: SIMULATION, math: DETERMINISTIC_MATH_VERSION,
                tickRate: TICK_RATE, start: part.start, ticks,
                initial: part.initial, changes: part.changes, hash: ReplayEnvelope.checkpointHash(final),
                reason, truncated: ticks !== SEGMENT_TICKS,
            },
        });
    }
    #before(world, localId, join, leaving, commands) {
        // Server IDs are ephemeral. Stable roster order elects exactly one recorder;
        // a live join never preempts the current owner.
        const first = world.multiplayer.players.find(p => !leaving?.includes(p.id))?.id ?? join?.playerId;
        if (first !== localId) {
            if (this.#current) this.#finish(world, 'handoff');
            return;
        }
        if (!this.#current) {
            const start = world.tick;
            const slots = new ReplaySeatAliases();
            const initial = slots.snapshot(world);
            // The single elected writer allocates once. GameKit retries the
            // original batch verbatim, even if a new expedition starts at tick 0.
            const id = crypto.randomUUID();
            this.#current = { id, start, slots, initial, changes: [] };
            this.#emit({ type: 'region-start', id, seed: world.seed });
        }
        if (join || leaving?.length || commands.length) {
            this.#current.changes.push({
                tick: world.tick,
                ...(join ? { join: { playerId: this.#current.slots.slot(join.playerId), faction: join.faction } } : {}),
                ...(leaving?.length ? { leave: leaving.map(id => this.#current.slots.slot(id)) } : {}),
                ...(commands.length ? { commands: commands.map(c => ({ ...c, playerId: this.#current.slots.slot(c.playerId) })) } : {}),
            });
        }
    }
}
