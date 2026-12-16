import { BARRACKS_SHAPES, canExtendBarracks } from './barracks.js';
import { SOCKET_SHAPES, canExtendSocket, nextSocket } from './sockets.js';
import { occupiesCell } from './grid-patterns.js';
import { CONFIG, getSalvageApproach } from '@game/sim';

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
function squareStep(buildings, group, empty) {
    for (const cell of empty) {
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

function findRadarPlan({ buildings, base }) {
    const radar = buildings.find((b) => b.type === 'radar');
    if (radar) return { radar, cost: 0 };
    const groups = buildings.filter(canExtendSocket).sort((a, b) => b.cells.length - a.cells.length);
    for (const group of [...groups, null]) {
        // For an existing group only squares including its anchor can succeed.
        const firstRow = group ? Math.max(0, group.row - 1) : 0;
        const firstCol = group ? Math.max(0, group.col - 1) : 0;
        const lastRow = Math.min(base.rows - 2, group?.row ?? base.rows);
        const lastCol = Math.min(base.cols - 2, group?.col ?? base.cols);
        for (let row = lastRow; row >= firstRow; row--) {
            for (let col = lastCol; col >= firstCol; col--) {
                const square = SOCKET_SHAPES.radar.map((offset) => ({
                    col: col + offset.col, row: row + offset.row,
                }));
                const empty = square.filter((c) => !group || !occupiesCell(group, c.col, c.row));
                if (empty.length + (group?.cells.length ?? 0) !== square.length) continue;
                if (empty.some((c) => buildings.some((b) => occupiesCell(b, c.col, c.row)))) continue;
                const cell = squareStep(buildings, group, empty);
                if (cell) return {
                    cell,
                    count: square.length - empty.length,
                    cost: CONFIG.buildings.radar.cost.parts - (group?.invested.parts ?? 0),
                };
            }
        }
    }
    return null;
}

export function radarPlan(state, guide) {
    const { rows, cols } = state.base;
    const last = guide.layout;
    if (!last || last.rows !== rows || last.cols !== cols || last.cells.length !== state.buildings.length ||
        last.cells.some((record, i) => {
            const b = state.buildings[i];
            return record.ref !== b || record.col !== b.col || record.row !== b.row || record.type !== b.type;
        })) {
        guide.layout = {
            rows, cols,
            cells: state.buildings.map((b) => ({ ref: b, col: b.col, row: b.row, type: b.type })),
        };
        guide.plan = findRadarPlan(state);
    }
    return guide.plan;
}

function matchesDepositOrder(state, destination) {
    const { type, x, y } = state.order;
    return type === 'follow' && x === destination.x && y === destination.y;
}

export function isMovingToGuideDeposit(state, guide) {
    const destination = guide.deposit?.destination;
    return Boolean(destination && state.base.target && matchesDepositOrder(state, destination));
}

export function selectGuideDeposit(guide, { x, y }, destination) {
    if (GUIDE_STEPS[guide.step]?.id === 'survey') guide.deposit = { x, y, destination };
}

function reachedDeposit(state, guide) {
    if (!guide.deposit || state.base.target) return false;
    const { destination } = guide.deposit;
    if (destination && !matchesDepositOrder(state, destination)) return false;
    const { x, y } = guide.deposit;
    const node = state.nodes.find((n) => n.deposit != null && n.x === x && n.y === y);
    return node && getSalvageApproach(state, node)?.point === null;
}

export const GUIDE_STEPS = [
    { id: 'connect', done: state => state.buildings.some(b => Object.hasOwn(BARRACKS_SHAPES, b.type) && b.cells?.length > 1) || hasSeparateOrCompleteSquad(state) },
    { id: 'separate', done: hasSeparateOrCompleteSquad },
    { id: 'hunt', done: state => state.stats.kills > 0 },
    // Recovering missing parts is a prompt within the radar step.
    { id: 'radar', done: (state, guide) => radarPlan(state, guide)?.radar?.progress >= 1 },
    { id: 'survey', done: reachedDeposit },
];

export const createGuide = (completed = false) => ({
    step: completed === true ? GUIDE_STEPS.length : 0,
    huntUnitId: null,
    huntFramed: false,
    salvage: null,
    view: null,
    deposit: null,
});

export function advanceGuide(guide, state) {
    if (state.openedRegions.length > 1) {
        guide.step = GUIDE_STEPS.length;
        return guide.step;
    }
    if (GUIDE_STEPS[guide.step]?.id === 'survey' && !radarPlan(state, guide)?.radar) {
        guide.step = GUIDE_STEPS.findIndex((step) => step.id === 'radar');
        guide.deposit = null;
    }
    if (guide.step === 1 && !GUIDE_STEPS[0].done(state)) guide.step = 0;
    while (guide.step < GUIDE_STEPS.length && GUIDE_STEPS[guide.step].done(state, guide)) {
        if (GUIDE_STEPS[guide.step].id === 'radar') guide.deposit = null;
        guide.step++;
    }
    return guide.step;
}
