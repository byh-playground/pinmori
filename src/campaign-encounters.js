import { GIANTS, giantId } from './giants.js';
import { UNIT_STATS } from './content.js';
import { unitLevelPower, unitLevelSize, UNIT_LEVEL } from './unit-growth.js';

// A deployed base melee unit contributes one point of fighting power.
export function fighterPower(definition, maxHp, damageMultiplier) {
    const attack = Math.max(definition.damage ?? 0, definition.special?.referenceDamage ?? definition.special?.damage ?? 0);
    if (!attack) return 0;
    const reference = UNIT_STATS.melee;
    return (maxHp / reference.hp + attack * damageMultiplier / reference.damage) / 2;
}

// All growth inputs are expressed in base melee-equivalent points. Initial tuning, not UI rounding.
export const GROWTH_WEIGHTS = Object.freeze({
    army: 1,
    support: 0.25,
    facility: Object.freeze({
        generator: 0.25, radar: 1, engine: 1, magnet: 1,
        socket: 1, orbit: 2, capacitorTurret: 3, coilTurret: 3, missileTurret: 4,
    }),
    villageLevel: 2,
    firstLevelForce: 400,
});
export const MAX_ENCOUNTER_LEVEL = UNIT_LEVEL.maxLevel;

export function campaignGrowthScore({
    armyPower, supportCount, buildings, villageLevel,
}) {
    const w = GROWTH_WEIGHTS;
    const facilities = buildings.reduce((sum, b) =>
        sum + (b.progress >= 1 ? (Object.hasOwn(w.facility, b.type) ? w.facility[b.type] : 0) : 0), 0);
    // Squad facilities contribute through their surviving members, never twice.
    return armyPower * w.army + supportCount * w.support + facilities +
        Math.max(0, villageLevel - 1) * w.villageLevel;
}

// Preserve the established level boundaries but interpolate the population mix
// inside each interval, not the stats of an individual unit.
export function encounterLevelThreshold(level) {
    return level <= 1 ? 1 : GROWTH_WEIGHTS.firstLevelForce * (unitLevelPower(level) - 1) ** 2;
}
export function encounterLevelMix(force, regionalFloor = 1) {
    const score = Math.max(1, force);
    let lower = regionalFloor;
    while (lower < MAX_ENCOUNTER_LEVEL && score >= encounterLevelThreshold(lower + 1)) lower++;
    const upper = Math.min(MAX_ENCOUNTER_LEVEL, lower + 1);
    const start = encounterLevelThreshold(lower);
    const end = encounterLevelThreshold(upper);
    const fraction = upper === lower ? 0 : Math.max(0, Math.min(1, (score - start) / (end - start)));
    return { lower, upper: fraction > 0 ? upper : lower, fraction };
}

export const CAMPAIGN_BOSS = Object.freeze({
    types: Object.freeze(Object.keys(UNIT_STATS)),
    scale: 2.15,
    hpMultiplier: 5,
    massMultiplier: 4,
});

// Boss is an independent role, not another level system.
export const unitBodyScale = (level, boss = false) =>
    unitLevelSize(level) * (boss ? CAMPAIGN_BOSS.scale : 1);

const DEFAULT_BOSS_PATTERNS = Object.freeze(['shockwave']);
const BOSS_PATTERNS_BY_ROLE = Object.freeze({
    melee: Object.freeze(['sweep', 'shockwave']),
    ranged: Object.freeze(['line']),
    shield: Object.freeze(['shockwave', 'sweep']),
    artillery: Object.freeze(['bombard']),
    piercer: Object.freeze(['line']),
    charger: Object.freeze(['sweep']),
    electric: Object.freeze(['line', 'sweep']),
    bomber: Object.freeze(['bombard']),
});

// Each body has a signature move and its native close-range responses.
// Keep the ordered lists immutable and off the per-frame allocation path.
const loadouts = Object.fromEntries(Object.entries(GIANTS).map(([id, giant]) => [
    id, Object.freeze([giant.pattern.id, ...(BOSS_PATTERNS_BY_ROLE[giant.role] ?? DEFAULT_BOSS_PATTERNS)]),
]));

export function bossPatternsFor(unit) {
    return loadouts[giantId(unit)];
}
