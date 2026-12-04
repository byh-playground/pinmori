import { UNIT_STATS } from '@game/content';

// A deployed base melee unit contributes one point of fighting power.
export function fighterPower(definition, maxHp, damageMultiplier) {
    const attack = Math.max(definition.damage ?? 0, definition.special?.damage ?? 0);
    if (!attack) return 0;
    const reference = UNIT_STATS.melee;
    return (maxHp / reference.hp + attack * damageMultiplier / reference.damage) / 2;
}

function pressureBand(count, level, maxBosses, bossPackSize = count) {
    return Object.freeze({
        count: Object.freeze(count),
        level: Object.freeze(level),
        maxBosses,
        bossPackSize: Object.freeze(bossPackSize),
    });
}

export const ENCOUNTER_PRESSURE = Object.freeze([
    null,
    pressureBand([8, 14], [3, 5], 1, [1, 1]),
    pressureBand([14, 26], [6, 10], 1),
    pressureBand([25, 44], [10, 16], 3),
]);

const FORCE_THRESHOLDS = Object.freeze([12, 30, 65]);
const TRIPLE_BOSS_FORCE = 110;

export function encounterPressure(stage, force) {
    if (stage === 0) return 0;
    const limit = stage === 1 ? 2 : FORCE_THRESHOLDS.length;
    let band = 0;
    while (band < limit && force >= FORCE_THRESHOLDS[band]) band++;
    return band;
}

export function encounterBossBudget(pressure, force) {
    const maximum = ENCOUNTER_PRESSURE[pressure]?.maxBosses ?? 0;
    if (maximum === 3 && force < TRIPLE_BOSS_FORCE) return 2;
    return maximum;
}

export const CAMPAIGN_BOSS = Object.freeze({
    types: Object.freeze(Object.keys(UNIT_STATS)),
    scale: 2.15,
    hpMultiplier: 5,
    massMultiplier: 4,
});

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

export function bossPatternsFor(type) {
    return BOSS_PATTERNS_BY_ROLE[type] ?? DEFAULT_BOSS_PATTERNS;
}
