import { UnitLocomotion } from './unit-locomotion.js';
import { MAX_ACTOR_RADIUS, FieldMetric } from './field-metrics.js';
import { VILLAGE_FIELDS, portalCrossings, VillageAffiliation, WorldVillageDirectory } from './world-village-directory.js';
import { SettlementGrowth } from './settlement-growth.js';
import { ESCORT, MARCH, NAVIGATION, TerrainPassage } from './terrain-passage.js';
import { HullManifold } from './hull-contact-step.js';
import { SALVAGE, SalvageGeometry } from './field-harvest-geometry.js';
import { CombatNeighborhood } from './field-threat-query.js';
import { EffectLifetimes } from './world-effects.js';
import { VillageDrivers } from './village-drive.js';
import { ExpeditionTurns } from './expedition-turn.js';
import { UnitStrikeRoster } from './unit-strikes.js';
import { UnitSpecialAttacks } from './unit-special-attacks.js';
import { ProjectileRegistry } from './board-shots.js';
import { SalvageFleet } from './salvage-fleet.js';
import { VillageFlight } from './village-flight.js';
import { VillageOrderBook } from './village-orders.js';
export { CORE_REPAIR_COST, CORE_REPAIR_HP } from './village-workshop.js';
import { VillageArsenalRegistry } from './village-arsenal.js';
import { BoardAftermathRegistry, DeathDisposition } from './board-aftermath.js';
import { CombatVitals, StrikePhysics } from './combat-vitals.js';

import { PortalMovement } from './portal-movement.js';
import { VillageSquads, VillageSquadRegistry } from './village-squads.js';
import { BoardSpawnSession } from './board-spawn-session.js';
import { SaveNumbers } from './save-numbers.js';
import { UnitSave } from './unit-save.js';
import { DeckSave } from './deck-save.js';
import { FacilitySave } from './facility-save.js';
import { UnitDefinition } from './unit-definition.js';
import { DeckShape } from './deck-shape.js';
export { DeckShape };
// Public stable function binding for historical external integrations.
export const getVillageLevel=DeckShape.level;
import { CONFIG, TIMING, MAX_VILLAGE_UNITS, CAMPAIGN_MAP, TIME, COIL, FP, IMPACT_REMAINDER_SCALE, MAX_TURN_RECOVERIES } from './expedition-config.js';
export { CONFIG, MAX_VILLAGE_UNITS, TIME, FP };
export const impulseDamage = StrikePhysics.damage;
import { VillageWallet, VillageEconomy } from './village-economy.js';
import { BoardRuntimeRegistry } from './board-physics.js';
import { HullNavigationAtlas } from './hull-navigation.js';
import { playerEvents } from './player-events.js';
import { ChallengeLedger, ChallengeSaveContract } from './challenges.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { MachineMount } from './machine-slots.js';
import { COMBAT_LABELS } from './combat-labels.js';
import { FieldChallengeTracker, FieldChallengeContract } from './challenge-field.js';
import { VillageJump } from './village-jump.js';

import { ActorMotion } from './actor-motion.js';
import { VillageIdentity } from './village-identity.js';
import { VillageIntelligence, VillageIntelContract } from './village-news.js';
import { BoardEncounterLeases } from './remote-encounter.js';
import { TacticalStudies } from './tactical-forecast.js';
import { SettlementProfile, SETTLEMENT_STYLES } from './settlement-profile.js';
import { CombatPower } from './combat-power.js';
import { SettlementPlanner } from './settlement-layout.js';
import {
    hasOutput, suppressOutput, presentationTimelines, battleReports,
} from './simulation-output.js';
export { battleReports, presentationTimelines } from './simulation-output.js';
import { VillageAI } from './village-ai.js';

import { validPart } from './body-layout.js';
import { ArticulatedBody } from './articulated-body.js';
import { CAMPAIGN_TERRAIN_GENERATION } from './campaign-terrain.js';
import { STRONGHOLDS, DEPOSITS, WILD_FACTION, GUARD_FACTION, MULTIPLAYER_MAX_PLAYERS, MULTIPLAYER_PLAYER_FACTIONS, WORLD_LINKS, STARTER_ROUTE, PORTAL, FactionRelations } from './content.js';
import {
    OPEN_WORLD, WorldEcology, EcologyGrid,
} from './world-ecology.js';
import {
    BoardPopulation, CampaignBoards, CampaignNeighborhood,
} from './board-runtime.js';

import { SalvageSite } from './salvage.js';
import { rulesOf } from './mode-rules.js';
import { ALL_ZONES, BOARD_COUNT, ZONES_PER_BOARD, RegionGrid } from './multiplayer-grid.js';
import { RegionAuthority, RegionAnalysis, RegionSnapshot, REGION_ID_STRIDE } from './multiplayer-region.js';
import { UnitGrowth } from './unit-growth.js';
import { SeededPRNG, statelessRandom, pointSegmentDistance, ACTIVE, DYNAMIC, PAIRS, VERTICAL, SEPARATE } from './simulation-sdk.js';
import { UnitImpactModel } from './unit-impact.js';

import { FacilityRecipe, GridRectangle } from './rect-build.js';
import { CombatChallengeTracker } from './challenge-combat.js';
import { MountedMachineRegistry } from './machines.js';
import { FacilityCells } from './grid-patterns.js';

import { RallyFormation } from './rally-formation.js';
import { unitBodyScale, giantPattern, bossPatternsFor, fighterPower, FACILITY_DEFENSE_WEIGHTS } from './campaign-encounters.js';
import { GIANTS, GIANT_SIZE } from './giants.js';
import { SweepHistory } from './giant-sweep.js';
import { BOSS_PATTERN_EFFECT, BossPattern, BossActionCycle } from './boss-patterns.js';
import { BossStrikeShape } from './boss-pattern-geometry.js';

// Game policy and tuning are local. Shared geometry, timing and spatial algorithms are GameKit.
import {
    VillageFrame, VillageHull, VillageRoute, VILLAGE_CELL,
} from './village-footprint.js';

class VillageRebuild {
    static #owners = new WeakMap();
    #village;
    static for(village) {
        let owner = VillageRebuild.#owners.get(village);
        if (!owner) { owner = new VillageRebuild(village); VillageRebuild.#owners.set(village, owner); }
        return owner;
    }
    constructor(village) { this.#village = village; }
    rebuild() {
        const state = this.#village;
        const rules = rulesOf(state);
        if (state.status !== 'defeat' || !rules.expedition) return;
        const definition = CampaignBoards.isOpen(state) ? CampaignBoards.definition(state) : null;
        const roster = VillageOpeningRoster.plan(state.buildings);
        const deck = { ...state.base, heading: 0, dir: 0 };
        const plan = definition && (rules.multiplayer ? RecoveryPlacement.planMultiplayerRebuild(state, definition, roster)
            : portalMovement.planLocalArrival(state, definition.start, roster, deck, VillageAffiliation.ownerId(state), undefined,
                RecoveryPlacement.soloRebuildPositions(state, definition)));
        const start = definition ? plan?.base : { x: 400, y: 850 };
        if (!start) { FieldPublication.for(state).event('warning', '재건할 안전 지점이 없습니다.'); return; }
        FieldChallengeTracker.of(state).reset();
        VillageWallet.for(state.resources).retain(0.75,state.energyCap);
        FieldEntityRoster.for(state).withdrawOwnedUnits();
        boardShots.for(state).clearForRebuild(VillageAffiliation.ownerId(state), state.factionId ?? 0);
        Object.assign(state.base, start);
        CombatVitals.for(state.base).restoreFromDefeat();
        VillageRouteMotor.for(state.base).faceOpening();
        state.base.rebuildUntilMs = state.elapsedMs + REBUILD_ESCAPE_MS;
        delete state.base.nextPressureRaidMs;
        escortRadar.clear(VillageAffiliation.portalKey(state));
        if (CampaignBoards.isOpen(state)) {
            CampaignBoards.population(state).settle(state, (u) => salvageFleet.for(state).roster.assign(u), true);
            CampaignBoards.population(state).activate(state);
        }
        setBaseDestination(state.base);
        villageOrders.for(state).follow(start.x, start.y);
        villageOrders.for(state).clearRecall();
        villageSquads.for(state).resetRefillTimers();
        if (plan) new VillageOpeningRoster(state).place(roster, plan.positions);
        else villageSquads.for(state).seed();
        if (plan && rules.multiplayer) state.lastMultiplayerRebuild = {...start,boardId:state.boardId};
        state.status = 'playing';
        delete state.defeatedBy;
        {
            const protectionSeconds = REBUILD_ESCAPE_MS / 1000;
            FieldPublication.for(state).event('rebuild', `마을 재건 · 코어 보호 ${protectionSeconds}초`, { protectionSeconds });
        }
    }
    defeatPlayer() {
        const state = this.#village;
        if (state.openWorld && rulesOf(state).roamingVillages && state.status !== 'defeat')
            VillageIntelligence.of(state).loss(event);
        CombatVitals.for(state.base).defeat();
        VillageFlight.for(state.base).stop();
        VillageRouteMotor.for(state.base).stopMomentum();
        arsenals.for(state).orbit.clear();
        state.status = 'defeat';
        if (rulesOf(state).multiplayer) {
            setBaseDestination(state.base);
            villageOrders.for(state).follow(state.base.x, state.base.y);
            FieldEntityRoster.for(state).withdrawOwnedUnits();
            boardShots.for(state).clearDefeatedFaction(state.factionId);
        }
        portalCrossings.cancel(VillageAffiliation.portalKey(state));
        FieldPublication.for(
            state).event(
            'defeat',
            '마을의 코어가 멈췄습니다. 시설을 유지하고 안전 지점에서 재건할 수 있어요.',
        );
    }
    clearTurret(id) {
        const state = this.#village;
        boardShots.for(state).removeTurret(id);
        const rt = boardRuntimes.peek(CampaignBoards.runtimeKey(VillageAffiliation.worldOf(state)));
        rt?.turretTargets.delete(id);
        rt?.firedTurrets.delete(id);
    }
}

class RecoveryPlacement {
    static planMultiplayerRebuild(state, definition, army) {
        const {start, portals, strongholds} = definition;
        const world = VillageAffiliation.worldOf(state), id = VillageAffiliation.ownerId(state);
        const rng = new SeededPRNG(statelessRandom(world.seed ^ id, world.tick));
        const candidates = [];
        for (let ring = 1; ring <= REBUILD_SPAWN_RADIUS / OPEN_WORLD.simulationChunk; ring++) {
            for (let i = 0; i < 8; i++) {
                const angle = i * Math.PI / 4;
                candidates.push({
                    x: Math.round(start.x + DMath.cos(angle) * ring * OPEN_WORLD.simulationChunk),
                    y: Math.round(start.y + DMath.sin(angle) * ring * OPEN_WORLD.simulationChunk),
                });
            }
        }
        for (let i = candidates.length - 1; i > 0; i--) {
            const j = rng.nextInt(i + 1);
            [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
        }
        const otherVillages = state.villages.filter(v=>v.id!==id&&VillageAffiliation.playerOwned(v)&&v.base.hp>0);
        const otherIds = new Set(otherVillages.map(v=>v.id));
        const threats = [
            ...otherVillages.map(v=>v.base),
            ...state.units.filter(u=>otherIds.has(u.villageId)&&u.hp>0),
        ];
        const previous = state.lastMultiplayerRebuild?.boardId === state.boardId ? state.lastMultiplayerRebuild : null;
        const safe = point =>
            point.x >= PORTAL.exitSearchRadius && point.y >= PORTAL.exitSearchRadius &&
            point.x <= OPEN_WORLD.boardSize - PORTAL.exitSearchRadius &&
            point.y <= OPEN_WORLD.boardSize - PORTAL.exitSearchRadius &&
            FieldMetric.DISTANCE(point,state.base)>=REBUILD_SPAWN_MIN_SHIFT &&
            (!previous || FieldMetric.DISTANCE(point,previous)>=REBUILD_SPAWN_MIN_SHIFT) &&
            threats.every(actor=>FieldMetric.DISTANCE(point,actor)>=REBUILD_SPAWN_PLAYER_CLEARANCE) &&
            portals.every(portal=>FieldMetric.DISTANCE(point,portal)>=OPEN_WORLD.portalClearance) &&
            (state.clearedRegions.includes(state.boardId) ||
                strongholds.every(site=>FieldMetric.DISTANCE(point,site)>=OPEN_WORLD.starter.protectedRadius));
        for (const point of candidates) {
            if (!safe(point)) continue;
            const plan = portalMovement.planLocalArrival(state,point,army,{...state.base,heading:0,dir:0},id);
            if (plan&&safe(plan.base)) return plan;
        }
        return null;
    }
    static soloRebuildPositions(state, definition) {
        const opening = ExpeditionOpening.campaignOpening(definition);
        const record = CampaignBoards.record(state);
        const radius = OPEN_WORLD.starter.protectedRadius;
        const extent = (base) => {
            const shape = VillageFrame.shape(base);
            return DMath.hypot(shape.halfWidth, shape.halfHeight);
        };
        const deck = extent(state.base);
        const threats = [];
        function add(actor, reach) {
            if (actor.hp <= 0 || !FactionRelations.opponents(state.base, actor)) return;
            const margin = deck + reach;
            if (FieldMetric.DISTANCE(actor, opening) <= radius + margin + OPEN_WORLD.exclusion)
                threats.push({ actor, margin });
        }
        for (const { base } of BoardPopulation.villages(record)) add(base, extent(base) + MAX_TURRET_RANGE);
        for (const unit of BoardPopulation.units(record)) add(unit, unit.radius + unitRange(unit));

        // Prefer the usual opening when clear. In a crowded area maximize the
        // shortest gap to enemy fire, keeping nearer points first on ties.
        function clearance(point) {
            let gap = OPEN_WORLD.exclusion;
            for (const { actor, margin } of threats)
                gap = Math.min(gap, FieldMetric.DISTANCE(actor, point) - margin);
            return gap;
        }
        return PortalMovement.positions(opening, radius)
            .map((point) => ({ point, gap: clearance(point) }))
            .sort((a, b) => b.gap - a.gap)
            .map(({ point }) => point);
    }
}

class SettlementEcology {
    static #owners = new WeakMap();
    #board;
    static for(board) {
        let owner = SettlementEcology.#owners.get(board);
        if (!owner) { owner = new SettlementEcology(board); SettlementEcology.#owners.set(board, owner); }
        return owner;
    }
    constructor(board) { this.#board = board; }
    deploySettlements(chunks, remote = []) {
        const state = this.#board;
        for (const v of state.villages) {
            if (!v.pendingRoster || (!remote.includes(v.id) && !chunks.has(EcologyGrid.chunk(v.base.x, v.base.y)))) continue;
            delete v.pendingRoster;
            villageSquads.for(v).seed();
        }
    }
    advanceDistantVillages() {
        const state = this.#board;
        const record = CampaignBoards.record(state), ec = record.ecology;
        const stride = CONFIG.tickRate;
        const batch = ec.dormantVillages.filter(({ village: v, units }) =>
            v.villageSlot != null && v.villageSlot % stride === state.tick % stride &&
            RegionAuthority.ownsDormantTurn(state, v, units, OPEN_WORLD.simulationChunk));
        if (!batch.length) return;
        const rt = boardRuntimes.for(state);
        const live = record.units, villages = record.villages, sleeping = ec.dormantVillages;
        for (const entry of batch) {
            const v = entry.village;
            // No catch-up for elapsed time on other boards.
            const ticks = Math.min(stride, state.tick - (v.lastFieldTick ?? 0));
            if (ticks <= 0) continue;
            v.lastFieldTick = state.tick;
            record.villages = villages.concat(v);
            record.units = live.concat(entry.units);
            ec.dormantVillages = sleeping.filter(e => e !== entry);
            try {
                if (v.pendingRoster) {
                    delete v.pendingRoster;
                    villageSquads.for(v).seed();
                }
                for (let i = 0; i < ticks; i++) {
                    v.recallRemaining = TIME.advance(v.recallRemaining);
                    villageOrders.for(v).workshop.advance(state.tick - ticks + i + 1);
                    v.policyAcc = TIME.every(v.policyAcc, TIMING.settlementPolicyMs, () => SettlementAutonomy.for(v).settlementPolicy());
                }
                entry.units = SettlementEcology.for(state).moveDistantVillage(rt, v, ticks);
                BoardPopulation.invalidateDormant(entry);
            } finally {
                record.units = live;
                record.villages = villages;
                ec.dormantVillages = sleeping;
            }
        }
    }
    moveDistantVillage(rt, v, ticks) {
        const state = this.#board;
        const { base } = v;
        TacticalPicture.for(state).buildSpatial(rt);
        if (v.order.type === 'attack') VillageRouteMotor.for(v.base).advanceAttack(v, rt);
        const dt = ticks * TIME.stepMs;
        const desired = VillageRouteMotor.for(v.base).goal(v, rt, dt);
        const terrain = rt.villageNavigation.for(base).terrain;
        const motion = { x: base.x, y: base.y, heading: VillageFrame.heading(base) };
        if (desired.x !== base.x || desired.y !== base.y || desired.turnTo != null) {
            const heading = VillageFrame.turnHeading(motion.heading, desired.turnTo ?? base.dir, dt);
            terrain.advancePose(base, { ...desired, heading }, motion);
            const next = { ...base, ...motion };
            if (BoardPopulation.villages(CampaignBoards.record(state)).some(other => other !== v && VillageHull.separation(other.base, next))) {
                motion.x = base.x;
                motion.y = base.y;
                motion.heading = VillageFrame.heading(base);
            }
        }
        const dx = motion.x - base.x, dy = motion.y - base.y;
        base.moving = !!(dx || dy);
        if (base.moving && base.overclock)
            villageEconomy.spend(v, { parts: 0, energy: base.overclock * CONFIG.buildings.engine.energyPerSecond * dt / 1000 }, 'engine');
        if (base.target && !base.moving && motion.heading === VillageFrame.heading(base)) {
            if (!VillageRouteMotor.for(v.base).recover(v, rt)) VillageRouteMotor.for(v.base).stop(v);
        }
        base.x = motion.x;
        base.y = motion.y;
        base.heading = motion.heading;
        salvageFleet.for(v).schedule(rt);
        const residents = state.units.filter(u => VillageAffiliation.owned(v, u));
        for (const u of residents) {
            const job = u.type === 'worker' && (u.nodeId != null || u.carry) && TIME.done(v.recallRemaining);
            let x = u.x + dx, y = u.y + dy;
            if (job && u.hp > 0) {
                let goal = salvageFleet.for(v).workerGoal(rt, u);
                for (let i = 1; i < ticks && u.action === 'mine' && u.nodeId != null; i++)
                    goal = salvageFleet.for(v).workerGoal(rt, u);
                if (goal && !goal.followBase) {
                    const dest = UnitLocomotion.for(u).directStep(goal.x, goal.y, CONFIG.units.worker.speed, dt);
                    x = dest.x; y = dest.y;
                }
            }
            if (u.type === 'worker') salvageFleet.for(v).roster.assign(u);
            if (x !== u.x || y !== u.y) {
                rt.surface.advance(u.x, u.y, x, y, u.radius, null, false, rt.motion);
                u.x = rt.motion.x; u.y = rt.motion.y;
            }
        }
        return residents;
    }
    discoverVillages() {
        const state = this.#board;
        if (!rulesOf(state).discovery || !CampaignBoards.onPlayerBoard(state)) return;
        const viewers = rulesOf(state).players(state);
        for (const v of state.villages)
            if (v.style && viewers.some(viewer => CampaignBoards.isOpen(state) ? CampaignNeighborhood.visible(viewer,v.base) : FieldMetric.DISTANCE(viewer.base,v.base)<850)) v.discovered=true;
    }
}

class SettlementAutonomy {
    static #owners = new WeakMap();
    #village;
    static for(village) {
        let owner = SettlementAutonomy.#owners.get(village);
        if (!owner) { owner = new SettlementAutonomy(village); SettlementAutonomy.#owners.set(village, owner); }
        return owner;
    }
    constructor(village) { this.#village = village; }
    settlementPolicy(allowJump = false) {
        const v = this.#village;
        if (v.stronghold || v.pendingRoster) return;
        const world = VillageAffiliation.worldOf(v);
        // On the starter board, do not add surprise jump pressure to the first portal trip.
        // Directly engaging a roaming village there still enables the same combat action.
        const challenges = (player) => player.order?.type === 'attack' && player.order.targetId === v.id;
        const starterChallenge = world.multiplayer
            ? CampaignBoards.record(v).villages.some((player) => VillageAffiliation.playerOwned(player) && challenges(player))
            : challenges(world);
        const canChooseJump = allowJump && v.villageSlot != null && rulesOf(v).villageJump &&
            CampaignBoards.isOpen(world) && (ExpeditionInspection.getCampaignBoard(v) !== 0 || starterChallenge);
        const options = canChooseJump ? {
            finishShotClear: (origin, target, range) => CombatReach.canStrike(boardRuntimes.for(v), origin, target, range),
            jumpAllowed: (landing) => {
                const terrain = boardRuntimes.for(v).villageNavigation.for(v.base).terrain;
                const facing = { ...v.base, heading: landing.heading };
                const out = { x: v.base.x, y: v.base.y, heading: VillageFrame.heading(v.base) };
                terrain.advancePose(v.base, facing, out);
                if (Math.abs(VillageFrame.headingDelta(out.heading, landing.heading)) > 0.01) return false;
                terrain.advancePose(facing, landing, out);
                return DMath.hypot(landing.x - out.x, landing.y - out.y) < 1;
            },
        } : undefined;
        for (const command of VillageAI.commands(v, v.brain, options)) {
            applyCommand(v, command);
            if (command.type === 'buildRect') {
                v.style = SettlementProfile.styleOf(v.buildings, v.brain.style);
                if (!v.identity) v.name = SETTLEMENT_STYLES[v.style].label[0];
            }
        }
    }
    deployBattleDeck(deck, x, y, heading) {
        const v = this.#village;
        const grid = SettlementProfile.grid(DeckShape.level(deck));
        const maxHp = deck.maxHp ?? villageMaxHp(grid.stage);
        const hp = FieldMetric.clamp(deck.hp ?? maxHp, 0, maxHp);
        Object.assign(v.base, grid, { x, y, hp, maxHp, heading, dir: heading });
        v.base.radius = VillageFrame.shape(v.base).halfWidth;
        Object.assign(v.order, { x, y });
        const roster = [];
        let radius = 0;
        for (const cell of deck.buildings) {
            const building = makeBuilding(v, cell.type, cell.col, cell.row);
            if (cell.cells) building.cells = cell.cells.map(({ col, row }) => ({ col, row }));
            v.buildings.push(building);
            const squad = UnitDefinition.squad(building);
            if (!squad) continue;
            const count = FieldMetric.clamp(cell.count ?? squad.capacity, 0, squad.capacity);
            for (let i = 0; i < count; i++) {
                const unit = addUnit(v, squad.type, 0, x, y, {
                    buildingId: building.id, formationSlot: roster.length, level: cell.level ?? 1, dir: heading,
                });
                CombatVitals.for(unit).restoreRatio(cell.hpRatio ?? 1);
                roster.push(unit);
                radius = Math.max(radius, unit.radius);
            }
        }
        VillageWallet.for(v.resources).setParts(0);
        syncStorage(v);
        VillageWallet.for(v.resources).setEnergy(FieldMetric.clamp(deck.energy ?? v.energyCap, 0, v.energyCap));
        // A fresh encounter starts in the same formation used by a normal rally.
        const layout = RallyFormation.layout(v, roster, VillageFrame.shape(v.base), radius, FOLLOW);
        boardRuntimes.for(v).formationLayouts.set(v.base, layout);
        for (const unit of roster) {
            const offset = layout.offsets.get(unit.id);
            VillageFrame.toWorld(v.base, offset.x, offset.y, unit);
            unit.homeX = unit.x;
            unit.homeY = unit.y;
        }
    }
}

class FieldPublication {
    static #owners = new WeakMap();
    #village;
    static for(village) {
        let owner = FieldPublication.#owners.get(village);
        if (!owner) { owner = new FieldPublication(village); FieldPublication.#owners.set(village, owner); }
        return owner;
    }
    constructor(village) { this.#village = village; }
    event(type, text, details = {}) {
        const state = this.#village;
        if (!hasOutput(state) || !CampaignBoards.onPlayerBoard(state)) return;
        const { perPlayerState } = rulesOf(state);
        if (state.world && (state.id !== 0 || rulesOf(state).multiplayer) && !(perPlayerState && VillageAffiliation.playerOwned(state))) return;
        playerEvents.emit(state, type, text, { ...(perPlayerState && { villageId: VillageAffiliation.ownerId(state) }), ...details });
    }
    attackEffect(type, attackKind, sourceId, x, y, details) {
        const state = this.#village;
        effect(state, type, x, y, { attackKind, sourceId, side: 1, ...details });
    }
}

class OpenBoardPopulation {
    static #owners = new WeakMap();
    #board;
    static for(board) {
        let owner = OpenBoardPopulation.#owners.get(board);
        if (!owner) { owner = new OpenBoardPopulation(board); OpenBoardPopulation.#owners.set(board, owner); }
        return owner;
    }
    constructor(board) { this.#board = board; }
    camp(rng, x, y, count, loot) {
        const state = this.#board;
        for (let i = 0; i < count; i++) {
            const angle = i * 2.399963229728653 + (rng.nextUint32() / 4294967296) * 0.4;
            const radius = 15 + Math.sqrt(i + 1) * 17;
            const type = i % 8 === 7 ? 'shield' : i % 5 === 4 ? 'ranged' : 'melee';
            const unit = addUnit(
                state,
                type,
                1,
                x + DMath.cos(angle) * radius,
                y + DMath.sin(angle) * radius,
                { board: Math.floor(x / 2100), ...(loot !== undefined && { loot }) },
            );
            unit.homeX = unit.x;
            unit.homeY = unit.y;
        }
    }
    refillDeposits(chunks = null) {
        const state = this.#board;
        const deposits = CampaignBoards.isOpen(state) ? CampaignBoards.definition(state).deposits : DEPOSITS;
        for (const node of state.nodes) {
            if (node.deposit === undefined || (chunks && !chunks.has(EcologyGrid.chunk(node.x, node.y)))) continue;
            const { perSecond, max } = deposits[node.deposit];
            node.parts = Math.min(max, node.parts + perSecond);
        }
    }
    serviceOpenBoard(initial = false, chunks = CampaignNeighborhood.simulationChunks(this.#board)) {
        const state = this.#board;
        const record = CampaignBoards.record(state), ecology = record.ecology, now = state.elapsedMs;
        const def = CampaignBoards.definition(state);
        const width = OPEN_WORLD.boardSize / OPEN_WORLD.simulationChunk;
        const zones = new Set();
        for (const key of chunks) zones.add(EcologyGrid.zone(
            (key % width + 0.5) * OPEN_WORLD.simulationChunk,
            (Math.floor(key / width) + 0.5) * OPEN_WORLD.simulationChunk,
        ));
        const near = (point) => chunks.has(EcologyGrid.chunk(point.x, point.y));
        const habitatEligible = (habitat) => {
            if (habitat.regionAbsent || (VillageAffiliation.worldOf(state).multiplayer && !RegionAuthority.owns(VillageAffiliation.worldOf(state),habitat.regionZone))) return false;
            if (initial) return true;
            return near(def.habitats[habitat.id].home) || zones.has(habitat.zoneId);
        };
        const roaming = rulesOf(state).roamingVillages;
        const villageEligible = (slot) => !slot.regionAbsent && (!VillageAffiliation.worldOf(state).multiplayer || RegionAuthority.owns(VillageAffiliation.worldOf(state),slot.regionZone)) && (initial || roaming || near(def.villages[slot.id].home));
        const habitatDue = WorldEcology.for(ecology).hasDueHabitats(now, habitatEligible);
        const villageDue = WorldEcology.for(ecology).hasDueVillages(now, villageEligible);
        if (!habitatDue && !villageDue) return;
        const adapter = new BoardSpawnSession(state, def, boardRuntimes.for(state), { playerOwned: VillageAffiliation.playerOwned, actorRadiusLimit: FieldMetric.actorRadiusLimit, addUnit, makeSettlement });
        if (villageDue) WorldEcology.for(ecology).serviceVillages(def, now, adapter.village, villageEligible);
        adapter.refreshChunks();
        if (habitatDue) WorldEcology.for(ecology).serviceHabitats(def, now, adapter.habitat, habitatEligible);
    }
    placeBoardDeposits(definition) {
        const state = this.#board;
        for (const spot of definition.deposits) addNode(state, spot.x, spot.y, spot.max, 1, { deposit: spot.id });
    }
    placeBoardStronghold(definition, site) {
        const state = this.#board;
        makeSettlement(state, site, SettlementProfile.forCamp(definition.boardId, 3, 0, definition.seed));
    }
    initializeOpenBoard(id, player = null, preferred = null) {
        const state = this.#board;
        if (CampaignBoards.record(state, id)) return CampaignBoards.record(state, id);
        if (state.multiplayer?.region && RegionGrid.board(id).some(z=>!RegionAuthority.owns(state,z))) throw new Error('Board initialization requires full board authority');
        const record = CampaignBoards.for(state).newRecord(id), def = CampaignBoards.definition(state, id);
        if(state.multiplayer) {
            RegionAuthority.for(state).stampBoard(record.boardId,def);
            RegionAuthority.for(state).registerInitializedBoard(id);
        }
        CampaignBoards.for(state).withBoard(id, () => {
            if (player) {
                player.boardId = id;
                player.base.boardId = id;
                const plan = portalMovement.planLocalArrival(state, preferred ?? def.start, []) ?? portalMovement.planLocalArrival(state, def.start, []);
                if (!plan) throw new Error('No initial player placement');
                Object.assign(player.base, plan.base);
                setBaseDestination(player.base);
                villageOrders.for(player).follow(player.base.x, player.base.y);
                villageOrders.for(player).clearRecall();
                record.villages.push(player);
                villageSquads.for(player).seed();
            }
            OpenBoardPopulation.for(state).placeBoardDeposits(def);
            if (!state.clearedRegions.includes(id))
                for (const site of def.strongholds) OpenBoardPopulation.for(state).placeBoardStronghold(def, site);
            OpenBoardPopulation.for(state).serviceOpenBoard(true, CampaignNeighborhood.simulationChunks(state));
            CampaignBoards.population(state).activate(state);
            CampaignBoards.population(state).settle(state, (u) => salvageFleet.for(state).roster.assign(u), true);
        });
        return record;
    }
    initializeOpenCampaign(generation) {
        const state = this.#board;
        const player = state.villages[0];
        CampaignBoards.for(state).start(CONFIG, 0, generation);
        const def = CampaignBoards.definition(state, 0);
        OpenBoardPopulation.for(state).initializeOpenBoard(0, player, ExpeditionOpening.campaignOpening(def));
        return state;
    }
}

class ExpeditionOpening {
    static visitCampPosts(camp, visit) {
        for (const { type, count, offsetX, spacing, rows = count, specialists } of camp.ranks) {
            for (let index = 0; index < count; index++) {
                const column = Math.floor(index / rows);
                const inColumn = Math.min(rows, count - column * rows);
                visit(
                    specialists?.[index] ?? type,
                    offsetX + column * spacing,
                    ((index % rows) - (inColumn - 1) / 2) * spacing,
                );
            }
        }
    }
    static campaignOpening({ start, deposits, jumpTarget, starter }) {
        if (!starter || !jumpTarget) return start;
        const mine = deposits.reduce((a, b) => FieldMetric.DISTANCE(a, start) <= FieldMetric.DISTANCE(b, start) ? a : b);
        const opening = OPEN_WORLD.starter;
        const advance = FieldMetric.clamp(FieldMetric.DISTANCE(start, mine) - opening.mineClearance, 0, opening.advance);
        const distance = FieldMetric.DISTANCE(start, jumpTarget);
        return {
            x: Math.round(start.x + (jumpTarget.x - start.x) * advance / distance),
            y: Math.round(start.y + (jumpTarget.y - start.y) * advance / distance),
        };
    }
    static initialGameState(mode, seed) {
        return {
            schema: SAVE_FORMAT,
            mode,
            seed: seed >>> 0,
            tick: 0,
            elapsedMs: 0,
            revision: 1,
            nextId: 0,
            status: 'playing',
            resources: { parts: mode === 'campaign' ? 150 : 50, energy: 50 },
            energyCap: 100,
            base: {
                x: 400,
                y: 850,
                hp: VILLAGE_GROWTH.initialHp,
                maxHp: VILLAGE_GROWTH.initialHp,
                ...SettlementProfile.grid(1),
                compactGrid: true,
                target: null,
                moving: false,
                dir: 0,
                heading: 0,
                turnBlockedMs: 0,
                route: null,
            },
            units: [],
            nodes: [],
            buildings: [],
            unlockedBoard: 0,
            effects: [],
            projectiles: [],
            events: [],
            stats: { kills: 0, losses: 0, partsCollected: 0, produced: 0 },
            order: { type: 'follow', x: 400, y: 850, targetId: null },
            recallRemaining: 0,
            aiAcc: 0,
            powerAcc: 0,
        };
    }
    static createBattleWorld({ a, b, distance = 750 }) {
        const world = ExpeditionOpening.initialGameState('battle', CONFIG.seed);
        WorldVillageDirectory.for(world).initializeWorld();
        suppressOutput(world);
        const opponent = { id: WorldVillageDirectory.for(world).nextId(), factionId: FactionRelations.village(0) };
        const fresh = ExpeditionOpening.initialGameState(world.mode, world.seed);
        for (const key of VILLAGE_FIELDS) opponent[key] = fresh[key];
        world.villages.push(WorldVillageDirectory.for(world).attachVillage(opponent));
        const { width, height } = VillageAffiliation.getWorldMap(world);
        // Short AI trials can start within closing distance of both hulls.
        const halfWidth = deck => VillageFrame.shape({ ...SettlementProfile.grid(DeckShape.level(deck)), compactGrid: true }).halfWidth;
        const gap = FieldMetric.clamp(distance, halfWidth(a) + halfWidth(b) + 100, width / 2);
        SettlementAutonomy.for(world.villages[0]).deployBattleDeck(a, (width - gap) / 2, height / 2, 0);
        SettlementAutonomy.for(opponent).deployBattleDeck(b, (width + gap) / 2, height / 2, Math.PI);
        world.order = { type: 'attack', targetId: opponent.id, x: opponent.base.x, y: opponent.base.y };
        return world;
    }
    static createGame({ mode = 'campaign', seed = CONFIG.seed, armySize = 100, idBase = 0, campaignGeneration = CAMPAIGN_TERRAIN_GENERATION } = {}) {
        if (!['campaign', 'showcase'].includes(mode)) throw new Error('Unknown game entry: ' + mode);
        const state = ExpeditionOpening.initialGameState(mode, seed);
        state.nextId=idBase;
        WorldVillageDirectory.for(state).initializeWorld();
        if (mode === 'campaign') state.portalWorld = true;
        new VillageOpeningRoster(state).install();
        if (mode === 'campaign') return OpenBoardPopulation.for(state).initializeOpenCampaign(campaignGeneration);
        if (mode === 'showcase') {
            state.base.x = 560;
            state.base.y = 880;
            state.base.stage = 2;
            state.base.cols = 10;
            state.base.rows = 6;
            CombatVitals.for(state.base).initializeFull(4500);
            state.resources = { parts: 3000, energy: 200 };
            state.energyCap = 200;
            state.buildings.push(
                makeBuilding(state, 'generator', 6, 0),
                makeBuilding(state, 'range', 0, 2),
                makeBuilding(state, 'piercerHall', 5, 3),
                makeBuilding(state, 'radar', 7, 4),
                makeBuilding(state, 'shieldHall', 4, 0),
            );
            const count = FieldMetric.clamp(Math.floor(armySize), 20, MAX_VILLAGE_UNITS);
            for (let i = 0; i < count; i++) {
                const type = [
                    'melee',
                    'ranged',
                    'shield',
                    'charger',
                    'melee',
                    'artillery',
                    'ranged',
                    'piercer',
                    'electric',
                    'repair',
                ][i % 10];
                const columns = count > 200 ? 20 : 10;
                const x = 710 + (i % columns) * 21;
                const y = 570 + Math.floor(i / columns) * 22;
                addUnit(state, type, 0, x, y);
            }
            OpenBoardPopulation.for(state).camp(new SeededPRNG(state.seed), 1170, 840, count);
            state.order = { type: 'attack', x: 1200, y: 850, targetId: null };
        }
        state.base.radius = VillageFrame.shape(state.base).halfWidth;

        return state;
    }
}

class MultiplayerImage {
    static #owners = new WeakMap();
    #world;
    static for(world) {
        let owner = MultiplayerImage.#owners.get(world);
        if (!owner) { owner = new MultiplayerImage(world); MultiplayerImage.#owners.set(world, owner); }
        return owner;
    }
    constructor(world) { this.#world = world; }
    multiplayerSnapshotData() {
        const world = this.#world;
        if (!world.multiplayer) throw new Error('Not a multiplayer expedition');
        for(const record of world.openWorld.boards)if(record)RegionAuthority.for(world).stampBoard(record.boardId,CampaignBoards.definition(world,record.boardId));
        const { events, ...state } = world;
        const travels = world.multiplayer.players.flatMap(({id}) => {
            const travel=portalCrossings.get(ExpeditionRoster.player(world,id));
            if (!travel) return [];
            return [{ id, data: travel.networkData() }];
        });
        return { state, travels };
    }
    snapshotMultiplayer() {
        const world = this.#world;
        return JSON.parse(MultiplayerImage.for(world).serializeMultiplayerCheckpoint());
    }
    serializeMultiplayerCheckpoint(replacer) {
        const world = this.#world;
        return JSON.stringify(MultiplayerImage.for(world).multiplayerSnapshotData(), replacer);
    }
    multiplayerRegionReport() {
        const world = this.#world;
        const extra=[];
        const margin=OPEN_WORLD.activeRadius+(OPEN_WORLD.retentionChunks+1)*OPEN_WORLD.simulationChunk;
        const seenBoards=new Set(world.multiplayer.region?.initializedBoards??[]);
        for(const record of world.openWorld.boards)if(record) {
            seenBoards.add(record.boardId);RegionAuthority.for(world).stampBoard(record.boardId,CampaignBoards.definition(world,record.boardId));
        }
        for(const {id} of world.multiplayer.players) {
            const v=ExpeditionRoster.player(world,id);
            if(v.status==='defeat')extra.push({id,boardId:v.boardId,point:CampaignBoards.definition(world,v.boardId).start,
                radius:margin+REBUILD_SPAWN_RADIUS+PORTAL.exitSearchRadius+OPEN_WORLD.portalClearance});
            if (hasFacility(v, 'radar')) extra.push({
                id, boardId: v.boardId, point: v.base, radius: CONFIG.buildings.radar.scanRadius,
            });
            const travel=portalCrossings.get(v);
            for(const portal of CampaignBoards.portals(v)) {
                if(travel?.to!==portal.to&&FieldMetric.DISTANCE(v.base,portal)>PORTAL.radius+2*OPEN_WORLD.simulationChunk)continue;
                extra.push({id,boardId:portal.to,point:portal.exit,radius:margin+OPEN_WORLD.portalClearance,whole:!seenBoards.has(portal.to)});
            }
        }
        const report=RegionAnalysis.analyze(world,extra);
        // Entry-zone metadata is available even when board zero has no local shards.
        report.entryZones=RegionGrid.around(0,CampaignBoards.definition(world,0).start,margin+OPEN_WORLD.portalClearance);
        report.clearedBoards=[...world.clearedRegions].sort((a,b)=>a-b);
        return report;
    }
    configureMultiplayerRegion(group, zones, initializedBoards) {
        const world = this.#world;
        const next=MultiplayerRestore.restoreMultiplayer(RegionSnapshot.project(MultiplayerImage.for(world).snapshotMultiplayer(),group,zones,initializedBoards));
        for(const board of next.openWorld.boards)if(board)
            CampaignBoards.for(next).withBoard(board.boardId,()=>CampaignBoards.population(next).settle(next,u=>salvageFleet.for(next).roster.assign(u),true));
        return next;
    }
    recoverAbandonedMultiplayerRegions(zones, epoch, initializedBoards) {
        const world = this.#world;
        if(!zones.length)return world;
        const replacement=ExpeditionRoster.createWorld({seed:world.seed,playerId:'__abandoned__',idBase:epoch*REGION_ID_STRIDE});
        replacement.tick=world.tick;replacement.elapsedMs=world.elapsedMs;
        replacement.clearedRegions=[...world.clearedRegions];
        for(const id of initializedBoards)if(id!==0&&RegionGrid.board(id).some(z=>zones.includes(z)))OpenBoardPopulation.for(replacement).initializeOpenBoard(id);
        // Abandoned NPCs may regenerate, but do not restore a cleared world objective.
        for(const board of replacement.openWorld.boards)if(board&&world.clearedRegions.includes(board.boardId)) {
            new BoardPopulation(board).removeClearedStrongholds();
        }
        const cold=RegionSnapshot.abandoned(MultiplayerImage.for(replacement).snapshotMultiplayer(),zones,epoch,initializedBoards);
        return MultiplayerRestore.composeMultiplayerRegions([MultiplayerImage.for(world).snapshotMultiplayer(),cold]);
    }
}

class MultiplayerRestore {
    static restoreMultiplayer(snapshot) {
        const {state:world,travels} = JSON.parse(JSON.stringify(snapshot));
        if (world?.mode !== 'multiplayer' || world.schema !== MULTIPLAYER_FORMAT ||
            !Number.isSafeInteger(world.tick) || world.tick < 0 ||
            !Array.isArray(world.openWorld?.boards) || world.openWorld.boards.length!==CONFIG.boards.length ||
            !Array.isArray(world.multiplayer?.players) || !world.multiplayer.players.length ||
            world.multiplayer.players.length> MULTIPLAYER_MAX_PLAYERS || !Array.isArray(travels)) throw new Error('Invalid multiplayer state');
        const roster=world.multiplayer.players;
        if (new Set(roster.map(p=>p.id)).size!==roster.length || new Set(roster.map(p=>p.villageId)).size!==roster.length)
            throw new Error('Duplicate player');
        CampaignBoards.for(world).attach(CONFIG);
        for (const board of world.openWorld.boards) if (board) {
            if (!BoardEncounterLeases.valid(board.ecology, world.elapsedMs, board.boardId))
                throw new Error('Invalid shared encounter lease');
            const villages = BoardPopulation.villages(board);
            CampaignSave.squads(villages, BoardPopulation.units(board), BoardPopulation.projectiles(board), board, world, Boolean(world.multiplayer.region));
            for (const v of villages) WorldVillageDirectory.for(world).attachVillage(v);
        }
        for(const record of world.openWorld.boards)if(record)RegionAuthority.for(world).stampBoard(record.boardId,CampaignBoards.definition(world,record.boardId));
        const players=roster.map(p=>ExpeditionRoster.player(world,p.id));
        if (players.some(v=>!v||!MULTIPLAYER_PLAYER_FACTIONS.includes(v.factionId)||!VillageIntelContract.player(v,world)) ||
            new Set(players.map(v=>v.factionId)).size!==players.length) throw new Error('Invalid multiplayer roster');
        WorldVillageDirectory.for(world).attachPlayerFields();
        world.events=[];
        for (const {id,data} of travels) {
            const player=ExpeditionRoster.player(world,id);
            if (!player || !data.navSpec || !Array.isArray(data.yielding)) throw new Error('Invalid portal transfer');
            portalMovement.restore(player, data);
        }
        return world;
    }
    static hasMultiplayerRegionAuthority(world) {
        if(!world.multiplayer?.region || world.multiplayer.region.zones.length===ALL_ZONES.length)return true;
        return MultiplayerImage.for(world).multiplayerRegionReport().required.every(z=>RegionAuthority.owns(world,z));
    }
    static composeMultiplayerRegions(snapshots) {
        return MultiplayerRestore.restoreMultiplayer(RegionSnapshot.compose(snapshots));
    }
}

class ExpeditionInspection {
    static boardAt(state, x) {
        if (CampaignBoards.isOpen(state)) return x >= 0 && x < OPEN_WORLD.boardSize ? CampaignBoards.processingBoard(state) : -1;
        const map = VillageAffiliation.getWorldMap(state);
        if (rulesOf(state).singleBoard) return x >= 0 && x <= map.width ? 0 : -1;
        for (const board of map.boards) if (x >= board.x && x <= board.x + board.w) return board.id;
        return -1;
    }
    static getCampaignBoard(state, x = state.base.x) {
        if (!rulesOf(state).expedition) return 0;
        if (CampaignBoards.isOpen(state)) return CampaignBoards.processingBoard(state);
        const id = ExpeditionInspection.boardAt(state, x);
        return id >= 0 ? id : FieldMetric.clamp(Math.floor((x + 150) / 2100), 0, CONFIG.boards.length - 1);
    }
    static getRegionStrongholdName(boardId) {
        return STRONGHOLDS.find(site => site.board === boardId)?.name ?? null;
    }
    static villageLoot(state, site, layout = site.buildings, fullPower) {
        const board = site.boardId ?? site.board;
        const slot = site.villageSlot;
        const siteDef = slot == null ? null : CampaignBoards.definition(state, board).villages[slot];
        const profile = siteDef ? SettlementProfile.forSite(board, siteDef, VillageAffiliation.worldOf(state).seed)
            : SettlementProfile.forCamp(board, 3, 0, VillageAffiliation.worldOf(state).seed);
        if (slot == null) return profile.loot;
        return SettlementProfile.loot(profile, layout, fullPower ?? CombatPower.ofVillage({ buildings: layout }, []).full, CONFIG.buildings);
    }
    static getRegionalStronghold(state) {
        if (state.expeditionDisplay) return state.stronghold;
        const world = VillageAffiliation.worldOf(state);
        if (!CampaignBoards.isOpen(world) || !rulesOf(world).expedition) return null;
        const boardId = ExpeditionInspection.getCampaignBoard(state);
        const site = CampaignBoards.definition(world, boardId).strongholds[0];
        if (!site) return null;
        const cleared = world.clearedRegions.includes(boardId);
        const village = cleared ? null : BoardPopulation.villages(CampaignBoards.record(world, boardId)).find((v) =>
            v.base.hp > 0 && v.stronghold,
        );
        const point = village?.base ?? site;
        return { boardId, name: site.name, x: point.x, y: point.y, id: village?.id ?? null,
            loot: ExpeditionInspection.villageLoot(state, site), cleared };
    }
    static getPortalTravel(state) {
        if (state.expeditionDisplay) return state.portalTravel;
        const travel = VillageAffiliation.portalFor(state.world ? state : VillageAffiliation.worldOf(state).multiplayer ? VillageAffiliation.primaryPlayer(state) : state);
        return travel ? { to: travel.to, waiting: travel.waiting, ...(travel.held && { held: true }) } : null;
    }
    static getVillagePath(state) {
        if (state.expeditionDisplay) return state.route;
        const { base } = state;
        if (!base?.target) return [];
        const points = [];
        const recovery = base.turnRecovery;
        if (recovery?.steps)
            for (let i = recovery.index; i < recovery.steps.length; i++) {
                const { x, y } = recovery.steps[i];
                if (FieldMetric.DISTANCE(points.at(-1) ?? base, { x, y }) > 1 / FP) points.push({ x, y });
            }
        const route = base.route;
        if (route && route.stage === FieldMetric.gridStage(base)) {
            const rt = boardRuntimes.peek(CampaignBoards.runtimeKey(VillageAffiliation.worldOf(state)));
            const key = (base.compactGrid ? 'compact:' : '') + route.stage + ':' + (route.axis ?? 'x');
            const grid = VillageAffiliation.portalFor(state)?.nav.grid ?? rt?.villageNavigation.peek(key)?.grid;
            if (grid) {
                for (let i = route.index; i < route.cells.length; ++i) {
                    if (points.length >= ESCORT.pathPreview) return points;
                    const cell = route.cells[i];
                    points.push({ x: grid.centerX(cell), y: grid.centerY(cell) });
                }
            }
        }
        points.push({ x: base.target.x, y: base.target.y });
        return points;
    }
    static getWorldPortals(state) {
        if (!rulesOf(state).expedition) return [];
        if (CampaignBoards.isOpen(state)) return CampaignBoards.portals(state);
        const from = ExpeditionInspection.getCampaignBoard(state);
        return WORLD_LINKS.flatMap(([a, b, pointA, pointB]) => {
            if (from !== a && from !== b) return [];
            const [to, local, remote] = from === a ? [b, pointA, pointB] : [a, pointB, pointA];
            return [{
                from,
                to,
                x: CONFIG.boards[from].x + local[0],
                y: local[1],
                exit: { x: CONFIG.boards[to].x + remote[0], y: remote[1] },
                locked: state.unlockedBoard < to,
            }];
        });
    }
    static launchDeckPose(state, timeMs = state.elapsedMs) {
        const { stage, moving, compactGrid, cols, rows } = state.base;
        return { stage, moving: Boolean(moving), timeMs, ...(compactGrid && { compactGrid, cols, rows }) };
    }
}

class VillageRouteQuery {
    static #owners = new WeakMap();
    #village;
    static for(village) {
        let owner = VillageRouteQuery.#owners.get(village);
        if (!owner) { owner = new VillageRouteQuery(village); VillageRouteQuery.#owners.set(village, owner); }
        return owner;
    }
    constructor(village) { this.#village = village; }
    recoverVillagePosition(rt) {
        const state = this.#village;
        const base = state.base;
        const { terrain } = rt.villageNavigation.for(base);
        if (!terrain.poseClear(base)) {
            // Recover only after an actual rotated-hull overlap (load or expansion).
            const wide = rt.villageNavigation.for(base, 'wide').terrain;
            wide.recover(base.x, base.y, rt.motion);
            if (terrain.poseClear({ ...base, x: rt.motion.x, y: rt.motion.y })) {
                base.x = rt.motion.x; base.y = rt.motion.y;
            } else {
                terrain.recover(base.x, base.y, rt.motion);
                base.x = rt.motion.x; base.y = rt.motion.y; base.heading = 0;
            }
        }
        if (base.target && !terrain.poseClear({ ...base, ...base.target })) setBaseDestination(base);
        else if (base.route?.stage !== FieldMetric.gridStage(base)) base.route = null;
    }
    static commandDestination(state, { type, x, y }) {
        const invalid = { warning: '이곳으로 갈 수 없어요. 기판이나 연결 버스 안쪽을 선택하세요.' };
        if (!Number.isFinite(x) || !Number.isFinite(y)) return invalid;
        const map = VillageAffiliation.getWorldMap(state);
        if (CampaignBoards.isOpen(state) && (x<0||x>=OPEN_WORLD.boardSize||y<0||y>=OPEN_WORLD.boardSize)) return invalid;
        if (rulesOf(state).expedition && ExpeditionInspection.boardAt(state, x) !== ExpeditionInspection.boardAt(state, state.base.x))
            return { warning: '다른 세계로 이동하려면 포털을 이용하세요.' };
        const bridge = map.bridges.find((item) => FieldMetric.containsPoint(item, x, y));
        const lockedBoard = rulesOf(state).regions && map.boards.some(
            (board) => board.id > state.unlockedBoard && FieldMetric.containsPoint(board, x, y),
        );
        if (lockedBoard || (bridge && bridge.id >= state.unlockedBoard))
            return {
                warning:
                    rulesOf(state).expedition
                        ? '다른 세계로 이동하려면 포털을 이용하세요.'
                        : '이곳은 아직 열리지 않았습니다.',
            };

        const rt = boardRuntimes.for(state);
        if (type !== 'move') return rt.field.pointClear(x, y, 12) ? { x, y } : invalid;
        const { terrain } = rt.villageNavigation.for(state.base);
        if (bridge) {
            const inset = VillageFrame.shape(state.base).halfHeight + NAVIGATION.bridgeClearance;
            const safeX = Math.round(x * FP) / FP;
            const safeY = FieldMetric.clamp(
                Math.round(y * FP) / FP,
                bridge.y + inset,
                bridge.y + bridge.h - inset,
            );
            return terrain.poseClear({ ...state.base, x:safeX, y:safeY, heading:0 }) ? { x: safeX, y: safeY } : invalid;
        }
        if (rulesOf(state).expedition) {
            if (x === state.base.x && y === state.base.y) return { x, y };
            const point = TerrainPassage.for(rt).villageApproach(state.base, x, y);
            if (point) return point;
        }
        const destination = { ...state.base, x, y };
        const facing = DMath.atan2(y-state.base.y,x-state.base.x);
        return terrain.poseClear(destination) || terrain.poseClear({ ...destination, heading:facing }) ? { x, y } : invalid;
    }
}



class WorkshopSupply {
    static findBuildingOverlap(state, col, row, w, h) {
        return state.buildings.find(b => {
            for (let y = row; y < row + h; y++)
                for (let x = col; x < col + w; x++)
                    if (FacilityCells.occupies(b, x, y)) return true;
            return false;
        });
    }
    static powerLink(state, building) {
        return state.buildings.some(other => powerConnection(building, other));
    }
    static turretEnergy(state, building, weapon) {
        return weapon.energy * (WorkshopSupply.powerLink(state, building) ? 1 - LINK_SAVING : 1);
    }
    static turretTarget(runtime, building) {
        const target = runtime?.idMap.get(runtime.turretTargets.get(building.id));
        return target?.hp > 0 ? target : null;
    }
    static turretPowerDemand(state) {
        const rt = boardRuntimes.peek(CampaignBoards.runtimeKey(state));
        let turretCount = 0;
        let turretCapacityPerSecond = 0;
        let turretDemandPerSecond = 0;
        let orbitDemandPerSecond = 0;
        for (const building of state.buildings) {
            const weapon = CONFIG.buildings[building.type].weapon;
            if (!weapon || building.progress < 1) continue;
            const demand = (WorkshopSupply.turretEnergy(state, building, weapon) * 1000) / weapon.intervalMs;
            turretCount++;
            turretCapacityPerSecond += demand;
            if (weapon.kind === 'orbit') {
                if (state.base.orbit?.enemyNearby) orbitDemandPerSecond += demand;
            } else if (WorkshopSupply.turretTarget(rt, building)) turretDemandPerSecond += demand;
        }
        return { turretCount, turretCapacityPerSecond, turretDemandPerSecond, orbitDemandPerSecond };
    }
    static getTurretStatus(state, buildingId) {
        if (state.expeditionDisplay) return state.turrets[buildingId] ?? { code: 'missing', reason: 'No turret selected.' };
        const building = state.buildings.find((item) => item.id === buildingId);
        const baseWeapon = CONFIG.buildings[building?.type]?.weapon;
        if (!baseWeapon) return { code: 'missing', reason: '포탑을 선택하세요.' };
        const weapon = { ...baseWeapon, energy: WorkshopSupply.turretEnergy(state, building, baseWeapon) };
        const position = FieldMetric.getBuildingPosition(state.base, building);
        const energyPerSecond = (weapon.energy * 1000) / weapon.intervalMs;
        const result = { weapon, position, energyPerSecond };
        if (building.progress < 1) return { ...result, code: 'building', reason: '건설 중' };
        const rt = boardRuntimes.peek(CampaignBoards.runtimeKey(state));
        if (weapon.kind === 'orbit') {
            if (state.base.orbit?.enemyNearby && building.weapon.fireAcc > 0)
                return { ...result, code: 'active', reason: '고속 회전 중' };
            return state.base.orbit?.enemyNearby ? { ...result, code: 'no-power', reason: '전류 부족' }
                : { ...result, code: 'idle', reason: '저속 회전 중' };
        }
        if (rt?.firedTurrets.has(building.id)) return { ...result, code: 'active', reason: '사격 중' };
        if (!WorkshopSupply.turretTarget(rt, building))
            return { ...result, code: 'idle', reason: '사거리 내 적 없음' };
        if (state.resources.energy < weapon.energy)
            return { ...result, code: 'no-power', reason: '전류 부족' };
        return { ...result, code: 'charging', reason: '다음 사격 준비' };
    }
}

class TacticalPicture {
    static #owners = new WeakMap();
    #village;
    static for(village) {
        let owner = TacticalPicture.#owners.get(village);
        if (!owner) { owner = new TacticalPicture(village); TacticalPicture.#owners.set(village, owner); }
        return owner;
    }
    constructor(village) { this.#village = village; }
    buildSpatial(rt) {
        const state = this.#village;
        rt.spatial.clear();
        rt.idMap.clear();
        rt.live.length = 0;
        rt.liveIndices.length = 0;
        rt.bossUnits.length = 0;
        rt.articulated.length = rt.links.length = 0;
        rt.deadImpacts.length = 0;
        rt.playerCombat.length = 0;
        rt.unitFactions.clear();
        rt.woundedFactions.clear();
        rt.enemyBuckets.clear();
        for (const v of state.villages) {
            rt.idMap.set(v.id, v.base);
        }
        for (const guards of rt.campGuards.values()) guards.length = 0;
        for (let i = 0; i < state.units.length; i++) {
            const unit = state.units[i];
            if (unit.hp <= 0) {
                if (UnitImpactModel.isAirborne(unit) || (DeathDisposition.awaitingFuseBurst(unit) && unit.impact)) rt.deadImpacts.push(unit);
                continue;
            }
            rt.unitFactions.add(unit.factionId);
            if (unit.hp < unit.maxHp) rt.woundedFactions.add(unit.factionId);
            rt.spatial.insert(i, unit.x, unit.y, unit.side);
            rt.idMap.set(unit.id, unit);
            rt.live.push(unit);
            rt.liveIndices.push(i);
            if (unit.boss) {
                rt.bossUnits.push(unit);
                if (ArticulatedBody.of(unit).initialize()) {
                    rt.articulated.push(unit);
                    rt.bodyGroups.set(unit,rt.impulseGroup+rt.articulated.length);
                    rt.bodyIndices.set(unit,i);
                    rt.links.push(...ArticulatedBody.contacts(unit).slice(1));
                }
            }
            if (unit.villageId != null && CONFIG.units[unit.type].damage > 0) {
                rt.playerCombat.push(unit);
            }
            if (unit.campId) {
                rt.campGuards.get(unit.campId).push(unit);
            }
        }
        rt.multipleFactions = rt.unitFactions.size > 1 || state.villages.length > 1;
    }
    nearestEnemy(rt, unit, radius, camp, leash = camp?.leashRadius) {
        const state = this.#village;
        CombatNeighborhood.for(rt).queryHostileUnits(unit, unit.x, unit.y, radius);
        let target = null;
        let best = radius * radius;
        for (const index of rt.nearby) {
            const other = ArticulatedBody.closest(state.units[index],unit);
            if (!FactionRelations.opponents(unit, other) || other.hp <= 0 || (camp && FieldMetric.DISTANCE(other, camp) > leash))
                continue;
            const dx = other.x - unit.x;
            const dy = other.y - unit.y;
            const distance = dx * dx + dy * dy;
            if (distance < best || (distance === best && target && other.id < target.id)) {
                best = distance;
                target = other;
            }
        }
        return target;
    }
    playerTarget(rt, unit) {
        const state = this.#village;
        const profile = CONFIG.units[unit.type].special;
        const reach = Math.max(unitRange(unit), profile?.range ?? 0) + 2;
        const scanRadius = Math.max(260, reach + unit.radius + FieldMetric.actorRadiusLimit(state), UnitSpecialAttacks.leapScanReach(unit, profile, MAX_ACTOR_RADIUS));
        const explicit = state.order.type === 'attack' ? state.order.targetId : null;
        const { x, y, radius } = unit;
        const units = state.units;
        CombatNeighborhood.for(rt).queryHostileUnits(unit, x, y, scanRadius);
        let target = null;
        let best = Infinity;
        for (const index of rt.nearby) {
            const actor = units[index];
            const candidate = ArticulatedBody.closest(actor,unit,actor.id===explicit ? state.order.targetPart : undefined);
            if (candidate.hp <= 0 || !FactionRelations.opponents(unit, candidate)) continue;
            const dx = x - candidate.x;
            const dy = y - candidate.y;
            const lowerDistance = Math.max(Math.abs(dx), Math.abs(dy));
            if (lowerDistance > scanRadius) continue;
            const preference = candidate.id === explicit ? scanRadius : 0;
            // The largest axis delta is a lower bound on distance and therefore on this score.
            const lowerGap = lowerDistance - radius - candidate.radius;
            const lowerScore = (lowerGap <= reach ? 0 : scanRadius * 2) + (lowerGap - preference);
            if (lowerScore > best) continue;
            const distance = DMath.hypot(dx, dy);
            if (distance > scanRadius) continue;
            const gap = distance - radius - candidate.radius;
            const grade = gap <= reach ? 0 : 1;
            const offset = gap - preference;
            const directScore = grade * scanRadius * 2 + offset;
            if (directScore > best || (directScore === best && candidate.id >= target.id)) continue;
            const pathClear = rt.field.segmentClear(
                unit.x,
                unit.y,
                candidate.x,
                candidate.y,
                0,
                null,
                true,
                0,
            );
            const score = pathClear ? directScore : scanRadius * 4 + offset;
            if (score < best || (score === best && candidate.id < target.id)) {
                target = candidate;
                best = score;
            }
        }
        for (const v of state.villages) {
            const core = v.base;
            if (core.hp <= 0 || !FactionRelations.opponents(unit, core)) continue;
            const distance = VillageHull.distance(core, unit);
            const score = distance - unit.radius - (explicit === v.id ? scanRadius : 0);
            if (distance <= scanRadius && score < best && CombatReach.canStrike(rt, unit, core, scanRadius)) {
                target = core;
                best = score;
            }
        }
        return target;
    }
    static campAlert(state, rt, campId, camp) {
        const guards = rt.campGuards.get(campId);
        if (!guards.length) return null;
        const guard = guards[0];
        const alerted = guards.some((unit) => unit.targetId != null);
        const radius = alerted ? camp.leashRadius : camp.aggroRadius;
        CombatNeighborhood.for(rt).queryHostileUnits(guard, camp.x, camp.y, camp.leashRadius);
        let target = null;
        let best = Infinity;
        const consider = (candidate) => {
            if (candidate.hp <= 0 || !FactionRelations.opponents(guard, candidate) || !CombatAwareness.sameBoard(state, guard, candidate)) return;
            const distance = FieldMetric.DISTANCE(candidate, camp);
            if (distance > camp.leashRadius || distance > best) return;
            if (distance > radius && !guards.some((u) => DMath.hypot(u.homeX - candidate.x, u.homeY - candidate.y) <= camp.guardScanRadius)) return;
            if (distance < best || !target || candidate.id < target.id) {
                target = candidate;
                best = distance;
            }
        };
        for (const index of rt.nearby) consider(ArticulatedBody.closest(state.units[index],camp));
        for (const village of state.villages) consider(village.base);
        return target;
    }
    opponentTarget(rt, unit, response, groupTarget) {
        const state = this.#village;
        const def = CONFIG.units[unit.type];
        const reach = unit.boss ? giantPattern(unit).range : Math.max(unitRange(unit), def.special?.range ?? 0);
        const scan = Math.max(COMBAT_AI.scanRadius, reach + MAX_ACTOR_RADIUS, UnitSpecialAttacks.leapScanReach(unit, def.special, MAX_ACTOR_RADIUS));
        let chosen = null;
        let best = Infinity;
        const consider = (target, remote = false) => {
            if (!target || target.hp <= 0 || !FactionRelations.opponents(unit, target)) return;
            if (target.isCore && unit.boss && giantPattern(unit).force === 'pull') return;
            const distance = target.isCore ? VillageHull.distance(target, unit) : FieldMetric.DISTANCE(target, unit);
            if (!remote && distance > scan) return;
            const inRange = distance <= reach + unit.radius + (target.isCore ? 0 : target.radius);
            const directScore =
                distance + (inRange ? 0 : scan) + (target.isCore ? scan * 0.25 : 0) -
                (target.id === unit.targetId ? COMBAT_AI.targetStickiness : 0);
            // A blocked line only increases the score. Skip geometry if even a clear line loses.
            if (directScore > best || (directScore === best && chosen && target.id >= chosen.id) ||
                !CombatReach.withinCombatArea(state, unit, target, response)) return;
            const line = CombatReach.canStrike(rt, unit, target, Infinity);
            // Prefer an enemy that can actually be engaged, then a nearby unit rather than a distant core.
            const score = distance + (line ? 0 : scan * 2) + (inRange ? 0 : scan) +
                (target.isCore ? scan * 0.25 : 0) - (target.id === unit.targetId ? COMBAT_AI.targetStickiness : 0);
            if (score < best || (score === best && target.id < chosen.id)) {
                chosen = target;
                best = score;
            }
        };
        const { x, y, radius, targetId } = unit;
        const units = state.units;
        CombatNeighborhood.for(rt).queryHostileUnits(unit, x, y, scan);
        for (const index of rt.nearby) {
            const target = ArticulatedBody.closest(units[index],unit);
            if (target.hp <= 0 || !FactionRelations.opponents(unit, target)) continue;
            const dx = target.x - x;
            const dy = target.y - y;
            const lowerDistance = Math.max(Math.abs(dx), Math.abs(dy));
            if (lowerDistance > scan) continue;
            const targetReach = reach + radius + target.radius;
            const preference = target.id === targetId ? COMBAT_AI.targetStickiness : 0;
            const lowerScore = lowerDistance + (lowerDistance <= targetReach ? 0 : scan) - preference;
            if (lowerScore > best) continue;
            const distance = DMath.hypot(dx, dy);
            if (distance > scan) continue;
            const rangePenalty = distance <= targetReach ? 0 : scan;
            const directScore = distance + rangePenalty - preference;
            if (directScore > best || (directScore === best && chosen && target.id >= chosen.id) ||
                !CombatReach.withinCombatArea(state, unit, target, response)) continue;
            const visible = rt.field.segmentClear(x, y, target.x, target.y, 0, null, true, 0);
            const score = visible ? directScore : distance + scan * 2 + rangePenalty - preference;
            if (score < best || (score === best && target.id < chosen.id)) {
                chosen = target;
                best = score;
            }
        }
        for (const village of state.villages) consider(village.base);
        if (!chosen || best >= scan * 2) consider(response?.target, true);
        if (!chosen) consider(groupTarget, true);
        return chosen;
    }
    static repairTarget(state, rt, unit, village) {
        const core = village?.base;
        let target = core && core.hp > 0 && core.hp < core.maxHp && FieldMetric.DISTANCE(core, unit) < 350 ? core : null;
        if (!rt.woundedFactions.has(unit.factionId)) return target;
        rt.spatial.queryCircle(unit.x, unit.y, 350, rt.nearby, unit.side);
        for (const index of rt.nearby) {
            const t = state.units[index];
            if (t === unit || t.factionId !== unit.factionId || t.hp <= 0 || t.hp >= t.maxHp || FieldMetric.DISTANCE(t, unit) >= 350 ||
                !village) continue;
            const health = t.hp / t.maxHp,
                best = target ? target.hp / target.maxHp : Infinity;
            if (health < best || (health === best && t.id < target.id)) target = t;
        }
        return target;
    }
    think(rt) {
        const state = this.#village;
        if (rulesOf(state).villageEscort) {
            for (const v of state.villages)
                if (VillageAffiliation.playerOwned(v) && v.base.hp > 0) escortRadar.scan(state.multiplayer ? v : state, rt);
        }
        CombatAwareness.for(state).expire();
        for (const [id, camp] of CAMPS) rt.campAlerts.set(id, TacticalPicture.campAlert(state, rt, id, camp));
        for (const unit of state.units) {
            if (unit.hp > 0 && unit.type !== 'worker') strikeRoster.for(unit).chooseTarget(state, rt);
        }
        for (const v of state.villages) salvageFleet.for(v).schedule(rt);
    }
}

class CombatReach {
    static distanceToAttackSegment(target, x, y, tx, ty) {
        return target.isCore
            ? VillageHull.segmentDistance(target, x, y, tx, ty)
            : pointSegmentDistance(target.x, target.y, x, y, tx, ty) - target.radius;
    }
    static canStrike(rt, unit, target, reach) {
        const point = target.isCore ? VillageHull.exterior(target, unit) : target;
        return (
            (target.isCore ? VillageHull.distance(target, unit) : FieldMetric.DISTANCE(unit, target)) <= reach &&
            rt.field.segmentClear(unit.x, unit.y, point.x, point.y, 0, null, true, 0)
        );
    }
    static withinCombatArea(state, unit, point, response = null) {
        if (!CombatAwareness.sameBoard(VillageAffiliation.worldOf(state), unit, point)) return false;
        if (unit.villageId != null) return true;
        if (unit.spawnOrigin) return EcologyGrid.withinOrigin(CampaignBoards.definition(state),unit,point) && EcologyGrid.withinOrigin(CampaignBoards.definition(state),unit,unit);
        const post = CombatAwareness.anchor(VillageAffiliation.worldOf(state), unit);
        const leash = response?.leash ?? post.leashRadius ?? COMBAT_AI.looseLeash;
        return FieldMetric.DISTANCE(post, point) <= leash && FieldMetric.DISTANCE(post, unit) <= leash;
    }
    static staggered(unit) {
        const impact = unit.impact;
        return !!impact && DMath.hypot(impact.vxFP, impact.vyFP) >= CONFIG.impact.staggerSpeed * FP;
    }
    static sharesBodyHeight(a, b) {
        const za = a.z ?? 0, zb = b.z ?? 0;
        return za < zb + 2 * b.radius && zb < za + 2 * a.radius;
    }
    static clearsVillageHeight(hull, unit) {
        const z = unit.z ?? 0;
        return hull.liftMin > z + 2 * unit.radius ||
            z > hull.liftMax + VillageJump.deckHeight(hull.base);
    }
    static blastHeightGap(origin, target) {
        const height = origin.z ?? 0;
        const bottom = target.z ?? 0;
        return Math.max(bottom - height, height - bottom - (target.isCore ? 0 : 2 * target.radius), 0);
    }
    static blastReach(radius, heightGap) {
        return Math.sqrt(Math.max(0, radius * radius - heightGap * heightGap));
    }
    static blastCanHit(rt, origin, target, radius, heightGap, shape) {
        const heightRadius = shape?.heightRadius ?? radius;
        if (heightGap > heightRadius) return false;
        const sliceRadius = CombatReach.blastReach(heightRadius, heightGap);
        if (shape) return BossStrikeShape.touches(shape, target, sliceRadius) && CombatReach.canStrike(rt, origin, target, Infinity);
        return CombatReach.canStrike(rt, origin, target, sliceRadius + (target.isCore ? 0 : target.radius));
    }
}

class SalvageAccess {
    static #owners = new WeakMap();
    #board;
    static for(board) {
        let owner = SalvageAccess.#owners.get(board);
        if (!owner) { owner = new SalvageAccess(board); SalvageAccess.#owners.set(board, owner); }
        return owner;
    }
    constructor(board) { this.#board = board; }
    pickupPosition(rt, node, radius) {
        const state = this.#board;
        // Both the approach and the contact solver must allow the worker's body at pickup.
        let point = node;
        for (const v of state.villages) {
            const clearance = radius + 1 / FP;
            const distance = VillageHull.distance(v.base, point);
            if (distance >= clearance) continue;
            if (clearance - distance >= SALVAGE.pickupRadius) return null;
            point = VillageHull.exterior(v.base, point, clearance);
        }
        if (FieldMetric.DISTANCE(point, node) >= SALVAGE.pickupRadius) return null;
        if (rt.field.pointClear(point.x, point.y, radius)) return point;
        const acceptable = (x, y) =>
            rt.field.pointClear(x, y, radius) &&
            FieldMetric.DISTANCE({ x, y }, node) < SALVAGE.pickupRadius &&
            state.villages.every((v) => VillageHull.distance(v.base, { x, y }) >= radius);
        return TerrainPassage.for(rt).nearbyPosition(point.x, point.y, radius, SALVAGE.pickupRadius, acceptable)
            ? { x: rt.motion.x, y: rt.motion.y }
            : null;
    }
    approachAroundVillages(rt, unit, goal) {
        const state = this.#board;
        const clear = (x, y, tx, ty) => rt.field.segmentClear(x, y, tx, ty, unit.radius, null, true, 0);
        for (const { base, halfWidth, halfHeight } of rt.movementHulls) {
            // A disjoint swept AABB cannot intersect the rounded hull.
            if (
                Math.min(unit.x, goal.x) > base.x + halfWidth + unit.radius ||
                Math.max(unit.x, goal.x) < base.x - halfWidth - unit.radius ||
                Math.min(unit.y, goal.y) > base.y + halfHeight + unit.radius ||
                Math.max(unit.y, goal.y) < base.y - halfHeight - unit.radius
            ) continue;
            if (goal === base || VillageHull.distance(base, goal) < unit.radius) continue;
            const next = VillageRoute.detour(base, unit, goal, unit.radius, clear);
            if (next !== goal) return next;
        }
        return goal;
    }
    static siteAccess(state, rt, node, base = state.base) {
        if (
            !SalvageSite.harvestable(node) ||
            ExpeditionInspection.boardAt(state, node.x) > state.unlockedBoard ||
            (rulesOf(state).expedition && ExpeditionInspection.boardAt(state, node.x) !== ExpeditionInspection.boardAt(state, state.base.x)) ||
            FieldMetric.DISTANCE(node, base) > SALVAGE.villageRadius ||
            TacticalPicture.for(
                state).nearestEnemy(
                rt,
                { x: node.x, y: node.y, factionId: state.factionId },
                SALVAGE.siteDangerRadius,
            )
        )
            return null;
        if (node.force === 1) return SalvageAccess.for(state).pickupPosition(rt, node, CONFIG.units.worker.radius);
        if (!rt.field.pointClear(node.x, node.y, CARGO_RADIUS)) return null;
        if (!TerrainPassage.for(rt).canReach({ x: node.x, y: node.y, radius: CARGO_RADIUS }, state.base)) return null;
        // A crew can only assemble where its members can physically reach the load.
        for (const v of state.villages)
            if (VillageHull.distance(v.base, node) + SALVAGE.crewReach <= CONFIG.units.worker.radius)
                return null;
        return node;
    }
    getSalvageApproach(node) {
        const state = this.#board;
        if (node.force !== 1) return null;
        const rt = boardRuntimes.for(state);
        const pickup = SalvageAccess.siteAccess(state, rt, node);
        if (pickup && state.units.some((unit) =>
            VillageAffiliation.owned(state, unit) && unit.type === 'worker' && unit.hp > 0 &&
            FieldMetric.DISTANCE(unit, node) < SALVAGE.searchRadius && TerrainPassage.for(rt).canReach(unit, pickup),
        )) return { node, point: null };

        // Leave room for the deck while keeping the workers well inside their search radius.
        const point = VillageRouteQuery.commandDestination(state, { type: 'move', ...SalvageGeometry.salvageStagingPoint(state.base, node) });
        return !point.warning && SalvageAccess.siteAccess(state, rt, node, point) ? { node, point } : null;
    }
}

class FieldFormation {
    static #owners = new WeakMap();
    #village;
    static for(village) {
        let owner = FieldFormation.#owners.get(village);
        if (!owner) { owner = new FieldFormation(village); FieldFormation.#owners.set(village, owner); }
        return owner;
    }
    constructor(village) { this.#village = village; }
    compactRallySlots() {
        const state = this.#village;
        const units = state.units.filter(u => VillageAffiliation.owned(state, u) && u.hp > 0)
            .sort((a, b) => (a.formationSlot ?? a.id) - (b.formationSlot ?? b.id) || a.id - b.id);
        for (let i = 0; i < units.length; i++) units[i].formationSlot = i;
    }
    prepareFormationLayouts(rt) {
        const state = this.#village;
        const groups = new Map(state.villages.map(v => [v.id, { village: v, units: [], radius: 0 }]));
        for (const unit of rt.live) {
            const group = groups.get(unit.villageId);
            if (!group) continue;
            group.units.push(unit);
            group.radius = Math.max(group.radius, unit.radius);
        }
        for (const { village, units, radius } of groups.values()) {
            if (!units.length) continue;
            const { base } = village;
            const previous = rt.formationLayouts.get(base);
            const layout = RallyFormation.layout(village, units, VillageFrame.shape(base), radius, FOLLOW, previous);
            if (layout !== previous) rt.formationLayouts.set(base, layout);
        }
    }
    static formationGoal(state, rt, unit) {
        const layout = rt.formationLayouts.get(state.base);
        const offset = layout.offsets.get(unit.id);
        const goal = VillageFrame.toWorld(state.base, offset.x, offset.y);
        const edge = Math.max(20, unit.radius + 1 / FP);
        const map = VillageAffiliation.getWorldMap(state);
        return {
            x: FieldMetric.clamp(goal.x, edge, map.width - edge),
            y: FieldMetric.clamp(goal.y, edge, map.height - edge),
            offsetX: goal.x - state.base.x,
            offsetY: goal.y - state.base.y,
            followBase: true,
        };
    }
    settledFormationPosition(rt, unit, goal, minDistance) {
        const state = this.#village;
        const base = state.base;
        let saved = rt.formationPositions.get(unit);
        if (
            saved?.baseX === base.x &&
            saved.baseY === base.y &&
            saved.heading === VillageFrame.heading(base) &&
            saved.goalX === goal.x &&
            saved.goalY === goal.y &&
            saved.minDistance === minDistance
        )
            return saved;
        if (!TerrainPassage.for(rt).positionFromAnchor(base, goal.x, goal.y, unit.radius, minDistance)) return null;
        saved = {
            baseX: base.x,
            baseY: base.y,
            heading: VillageFrame.heading(base),
            goalX: goal.x,
            goalY: goal.y,
            minDistance,
            x: rt.motion.x,
            y: rt.motion.y,
        };
        rt.formationPositions.set(unit, saved);
        return saved;
    }
    static formationArrived(state, rt, unit, goal, baseMoving, projected = false) {
        const remaining = FieldMetric.DISTANCE(unit, goal);
        if (remaining <= FOLLOW.settleDistance) return true;
        if (!projected) return false;
        const reach = unit.radius + NAVIGATION.smallRadius;
        if (
            baseMoving ||
            remaining > reach ||
            !rt.field.segmentClear(unit.x, unit.y, goal.x, goal.y, unit.radius, null, true, 0)
        )
            return false;

        // Only terrain-projected slots may share a destination. Normal slots stay separated.
        rt.spatial.queryCircle(
            unit.x,
            unit.y,
            reach + FOLLOW.settleDistance,
            rt.nearby,
            unit.side,
        );
        for (const index of rt.nearby) {
            const other = state.units[index];
            if (other === unit || other.factionId !== unit.factionId) continue;
            const spacing = unit.radius + other.radius;
            const separation = FieldMetric.DISTANCE(unit, other);
            if (
                separation <= spacing + FOLLOW.settleDistance &&
                FieldMetric.DISTANCE(goal, other) < Math.min(spacing, separation)
            )
                return true;
        }
        return false;
    }
    formationStep(rt, unit, goal, baseDesired, speed, dtMs) {
        const state = this.#village;
        const margin = unit.radius + 1 / FP;
        const minDistance =
            FieldMetric.hullExtent(state.base, goal.x - state.base.x, goal.y - state.base.y) + margin;
        const outsideBase = VillageHull.distance(state.base, goal) >= margin;
        const onUnlockedBoard = rulesOf(state).expedition
            ? ExpeditionInspection.boardAt(state, goal.x) === ExpeditionInspection.boardAt(state, state.base.x)
            : ExpeditionInspection.boardAt(state, goal.x) <= state.unlockedBoard;
        const rawTargetAllowed = outsideBase && onUnlockedBoard;
        if (
            !rawTargetAllowed ||
            !rt.field.segmentClear(unit.x, unit.y, goal.x, goal.y, unit.radius, null, true, 0)
        ) {
            const validGoal =
                rawTargetAllowed && rt.field.pointClear(goal.x, goal.y, unit.radius)
                    ? goal
                    : FieldFormation.for(state).settledFormationPosition(rt, unit, goal, minDistance);
            if (!validGoal || FieldFormation.formationArrived(state, rt, unit, validGoal, state.base.moving, validGoal !== goal)) {
                unit.action = 'idle';
                return { x: unit.x, y: unit.y };
            }
            unit.action = unit.action === 'return' ? 'return' : 'walk';
            return TerrainPassage.for(rt).desiredStep(unit, SalvageAccess.for(state).approachAroundVillages(rt, unit, validGoal), speed, dtMs);
        }
        // Feed forward the moving slot, then smoothly close the remaining formation error.
        // A hard arrival radius on a moving target made followers alternate walk/idle every tick.
        const edge = Math.max(20, unit.radius + 1 / FP);
        const map = VillageAffiliation.getWorldMap(state);
        const leaderX = FieldMetric.clamp(baseDesired.x + goal.offsetX, edge, map.width - edge) - goal.x;
        const leaderY = FieldMetric.clamp(baseDesired.y + goal.offsetY, edge, map.height - edge) - goal.y;
        const errorX = goal.x - unit.x;
        const errorY = goal.y - unit.y;
        const moving = DMath.hypot(leaderX, leaderY) > 1 / FP;
        if (!moving && FieldFormation.formationArrived(state, rt, unit, goal, state.base.moving)) {
            unit.action = 'idle';
            return { x: unit.x, y: unit.y };
        }
        const response = Math.min(1, dtMs / FOLLOW.arrivalMs);
        const dx = leaderX + errorX * response;
        const dy = leaderY + errorY * response;
        const distance = DMath.hypot(dx, dy);
        const stride = Math.min(distance, (speed * dtMs) / 1000);
        if (distance < 1 / FP) return { x: unit.x, y: unit.y };
        unit.action = unit.action === 'return' ? 'return' : 'walk';
        unit.dir = DMath.atan2(dy, dx);
        return { x: unit.x + (dx / distance) * stride, y: unit.y + (dy / distance) * stride };
    }
}

class CombatSteering {
    static #owners = new WeakMap();
    #village;
    static for(village) {
        let owner = CombatSteering.#owners.get(village);
        if (!owner) { owner = new CombatSteering(village); CombatSteering.#owners.set(village, owner); }
        return owner;
    }
    constructor(village) { this.#village = village; }
    static combatTarget(state, rt, unit) {
        const order = unit.villageId != null ? VillageAffiliation.villageOf(state,unit).order : null;
        const target = ArticulatedBody.closest(rt.idMap.get(unit.targetId),unit,order && order.targetId === unit.targetId ? order.targetPart : undefined);
        if (!target || target.hp <= 0 || !CombatAwareness.sameBoard(VillageAffiliation.worldOf(state), unit, target)) return null;
        if (unit.villageId == null && !CombatReach.withinCombatArea(state, unit, target, CombatAwareness.for(VillageAffiliation.worldOf(state)).response(rt, unit)))
            return null;
        return target;
    }
    static rangedRetreat(state, rt, unit, target, reach) {
        const def = CONFIG.units[unit.type];
        if (!def.damage || def.range <= 50 || !FactionRelations.opponents(unit, target) ||
            (unit.villageId != null && VillageAffiliation.playerOwned(state))) return null;
        const minimum = Math.max(reach * COMBAT_AI.retreatFraction,
            (def.special?.minRange ?? 0) + COMBAT_AI.retreatMargin);
        const gap = target.isCore ? VillageHull.distance(target, unit) : FieldMetric.DISTANCE(unit, target);
        if (gap >= minimum) return null;
        const away = DMath.atan2(unit.y - target.y, unit.x - target.x);
        const response = CombatAwareness.for(VillageAffiliation.worldOf(state)).response(rt, unit);
        for (const offset of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2]) {
            const goal = {
                x: unit.x + DMath.cos(away + offset) * COMBAT_AI.retreatStep,
                y: unit.y + DMath.sin(away + offset) * COMBAT_AI.retreatStep,
            };
            if (!CombatReach.withinCombatArea(state, unit, goal, response) || FieldMetric.DISTANCE(goal, target) <= FieldMetric.DISTANCE(unit, target)) continue;
            if (!rt.field.segmentClear(unit.x, unit.y, goal.x, goal.y, unit.radius, null, true, 0)) continue;
            if (VillageAffiliation.worldOf(state).villages.some((v) => VillageHull.distance(v.base, goal) < unit.radius)) continue;
            return goal;
        }
        return null;
    }
    static attackObjective(state, rt) {
        const target = ArticulatedBody.closest(rt.idMap.get(state.order.targetId),state.base,state.order.targetPart);
        if (CampaignBoards.isOpen(state) && VillageAffiliation.playerOwned(state) && target && !CampaignNeighborhood.visible(state,target)) return state.order;
        return target?.hp > 0 ? target : state.order;
    }
    combatGoal(rt, unit) {
        const state = this.#village;
        const def = CONFIG.units[unit.type];
        if (unit.villageId != null && !TIME.done(state.recallRemaining)) {
            unit.action = 'return';
            return FieldFormation.formationGoal(state, rt, unit);
        }
        const playerAssault = state.order.type === 'attack' && VillageAffiliation.playerOwned(state);
        if (unit.villageId != null && state.order.type === 'attack' && rulesOf(state).expedition && !playerAssault &&
            (state.base.turnRecovery?.steps || VillageHull.distance(state.base, unit) > MARCH.deployment)) {
            unit.action = 'return';
            return FieldFormation.formationGoal(state, rt, unit);
        }
        const target = CombatSteering.combatTarget(state, rt, unit);
        if (target) {
            if (unit.spawnOrigin) { unit.fieldReturning = true; delete unit.roamTarget; }
            const targetRadius = target.isCore ? 0 : target.radius;
            const reach = unitRange(unit) + unit.radius + targetRadius;
            const longRange = ['artillery', 'piercer'].includes(def.special?.kind) ? def.special.range : 0;
            unit.dir = DMath.atan2(target.y - unit.y, target.x - unit.x);
            if (unit.boss) {
                if (CombatReach.canStrike(rt,unit,target,giantPattern(unit).range)) {
                    unit.action='idle';
                    return null;
                }
                unit.action='walk';
                return target.isCore ? VillageHull.exterior(target,unit,unit.radius+1) : target;
            }
            const retreat = CombatSteering.rangedRetreat(state, rt, unit, target, reach);
            if (retreat) {
                unit.action = 'walk';
                return retreat;
            }
            if (CombatReach.canStrike(rt, unit, target, Math.max(reach + 2, longRange))) {
                unit.action = 'attack';
                return null;
            }
            unit.action = 'walk';
            if (def.range > 50) return target;
            if (target.isCore) return VillageHull.exterior(target, unit, unit.radius + 1);
            const angle = DMath.atan2(unit.y - target.y, unit.x - target.x);
            // Tangential access around a large target keeps rear soldiers flowing into contact.
            const spread = ((unit.id % 7) - 3) * 0.08;
            return {
                x: target.x + DMath.cos(angle + spread) * (targetRadius + unit.radius + 1),
                y: target.y + DMath.sin(angle + spread) * (targetRadius + unit.radius + 1),
                anchor: target,
            };
        }
        const response = CombatAwareness.for(VillageAffiliation.worldOf(state)).response(rt, unit);
        if (response && unit.type !== 'repair' && unit.type !== 'worker' && FieldMetric.DISTANCE(unit, response.point) > COMBAT_AI.retreatMargin) {
            if (unit.spawnOrigin) { unit.fieldReturning = true; delete unit.roamTarget; }
            unit.action = 'walk';
            return response.point.isCore ? VillageHull.exterior(response.point, unit, unit.radius + 1) : response.point;
        }
        if (unit.spawnOrigin) {
            const home={x:unit.homeX,y:unit.homeY};
            const engaged=unit.action==='attack'||unit.action==='return'||unit.fieldReturning;
            if (engaged || FieldMetric.DISTANCE(unit,home)>OPEN_WORLD.wanderRadius*2) {
                delete unit.roamTarget;
                if (FieldMetric.DISTANCE(unit,home)>10) { unit.fieldReturning=true; unit.action='return'; return home; }
                delete unit.fieldReturning;
            }
            if (!unit.roamTarget && !unit.idleSinceMs && state.elapsedMs >= (unit.nextWanderMs??0)) {
                const rng=new SeededPRNG(statelessRandom(state.seed, (unit.id+Math.floor(state.elapsedMs/OPEN_WORLD.wanderMs))>>>0));
                const zone=CampaignBoards.definition(state).zones[unit.spawnOrigin.zoneId];
                const angle=rng.nextUint32()/4294967296*Math.PI*2;
                const p={x:Math.round(FieldMetric.clamp(home.x+DMath.cos(angle)*OPEN_WORLD.wanderRadius,zone.x+unit.radius,zone.x+zone.w-unit.radius)),
                    y:Math.round(FieldMetric.clamp(home.y+DMath.sin(angle)*OPEN_WORLD.wanderRadius,zone.y+unit.radius,zone.y+zone.h-unit.radius))};
                if(rt.field.pointClear(p.x,p.y,unit.radius)) unit.roamTarget=p;
                unit.nextWanderMs=state.elapsedMs+OPEN_WORLD.wanderMs;
            }
            if(unit.roamTarget&&FieldMetric.DISTANCE(unit,unit.roamTarget)>10){unit.action='walk';return unit.roamTarget;}
            delete unit.roamTarget;
            unit.action='idle';
            return null;
        }
        if (unit.villageId == null) {
            unit.action = FieldMetric.DISTANCE(unit, { x: unit.homeX, y: unit.homeY }) > 10 ? 'walk' : 'idle';
            return { x: unit.homeX, y: unit.homeY };
        }
        if (state.order.type === 'attack') {
            // Only autonomous villages keep their marching formation; a player's
            // explicit attack sends every combat/support troop toward the front.
            if (state.base.target?.march && !playerAssault)
                return FieldFormation.formationGoal(state, rt, unit);
            let goal = CombatSteering.attackObjective(state, rt);
            const offset = def.frontOffset;
            if (offset != null) {
                const heading = DMath.atan2(goal.y - state.base.y, goal.x - state.base.x);
                const lateral = DMath.sin(unit.formationSlot * FOLLOW.goldenAngle) * Math.abs(offset);
                goal = {
                    x: goal.x + DMath.cos(heading) * offset - DMath.sin(heading) * lateral,
                    y: goal.y + DMath.sin(heading) * offset + DMath.cos(heading) * lateral,
                    anchor: goal,
                };
                if (
                    !rt.field.pointClear(goal.x, goal.y, unit.radius) &&
                    TerrainPassage.for(rt).projectBlockedGoal(goal, unit.radius)
                ) {
                    goal.x = rt.motion.x;
                    goal.y = rt.motion.y;
                }
            }
            if (FieldMetric.DISTANCE(unit, goal) > 25) {
                unit.action = 'walk';
                return goal;
            }
            unit.action = 'idle';
            return null;
        }
        return FieldFormation.formationGoal(state, rt, unit);
    }
    static portalYieldGoal(state, rt, unit, baseDesired) {
        const base = state.base;
        const next = { ...base, ...baseDesired };
        const { halfWidth, halfHeight } = VillageFrame.shape(base);
        const local = VillageFrame.toLocal(base, unit.x, unit.y);
        const clearance = unit.radius + NAVIGATION.smallRadius;
        const x = halfWidth + clearance, y = halfHeight + clearance;
        const currentGap = VillageHull.distance(base, unit);
        const candidates = [
            [-x, -y], [x, -y], [-x, y], [x, y],
            [-x, local.y], [x, local.y],
            [local.x, -y], [local.x, y],
        ].map(([dx,dy]) => VillageFrame.toWorld(base,dx,dy));
        const clear = (ax, ay, bx, by) => rt.field.segmentClear(ax, ay, bx, by, unit.radius, null, true, 0);
        let best = null, distance = Infinity;
        for (const point of candidates) {
            if (VillageHull.distance(next, point) < unit.radius ||
                !clear(unit.x, unit.y, point.x, point.y) ||
                VillageHull.segmentDistance(base, unit.x, unit.y, point.x, point.y) < Math.min(currentGap, unit.radius) - 1 / FP)
                continue;
            const d = FieldMetric.DISTANCE(unit, point);
            if (d < distance && d > 1 / FP) { best = point; distance = d; }
        }
        return best;
    }
    desiredUnitMotion(rt, unit, baseDesired, dtMs) {
        const state = this.#village;
        const def = CONFIG.units[unit.type];
        // Local hit stop suspends this unit's own action, never the world or passive contacts.
        if (unit.hitStopMs > 0 || UnitImpactModel.isAirborne(unit)) return unit;
        if (unit.exposedMs) {
            unit.action = 'idle';
            return unit;
        }
        if (unit.bossAction) {
            unit.action = 'attack';
            return unit;
        }
        if (unit.special || CombatReach.staggered(unit)) {
            unit.action = unit.special?.phase === 'warning' || unit.special?.phase === 'charge' ? 'attack' : 'idle';
            return unit;
        }
        const villageWorker = unit.type === 'worker' && unit.villageId != null;
        const goal = villageWorker ? salvageFleet.for(state).workerGoal(rt, unit) : CombatSteering.for(state).combatGoal(rt, unit);
        const assault = unit.villageId == null ? unit.targetId != null : state.order.type === 'attack';
        let speed = unit.boss ? GIANTS[unit.giant].speed : assault ? (def.assaultSpeed ?? def.speed) : def.speed;
        if (unit.villageId != null && state.base.overclock && goal?.followBase && FieldMetric.DISTANCE(unit, goal) > FOLLOW.hullClearance)
            speed *= 1 + state.base.overclock * (CONFIG.buildings.engine.speedMultiplier - 1);
        if (goal?.followBase && baseDesired.march) speed *= MARCH.speedMultiplier;
        if (unit.slowRemaining) speed *= COIL.slowMultiplier;
        if (!goal) return unit;
        const portal = VillageAffiliation.portalFor(state);
        if (portal?.isYielding(unit.id)) {
            const yieldGoal = CombatSteering.portalYieldGoal(state, rt, unit, baseDesired);
            if (yieldGoal) {
                unit.action = 'return';
                return TerrainPassage.for(rt).desiredStep(unit, yieldGoal, speed, dtMs);
            }
        }
        const navigationGoal = SalvageAccess.for(state).approachAroundVillages(rt, unit, goal);
        return navigationGoal.followBase
            ? FieldFormation.for(state).formationStep(rt, unit, navigationGoal, baseDesired, speed, dtMs)
            : TerrainPassage.for(rt).desiredStep(unit, navigationGoal, speed, dtMs);
    }
}

class BoardMotion {
    static #owners = new WeakMap();
    #board;
    static for(board) {
        let owner = BoardMotion.#owners.get(board);
        if (!owner) { owner = new BoardMotion(board); BoardMotion.#owners.set(board, owner); }
        return owner;
    }
    constructor(board) { this.#board = board; }
    limitVillagePush(bases, motions, rt, bodies, active) {
        const state = this.#board;
        for (const v of bases) VillageAffiliation.portalFor(v)?.clearYielding();
        for (let j = 0; j < bases.length; j++) {
            const portal = VillageAffiliation.portalFor(bases[j]);
            const base = bases[j].base;
            let next = motions[j];
            const travel = VillageFrame.travelDistance(base, next);
            if (travel < 1 / FP) continue;
            for (let i = 0; i < active.length; i++) {
                const unit = active[i],
                    endpoint = { x: bodies.x[i] / FP, y: bodies.y[i] / FP };
                if (CombatReach.clearsVillageHeight(rt.movementHulls[j], unit)) continue;
                const reach = unit.radius + FieldMetric.DISTANCE(unit, endpoint) + travel;
                if (VillageHull.distance(base, unit) > reach || rt.field.pointClear(unit.x, unit.y, reach))
                    continue;
                // Existing contact overlap must not freeze a deck that is moving away.
                // A valid starting contact still cannot become a new overlap.
                const minimumGap = Math.min(unit.radius, VillageHull.distance(base, unit)) - 1 / FP;
                const fits = (position) => {
                    const contact = HullManifold.unitHullContact(rt, base, position, unit, endpoint);
                    return VillageHull.distance({ ...base, ...position }, contact) >= minimumGap;
                };
                if (fits(next)) continue;
                if (portal && unit.villageId === bases[j].id) portal.yieldTo(unit.id);
                // The map stops the unit sliding outward. Clip the hull's translation to the
                // last reachable contact, using the same sweep as the final unit placement.
                let low = 0,
                    high = 1;
                const at = (fraction) => VillageFrame.interpolate(base,next,fraction);
                while ((high - low) * travel > 1 / FP) {
                    const mid = (low + high) / 2;
                    if (fits(at(mid))) low = mid;
                    else high = mid;
                }
                next = motions[j] = at(low);
            }
        }
    }
    moveBodies(rt, dtMs) {
        const state = this.#board;
        rt.contactVelocity ??= new WeakMap();
        FieldFormation.for(state).prepareFormationLayouts(rt);
        const live = rt.live;
        const active = rt.links.length ? live.concat(rt.links) : live;
        if (rt.bossUnits.some(u=>u.bossAction?.hitIds)) {
            const at=state.elapsedMs-dtMs;
            SweepHistory.of(rt).capture(active,at);
            SweepHistory.of(rt).capture(rt.links.map(b=>b.link),at);
            SweepHistory.of(rt).capture(state.villages.map(v=>v.base),at);
        }
        const movers = rt.deadImpacts.length ? active.concat(rt.deadImpacts) : active;
        const captureEndpoints = hasOutput(state);
        rt.landings.clear();
        rt.landedThisTick.clear();
        rt.fuseFlightStarts.clear();
        const ramFrame = rt.ramFrame;
        ramFrame.begin(movers.length);
        const bases = state.villages;
        const motions = [];
        for (const v of bases) motions.push(villageDrivers.for(v).plan(state, rt, dtMs));
        HullManifold.separateVillagePositions(bases, motions, rt, dtMs, state.elapsedMs);
        for (const [i, v] of bases.entries()) villageDrivers.for(v).chargeDrive(motions[i], dtMs);
        rt.movementHulls = bases.map(({ base }) => ({
            base, ...VillageFrame.bounds(base),
            liftMin: Math.min(VillageJump.lift(base, state.elapsedMs - dtMs), VillageJump.lift(base, state.elapsedMs)),
            liftMax: Math.max(VillageJump.lift(base, state.elapsedMs - dtMs), VillageJump.lift(base, state.elapsedMs)),
        }));
        rt.setBodyGroups(rt.articulated.length);
        const bodies = rt.solver.begin(movers.length, dtMs / 1000);
        const decay = DMath.pow(0.5, dtMs / CONFIG.impact.halfLifeMs);
        const airDecay = ActorMotion.airFactor(dtMs, CONFIG.impact.launch.airDrag);
        const hasImpulse = rt.links.length || live.some((unit) => unit.impact);
        for (let i = 0; i < movers.length; i++) {
            const unit = movers[i];
            const dead = i >= active.length;
            if (unit.ownerUnit) unit.motion.prepare(dtMs/1000,CONFIG.impact.launch.gravity,FP);
            const inFlight = UnitImpactModel.isAirborne(unit);
            if (inFlight && !unit.ownerUnit) {
                const { z, impact } = unit;
                const vzFP = impact.vzFP;
                if (captureEndpoints && DeathDisposition.awaitingFuseBurst(unit)) rt.fuseFlightStarts.set(unit.id, { ...unit, impact: { ...impact } });
                if (unitImpact.body(unit).advanceHeight(dtMs)) {
                    rt.landedThisTick.add(unit.id);
                    delete unit.deployment;
                    if (captureEndpoints && dead) rt.landings.set(unit.id, { ...unit, z, impact: { ...impact, vzFP } });
                }
            }
            let desired = unit;
            if (!dead && !inFlight && !unit.ownerUnit) {
                const owner = VillageAffiliation.villageOf(state, unit);
                desired = CombatSteering.for(owner).desiredUnitMotion(rt, unit, motions[bases.indexOf(owner)] ?? motions[0], dtMs);
            }
            const ram = !dead && !inFlight && !(unit.hitStopMs > 0) && unit.special?.phase === 'charge';
            // Older snapshots can resume mid-ram; initialize their motor once.
            if (ram && !unit.special.motorStarted) {
                unitSpecials.for(unit).resumeRam();
            }
            const impact = unit.impact;
            ramFrame.drive(i, ram && Boolean(impact));
            bodies.x[i] = Math.round(unit.x * FP);
            bodies.y[i] = Math.round(unit.y * FP);
            bodies.steerX[i] = Math.round(desired.x * FP);
            bodies.steerY[i] = Math.round(desired.y * FP);
            bodies.ivx[i] = impact?.vxFP ?? 0;
            bodies.ivy[i] = impact?.vyFP ?? 0;
            bodies.rx[i] = impact?.remainderX ?? 0;
            bodies.ry[i] = impact?.remainderY ?? 0;
            bodies.radius[i] = unit.radius;
            bodies.mass[i] = StrikePhysics.mass(unit);
            bodies.key[i] = unit.ownerUnit ? -i-1 : unit.id;
            // A voluntary takeoff keeps the ordinary faction contact policy. Ally recruits
            // share a muzzle, while terrain and hostile bodies remain physically solid.
            bodies.group[i] = !dead && (unit.ownerUnit || unit.chain)
                ? rt.bodyGroups.get(unit.ownerUnit ?? unit)
                : impact && !unit.deployment && !ramFrame.isDriving(i) ? rt.impulseGroup : unit.factionId;
            bodies.softCap[i] = 100;
            // The existing spatial/contact solver handles both hostile contacts and friendly impulse transfers.
            // Do not turn peaceful formation movement into solid-body combat.
            const pairs = hasImpulse || rt.multipleFactions ? PAIRS : 0;
            const z = unit.z ?? 0;
            const separation = z > 0 ? 0 : SEPARATE;
            bodies.flags[i] = ACTIVE | (dead ? 0 : pairs | separation) | (impact ? DYNAMIC : 0) | (z > 0 ? VERTICAL : 0);
            bodies.z[i] = z;
            if (ramFrame.isDriving(i)) ramFrame.boundByHull(bases, motions, unit, i, dtMs);
        }
        while (rt.solver.next(rt.contact))
            if (!ramFrame.solve(state, movers, rt.contact)) rt.solver.resolve(rt.contact);
        rt.solver.end();
        rt.solver.separate();
        BoardMotion.for(state).limitVillagePush(bases, motions, rt, bodies, active);
        const hullTravel = bases.map(({ base }, i) => VillageFrame.travelDistance(base, motions[i]));
        for (let i = 0; i < movers.length; i++) {
            const unit = movers[i];
            let endpoint = { x: bodies.x[i] / FP, y: bodies.y[i] / FP };
            let reach = unit.radius + FieldMetric.DISTANCE(unit, endpoint);
            for (let j = 0; j < bases.length; j++) {
                const base = bases[j].base;
                const next = motions[j];
                const hull = rt.movementHulls[j];
                const { halfWidth, halfHeight } = hull;
                if (CombatReach.clearsVillageHeight(hull, unit)) continue;
                const bound = reach + hullTravel[j];
                if (
                    Math.abs(unit.x - base.x) > halfWidth + bound ||
                    Math.abs(unit.y - base.y) > halfHeight + bound ||
                    VillageHull.distance(base, unit) > bound
                ) continue;
                const free = endpoint;
                endpoint = HullManifold.unitHullContact(rt, base, next, unit, free, bodies, i);
                if ((unit.chain || unit.ownerUnit) && endpoint !== free && hullTravel[j] > 0) {
                    // A moving deck transfers its swept displacement to this
                    // section. The positional cleanup below adds no second kick.
                    const nx=endpoint.x-free.x, ny=endpoint.y-free.y;
                    const len=DMath.hypot(nx,ny);
                    const drive=((next.x-base.x)*nx+(next.y-base.y)*ny)/(len||1);
                    if (len>1/FP && drive>0) {
                        const gain=Math.min(drive,len)*1000*FP/(len*dtMs);
                        bodies.ivx[i]+=Math.round(nx*gain);
                        bodies.ivy[i]+=Math.round(ny*gain);
                        bodies.flags[i]|=DYNAMIC;
                    }
                }
                reach = unit.radius + FieldMetric.DISTANCE(unit, endpoint);
            }
            const x = Math.round(endpoint.x * FP) / FP;
            const y = Math.round(endpoint.y * FP) / FP;
            if (i < live.length && (x !== unit.x || y !== unit.y)) rt.spatial.move(rt.liveIndices[i], x, y);
            HullManifold.recordVelocity(rt, unit, endpoint, dtMs);
            unit.x = x;
            unit.y = y;
            if (unit.ownerUnit) {
                unit.motion.finish(bodies,i,dtMs,FP);
                continue;
            }
            if (ramFrame.isDriving(i)) ramFrame.finish(unit, i, endpoint);
            if (bodies.flags[i] & DYNAMIC) {
                const lifted = ramFrame.lifts(i);
                const cap = lifted ? CONFIG.impact.launch.maxSpeed
                    : unit.special?.phase === 'charge' ? UnitDefinition.chargeSpeed() : CONFIG.impact.maxSpeed;
                const friction = lifted ? airDecay : ramFrame.isDriving(i) ? 1 : decay;
                unitImpact.body(unit).storeSolvedVelocity(bodies, i, friction, airDecay, cap);
            }
        }
        const finalHulls = rt.articulated.length ? bases.map(({base},i)=>({...base,...motions[i]})) : null;
        for (const head of rt.articulated) {
            ArticulatedBody.of(head).couple(ArticulatedBody.spec(head),dtMs/1000,(part,goal)=>{
                rt.surface.advance(part.x,part.y,goal.x,goal.y,part.radius,null,false,rt.motion);
                let dst={x:rt.motion.x,y:rt.motion.y};
                for (let j=0;j<bases.length;j++) {
                    if (CombatReach.clearsVillageHeight(rt.movementHulls[j],part)) continue;
                    const at=finalHulls[j];
                    if (VillageHull.distance(at,part)>part.radius+FieldMetric.DISTANCE(part,dst)) continue;
                    dst=HullManifold.unitHullContact(rt,at,at,part,dst);
                }
                const v=rt.contactVelocity.get(part);
                v.x+=(dst.x-part.x)*1000/dtMs;
                v.y+=(dst.y-part.y)*1000/dtMs;
                return dst;
            },(x,y)=>{
                const mass=StrikePhysics.mass(head);
                unitImpact.body(head).applyImpulse({x:x*mass,y:y*mass});
            });
            rt.spatial.move(rt.bodyIndices.get(head),head.x,head.y);
        }
        for (let i = 0; i < bases.length; i++) villageDrivers.for(bases[i]).commit(state, rt, motions[i], dtMs);
        // The solver already applied both reactions. Attribute equal damage once
        // to hostile hulls, skipping sustained support and overlap correction.
        for (const { a, b, impulse } of rt.hullHits) {
            if (!FactionRelations.opponents(a, b) || a.hp <= 0 || b.hp <= 0) continue;
            const hit = { kind: 'charge', solvedImpulse: impulse };
            StrikeResolution.for(state).damage(a, StrikePhysics.damage(impulse), b, hit);
            StrikeResolution.for(state).damage(b, StrikePhysics.damage(impulse), a, hit);
        }
        ramFrame.apply(state, damage, attackEffect);
    }
}

class StrikeResolution {
    static #owners = new WeakMap();
    #board;
    static for(board) {
        let owner = StrikeResolution.#owners.get(board);
        if (!owner) { owner = new StrikeResolution(board); StrikeResolution.#owners.set(board, owner); }
        return owner;
    }
    constructor(board) { this.#board = board; }
    damage(target, amount, source, contact = null) {
        const state = this.#board;
        if (!target || target.hp <= 0) return;
        const coreHit = target.isCore && rulesOf(state).villageEscort && CampaignBoards.playerIds(state).includes(target.villageId);
        if (target.isCore && target.rebuildUntilMs > state.elapsedMs) return;
        if ((target.ownerUnit ?? target).boss && (target.ownerUnit ?? target).exposedMs > 0 && source && FactionRelations.opponents(source, target)) amount *= 2;
        const incoming = amount;
        const hitOrigin = contact?.origin ?? source;
        if (
            target.type === 'shield' &&
            source &&
            DMath.cos(DMath.atan2(hitOrigin.y - target.y, hitOrigin.x - target.x) - target.dir) > 0
        ) {
            amount *= 0.5;
            effect(state, 'shield-block', target.x, target.y, {
                side: target.side,
                dir: target.dir,
                durationMs: 200,
                radius: target.radius,
            });
        }
        const actual = Math.min(target.hp, amount);
        if (actual > 0) battleReports.strike(state, target, source, actual, incoming - amount, contact?.turret);
        if (actual > 0) recordCombatAlert(state, target, source);
        const impactStrength = actual > 0 ? ImpactResponse.for(target).applyStrikeImpact(amount, source, contact) : 0;
        CombatVitals.for(target).takeHit(state, target, source, contact, actual, unitSpecials);
        const hitX = source?.originX ?? source?.x;
        const hitY = source?.originY ?? source?.y;
        const heavyHit = ['charge', 'burst', 'area', 'pierce'].includes(contact?.kind);
        effect(state, 'hit', target.x, target.y, {
            ...(coreHit && Number.isFinite(hitX) && Number.isFinite(hitY) && {
                dir: DMath.atan2(hitY - target.y, hitX - target.x),
            }),
            z: target.z ?? 0,
            side: source?.side || 0,
            value: Math.round(actual),
            heavyHit,
            targetCoreId: target.isCore ? target.villageId : null,
            impactStrength,
            radius: target.radius || 15,
            durationMs: heavyHit ? COMBAT_LABELS.heavy : COMBAT_LABELS.hit,
        });
        if (FieldMetric.periodDue(VillageAffiliation.worldOf(state), TIMING.hitSoundIntervalMs)) FieldPublication.for(state).event('hit', '', { x: target.x, y: target.y });
    }
    fire(unit, target) {
        const state = this.#board;
        const def = CONFIG.units[unit.type];
        const attackDamage = def.damage * unitDamageMultiplier(unit);
        strikeRoster.for(unit).beginAttack(target, 180);
        if (def.range > 50) ImpactResponse.for(unit).recoilUnit(attackDamage, 'projectile');
        if (unit.type === 'electric') {
            const v = VillageAffiliation.villageOf(state, unit);
            arsenals.for(v).chain(
                boardRuntimes.for(v),
                unit,
                target,
                {
                    ...COIL,
                    damage: attackDamage,
                    chainJumps: COIL.chainJumps,
                },
                { side: unit.side, factionId: unit.factionId, sourceId: unit.id },
            );
        } else if (def.range > 50) boardShots.for(state).launch(unit, target, attackDamage, PROJECTILE);
        else StrikeResolution.for(state).damage(target, attackDamage, unit, { kind: 'melee', recoil: true });
    }
    visitWeaponBodies(rt, visit, origin, accepts) {
        const state = this.#board;
        for (const index of rt.nearby) {
            const unit = state.units[index];
            if (!unit.chain) visit(unit);
        }
        for (const head of rt.articulated) {
            if (head.hp <= 0) continue;
            // A shape that overlaps several links strikes the nearest valid one.
            // A ranking query instead needs to compare all bodies individually.
            let nearest, contact, best = Infinity;
            for (const part of ArticulatedBody.contacts(head)) {
                if (!accepts) {
                    visit(part);
                    continue;
                }
                const gap = FieldMetric.DISTANCE(origin, part) - part.radius;
                const hit = gap < best && accepts(part);
                if (hit) {
                    contact = hit;
                    nearest = part;
                    best = gap;
                }
            }
            if (nearest) visit(nearest, contact);
        }
    }
    mechanicalHit(rt, target, source, contact, driver = this.#board.base) {
        const state = this.#board;
        const { impulseAngle: angle, speed, mass } = contact;
        const from = rt.contactVelocity.get(driver);
        const to = rt.contactVelocity.get(target);
        const nx = DMath.cos(angle), ny = DMath.sin(angle);
        const approach = (from.x - to.x) * nx + (from.y - to.y) * ny;
        const driverForward = from.x * nx + from.y * ny;
        if (contact.turret === 'ram' && driverForward <= 0) return;
        // A giant body is shoved by the hull sweep at village speed before the
        // ram checks contact, so relative approach reads zero. The ram's
        // closing speed is the village's own charge speed.
        const closing = speed + (contact.turret === 'ram' ? driverForward : approach);
        if (closing <= 0) return;
        const bodyMass = target.isCore ? target.cols * target.rows : StrikePhysics.mass(target);
        const limit = target.isCore ? CONFIG.impact.hullKickLimit :
            contact.lift ? CONFIG.impact.launch.maxSpeed : CONFIG.impact.maxSpeed;
        const impulse = Math.min(bodyMass * limit, StrikePhysics.collisionImpulse(mass, closing, bodyMass, 1));
        StrikeResolution.for(state).damage(target, StrikePhysics.damage(impulse), source, { ...contact, transferred: impulse });
    }
    giantContact(rt, source, target, origin, pattern) {
        const state = this.#board;
        if (target.isCore && pattern.force === 'pull') return;
        const dx = target.x - origin.x, dy = target.y - origin.y;
        const axis = pattern.angle;
        const side = dy * DMath.cos(axis) - dx * DMath.sin(axis) >= 0 ? 1 : -1;
        const radial = dx || dy ? DMath.atan2(dy, dx) : axis;
        let angle = radial;
        switch (pattern.force) {
            case 'forward': angle = axis; break;
            case 'pull': angle = radial + Math.PI; break;
            case 'swing': angle = radial + Math.PI / 2; break;
            case 'pinch': angle = axis - side * Math.PI / 2; break;
            case 'split': angle = axis + side * Math.PI / 2; break;
        }
        const hp = target.hp;
        StrikeResolution.for(state).mechanicalHit(rt, target, source, {
            kind: 'area', origin, mass: StrikePhysics.mass(source), speed: pattern.impulse,
            impulseAngle: angle, lift: pattern.lift,
        }, source);
        if (pattern.slowMs && !target.isCore && target.hp > 0 && target.hp < hp)
            CombatVitals.for(target).slow(target, pattern.slowMs);
    }
    blastAt(rt, origin, profile, source, sourceId, pattern = null) {
        const state = this.#board;
        const { blastRadius: radius, damage: amount, impulse, kind } = profile;
        const mechanical = pattern?.lift !== undefined;
        const fuse = kind === 'fuse';
        let unitsHit = 0, coreHit = false;
        const launch = fuse || profile.launch === true;
        const shape = BossStrikeShape.from(pattern);
        const impulseAngle = shape?.shape === 'line' ? shape.angle : undefined;
        CombatNeighborhood.for(rt).queryHostileUnits(source, origin.x, origin.y, (shape?.broadRadius ?? radius) + FieldMetric.actorRadiusLimit(state));
        const touches = target => target.hp > 0 && FactionRelations.opponents(source, target) &&
            CombatReach.blastCanHit(rt, origin, target, radius, CombatReach.blastHeightGap(origin, target), shape);
        StrikeResolution.for(state).visitWeaponBodies(rt, (target, hit = touches(target)) => {
            if (!hit) return;
            const heightGap = CombatReach.blastHeightGap(origin, target);
            unitsHit++;
            if (fuse && !target.boss && CONFIG.units[target.type].special?.kind === 'fuse' && !target.special)
                unitSpecials.for(target).queueFuse();
            if (mechanical) StrikeResolution.for(state).giantContact(rt, source, target, origin, pattern);
            else StrikeResolution.for(state).damage(target, amount, source, {
                kind: launch ? 'burst' : 'area', origin, radius, speed: impulse, heightGap,
                impulseAngle,
            });
        }, origin, touches);
        if (source.turret === 'capacitorTurret' && unitsHit) {
            const owner = state.villages.find(v => v.factionId === source.factionId);
            if (owner) CombatChallengeTracker.of(owner).volley('artilleryHall', unitsHit);
        }
        for (const v of state.villages) {
            const heightGap = CombatReach.blastHeightGap(origin, v.base);
            if (!FactionRelations.opponents(source, v) || !CombatReach.blastCanHit(rt, origin, v.base, radius, heightGap, shape)) continue;
            if (mechanical && pattern.force !== 'pull') coreHit = true;
            if (mechanical) StrikeResolution.for(state).giantContact(rt, source, v.base, origin, pattern);
            else StrikeResolution.for(state).damage(v.base, amount, source, { kind: launch ? 'burst' : 'area', origin, speed: impulse });
        }
        FieldPublication.for(state).attackEffect('special-impact', kind, sourceId, origin.x, origin.y, {
            z: origin.z ?? 0,
            side: source.side,
            radius,
            durationMs: profile.impactMs ?? 520,
            ...(pattern && { patternId: pattern.id, dir: pattern.angle ?? 0 }),
        });
        return unitsHit > 0 || coreHit;
    }
    bossPatternTarget(rt, unit, range) {
        const state = this.#board;
        CombatNeighborhood.for(rt).queryHostileUnits(unit, unit.x, unit.y, range);
        let nearest = null;
        let distance = range;
        const consider = (target) => {
            if (target.hp <= 0 || !FactionRelations.opponents(unit, target)) return;
            const gap = target.isCore ? VillageHull.distance(target, unit) : FieldMetric.DISTANCE(unit, target);
            if (gap > distance || (gap === distance && nearest && target.id >= nearest.id)) return;
            if (!CombatReach.withinCombatArea(state, unit, target) || !CombatReach.canStrike(rt, unit, target, range)) return;
            nearest = target;
            distance = gap;
        };
        StrikeResolution.for(state).visitWeaponBodies(rt, consider);
        if (giantPattern(unit).force !== 'pull') for (const village of state.villages) consider(village.base);
        return nearest?.isCore ? VillageHull.exterior(nearest, unit) : nearest;
    }
    strikeContacts(rt, source, pattern, action, from, to) {
        const state = this.#board;
        const sweep=SweepHistory.of(rt).sweep(source,action,from,to,state.elapsedMs);
        const accepts=target=>target.hp>0 && FactionRelations.opponents(source,target) && sweep.hit(target);
        function touch(target,hit=accepts(target)) {
            if (!hit) return;
            const {part}=hit;
            BossActionCycle.of(source).recordHit(target.id);
            const origin = pattern.force==='swing' ? source : part;
            StrikeResolution.for(state).giantContact(rt,source,target,origin,{...pattern,angle:action.angle});
        }
        // Include targets which cross the weapon and end beyond its footprint.
        const extent = source.chain ? 600 * GIANT_SIZE.body : pattern.range+200;
        CombatNeighborhood.for(rt).queryHostileUnits(source,source.x,source.y,extent+FieldMetric.actorRadiusLimit(state));
        StrikeResolution.for(state).visitWeaponBodies(rt,touch,source,accepts);
        for(const village of state.villages)touch(village.base);
    }
    updateBossPatterns(rt) {
        const state = this.#board;
        for (const unit of rt.bossUnits) {
            if (unit.hp <= 0) {
                BossActionCycle.of(unit).cancel();
                continue;
            }
            const mass=StrikePhysics.mass(unit);
            BossActionCycle.of(unit).step(bossPatternsFor(unit), TIME, {
                grounded: !UnitImpactModel.isAirborne(unit),
                targetInReach(range) {
                    return StrikeResolution.for(state).bossPatternTarget(rt, unit, range);
                },
                hop(speed) {
                    unitImpact.body(unit).applyImpulse({x:0,y:0,z:mass*speed});
                },
                sweep(pattern,action,from,to) {
                    StrikeResolution.for(state).strikeContacts(rt,unit,pattern,action,from,to);
                },
                strike(area) {
                    let hit = false;
                    const origin = { x: area.x, y: area.y, z: 0 };
                    if (!area.activeMs) {
                        strikeRoster.for(unit).showAction(200);
                        hit = StrikeResolution.for(state).blastAt(rt, origin, {
                            kind: BOSS_PATTERN_EFFECT, blastRadius: area.radius,
                            impulse: area.impulse, launch: true,
                        }, unit, unit.id, area);
                    }
                    if (area.drive) {
                        const forward = mass * area.drive;
                        unitImpact.body(unit).applyImpulse({
                            x: DMath.cos(area.angle) * forward, y: DMath.sin(area.angle) * forward,
                        });
                    }
                    FieldPublication.for(state).event('pulse', '', { x: origin.x, y: origin.y });
                    return hit;
                },
            });
        }
    }
    updateCombat(rt, dtMs) {
        const state = this.#board;
        // Snapshot eligibility before applying hits; a same-tick strike does not unfairly
        // cancel an already-ready opposing strike just because of array iteration order.
        const locks = rt.combatLocks;
        locks.clear();
        for (const unit of rt.live) {
            const stopped = unit.hitStopMs > 0;
            const stagger = CombatReach.staggered(unit) || UnitImpactModel.isAirborne(unit);
            if (stopped || stagger) locks.set(unit.id, stopped ? 1 : 2);
        }
        for (const unit of rt.live) {
            if (unit.boss || unit.type === 'worker' || unit.hp <= 0) continue;
            strikeRoster.for(unit).advance(state, rt, locks.get(unit.id) ?? 0);
        }
        rt.turretTargets.clear();
        rt.firedTurrets.clear();
        for (const v of state.villages) if (v.base.hp > 0) {
            arsenals.for(v).advance(rt);
            machinery.for(v).advance(rt);
        }
        boardShots.for(state).advance(rt, dtMs);
        unitSpecials.advance(state, rt);
    }
}

class ImpactResponse {
    static #owners = new WeakMap();
    #body;
    static for(body) {
        let owner = ImpactResponse.#owners.get(body);
        if (!owner) { owner = new ImpactResponse(body); ImpactResponse.#owners.set(body, owner); }
        return owner;
    }
    constructor(body) { this.#body = body; }
    recoilUnit(amount, kind) {
        const unit = this.#body;
        const profile = CONFIG.impact.profiles[kind];
        const mass = StrikePhysics.mass(unit);
        const impulse = StrikePhysics.collisionImpulse(profile.mass * mass, profile.speed, 1, StrikePhysics.strength(amount));
        ImpactResponse.for(unit).applyImpulseAlong(unit.dir + Math.PI, impulse * CONFIG.impact.recoilFraction);
        CombatVitals.for(unit).hitStop();
    }
    applyStrikeImpact(amount, source, contact) {
        const target = this.#body;
        const strength = StrikePhysics.strength(amount);
        if (!source) return strength;
        if (contact?.solvedImpulse !== undefined) {
            // ContactSolver already exchanged the planar impulse with both bodies.
            // The lifted body receives only the new vertical component here.
            if (target.isCore) return strength;
            const lift = contact.solvedImpulse * CONFIG.impact.launch.liftRatio;
            if (target.ownerUnit) target.motion.impulse(0,0,lift/StrikePhysics.mass(target),CONFIG.impact.launch.maxSpeed);
            else if (lift > 0) unitImpact.body(target).applyImpulse({ x: 0, y: 0, z: lift });
            CombatVitals.for(target).hitStop();
            return strength;
        }
        const kind = contact?.kind ?? 'projectile';
        if (!target.isCore && !Object.hasOwn(CONFIG.units, target.type)) return strength;
        const profile = CONFIG.impact.profiles[kind];
        const origin = contact?.origin ?? source;
        let dx = target.x - origin.x, dy = target.y - origin.y;
        const distance = DMath.hypot(dx, dy);
        // Centered area hits use the approach direction, otherwise a stable per-ID direction.
        if (distance < 1 / FP) {
            dx = target.x - (source.originX ?? source.x);
            dy = target.y - (source.originY ?? source.y);
        }
        const angle = contact?.impulseAngle ?? (DMath.hypot(dx, dy) < 1 / FP
            ? (target.id * FOLLOW.goldenAngle) % (Math.PI * 2)
            : DMath.atan2(dy, dx));
        const impactDistance = contact?.heightGap ? DMath.hypot(distance, contact.heightGap) : distance;
        const falloff = contact?.radius
            ? Math.max(CONFIG.impact.edgeStrength, 1 - impactDistance / (contact.radius + target.radius))
            : 1;
        const mass = profile.mass * (kind === 'melee' || kind === 'charge' ? StrikePhysics.mass(source) : 1);
        if (target.isCore) {
            if (contact?.recoil && Object.hasOwn(CONFIG.units, source.type))
                ImpactResponse.for(source).recoilUnit(amount, kind);
            if (kind !== 'electric')
                VillageRouteMotor.for(target).applyKick(angle, mass, contact?.speed ?? profile.speed, strength * falloff, contact?.transferred);
            return strength;
        }
        const gain = kind === 'burst' ? CONFIG.impact.launch.burstGain : 1;
        const impulse = contact?.transferred ?? StrikePhysics.collisionImpulse(mass, contact?.speed ?? profile.speed, StrikePhysics.mass(target), strength * falloff * gain);
        if (impulse > 0) {
            ImpactResponse.for(target).applyImpulseAlong(angle, impulse, contact?.lift ?? (kind === 'burst' ? 1 : 0));
            CombatVitals.for(target).hitStop();
            if (contact?.recoil && !source.isCore && Object.hasOwn(CONFIG.units, source.type)) {
                ImpactResponse.for(source).applyImpulseAlong(angle + Math.PI, impulse * CONFIG.impact.recoilFraction);
                CombatVitals.for(source).hitStop();
            }
        }
        return strength;
    }
    applyImpulseAlong(angle, impulse, lift = 0) {
        const unit = this.#body;
        const { maxSpeed, liftRatio } = CONFIG.impact.launch;
        if (unit.ownerUnit) {
            const v = impulse/StrikePhysics.mass(unit);
            unit.motion.impulse(DMath.cos(angle)*v,DMath.sin(angle)*v,Math.min(v,maxSpeed)*liftRatio*lift,maxSpeed);
            return;
        }
        unitImpact.body(unit).applyImpulse({
            x: DMath.cos(angle) * impulse,
            y: DMath.sin(angle) * impulse,
            z: lift ? Math.min(impulse, StrikePhysics.mass(unit) * maxSpeed) * liftRatio * lift : 0,
        });
    }
}



class CampaignImage {
    static getView(state) {
        if (state.expeditionDisplay) return state.view;
        const counts = SettlementGrowth.unitCounts(state);
        const population = SettlementGrowth.populationOf(counts);
        const cap = capacity(state);
        let objective = rulesOf(state).objective;
        if (!objective) {
            if (CampaignBoards.isOpen(state) && ExpeditionInspection.getCampaignBoard(state) === 0 && !state.stats.kills) {
                objective = state.buildings.reduce((count, b) => count + (b.cells && UnitDefinition.squad(b) ? b.cells.length : 0), 0) > 1
                    ? '부대를 진격시켜 약한 적 마을을 공략하세요.'
                    : '병영을 붙여 병종을 바꾸거나, 띄워서 부대를 늘리세요.';
            } else objective = '부품을 모아 부대를 늘리고 적 거점을 공략하세요.';
        }
        const workers = state.units.filter(
            (unit) => VillageAffiliation.owned(state, unit) && unit.type === 'worker' && unit.hp > 0,
        );
        const workerMap = new Map(workers.map((unit) => [unit.id, unit]));
        const availableNodes = state.nodes.filter(SalvageSite.harvestable);
        const activeNodes = new Set(availableNodes.map((node) => node.id));
        let partsInTransit = workers.reduce((sum, unit) => sum + unit.carry, 0);
        for (const node of availableNodes) {
            if (node.force <= 1 || node.carriers.length < node.force) continue;
            if (assembledCrew(node, workerMap)) partsInTransit += node.parts;
        }
        const engineDemandPerSecond = (state.base.overclock ?? 0) * CONFIG.buildings.engine.energyPerSecond;
        const recent = villageEconomy.rates(state);
        const turrets = WorkshopSupply.turretPowerDemand(state);
        const economy = {
            ...VillageDevelopment.supply(state),
            linkSaving: LINK_SAVING,
            ...turrets,
            recentRates: recent,
            recentEnergyWindowMs: CONFIG.economy.energyWindowMs,
            engineDemandPerSecond,
            demandPerSecond: engineDemandPerSecond + recent.repair + recent.magnet + recent.radar +
                turrets.orbitDemandPerSecond + turrets.turretDemandPerSecond,
            partsInTransit,
            workingWorkers: workers.filter((unit) => unit.carry > 0 || activeNodes.has(unit.nodeId))
                .length,
            workersTotal: workers.length,
        };
        economy.recentEnergySpentPerSecond =
            recent.turret + recent.repair + recent.orbit + recent.engine + recent.magnet + recent.radar;
        return {
            population,
            cap,
            counts,
            objective,
            regionName: CampaignBoards.isOpen(state) ? CONFIG.boards[ExpeditionInspection.getCampaignBoard(state)].name : VillageAffiliation.getWorldMap(state).boards[Math.max(0, ExpeditionInspection.boardAt(state, state.base.x))].name,
            energyPerSecond: economy.powerPerSecond,
            economy,
            enemyCount: state.units.filter((unit) => unit.hp > 0 && FactionRelations.opponents(state, unit) &&
                (!rulesOf(state).expedition || ExpeditionInspection.getCampaignBoard(state, unit.x) === ExpeditionInspection.getCampaignBoard(state))).length,
        };
    }
    static forkGame(state) {
        if (!state || state.world || state.multiplayer || !state.villages ||
            state.schema !== rulesOf(state).schema(state))
            throw new TypeError('Expected a local simulation world');

        const source = { ...state, events: [] };
        if (state.openWorld) {
            source.openWorld = {
                ...state.openWorld,
                boards: state.openWorld.boards.map(board => board && { ...board, effects: [] }),
            };
        } else source.effects = [];

        // Keep aliases between the route and its target. The pathfinder is derived
        // from navSpec and owns mutable scratch space, so never clone/share it.
        const travel = portalCrossings.get(state);
        const { world, crossing } = structuredClone({
            world: source,
            crossing: travel && travel.forkData(),
        });
        if (world.openWorld) CampaignBoards.for(world).attach(CONFIG, state);
        for (const board of world.openWorld?.boards ?? [world]) {
            if (!board) continue;
            const villages = board.ecology ? BoardPopulation.villages(board) : board.villages;
            for (const village of villages) WorldVillageDirectory.for(world).attachVillage(village);
        }
        WorldVillageDirectory.for(world).attachPlayerFields();
        if (crossing) portalMovement.restore(world, crossing);
        // Escort status remains available before the next AI scan.
        escortRadar.copy(state, world);
        return world;
    }
    static snapshotGame(state) {
        if (VillageAffiliation.worldOf(state).multiplayer) throw new Error('Multiplayer world is not a campaign save');
        const { effects, events, ...authoritative } = state;
        const snapshot = JSON.parse(JSON.stringify(authoritative));
        if (snapshot.openWorld) for (const record of snapshot.openWorld.boards) if (record) {
            delete record.effects;
            const player = record.villages.find(v => v.id === 0);
            if (player) delete player.base.jumpAim;
        }
        if (portalCrossings.has(state)) {
            const player = snapshot.openWorld ? snapshot.openWorld.boards[snapshot.openWorld.currentBoardId].villages[0] : snapshot.villages[0];
            setBaseDestination(player.base);
            villageOrders.for(player).follow(player.base.x, player.base.y);
            villageOrders.for(player).clearRecall();
        }
        return snapshot;
    }
    static restoreOpenCampaign(snapshot) {
        const state = JSON.parse(JSON.stringify(snapshot)), data = state.openWorld;
        const fail = () => { throw new Error('대형 원정 저장 데이터 오류'); };
        if (state.mode !== 'campaign' || data?.generationVersion !== CAMPAIGN_TERRAIN_GENERATION ||
            !Array.isArray(data.boards) || data.boards.length !== CONFIG.boards.length ||
            !Number.isInteger(data.currentBoardId) || !data.boards[data.currentBoardId] ||
            !['playing','defeat'].includes(state.status) ||
            !Number.isSafeInteger(state.tick) || state.tick<0 || state.elapsedMs !== TIME.tickToMs(state.tick) ||
            !Number.isSafeInteger(state.nextId) || state.nextId<0 ||
            state.unlockedBoard !== CONFIG.boards.length-1) fail();
        const player = data.boards[data.currentBoardId].villages?.find(v => v.id === 0);
        if (!player || state.identity !== undefined || (state.defeatedBy !== undefined &&
            (state.status !== 'defeat' || !VillageIdentity.isValid(state.defeatedBy) || !state.defeatedBy.rivalry))) fail();
        if (player.base?.rebuildUntilMs !== undefined)
            SaveNumbers.finite(player.base.rebuildUntilMs, 'base.rebuildUntilMs', 0, state.elapsedMs + REBUILD_ESCAPE_MS);
        const initialized = data.boards.flatMap((record,id) => record ? [id] : []);
        if (!Array.isArray(state.openedRegions) || state.openedRegions.length !== initialized.length ||
            initialized.some(id => !state.openedRegions.includes(id)) ||
            !Array.isArray(state.clearedRegions) || new Set(state.clearedRegions).size !== state.clearedRegions.length ||
            state.clearedRegions.some(id => !Number.isInteger(id) || id<0 || id>=CONFIG.boards.length)) fail();
        CampaignBoards.for(state).attach(CONFIG);
        WorldVillageDirectory.for(state).attachPlayerFields(player);
        state.events = [];
        const ids = new Set();
        const register = id => { if (!Number.isSafeInteger(id) || id<0 || id>state.nextId || ids.has(id)) fail(); ids.add(id); };
        const deadline = n => Number.isSafeInteger(n) && n>=0;
        const fogWords = Math.ceil((OPEN_WORLD.boardSize/OPEN_WORLD.fogCell)**2/32);
        for (const id of initialized) CampaignBoards.for(state).withBoard(id,() => {
            const record = CampaignBoards.record(state), def = CampaignBoards.definition(state), ec = record.ecology;
            if (record.boardId !== id || !Array.isArray(record.units) || !Array.isArray(record.nodes) ||
                !Array.isArray(record.villages) || !Array.isArray(record.projectiles) ||
                !ec || !Array.isArray(ec.habitats) || ec.habitats.length !== def.habitats.length ||
                !Array.isArray(ec.villageSlots) || ec.villageSlots.length !== def.villages.length ||
                !BoardEncounterLeases.valid(ec, state.elapsedMs, id) || !ec.sleeping || typeof ec.sleeping !== 'object' || Array.isArray(ec.sleeping) ||
                !Array.isArray(ec.dormantVillages) || !Array.isArray(ec.dormantProjectiles) ||
                ec.dormantVillages.some((entry) => !entry?.village || entry.village.id === 0 ||
                    !Array.isArray(entry.units) || entry.units.some((u) => u.villageId !== entry.village.id ||
                        (u.type === 'worker' && u.nodeId != null))) ||
                !Array.isArray(ec.discovered) || ec.discovered.length !== fogWords ||
                ec.discovered.some(n => !Number.isInteger(n) || n<0 || n>0xffffffff)) fail();
            if (!VillageIntelContract.board(record, state.tick)) fail();
            record.effects = [];
            const units = BoardPopulation.units(record), byId = new Map(units.map(u=>[u.id,u]));
            const villages = BoardPopulation.villages(record), shots = BoardPopulation.projectiles(record);
            CampaignSave.squads(villages, units, shots, record, state);
            const owners = new Map(villages.map(v=>[v.id,v]));
            const dormantIds = new Set(ec.dormantVillages.map((entry) => entry.village.id));
            if (record.units.some((u) => dormantIds.has(u.villageId))) fail();
            const slots = new Set();
            for (const v of villages) {
                register(v.id);
                if (!v.base.compactGrid) fail();
                if (v.villageSlot == null && v.identity !== undefined) fail();
                if (v !== player) {
                    if (v.lastFieldTick !== undefined && (!deadline(v.lastFieldTick) || v.lastFieldTick > state.tick)) fail();
                    if (v.stronghold ? v.villageSlot != null : !def.villages[v.villageSlot]) fail();
                    const profile = v.stronghold ? SettlementProfile.forCamp(id, 3, 0, state.seed)
                        : SettlementProfile.forSite(id, def.villages[v.villageSlot], state.seed);
                    if ((v.opening === true) !== Boolean(profile.opening) ||
                        v.style !== SettlementProfile.styleOf(v.buildings, v.brain.style) ||
                        v.brain.seed !== profile.layoutSeed ||
                        v.brain.limit !== SettlementGrowth.growthLimit(profile, v.brain.style, v.stronghold || profile.opening) ||
                        (v.stronghold && (v.base.cols !== profile.cols || v.base.rows !== profile.rows)) ||
                        v.base.cols < profile.cols || v.base.rows < profile.rows ||
                        (profile.opening
                            ? v.base.cols !== profile.cols || v.base.rows !== profile.rows ||
                                v.base.maxHp !== profile.coreHp || v.buildings.length !== 3 ||
                                v.buildings[0].type !== 'core' || v.buildings[1].type !== 'barracks' ||
                                v.buildings[1].rosterCap !== 5 || v.buildings[2].type !== 'socket'
                            : v.buildings.some(b => b.rosterCap !== undefined)) ||
                        (v.pendingRoster !== undefined && (v.pendingRoster !== true ||
                            units.some(u => u.villageId === v.id)))) fail();
                }
                if ((v.id===0)!==(v===player) || (v.id===0 && id!==data.currentBoardId) ||
                    v.boardId!==id || v.base.boardId!==id || v.base.id!==v.id ||
                    (v === player && v.factionId !== 0) || !Array.isArray(v.buildings) ||
                    VILLAGE_FIELDS.some(k=>!Object.hasOwn(v,k))) fail();
                if (v.villageSlot !== undefined) {
                    const slot=ec.villageSlots[v.villageSlot];
                    if (!slot || slot.entityId!==v.id || slots.has(v.villageSlot)) fail();
                    const identity = VillageIdentity.create(state.seed, id, v.villageSlot, slot.sequence - 1);
                    // Older saves have no historical counters. Never infer victories
                    // from unit kills or inherit the previous occupant’s record.
                    if (v.identity === undefined) v.identity = identity;
                    if (!VillageIdentity.isValid(v.identity) || v.identity.code !== identity.code ||
                        v.identity.generation !== identity.generation) fail();
                    v.name = VillageIdentity.nameOf(v.identity);
                    slots.add(v.villageSlot);
                }
                for (const building of v.buildings) register(building.id);
                CampaignSave.snapshot({...state,...v,openWorld:data,aiAcc:record.aiAcc,units:[],nodes:[],projectiles:[],boardDepositDefs:def.deposits});
                WorldVillageDirectory.for(state).attachVillage(v);
            }
            for (const u of units) {
                register(u.id);
                const owner=owners.get(u.villageId);
                const detachedCorpse = DeathDisposition.airborne(u) && !u.spawnOrigin;
                if (u.boardId!==id || u.hp>u.maxHp ||
                    (u.villageId!==null
                        ? (!owner || owner.factionId!==u.factionId || u.spawnOrigin)
                        : (!detachedCorpse && (!u.spawnOrigin || u.factionId!==WILD_FACTION)))) fail();
            }
            for (const [key,list] of Object.entries(ec.sleeping)) {
                if (!Array.isArray(list)) fail();
                for (const u of list) if ((!u.spawnOrigin && !DeathDisposition.airborne(u)) ||
                    (u.hp <= 0 && !DeathDisposition.awaitingFuseBurst(u) && !DeathDisposition.airborne(u)) ||
                    String(EcologyGrid.chunk(u.x,u.y))!==key) fail();
            }
            let occupied=0;
            ec.habitats.forEach((habitat,index)=>{
                const template=def.habitats[index];
                if (habitat.id!==index || habitat.zoneId!==template.zoneId || habitat.giant!==template.giant ||
                    habitat.home?.x!==template.home.x || habitat.home?.y!==template.home.y ||
                    !deadline(habitat.generation) || !deadline(habitat.attempt) || !deadline(habitat.dueMs)) fail();
                if (habitat.entityId===null) {
                    // Never spawned yet, or dead and waiting out the respawn.
                    if (habitat.generation && !habitat.dueMs) fail();
                    return;
                }
                if (!habitat.generation) fail();
                const u=byId.get(habitat.entityId), o=u?.spawnOrigin;
                if (!u || !o || !u.boss || u.giant!==template.giant || u.level!==template.level ||
                    o.boardId!==id || o.zoneId!==habitat.zoneId || o.habitatId!==habitat.id ||
                    o.generation!==habitat.generation || habitat.dueMs!==0 ||
                    (u.hp<=0 && !DeathDisposition.awaitingFuseBurst(u))) fail();
                occupied++;
            });
            if (occupied!==units.filter(u=>u.spawnOrigin).length) fail();
            ec.villageSlots.forEach((slot,i)=>{
                if (slot.id!==i || !deadline(slot.dueMs) || !deadline(slot.sequence) ||
                    (slot.entityId!==null && (!slots.has(i) || owners.get(slot.entityId)?.villageSlot!==i))) fail();
            });
            const deposits=new Set();
            for (const node of record.nodes) { register(node.id); if (node.boardId!==id) fail();
                if (node.deposit!==undefined) { if(deposits.has(node.deposit)) fail(); deposits.add(node.deposit); } }
            if (deposits.size!==def.deposits.length) fail();
            for (const shot of shots) { register(shot.id); if(shot.boardId!==id) fail(); }
            CampaignSave.snapshot({...state,...player,openWorld:data,buildings:[],units,nodes:record.nodes,projectiles:shots,
                aiAcc:record.aiAcc,boardDepositDefs:def.deposits});
            for (const unit of units) unit.z ??= 0;
            CampaignSave.alerts(state);
            salvageFleet.for(state).roster.restore();
        });
        return state;
    }
    static #hasOutdatedGiants(boards) {
        if (!Array.isArray(boards) || boards.length !== CONFIG.boards.length) return false;
        // Wild giants roam the board or sleep in a chunk. A mixed population
        // is not a previous release and must still go through save validation.
        let scale = null;
        for (const board of boards) {
            if (!board) continue;
            if (!board.ecology?.sleeping) return false;
            for (const units of [board.units, ...Object.values(board.ecology.sleeping)]) {
                if (!Array.isArray(units)) return false;
                for (const unit of units) {
                    if (unit?.boss !== true) continue;
                    const match = UnitSave.outdatedGiantScale(unit);
                    if (!match || (scale !== null && scale !== match)) return false;
                    scale = match;
                }
            }
        }
        return scale !== null;
    }
    static isOutdatedCampaignSave(snapshot) {
        return !!snapshot && snapshot.mode === 'campaign' &&
            (snapshot.schema !== SAVE_FORMAT ||
                snapshot.openWorld?.generationVersion !== CAMPAIGN_TERRAIN_GENERATION ||
                CampaignImage.#hasOutdatedGiants(snapshot.openWorld.boards));
    }
    static restoreGame(snapshot) {
        if (CampaignImage.isOutdatedCampaignSave(snapshot)) throw new Error(OUTDATED_SAVE);
        if (snapshot?.mode !== 'campaign') throw new Error('지원하지 않는 저장 형식입니다.');
        return CampaignImage.restoreOpenCampaign(snapshot);
    }
}

export { VILLAGE_CELL };

// 적은 아군과 같은 병종·같은 수치를 쓴다. 난이도는 편성 수로만 정한다. loot는 방어대 전체의 전리품이다.


const MAX_RESERVED_VILLAGE_UNITS = MAX_VILLAGE_UNITS - 1 + Math.max(
    ...Object.values(CONFIG.buildings).map(def => def.squad?.capacity ?? 0),
);
const CAMPS = Object.entries(CONFIG.camps);

export const SAVE_FORMAT = OPEN_WORLD.schema;
export const MULTIPLAYER_FORMAT = 38;
export const OUTDATED_SAVE = '이전 버전의 원정 기록은 이어 할 수 없어요. 새 원정을 시작해 주세요.';

// Tick indices are sequence numbers. Ask GameKit whether the elapsed phase crosses a period,
// without adding persistent counters for stateless global cadence (audio and deposit refill).

const MAX_TURRET_RANGE = Math.max(
    ...Object.values(CONFIG.buildings).map((building) => building.weapon?.range ?? 0),
);

const PROJECTILE = { speed: 450, radius: 4, durationMs: 1400 };

const unitImpact = new UnitImpactModel(FP, TIME, CONFIG.impact, StrikePhysics.mass);

const FOLLOW = Object.freeze({ arrivalMs: 200, settleDistance: 1, bodyGap: 6, hullClearance: 45, goldenAngle: 2.399963229728653 });
const ATTACK_ADVANCE = { clearance: 100, startMargin: 25 };
// The escort alert is sampled at the existing AI cadence.

export { MARCH };

const COMBAT_AI = Object.freeze({
    responseMs: 20000,
    scanRadius: 350,
    looseLeash: 550,
    pursuitMargin: 250,
    targetStickiness: 25,
    retreatFraction: 0.45,
    retreatMargin: 25,
    retreatStep: 100,
});
const BASE_ARRIVAL_DISTANCE = 6;

const SPAWN_PADDING = 30;
const CARGO_RADIUS = 25;
export { SALVAGE };


export function getBuildingPosition(base, building, output = undefined) { return FieldMetric.getBuildingPosition(base, building, output); }

const VILLAGE_GROWTH = Object.freeze({
    initialHp: 1500,
    coreHpGains: [1000, 2000],
    firstExpansionCellCost: 25,
    expansionCellCostStep: 6.25,
});
export function getBuildingPowerPerSecond(building) { return VillageDevelopment.production(building); }

export function hasFacility(state, type) { return VillageDevelopment.hasFacility(state, type); }
export function engineActive(state) { return VillageDevelopment.engineActive(state); }

class VillageDevelopment {
    static energyCapacity(power) { return 100 + power.generatorCount * CONFIG.buildings.generator.storageCapacity; }
    static supply(state) {
        let corePowerPerSecond = 0;
        let generatorCount = 0;
        let generatorPowerPerSecond = 0;
        for (const building of state.buildings) {
            if (building.type === 'core') corePowerPerSecond += getBuildingPowerPerSecond(building);
            if (building.type === 'generator' && building.progress >= 1) {
                generatorCount++;
                generatorPowerPerSecond += getBuildingPowerPerSecond(building);
            }
        }
        const padPowerPerSecond = getCircuitEffect(state)?.powerPerSecond ?? 0;
        return {
            corePowerPerSecond,
            generatorPowerPerSecond,
            generatorCount,
            padPowerPerSecond,
            powerPerSecond: corePowerPerSecond + generatorPowerPerSecond + padPowerPerSecond,
        };
    }
    static expansionCost(level) {
        const current = SettlementProfile.grid(level);
        const next = SettlementProfile.grid(level + 1);
        const addedCells = next.cols * next.rows - current.cols * current.rows;
        const cellCost = VILLAGE_GROWTH.firstExpansionCellCost +
            VILLAGE_GROWTH.expansionCellCostStep * (level - 1);
        return { parts: addedCells * cellCost, energy: 0 };
    }

    static production(building) {
        return building?.progress >= 1 ? CONFIG.buildings[building.type].powerPerSecond ?? 0 : 0;
    }
    static hasFacility(state, type) {
        return state.buildings.some(b => b.type === type && b.progress >= 1);
    }
    static engineActive(state) {
        return state.base.overclock > 0 && state.base.moving;
    }
    static hullHp(stage) {
        return VILLAGE_GROWTH.coreHpGains.slice(0, stage).reduce((n, gain) => n + gain, VILLAGE_GROWTH.initialHp);
    }
    static squadCapacity(state, includePending = false) {
        let total = 0;
        for (const building of state.buildings) {
            if (includePending || building.progress >= 1) total += UnitDefinition.squad(building)?.capacity ?? 0;
        }
        return total;
    }
    static #owners = new WeakMap();
    static for(village) {
        let owner = this.#owners.get(village);
        if (!owner) { owner = new VillageDevelopment(village); this.#owners.set(village, owner); }
        return owner;
    }
    #village;
    constructor(village) { this.#village = village; }
    preview() {
        const state = this.#village;
        const base = state.base;
        const level = DeckShape.level(base);
        const next = SettlementProfile.grid(level + 1);
        const cost = VillageDevelopment.expansionCost(level);
        const used = state.buildings.reduce((sum, b) => sum + (b.cells?.length ?? b.w * b.h), 0);
        const result = {
            ok: false,
            code: 'inactive',
            level,
            cols: base.cols,
            rows: base.rows,
            coreHpGain: VILLAGE_GROWTH.coreHpGains[level - 1] ?? 0,
            nextCols: next.cols,
            nextRows: next.rows,
            used,
            cells: base.cols * base.rows,
            nextCells: next.cols * next.rows,
            cost,
        };
        if (state.status !== 'playing' || base.hp <= 0) return result;
        const enlarged = { ...base, ...next };
        if (!DeckSave.grid(enlarged, CampaignBoards.isOpen(state)))
            return { ...result, code: 'limit' };
        if (!VillageWallet.affordable(state.resources, cost)) return { ...result, code: 'parts' };
        const rt = boardRuntimes.for(state);
        const { terrain } = rt.villageNavigation.for(base);
        const villages = CampaignBoards.isOpen(state) ? BoardPopulation.villages(CampaignBoards.record(state)) : state.villages;
        if (!terrain.poseClear(enlarged) ||
            villages.some((v) => v.id !== VillageAffiliation.ownerId(state) && v.base.hp > 0 && VillageHull.separation(enlarged, v.base)))
            return { ...result, code: 'space' };
        return { ...result, ok: true, code: 'ready' };
    }
    expand(expectedLevel) {
        const state = this.#village;
        const plan = this.preview();
        if (!plan.ok || plan.level !== expectedLevel) {
            FieldPublication.for(state).event('warning', plan.code === 'space'
                ? '주변 장애물과 마을에서 떨어진 뒤 확장하세요.'
                : '마을 확장 조건이 변경되었습니다. 다시 확인하세요.');
            return;
        }
        villageEconomy.spend(state, plan.cost);
        // Grow one column on each side. Alternate the new row between the two sides
        // to keep existing facilities near their old world positions and the core centered.
        for (const building of state.buildings) {
            building.col++;
            if (plan.level % 2 === 0) building.row++;
        }
        if (state.identity) state.identity = { ...state.identity, stage: state.identity.stage + 1 };
        CombatVitals.for(state.base).expand(plan.coreHpGain);
        state.base.stage = Math.min(plan.level, VILLAGE_GROWTH.coreHpGains.length);
        Object.assign(state.base, { cols: plan.nextCols, rows: plan.nextRows, route: null });
        state.base.radius = VillageFrame.shape(state.base).halfWidth;
        VillageRouteQuery.for(state).recoverVillagePosition(boardRuntimes.for(state));
        effect(state, 'ring', state.base.x, state.base.y, {
            radius: VillageFrame.shape(state.base).halfWidth, durationMs: 1200,
        });
        FieldPublication.for(state).event('build', `마을 Lv.${plan.level + 1} · +${plan.nextCells - plan.cells}칸`, {
            villageExpanded: true,
            level: plan.level + 1,
            parts: plan.cost.parts,
            addedCells: plan.nextCells - plan.cells,
        });
    }
    refreshCapacity() {
        const state = this.#village;
        state.energyCap = VillageDevelopment.energyCapacity(VillageDevelopment.supply(state));
        VillageWallet.for(state.resources).capEnergy(state.energyCap);
    }
}
export function getVillageExpansion(state) { return VillageDevelopment.for(state).preview(); }

function expandVillage(state, expectedLevel) { return VillageDevelopment.for(state).expand(expectedLevel); }

export const SQUAD_REFILL_MS = VillageSquads.refillMs;

// Only completed buildings field a squad. Construction also reserves the safety limit.
export function capacity(state, includePending = false) { return VillageDevelopment.squadCapacity(state, includePending); }

function nextId(state) { return WorldVillageDirectory.for(state).nextId(); }
const villageEconomy=new VillageEconomy(CONFIG.economy,{
 hasOutput, writeOwner:state=>state.villages.find(v=>v.id===VillageAffiliation.ownerId(state)),
 readOwner:state=>state.world?state:VillageAffiliation.primaryPlayer(state)
});

export function getWorldMap(state) { return VillageAffiliation.getWorldMap(state); }
export function playerOwned(state) { return VillageAffiliation.playerOwned(state); }

function villageMaxHp(stage) { return VillageDevelopment.hullHp(stage); }

function makeSettlement(state, site, profile) { return FieldEntityRoster.for(state).admitSettlement(site, profile); }

const salvageFleet = new SalvageFleet({
    addNode, periodDue: FieldMetric.periodDue, getBuildingPosition: FieldMetric.getBuildingPosition, villageEconomy, effect, event, owned: VillageAffiliation.owned, siteAccess: SalvageAccess.siteAccess,
    nearestEnemy, canReach, SALVAGE, DISTANCE: FieldMetric.DISTANCE, formationGoal: FieldFormation.formationGoal, crewPosition: SalvageGeometry.crewPosition, pickupPosition,
    villageOf: VillageAffiliation.villageOf, CARGO_RADIUS, desiredStep,
});


// Used only when placing a village with an empty roster.

function syncStorage(state) { return VillageDevelopment.for(state).refreshCapacity(); }

// Persist only the simulation DTOs. This registry derives its per-village session from the
// authoritative object identity, so restoring or forking a campaign never shares a roster.
const villageSquads = new VillageSquadRegistry({
    actorRadiusLimit: FieldMetric.actorRadiusLimit, worldOf: VillageAffiliation.worldOf, ownerId: VillageAffiliation.ownerId, owned: VillageAffiliation.owned, addUnit, dropWorkerCargo: (state, worker) => salvageFleet.for(state).roster.drop(worker), event, effect,
    hullExtent: FieldMetric.hullExtent, getBuildingPosition: FieldMetric.getBuildingPosition, positionFromAnchor,
    goldenAngle: FOLLOW.goldenAngle, spawnPadding: SPAWN_PADDING, impact: unitImpact,
    runtimeFor: state => boardRuntimes.for(state),
});
export function getSquadStatus(state, buildingId) {
    return villageSquads.for(state).status(buildingId);
}
// A dismantled mount no longer owns a valid firing profile.
function clearTurret(state, id) { return VillageRebuild.for(state).clearTurret(id); }

const REBUILD_SPAWN_RADIUS = 3 * OPEN_WORLD.simulationChunk;
const REBUILD_SPAWN_MIN_SHIFT = 650;
const REBUILD_SPAWN_PLAYER_CLEARANCE = OPEN_WORLD.exclusion + PORTAL.exitSearchRadius;

const REBUILD_ESCAPE_MS = 4000;
const arsenals = new VillageArsenalRegistry({
    queryHostileUnits, DISTANCE: FieldMetric.DISTANCE, canStrike: CombatReach.canStrike, visitWeaponBodies, damage, effect, recordCombatAlert, launchProjectile: (v, ...args) => boardShots.for(v).launch(...args),
    getBuildingPosition: FieldMetric.getBuildingPosition, launchDeckPose: ExpeditionInspection.launchDeckPose, actorRadiusLimit: FieldMetric.actorRadiusLimit, turretEnergy: WorkshopSupply.turretEnergy, villageEconomy, distanceToAttackSegment: CombatReach.distanceToAttackSegment, clamp: FieldMetric.clamp, ownerId: VillageAffiliation.ownerId, mechanicalHit,
});
const boardShots = new ProjectileRegistry({
    worldOf: VillageAffiliation.worldOf, playerOwned: VillageAffiliation.playerOwned, nextId, blastAt, damage, effect, arsenals, launchDeckPose: ExpeditionInspection.launchDeckPose,
});
const aftermaths = new BoardAftermathRegistry({
    playerOwned: VillageAffiliation.playerOwned, owned: VillageAffiliation.owned, addNode, dropWorkerCargo: (state, worker) => salvageFleet.for(state).roster.drop(worker), periodDue: FieldMetric.periodDue, effect, event, villageLoot: ExpeditionInspection.villageLoot,
    ownsDormantTurn: RegionAuthority.ownsDormantTurn, distance: FieldMetric.DISTANCE, escapeMs: REBUILD_ESCAPE_MS,
});

function rebuild(state) { return VillageRebuild.for(state).rebuild(); }
export function defeatPlayer(state) { return VillageRebuild.for(state).defeatPlayer(); }
// Initial squads use the same spawn rules as a newly joined player. The flag
// survives sleep/restore; losing a squad must never grant another free roster.


// Remote ecology is allowed to advance only from its stable owner zone. A
// sealed relay step can never spend currency or move a worker in an unloaded
// neighbour; the local adapter owns every zone and takes the same path.


// Distant villages take staggered economic turns. Temporarily attach just
// this owner's actors so the ordinary build, sensor, worker and movement
// routines own every transaction, without ticking a second combat engine.


// Carry the resting formation with its deck. Only workers walking to a
// resource or returning cargo need an independent destination at this scale.

// A linked shape changes the role only. It never multiplies stats by its footprint.
class UnitCombatStats {
    static maxHp(type, rank) { return CONFIG.units[type].hp * UnitGrowth.power(rank); }
    static damageMultiplier(unit) { return UnitGrowth.power(UnitGrowth.levelOf(unit)); }
    static reach(unit) { return CONFIG.units[unit.type].range; }
}
function unitMaxHp(type, rank) { return UnitCombatStats.maxHp(type, rank); }

function unitDamageMultiplier(unit) { return UnitCombatStats.damageMultiplier(unit); }
function unitRange(unit) { return UnitCombatStats.reach(unit); }

function event(state, type, text, details = undefined) { return FieldPublication.for(state).event(type, text, details); }
// The input port keeps entity ID consumption identical in quiet forecast worlds.
function effect(state, type, x, y, details) { return effects.for(state).emit(type, x, y, details); }
class FieldEntityRoster {
    withdrawOwnedUnits() {
        const state = this.#view;
        for (const unit of state.units)
            if (VillageAffiliation.owned(state, unit) && unit.type === 'worker') salvageFleet.for(state).roster.drop(unit);
        state.units = state.units.filter(unit => !VillageAffiliation.owned(state, unit));
    }
    admitSettlement(site, profile) {
        const state = this.#view;
        const { x, y, factionId, board, slotId } = site;
        const { stage, cols, rows, compactGrid } = profile;
        // A shared world is initialized as a campaign using the shared terrain generation.
        const roaming = slotId != null && rulesOf(state).roamingVillages &&
            state.openWorld?.generationVersion === CAMPAIGN_TERRAIN_GENERATION;
        const identity = roaming ? VillageIdentity.create(state.seed, board, slotId, site.sequence) : null;
        const layout = SettlementPlanner.generate({ ...profile, roaming }, CONFIG);
        const style = SettlementProfile.styleOf(layout, profile.style);
        const brain = SettlementGrowth.settlementBrain(profile, style, slotId == null || profile.opening);
        const fresh = ExpeditionOpening.initialGameState(state.mode, state.seed);
        const hp = profile.coreHp ?? villageMaxHp(stage);
        const id = WorldVillageDirectory.for(state).nextId();
        const v = {
            id, board, boardId: board, factionId, style, brain,
            name: identity ? VillageIdentity.nameOf(identity) : site.name ?? SETTLEMENT_STYLES[style].label[0],
            ...(identity && { identity }),
            ...(slotId == null ? { stronghold: true } : { villageSlot: slotId }),
            ...(profile.opening && { opening: true }),
            home: { x, y }, discovered: false, policyAcc: 0,
            pendingRoster: true,
        };
        if (VillageAffiliation.worldOf(state).multiplayer)
            v.regionZone = slotId == null ? RegionGrid.at(board, x, y)
                : CampaignBoards.record(state).ecology.villageSlots[slotId].regionZone;
        for (const key of VILLAGE_FIELDS) v[key] = fresh[key];
        VillageWallet.for(v.resources).setParts(0);
        Object.assign(v.base, { x, y, hp, maxHp: hp, stage, cols, rows, compactGrid, dir: Math.PI });
        Object.assign(v.order, { x, y });
        WorldVillageDirectory.for(state).attachVillage(v);
        for (const cell of layout) {
            const building = makeBuilding(v, cell.type, cell.col, cell.row);
            if (cell.cells) building.cells = cell.cells.map(c => ({ ...c }));
            if (cell.invested) building.invested = { ...cell.invested };
            if (cell.rosterCap != null) building.rosterCap = cell.rosterCap;
            v.buildings.push(building);
        }
        syncStorage(v);
        state.villages.push(v);
        VillageRouteQuery.for(v).recoverVillagePosition(boardRuntimes.for(state));
        return v;
    }
    static #owners = new WeakMap();
    static for(view) {
        let owner = this.#owners.get(view);
        if (!owner) { owner = new FieldEntityRoster(view); this.#owners.set(view, owner); }
        return owner;
    }
    #view;
    constructor(view) { this.#view = view; }
    admitUnit(type, side, x, y, extra) {
        const state = this.#view;
        const def = CONFIG.units[type];
        const resident = side === 0;
        const villageId = resident ? VillageAffiliation.ownerId(state) : null;
        const factionId = resident ? (state.factionId ?? 0) : WILD_FACTION;
        const rank = extra.level ?? 1;
        const species = extra.boss ? GIANTS[extra.giant] : null;
        const maxHp = species ? species.hp * UnitGrowth.power(rank) : unitMaxHp(type, rank);
        const unit = {
            id: WorldVillageDirectory.for(state).nextId(),
            ...RegionAuthority.entity(VillageAffiliation.worldOf(state), resident ? (state.world ? state : VillageAffiliation.primaryPlayer(state)) : null, {boardId:CampaignBoards.processingBoard(state),x,y},extra.spawnOrigin),
            ...(CampaignBoards.isOpen(state) && { boardId: CampaignBoards.processingBoard(state) }),
            level: rank,
            side: factionId === 0 ? 0 : 1,
            villageId,
            factionId,
            type,
            x,
            y,
            z: 0,
            hp: maxHp,
            maxHp,
            radius: species ? species.radius * UnitGrowth.size(rank) : def.radius * unitBodyScale(rank),
            dir: side === 0 ? 0 : Math.PI,
            action: 'idle',
            hitMs: 0,
            attackMs: 0,
            fireAcc: 0,
            targetId: null,
            nodeId: null,
            carry: 0,
            homeX: x,
            homeY: y,
            ...extra,
        };
        if (side === 0 && unit.formationSlot == null) {
            const used = new Set(
                state.units
                    .filter((other) => other.villageId === villageId && other.hp > 0)
                    .map((other) => other.formationSlot),
            );
            let slot = 0;
            while (used.has(slot)) slot++;
            unit.formationSlot = slot;
        }
        state.units.push(unit);
        return unit;
    }
    placeLoot(x, y, parts, force, fixed) {
        const state = this.#view;
        if (!Number.isFinite(parts) || parts <= 0) return null;
        const node = {
            id: WorldVillageDirectory.for(state).nextId(),
            ...RegionAuthority.entity(VillageAffiliation.worldOf(state), null, {boardId:CampaignBoards.processingBoard(state),x,y}),
            ...(CampaignBoards.isOpen(state) && { boardId: CampaignBoards.processingBoard(state) }),
            x,
            y,
            parts,
            force,
            carriers: [],
            originalParts: parts,
            delivered: false,
            ...fixed,
        };
        state.nodes.push(node);
        return node;
    }
    allocateBuilding(type, col, row, complete) {
        const state = this.#view;
        const def = CONFIG.buildings[type];
        return {
            id: WorldVillageDirectory.for(state).nextId(),
            type,
            col,
            row,
            w: def.w,
            h: def.h,
            progress: complete ? 1 : 0,
            buildRemaining: complete ? 0 : TIME.start(def.buildMs),
            invested: complete ? { parts: 0, energy: 0 } : { ...def.cost },
            ...((def.squad || def.workers) && { replenishMs: 0 }),
            ...(def.weapon && { weapon: { fireAcc: 0, dir: 0 } }),
        };
    }
}
function addUnit(state, type, side, x, y, extra = {}) { return FieldEntityRoster.for(state).admitUnit(type, side, x, y, extra); }
function addNode(state, x, y, parts, force = 1, fixed = null) { return FieldEntityRoster.for(state).placeLoot(x, y, parts, force, fixed); }
function makeBuilding(state, type, col, row, complete = true) { return FieldEntityRoster.for(state).allocateBuilding(type, col, row, complete); }

const CAMP_POST_REACH = new Map(
    CAMPS.map(([, camp]) => {
        let extent = 0;
        ExpeditionOpening.visitCampPosts(camp, (_, x, y) => (extent = Math.max(extent, DMath.hypot(x, y))));
        return [camp, extent];
    }),
);

function initializeOpenBoard(state, id, player = undefined, preferred = undefined) { return OpenBoardPopulation.for(state).initializeOpenBoard(id, player, preferred); }

// Stage the player a short advance toward the opening village, on the same
// side as the nearby mine, so the jump lesson and first battle share a line.

// A scenario supplies only observed values. It never references live actors,
// unobserved opponents, saved worlds or AI controllers.


export function createBattleWorld(options) { return ExpeditionOpening.createBattleWorld(options); }

export function createGame(options = undefined) { return ExpeditionOpening.createGame(options); }

// Opening roster is shared by the single campaign, multiplayer admission and rebuild.
// It owns the installation/placement transition of the supplied existing village DTO.
class VillageOpeningRoster {
    static #buildings = [['core', 2, 1], ['barracks', 5, 1]];
    #village;
    constructor(village) {
        this.#village = village;
    }
    static planNew() {
        return VillageOpeningRoster.plan(VillageOpeningRoster.#buildings.map(([type]) => ({type, progress: 1})));
    }
    install() {
        const v = this.#village;
        if (rulesOf(v).challenges) v.stats.challenges = ChallengeLedger.empty();
        for (const [type, col, row] of VillageOpeningRoster.#buildings) {
            const building = makeBuilding(v, type, col, row);
            if (type === 'barracks') building.cells = [{ col: 0, row: 0 }];
            v.buildings.push(building);
        }
    }
    // Reserve space before joining. Allocate permanent IDs only after placement succeeds.
    static plan(buildings) {
        return buildings.flatMap((b) => {
            const def = CONFIG.buildings[b.type];
            const squad = def.workers ?? def.squad;
            if (!squad || b.progress < 1) return [];
            return Array.from({ length: VillageSquads.initialSize(squad) }, () => ({
                buildingId: b.id, type: squad.type, radius: CONFIG.units[squad.type].radius,
            }));
        });
    }
    place(roster, positions) {
        const v = this.#village;
        roster.forEach(({type,buildingId}, i) => addUnit(v, type, 0, positions[i].x, positions[i].y, { buildingId }));
    }
}

// The authoritative membership owner operates on the existing world DTO, not a
// second roster registry. No serialized field, ID allocation rule or board order changes.
export class ExpeditionRoster {
    static #worlds = new WeakMap();
    #world;
    constructor(world) {
        this.#world = world;
    }
    static for(world) {
        let roster = ExpeditionRoster.#worlds.get(world);
        if (!roster) {
            roster = new ExpeditionRoster(world);
            ExpeditionRoster.#worlds.set(world, roster);
        }
        return roster;
    }
    static player(world, playerId) {
        const id = world.multiplayer?.players.find(p => p.id === playerId)?.villageId;
        if (id === undefined) return null;
        for (const board of world.openWorld.boards) {
            const player = board?.villages.find(v => v.id === id);
            if (player) return player;
        }
        return null;
    }
    static createWorld({ seed = CONFIG.seed, playerId, idBase = 0 } = {}) {
        if (typeof playerId !== 'string' || !playerId) throw new Error('Player ID required');
        const world = ExpeditionOpening.createGame({ seed, idBase });
        ExpeditionRoster.for(world).#initialize(playerId);
        return world;
    }
    #initialize(playerId) {
        const world = this.#world;
        const first = world.villages[0];
        first.status = 'playing';
        first.name = '플레이어 1';
        world.mode = 'multiplayer';
        world.schema = MULTIPLAYER_FORMAT;
        world.multiplayer = { players: [{ id: playerId, villageId: first.id }], deferredCommands: [], held: false };
        if(CONFIG.boards.length!==BOARD_COUNT)throw new Error('Region grid board contract mismatch');
        for(const record of world.openWorld.boards)if(record)RegionAuthority.for(world).stampBoard(record.boardId,CampaignBoards.definition(world,record.boardId));
        WorldVillageDirectory.for(world).attachPlayerFields();
        // The first board was prepared with the smaller single-player faction grid.
        for (const board of world.openWorld.boards) if (board) boardRuntimes.invalidate(board);
    }
    // A fully abandoned entry area starts independently with a disjoint ID range.
    static createColdRegion({ seed, playerId, faction, epoch, tick, clearedBoards }) {
        if (!MULTIPLAYER_PLAYER_FACTIONS.includes(faction)) throw new Error('Invalid starting faction');
        const world = ExpeditionRoster.createWorld({ seed, playerId, idBase: epoch * REGION_ID_STRIDE });
        ExpeditionRoster.for(world).#configureCold(playerId, faction, tick, clearedBoards);
        return world;
    }
    #configureCold(playerId, faction, tick, clearedBoards) {
        const world = this.#world;
        const player = ExpeditionRoster.player(world, playerId);
        const oldId = player.id;
        player.id = WorldVillageDirectory.for(world).nextId();
        player.factionId = faction;
        player.name = '플레이어 ' + (faction === 0 ? 1 : faction - 3);
        WorldVillageDirectory.for(world).attachVillage(player);
        world.multiplayer.players[0].villageId = player.id;
        for (const unit of world.units) if (unit.villageId === oldId) {
            unit.villageId = player.id;
            unit.factionId = faction;
            unit.side = faction === 0 ? 0 : 1;
        }
        world.tick = tick;
        world.elapsedMs = TIME.tickToMs(tick);
        world.clearedRegions = [...clearedBoards];
        for (const board of world.openWorld.boards)
            if (board && world.clearedRegions.includes(board.boardId)) new BoardPopulation(board).removeClearedStrongholds();
    }
    join(playerId, assignedFaction = undefined, { live = false } = {}) {
        const world = this.#world;
        const players = world.multiplayer?.players;
        if (!players || typeof playerId !== 'string' || !playerId || players.some(p => p.id === playerId) ||
            players.length >= MULTIPLAYER_MAX_PLAYERS) throw new Error('Invalid multiplayer admission');
        const factions = new Set(players.map(p => ExpeditionRoster.player(world,p.id).factionId));
        const factionId = assignedFaction ?? MULTIPLAYER_PLAYER_FACTIONS.find(id => !factions.has(id));
        if (!MULTIPLAYER_PLAYER_FACTIONS.includes(factionId)||factions.has(factionId))throw new Error('Invalid multiplayer faction assignment');
        return CampaignBoards.for(world).withBoard(0, () => {
            const fresh = ExpeditionOpening.initialGameState('campaign', world.seed);
            const army = VillageOpeningRoster.planNew();
            const start=CampaignBoards.definition(world).start;
            const others=world.villages.filter(v=>VillageAffiliation.playerOwned(v)&&v.base.hp>0);
            const actors=[...others.map(v=>v.base),...world.units.filter(u=>others.some(v=>v.id===u.villageId)&&u.hp>0)];
            // Existing campaign safe site, then nearby deterministic alternatives.
            // New players should not spawn directly inside another player's army.
            const candidates=[start];
            for(let ring=1;ring<=3;ring++)for(let i=0;i<8;i++){
                const angle=i*Math.PI/4;
                candidates.push({x:Math.round(start.x+DMath.cos(angle)*ring*OPEN_WORLD.simulationChunk),
                    y:Math.round(start.y+DMath.sin(angle)*ring*OPEN_WORLD.simulationChunk)});
            }
            let plan=null;
            const entryRadius = live
                ? OPEN_WORLD.activeRadius + (OPEN_WORLD.retentionChunks + 1) * OPEN_WORLD.simulationChunk
                    + PORTAL.exitSearchRadius + OPEN_WORLD.portalClearance
                : PORTAL.exitSearchRadius + OPEN_WORLD.portalClearance;
            for(const point of candidates){
                if(actors.some(actor=>FieldMetric.DISTANCE(actor,point)<OPEN_WORLD.exclusion+PORTAL.exitSearchRadius))continue;
                if(world.multiplayer.region&&!RegionGrid.around(0,point,entryRadius).every(z=>RegionAuthority.owns(world,z)))continue;
                plan=portalMovement.planLocalArrival(world,point,army,fresh.base,-1);
                if(plan)break;
            }
            if (!plan) {
                if (live) return null;
                throw new Error('No free starting position');
            }
            const player = { id: WorldVillageDirectory.for(world).nextId(), name: '플레이어 ' + (factionId === 0 ? 1 : factionId - 3),
                factionId, boardId: 0, status: 'playing', regionPlayer:playerId };
            for (const key of VILLAGE_FIELDS) player[key] = fresh[key];
            Object.assign(player.base, plan.base, { joinedAtMs: world.elapsedMs });
            player.order = { type: 'follow', ...plan.base, targetId: null };
            WorldVillageDirectory.for(world).attachVillage(player);
            players.push({ id: playerId, villageId: player.id });
            world.villages.push(player);
            const opening = new VillageOpeningRoster(player);
            opening.install();
            opening.place(VillageOpeningRoster.plan(player.buildings), plan.positions);
            CampaignBoards.population(world).activate(world);
            CampaignBoards.population(world).settle(world,u => salvageFleet.for(world).roster.assign(u),true);
            world.revision++;
            return player;
        });
    }
    leave(playerId) {
        const world = this.#world;
        const player = ExpeditionRoster.player(world,playerId);
        if (!player) return false;
        if (world.multiplayer.players.length === 1) throw new Error('Close the empty session instead');
        CampaignBoards.for(world).withBoard(player.boardId,() => {
            const ids = new Set([player.id,...world.units.filter(u=>u.villageId===player.id).map(u=>u.id)]);
            for (const u of world.units) if (u.villageId===player.id && u.type==='worker') salvageFleet.for(world).roster.drop(u);
            world.units = world.units.filter(u=>u.villageId!==player.id);
            const keep = p => p.factionId!==player.factionId && !ids.has(p.targetId);
            world.projectiles = world.projectiles.filter(keep);
            CampaignBoards.record(world).ecology.dormantProjectiles = CampaignBoards.record(world).ecology.dormantProjectiles.filter(keep);
            world.villages = world.villages.filter(v=>v!==player);
            portalCrossings.cancel(player);
            world.multiplayer.players = world.multiplayer.players.filter(p=>p.id!==playerId);
            for (const u of world.units) strikeRoster.for(u).forgetTargets(ids);
            for (const v of world.villages) if (ids.has(v.order.targetId)) v.order.targetId=null;
        });
        world.openWorld.currentBoardId = ExpeditionRoster.player(world,world.multiplayer.players[0].id).boardId;
        world.revision++;
        return true;
    }
    apply(command) {
        const world = this.#world;
        const v = ExpeditionRoster.player(world,command?.playerId);
        if (!v || typeof command.type !== 'string') return;
        CampaignBoards.for(world).withBoard(v.boardId,() => {
            if (command.type === 'attack' && command.targetId != null) {
                const target = world.units.find(u=>u.id===command.targetId) ??
                    world.villages.find(other=>other.id===command.targetId)?.base;
                if (!target || !FactionRelations.opponents(v,target) || !CampaignNeighborhood.visible(v,target)) command={...command,targetId:null};
            }
            applyCommand(v,command);
        });
    }
}

// Public simulation/worker/replay compatibility entry points are deliberately
// retained. Runtime consumers call the owning Class; old versioned importers
// can still submit the exact previous signatures without another authority.
export const multiplayerPlayer = ExpeditionRoster.player;
export const createMultiplayerWorld = ExpeditionRoster.createWorld;
export const createColdMultiplayerRegion = ExpeditionRoster.createColdRegion;
export function joinMultiplayer(world, playerId, assignedFaction = undefined, options = {}) {
    return ExpeditionRoster.for(world).join(playerId, assignedFaction, options);
}
export function leaveMultiplayer(world, playerId) {
    return ExpeditionRoster.for(world).leave(playerId);
}
export function applyMultiplayerCommand(world, command) {
    return ExpeditionRoster.for(world).apply(command);
}

// State transfer occurs at a membership boundary only. Restore without the single-player
// save path, which deliberately drops in-flight portal movement and presentation state.

export function snapshotMultiplayer(world) { return MultiplayerImage.for(world).snapshotMultiplayer(); }
export function serializeMultiplayerCheckpoint(world, replacer) { return MultiplayerImage.for(world).serializeMultiplayerCheckpoint(replacer); }
export function restoreMultiplayer(snapshot) { return MultiplayerRestore.restoreMultiplayer(snapshot); }

// Spatial control is derived solely from deterministic state, never camera position.
export function multiplayerRegionReport(world) { return MultiplayerImage.for(world).multiplayerRegionReport(); }

export function configureMultiplayerRegion(world, group, zones, initializedBoards) { return MultiplayerImage.for(world).configureMultiplayerRegion(group, zones, initializedBoards); }
export function composeMultiplayerRegions(snapshots) { return MultiplayerRestore.composeMultiplayerRegions(snapshots); }

export function recoverAbandonedMultiplayerRegions(world, zones, epoch, initializedBoards) { return MultiplayerImage.for(world).recoverAbandonedMultiplayerRegions(zones, epoch, initializedBoards); }

// Rebuilt only when the authoritative board or unlocked geometry changes. Input/render snapshots cannot construct this.
const boardRuntimes = new BoardRuntimeRegistry({isExpedition:state=>rulesOf(state).expedition,mapOf:VillageAffiliation.getWorldMap, fixedPoint:FP, remainderScale:IMPACT_REMAINDER_SCALE, restitution:CONFIG.impact.restitution, navigation:NAVIGATION, stageOf:FieldMetric.gridStage,camps:CAMPS});


export function getCampaignBoard(state, x = undefined) { return ExpeditionInspection.getCampaignBoard(state, x); }

// Only marked copper is conductive. Decorative tracks are not collision geometry.
const starterLane = Object.freeze({
    destination: STARTER_ROUTE.destination,
    start: STARTER_ROUTE.start,
    end: STARTER_ROUTE.portal,
    radius: 175,
    speedMultiplier: 1.5,
    station: Object.freeze({
        x: (STARTER_ROUTE.start.x + STARTER_ROUTE.portal.x) / 2,
        y: STARTER_ROUTE.start.y,
        radius: 200,
        powerPerSecond: 10,
    }),
});

class CircuitInspection {
    static lane(state) {
        if (state.expeditionDisplay) return state.circuitLane;
        const world = VillageAffiliation.worldOf(state);
        return rulesOf(world).expedition &&
            world.openWorld?.generationVersion === CAMPAIGN_TERRAIN_GENERATION &&
            CampaignBoards.processingBoard(state) === STARTER_ROUTE.board
            ? starterLane : null;
    }
    static pad(state) {
        if (state.expeditionDisplay) return state.chargingPad;
        const world = VillageAffiliation.worldOf(state);
        if (!rulesOf(world).expedition || !world.openWorld) return null;
        const site = CampaignBoards.definition(state).station;
        return site ? { ...starterLane.station, x: site.x, y: site.y } : getCircuitLane(state)?.station;
    }
    static effect(state) {
        const station = getChargingPad(state);
        if (!station) return null;
        const lane = getCircuitLane(state);
        const { x, y } = state.base;
        const onTrack = lane && x >= lane.start.x && x <= lane.end.x && Math.abs(y - lane.start.y) <= lane.radius;
        const charging = (x - station.x) ** 2 + (y - station.y) ** 2 <= station.radius ** 2;
        if (!onTrack && !charging) return null;
        return {
            speedMultiplier: onTrack ? lane.speedMultiplier : 1,
            powerPerSecond: charging ? station.powerPerSecond : 0,
        };
    }
}
export function getCircuitLane(state) { return CircuitInspection.lane(state); }

export function getChargingPad(state) { return CircuitInspection.pad(state); }

export function getCircuitEffect(state) { return CircuitInspection.effect(state); }

// Read-only navigation status. The authoritative portal command owns its route.
export function getRegionStrongholdName(boardId) { return ExpeditionInspection.getRegionStrongholdName(boardId); }

export function villageLoot(state, site, layout = undefined, fullPower) { return ExpeditionInspection.villageLoot(state, site, layout, fullPower); }

export function getRegionalStronghold(state) { return ExpeditionInspection.getRegionalStronghold(state); }

export function getPortalTravel(state) { return ExpeditionInspection.getPortalTravel(state); }

// Only expose already computed waypoints; a camera query never allocates a pathfinder.
export function getVillagePath(state) { return ExpeditionInspection.getVillagePath(state); }

export function getWorldPortals(state) { return ExpeditionInspection.getWorldPortals(state); }

function positionFromAnchor(rt, anchor, x, y, radius, minDistance) { return TerrainPassage.for(rt).positionFromAnchor(anchor, x, y, radius, minDistance); }
// Pick a nearby place to turn even if a click lands just inside the obstacle.

function canReach(rt, unit, goal) { return TerrainPassage.for(rt).canReach(unit, goal); }
function desiredStep(rt, unit, goal, speed, dtMs) { return TerrainPassage.for(rt).desiredStep(unit, goal, speed, dtMs); }

// Check each proposed tile, including holes in L, T and zigzag groups.


class FacilityInspection {
    static atCell(state, col, row) {
        if (
            !Number.isInteger(col) ||
            !Number.isInteger(row) ||
            col < 0 ||
            row < 0 ||
            col >= state.base.cols ||
            row >= state.base.rows
        )
            return null;
        return WorkshopSupply.findBuildingOverlap(state, col, row, 1, 1) ?? null;
    }
    static connection(a, b) {
        if (!a.cells || !b.cells || a.id === b.id || b.progress < 1) return false;
        const left = CONFIG.buildings[a.type], right = CONFIG.buildings[b.type];
        if (left.weapon?.kind === 'orbit' || right.weapon?.kind === 'orbit') return false;
        if (!(left.weapon && right.storageCapacity || left.storageCapacity && right.weapon)) return false;
        return a.cells.some(cell => FacilityCells.touches(b, a.col + cell.col, a.row + cell.row));
    }
    static movePreview(state, buildingId, col, row) {
        const building = state.buildings.find(b => b.id === buildingId);
        const result = { ok: false, w: 1, h: 1, cost: { parts: 0, energy: 0 } };
        if (!building?.cells || building.progress < 1 || state.status !== 'playing')
            return { ...result, code: 'missing', reason: '완공된 시설만 옮길 수 있습니다.' };
        result.cells = building.cells;
        if (!Number.isInteger(col) || !Number.isInteger(row) || (col === building.col && row === building.row))
            return { ...result, code: 'target', reason: '다른 칸을 선택하세요.' };
        for (const cell of result.cells) {
            const x = col + cell.col, y = row + cell.row;
            if (x < 0 || y < 0 || x >= state.base.cols || y >= state.base.rows)
                return { ...result, code: 'bounds', reason: '모양 전체가 마을 안에 들어가야 합니다.' };
            const other = getBuildingAtCell(state, x, y);
            if (other && other !== building)
                return { ...result, code: 'occupied', reason: '다른 시설과 겹칩니다.' };
        }
        return { ...result, ok: true, code: 'ready', reason: '이 칸으로 이동' };
    }
    static rectPreview(state, buildingType, col, row, w, h) {
        const result = { ok: false, w, h, cost: { parts: 0, energy: 0 } };
        if (!FacilityRecipe.types(w, h).includes(buildingType))
            return { ...result, code: 'shape', reason: '이 크기로 지을 수 없는 시설입니다.' };
        const def = CONFIG.buildings[buildingType];
        result.cost = { ...def.cost };
        if (state.status !== 'playing' || state.base.hp <= 0)
            return { ...result, code: 'inactive', reason: '지금은 건설할 수 없습니다.' };
        if (!Number.isSafeInteger(col) || !Number.isSafeInteger(row) || col < 0 || row < 0 ||
            col + w > state.base.cols || row + h > state.base.rows)
            return { ...result, code: 'bounds', reason: '격자 안에 시설 전체가 들어가야 합니다.' };
        if (WorkshopSupply.findBuildingOverlap(state, col, row, w, h))
            return { ...result, code: 'occupied', reason: '다른 시설과 겹칩니다.' };
        if (!ChallengeLedger.unlocked(state, buildingType))
            return { ...result, code: 'locked', reason: '도전 과제 달성 후 건설할 수 있습니다.' };
        if (def.unique && state.buildings.some(b => b.type === buildingType))
            return { ...result, code: 'unique', reason: '이미 설치됨' };
        const mounted = def.machine && MachineMount.owner(state.buildings, buildingType);
        if (mounted) return { ...result, code: 'mount', mounted: mounted.type, reason: '전면에 이미 다른 기계가 있습니다.' };
        if (def.squad && capacity(state, true) >= MAX_VILLAGE_UNITS)
            return { ...result, code: 'capacity', reason: '병력 정원 초과' };
        if (!VillageWallet.affordable(state.resources, result.cost))
            return { ...result, code: 'parts', reason: '부품 부족' };
        const cells = GridRectangle.cells(w, h);
        const linked = WorkshopSupply.powerLink(state, { col, row, type: buildingType, cells });
        return { ...result, ok: true, code: 'ready', reason: '', cells, linked };
    }
    static demolitionPreview(state, buildingId) {
        const building = state.buildings.find((item) => item.id === buildingId);
        const result = { ok: false, refund: { parts: 0, energy: 0 } };
        if (!building)
            return { ...result, code: 'missing', reason: '철거할 시설이 없습니다.' };
        if (building.type === 'core')
            return { ...result, code: 'core', reason: '마을 코어는 철거할 수 없습니다.' };
        if (state.status !== 'playing')
            return { ...result, code: 'inactive', reason: '원정 진행 중에만 철거할 수 있습니다.' };
        return {
            ok: true,
            code: 'ready',
            type: building.type,
            refund: {
                parts: Math.floor(building.invested.parts / 2),
                energy: Math.floor(building.invested.energy / 2),
            },
        };
    }
}
export function getBuildingAtCell(state, col, row) { return FacilityInspection.atCell(state, col, row); }

// Only shared edges carry power. The link follows the grid, independent of deck rotation.
const LINK_SAVING = 0.25;
export function powerConnection(a, b) { return FacilityInspection.connection(a, b); }
function checkPowerChallenge(v) { return FieldChallengeTracker.of(v).checkPowerChallenge(powerConnection); }

export function getMovePreview(state, buildingId, col, row) { return FacilityInspection.movePreview(state, buildingId, col, row); }

// A rectangle is a single purchase. Its neighbours never change identity.
export function getRectPreview(state, buildingType, col, row, w, h) { return FacilityInspection.rectPreview(state, buildingType, col, row, w, h); }

export function getDemolitionPreview(state, buildingId) { return FacilityInspection.demolitionPreview(state, buildingId); }


// An order issues a route, but only the chassis route motor advances or
// replaces that hull's index, heading recovery, destination and overclock.
class VillageRouteMotor {
    faceOpening() {
        const base = this.#base;
        base.dir = 0; base.heading = 0; base.turnBlockedMs = 0;
    }
    stopMomentum() {
        delete this.#base.recoil;
        delete this.#base.overclock;
    }
    static #motors = new WeakMap();
    static for(base) {
        let motor = this.#motors.get(base);
        if (!motor) { motor = new VillageRouteMotor(base); this.#motors.set(base, motor); }
        return motor;
    }
    #base;
    constructor(base) { this.#base = base; }
    setDestination(target = null, route = null) {
        const base = this.#base;
        base.target = target;
        base.route = route;
        delete base.turnRecovery;
        base.turnBlockedMs = 0;
        if (!target) {
            base.moving = false;
            delete base.overclock;
        }
    }
    advanceAttack(state, rt) {
        const base = this.#base;
        const objective = CombatSteering.attackObjective(state, rt);
        const distance = FieldMetric.DISTANCE(base, objective);
        if (base.turnRecovery?.steps) return;
        // Distant assaults use the deck's path. Chasing individual soldiers here
        // used to replace the route every AI cycle and reset the stall clock.
        if (rulesOf(state).expedition && distance > MARCH.deployment) {
            if (base.target?.march && FieldMetric.DISTANCE(base.target, objective) <= MARCH.approach) return;
            const point = TerrainPassage.for(rt).villageApproach(base, objective.x, objective.y);
            if (point) return this.setDestination({ ...point, march: true });
        }
        if (base.target?.march) this.setDestination();
        const radius = FieldMetric.hullExtent(base, objective.x - base.x, objective.y - base.y);
        const separation = radius + ATTACK_ADVANCE.clearance;
        if (distance <= separation) return this.setDestination();

        const axisX = (objective.x - base.x) / distance;
        const axisY = (objective.y - base.y) / distance;
        const progress = (x, y) => (x - base.x) * axisX + (y - base.y) * axisY;
        let leader = null;
        let nearest = distance;
        let front = 0;
        let engagementLimit = Infinity;
        for (const unit of rt.playerCombat) {
            if (!VillageAffiliation.owned(state, unit)) continue;
            const advance = progress(unit.x, unit.y);
            if (advance <= 0) continue;
            const remaining = FieldMetric.DISTANCE(unit, objective);
            if (remaining >= distance) continue;
            if (unit.action === 'attack') {
                // Leave room for fighters that have stopped to fire closer to the village.
                const clearance = radius + unit.radius + ATTACK_ADVANCE.startMargin;
                engagementLimit = Math.min(engagementLimit, advance - clearance);
            }
            if (advance <= separation || remaining >= nearest) continue;
            leader = unit;
            nearest = remaining;
            front = advance;
        }
        if (!leader) return this.setDestination();

        // Limit advancement by the actual front, the attack objective and room for engaged allies.
        const maxAdvance = Math.min(front - separation, distance - separation, engagementLimit);
        const targetAdvance = base.target ? progress(base.target.x, base.target.y) : 0;
        const canKeepTarget = targetAdvance > 0 && targetAdvance <= maxAdvance + 1 / FP;
        const minAdvance = canKeepTarget ? BASE_ARRIVAL_DISTANCE : ATTACK_ADVANCE.startMargin;
        if (!canKeepTarget) this.setDestination();
        if (maxAdvance < minAdvance) return;

        const fraction = maxAdvance / front;
        let x = base.x + (leader.x - base.x) * fraction;
        let y = base.y + (leader.y - base.y) * fraction;
        const nav = rt.villageNavigation.for(base, HullNavigationAtlas.axis(base,{x,y}));
        if (!nav.terrain.pointClear(x, y)) {
            nav.terrain.recover(x, y, rt.motion);
            const advance = progress(rt.motion.x, rt.motion.y);
            if (
                advance < minAdvance ||
                advance > maxAdvance + 1 / FP ||
                FieldMetric.DISTANCE({ x, y }, rt.motion) > NAVIGATION.cellSize * 2
            )
                return;
            ({ x, y } = rt.motion);
        }
        const target = { x, y };
        if (canKeepTarget && (base.turnBlockedMs || base.route ||
            FieldMetric.DISTANCE(target, base.target) < ATTACK_ADVANCE.startMargin)) return;
        if (nav.terrain.segmentClear(base.x, base.y, x, y)) return this.setDestination(target);
        const route = nav.route(base, target);
        if (route) this.setDestination(target, route);
    }
    stop(state) {
        const base = this.#base;
        this.setDestination();
        if (state.order.type === 'attack')
            villageOrders.for(state).follow(base.x, base.y);
        FieldPublication.for(state).event('warning', '마을이 빠져나갈 길이 없어요. 다른 곳을 찍어보세요.', {
            code: 'move-route-blocked',
            turnRecoveryExhausted: true,
            diagnosticTick: VillageAffiliation.worldOf(state).tick,
        });
    }
    recover(state, rt) {
        const base = this.#base;
        if (!rulesOf(state).expedition || VillageAffiliation.portalFor(state)) return false;
        const used = base.turnRecovery?.used ?? 0;
        if (used >= MAX_TURN_RECOVERIES) return false;
        const others = state.villages.filter((v) => v.base !== base).map((v) => v.base);
        const steps = VillageRoute.turnRecovery(base, base.target, rt.villageNavigation.for(base).terrain, others, FP);
        if (!steps) return false;
        base.route = null;
        base.turnRecovery = { steps, index: 0, used: used + 1 };
        if (used === 0)
            FieldPublication.for(state).event('move-recovery', '회전할 공간을 찾아 우회 중이에요.');
        return true;
    }
    recoveryStep(dtMs) {
        const base = this.#base;
        const plan = base.turnRecovery;
        if (!plan?.steps) return null;
        delete base.overclock;
        while (plan.index < plan.steps.length) {
            const step = plan.steps[plan.index];
            if (FieldMetric.DISTANCE(base, step) >= 1 / FP) {
                base.moving = true;
                return { ...UnitLocomotion.for(base).directStep(step.x, step.y, CONFIG.villageSpeed, dtMs, 1 / FP), turnTo: step.heading };
            }
            if (Math.abs(VillageFrame.headingDelta(VillageFrame.heading(base), step.heading)) > 1e-5)
                return { x: base.x, y: base.y, turnTo: step.heading };
            plan.index++;
        }
        base.turnRecovery = { used: plan.used };
        return null;
    }
    canMarch(state, rt, remaining) {
        const base = this.#base;
        if (!rulesOf(state).expedition || remaining <= MARCH.approach) return false;
        if (state.villages.some(v => FactionRelations.opponents(base, v.base) &&
            VillageHull.distance(v.base, base) <= base.radius + MARCH.deployment)) return false;
        CombatNeighborhood.for(rt).queryHostileUnits(base, base.x, base.y, base.radius + MARCH.deployment);
        for (const i of rt.nearby) {
            const unit = state.units[i];
            if (unit.type !== 'worker' && FactionRelations.opponents(base, unit) && VillageHull.distance(base, unit) <= MARCH.deployment)
                return false;
        }
        return true;
    }
    goal(state, rt, dtMs) {
        const base = this.#base;
        const attacking = state.order.type === 'attack';
        const wasMoving = base.moving;
        base.moving = false;
        if (base.jumpAim?.releaseAtMs && base.jumpAim.releaseAtMs <= state.elapsedMs)
            VillageFlight.for(base).launch(state, base.jumpAim.heldMs, flightPort, state.elapsedMs - dtMs);
        if (base.jump) return { x: base.x, y: base.y };
        if (base.jumpAim) {
            delete base.overclock;
            const dx = base.jumpAim.x - base.x, dy = base.jumpAim.y - base.y;
            return { x: base.x, y: base.y, turnTo: DMath.hypot(dx, dy) < 1 / FP
                ? VillageFrame.heading(base) : DMath.atan2(dy, dx) };
        }
        if (!base.target || VillageAffiliation.portalFor(state)?.held) return { x: base.x, y: base.y };
        if (attacking && !rt.playerCombat.some((u) => VillageAffiliation.owned(state, u))) {
            this.setDestination();
            return { x: base.x, y: base.y };
        }
        const recovery = this.recoveryStep(dtMs);
        if (recovery) return recovery;
        const remaining = FieldMetric.DISTANCE(base, base.target);
        if (remaining < BASE_ARRIVAL_DISTANCE) {
            if (remaining > 1 / FP) base.dir = DMath.atan2(base.target.y - base.y, base.target.x - base.x);
            if ((wasMoving || remaining > 1 / FP) &&
                Math.abs(VillageFrame.headingDelta(VillageFrame.heading(base), base.dir)) > 1e-5)
                return { x: base.x, y: base.y, turnTo: base.dir };
            this.setDestination();
            return { x: base.x, y: base.y };
        }
        let goal = base.target;
        const portal = VillageAffiliation.portalFor(state);
        let nav = portal?.nav.stage === FieldMetric.gridStage(base) ? portal.nav :
            rt.villageNavigation.for(base, base.route?.axis ?? (rulesOf(state).expedition ? 'wide' : HullNavigationAtlas.axis(base, goal)));
        if (nav.axis === 'wide' && !portal && !base.route &&
            (!nav.terrain.pointClear(base.x, base.y) || !nav.terrain.pointClear(goal.x, goal.y)))
            nav = rt.villageNavigation.for(base, HullNavigationAtlas.axis(base, goal));
        const clear = (x, y, tx, ty) => nav.terrain.segmentClear(x, y, tx, ty);
        if (!clear(base.x, base.y, goal.x, goal.y)) {
            if (!base.route || base.route.stage !== FieldMetric.gridStage(base) || (base.route.axis ?? 'x') !== nav.axis) {
                base.route = nav.route(base, goal);
                if (!base.route && !portal && nav.axis !== 'wide') {
                    nav = rt.villageNavigation.for(base,nav.axis === 'x' ? 'y' : 'x');
                    base.route = nav.route(base,goal);
                }
                if (!base.route) {
                    if (this.recover(state, rt)) return this.recoveryStep(dtMs);
                    if (portal) this.setDestination();
                    else this.stop(state);
                    return { x: base.x, y: base.y };
                }
            }
            nav.prepare();
            base.route.index = nav.finder.advance(
                base.route.cells,
                base.route.index,
                base.x,
                base.y,
                1 / FP,
                clear,
            );
            const cell = base.route.cells[base.route.index];
            goal = { x: nav.grid.centerX(cell), y: nav.grid.centerY(cell) };
            if (!clear(base.x, base.y, goal.x, goal.y)) {
                base.route = null;
                return { x: base.x, y: base.y };
            }
        }
        base.moving = true;
        const engine = CONFIG.buildings.engine;
        let boost = 0;
        if (hasFacility(state, 'engine')) {
            const turn = Math.abs(VillageFrame.headingDelta(VillageFrame.heading(base), DMath.atan2(goal.y - base.y, goal.x - base.x)));
            const ramp = dtMs / engine.rampMs;
            const previous = Math.round((base.overclock ?? 0) / ramp);
            const steps = turn > Math.PI / 3 ? previous - 4 : previous + 1;
            boost = FieldMetric.clamp(steps * ramp, 0, 1);
            if (state.resources.energy < boost * engine.energyPerSecond * dtMs / 1000) boost = 0;
        }
        if (boost) base.overclock = boost;
        else delete base.overclock;
        const speed = CONFIG.villageSpeed * (getCircuitEffect(state)?.speedMultiplier ?? 1) * (1 + boost * (engine.speedMultiplier - 1));
        const march = this.canMarch(state, rt, remaining);
        const step = UnitLocomotion.for(base).directStep(goal.x, goal.y, march ? speed * MARCH.speedMultiplier : speed, dtMs, 1 / FP);
        step.march = march;
        return step;
    }
    applyKick(angle, mass, speed, strength, transferred) {
        const base = this.#base;
        if (base.jump) return;
        const chassis = base.cols * base.rows;
        const vx = base.recoil?.vx ?? 0, vy = base.recoil?.vy ?? 0;
        const nx = DMath.cos(angle), ny = DMath.sin(angle);
        const closing = Math.max(0, speed - vx * nx - vy * ny);
        const kick = (transferred ?? StrikePhysics.collisionImpulse(mass, closing, chassis, strength)) / chassis;
        if (kick <= 0) return;
        const x = vx + nx * kick, y = vy + ny * kick;
        const limit = Math.max(CONFIG.impact.hullKickLimit, DMath.hypot(vx, vy));
        const scale = Math.min(1, limit / (DMath.hypot(x, y) || 1));
        base.recoil = { vx: Math.round(x * scale * FP) / FP, vy: Math.round(y * scale * FP) / FP };
    }
}
function setBaseDestination(base, target = null, route = null) { VillageRouteMotor.for(base).setDestination(target, route); }
const portalMovement = new PortalMovement(portalCrossings, {
    boardRuntimes, ownerId: VillageAffiliation.ownerId, boardAt: ExpeditionInspection.boardAt, worldOf: VillageAffiliation.worldOf, getCampaignBoard: ExpeditionInspection.getCampaignBoard, portalKey: VillageAffiliation.portalKey, setBaseDestination,
    getWorldPortals: ExpeditionInspection.getWorldPortals, event, effect, actorRadiusLimit: FieldMetric.actorRadiusLimit, DISTANCE: FieldMetric.DISTANCE, owned: VillageAffiliation.owned,
    gridStage: FieldMetric.gridStage, BASE_ARRIVAL_DISTANCE, hasMultiplayerRegionAuthority: MultiplayerRestore.hasMultiplayerRegionAuthority, initializeOpenBoard, unitImpact,
    refreshOrbit: (state) => arsenals.for(state).orbit.refreshSlots(),
    clearRadar: (state) => villageOrders.for(state).workshop.clearRadarForTravel(),
    assignWorker: (state, unit) => salvageFleet.for(state).roster.assign(unit),
    // The current special-action owner may replace this adapter without changing transit.
    clearSpecial: (unit) => unitSpecials.for(unit).clearTravel(),
    clearShots: (state, travelers) => boardShots.for(state).clearPortalShots(travelers, state.factionId ?? 0),
    clearCombatRadar: (key) => escortRadar.clear(key),
});

const flightPort = {
    cancelPortal: state => portalCrossings.cancel(VillageAffiliation.portalKey(state)), setBaseDestination, applyStrikeImpact, effect, event, playerOwned: VillageAffiliation.playerOwned,
};
const villageOrders = new VillageOrderBook({
    worldOf: VillageAffiliation.worldOf, playerOwned: VillageAffiliation.playerOwned, owned: VillageAffiliation.owned, requestPortal: (state, to) => portalMovement.request(state, to), portalCrossings, portalKey: VillageAffiliation.portalKey, rebuild, flightPort,
    commandDestination: VillageRouteQuery.commandDestination, setBaseDestination, compactRallySlots, dropWorkerCargo: (state, worker) => salvageFleet.for(state).roster.drop(worker), event, effect,
    expandVillage, getMovePreview, checkPowerChallenge, getRectPreview, villageEconomy, makeBuilding,
    getDemolitionPreview, villageSquads, clearTurret, arsenals, syncStorage, powerSources: VillageDevelopment.supply, energyCapacity: VillageDevelopment.energyCapacity,
    collectMagneticPickup: (state, tick) => salvageFleet.for(state).collect(tick),
});

// Worker, replay, forecast and showcase all use this single command-entry API.
export function applyCommand(state, command) { villageOrders.apply(state, command); }

// The SDK allocates one board-sized bucket array per spatial group. Keep
// only the primary player and everybody else as broad-phase buckets. Exact
// ownership is checked by every caller, including repairs and splash damage.
function queryHostileUnits(rt, source, x, y, radius) { return CombatNeighborhood.for(rt).queryHostileUnits(source, x, y, radius); }

function nearestEnemy(state, rt, unit, radius, camp, leash = undefined) { return TacticalPicture.for(state).nearestEnemy(rt, unit, radius, camp, leash); }

// Per-village preview alerts are deliberately not mixed with serialized combat memory.
class EscortRadar {
    #contacts = new WeakMap();
    clear(key) { this.#contacts.delete(key); }
    copy(from, to) {
        const contact = this.#contacts.get(from);
        if (contact) this.#contacts.set(to, { ...contact });
    }
    read(state) {
        if (state.expeditionDisplay) return state.combatAlert;
        if (!rulesOf(state).villageEscort) return null;
        const radar = this.#contacts.get(VillageAffiliation.portalKey(state));
        const travel = VillageAffiliation.portalFor(state);
        if (!radar && !travel?.held) return null;
        return {
            ...(radar ?? { count: 0, nearby: 0, danger: false }),
            held: Boolean(travel?.held),
            to: travel?.to,
        };
    }

    scan(state, rt) {
        const base = state.base;
        const travel = VillageAffiliation.portalFor(state);
        const radius = base.radius + ESCORT.scan;
        const close = base.radius + ESCORT.guard;
        let nearest = null, distance = Infinity, nearby = 0, count = 0, power = 0;
        CombatNeighborhood.for(rt).queryHostileUnits(base, base.x, base.y, radius);
        for (const index of rt.nearby) {
            const unit = ArticulatedBody.closest(state.units[index],base);
            if (unit.hp <= 0 || !FactionRelations.opponents(base, unit)) continue;
            const gap = FieldMetric.DISTANCE(base, unit);
            if (gap > radius || !CampaignNeighborhood.visible(state, unit)) continue;
            if (gap < distance) {
                nearest = unit;
                distance = gap;
            }
            if (gap <= close) nearby++;
            count++;
            power += fighterPower(CONFIG.units[unit.type], unit.maxHp, unitDamageMultiplier(unit));
        }
        if (!nearest) {
            this.#contacts.delete(VillageAffiliation.portalKey(state));
            return;
        }
        let defense = 0;
        for (const unit of rt.playerCombat) {
            if (VillageAffiliation.owned(state, unit) && FieldMetric.DISTANCE(base, unit) <= radius)
                defense += fighterPower(CONFIG.units[unit.type], unit.maxHp, unitDamageMultiplier(unit));
        }
        for (const building of state.buildings)
            if (building.progress >= 1 && CONFIG.buildings[building.type].weapon)
                defense += FACILITY_DEFENSE_WEIGHTS[building.type] ?? 0;
        const danger = power >= Math.max(ESCORT.dangerFloor, defense);
        this.#contacts.set(VillageAffiliation.portalKey(state), { x: nearest.x, y: nearest.y, count, nearby, danger });
        // Holding suspends the existing path, not the battle. A second press commits
        // to that route, even if this particular group hasn't dispersed yet.
        if (danger) travel?.holdForDanger();
        // Rally can pull soldiers away from a fight, but it must never suppress
        // the entire garrison while enemies are already in contact with the hull.
        if (nearby && !TIME.done(state.recallRemaining)) {
            // Respect a fresh retreat through the telegraphed swing, then resume defence.
            const dodging = TIME.remainingMs(state.recallRemaining) > TIMING.recallDurationMs - 1600 &&
                rt.bossUnits.some(u => u.bossAction && FactionRelations.opponents(base, u) && FieldMetric.DISTANCE(base, u) <= radius);
            if (!dodging) villageOrders.for(state).clearRecall();
        }
    }
}
const escortRadar = new EscortRadar();
export function getCombatAlert(state) { return escortRadar.read(state); }

function playerTarget(state, rt, unit) { return TacticalPicture.for(state).playerTarget(rt, unit); }

// Combat awareness is authoritative and shared by a habitat or village, not a runtime cache.
// Projectiles retain their actual shooter so a distant hit doesn't look like a nearby attacker.
class CombatAwareness {
    static #instances = new WeakMap();
    static for(world) {
        let owner = this.#instances.get(world);
        if (!owner) { owner = new CombatAwareness(world); this.#instances.set(world, owner); }
        return owner;
    }
    #world;
    constructor(world) { this.#world = world; }
    expire() {
        const world = this.#world;
        for (const [key, alert] of Object.entries(world.combatAlerts ?? {}))
            if (alert.expiresMs <= world.elapsedMs) delete world.combatAlerts[key];
    }
    static key(state, unit) {
        if (unit.spawnOrigin) return 'spawn:' + unit.spawnOrigin.habitatId;
        if (unit.villageId == null)
            return unit.campId ? 'camp:' + unit.campId : 'loose:' + (unit.board ?? ExpeditionInspection.boardAt(state, unit.homeX));
        const village = VillageAffiliation.villageOf(state, unit);
        return VillageAffiliation.playerOwned(village) ? null : 'village:' + village.id;
    }
    static sameBoard(state, a, b) {
        if (!rulesOf(state).expedition) return true;
        if (CampaignBoards.isOpen(state))
            return a.x >= 0 && a.x < OPEN_WORLD.boardSize && b.x >= 0 && b.x < OPEN_WORLD.boardSize;
        return ExpeditionInspection.boardAt(state, a.x) >= 0 && ExpeditionInspection.boardAt(state, a.x) === ExpeditionInspection.boardAt(state, b.x);
    }
    static anchor(state, unit) {
        if (unit.villageId != null) return VillageAffiliation.villageOf(state, unit).base;
        return CONFIG.camps[unit.campId] ?? { x: unit.homeX, y: unit.homeY };
    }
    static leash(post) {
        const maxMountReach = DMath.hypot(9 * VILLAGE_CELL.width, 5 * VILLAGE_CELL.height) / 2;
        return MAX_TURRET_RANGE + maxMountReach + (CAMP_POST_REACH.get(post) ?? 0) + COMBAT_AI.pursuitMargin;
    }
    record(state, target, source) {
        const world = this.#world;
        if (!source || !FactionRelations.opponents(target, source)) return;
        // The player directs its own response, but its recent combat is observable
        // on exactly the same terms as any other village's.
        const key = rulesOf(world).roamingVillages && target.villageId != null
            ? 'village:' + target.villageId : CombatAwareness.key(world, target);
        if (key == null) return;
        let sourceId = source.sourceId ?? ((source.isCore || Object.hasOwn(CONFIG.units, source.type)) ? source.id : null);
        if (sourceId == null && source.buildingId != null)
            sourceId = world.villages.find((v) => v.buildings.some((b) => b.id === source.buildingId))?.id ?? null;
        const attacker = sourceId == null ? null : boardRuntimes.peek(CampaignBoards.runtimeKey(world))?.idMap.get(sourceId);
        const point = attacker ?? {
            x: source.originX ?? source.x,
            y: source.originY ?? source.y,
        };
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !CombatAwareness.sameBoard(world, target, point)) return;
        (world.combatAlerts ??= {})[key] = {
            ...(world.multiplayer && {regionZone:target.regionZone ?? (target.isCore ? state.villages.find(v=>v.id===target.villageId)?.regionZone : undefined) ?? (target.spawnOrigin ? target.spawnOrigin.boardId*ZONES_PER_BOARD+target.spawnOrigin.zoneId : RegionGrid.at(CampaignBoards.processingBoard(state),target.x,target.y))}),
            sourceId, factionId: source.factionId ?? source.side ?? 0,
            x: point.x, y: point.y, expiresMs: world.elapsedMs + COMBAT_AI.responseMs,
        };
    }
    response(rt, unit) {
        const world = this.#world;
        const key = CombatAwareness.key(world, unit);
        const alert = key == null ? null : world.combatAlerts?.[key];
        if (!alert || alert.expiresMs <= world.elapsedMs) return null;
        const target = alert.sourceId == null ? null : rt.idMap.get(alert.sourceId);
        // A dead or departed shooter is not an excuse to pursue across the world.
        if (alert.sourceId != null && (!target || target.hp <= 0 || !FactionRelations.opponents(unit, target))) return null;
        const point = target ?? alert;
        const post = CombatAwareness.anchor(world, unit);
        const leash = Math.max(post.leashRadius ?? COMBAT_AI.looseLeash, CombatAwareness.leash(post));
        if (unit.spawnOrigin) {
            if (!EcologyGrid.withinOrigin(CampaignBoards.definition(world),unit,point) || !EcologyGrid.withinOrigin(CampaignBoards.definition(world),unit,unit)) return null;
        } else if (!CombatAwareness.sameBoard(world, unit, point) || FieldMetric.DISTANCE(post, point) > leash || FieldMetric.DISTANCE(post, unit) > leash) return null;
        return { target, point, leash };
    }
}
function recordCombatAlert(state, target, source) {
    CombatAwareness.for(VillageAffiliation.worldOf(state)).record(state, target, source);
}

function opponentTarget(state, rt, unit, response, groupTarget) { return TacticalPicture.for(state).opponentTarget(rt, unit, response, groupTarget); }

function pickupPosition(state, rt, node, radius) { return SalvageAccess.for(state).pickupPosition(rt, node, radius); }

// Use the same standoff for a map order and a worker's approach query.
// Terrain and path acceptance remain authoritative in commandDestination.
export function salvageStagingPoint(base, node) { return SalvageGeometry.salvageStagingPoint(base, node); }

export function getSalvageApproach(state, node) { return SalvageAccess.for(state).getSalvageApproach(node); }

// Mining and ground loot share one collector. Workers hold a completed load
// at the vein until the next pulse, or carry it home if the collector loses power.

// Explicit rally may compact old holes; reinforcements and deaths keep logical slots.
function compactRallySlots(state) { return FieldFormation.for(state).compactRallySlots(); }

// Scratch velocities are rebuilt every tick, including on a fresh fork.

function damage(state, target, amount, source, contact = undefined) { return StrikeResolution.for(state).damage(target, amount, source, contact); }


function fire(state, unit, target) { return StrikeResolution.for(state).fire(unit, target); }

// Spatial buckets store one entry per unit. A tail can be inside a weapon's
// reach with the head entirely outside the query. Enumerate these bodies
// separately; one strike or volley can still credit only one unit per ID.
function visitWeaponBodies(state, rt, visit, origin, accepts) { return StrikeResolution.for(state).visitWeaponBodies(rt, visit, origin, accepts); }


// Use the same visibility, terrain and hostility tests for ordinary fire and
// delayed effects. Only the ranking policy differs between the four sockets.

// A mount change or board transition replaces contact indexes, not the motor.


// One monotone damage curve for resolved physical impulses. The soft limit
// keeps a landing by a large village from erasing an entire starting core.


function mechanicalHit(state, rt, target, source, contact, driver = undefined) { return StrikeResolution.for(state).mechanicalHit(rt, target, source, contact, driver); }

function recoilUnit(unit, amount, kind) { return ImpactResponse.for(unit).recoilUnit(amount, kind); }
// Feed momentum into the same terrain and hull sweeps as a landing. A hit
// cannot cancel a jump, change steering or clamp a faster existing recoil.


function applyStrikeImpact(target, amount, source, contact) { return ImpactResponse.for(target).applyStrikeImpact(amount, source, contact); }

function attackEffect(state, type, attackKind, sourceId, x, y, details) { return FieldPublication.for(state).attackEffect(type, attackKind, sourceId, x, y, details); }

// The warning geometry determines who was touched. Direction is a separate
// local response, so a fan can either open a lane or close its pincers.


function blastAt(state, rt, origin, profile, source, sourceId, pattern = undefined) { return StrikeResolution.for(state).blastAt(rt, origin, profile, source, sourceId, pattern); }

const villageDrivers = new VillageDrivers({
    drive: (v, rt, dt) => machinery.for(v).drive(rt, VillageRouteMotor.for(v.base).goal(v, rt, dt), dt),
    spendEngine: (v, energy) => villageEconomy.spend(v, { parts: 0, energy }, 'engine'),
    portalFor: VillageAffiliation.portalFor, distance: FieldMetric.DISTANCE, arrival: BASE_ARRIVAL_DISTANCE, setBaseDestination,
    beginVillageTurnRecovery: (v, rt) => VillageRouteMotor.for(v.base).recover(v, rt),
    stopBlockedVillage: (v) => VillageRouteMotor.for(v.base).stop(v), recordVelocity: HullManifold.recordVelocity,
    land: (base, state, rt) => VillageFlight.for(base).land(state, rt, state.elapsedMs, flightPort),
});
const effects = new EffectLifetimes({
    nextId, tags: (state, x, y) => RegionAuthority.entity(VillageAffiliation.worldOf(state), state.world ? state : null,
        { boardId: CampaignBoards.processingBoard(state), x, y }),
    get timelines() { return presentationTimelines; },
});
const strikeRoster = new UnitStrikeRoster({
    villageOf: VillageAffiliation.villageOf, repairTarget: TacticalPicture.repairTarget, playerOwned: VillageAffiliation.playerOwned, playerTarget, opponentTarget, combatResponse: (state, rt, unit) => CombatAwareness.for(VillageAffiliation.worldOf(state)).response(rt, unit),
    combatTarget: CombatSteering.combatTarget, canStrike: CombatReach.canStrike, unitRange, sharesBodyHeight: CombatReach.sharesBodyHeight, fire, effect, villageEconomy,
    get battleReports() { return battleReports; },
});
const unitSpecials = new UnitSpecialAttacks({
    clamp: FieldMetric.clamp, DISTANCE: FieldMetric.DISTANCE, unitImpact, canStrike: CombatReach.canStrike, playerOwned: VillageAffiliation.playerOwned, villageOf: VillageAffiliation.villageOf, unitDamageMultiplier, blastAt, attackEffect, actorRadiusLimit: FieldMetric.actorRadiusLimit, distanceToAttackSegment: CombatReach.distanceToAttackSegment, visitWeaponBodies,
    damage, recoilUnit, effect, staggered: CombatReach.staggered, combatTarget: CombatSteering.combatTarget, sharesBodyHeight: CombatReach.sharesBodyHeight,
    // simulation-output imports the sim entry for observation; read that binding only on the first combat tick.
    get presentationTimelines() { return presentationTimelines; },
    get boardShots() { return boardShots; },
});

const machineHooks = { actorRadiusLimit: FieldMetric.actorRadiusLimit, impact: mechanicalHit, effect, TIME, turretEnemy: (state, ...args) => arsenals.for(state).target(...args), periodDue: FieldMetric.periodDue };
const machinery = new MountedMachineRegistry(machineHooks);


// 싱글과 멀티의 원정은 기본적으로 같은 게임 규칙을 사용한다.
// 로컬 시계·저장과 서버 확정 틱은 실행 방식의 차이이며, 어느 쪽에만 게임 규칙을 추가하지 않는다.
const turns = new ExpeditionTurns({
    rulesOf: state => rulesOf(state), hasRegionAuthority: MultiplayerRestore.hasMultiplayerRegionAuthority, player: ExpeditionRoster.player, systems: () => boardSystems,
    travel: player => portalMovement.advance(player),
});
// Stable worker/replay public ABI. The world owner alone advances its tick.
export function stepGame(state, commands = [], dtMs = TIME.stepMs, profile = null) {
    return turns.for(state).advance(commands, dtMs, profile);
}

// One ordered set of systems for every board, including speculative branches.
// Scratch references live for one tick only. No system receives a clock or a
// forecast flag. Mode-specific behavior belongs to rulesOf(state).
const boardSystems = Object.entries({
    simWake(frame) {
        const { state } = frame;
        presentationTimelines.begin(state);
        if (!CampaignBoards.isOpen(state)) return;
        frame.chunks = CampaignNeighborhood.simulationChunks(state);
        if (frame.rules.roamingVillages) {
            const board = CampaignBoards.record(state);
            const boardId = CampaignBoards.processingBoard(state);
            const slots = CampaignBoards.definition(state).villages;
            const ownerOf = v => boardId * ZONES_PER_BOARD + slots[v.villageSlot].zoneId;
            const living = new Map(board.ecology.dormantVillages.map(({ village, units }) => [village.id, units]));
            frame.remote = BoardEncounterLeases.for(board).choose(frame.chunks, state.elapsedMs, {
                ownerOf,
                canOwn: zone => RegionAuthority.owns(VillageAffiliation.worldOf(state), zone),
                canStep: village => RegionAuthority.ownsDormantTurn(state, village, living.get(village.id) ?? [],
                    OPEN_WORLD.simulationChunk + MAX_TURRET_RANGE),
            });
        }
        CampaignBoards.population(state).activate(state, frame.remote, frame.chunks);
        OpenBoardPopulation.for(state).serviceOpenBoard(false, frame.chunks);
        SettlementEcology.for(state).deploySettlements(frame.chunks, frame.remote);
    },
    simTimers({ state, dtMs, stopped }) {
        for (const v of state.villages) v.recallRemaining = TIME.advance(v.recallRemaining);
        for (const unit of state.units) {
            if (unit.hitStopMs > 0) stopped.push(unit);
            else {
                CombatVitals.for(unit).advanceImpact(dtMs);
                strikeRoster.for(unit).advanceAction(dtMs);
            }
            CombatVitals.for(unit).advanceRecovery(dtMs);
        }
        if (CampaignBoards.isOpen(state)) {
            for (const v of state.villages) v.base.hitMs = Math.max(0, (v.base.hitMs || 0) - dtMs);
        } else state.base.hitMs = Math.max(0, (state.base.hitMs || 0) - dtMs);
        effects.for(state).advance(dtMs);
    },
    simEconomy({ state, chunks, rules }) {
        if (rules.fieldStudy) TacticalStudies.advanceBoard(state);
        if ((chunks || rules.expedition) && FieldMetric.periodDue(state, TIMING.depositIntervalMs))
            OpenBoardPopulation.for(state).refillDeposits(rules.roamingVillages ? null : chunks);
        if (rules.roamingVillages) {
            if (FieldMetric.periodDue(state, OPEN_WORLD.villagePressure.pulseMs)) aftermaths.for(state).pressure.schedule();
            SettlementEcology.for(state).advanceDistantVillages();
        }
        for (const v of state.villages) {
            if (v.status === 'defeat') continue;
            if (rules.roamingVillages && v.villageSlot != null) v.lastFieldTick = state.tick;
            villageOrders.for(v).workshop.advance();
            if (v.brain && !VillageAffiliation.playerOwned(v))
                v.policyAcc = TIME.every(v.policyAcc, TIMING.settlementPolicyMs, () => SettlementAutonomy.for(v).settlementPolicy(true));
        }
    },
    simSpatial(frame) {
        frame.rt = boardRuntimes.for(frame.state);
        TacticalPicture.for(frame.state).buildSpatial(frame.rt);
    },
    simAI({ state, rt, rules }) {
        const updateAI = () => {
            TacticalPicture.for(state).think(rt);
            for (const v of state.villages) if (v.order.type === 'attack') VillageRouteMotor.for(v.base).advanceAttack(v, rt);
            SettlementEcology.for(state).discoverVillages();
        };
        if (rules.multiplayer) {
            if (FieldMetric.periodDue(state, TIMING.aiIntervalMs)) updateAI();
        } else state.aiAcc = TIME.every(state.aiAcc, TIMING.aiIntervalMs, updateAI);
    },
    simMovement({ state, rt, dtMs }) {
        salvageFleet.advance(state, rt, dtMs);
        BoardMotion.for(state).moveBodies(rt, dtMs);
    },
    simCombat({ state, rt, dtMs }) {
        StrikeResolution.for(state).updateCombat(rt, dtMs);
        StrikeResolution.for(state).updateBossPatterns(rt);
    },
    simCleanup({ state, rt, dtMs, stopped, chunks, rules, remote }) {
        // Newly hit units retain the full stop into the next step.
        for (const unit of stopped) CombatVitals.for(unit).advanceStop(dtMs);
        aftermaths.for(state).resolve(rt);
        for (const v of rules.players(state)) battleReports.finish(v);
        if (chunks) CampaignBoards.population(state).settle(state, u => salvageFleet.for(state).roster.assign(u), false, remote);
    },
});



export function getTurretStatus(state, buildingId) { return WorkshopSupply.getTurretStatus(state, buildingId); }

export function getView(state) { return CampaignImage.getView(state); }

// Branch a trusted live world between ticks, preserving pending movement and
// dormant actors. Save files have different semantics and must use restoreGame.
export function forkGame(state) { return CampaignImage.forkGame(state); }

export function snapshotGame(state) { return CampaignImage.snapshotGame(state); }

// Validate a group's actual occupied cells, including offsets left and above the anchor.
// A polyomino may leave usable gaps inside its enclosing rectangle.

// Active and sleeping residents share a single roster per facility.

class CampaignSave {
    static faction(id, board) {
        return id === WILD_FACTION || id === GUARD_FACTION || MULTIPLAYER_PLAYER_FACTIONS.includes(id) ||
            (Number.isSafeInteger(id) && id >= FactionRelations.village(0) &&
                id < FactionRelations.village(board?.ecology?.villageSlots.length ?? 0));
    }
    static squads(villages, units, shots, board, world, partialBoard = false) {
        const facilities = new Map();
        const players = new Set(CampaignBoards.playerIds(world));
        const factions = new Set();
        for (const village of villages) {
            const id = village.factionId;
            const validOwner = players.has(village.id)
                ? MULTIPLAYER_PLAYER_FACTIONS.includes(id)
                : village.stronghold
                    ? id === GUARD_FACTION && village.villageSlot == null
                    : Number.isSafeInteger(village.villageSlot) && id === FactionRelations.village(village.villageSlot) &&
                        board.ecology.villageSlots[village.villageSlot]?.entityId === village.id;
            if (!validOwner || factions.has(id) || village.base?.factionId !== id)
                throw new Error('저장된 마을 소속이 잘못되었습니다.');
            factions.add(id);
            if (players.has(village.id) ? !ChallengeSaveContract.valid(village.stats?.challenges, world.tick) :
                village.stats?.challenges !== undefined) throw new Error('도전 과제 기록이 잘못되었습니다.');
            FacilitySave.layout(village);
            if (village.stats?.challenges && !FieldChallengeContract.memory(village.stats.challenges.memory))
                throw new Error('Invalid field challenge memory');
            DeckSave.motion(village, players.has(village.id));
            if (players.has(village.id) ? village.brain !== undefined : !VillageAI.validBrain(village.brain, village.base))
                throw new Error('저장된 마을 AI 정보가 잘못되었습니다.');
            if (village.brain?.study !== undefined &&
                (!rulesOf(world).fieldStudy || !TacticalStudies.isValid(village.brain.study, world, FacilitySave.study)))
                throw new Error('저장된 교전 예측 정보가 잘못되었습니다.');
            FacilitySave.orbit(village, world.nextId);
            for (const building of village.buildings) {
                if (!Number.isSafeInteger(building.id) || building.id <= 0 || facilities.has(building.id))
                    throw new Error('저장된 시설 정보가 잘못되었습니다.');
                if (!ChallengeLedger.unlocked(village, building.type)) throw new Error('아직 해금되지 않은 시설입니다.');
                FacilitySave.state(building);
                FacilitySave.scan(building, board, world, village);
                if (building.lastPickupTick !== undefined && (building.type !== 'magnet' || building.progress !== 1 ||
                    !Number.isSafeInteger(building.lastPickupTick) || building.lastPickupTick < 0 ||
                    building.lastPickupTick > world.tick))
                    throw new Error('전자석 회수 시각이 잘못되었습니다.');
                const squad = UnitDefinition.squad(building);
                facilities.set(building.id, { village, building, squad, count: 0 });
                if (!squad) {
                    if (building.replenishMs !== undefined)
                        throw new Error('부대가 없는 시설에 충원 정보가 있습니다.');
                    continue;
                }
                SaveNumbers.finite(building.replenishMs, 'building.replenishMs', 0, SQUAD_REFILL_MS);
                if (building.progress !== 1 && building.replenishMs !== 0)
                    throw new Error('공사 중인 시설의 충원 시간이 잘못되었습니다.');
            }
            if (capacity(village, true) > MAX_RESERVED_VILLAGE_UNITS)
                throw new Error('저장된 부대 편성이 잘못되었습니다.');
        }
        // A turret dismantled after firing must not retain the old type's projectiles.
        for (const shot of shots) {
            if (shot.targetLink != null && !validPart(shot.targetLink)) throw Error('잘못된 표적 마디입니다.');
            if (!CampaignSave.faction(shot.factionId, board))
                throw new Error('저장된 발사체 소속이 잘못되었습니다.');
            if (shot.turret === undefined) {
                if (shot.buildingId !== undefined || shot.salvoId !== undefined || shot.slot !== undefined)
                    throw new Error('소속 시설이 없는 포탑 발사체입니다.');
                continue;
            }
            const weapon = CONFIG.buildings[shot.turret]?.weapon;
            const owner = facilities.get(shot.buildingId);
            if (!weapon || !Number.isSafeInteger(shot.buildingId) || shot.buildingId <= 0 ||
                (!owner && (!partialBoard || villages.some(v => v.id === shot.sourceId))) ||
                (owner && (owner.building.type !== shot.turret || owner.building.progress !== 1 ||
                    owner.village.id !== shot.sourceId || owner.village.factionId !== shot.factionId)))
                throw new Error('저장된 포탑 발사체가 잘못되었습니다.');
            FacilitySave.projectile(shot, weapon, world);
        }
        let deposits;
        for (const unit of units) {
            if (!ArticulatedBody.valid(unit,ArticulatedBody.spec(unit),OPEN_WORLD.boardSize,OPEN_WORLD.boardSize)) throw Error('잘못된 연결 몸체입니다.');
            if (!ChallengeSaveContract.validCombatMarks(unit,world.tick)) throw new Error('도전 과제 전투 기록이 잘못되었습니다.');
            if (!CampaignSave.faction(unit.factionId, board) || unit.side !== (unit.factionId === 0 ? 0 : 1))
                throw new Error('저장된 유닛 소속이 잘못되었습니다.');
            if (unit.miningAcc !== undefined) {
                deposits ??= new Map(board.nodes.filter(n => n.deposit != null).map(n => [n.id, n]));
                const node = deposits.get(unit.nodeId);
                if (unit.type !== 'worker' || unit.villageId == null || unit.carry !== 0 ||
                    !node?.carriers?.includes(unit.id) || !Number.isInteger(unit.miningAcc) ||
                    unit.miningAcc < 0 || unit.miningAcc >= TIME.start(CONFIG.economy.mineMs))
                    throw new Error('저장된 일꾼의 채굴 정보가 잘못되었습니다.');
            }
            if (unit.villageId == null) {
                if (unit.buildingId != null) throw new Error('야전 유닛에 소속 시설이 지정되었습니다.');
                continue;
            }
            const owner = facilities.get(unit.buildingId);
            if (!owner?.squad || owner.village.id !== unit.villageId ||
                owner.village.factionId !== unit.factionId || owner.building.progress !== 1 ||
                owner.squad.type !== unit.type || unit.level !== 1)
                throw new Error('저장된 유닛의 소속 시설이 잘못되었습니다.');
            if (unit.maxHp !== unitMaxHp(unit.type, unit.level) ||
                !UnitSave.level(unit)) throw new Error('저장된 부대의 능력치가 잘못되었습니다.');
            SaveNumbers.finite(unit.hp, 'unit.hp', 0, unit.maxHp);
            if (unit.hp > 0 && ++owner.count > owner.squad.capacity)
                throw new Error('저장된 시설의 부대 인원이 초과되었습니다.');
        }
    }
    static snapshot(snapshot) {
        const maxX = OPEN_WORLD.boardSize;
        const maxY = OPEN_WORLD.boardSize;
        if (!['playing', 'defeat'].includes(snapshot.status))
            throw new Error('저장된 진행 상태가 잘못되었습니다.');
        SaveNumbers.finite(snapshot.tick, 'tick', 0, Number.MAX_SAFE_INTEGER);
        if (!Number.isInteger(snapshot.tick)) throw new Error('저장된 시간 형식이 잘못되었습니다.');
        SaveNumbers.finite(snapshot.nextId, 'nextId', 0, Number.MAX_SAFE_INTEGER);
        SaveNumbers.finite(snapshot.revision, 'revision', 0, Number.MAX_SAFE_INTEGER);
        SaveNumbers.finite(snapshot.resources?.parts, 'parts', 0, Number.MAX_SAFE_INTEGER);
        SaveNumbers.finite(snapshot.resources?.energy, 'energy', 0, 1000000);
        SaveNumbers.finite(snapshot.energyCap, 'energyCap', 0, 1000000);
        SaveNumbers.finite(snapshot.base?.x, 'base.x', 0, maxX);
        SaveNumbers.finite(snapshot.base?.y, 'base.y', 0, maxY);
        if(snapshot.base.heading !== undefined)SaveNumbers.finite(snapshot.base.heading,'base.heading',-Math.PI,Math.PI);
        SaveNumbers.finite(snapshot.base?.hp, 'base.hp', 0, Number.MAX_SAFE_INTEGER);
        SaveNumbers.finite(snapshot.base?.maxHp, 'base.maxHp', 1, Number.MAX_SAFE_INTEGER);
        if (
            !DeckSave.grid(snapshot.base, true)
        )
            throw new Error('저장된 마을 격자가 잘못되었습니다.');
        if (
            !Number.isInteger(snapshot.unlockedBoard) ||
            snapshot.unlockedBoard < 0 ||
            snapshot.unlockedBoard > 5
        )
            throw new Error('저장된 기판 진행이 잘못되었습니다.');
        for (const [key, max] of [
            ['units', Infinity],
            ['nodes', Infinity],
            ['buildings', snapshot.base.cols * snapshot.base.rows],
            ['projectiles', Infinity],
        ])
            if (!Array.isArray(snapshot[key]) || snapshot[key].length > max)
                throw new Error(`저장된 ${key} 배열이 잘못되었습니다.`);
        const ids = new Set();
        const formationSlots = new Set();
        for (const entity of [
            ...snapshot.units,
            ...snapshot.nodes,
            ...snapshot.buildings,
            ...snapshot.projectiles,
        ]) {
            if (
                !Number.isSafeInteger(entity.id) ||
                entity.id <= 0 ||
                entity.id > snapshot.nextId ||
                ids.has(entity.id)
            )
                throw new Error('저장된 개체 번호가 겹칩니다.');
            ids.add(entity.id);
        }
        for (const unit of snapshot.units) {
            if (
                !Object.hasOwn(CONFIG.units, unit.type) ||
                ![0, 1].includes(unit.side)
            )
                throw new Error('저장된 병종이 잘못되었습니다.');
            for (const key of ['x', 'y', 'hp', 'maxHp', 'radius', 'fireAcc'])
                SaveNumbers.finite(
                    unit[key],
                    `unit.${key}`,
                    0,
                    key === 'x' ? maxX : key === 'y' ? maxY : Number.MAX_SAFE_INTEGER,
                );
            if (
                unit.formationSlot !== undefined &&
                (!Number.isInteger(unit.formationSlot) ||
                    unit.formationSlot < 0 ||
                    unit.formationSlot > snapshot.nextId)
            )
                throw new Error('저장된 유닛 배치가 잘못되었습니다.');
            if (unit.campId !== undefined) {
                const camp = CONFIG.camps[unit.campId];
                if (
                    !Object.hasOwn(CONFIG.camps, unit.campId) ||
                    unit.side !== 1 ||
                    unit.board !== camp.board ||
                    !camp.ranks.some(
                        (rank) =>
                            rank.type === unit.type ||
                            Object.values(rank.specialists ?? {}).includes(unit.type),
                    )
                )
                    throw new Error('저장된 방어대 정보가 잘못되었습니다.');
            }
            if (unit.loot !== undefined) SaveNumbers.finite(unit.loot, 'unit.loot', 0, Number.MAX_SAFE_INTEGER);
            if (unit.slowRemaining !== undefined) {
                SaveNumbers.finite(unit.slowRemaining, 'unit.slowRemaining', 0, TIME.start(COIL.slowMs));
                if (!Number.isInteger(unit.slowRemaining))
                    throw new Error('저장된 감속 시간이 잘못되었습니다.');
            }
            if ((unit.boss !== undefined || unit.giant !== undefined || unit.bossAction !== undefined || unit.bossCooldowns !== undefined || unit.exposedMs !== undefined) && (
                unit.boss !== true || !snapshot.openWorld || unit.villageId !== null || unit.factionId !== WILD_FACTION ||
                !GIANTS[unit.giant] || GIANTS[unit.giant].role !== unit.type ||
                !BossPattern.valid(unit, bossPatternsFor(unit), TIME, maxX, maxY)
            )) throw new Error('저장된 대형 보스가 잘못되었습니다.');
            if (!ArticulatedBody.valid(unit,ArticulatedBody.spec(unit),maxX,maxY)) throw Error('잘못된 연결 몸체입니다.');
            if (!UnitSave.level(unit)) throw new Error('저장된 유닛 레벨이 잘못되었습니다.');
            UnitSave.action(unit, snapshot.nextId, maxX, maxY);
            if (
                (unit.side === 0 || unit.villageId != null) &&
                unit.hp > 0 &&
                unit.formationSlot !== undefined
            ) {
                if (formationSlots.has((unit.villageId ?? 0) + '/' + unit.formationSlot))
                    throw new Error('저장된 유닛 배치가 겹칩니다.');
                formationSlots.add((unit.villageId ?? 0) + '/' + unit.formationSlot);
            }
        }
        for (const unit of snapshot.units) {
            if (!FieldChallengeContract.cargo(unit)) throw new Error('Invalid challenge cargo');
            if (unit.coreLoot !== undefined && (unit.coreLoot !== true || unit.type !== 'worker' || unit.carry <= 0))
                throw new Error('저장된 코어 운반 정보가 잘못되었습니다.');
            if (!Number.isInteger(unit.fireAcc)) throw new Error('저장된 공격 주기가 잘못되었습니다.');
            for (const key of ['dir', 'homeX', 'homeY', 'hitMs', 'attackMs', 'carry'])
                SaveNumbers.finite(unit[key], `unit.${key}`, key === 'dir' ? -100 : 0, 1000000);
        }
        for (const node of snapshot.nodes) {
            if (!FieldChallengeContract.cargo(node)) throw new Error('Invalid challenge crate');
            if (node.fallenId !== undefined && (!node.coreLoot || !Number.isSafeInteger(node.fallenId) ||
                node.fallenId <= 0 || node.fallenId >= node.id))
                throw new Error('격파된 마을의 기록을 확인할 수 없어요.');
            if (node.coreLoot !== undefined && (node.coreLoot !== true || node.deposit !== undefined ||
                node.force !== 1 || node.parts !== node.originalParts || node.carriers?.length > 1))
                throw new Error('저장된 코어 보상이 잘못되었습니다.');
            SaveNumbers.finite(node.x, 'node.x', 0, maxX);
            SaveNumbers.finite(node.y, 'node.y', 0, maxY);
            SaveNumbers.finite(node.parts, 'node.parts', 0, Number.MAX_SAFE_INTEGER);
            if (
                !Number.isInteger(node.force) ||
                node.force < 1 ||
                node.force > 500 ||
                !Array.isArray(node.carriers)
            )
                throw new Error('저장된 운반 정보가 잘못되었습니다.');
            if (node.deposit !== undefined) {
                const spot = (snapshot.boardDepositDefs ?? DEPOSITS)[node.deposit];
                if (!spot || node.x !== spot.x || node.y !== spot.y || node.parts > spot.max)
                    throw new Error('저장된 광맥 정보가 잘못되었습니다.');
            }
        }
        if (snapshot.base.target) {
            SaveNumbers.finite(snapshot.base.target.x, 'base.target.x', 0, maxX);
            SaveNumbers.finite(snapshot.base.target.y, 'base.target.y', 0, maxY);
        }
        if (
            !snapshot.order ||
            !snapshot.stats
        )
            throw new Error('저장 데이터의 필수 항목이 없습니다.');
        if (!['follow', 'attack'].includes(snapshot.order.type))
            throw new Error('저장된 유닛 명령이 잘못되었습니다.');
        SaveNumbers.finite(snapshot.order.x, 'order.x', 0, maxX);
        SaveNumbers.finite(snapshot.order.y, 'order.y', 0, maxY);
        for (const key of ['kills', 'losses', 'partsCollected', 'produced'])
            SaveNumbers.finite(snapshot.stats[key], `stats.${key}`, 0, 1000000000);
        const lob = CONFIG.units.artillery.special;
        for (const projectile of snapshot.projectiles) {
            if (projectile.targetLink != null && !validPart(projectile.targetLink)) throw Error('잘못된 표적 마디입니다.');
            for (const key of [
                'x',
                'y',
                'tx',
                'ty',
                'speed',
                'damage',
                'radius',
                'ageMs',
                'durationMs',
            ])
                SaveNumbers.finite(projectile[key], `projectile.${key}`, 0, Number.MAX_SAFE_INTEGER);
            if (![0, 1].includes(projectile.side))
                throw new Error('저장된 투사체 진영이 잘못되었습니다.');
            if (projectile.special !== undefined) {
                if (
                    projectile.special !== 'artillery' ||
                    projectile.targetId !== null ||
                    projectile.turret !== undefined ||
                    projectile.durationMs !== lob.flightMs ||
                    projectile.blastRadius !== lob.blastRadius ||
                    !Number.isSafeInteger(projectile.sourceId) ||
                    projectile.sourceId <= 0 ||
                    projectile.sourceId > snapshot.nextId
                )
                    throw new Error('저장된 곡사탄이 잘못되었습니다.');
                SaveNumbers.finite(projectile.originX, 'projectile.originX', 0, maxX);
                SaveNumbers.finite(projectile.originY, 'projectile.originY', 0, maxY);
                SaveNumbers.remaining(
                    projectile.flightRemaining,
                    'projectile.flightRemaining',
                    lob.flightMs,
                    1,
                );
                if (projectile.ageMs !== TIME.elapsedMs(projectile.flightRemaining, lob.flightMs))
                    throw new Error('저장된 곡사탄 시간이 잘못되었습니다.');
            }
        }
        for (const key of ['recallRemaining', 'aiAcc', 'powerAcc']) {
            SaveNumbers.finite(snapshot[key], key, 0, 1000000000);
            if (!Number.isInteger(snapshot[key]))
                throw new Error('저장된 시간 누적값이 잘못되었습니다.');
        }
    }
    static alerts(world) {
        const alerts = world.combatAlerts;
        if (alerts === undefined) return;
        if (!alerts || typeof alerts !== 'object' || Array.isArray(alerts)) throw new Error('저장된 전투 경계 상태가 잘못되었습니다.');
        const map = rulesOf(world).singleBoard ? VillageAffiliation.getWorldMap(world) : CAMPAIGN_MAP;
        const campaignSize = CampaignBoards.isOpen(world) ? OPEN_WORLD.boardSize : null;
        const record = CampaignBoards.isOpen(world) ? CampaignBoards.record(world) : null;
        for (const [key, alert] of Object.entries(alerts)) {
            const known = key.startsWith('camp:') ? Object.hasOwn(CONFIG.camps, key.slice(5))
                : /^loose:[0-5]$/.test(key) || (key.startsWith('village:') && (record ? BoardPopulation.villages(record) : world.villages).some(v => 'village:' + v.id === key))
                    || (record && key.startsWith('spawn:') && Number.isInteger(Number(key.slice(6))) && !!record.ecology.habitats[Number(key.slice(6))]);
            if (!known || !alert || !CampaignSave.faction(alert.factionId, record) ||
                (alert.sourceId !== null && (!Number.isSafeInteger(alert.sourceId) || alert.sourceId < 0 || alert.sourceId > world.nextId)) ||
                !Number.isSafeInteger(alert.expiresMs) || alert.expiresMs < 0 ||
                alert.expiresMs > world.elapsedMs + COMBAT_AI.responseMs)
                throw new Error('저장된 전투 경계 상태가 잘못되었습니다.');
            SaveNumbers.finite(alert.x, 'combatAlert.x', 0, campaignSize ?? map.width);
            SaveNumbers.finite(alert.y, 'combatAlert.y', 0, campaignSize ?? map.height);
        }
    }
}


export function isOutdatedCampaignSave(snapshot) { return CampaignImage.isOutdatedCampaignSave(snapshot); }
export function restoreGame(snapshot) { return CampaignImage.restoreGame(snapshot); }
