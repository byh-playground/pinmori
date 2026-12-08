// 첫 원정 안내: 실제 게임 상태로 진행하며 자유 탐험과 수동 선택을 막지 않는다.
import { OPEN_WORLD } from '@game/world-ecology';

export const hasRangedUnit = (state) =>
    state.units.some((u) => u.villageId === (state.id ?? 0) && u.type === 'ranged' && u.hp > 0);
const built = (state, type) => state.buildings.some((b) => b.type === type && b.progress >= 1);
const expanded = (state) => Boolean(state.research.expansion);
export const GUIDE_STEPS = [
    { id: 'turret', done: (state) => expanded(state) || built(state, 'rapidTurret') },
    { id: 'hunt', done: (state) => expanded(state) || state.stats.kills > 0 },
    { id: 'harvest', done: (state, guide) => expanded(state) || state.buildings.some(b => b.type === 'lab') ||
        (guide.harvestStart !== null && state.stats.partsCollected - guide.harvestStart >= OPEN_WORLD.starter.harvestParts) },
    { id: 'lab', done: (state) => built(state, 'lab') },
    { id: 'ranged', done: hasRangedUnit },
    { id: 'expand', done: expanded },
];

export const createGuide = () => ({ step: -1, harvestStart: null, huntUnitId: null, salvage: null });

export function advanceGuide(guide, state) {
    if (state.stats.kills > 0 && guide.harvestStart === null) guide.harvestStart = state.stats.partsCollected;
    const pending = GUIDE_STEPS.findIndex(step => !step.done(state, guide));
    guide.step = Math.max(guide.step, pending < 0 ? GUIDE_STEPS.length : pending);
    return guide.step;
}
