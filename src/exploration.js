import {
    CONFIG, SALVAGE, lastDefeatedDesign, getCampaignBoard, getChargingPad, getRegionalStronghold, getWorldPortals, villageLoot,
} from '@game/sim';
import { combatPower, riskBand } from './combat-power.js';
import { boardDefinition, simulationChunks } from '@game/board-runtime';
import { chunkAt, OPEN_WORLD } from '@game/world-ecology';
import { SOLO_ROUTES, STARTER_ROUTE } from '@game/content';
import { rulesOf } from './mode-rules.js';
import { groupSignals, inScanRange } from './radar.js';

const contacts = new WeakMap();
const surveyedDesigns = new WeakMap();
const keyOf = p => p.x + ':' + p.y;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Recommend only surveyed stops. A rich mine at the current landing should not
// keep sending the player back to the same patch of ground.
function recommendMine(state, boardId, deposits) {
    const route = SOLO_ROUTES[boardId];
    const cleared = state.clearedRegions.includes(boardId);
    const goals = cleared
        ? Object.entries(route.portals)
            .filter(([to]) => !state.openedRegions.includes(Number(to)))
            .map(([, point]) => point)
        : [route.gate];
    const remaining = point => Math.min(...goals.map(goal => distance(point, goal)));
    const choices = deposits.filter(p => !p.lowStock && distance(state.base, p) > SALVAGE.villageRadius);
    const forward = choices.filter(p => route.mines.some(m => m.x === p.x && m.y === p.y) &&
        (boardId === STARTER_ROUTE.board || remaining(p) < remaining(state.base)));
    if (cleared && !forward.length) return;
    const value = point => point.parts / distance(state.base, point);
    return forward.sort((a, b) => remaining(a) - remaining(b))[0] ??
        choices.sort((a, b) => value(b) - value(a))[0];
}

// Keep the first survey on its teaching route. Later, weigh a reachable IC's
// payout against travel and risk. Never recommend an outmatched fight.
export function mapObjective(state, view, survey, avoid) {
    const { boardId, stronghold, portals, villages, deposits, power } = view;
    const mine = (survey || state.resources.parts < STARTER_ROUTE.mineParts) &&
        recommendMine(state, boardId, deposits);
    const ready = point => (point?.risk === 'favored' || point?.risk === 'even') && !avoid?.(point);
    if (survey && mine) return { kind: 'deposit', point: mine };
    if (portals.some(p => !p.locked && !state.openedRegions.includes(p.to))) return { kind: 'portal' };
    const staffed = power.roles.some(role => role.currentCount > 0);
    if (staffed && ready(stronghold)) return { kind: 'gate' };
    if (mine) return { kind: 'deposit', point: mine };
    const enemy = staffed && villages.find(ready);
    if (enemy) return { kind: 'village', point: enemy };
    if (state.resources.parts >= CONFIG.buildings.barracks.cost.parts) return { kind: 'build' };
    return {};
}

function designFacilities(layout) {
    const counts = new Map();
    for (const { type } of layout) {
        if (type === 'core' || CONFIG.buildings[type].squad) continue;
        counts.set(type, (counts.get(type) ?? 0) + 1);
    }
    const armed = entry => Number(!!CONFIG.buildings[entry.type].weapon);
    return Array.from(counts, ([type, count]) => ({ type, count }))
        .sort((a,b) => armed(b) - armed(a) || b.count - a.count);
}

// Compare consecutive paid scans in the same session. Checking the previous
// position against the new observer also rejects stationary contacts when the
// player advances. Crossing the range boundary or missing a pulse resets it.
function closingContacts(previous, reading) {
    if (previous?.reading === reading) return previous?.closing;
    if (!reading || previous?.boardId !== reading.boardId || !previous.reading ||
        (reading.tick - previous.reading.tick) * CONFIG.timing.simulationStepMs !==
            CONFIG.buildings.radar.scanIntervalMs) return;
    const earlier = new Map(previous.reading.villages.map(v => [v.id, v]));
    const closing = new Map();
    for (const signal of reading.villages) {
        const last = earlier.get(signal.id);
        if (!last) continue;
        const from = distance(previous.reading, last);
        const to = distance(reading, signal);
        if (Math.min(from, distance(reading, last)) - to >= 100)
            closing.set(signal.id, { from: Math.round(from), to: Math.round(to) });
    }
    return closing;
}

// Adding a single tile can transform an existing group. Wait for a fresh
// pulse before displaying its new shape or power.
function surveyedVillages(state, reading, own, visible, closing, fresh) {
    const result = { villages: [], stronghold: null };
    if (!reading?.villages.length) return result;
    // A distant defeat must not update a contact through fog before the next pulse.
    const villages = new Map();
    for (const v of state.villages) if (v.base.hp > 0 && visible(v.base)) villages.set(v.id, v.base);
    const activeRoles = own.roles.filter(role => role.currentCount > 0);
    const onlyRanged = activeRoles.length === 1 && activeRoles[0].type === 'ranged';
    const sites = boardDefinition(state).villages;
    for (const signal of reading.villages) {
        const live = villages.get(signal.id);
        if (!live && (visible(signal) || lastDefeatedDesign(state)?.id === signal.id)) continue;
        const { x, y } = live ?? signal;
        const { layout, cols, rows, style, villageSlot } = signal;
        // A paid signal is immutable. Changes in our units can affect risk
        // between pulses but cannot reveal a new design or its bonus.
        if (!surveyedDesigns.has(signal)) {
            const power = combatPower({ buildings: layout }, []);
            surveyedDesigns.set(signal, {
                power,
                loot: villageLoot(state, { boardId: reading.boardId, villageSlot }, layout, power.full),
                facilities: designFacilities(layout),
            });
        }
        const { power, loot, facilities } = surveyedDesigns.get(signal);
        const point = {
            id: signal.id, x, y, visible: Boolean(live), power, loot, facilities, style, cols, rows, layout,
            approach: fresh ? closing?.get(signal.id) : undefined,
            fighting: fresh && signal.fighting === true,
            artilleryWarning: onlyRanged && power.roles.some(role => role.type === 'artillery'),
            risk: riskBand(own.current, power.full),
        };
        if (villageSlot == null) result.stronghold = point;
        else {
            point.rank = sites[villageSlot].rank;
            result.villages.push(point);
            if (point.approach && point.risk !== 'favored' && point.approach.to <= OPEN_WORLD.activeRadius * 2 &&
                (!result.incoming || point.approach.to < result.incoming.approach.to))
                result.incoming = point;
        }
    }
    const riskOrder = { favored: 0, even: 0, danger: 1, extreme: 2 };
    const value = point => point.loot * (point.risk === 'even' ? 0.75 : 1) /
        (1 + distance(state.base, point) / CONFIG.buildings.radar.scanRadius);
    result.villages.sort((a, b) => riskOrder[a.risk] - riskOrder[b.risk] || value(b) - value(a));
    return result;
}

export function battleTarget(state) {
    if (!state?.openWorld || !rulesOf(state).soloExpedition || state.status !== 'playing') return null;
    const { chunks } = exploration(state);
    const order = state.order.type === 'attack' ? state.order : null;
    let target, best = Infinity;
    for (const v of state.villages) {
        if (!v.style || v.base.hp <= 0 || !chunks.has(chunkAt(v.base.x, v.base.y))) continue;
        const alert = state.combatAlerts?.['village:' + v.id];
        const engaged = alert?.factionId === state.base.factionId && alert.expiresMs > state.elapsedMs;
        const gap = distance(state.base, v.base);
        const selected = order && (order.targetId === v.id || distance(order, v.base) <= v.base.radius + 300);
        if (!selected && !engaged && gap > v.base.radius + state.base.radius + 500) continue;
        const score = selected ? 0 : engaged ? 1 : gap;
        if (score >= best) continue;
        best = score;
        const { x, y, hp, maxHp } = v.base;
        target = { id: v.id, x, y, hp, maxHp, style: v.style, name: v.name,
            boardId: v.boardId, stronghold: Boolean(v.stronghold) };
    }
    return target ?? null;
}

// The map, mission, tutorial and click handlers share a view of the same tick.
// Reading it never activates chunks, reveals terrain or grants combat targeting.
export function exploration(state) {
    if (!rulesOf(state).soloExpedition || !state.openWorld) {
        return { portals: getWorldPortals(state), stronghold: getRegionalStronghold(state) };
    }
    const boardId = getCampaignBoard(state);
    const radar = state.base.hp > 0 && state.buildings.find(b => b.type === 'radar' && b.progress >= 1);
    const reading = radar?.scan?.boardId === boardId ? radar.scan : null;
    const cached = contacts.get(state);
    if (cached?.tick === state.tick && cached.revision === state.revision && cached.boardId === boardId && cached.reading === reading)
        return cached;

    const chunks = simulationChunks(state);
    const visible = point => chunks.has(chunkAt(point.x, point.y));
    const known = point => visible(point) || (reading && inScanRange(reading, point));
    const gate = getRegionalStronghold(state);
    const pad = getChargingPad(state);
    const definition = boardDefinition(state);
    const deposits = new Map();
    for (const point of reading?.deposits ?? []) deposits.set(keyOf(point), point);
    // Current sight supersedes a stock estimate from the last paid pulse.
    for (const node of state.nodes) {
        if (node.deposit == null || !visible(node)) continue;
        const { x, y, parts } = node;
        deposits.set(x + ':' + y, { x, y, parts });
    }
    const large = new Set(definition.deposits.filter(p => p.max >= STARTER_ROUTE.mineParts).map(keyOf));
    const threats = new Map();
    for (const signal of reading?.threats ?? []) {
        if (!visible(signal)) threats.set(keyOf(signal), signal);
    }
    for (const signal of groupSignals(state, state.units, visible)) {
        const key = keyOf(signal);
        if (!threats.get(key)?.boss) threats.set(key, signal);
    }
    const power = combatPower(state, state.units.filter(u => u.villageId === 0 && u.hp > 0));
    const fresh = reading && (state.tick - reading.tick) * CONFIG.timing.simulationStepMs <
        CONFIG.buildings.radar.scanIntervalMs;
    const closing = fresh ? closingContacts(cached, reading) : undefined;
    const survey = surveyedVillages(state, reading, power, visible, closing, fresh);
    const design = lastDefeatedDesign(state);
    const result = {
        power, villages: survey.villages, closing, incoming: survey.incoming,
        lastVictory: design && {
            ...design, power: combatPower({buildings: design.layout}, []),
            facilities: designFacilities(design.layout),
        },
        tick: state.tick, revision: state.revision, boardId, reading, chunks,
        deposits: Array.from(deposits, ([key, point]) => ({
            ...point, large: large.has(key), lowStock: point.parts < CONFIG.buildings.barracks.cost.parts,
        }))
            .filter(point => point.parts > 0),
        threats: Array.from(threats.values()),
        pads: pad && known(pad) ? [pad] : [],
        stronghold: gate && known(gate) ? { ...gate, ...survey.stronghold } : null,
        portals: getWorldPortals(state).filter(known),
    };
    contacts.set(state, result);
    return result;
}
