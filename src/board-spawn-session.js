import { CampaignBoards, CampaignNeighborhood, BoardPopulation } from './board-runtime.js';
import { WorldEcology, EcologyGrid, OPEN_WORLD } from './world-ecology.js';
import { VillageFrame, VillageHull } from './village-footprint.js';
import { ArticulatedBody } from './articulated-body.js';
import { GIANTS } from './giants.js';
import { UnitGrowth } from './unit-growth.js';
import { FactionRelations } from './content.js';
import { deterministicMath as DMath } from './simulation-sdk.js';

// One exposure of world ownership per service pass, not per attempted spawn.
// Both placement policies observe the same growing village list and lazily built grid.
export class BoardSpawnSession {
    #state; #record; #services; #players; #allies; #grid; #near = []; #chunks;
    constructor(state, definition, runtime, services) {
        this.#state = state;
        this.definition = definition;
        this.runtime = runtime;
        this.#services = services;
        this.#record = CampaignBoards.record(state);
        this.#players = CampaignBoards.onPlayerBoard(state) ? state.villages.filter(v => services.playerOwned(v) && v.base.hp > 0) : [];
        const ids = new Set(this.#players.map(v => v.id));
        this.#allies = this.#record.units.filter(unit => ids.has(unit.villageId) && unit.hp > 0);
        this.refreshChunks();
        this.villages = BoardPopulation.villages(this.#record);
        this.habitat = new HabitatSpawn(this);
        this.village = new SettlementSpawn(this);
    }
    static distance(a, b) { return DMath.hypot(a.x - b.x, a.y - b.y); }
    #index() { return this.#grid ??= EcologyGrid.placement(this.#record.units); }
    safe(point, radius) {
        return this.#players.every(v => VillageHull.distance(v.base, point) - radius >= OPEN_WORLD.exclusion) &&
            this.#allies.every(u => BoardSpawnSession.distance(u, point) >= OPEN_WORLD.exclusion + u.radius + radius);
    }
    nearby(point, radius) {
        radius += this.#services.actorRadiusLimit(this.#state);
        this.#index().queryCircle(point.x, point.y, radius, this.#near);
        return [...this.#near, ...WorldEcology.for(this.#record.ecology).sleepingNear(point,radius)];
    }
    indexSpawn(unit) {
        if (!this.#chunks.has(EcologyGrid.chunk(unit.x, unit.y))) {
            this.#record.units.pop();
            WorldEcology.for(this.#record.ecology).putSleeping(unit);
        } else this.#index().insert(unit, unit.x, unit.y);
    }
    refreshChunks() { this.#chunks = CampaignNeighborhood.simulationChunks(this.#state); }
    createUnit(type,side,x,y,opts) { return this.#services.addUnit(this.#state,type,side,x,y,opts); }
    createVillage(site,profile) { return this.#services.makeSettlement(this.#state,site,profile); }
    addVillage(village) { this.villages.push(village); }
}

class HabitatSpawn {
    #board;
    constructor(board) { this.#board=board; }
canPlace(point, site) {
                const radius = GIANTS[site.giant].radius * UnitGrowth.size(site.level);
                const zone = this.#board.definition.zones[site.zoneId];
                return point.x >= zone.x + radius && point.x <= zone.x + zone.w - radius &&
                    point.y >= zone.y + radius && point.y <= zone.y + zone.h - radius &&
                    this.#board.definition.reserved.every(p => BoardSpawnSession.distance(p, point) >= OPEN_WORLD.portalClearance + radius) &&
                    this.#board.safe(point, radius) && this.#board.runtime.field.pointClear(point.x, point.y, radius) &&
                    this.#board.villages.every(v => VillageHull.distance(v.base, point) >= radius) &&
                    this.#board.nearby(point, radius).every(u => BoardSpawnSession.distance(u, point) >= u.radius + radius);
            }
            create(site, point, generation) {
                const species = GIANTS[site.giant];
                const unit = this.#board.createUnit( species.role, 1, point.x, point.y, {
                    level: site.level, boss: true, giant: site.giant,
                    spawnOrigin: { boardId: this.#board.definition.boardId, zoneId: site.zoneId, habitatId: site.id, generation },
                    loot: WorldEcology.loot(site.level, species.loot),
                });
                unit.homeX = site.home.x;
                unit.homeY = site.home.y;
                ArticulatedBody.of(unit).initialize((p,r,prior) =>
                    this.#board.runtime.field.pointClear(p.x,p.y,r) &&
                    this.#board.runtime.field.segmentClear(prior.x,prior.y,p.x,p.y,r,null,true,0) &&
                    this.#board.villages.every(v => VillageHull.distance(v.base,p) >= r));
                // Real ID and HP exist even when the spawn is outside the active area.
                this.#board.indexSpawn(unit);
                return unit.id;
            }
}
class SettlementSpawn {
    #board;
    constructor(board) { this.#board=board; }
canPlace(point, profile, zone) {
                const shape = { ...point, stage: profile.stage, cols: profile.cols, rows: profile.rows, compactGrid: profile.compactGrid };
                const half = VillageFrame.shape(shape), radius = DMath.hypot(half.halfWidth, half.halfHeight);
                return point.x >= zone.x + radius && point.x <= zone.x + zone.w - radius &&
                    point.y >= zone.y + radius && point.y <= zone.y + zone.h - radius &&
                    (profile.opening ? this.#board.definition.portals : this.#board.definition.reserved)
                        .every(p => BoardSpawnSession.distance(p, point) >= OPEN_WORLD.portalClearance + radius) &&
                    this.#board.safe(point, radius) && this.#board.runtime.villageNavigation.for(shape).terrain.poseClear(shape) &&
                    this.#board.villages.every(v => !VillageHull.separation(v.base, shape)) &&
                    this.#board.nearby(point, radius).every(u => VillageHull.distance(shape, u) >= u.radius);
            }
            create(site) {
                const v = this.#board.createVillage( {
                    x: site.x, y: site.y, board: this.#board.definition.boardId, slotId: site.id, sequence: site.sequence,
                    factionId: FactionRelations.village(site.id),
                }, site.profile);
                this.#board.addVillage(v);
                return v.id;
            }
}
