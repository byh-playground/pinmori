// First expedition follows built facilities. Actions taken before the guide count too.
export const guideBarracks = state =>
    state.buildings.findLast(b => b.type === 'barracks' && b.progress >= 1);

const combined = state => state.buildings.some(b => b.type === 'shieldHall');
const pairReady = state => state.buildings.filter(b => b.type === 'barracks' && b.progress >= 1).length >= 2;
export const GUIDE_STEPS = [
    { id: 'barracks', done: state => combined(state) || pairReady(state) },
    { id: 'merge', done: combined },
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
