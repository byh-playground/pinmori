// 병종 칩·경험치·특화 연구의 단일 원본. 확률은 1/10000 정수 슬롯이다.
export const UNIT_CHIP_WEIGHTS = Object.freeze({
    worker: 100,
    melee: 100,
    ranged: 100,
    shield: 50,
    bomber: 50,
    charger: 50,
    artillery: 25,
    piercer: 25,
    electric: 25,
    repair: 25,
});
export const UNIT_GROWTH = Object.freeze({
    rollScale: 10000,
    levelBonus: 0.05,
    researchBonus: 0.1,
    researchCost: 100,
    specialtyTierCap: 3,
    maxExperience: 1000000000,
});
export const UNIT_SPECIALIZATIONS = Object.freeze({
    worker: 'carry',
    melee: 'damage',
    ranged: 'range',
    shield: 'guard',
    bomber: 'damage',
    charger: 'impulse',
    artillery: 'area',
    piercer: 'penetration',
    electric: 'chain',
    repair: 'heal',
});
export const unitTrainingId = (type) => 'unitTraining-' + type;

export function chipFromRoll(roll) {
    for (const [type, weight] of Object.entries(UNIT_CHIP_WEIGHTS)) {
        if (roll < weight) return type;
        roll -= weight;
    }
    return null;
}

export function chipProgress(total) {
    const level = Math.floor((1 + Math.sqrt(1 + 8 * total)) / 2);
    return {
        level,
        xp: total - (level * (level - 1)) / 2,
        next: level,
        multiplier: 1 + UNIT_GROWTH.levelBonus * (level - 1),
    };
}

export function trainingBonus(type, rank) {
    const kind = UNIT_SPECIALIZATIONS[type];
    const tiered = ['impulse', 'area', 'penetration', 'chain'].includes(kind);
    const tier = tiered ? Math.min(UNIT_GROWTH.specialtyTierCap, rank) : 0;
    const damageRank = kind === 'damage' ? rank : tiered ? rank - tier : 0;
    return {
        tier,
        damage: 1 + UNIT_GROWTH.researchBonus * damageRank,
        service:
            kind === 'carry' || kind === 'heal' ? 1 + UNIT_GROWTH.researchBonus * rank : 1,
        range: kind === 'range' ? (50 * rank) / (rank + 5) : 0,
        guard: kind === 'guard' ? 0.5 / (1 + UNIT_GROWTH.researchBonus * rank) : 0.5,
    };
}

// Fractions keep rare chip odds exact without showing decimal percentages.
export function chipChanceLabel(type) {
    const weight = UNIT_CHIP_WEIGHTS[type];
    const scale = UNIT_GROWTH.rollScale;
    if ((weight * 100) % scale === 0) return (weight * 100) / scale + '%';
    return scale % weight === 0 ? '1/' + scale / weight : weight + '/' + scale;
}

export function trainingDescription(type, rank, language = 'ko') {
    const bonus = trainingBonus(type, rank);
    const percent = (n) => Math.round(n * 100) + '%';
    const number = (n) => String(Math.round(n));
    const en = language === 'en';
    const kind = UNIT_SPECIALIZATIONS[type];
    if (kind === 'carry') return (en ? 'Carry +' : '운반량 +') + percent(bonus.service - 1);
    if (kind === 'heal') return (en ? 'Healing +' : '수리량 +') + percent(bonus.service - 1);
    if (kind === 'range') return (en ? 'Range +' : '사거리 +') + number(bonus.range);
    if (kind === 'guard')
        return (en ? 'Front damage reduction ' : '전면 피해 감소 ') + percent(1 - bonus.guard);
    const detail = {
        impulse: en ? 'Ram impulse +' + 10 * bonus.tier : '돌진 충격량 +' + 10 * bonus.tier,
        area: en ? 'Blast radius +' + 5 * bonus.tier : '폭발 반경 +' + 5 * bonus.tier,
        penetration: en ? 'Piercing targets +' + bonus.tier : '관통 대상 +' + bonus.tier,
        chain: en ? 'Chain targets +' + bonus.tier : '연쇄 대상 +' + bonus.tier,
    }[kind];
    const damage = (en ? 'Damage +' : '공격력 +') + percent(bonus.damage - 1);
    return detail ? detail + (bonus.damage > 1 ? ' · ' + damage : '') : damage;
}

// Every individual actor, regardless of faction, uses this same level scale.
// Chip level and specialty research are separate shared bonuses.
export const UNIT_LEVEL = Object.freeze({
    fusionMaterials: 5,
    performanceStep: 2,
    sizeStep: 0.25,
    maxSize: 2.25,
    maxLevel: 20, // Technical bound, not a progression target.
});
export const unitLevelOf = (unit) => unit.level ?? 1;
export const unitLevelPower = (level) => UNIT_LEVEL.performanceStep ** (level - 1);
export const unitLevelSize = (level) => Math.min(UNIT_LEVEL.maxSize, 1 + UNIT_LEVEL.sizeStep * (level - 1));
export function unitLevelForPower(power) {
    return Math.min(UNIT_LEVEL.maxLevel, Math.max(1,
        1 + Math.floor(Math.log2(Math.max(1, power)) / Math.log2(UNIT_LEVEL.performanceStep))));
}
export const validUnitLevel = level => Number.isInteger(level) && level >= 1 && level <= UNIT_LEVEL.maxLevel;
