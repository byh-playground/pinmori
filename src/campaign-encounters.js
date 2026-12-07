import { UNIT_STATS } from '@game/content';
import { unitLevelPower, unitLevelSize, UNIT_LEVEL } from '@game/unit-growth';

// A deployed base melee unit contributes one point of fighting power.
export function fighterPower(definition, maxHp, damageMultiplier) {
    const attack = Math.max(definition.damage ?? 0, definition.special?.damage ?? 0);
    if (!attack) return 0;
    const reference = UNIT_STATS.melee;
    return (maxHp / reference.hp + attack * damageMultiplier / reference.damage) / 2;
}

function pressureBand(count, maxBosses, bossPackSize = count) {
    return Object.freeze({
        count: Object.freeze(count),
        maxBosses,
        bossPackSize: Object.freeze(bossPackSize),
    });
}

export const ENCOUNTER_PRESSURE = Object.freeze([
    null,
    pressureBand([8, 14], 1, [1, 1]),
    pressureBand([14, 26], 1),
    pressureBand([25, 44], 3),
]);

// All growth inputs are expressed in base melee-equivalent points. Initial tuning, not UI rounding.
export const GROWTH_WEIGHTS = Object.freeze({
    army: 1,
    support: 0.25,
    facility: Object.freeze({
        factory: 0.25, generator: 0.25, housing: 0.25, lab: 0.25, repair: 1,
        rapidTurret: 3, capacitorTurret: 3, coilTurret: 3,
    }),
    research: 2,
    repeatRank: 1,
    unitLevel: 0.5,
    villageLevel: 2,
    firstLevelForce: 400,
});
export const MAX_ENCOUNTER_LEVEL = UNIT_LEVEL.maxLevel;

export function campaignGrowthScore({
    armyPower, supportCount, buildings, research, upgrades, unitLevels, villageLevel,
}) {
    const w = GROWTH_WEIGHTS;
    const facilities = buildings.reduce((sum, b) =>
        sum + (b.progress >= 1 ? (Object.hasOwn(w.facility, b.type) ? w.facility[b.type] : 0) * (b.level ?? 1) : 0), 0);
    const completedResearch = Object.values(research).filter(Boolean).length;
    const repeatRanks = Object.values(upgrades).reduce((sum, rank) => sum + rank, 0);
    const levels = unitLevels.reduce((sum, level) => sum + Math.max(0, level - 1), 0);
    return armyPower * w.army + supportCount * w.support + facilities +
        completedResearch * w.research + repeatRanks * w.repeatRank +
        levels * w.unitLevel + Math.max(0, villageLevel - 1) * w.villageLevel;
}

// Old pressure bands are retained only for existing save validation and size anchors.
export const ENCOUNTER_COMPOSITION = Object.freeze({
    forceAnchors: Object.freeze([1, 20, 60, 180]),
    lateHalfForce: 500,
    maxBossRatio: 0.03,
    maxNearbyBosses: 3,
});

export function encounterGroupSize(force, baseSize, lateSize) {
    const { forceAnchors, lateHalfForce } = ENCOUNTER_COMPOSITION;
    const score = Math.max(forceAnchors[0], force);
    const last = forceAnchors.length - 1;
    let lo, hi, fraction;
    if (score >= forceAnchors[last]) {
        lo = ENCOUNTER_PRESSURE[last].count;
        hi = lateSize;
        const excess = score - forceAnchors[last];
        fraction = excess / (excess + lateHalfForce - forceAnchors[last]);
    } else {
        const next = forceAnchors.findIndex((anchor) => anchor > score);
        lo = ENCOUNTER_PRESSURE[next - 1]?.count ?? [1, 1];
        hi = ENCOUNTER_PRESSURE[next].count;
        fraction = (score - forceAnchors[next - 1]) /
            (forceAnchors[next] - forceAnchors[next - 1]);
    }
    return lo.map((value, i) => Math.max(baseSize[i], value + (hi[i] - value) * fraction));
}

export function encounterBossRatio(force) {
    const { forceAnchors, maxBossRatio } = ENCOUNTER_COMPOSITION;
    const excess = Math.max(0, force - forceAnchors[1]);
    const halfSpan = forceAnchors[3] - forceAnchors[1];
    return maxBossRatio * (excess / (excess + halfSpan));
}

export function encounterBossQuota(force, count, roll) {
    const expected = count * encounterBossRatio(force);
    return Math.min(ENCOUNTER_COMPOSITION.maxNearbyBosses,
        Math.floor(expected) + Number(roll < expected % 1));
}

export function encounterBossLimit(force, count) {
    return Math.min(ENCOUNTER_COMPOSITION.maxNearbyBosses,
        Math.ceil(count * encounterBossRatio(force)));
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

export function bossPatternsFor(type) {
    return BOSS_PATTERNS_BY_ROLE[type] ?? DEFAULT_BOSS_PATTERNS;
}
