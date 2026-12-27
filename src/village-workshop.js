import { CONFIG, TIME, TIMING } from './expedition-config.js';
import { FieldChallengeTracker } from './challenge-field.js';
import { VillageWallet } from './village-economy.js';
import { CombatVitals } from './combat-vitals.js';
import { CampaignBoards } from './board-runtime.js';
import { RadarSurvey } from './radar.js';
import { VillageIntelligence } from './village-news.js';
import { UnitDefinition } from './unit-definition.js';
import { VillageSquads } from './village-squads.js';
import { rulesOf } from './mode-rules.js';

export const CORE_REPAIR_HP = 500;
export const CORE_REPAIR_COST = Object.freeze({ parts: 25, energy: 10 });

// A village owns the facility lifecycle; every order goes through the same state/revision as before.
export class VillageWorkshop {
    #state; #port;
    constructor(state, port) { this.#state = state; this.#port = port; }
    clearRadarForTravel() {
        for (const building of this.#state.buildings) if (building.type === 'radar') {
            delete building.scan;
            delete building.nextScanTick;
        }
    }
    move(command) {
        const state = this.#state;
        const { getMovePreview, checkPowerChallenge, event } = this.#port;
        const { buildingId, col, row } = command;
        const preview = getMovePreview(state, buildingId, col, row);
        if (!preview.ok) {
            event(state, 'warning', preview.reason);
            return;
        }
        const building = state.buildings.find(b => b.id === buildingId);
        building.col = col;
        building.row = row;
        checkPowerChallenge(state);
        event(state, 'moveFacility', CONFIG.buildings[building.type].name + ' 이동 완료', {
            buildingId, col, row,
        });
        return;
    }
    build(command) {
        const state = this.#state;
        const { getRectPreview, villageEconomy, makeBuilding, event } = this.#port;
        const { buildingType, col, row, w, h } = command;
        const preview = getRectPreview(state, buildingType, col, row, w, h);
        if (!preview.ok) {
            event(state, 'warning', preview.reason, { code: preview.code });
            return;
        }
        villageEconomy.spend(state, preview.cost);
        const building = makeBuilding(state, buildingType, col, row, false);
        building.cells = preview.cells;
        state.buildings.push(building);
        event(state, 'build', CONFIG.buildings[buildingType].name + ' 건설 시작', {
            buildingType, complete: false,
        });
    }
    demolish(command) {
        const state = this.#state;
        const { getDemolitionPreview, event, villageSquads, clearTurret, arsenals, syncStorage } = this.#port;
        const preview = getDemolitionPreview(state, command.buildingId);
        if (!preview.ok) {
            event(state, 'warning', preview.reason);
            return;
        }
        const { refund, type } = preview;
        const id = command.buildingId;
        if (CONFIG.buildings[type].squad) villageSquads.for(state).disband(id);
        state.buildings = state.buildings.filter((building) => building.id !== id);
        if (CONFIG.buildings[type].weapon) clearTurret(state, id);
        if (type === 'orbit') arsenals.for(state).orbit.refreshSlots();
        if (type === 'engine') delete state.base.overclock;
        if (CONFIG.buildings[type].storageCapacity) syncStorage(state);
        VillageWallet.for(state.resources).refund(refund,state.energyCap);
        event(state, 'demolish', CONFIG.buildings[type].name + ' 철거 · 부품 +' + refund.parts, {
            buildingId: id,
            buildingType: type,
            refund,
        });
    }
    repair() {
        const state = this.#state;
        const { villageEconomy, event } = this.#port;
        if (state.base.hp >= state.base.maxHp) {
            event(state, 'warning', '코어가 이미 튼튼합니다.');
            return;
        }
        const cost = CORE_REPAIR_COST;
        if (!VillageWallet.affordable(state.resources, cost)) {
            event(state, 'warning', `긴급 수리 비용: 부품 ${cost.parts} · 전류 ${cost.energy}`, { code: 'repair-cost' });
            return;
        }
        villageEconomy.spend(state, cost, 'repair');
        CombatVitals.for(state.base).heal(state.base, CORE_REPAIR_HP);
        FieldChallengeTracker.of(state).repair();
        event(state, 'repair', '코어 수리 완료');
    }
    advance(tick = this.#state.tick) {
        const state = this.#state;
        const { villageSquads, checkPowerChallenge, arsenals, syncStorage, event, effect, powerSources, energyCapacity, villageEconomy, playerOwned, collectMagneticPickup } = this.#port;
        // Newly finished buildings start their first full reinforcement interval next tick.
        villageSquads.for(state).replenish(TIME.stepMs);
        for (const building of state.buildings) {
            if (building.progress >= 1) continue;
            building.buildRemaining = TIME.advance(building.buildRemaining);
            building.progress =
                1 - TIME.remainingMs(building.buildRemaining) / CONFIG.buildings[building.type].buildMs;
            if (TIME.done(building.buildRemaining)) {
                building.progress = 1;
                checkPowerChallenge(state);
                // A distant group may finish a rotor before its next combat tick.
                // Do not retain contacts indexed for a smaller set of mounts.
                if (building.type === 'orbit') arsenals.for(state).orbit.refreshSlots();
                if (CONFIG.buildings[building.type].storageCapacity) syncStorage(state);
                const squad = UnitDefinition.squad(building);
                if (squad) state.stats.produced += villageSquads.for(state).staff(building, VillageSquads.initialSize(squad));
                event(state, 'build', `${CONFIG.buildings[building.type].name} 완성`, {
                    buildingType: building.type, complete: true,
                });
                effect(state, 'ring', state.base.x, state.base.y, { radius: 120, durationMs: 700 });
            }
        }
        state.powerAcc = TIME.every(state.powerAcc, TIMING.powerIntervalMs, () => {
            const power = powerSources(state);
            state.energyCap = energyCapacity(power);
            const credited=VillageWallet.for(state.resources).addEnergy(power.powerPerSecond,state.energyCap);
            if (credited > 0) {
                villageEconomy.record(state, 'generation', credited);
                effect(state, 'energy', state.base.x, state.base.y, {
                    value: credited,
                    durationMs: 1000,
                });
                event(state, 'energy', `전류 +${credited}`, {
                    value: credited,
                    x: state.base.x,
                    y: state.base.y,
                });
            }
        });
        if (state.base.hp <= 0 || !CampaignBoards.isOpen(state)) return;
        const radar = state.buildings.find(b => b.type === 'radar' && b.progress >= 1);
        if (radar && state.tick >= (radar.nextScanTick ?? 0)) {
            const { scanIntervalMs, energyPerScan } = CONFIG.buildings.radar;
            radar.nextScanTick = state.tick + Math.round(scanIntervalMs / TIME.stepMs);
            if (state.resources.energy >= energyPerScan) {
                villageEconomy.spend(state, { parts: 0, energy: energyPerScan }, 'radar');
                radar.scan = { ...RadarSurvey.snapshot(state), boardId: CampaignBoards.processingBoard(state), tick: state.tick };
                if (rulesOf(state).roamingVillages && playerOwned(state))
                    VillageIntelligence.of(state).scan(radar.scan, event);
            }
        }
        collectMagneticPickup(state, tick);
    }
}
