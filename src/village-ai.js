import { rectangleTypes } from './rect-build.js';
import { CONFIG } from './sim.js';
import { SETTLEMENT_STYLES } from './settlement-profile.js';
import { economyCommand } from './settlement-layout.js';
import { tacticalDecision } from './village-tactics.js';

// Field ICs keep this state on their village. Local duels issue ordinary
// player commands and keep their opponent's decision state in the controller.
export function createBrain(style, seed, limit = Infinity) {
    return { style, seed, limit, turn: 0 };
}

export function villageCommands(village, brain, options = {}) {
    brain.turn++;
    const action = tacticalDecision(village, brain, options);
    const purchase = economyCommand(village, CONFIG, brain, action);
    const commands = [];
    if (purchase) commands.push(purchase);
    if (action.command) commands.push(action.command);
    return commands;
}

const intents = new Set(['gather', 'attack', 'recover', 'return', 'patrol', 'center', 'hold']);

// A saved intention may refer to a depleted node or defeated enemy. Validate
// the data here and let the next observation decide whether to keep pursuing it.
export function validBrain(brain, base) {
    const natural = n => Number.isSafeInteger(n) && n >= 0;
    const cell = p => p && natural(p.col) && natural(p.row) && p.col < base.cols && p.row < base.rows;
    if (!brain || !Object.hasOwn(SETTLEMENT_STYLES, brain.style) ||
        !natural(brain.seed) || !natural(brain.turn) || !(brain.limit > 0 && Number.isFinite(brain.limit)))
        return false;
    const { tactics, plan, savingLevel, pressureRaid } = brain;
    if (pressureRaid !== undefined && (!natural(pressureRaid?.targetId) || !natural(pressureRaid.untilMs))) return false;
    if (plan !== undefined && (!cell(plan) || plan.type !== 'buildRect' ||
        !rectangleTypes(plan.w, plan.h).includes(plan.buildingType) ||
        plan.col + plan.w > base.cols || plan.row + plan.h > base.rows)) return false;
    if (savingLevel !== undefined && (!natural(savingLevel) || plan !== undefined)) return false;
    for (const n of [brain.savingParts, brain.savingSinceMs, brain.repairAtMs, brain.finishJumpTargetId])
        if (n !== undefined && !natural(n)) return false;
    return tactics === undefined || Boolean(tactics && intents.has(tactics.intent) &&
        (tactics.targetId === null || natural(tactics.targetId)) && natural(tactics.untilMs) &&
        Number.isFinite(tactics.x) && Number.isFinite(tactics.y));
}
