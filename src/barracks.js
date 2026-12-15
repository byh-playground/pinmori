import { compilePatterns, shape } from './grid-patterns.js';

export const BARRACKS_SHAPES = Object.freeze({
    barracks: shape([0, 0]),
    range: shape([0, 0], [1, 0]),
    piercerHall: shape([0, 0], [1, 0], [2, 0]),
    shieldHall: shape([0, 0], [1, 0], [0, 1]),
    chargerHall: shape([0, 0], [1, 0], [2, 0], [3, 0]),
    repairHall: shape([0, 0], [1, 0], [0, 1], [1, 1]),
    artilleryHall: shape([0, 0], [1, 0], [2, 0], [1, 1]),
    electricHall: shape([0, 0], [1, 0], [1, 1], [2, 1]),
    bomberHall: shape([0, 0], [0, 1], [0, 2], [1, 2]),
});

export const {
    canExtend: canExtendBarracks,
    classify: barracksType,
    nextGroup: nextBarracks,
} = compilePatterns(BARRACKS_SHAPES);
