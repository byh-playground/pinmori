// Campaign encounters graduate with deployed fighting strength after a town expands.
export const ENCOUNTER_PRESSURE = Object.freeze([
    null,
    Object.freeze({ count: Object.freeze([8, 14]), level: Object.freeze([3, 5]) }),
    Object.freeze({ count: Object.freeze([14, 26]), level: Object.freeze([6, 10]) }),
    Object.freeze({ count: Object.freeze([25, 44]), level: Object.freeze([10, 16]) }),
]);

const FORCE_THRESHOLDS = Object.freeze([12, 30, 65]);

export function encounterPressure(stage, combatCount) {
    if (stage === 0) return 0;
    const limit = stage === 1 ? 2 : FORCE_THRESHOLDS.length;
    let band = 0;
    while (band < limit && combatCount >= FORCE_THRESHOLDS[band]) band++;
    return band;
}

export const CAMPAIGN_BOSS = Object.freeze({
    types: Object.freeze(['charger', 'shield']),
    minPressure: 2,
    scale: 2.15,
    hpMultiplier: 5,
    massMultiplier: 4,
    attack: Object.freeze({
        kind: 'stomp',
        tellMs: 800,
        range: 135,
        blastRadius: 165,
        damage: 45,
        impulse: 620,
        recoverMs: 650,
        cooldownMs: 3000,
    }),
});
