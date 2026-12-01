// 첫 원정 안내: 지금 할 일 하나를 알려 주고 눌러야 할 곳을 가리킨다. 입력은 막지 않는다.
// 완료는 게임 상태로만 판단하므로 이미 해 둔 단계는 건너뛰고, 저장을 이어 해도 같은 자리에서 시작한다.

/** 단계가 바뀌어도 이만큼은 보여 준 뒤 넘어간다. */
const MIN_SHOWN_MS = 2500;

const has = (state, type) => state.units.some((u) => u.villageId === 0 && u.type === type && u.hp > 0);

export const GUIDE_STEPS = [
    // 진격을 한 번 내려 보고, 곧바로 집결을 배운다. 진격 명령이 남으면 병사가 방어대까지 끌려간다.
    { id: 'attack', done: (state) => state.order.type === 'attack' },
    { id: 'rally', done: (state) => state.order.type !== 'attack' },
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

/** 화면 쪽이 들고 있는 진행 상태. 새 원정을 열 때 새로 만든다. */
export const createGuide = () => ({ step: -1, since: 0 });

/** 지금 보여 줄 단계의 번호. 모두 끝났으면 GUIDE_STEPS.length. */
export function advanceGuide(guide, state, nowMs) {
    const shown = GUIDE_STEPS[guide.step];
    const shownMs = nowMs - guide.since;
    // 지나간 단계로는 돌아가지 않는다. 증축을 이미 한 원정은 명령 연습을 건너뛴다.
    const practised = state.research.expansion && guide.step < 0;
    const pending = GUIDE_STEPS.findIndex(
        (step, index) =>
            !(index < guide.step) && !(practised && index < 2) && !step.done(state),
    );
    const next = pending < 0 ? GUIDE_STEPS.length : pending;
    if (next === guide.step || (shown && shownMs < MIN_SHOWN_MS)) return guide.step;
    guide.step = next;
    guide.since = nowMs;
    return next;
}
