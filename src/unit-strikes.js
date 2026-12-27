import { deterministicMath as DMath } from './simulation-sdk.js';
import { TIME, CONFIG } from './expedition-config.js';
import { FactionRelations } from './content.js';
import { UnitGrowth } from './unit-growth.js';
import { CombatVitals } from './combat-vitals.js';
import { COMBAT_LABELS } from './combat-labels.js';

export class UnitStrikeRoster {
    #units = new WeakMap();
    #port;
    constructor(port) { this.#port = port; }
    for(unit) {
        let owner = this.#units.get(unit);
        if (!owner) { owner = new UnitStrike(unit, this.#port); this.#units.set(unit, owner); }
        return owner;
    }
}

// The same unit DTO is observed by the renderer, serialized by the save and
// stepped by the Worker. No cooldown or selected enemy is copied into a second model.
class UnitStrike {
    #unit;
    #port;
    constructor(unit, port) { this.#unit = unit; this.#port = port; }
    forgetTargets(removed) { if (removed.has(this.#unit.targetId)) this.#unit.targetId = null; }
    beginAttack(target, duration) {
        this.showAction(duration);
        const unit = this.#unit;
        unit.dir = DMath.atan2(target.y - unit.y, target.x - unit.x);
    }
    showAction(duration) { this.#unit.attackMs = duration; }
    advanceAction(dt) { this.#unit.attackMs = Math.max(0, this.#unit.attackMs - dt); }
    chooseTarget(state, rt) {
        const unit = this.#unit;
        const { villageOf, repairTarget, playerOwned, playerTarget, opponentTarget, combatResponse } = this.#port;
        const village = villageOf(state, unit);
        if (unit.villageId != null && !TIME.done(village.recallRemaining)) {
            unit.targetId = null;
        } else if (unit.type === 'repair' && unit.villageId != null) {
            unit.targetId = repairTarget(state, rt, unit, unit.villageId == null ? null : village)?.id ?? null;
        } else if (unit.villageId != null && playerOwned(village)) {
            unit.targetId = playerTarget(village, rt, unit)?.id ?? null;
        } else {
            const response = combatResponse(state, rt, unit);
            const groupTarget = rt.campAlerts.get(unit.campId);
            // Preserve the authored idle camp aggro radius; a hit explicitly overrides it.
            unit.targetId = unit.campId && !response && !groupTarget
                ? null
                : opponentTarget(village, rt, unit, response, groupTarget)?.id ?? null;
        }
    }
    advance(state, rt, lock) {
        const unit = this.#unit, def = CONFIG.units[unit.type];
        if (unit.type === 'repair' && !lock) this.#repair(state, rt, def);
        if (!unit.special && def.damage) this.#strike(state, rt, def, lock);
    }
    #repair(state, rt, def) {
        const unit = this.#unit;
        const { combatTarget, villageOf, canStrike, effect, villageEconomy, battleReports } = this.#port;
        unit.fireAcc = TIME.charge(unit.fireAcc, def.attackIntervalMs);
        const t = combatTarget(state, rt, unit);
        const v = villageOf(state, unit);
        if (
            t &&
            unit.factionId === t.factionId &&
            t.hp < t.maxHp &&
            v.resources.energy >= def.heal.energy && TIME.done(v.recallRemaining) &&
            TIME.charged(unit.fireAcc, def.attackIntervalMs) &&
            canStrike(rt, unit, t, def.range + (t.isCore ? 0 : t.radius) + unit.radius)
        ) {
            if (v) villageEconomy.spend(v, { parts: 0, energy: def.heal.energy }, 'repair');
            const healing = def.heal.amount * UnitGrowth.power(UnitGrowth.levelOf(unit));
            const report = battleReports.forFaction(state, unit.factionId ?? unit.side);
            const recovered = Math.min(t.maxHp - t.hp, healing);
            report?.heal(recovered);
            CombatVitals.for(t).heal(t, healing);
            unit.fireAcc = TIME.spend(unit.fireAcc, def.attackIntervalMs);
            unit.attackMs = 180;
            effect(state, 'repair-beam', unit.x, unit.y, {
                sourceId: unit.id,
                tx: t.x,
                ty: t.y,
                targetZ: t.z ?? 0,
                targetRadius: t.radius,
                value: Math.round(recovered),
                side: unit.side,
                durationMs: COMBAT_LABELS.repair,
            });
        }
    }
    #strike(state, rt, def, lock) {
        const unit = this.#unit;
        const { combatTarget, villageOf, canStrike, unitRange, sharesBodyHeight, fire } = this.#port;
        // Recover cooldown while moving or being knocked back. Only the local hit stop pauses it.
        if (lock !== 1) unit.fireAcc = TIME.charge(unit.fireAcc, def.attackIntervalMs);
        if (lock) return;
        const target = combatTarget(state, rt, unit);
        if (
            target &&
            FactionRelations.opponents(unit, target) &&
            (def.range > 50 || target.isCore || sharesBodyHeight(unit, target)) &&
            !(unit.villageId != null && !TIME.done(villageOf(state, unit).recallRemaining))
        ) {
            const reach = unitRange(unit) + unit.radius + (target.isCore ? 0 : target.radius);
            if (
                TIME.charged(unit.fireAcc, def.attackIntervalMs) &&
                canStrike(rt, unit, target, reach + 4)
            ) {
                unit.fireAcc = TIME.spend(unit.fireAcc, def.attackIntervalMs);
                fire(state, unit, target);
            }
        }
    }
}
