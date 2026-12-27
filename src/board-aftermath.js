import { WorldEcology, WorldPressure, OPEN_WORLD } from './world-ecology.js';
import { UnitGrowth } from './unit-growth.js';
import { UnitImpactModel } from './unit-impact.js';
import { CampaignBoards, CampaignNeighborhood } from './board-runtime.js';
import { CombatPower } from './combat-power.js';
import { VillageMind } from './village-mind.js';
import { VillageIntelligence } from './village-news.js';
import { VillageFrame } from './village-footprint.js';
import { rulesOf } from './mode-rules.js';
import { SalvageSite } from './salvage.js';
import { FactionRelations, IC_COLLAPSE } from './content.js';
import { TIMING, TIME, CONFIG } from './expedition-config.js';
import { presentationTimelines, battleReports } from './simulation-output.js';
import { FieldChallengeTracker } from './challenge-field.js';

export class BoardAftermathRegistry {
    #worlds = new WeakMap();
    #port;
    constructor(port) { this.#port = port; }
    for(state) {
        let aftermath = this.#worlds.get(state);
        if (!aftermath) {
            aftermath = new BoardAftermath(state, this.#port);
            this.#worlds.set(state, aftermath);
        }
        return aftermath;
    }
}
export class DeathDisposition {
    static awaitingFuseBurst(unit) {
        return unit.fuseQueued || unit.special?.kind === 'fuse';
    }
    static airborne(unit) {
        return unit.hp <= 0 && unit.rewarded === true && unit.impact?.vzFP !== undefined && UnitImpactModel.isAirborne(unit);
    }
}
class BoardAftermath {
    #state; #port;
    constructor(state, port) {
        this.#state=state; this.#port=port;
        this.pressure = new RaidPressure(state, port);
    }
    pruneSalvage() {
        const state = this.#state;
        const exhausted = new Set();
        state.nodes = state.nodes.filter((node) => {
            if (!SalvageSite.harvestable(node)) {
                exhausted.add(node.id);
                node.carriers.length = 0;
            }
            return SalvageSite.visible(node);
        });
        if (exhausted.size)
            for (const unit of state.units)
                if (exhausted.has(unit.nodeId)) {
                    unit.nodeId = null;
                    delete unit.miningAcc;
                }
    }
    dropUnitLoot(unit) {
        const state = this.#state;
        const baseLoot = CONFIG.units[unit.type].loot ?? OPEN_WORLD.baseLoot;
        const level = UnitGrowth.levelOf(unit);
        const parts = unit.loot ?? (CampaignBoards.isOpen(state) ? WorldEcology.loot(level, baseLoot) : baseLoot);
        // A giant's loot is one indivisible crate, hauled whole like a
        // village core, not dribbled out ten parts per worker trip.
        this.#port.addNode(state, unit.x, unit.y, parts, 1, unit.boss ? { coreLoot: true } : null);
    }
    creditUnit(unit, rules, ecology) {
        const state = this.#state;
        if (unit.hp > 0 || unit.rewarded || DeathDisposition.awaitingFuseBurst(unit)) return;
        unit.rewarded = true;
        delete unit.special;
        const origin = unit.spawnOrigin;
        if (origin && ecology) {
            WorldEcology.for(ecology).habitatDeath(CampaignBoards.definition(state), origin, unit.id, state.elapsedMs);
            // The population slot is free as soon as the kill is credited. Only
            // the body remains until landing, and no longer owns that spawn slot.
            if (DeathDisposition.airborne(unit)) delete unit.spawnOrigin;
        }
        if (unit.type === 'worker') this.#port.dropWorkerCargo(state, unit);
        const { victim, killer, loot } = rules.killOutcome(state, unit);
        if (victim) victim.stats.losses++;
        if (killer) {
            killer.stats.kills++;
            FieldChallengeTracker.of(killer).kill(unit, origin, TIME.stepMs);
        }
        if (loot) this.dropUnitLoot(unit);
        this.#port.effect(state, 'kill', unit.x, unit.y, {
            z: unit.z ?? 0,
            side: unit.side,
            radius: unit.radius,
            durationMs: 600,
        });
        if (this.#port.periodDue(state, TIMING.killSoundIntervalMs))
            this.#port.event(state, 'kill', '', { x: unit.x, y: unit.y, side: unit.side });
    }
    removeVillage(v, rules, ecology) {
        const state = this.#state;
        if (ecology && v.villageSlot != null) {
            const definition = CampaignBoards.definition(state);
            const age = rules.roamingVillages ? this.pressure.nearbyAge( definition.villages[v.villageSlot].home) : 0;
            WorldEcology.for(ecology).villageDeath(definition, v.villageSlot, v.id, state.elapsedMs, age);
        }
        const victor = state.villages.find(other =>
            other.factionId === v.base.lastHitFaction && FactionRelations.opponents(other, v));
        if (victor) FieldChallengeTracker.of(victor).conquest(v);
        VillageIntelligence.of(state).defeat(v, this.#port.event);
        battleReports.recordDesign(state, v);
        this.#port.effect(state, 'ic-collapse', v.base.x, v.base.y, {
            durationMs: IC_COLLAPSE.durationMs, side: 1, radius: v.base.radius,
            dir: VillageFrame.heading(v.base), halfHeight: VillageFrame.shape(v.base).halfHeight,
        });
        if (rules.dropsVillageLoot(v)) {
            const parts = this.#port.villageLoot(state, v);
            battleReports.drop(state, v, parts);
            const crate = this.#port.addNode(state, v.base.x, v.base.y, parts, 1, {
                coreLoot: true,
                ...(victor && this.#port.playerOwned(victor) && { coreSourceId: v.id, coreWinnerId: victor.id }),
            });
            if (v.identity && (state.multiplayer || VillageIntelligence.remembered(state, v.villageSlot)?.id === v.id))
                crate.fallenId = v.id;
            if (rules.expedition && v.villageSlot != null) {
                const winner = state.villages.find(owner => this.#port.playerOwned(owner) && owner.factionId === v.base.lastHitFaction);
                if (winner) this.#port.event(state.multiplayer ? winner : state, 'fieldVictory', '필드 IC 격파',
                    { parts, identity: v.identity });
            }
        }
        if (rules.regions && v.stronghold && !state.clearedRegions.includes(v.board)) {
            state.clearedRegions.push(v.board);
            if (CampaignBoards.onPlayerBoard(state)) state.base.route = null;
            this.#port.event(
                state,
                'unlock',
                v.name + ' 격파 · 지역 거점 격파',
                { regionCleared: true },
            );
        }
        for (const unit of state.units)
            if (this.#port.owned(v, unit) && unit.type === 'worker') this.#port.dropWorkerCargo(state, unit);
        state.units = state.units.filter((unit) => {
            if (unit.villageId !== v.id) return true;
            if (!DeathDisposition.airborne(unit)) return false;
            unit.villageId = null;
            delete unit.buildingId;
            delete unit.deployment;
            return true;
        });
        const guns = new Set(v.buildings.map((b) => b.id));
        state.projectiles = state.projectiles.filter((p) => !guns.has(p.buildingId));
        if (ecology) ecology.dormantProjectiles = ecology.dormantProjectiles.filter((p) => !guns.has(p.buildingId));
        state.villages = state.villages.filter((other) => other !== v);
        if (state.combatAlerts) delete state.combatAlerts['village:' + v.id];
    }
    resolve(rt) {
        const state = this.#state;
        const rules = rulesOf(state);
        const ecology = CampaignBoards.isOpen(state) ? CampaignBoards.record(state).ecology : null;
        for (const unit of state.units) this.creditUnit(unit, rules, ecology);
        state.units = state.units.filter((unit) => {
            if (unit.hp > 0 || DeathDisposition.awaitingFuseBurst(unit) || DeathDisposition.airborne(unit)) return true;
            const start = rt.landings.get(unit.id);
            if (start) presentationTimelines.record(state, 'unit', { ...unit }, start,
                state.elapsedMs - TIME.stepMs, state.elapsedMs);
            return false;
        });
        this.pruneSalvage();
        // Credit the attacking player before the defeated village is rebuilt.
        if (rules.perPlayerState) for (const fallen of state.villages) {
            if (fallen.base.hp > 0 || fallen.status === 'defeat' || !this.#port.playerOwned(fallen)) continue;
            const victor = state.villages.find(other => other.factionId === fallen.base.lastHitFaction && FactionRelations.opponents(other,fallen));
            if (victor) FieldChallengeTracker.of(victor).conquest(fallen);
        }
        if (rules.judgeOutcome(state)) return;
        for (const v of state.villages.filter(v => !this.#port.playerOwned(v))) {
            if (v.base.hp > 0) continue;
            this.removeVillage(v, rules, ecology);
        }
    }
}
class RaidPressure {
    #state; #port;
    constructor(state, port) { this.#state = state; this.#port = port; }
    lifeAge(village, now) {
        const { joinedAtMs = 0, rebuildUntilMs = 0 } = village.base;
        return now - Math.max(joinedAtMs, rebuildUntilMs - this.#port.escapeMs);
    }
    nearbyAge(home) {
        const state = this.#state;
        let closest = null, minDistance = OPEN_WORLD.radarRadius;
        for (const village of state.villages) {
            if (!this.#port.playerOwned(village) || village.base.hp <= 0) continue;
            const distance = this.#port.distance(village.base, home);
            if (distance > minDistance || (distance === minDistance && closest && village.id > closest.id)) continue;
            closest = village;
            minDistance = distance;
        }
        return closest ? this.lifeAge(closest, state.elapsedMs) : 0;
    }
    schedule() {
        const state = this.#state;
        const now = state.elapsedMs;
        const { raidMinTroops, raidIntervalMs } = OPEN_WORLD.villagePressure;
        const players = state.villages.filter(v => this.#port.playerOwned(v) && v.base.hp > 0);
        if (!players.length) return;
        const armies = new Map();
        for (const unit of state.units) {
            if (unit.hp <= 0 || unit.villageId == null || unit.type === 'worker') continue;
            if (!armies.has(unit.villageId)) armies.set(unit.villageId, []);
            armies.get(unit.villageId).push(unit);
        }
        const roster = v => armies.get(v.id) ?? [];
        const raiders = state.villages.filter(v => v.brain && v.villageSlot != null && v.base.hp > 0);
        const occupied = new Set([...raiders, ...CampaignBoards.record(state).ecology.dormantVillages.map(e => e.village)]
            .filter(v => v.base.hp > 0 && v.brain?.pressureRaid?.untilMs > now)
            .map(v => v.brain.pressureRaid.targetId));
        for (const player of players) {
            if (CombatPower.ofVillage(player, roster(player)).troops < raidMinTroops) {
                delete player.base.nextPressureRaidMs;
                continue;
            }
            const due = player.base.nextPressureRaidMs;
            if (due > now) continue;
            const interval = WorldPressure.interval(raidIntervalMs, this.lifeAge(player, now));
            player.base.nextPressureRaidMs = now + interval;
            if (due === undefined || occupied.has(player.id)) continue;
            let chosen = null, nearest = Infinity;
            for (const npc of raiders) {
                const d = this.#port.distance(npc.base, player.base);
                if (d > nearest || (d === nearest && chosen && npc.id > chosen.id) ||
                    npc.pendingRoster || npc.stronghold || npc.base.jump || npc.base.jumpAim ||
                    npc.order.type === 'attack' || npc.brain.tactics?.intent === 'recover' ||
                    npc.brain.pressureRaid?.untilMs > now || !FactionRelations.opponents(npc, player) ||
                    !CampaignNeighborhood.visible(npc, player.base)) continue;
                const troops = roster(npc);
                if (!troops.some(u => CONFIG.units[u.type].damage || CONFIG.units[u.type].special)) continue;
                const power = CombatPower.ofVillage(npc, troops);
                if (npc.base.hp < npc.base.maxHp * 0.65 || power.troops < (power.full - power.facilities) * 0.75 ||
                    !this.#port.ownsDormantTurn(state, npc, troops, OPEN_WORLD.simulationChunk)) continue;
                chosen = npc;
                nearest = d;
            }
            if (!chosen) continue;
            VillageMind.of(chosen.brain).combat.assignRaid(player.id, now + raidIntervalMs);
            occupied.add(player.id);
        }
    }
}
