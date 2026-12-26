import { BARRACKS_SHAPES, canExtendBarracks } from './barracks.js';
import { SOCKET_SHAPES, canExtendSocket, nextSocket } from './sockets.js';
import { occupiesCell } from './grid-patterns.js';
import { CONFIG, campaignVisible, getDemolitionPreview } from '@game/sim';
import { boardRecord } from './board-runtime.js';
import { fieldGroupPower, riskBand } from './combat-power.js';
import { chunkAt } from './world-ecology.js';

// A second squad or a complete shape demonstrates the alternative to extending.
function hasSeparateOrCompleteSquad(state) {
    let hasGroup = false;
    for (const building of state.buildings) {
        if (!Object.hasOwn(BARRACKS_SHAPES, building.type)) continue;
        if (hasGroup || !canExtendBarracks(building)) return true;
        hasGroup = true;
    }
    return false;
}
// Prove a complete square is possible before pointing at its first cell. Another
// adjacent socket may win a connection even if all four cells look available.
function squareStep(buildings, group, empty, chosen = null) {
    for (const cell of empty) {
        if (chosen && (cell.col !== chosen.col || cell.row !== chosen.row)) continue;
        const chain = nextSocket(buildings, cell.col, cell.row);
        if (chain.buildingId !== (group?.id ?? null)) continue;
        if (empty.length === 1) {
            if (chain.type === 'radar') return cell;
            continue;
        }
        const extended = {
            ...(group ?? cell),
            id: group?.id ?? Infinity,
            type: chain.type,
            cells: chain.cells,
        };
        const next = buildings.filter((b) => b !== group).concat(extended);
        if (squareStep(next, extended, empty.filter((item) => item !== cell))) return cell;
    }
    return null;
}

function planAt(buildings, square, group = null) {
    const empty = square.filter((c) => !group || !occupiesCell(group, c.col, c.row));
    const count = group?.cells.length ?? 0;
    if (empty.length + count !== square.length) return null;
    if (empty.some((c) => buildings.some((b) => occupiesCell(b, c.col, c.row)))) return null;
    const cell = squareStep(buildings, group, empty);
    return cell ? {
        cell, square, count, buildingId: group?.id ?? null,
        cost: CONFIG.buildings.radar.cost.parts - (group?.invested.parts ?? 0),
    } : null;
}

function guidedSocket(buildings, previous) {
    if (!previous) return null;
    // Only a group started at the original guided cell belongs to this lesson.
    // Never volunteer somebody else's pre-existing rotor, generator, etc.
    const { first, buildingId } = previous;
    return buildings.find((b) => b.col === first.col && b.row === first.row &&
        canExtendSocket(b) && (buildingId == null || b.id === buildingId)) ?? null;
}

function findRadarPlan({ buildings, base }, previous = null) {
    const group = guidedSocket(buildings, previous);
    if (previous?.square.every(({ col, row }) => col < base.cols && row < base.rows)) {
        const continued = planAt(buildings, previous.square, group);
        if (continued) return { ...continued, first: group ? previous.first : continued.cell };
    }
    // Preserve a guided partial build even if another facility blocks its first
    // square; first try all squares that contain this same socket group.
    const firstRow = group ? Math.max(0, group.row - 1) : 0;
    const firstCol = group ? Math.max(0, group.col - 1) : 0;
    const lastRow = Math.min(base.rows - 2, group?.row ?? base.rows);
    const lastCol = Math.min(base.cols - 2, group?.col ?? base.cols);
    for (let row = lastRow; row >= firstRow; row--) {
        for (let col = lastCol; col >= firstCol; col--) {
            const square = SOCKET_SHAPES.radar.map((offset) => ({
                col: col + offset.col, row: row + offset.row,
            }));
            const plan = planAt(buildings, square, group);
            if (plan) return { ...plan, first: group ? previous.first : plan.cell };
        }
    }
    return null;
}

function clearableRadar(state, previous) {
    const group = guidedSocket(state.buildings, previous);
    const candidates = state.buildings.filter((item) =>
        item !== group && getDemolitionPreview(state, item.id).ok);
    candidates.sort((a, b) => Number(Object.hasOwn(BARRACKS_SHAPES, a.type)) -
        Number(Object.hasOwn(BARRACKS_SHAPES, b.type)) ||
        a.invested.parts - b.invested.parts || a.id - b.id);
    for (const facility of candidates) {
        const buildings = state.buildings.filter((item) => item !== facility);
        const plan = findRadarPlan({ base: state.base, buildings }, previous);
        if (plan) return { facility, cost: plan.cost, count: plan.count };
    }
    return null;
}

export function radarPlan(state, guide) {
    const radar = state.buildings.find((b) => b.type === 'radar');
    if (radar) return { radar, cost: 0 };
    const { rows, cols } = state.base;
    const last = guide.layout;
    if (!last || last.rows !== rows || last.cols !== cols || last.cells.length !== state.buildings.length ||
        last.cells.some((record, i) => {
            const b = state.buildings[i];
            return record.ref !== b || record.col !== b.col || record.row !== b.row ||
                record.type !== b.type || record.parts !== b.invested?.parts;
        })) {
        guide.layout = {
            rows, cols,
            cells: state.buildings.map((b) => ({
                ref: b, col: b.col, row: b.row, type: b.type, parts: b.invested?.parts,
            })),
        };
        const plan = findRadarPlan(state, guide.radarSquare);
        if (plan) guide.radarSquare = plan;
        guide.plan = plan ?? clearableRadar(state, guide.radarSquare);
    }
    return guide.plan;
}

// Preview and tap use the same constrained path; a legal alternative order
// must still finish this square without adopting an unrelated socket.
export function allowsRadarPlacement({ buildings }, plan, col, row) {
    const group = guidedSocket(buildings, plan);
    if (!group && (col !== plan.first.col || row !== plan.first.row)) return false;
    const empty = plan.square.filter((cell) =>
        !buildings.some((building) => occupiesCell(building, cell.col, cell.row)));
    const expected = plan.square.length - (group?.cells.length ?? 0);
    return empty.length === expected && Boolean(squareStep(buildings, group, empty, { col, row }));
}

function fitsFieldSquad(view, power) {
    const risk = riskBand(view.power.troops, power);
    return view.power.troops > 0 && (risk === 'favored' || risk === 'even');
}

export function observedPatrols(state, view) {
    const groups = new Map();
    for (const unit of state.units) {
        const origin = unit.spawnOrigin;
        if (!origin || unit.side !== 1 || unit.hp <= 0 || !view.chunks.has(chunkAt(unit.x, unit.y))) continue;
        if (!groups.has(origin.groupId)) groups.set(origin.groupId, []);
        groups.get(origin.groupId).push(unit);
    }
    return Array.from(groups.values())
        .filter(units => units.every(unit => !unit.boss))
        .map(units => {
            const [unit] = units;
            return { kind: 'patrol', id: unit.spawnOrigin.groupId, generation: unit.spawnOrigin.generation,
                x: unit.x, y: unit.y, unitId: unit.id, strength: fieldGroupPower(units) };
        });
}

function nearestScout(state, candidates) {
    const distance = target => Math.hypot(target.x - state.base.x, target.y - state.base.y);
    return candidates.reduce((best, target) => !best || distance(target) < distance(best) ? target : best, null);
}

export function scoutRecommendation(state, guide, view) {
    if (!view.reading || guide.scout?.won) return null;
    if (!guide.scout) {
        const choice = nearestScout(state, observedPatrols(state, view).filter(pack => fitsFieldSquad(view, pack.strength))) ??
            nearestScout(state, view.villages
                .filter(point => !point.fighting && !point.approach && fitsFieldSquad(view, point.power.full))
                .map(point => ({ kind: 'village', id: point.id, x: point.x, y: point.y })));
        if (!choice) return null;
        guide.scout = { ...choice, order: null, kills: state.stats.kills };
    }
    const target = guide.scout;
    if (target.kind === 'village') {
        const contact = view.villages.find(point => point.id === target.id);
        if (contact) Object.assign(target, { x: contact.x, y: contact.y });
        return target;
    }
    // Refresh only the chosen patrol. A jump or a new radar sweep may reorder nearby signals.
    const units = state.units.filter(unit => unit.hp > 0 && unit.spawnOrigin?.groupId === target.id &&
        unit.spawnOrigin.generation === target.generation && campaignVisible(state, unit));
    const member = units.find(unit => unit.id === target.unitId) ?? units[0];
    if (member) Object.assign(target, { x: member.x, y: member.y, unitId: member.id });
    return target;
}

export function scoutOrderMatches(state, target) {
    const order = state.order;
    if (order.type !== 'attack') return false;
    const id = target.kind === 'patrol' ? target.unitId : target.id;
    return order.targetId === id ||
        (target.order && order.x === target.order.x && order.y === target.order.y) ||
        (target.kind === 'patrol' && state.units.some(unit => unit.id === order.targetId &&
            unit.spawnOrigin?.groupId === target.id && unit.spawnOrigin.generation === target.generation));
}

function scoutWon(state, guide) {
    const target = guide.scout;
    if (!target) return false;
    const view = guide.scoutView;
    if (!target.order && scoutOrderMatches(state, target)) target.order = { x: state.order.x, y: state.order.y };
    const canSeeLastPosition = view?.chunks.has(chunkAt(target.x, target.y));
    if (target.kind === 'village') {
        if (target.order && view?.lastVictory?.id === target.id) return (target.won = true);
        // An unavailable contact is not a victory. Replace it only with another observed target.
        if (canSeeLastPosition && !view.villages.some(point => point.id === target.id)) guide.scout = null;
        return false;
    }
    if (!canSeeLastPosition && !target.order) return false;
    const group = boardRecord(state).ecology.groups?.[target.id];
    if (state.expeditionDisplay && state.mode === 'multiplayer' && !group) return false;
    const gone = group?.generation !== target.generation || !group.members.some(member => member.entityId != null);
    if (!gone) return false;
    if (target.order && state.stats.kills > target.kills) return (target.won = true);
    if (canSeeLastPosition) guide.scout = null;
    return false;
}

// A defensive kill alone never demonstrates advance. When the fight ended
// before the tap, let the squad secure the drop instead of forcing a second hunt.
export function noteHuntOrder(guide, state, command) {
    if (GUIDE_STEPS[guide.step]?.id !== 'hunt') return;
    if (command.type === 'attack') {
        guide.huntOrder = { x: command.x, y: command.y, targetId: command.targetId,
            kills: state.stats.kills, tick: state.tick };
    } else if (['recall', 'move', 'portal'].includes(command.type)) guide.huntOrder = null;
}

export function huntAdvancing(state, guide) {
    const intent = guide.huntOrder;
    const order = state.order;
    return Boolean(intent && order.type === 'attack' &&
        ((intent.targetId != null && order.targetId === intent.targetId) ||
            (order.x === intent.x && order.y === intent.y)));
}

function huntDone(state, guide) {
    if (!huntAdvancing(state, guide) || state.stats.kills === 0) return false;
    const intent = guide.huntOrder;
    if (state.stats.kills > intent.kills) return true;
    if (state.tick <= intent.tick || intent.targetId != null) return false;
    return squadInAction(state);
}

export function squadInAction(state) {
    return state.units.some(unit => unit.villageId === (state.id ?? 0) && unit.type !== 'worker' &&
        unit.hp > 0 && (unit.action === 'attack' || unit.action === 'walk'));
}

export const GUIDE_STEPS = [
    { id: 'connect', done: state => state.buildings.some(b => Object.hasOwn(BARRACKS_SHAPES, b.type) && b.cells?.length > 1) || hasSeparateOrCompleteSquad(state) },
    { id: 'separate', done: hasSeparateOrCompleteSquad },
    { id: 'jump', done: (_, guide) => guide.jumped },
    { id: 'hunt', done: huntDone },
    // Recovering missing parts is a prompt within the radar step.
    { id: 'radar', done: (state, guide) => radarPlan(state, guide)?.radar?.progress >= 1 },
    { id: 'scout-fight', done: scoutWon },
];

export const createGuide = (completed = false) => ({
    step: completed === true ? GUIDE_STEPS.length : 0,
    jumped: false,
    jumpLessonShown: false,
    jumpPoint: null,
    huntUnitId: null,
    huntOrder: null,
    huntFramed: false,
    salvage: null,
    view: null,
    scout: null,
    scoutView: null,
});

export function advanceGuide(guide, state) {
    if (state.openedRegions.length > 1) {
        guide.step = GUIDE_STEPS.length;
        return guide.step;
    }
    if (GUIDE_STEPS[guide.step]?.id === 'scout-fight' && !radarPlan(state, guide)?.radar) {
        guide.step = GUIDE_STEPS.findIndex((step) => step.id === 'radar');
        guide.scout = null;
    }
    if (guide.step === 1 && !GUIDE_STEPS[0].done(state)) guide.step = 0;
    while (guide.step < GUIDE_STEPS.length && GUIDE_STEPS[guide.step].done(state, guide)) {
        if (GUIDE_STEPS[guide.step].id === 'radar') guide.scout = null;
        guide.step++;
    }
    return guide.step;
}
