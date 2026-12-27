import { deterministicMath as DMath } from './simulation-sdk.js';
import { CONFIG } from './sim.js';
import { UNIT_BASE } from './content.js';
import { UnitGrowth } from './unit-growth.js';
import { GIANTS } from './giants.js';

// This estimate compares deployed forces. It never feeds the spawn pressure
// calculation. One healthy level-one melee fighter is the reference.
// Preserve established radar units when combat balance changes the melee body.
const reference = {
    hp: UNIT_BASE.hp,
    damage: UNIT_BASE.damage,
    range: UNIT_BASE.meleeRange,
    attackIntervalMs: UNIT_BASE.attackIntervalMs * 0.75,
};
const referenceRate = reference.damage / reference.attackIntervalMs;
const estimate = Object.freeze({
    areaTargets: 2,
    maxReachBonus: 0.5,
    shieldDurabilityBonus: 0.25,
    repairUptime: 0.5,
});

// Stable scouting weights in melee equivalents, before the reach bonus.
// Contact damage depends on the bodies and velocities in an actual fight.
// A change to the collision curve must not reroll seeded village budgets.
const equipmentWeight = Object.freeze({
    ram: 9,
    boost: 0,
    saw: 9,
    vertical: 8,
    flip: 3.6,
    wire: 0.5,
    bar: 6,
    drum: 12,
    hammer: 8,
    claw: 7.5,
    crusher: 8.4,
    arm: 9.6,
    ring: 8,
});

export class CombatPower {
    static #reachFactor(range) {
        const span = UNIT_BASE.rangedRange - reference.range;
        const reach = Math.min(1, Math.max(0, (range - reference.range) / span));
        return 1 + estimate.maxReachBonus * reach;
    }

    static #chainFactor(weapon) {
        let hits = 1;
        for (let i = 1; i <= (weapon.chainJumps ?? 0); i++) hits += DMath.pow(weapon.chainDamageMultiplier, i);
        return hits;
    }

    static #outputRate(type, unit) {
        if (unit.heal) return (unit.heal.amount * estimate.repairUptime) / unit.attackIntervalMs;
        const { special } = unit;
        const normal = unit.damage / unit.attackIntervalMs;
        if (type === 'electric') return normal * CombatPower.#chainFactor(CONFIG.buildings.coilTurret.weapon);
        if (!special) return normal;
        // A fuse spends its bearer once. Other specials lock normal fire for
        // their warning, dash and recovery, then allow attacks during cooldown.
        const burst = (special.referenceDamage ?? special.damage) * estimate.areaTargets;
        if (special.kind === 'fuse') return burst / special.tellMs;
        const cycle = special.tellMs + special.cooldownMs;
        const firing = Math.max(0, special.cooldownMs - special.recoverMs - (special.chargeMs ?? 0));
        return (burst + firing * normal) / cycle;
    }

    static #fighterValue(type) {
        const unit = CONFIG.units[type];
        const durability = type === 'shield' ? 1 + estimate.shieldDurabilityBonus : 1;
        const health = (unit.hp * durability) / reference.hp;
        const output = CombatPower.#outputRate(type, unit) / referenceRate;
        return Math.sqrt(health * output) * CombatPower.#reachFactor(Math.max(unit.range, unit.special?.range ?? 0));
    }

    static #facilityValue(weapon) {
        if (weapon.kind === 'orbit') return 1.5 * CombatPower.#reachFactor(weapon.range);
        const area = weapon.splashRadius || weapon.blastRadius;
        const hits = (weapon.count ?? 1) * (area ? estimate.areaTargets : CombatPower.#chainFactor(weapon));
        return ((weapon.damage * hits) / weapon.intervalMs / referenceRate) * CombatPower.#reachFactor(weapon.range);
    }

    // Units belong to this village, including any garrison stored with a dormant
    // village. Full strength counts the actual capacity of completed squads.
    static ofVillage(village, units) {
        const squads = new Map();
        let facilities = 0;
        for (const building of village.buildings) {
            if (building.progress < 1) continue;
            const { squad, weapon, machine } = CONFIG.buildings[building.type];
            if (weapon) facilities += CombatPower.#facilityValue(weapon);
            if (machine) facilities += equipmentWeight[building.type] * CombatPower.#reachFactor(machine.reach);
            if (!squad) continue;
            const { type, capacity } = squad;
            if (!squads.has(type)) {
                squads.set(type, {
                    type,
                    count: 0,
                    currentCount: 0,
                    effective: 0,
                    value: CombatPower.#fighterValue(type),
                });
            }
            squads.get(type).count += Math.min(capacity, building.rosterCap ?? capacity);
        }
        for (const unit of units) {
            const role = squads.get(unit.type);
            if (!role || unit.hp <= 0) continue;
            role.currentCount++;
            role.effective += UnitGrowth.power(UnitGrowth.levelOf(unit)) * Math.sqrt(unit.hp / unit.maxHp);
        }
        const roster = [...squads.values()].sort((a, b) => b.value * b.count - a.value * a.count || b.count - a.count);
        let troops = 0;
        let full = 0;
        for (const role of roster) {
            troops += role.value * role.effective;
            full += role.value * role.count;
        }
        return {
            current: troops + facilities,
            full: full + facilities,
            roles: roster.map(({ type, count, currentCount }) => ({ type, count, currentCount })),
            troops,
            facilities,
        };
    }

    // Display estimate for a giant habitat, in the same melee-equivalent units
    // as village power. Species HP already encodes how long it survives focus.
    static ofGiant(giant, level = 1) {
        return (GIANTS[giant].hp / 120) * UnitGrowth.power(level);
    }

    static riskBand(own, enemy) {
        if (enemy <= 0) return own > 0 ? 'favored' : 'even';
        if (enemy < own * 0.7) return 'favored';
        if (enemy <= own * 1.2) return 'even';
        if (enemy <= own * 1.7) return 'danger';
        return 'extreme';
    }
}
