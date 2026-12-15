// Derive the lesson from actual groups, even when the player builds ahead of it.
const locked = (b) => b.cells && !b.open;
export const GUIDE_STEPS = [
    { id: 'connect', done: state => state.buildings.some(b => locked(b) || b.cells?.length > 1) },
    { id: 'lock', done: state => state.buildings.some(locked) },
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
