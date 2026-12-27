import { CHALLENGES } from './challenges.js';
import { CONFIG, applyCommand, createGame, getVillageExpansion, snapshotGame } from './sim.js';

function integer(value, low, high, field) {
    if (!Number.isSafeInteger(value) || value < low || value > high)
        throw new RangeError(`${field} must be an integer in [${low}, ${high}]`);
    return value;
}

const checkedParts = (value) => integer(value, 0, 9_999_999, 'parts');

// Keep the normal core bonuses, building offsets and footprint checks. If the
// larger hull would overlap terrain, try nearby positions in a fixed order.
function expand(state, level) {
    const { base } = state;
    const { x, y } = base;
    // Pay only for this setup step, separately from the requested wallet.
    state.resources.parts = getVillageExpansion(state).cost.parts;
    let plan = getVillageExpansion(state);
    for (let radius = 40; plan.code === 'space' && radius <= 480; radius += 40) {
        for (let i = 0; i < 8 && plan.code === 'space'; i++) {
            base.x = x + Math.round(radius * Math.cos((i * Math.PI) / 4));
            base.y = y + Math.round(radius * Math.sin((i * Math.PI) / 4));
            plan = getVillageExpansion(state);
        }
    }
    if (!plan.ok) throw new Error(`Cannot expand debug village: ${plan.code}`);
    if (base.x !== x || base.y !== y) {
        state.order.x = base.x;
        state.order.y = base.y;
    }
    applyCommand(state, { type: 'expand-village', level });
}

export function createDebugSave({ seed = CONFIG.seed, parts = 100_000, level = 1 } = {}) {
    integer(seed, 0, 0xffffffff, 'seed');
    integer(level, 1, 5, 'level');
    checkedParts(parts);
    const state = createGame({ mode: 'campaign', seed });
    state.stats.challenges.unlocked = Object.keys(CHALLENGES);
    for (let n = 1; n < level; n++) expand(state, n);
    state.resources.parts = parts;
    return snapshotGame(state);
}

export function withDebugParts(save, parts) {
    checkedParts(parts);
    if (save?.mode !== 'campaign' || save.multiplayer) throw new TypeError('Expected a solo campaign');
    const copy = structuredClone(save);
    const board = copy.openWorld.boards[copy.openWorld.currentBoardId];
    const player = board.villages.find((village) => village.id === 0);
    player.resources.parts = parts;
    return copy;
}
