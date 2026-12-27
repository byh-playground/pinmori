import { deterministicMath as DMath } from './simulation-sdk.js';
// Every individual actor, regardless of faction, uses this same level scale.
export const UNIT_LEVEL = Object.freeze({
    performanceStep: 2,
    sizeStep: 0.25,
    maxSize: 2.25,
    maxLevel: 20, // Technical bound, not a progression target.
});
export class UnitGrowth {
    static levelOf(unit) {
        return unit.level ?? 1;
    }

    static power(level) {
        return DMath.pow(UNIT_LEVEL.performanceStep, level - 1);
    }

    static size(level) {
        return Math.min(UNIT_LEVEL.maxSize, 1 + UNIT_LEVEL.sizeStep * (level - 1));
    }

    static isValidLevel(level) {
        return Number.isInteger(level) && level >= 1 && level <= UNIT_LEVEL.maxLevel;
    }
}
