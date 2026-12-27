// 모드별 규칙. sim.js의 틱·명령·판정은 모드 이름이 아니라 이 규칙 데이터를 읽는다.
// BASE_RULES가 기본 규칙이고, 각 모드는 기본과 다른 항목만 선언한다. 규칙은 상태에 저장하지
// 않고 state.mode로 조회하므로 저장 형식과 네트워크 형식에는 영향을 주지 않는다.
import { isOpenCampaign, onPlayerBoard } from './board-runtime.js';
import { OPEN_WORLD } from './world-ecology.js';
import {
    MULTIPLAYER_FORMAT,
    SAVE_FORMAT,
    applyMultiplayerCommand,
    applyCommand,
    defeatPlayer,
    hostile,
    playerOwned,
} from './sim.js';

// Attribute a loss and a kill to the actual villages even if neither belongs
// to a player. Player casualties only drop loot in a player vs player kill.
function fieldKillOutcome(state, unit) {
    const victim = state.villages.find(v => v.id === unit.villageId) ?? null;
    const killer = unit.lastHitFaction == null ? null :
        state.villages.find(v => v.factionId === unit.lastHitFaction && hostile(v, unit)) ?? null;
    const loot = !victim || !playerOwned(victim) || !!(killer && playerOwned(killer));
    return { victim, killer, loot };
}

export const BASE_RULES = Object.freeze({
    // 명령 한 건을 상태에 반영한다.
    command: applyCommand,
    replenish: true,
    // Both sessions run the same gameplay over their local player seats.
    players: state => onPlayerBoard(state) ? [state] : [],
    judgeOutcome(state) {
        for (const player of this.players(state))
            if (player.base.hp <= 0 && player.status !== 'defeat') defeatPlayer(player);
        return false;
    },
    // 죽은 유닛의 손실·처치 기록 대상과 전리품 여부. victim·killer는 마을 또는 null이다.
    killOutcome: fieldKillOutcome,
    // 중립 마을이 파괴되었을 때 부품 더미를 남기는가.
    dropsVillageLoot: () => true,
    // 지역 코어 격파로 지역이 열리는가.
    regions: true,
    // 마을 발견(지도 공개)을 쓰는가.
    discovery: true,
    // 이벤트가 플레이어 마을별로 나뉘는가.
    perPlayerState: false,
    // 기판 하나만 쓰는가(지도 전체가 한 기판).
    singleBoard: false,
    // 필드 생성에 플레이어 전력 압력을 반영하는가.
    fieldPressure: false,
    // 포털로 기판을 오가고 재건·재생 광맥이 있는 원정 세계인가.
    expedition: false,
    villageJump: false,
    localRadar: false,
    villageEscort: false,
    fieldStudy: false,
    roamingVillages: false,
    // 모드가 고정한 목표 문구. 없으면 진행도로 정한다.
    objective: null,
    // 저장 형식 번호.
    schema: (state) => (isOpenCampaign(state) ? OPEN_WORLD.schema : SAVE_FORMAT),
});

const extend = (base, additions) => Object.freeze({ ...base, ...additions });

// Equipment and progression are identical for local and network players.
export const CAMPAIGN_RULES = extend(BASE_RULES, {
    challenges: true,
    villageJump: true,
    fieldPressure: true,
    expedition: true,
    localRadar: true,
    villageEscort: true,
    fieldStudy: true,
    roamingVillages: true,
});

// A shared expedition never ends because one core is lost.
export const MULTIPLAYER_RULES = extend(CAMPAIGN_RULES, {
    command: applyMultiplayerCommand,
    multiplayer: true,
    perPlayerState: true,
    schema: () => MULTIPLAYER_FORMAT,
    players: state => state.villages.filter(playerOwned),
});

export const SHOWCASE_RULES = extend(BASE_RULES, {
    replenish: false,
    objective: '대규모 전투 체험 · 공격 위치를 바꾸며 전선을 지휘하세요',
});

// A pair of observed decks on an empty board. Keep the campaign's targeting,
// escort, movement, reinforcement and combat rules, but no outside economy.
const BATTLE_RULES = extend(CAMPAIGN_RULES, {
    fieldStudy: false,
    roamingVillages: false,
    singleBoard: true,
    fieldPressure: false,
    discovery: false,
    regions: false,
    arena: Object.freeze({
        width: 4800, height: 2400, bridges: [], landmarks: [],
        boards: [{ id: 0, name: '', x: 0, y: 0, w: 4800, h: 2400 }],
    }),
    killOutcome(state, unit) {
        const victim = state.villages.find(v => v.id === unit.villageId);
        const killer = state.villages.find(v => v.factionId === unit.lastHitFaction && v !== victim);
        return { victim, killer, loot: false };
    },
    judgeOutcome(state) {
        if (state.villages.every(v => v.base.hp > 0)) return false;
        state.status = 'finished';
        return true;
    },
});

const RULES = { battle: BATTLE_RULES, campaign: CAMPAIGN_RULES, multiplayer: MULTIPLAYER_RULES, showcase: SHOWCASE_RULES };

// 알 수 없는 모드(또는 상태 없음)는 기본 규칙을 쓴다.
export const rulesOf = (state) =>
    Object.hasOwn(RULES, state?.mode) ? RULES[state.mode] : BASE_RULES;
