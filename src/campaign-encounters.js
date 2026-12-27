import { GIANTS, GIANT_SIZE, giantId } from './giants.js';
import { UNIT_STATS } from './content.js';
import { UnitGrowth } from './unit-growth.js';

// A deployed base melee unit contributes one point of fighting power.
export function fighterPower(definition, maxHp, damageMultiplier) {
    const attack = Math.max(definition.damage ?? 0, definition.special?.referenceDamage ?? definition.special?.damage ?? 0);
    if (!attack) return 0;
    const reference = UNIT_STATS.melee;
    return (maxHp / reference.hp + attack * damageMultiplier / reference.damage) / 2;
}

// Escort danger compares nearby hostile power with the player's deployed
// troops plus these fixed facility weights, in melee-equivalent points.
export const FACILITY_DEFENSE_WEIGHTS = Object.freeze({
    socket: 1, orbit: 2, capacitorTurret: 3, coilTurret: 3, missileTurret: 4,
});

// Visual model scale for giants. Species HP, speed, radius, loot and mass
// live in giants.js; this only sizes the articulated model and its labels.
// The body factor comes from GIANT_SIZE so the model, its strike parts,
// chain links, shadow and labels all grow with the collision radius.
export const GIANT_SCALE = 2.15 * GIANT_SIZE.body;

// Boss is an independent role, not another level system.
export const unitBodyScale = (level, boss = false) =>
    UnitGrowth.size(level) * (boss ? GIANT_SCALE : 1);

const loadouts = Object.fromEntries(Object.entries(GIANTS).map(([id, giant]) => [
    id, Object.freeze([giant.pattern.id]),
]));

export function bossPatternsFor(unit) {
    return loadouts[giantId(unit)];
}
export const giantPattern = unit => GIANTS[giantId(unit)].pattern;
