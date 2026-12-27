import { FactionRelations } from './content.js';
// 모드별 규칙. sim.js의 틱·명령·판정은 모드 이름이 아니라 이 규칙 데이터를 읽는다.
// BASE_RULES가 기본 규칙이고, 각 모드는 기본과 다른 항목만 선언한다. 규칙은 상태에 저장하지
// 않고 state.mode로 조회하므로 저장 형식과 네트워크 형식에는 영향을 주지 않는다.
import { CampaignBoards } from './board-runtime.js';
import { OPEN_WORLD } from './world-ecology.js';
import {
    MULTIPLAYER_FORMAT,
    SAVE_FORMAT,
    applyMultiplayerCommand,
    applyCommand,
    defeatPlayer,
    playerOwned,
} from './sim.js';

// Mode policies are fixed for a match and are not serialized into its checkpoint.
// Common decisions are inherited; only a mode's actual differences are overridden.
class ExpeditionRules {
    static of(state) {
        return Object.hasOwn(RULES, state?.mode) ? RULES[state.mode] : BASE_RULES;
    }
    command = applyCommand;
    replenish = true;
    regions = true;
    discovery = true;
    perPlayerState = false;
    singleBoard = false;
    expedition = false;
    villageJump = false;
    localRadar = false;
    villageEscort = false;
    fieldStudy = false;
    roamingVillages = false;
    objective = null;
    players(state) { return CampaignBoards.onPlayerBoard(state) ? [state] : []; }
    judgeOutcome(state) {
        for (const player of this.players(state))
            if (player.base.hp <= 0 && player.status !== 'defeat') defeatPlayer(player);
        return false;
    }
    killOutcome(state, unit) {
        const victim = state.villages.find(v => v.id === unit.villageId) ?? null;
        const killer = unit.lastHitFaction == null ? null :
            state.villages.find(v => v.factionId === unit.lastHitFaction && FactionRelations.opponents(v, unit)) ?? null;
        return { victim, killer, loot: !victim || !playerOwned(victim) || !!(killer && playerOwned(killer)) };
    }
    dropsVillageLoot() { return true; }
    schema(state) { return CampaignBoards.isOpen(state) ? OPEN_WORLD.schema : SAVE_FORMAT; }
}
class CampaignRules extends ExpeditionRules {
    challenges = true; villageJump = true; expedition = true; localRadar = true;
    villageEscort = true; fieldStudy = true; roamingVillages = true;
}
class MultiplayerRules extends CampaignRules {
    command = applyMultiplayerCommand;
    multiplayer = true;
    perPlayerState = true;
    schema() { return MULTIPLAYER_FORMAT; }
    players(state) { return state.villages.filter(playerOwned); }
}
class ShowcaseRules extends ExpeditionRules {
    replenish = false;
    objective = '대규모 전투 체험 · 공격 위치를 바꾸며 전선을 지휘하세요';
}
class BattleRules extends CampaignRules {
    fieldStudy = false; roamingVillages = false; singleBoard = true; discovery = false; regions = false;
    arena = Object.freeze({
        width: 4800, height: 2400, bridges: [], landmarks: [],
        boards: [{ id: 0, name: '', x: 0, y: 0, w: 4800, h: 2400 }],
    });
    killOutcome(state, unit) {
        const victim = state.villages.find(v => v.id === unit.villageId);
        const killer = state.villages.find(v => v.factionId === unit.lastHitFaction && v !== victim);
        return { victim, killer, loot: false };
    }
    judgeOutcome(state) {
        if (state.villages.every(v => v.base.hp > 0)) return false;
        state.status = 'finished';
        return true;
    }
}
export const BASE_RULES = Object.freeze(new ExpeditionRules());
export const CAMPAIGN_RULES = Object.freeze(new CampaignRules());
export const MULTIPLAYER_RULES = Object.freeze(new MultiplayerRules());
export const SHOWCASE_RULES = Object.freeze(new ShowcaseRules());
const BATTLE_RULES = Object.freeze(new BattleRules());
const RULES = { battle: BATTLE_RULES, campaign: CAMPAIGN_RULES, multiplayer: MULTIPLAYER_RULES, showcase: SHOWCASE_RULES };

// 알 수 없는 모드(또는 상태 없음)는 기본 규칙을 쓴다.
export const rulesOf = ExpeditionRules.of;
