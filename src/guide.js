import { occupiesCell } from './grid-patterns.js';
import { CONFIG, campaignVisible, getDemolitionPreview } from '@game/sim';
import { boardRecord, boardDefinition } from './board-runtime.js';
import { fieldGroupPower, riskBand } from './combat-power.js';
import { chunkAt } from './world-ecology.js';

// Point along the first patrol's approach. The vein is just off this line.
export function openingJumpDirection(state) {
    if (!state.openWorld) return null;
    const { start, jumpTarget } = boardDefinition(state);
    if (!jumpTarget || Math.hypot(state.base.x - start.x, state.base.y - start.y) > 500) return null;
    return Math.atan2(jumpTarget.y - state.base.y, jumpTarget.x - state.base.x);
}

function hasNewSquad(state) {
    let count = 0;
    for (const building of state.buildings) {
        if (!CONFIG.buildings[building.type]?.squad) continue;
        if (++count === 2 || building.cells?.length > 1) return true;
    }
    return false;
}

// Prefer the corner by the starter barracks, leaving the opposite side free for a larger build.
function emptyRect({ buildings, base }, type, w, h) {
    const cost = CONFIG.buildings[type].cost.parts;
    for (let row = base.rows - h; row >= 0; row--) {
        for (let col = base.cols - w; col >= 0; col--) {
            let clear = true;
            for (let i = 0; clear && i < w * h; i++) {
                const x = col + i % w, y = row + Math.floor(i / w);
                clear = !buildings.some(b => occupiesCell(b, x, y));
            }
            if (clear) return { type, col, row, w, h, cost };
        }
    }
    return null;
}

export function squadPlan(state) {
    if (state.resources.parts >= CONFIG.buildings.range.cost.parts) {
        const pair = emptyRect(state, 'range', 2, 1) ?? emptyRect(state, 'range', 1, 2);
        if (pair) return pair;
    }
    return emptyRect(state, 'barracks', 1, 1);
}

function clearableRadar(state) {
    const candidates = state.buildings.filter(item => getDemolitionPreview(state, item.id).ok);
    const squad = item => Boolean(CONFIG.buildings[item.type].squad);
    candidates.sort((a, b) => Number(squad(a)) - Number(squad(b)) ||
        a.invested.parts - b.invested.parts || a.id - b.id);
    for (const facility of candidates) {
        const buildings = state.buildings.filter(item => item !== facility);
        const plan = emptyRect({ base: state.base, buildings }, 'radar', 2, 2);
        if (plan) return { facility, cost: plan.cost };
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
        guide.plan = emptyRect(state, 'radar', 2, 2) ?? clearableRadar(state);
    }
    return guide.plan;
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
    { id: 'squad', done: hasNewSquad },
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
