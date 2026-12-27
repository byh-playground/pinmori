import { VillageMind } from './village-mind.js';
import { FacilityRecipe } from './rect-build.js';
import { CONFIG } from './sim.js';
import { SETTLEMENT_STYLES } from './settlement-profile.js';
import { SettlementPurchases } from './settlement-layout.js';
import { VillageTactics } from './village-tactics.js';

// Field ICs keep this state on their village across activation and restore.
export class VillageAI {
    static commands(village, brain, options = {}) {
        VillageMind.of(brain).nextTurn();
        const action = VillageTactics.decide(village, brain, options);
        const purchase = SettlementPurchases.decide(village, CONFIG, brain, action);
        const commands = [];
        if (purchase) commands.push(purchase);
        if (action.command) commands.push(action.command);
        return commands;
    }

    static #intents = new Set(['gather', 'attack', 'recover', 'return', 'patrol', 'hold']);

    // A saved intention may refer to a depleted node or defeated enemy. Validate
    // the data here and let the next observation decide whether to keep pursuing it.
    static validBrain(brain, base) {
        const natural = (n) => Number.isSafeInteger(n) && n >= 0;
        const cell = (p) => p && natural(p.col) && natural(p.row) && p.col < base.cols && p.row < base.rows;
        if (
            !brain ||
            !Object.hasOwn(SETTLEMENT_STYLES, brain.style) ||
            !natural(brain.seed) ||
            !natural(brain.turn) ||
            !(brain.limit > 0 && Number.isFinite(brain.limit))
        )
            return false;
        const { tactics, plan, savingLevel, pressureRaid } = brain;
        if (pressureRaid !== undefined && (!natural(pressureRaid?.targetId) || !natural(pressureRaid.untilMs)))
            return false;
        if (
            plan !== undefined &&
            (!cell(plan) ||
                plan.type !== 'buildRect' ||
                !FacilityRecipe.types(plan.w, plan.h).includes(plan.buildingType) ||
                plan.col + plan.w > base.cols ||
                plan.row + plan.h > base.rows)
        )
            return false;
        if (savingLevel !== undefined && (!natural(savingLevel) || plan !== undefined)) return false;
        for (const n of [brain.savingParts, brain.savingSinceMs, brain.repairAtMs, brain.finishJumpTargetId])
            if (n !== undefined && !natural(n)) return false;
        return (
            tactics === undefined ||
            Boolean(
                tactics &&
                VillageAI.#intents.has(tactics.intent) &&
                (tactics.targetId === null || natural(tactics.targetId)) &&
                natural(tactics.untilMs) &&
                Number.isFinite(tactics.x) &&
                Number.isFinite(tactics.y),
            )
        );
    }
}
