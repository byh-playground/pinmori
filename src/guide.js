// 첫 원정 안내: 실제 게임 상태로 진행하며 자유 탐험과 수동 선택을 막지 않는다.
import { RECIPES, TECH_FOR } from '@game/content';

export const hasRangedUnit = (state) =>
    state.units.some((u) => u.villageId === (state.id ?? 0) && u.type === 'ranged' && u.hp > 0);
const built = (state, type) => state.buildings.some((b) => b.type === type && b.progress >= 1);
const expanded = (state) => Boolean(state.research.expansion);
export const GUIDE_STEPS = [
    { id: 'turret', done: (state) => expanded(state) || built(state, 'rapidTurret') },
    { id: 'hunt', done: (state) => expanded(state) || state.stats.kills > 0 },
    { id: 'fusion', done: (state, guide) => expanded(state) || guide.fused ||
        !state.research[TECH_FOR.shield] || state.buildings.some(b => b.type === 'lab') },
    { id: 'lab', done: (state) => built(state, 'lab') },
    { id: 'pulse', done: (state) => state.research.ranged || hasRangedUnit(state) },
    { id: 'ranged', done: hasRangedUnit },
    { id: 'expand', done: expanded },
];

export const createGuide = () => ({
    step: -1, harvestStart: null, huntUnitId: null, salvage: null, fused: false,
    view: null, overview: null, stronghold: null,
});

export function advanceGuide(guide, state) {
    if (state.stats.kills > 0 && guide.harvestStart === null) {
        guide.harvestStart = state.stats.partsCollected;
        guide.fused = state.units.some(u => u.villageId === (state.id ?? 0) && u.hp > 0 && Object.hasOwn(RECIPES, u.type));
    }
    guide.step = Math.max(0, guide.step);
    while (guide.step < GUIDE_STEPS.length && GUIDE_STEPS[guide.step].done(state, guide)) guide.step++;
    return guide.step;
}
