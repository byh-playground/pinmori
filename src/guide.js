import { BARRACKS_SHAPES, canExtendBarracks } from './barracks.js';

// A second squad or a complete shape demonstrates the alternative to extending.
function hasSeparateOrCompleteSquad(state) {
    let hasGroup = false;
    for (const building of state.buildings) {
        if (!Object.hasOwn(BARRACKS_SHAPES, building.type)) continue;
        if (hasGroup || !canExtendBarracks(building)) return true;
        hasGroup = true;
    }
    return false;
}
export const GUIDE_STEPS = [
    { id: 'connect', done: state => state.buildings.some(b => Object.hasOwn(BARRACKS_SHAPES, b.type) && b.cells?.length > 1) || hasSeparateOrCompleteSquad(state) },
    { id: 'separate', done: hasSeparateOrCompleteSquad },
    { id: 'hunt', done: state => state.stats.kills > 0 },
];

export const createGuide = () => ({
    step: 0, huntUnitId: null, salvage: null, view: null, stronghold: null,
});

export function advanceGuide(guide, state) {
    if (state.openedRegions.length > 1 || state.clearedRegions.length)
        guide.step = GUIDE_STEPS.length;
    if (guide.step === 1 && !GUIDE_STEPS[0].done(state)) guide.step = 0;
    while (guide.step < GUIDE_STEPS.length && GUIDE_STEPS[guide.step].done(state)) guide.step++;
    return guide.step;
}
