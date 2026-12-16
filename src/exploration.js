import {
    CONFIG, SALVAGE, lastDefeatedDesign, getCampaignBoard, getChargingPad, getRegionalStronghold, getWorldPortals, villageLoot,
} from '@game/sim';
import { combatPower, riskBand } from './combat-power.js';
import { boardDefinition, boardRecord, savedBoardVillages, simulationChunks } from '@game/board-runtime';
import { chunkAt } from '@game/world-ecology';
import { SOLO_ROUTES, STARTER_ROUTE } from '@game/content';
import { rulesOf } from './mode-rules.js';
import { groupSignals, inScanRange } from './radar.js';

const contacts = new WeakMap();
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
    const choices = deposits.filter(p => distance(state.base, p) > SALVAGE.villageRadius);
    const forward = choices.filter(p => route.mines.some(m => m.x === p.x && m.y === p.y) &&
        (boardId === STARTER_ROUTE.board || remaining(p) < remaining(state.base)));
    if (cleared && !forward.length) return;
    const best = forward.sort((a, b) => remaining(a) - remaining(b))[0] ??
        choices.sort((a, b) => distance(state.base, a) - distance(state.base, b))[0];
    if (best) best.recommended = true;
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

// Adding a single tile can transform an existing group. Wait for a fresh
// pulse before displaying its new shape or power.
function surveyedVillages(state, reading, own, visible) {
    const result = { villages: [], stronghold: null };
    if (!reading?.villages.length) return result;
    const villages = new Map(savedBoardVillages(boardRecord(state)).map(v => [v.id, v]));
    const activeRoles = own.roles.filter(role => role.currentCount > 0);
    const onlyRanged = activeRoles.length === 1 && activeRoles[0].type === 'ranged';
    const sites = boardDefinition(state).villages;
    for (const signal of reading.villages) {
        const v = villages.get(signal.id);
        if (!v?.style || v.base.hp <= 0 || signal.developed !== Boolean(v.developed)) continue;
        const seen = visible(v.base);
        const { x, y } = seen ? v.base : signal;
        const layout = v.buildings.filter(b => b.progress === 1).slice(0, signal.completed);
        const power = combatPower({ buildings: layout }, []);
        const point = {
            id: v.id, x, y, visible: seen, power, loot: villageLoot(state, v),
            style: v.style, cols: v.base.cols, rows: v.base.rows, layout,
            facilities: designFacilities(layout),
            artilleryWarning: onlyRanged && power.roles.some(role => role.type === 'artillery'),
            risk: riskBand(own.current, power.full),
        };
        if (v.stronghold) result.stronghold = point;
        else result.villages.push({ ...point, rank: sites[v.villageSlot].rank });
    }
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
    const survey = surveyedVillages(state, reading, power, visible);
    const design = lastDefeatedDesign(state);
    const result = {
        power, villages: survey.villages,
        lastVictory: design && {
            ...design, power: combatPower({buildings: design.layout}, []),
            facilities: designFacilities(design.layout),
        },
        tick: state.tick, revision: state.revision, boardId, reading, chunks,
        deposits: Array.from(deposits, ([key, point]) => ({ ...point, large: large.has(key) }))
            .filter(point => point.parts > 0),
        threats: Array.from(threats.values()),
        pads: pad && known(pad) ? [pad] : [],
        stronghold: gate && known(gate) ? { ...gate, ...survey.stronghold } : null,
        portals: getWorldPortals(state).filter(known),
    };
    if (reading) recommendMine(state, boardId, result.deposits);
    contacts.set(state, result);
    return result;
}
