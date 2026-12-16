// 모드별 규칙. sim.js의 틱·명령·판정은 모드 이름이 아니라 이 규칙 데이터를 읽는다.
// BASE_RULES가 기본 규칙이고, 각 모드는 기본과 다른 항목만 선언한다. 규칙은 상태에 저장하지
// 않고 state.mode로 조회하므로 저장 형식과 네트워크 형식에는 영향을 주지 않는다.
import { DUEL, duelZone, outsideDuelZone } from './duel-rules.js';
import { isOpenCampaign, onPlayerBoard } from './board-runtime.js';
import { OPEN_WORLD } from './world-ecology.js';
import { hullFarthestDistance } from './village-footprint.js';
import {
    DUEL_FORMAT,
    MULTIPLAYER_FORMAT,
    SAVE_FORMAT,
    applyMultiplayerCommand,
    TIME,
    applyCommand,
    defeatPlayer,
    duelPlayer,
    duelVisible,
    getWorldMap,
    hostile,
    playerOwned,
} from './sim.js';

// 대전의 좌석 번호(playerIndex)로 온 명령을 해당 마을에 전달한다. 관측되지 않는 표적은 지운다.
function applyDuelCommand(state, command) {
    if (!Number.isInteger(command?.playerIndex)) return;
    const v = duelPlayer(state, command.playerIndex);
    if (!v || v.base.hp <= 0 || ['rebuild', 'portal'].includes(command.type)) return;
    if (command.type === 'attack' && command.targetId != null) {
        const target =
            state.units.find((u) => u.id === command.targetId) ??
            state.villages.find((other) => other.id === command.targetId)?.base;
        if (!target || !hostile(v, target) || !duelVisible(state, command.playerIndex, target))
            command = { ...command, targetId: null };
    }
    applyCommand(v, command);
}

// 줄어드는 자기장. update는 틱마다 바깥의 코어·유닛을 깎고, avoid는 마을이 경계에 닿기 전에
// 중심으로 물러나게 한다(물러났으면 true).
const shrinkingZone = {
    update(state) {
        state.duel.zoneDamageAcc = TIME.every(
            state.duel.zoneDamageAcc,
            DUEL.zone.damageIntervalMs,
            () => {
                const zone = duelZone(state.elapsedMs, getWorldMap(state));
                if (!zone.damagePerSecond) return;
                const harm = (target) => {
                    if (
                        target.hp <= 0 ||
                        !(target.isCore
                            ? hullFarthestDistance(target, zone) > zone.radius
                            : outsideDuelZone(target, zone))
                    )
                        return;
                    target.hp = Math.max(
                        0,
                        target.hp -
                            (target.maxHp * zone.damagePerSecond * DUEL.zone.damageIntervalMs) /
                                1000,
                    );
                    if (target.hp === 0) {
                        delete target.lastHitFaction;
                        delete target.fuseQueued;
                        delete target.special;
                        target.zoneDeath = true;
                    }
                };
                for (const v of state.villages) harm(v.base);
                for (const unit of state.units) harm(unit);
            },
        );
    },
    avoid(v) {
        const world = v.world ?? v;
        const zone = duelZone(world.elapsedMs, getWorldMap(world));
        // Retreat before the edge reaches the actual rotated hull.
        if (hullFarthestDistance(v.base, zone) > Math.max(0, zone.radius - 120)) {
            v.home = { x: zone.x, y: zone.y };
            applyCommand(v, { type: 'move', ...v.home });
            return true;
        }
        return false;
    },
};

export const BASE_RULES = Object.freeze({
    // 명령 한 건을 상태에 반영한다.
    command: applyCommand,
    replenish: true,
    // 틱마다 작용하는 환경 위험. 없으면 빈 배열이다.
    hazards: Object.freeze([]),
    // 코어 상태로 승패를 가른다. 경기가 끝났으면 true를 돌려 이후 정리를 멈춘다.
    judgeOutcome(state) {
        if (onPlayerBoard(state) && state.base.hp <= 0) defeatPlayer(state);
        return false;
    },
    // 죽은 유닛의 손실·처치 기록 대상과 전리품 여부. victim·killer는 마을 또는 null이다.
    killOutcome(state, unit) {
        if (unit.side === 1)
            return { victim: null, killer: unit.lastHitFaction === 0 ? state : null, loot: true };
        return { victim: state, killer: null, loot: false };
    },
    // 중립 마을이 파괴되었을 때 부품 더미를 남기는가.
    dropsVillageLoot: () => true,
    // 지역 코어 격파로 지역이 열리는가.
    regions: true,
    // 마을 발견(지도 공개)을 쓰는가.
    discovery: true,
    // 마을·유닛이 관측한 범위만 보이고 표적이 되는가.
    sight: false,
    // 이벤트가 플레이어 마을별로 나뉘는가.
    perPlayerState: false,
    // 기판 하나만 쓰는가(지도 전체가 한 기판).
    singleBoard: false,
    // 필드 병력 생성을 플레이어 주변 청크 기준으로 하는가(아니면 지역 기준).
    chunkEcology: false,
    // 필드 생성에 플레이어 전력 압력을 반영하는가.
    fieldPressure: false,
    // 포털로 기판을 오가고 재건·재생 광맥이 있는 원정 세계인가.
    expedition: false,
    // 싱글 원정의 호위·방전은 공유 원정과 대전에서 사용하지 않는다.
    soloExpedition: false,
    fieldStudy: false,
    // 경기가 끝난 뒤에도 SDK 틱을 계속 진행하는가.
    ticksAfterFinish: false,
    // 모드가 고정한 목표 문구. 없으면 진행도로 정한다.
    objective: null,
    // 저장 형식 번호.
    schema: (state) => (isOpenCampaign(state) ? OPEN_WORLD.schema : SAVE_FORMAT),
});

const extend = (base, additions) => Object.freeze({ ...base, ...additions });

export const CAMPAIGN_RULES = extend(BASE_RULES, {
    fieldPressure: true,
    expedition: true,
    soloExpedition: true,
    fieldStudy: true,
});

// A shared expedition never ends because one core is lost.
export const MULTIPLAYER_RULES = extend(CAMPAIGN_RULES, {
    soloExpedition: false,
    fieldStudy: false,
    command: applyMultiplayerCommand,
    multiplayer: true,
    perPlayerState: true,
    schema: () => MULTIPLAYER_FORMAT,
    judgeOutcome(state) {
        for (const v of state.villages) {
            if (playerOwned(v) && v.base.hp <= 0 && v.status !== 'defeat') defeatPlayer(v);
        }
        return false;
    },
    killOutcome(state, unit) {
        const victim = state.villages.find(v => v.id === unit.villageId && playerOwned(v)) ?? null;
        const killer = state.villages.find(v => v.factionId === unit.lastHitFaction && playerOwned(v) && hostile(v, unit)) ?? null;
        return { victim, killer, loot: !victim || !!killer };
    },
});

export const SHOWCASE_RULES = extend(BASE_RULES, {
    replenish: false,
    objective: '대규모 전투 체험 · 공격 위치를 바꾸며 전선을 지휘하세요',
});

export const DUEL_RULES = extend(BASE_RULES, {
    command: applyDuelCommand,
    hazards: [shrinkingZone],
    judgeOutcome(state) {
        const [a, b] = state.duel.playerIds.map((id) => state.villages.find((v) => v.id === id));
        if (a.base.hp <= 0 || b.base.hp <= 0) {
            state.duel.result = a.base.hp <= 0 && b.base.hp <= 0 ? 'draw' : a.base.hp <= 0 ? 1 : 0;
            state.status = 'finished';
            state.duel.finishedTick = state.tick;
            return true;
        }
        return false;
    },
    killOutcome(state, unit) {
        const victim = state.villages.find((v) => v.id === unit.villageId) ?? null;
        const killer = unit.zoneDeath
            ? null
            : (state.villages.find(
                  (v) => v.factionId === unit.lastHitFaction && playerOwned(v) && hostile(v, unit),
              ) ?? null);
        const loot = !unit.zoneDeath && (!!killer || !victim || !playerOwned(victim));
        return { victim, killer, loot };
    },
    dropsVillageLoot: (v) => !v.base.zoneDeath,
    regions: false,
    discovery: false,
    sight: true,
    perPlayerState: true,
    singleBoard: true,
    chunkEcology: true,
    ticksAfterFinish: true,
    objective: '상대 마을의 코어를 파괴하세요.',
    schema: () => DUEL_FORMAT,
});

// A pair of observed decks on an empty board. Keep the campaign's targeting,
// escort, movement, reinforcement and combat rules, but no outside economy.
const BATTLE_RULES = extend(CAMPAIGN_RULES, {
    fieldStudy: false,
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

const RULES = { battle: BATTLE_RULES, campaign: CAMPAIGN_RULES, multiplayer: MULTIPLAYER_RULES, duel: DUEL_RULES, showcase: SHOWCASE_RULES };

// 알 수 없는 모드(또는 상태 없음)는 기본 규칙을 쓴다.
export const rulesOf = (state) =>
    Object.hasOwn(RULES, state?.mode) ? RULES[state.mode] : BASE_RULES;
