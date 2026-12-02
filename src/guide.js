// 첫 원정 안내: 실제 승인된 명령과 게임 상태로 완료를 판단한다.
const has = (state, type) =>
    state.units.some((u) => u.villageId === 0 && u.type === type && u.hp > 0);

export const GUIDE_STEPS = [
    { id: 'attack', done: (_state, guide) => guide.practice >= 1 },
    { id: 'rally', done: (_state, guide) => guide.practice >= 2 },
    { id: 'expand', done: (state) => Boolean(state.research.expansion) },
    { id: 'lab', done: (state) => state.buildings.some((b) => b.type === 'lab' && b.progress >= 1) },
    { id: 'ranged', done: (state) => has(state, 'ranged') },
    {
        id: 'camp',
        done: (state) =>
            state.clearedRegions.includes(0) ||
            !state.units.some((u) => u.campId === 'central' && u.hp > 0),
    },
];

// 조작 연습은 안내에서만 판단한다. 네 가지 실질 목표는 포털 해금과 공유한다.
export const campaignTrainingReady = (state) =>
    GUIDE_STEPS.slice(2).every((step) => step.done(state));

export const createGuide = () => ({ step: -1, practice: 0 });

/** 시뮬레이션이 승인한 명령만 입력한다. 같은 틱의 진격·집결도 순서대로 기록한다. */
export function observeGuideCommand(guide, command) {
    if (guide.practice === 0 && command === 'attack') guide.practice = 1;
    else if (guide.practice === 1 && command === 'recall') guide.practice = 2;
}

export function advanceGuide(guide, state) {
    // 증축을 마친 기존 원정의 명령 연습은 생략한다.
    if (guide.step < 0) {
        if (state.research.expansion) guide.practice = 2;
        else if (state.order.type === 'attack' && guide.practice === 0) guide.practice = 1;
    }
    const pending = GUIDE_STEPS.findIndex(
        (step) => !step.done(state, guide),
    );
    guide.step = pending < 0 ? GUIDE_STEPS.length : pending;
    return guide.step;
}
