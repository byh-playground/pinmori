import { deterministicMath as DMath } from './simulation-sdk.js';
import { WorldEcology } from './world-ecology.js';
import { CampaignBoards } from './board-runtime.js';
import { VillageFrame, VillageHull, VILLAGE_CELL } from './village-footprint.js';
import { CONFIG, FP } from './expedition-config.js';
import { VillageJump } from './village-jump.js';
import { ActorMotion } from './actor-motion.js';
import { UnitDefinition } from './unit-definition.js';
import { SQUAD_LAUNCH, squadRoofHeight } from './content.js';
import { rulesOf } from './mode-rules.js';

export class VillageSquadRegistry {
    #owners = new WeakMap();
    #port;
    constructor(port) { this.#port = port; }
    for(state) {
        let owner = this.#owners.get(state);
        if (!owner) {
            owner = new VillageSquads(state, this.#port);
            this.#owners.set(state, owner);
        }
        return owner;
    }
}

export class VillageSquads {
    static refillMs = 2000;
    static initialSize(squad) { return Math.ceil(squad.capacity / 2); }
    #state;
    #port;
    constructor(state, port) { this.#state = state; this.#port = port; }
    resetRefillTimers() {
        for (const building of this.#state.buildings) if (UnitDefinition.squad(building)) building.replenishMs = 0;
    }
    canPlace(x, y, radius) {
        const state = this.#state;
        return !state.units.some(u => u.hp > 0 && (
            DMath.hypot(u.x - x, u.y - y) < u.radius + radius ||
            (u.deployment && DMath.hypot(u.deployment.landX - x, u.deployment.landY - y) < u.radius + radius)
        )) &&
            !state.villages.some(v => VillageHull.distance(v.base, { x, y }) < radius) &&
            (!CampaignBoards.isOpen(state) || (
                !CampaignBoards.record(state).ecology.dormantVillages.some(({ village }) => VillageHull.distance(village.base, { x, y }) < radius) &&
                !WorldEcology.for(CampaignBoards.record(state).ecology).sleepingNear({ x, y }, radius + this.#port.actorRadiusLimit(state))
                    .some(u => DMath.hypot(u.x - x, u.y - y) < u.radius + radius)
            ));
    }

    birthPosition(type) {
        const state = this.#state;
        const rt = this.#port.runtimeFor(state),
            base = state.base,
            radius = CONFIG.units[type].radius;
        const start = (this.#port.worldOf(state).nextId % (2 ** 32)) * this.#port.goldenAngle;
        // Widen the search in crowded villages. A blocked exit never consumes a reinforcement.
        for (let k = 0; k < 192; k++) {
            const angle = start + k * this.#port.goldenAngle;
            const extent = this.#port.hullExtent(base, DMath.cos(angle), DMath.sin(angle));
            const distance = extent + Math.max(this.#port.spawnPadding, radius + 1) +
                Math.floor(k / 24) * (radius * 2 + 4);
            if (!this.#port.positionFromAnchor(rt, base, base.x + DMath.cos(angle) * distance,
                base.y + DMath.sin(angle) * distance, radius, extent + radius + 1 / FP)) continue;
            const { x, y } = rt.motion;
            if (this.canPlace(x, y, radius)) return { x, y };
        }
        return null;
    }

    counts() {
        const state = this.#state;
        const counts = new Map();
        const owner = this.#port.ownerId(state);
        for (const unit of state.units) {
            if (unit.villageId !== owner || unit.hp <= 0 || unit.buildingId == null) continue;
            counts.set(unit.buildingId, (counts.get(unit.buildingId) ?? 0) + 1);
        }
        return counts;
    }

    status(buildingId) {
        const state = this.#state;
        if (state.expeditionDisplay) return state.squads[buildingId] ?? null;
        const building = state.buildings.find(b => b.id === buildingId);
        const squad = building && UnitDefinition.squad(building);
        if (!squad) return null;
        const count = this.counts().get(buildingId) ?? 0;
        return {
            type: squad.type,
            count,
            capacity: squad.capacity,
            progress: count >= squad.capacity ? 1 : building.replenishMs / VillageSquads.refillMs,
            size: building.cells?.length ?? 1,
        };
    }

    launchPlan(building, type) {
        const state = this.#state;
        const { base } = state;
        if (base.jump) return null;
        const rt = this.#port.runtimeFor(state), radius = CONFIG.units[type].radius;
        const origin = this.#port.getBuildingPosition(base, building);
        const { halfWidth, halfHeight } = VillageFrame.shape(base);
        const size = VillageFrame.cellSize(base);
        const heading = VillageFrame.heading(base);
        const local = VillageFrame.toLocal(base, origin.x, origin.y);
        const aim = DMath.hypot(local.x, local.y) >= size / 3 ? DMath.atan2(local.y, local.x) :
            halfWidth < halfHeight ? 0 : Math.PI / 2;
        const z = Math.round((VillageJump.deckHeight(base) +
            squadRoofHeight(CONFIG.buildings[building.type].patternOnly) * size / VILLAGE_CELL.width + 1) * FP) / FP;
        for (let ring = 0; ring < 7; ring++) {
            for (let lane = 0; lane < 9; lane++) {
                const offset = Math.ceil(lane / 2) * Math.PI / 10 * (lane % 2 ? 1 : -1);
                const angle = aim + offset, ux = DMath.cos(angle), uy = DMath.sin(angle);
                const pad = radius + 2;
                const edgeX = Math.abs(ux) < 1e-7 ? Infinity :
                    (Math.sign(ux) * (halfWidth + pad) - local.x) / ux;
                const edgeY = Math.abs(uy) < 1e-7 ? Infinity :
                    (Math.sign(uy) * (halfHeight + pad) - local.y) / uy;
                const distance = Math.min(edgeX, edgeY) + 23 + ring * (radius * 2 + 7);
                const dir = heading + angle;
                const landX = rt.surface.round(origin.x + DMath.cos(dir) * distance);
                const landY = rt.surface.round(origin.y + DMath.sin(dir) * distance);
                if (!rt.field.segmentClear(origin.x, origin.y, landX, landY, radius, null, true, 0) ||
                    !this.canPlace(landX, landY, radius) ||
                    state.villages.some(v => v.base !== base &&
                        VillageHull.segmentDistance(v.base, origin.x, origin.y, landX, landY) < radius)) continue;
                const impact = this.#port.impact.roofLaunch(landX - origin.x, landY - origin.y, z,
                    Math.max(SQUAD_LAUNCH.minRise, Math.min(SQUAD_LAUNCH.maxRise, ActorMotion.jumpHeight(distance))));
                if (impact) return { ...origin, z, dir, impact, landX, landY };
            }
        }
        return null;
    }

    spawn(building, launch = true) {
        const state = this.#state;
        const { type } = UnitDefinition.squad(building);
        if (!launch || type === 'worker') {
            const exit = this.birthPosition(type);
            return exit && this.#port.addUnit(state, type, 0, exit.x, exit.y, { buildingId: building.id });
        }
        const plan = this.launchPlan(building, type);
        if (!plan) return null;
        const { x, y, z, dir, impact, landX, landY } = plan;
        return this.#port.addUnit(state, type, 0, x, y, {
            buildingId: building.id, z, dir, impact,
            deployment: { x, y, z, landX, landY, startedMs: state.elapsedMs },
        });
    }

    staff(building, count, launch = true) {
        const state = this.#state;
        let spawned = 0;
        while (spawned < count && this.spawn(building, launch)) spawned++;
        return spawned;
    }

    seed() {
        const state = this.#state;
        for (const building of state.buildings) {
            const squad = UnitDefinition.squad(building);
            if (!squad || building.progress < 1) continue;
            this.staff(building, VillageSquads.initialSize(squad), false);
        }
    }

    replenish(dtMs) {
        const state = this.#state;
        if (!rulesOf(state).replenish || state.base.hp <= 0) return;
        // The opening village refills slowly so the first battle stays winnable.
        if (state.opening) dtMs = Math.floor(dtMs / 3);
        const counts = this.counts();
        for (const building of state.buildings) {
            const squad = UnitDefinition.squad(building);
            if (!squad || building.progress < 1) continue;
            if ((counts.get(building.id) ?? 0) >= squad.capacity) {
                building.replenishMs = 0;
                continue;
            }
            building.replenishMs = Math.min(VillageSquads.refillMs, building.replenishMs + dtMs);
            if (building.replenishMs < VillageSquads.refillMs) continue;
            const unit = this.spawn(building);
            if (!unit) {
                building.replenishMs = Math.max(0, VillageSquads.refillMs - SQUAD_LAUNCH.retryMs);
                continue;
            }
            building.replenishMs = 0;
            state.stats.produced++;
            this.#port.effect(state, 'produce', unit.x, unit.y, { side: unit.side, durationMs: 500 });
            this.#port.event(state, 'produce', CONFIG.units[unit.type].name + ' 합류', {
                buildingId: building.id, x: unit.x, y: unit.y,
            });
        }
    }

    disband(buildingId) {
        const state = this.#state;
        const world = this.#port.worldOf(state);
        const former = new Set();
        world.units = world.units.filter(unit => {
            if (!this.#port.owned(state, unit) || unit.buildingId !== buildingId) return true;
            if (unit.type === 'worker') this.#port.dropWorkerCargo(state, unit);
            former.add(unit.id);
            return false;
        });
        if (!former.size) return;
        // Removing a roster is construction, not combat. No enemy kill,
        // salvage, pending special or old unit's in-flight attack survives it.
        const remains = shot => !former.has(shot.sourceId);
        world.projectiles = world.projectiles.filter(remains);
        if (CampaignBoards.isOpen(state)) {
            const ecology = CampaignBoards.record(state).ecology;
            ecology.dormantProjectiles = ecology.dormantProjectiles.filter(remains);
        }
    }
}
