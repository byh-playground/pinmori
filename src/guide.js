import { FacilityCells } from './grid-patterns.js';
import { CONFIG, getDemolitionPreview } from '@game/sim';
import { CampaignBoards } from './board-runtime.js';
import { CombatPower } from './combat-power.js';
import { EcologyGrid } from './world-ecology.js';

// Point along the opening village's approach. The vein is just off this line.
export function openingJumpDirection(state) {
    if (!state.openWorld) return null;
    const { start, jumpTarget } = CampaignBoards.definition(state);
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
                clear = !buildings.some(b => FacilityCells.occupies(b, x, y));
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
    const risk = CombatPower.riskBand(view.power.troops, power);
    return view.power.troops > 0 && (risk === 'favored' || risk === 'even');
}

function nearestScout(state, candidates) {
    const distance = target => Math.hypot(target.x - state.base.x, target.y - state.base.y);
    return candidates.reduce((best, target) => !best || distance(target) < distance(best) ? target : best, null);
}

export function scoutRecommendation(state, guide, view) {
    if (!view.reading || guide.scout?.won) return null;
    if (!guide.scout) {
        const choice = nearestScout(state, view.villages
            .filter(point => !point.fighting && !point.approach && fitsFieldSquad(view, point.power.full))
            .map(point => ({ kind: 'village', id: point.id, x: point.x, y: point.y })));
        if (!choice) return null;
        guide.scout = { ...choice, order: null, kills: state.stats.kills };
    }
    const target = guide.scout;
    const contact = view.villages.find(point => point.id === target.id);
    if (contact) Object.assign(target, { x: contact.x, y: contact.y });
    return target;
}

export function scoutOrderMatches(state, target) {
    const order = state.order;
    if (order.type !== 'attack') return false;
    return order.targetId === target.id ||
        (target.order && order.x === target.order.x && order.y === target.order.y);
}

function scoutWon(state, guide) {
    const target = guide.scout;
    if (!target) return false;
    const view = guide.scoutView;
    if (!target.order && scoutOrderMatches(state, target)) target.order = { x: state.order.x, y: state.order.y };
    if (target.order && view?.lastVictory?.id === target.id) return (target.won = true);
    // An unavailable contact is not a victory. Replace it only with another observed target.
    const canSeeLastPosition = view?.chunks.has(EcologyGrid.chunk(target.x, target.y));
    if (canSeeLastPosition && !view.villages.some(point => point.id === target.id)) guide.scout = null;
    return false;
}

// The first battle is the weak opening village. It is done when that slot
// has been defeated once, whether the player finished it during the hunt
// step or earlier; a respawn does not reopen the lesson.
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

// The guide runs on the expedition display model as well as the live
// simulation. Both carry the static village sites (board definition) and
// the slot sequence/entityId (ecology), so resolve the opening village
// through those instead of simulation-only village fields.
function openingSite(state) {
    if (!state.openWorld) return null;
    const record = CampaignBoards.record(state, 0);
    if (!record) return null;
    const site = CampaignBoards.definition(state, 0).villages?.find(v => v.opening);
    return site ? { record, site } : null;
}
export function openingVillage(state) {
    const found = openingSite(state);
    if (!found) return null;
    const { record, site } = found;
    const entityId = record.ecology.villageSlots?.[site.id]?.entityId;
    const live = record.villages.find(v => v.base.hp > 0 &&
        (v.opening || (entityId != null && v.id === entityId)));
    if (live) return { id: live.id, x: live.base.x, y: live.base.y, village: live };
    const dormant = record.ecology.dormantVillages.find(entry =>
        entry.village.opening || (entityId != null && entry.village.id === entityId));
    if (dormant) return { id: dormant.village.id, x: dormant.village.base.x, y: dormant.village.base.y, village: dormant.village };
    return null;
}
function huntDone(state) {
    const found = openingSite(state);
    if (!found) return false;
    const slot = found.record.ecology.villageSlots?.[found.site.id];
    if (!slot) return false;
    return slot.sequence >= 2 || (slot.sequence >= 1 && slot.entityId === null);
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
    huntVillageId: null,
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
