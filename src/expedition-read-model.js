import { CONFIG } from '@game/sim';

// In the window only. This is not a restorable or advanceable simulation world.
// Geometry is deterministic static content. Every dynamic field comes from a
// declared observation or renderer pose delivered by the authoritative runtime.
export class ExpeditionReadModel {
    expeditionDisplay = true;
    view = null;
    units = [];
    nodes = [];
    projectiles = [];
    effects = [];
    villages = [];
    buildings = [];
    resources = { parts: 0, energy: 0 };
    stats = { kills: 0 };
    status = 'playing';
    order = { type: 'follow', targetId: null };
    multiplayer = { players: [], region: { zones: [] } };
    clearedRegions = [];
    openedRegions = [];
    energyCap = 0;
    unlockedBoard = CONFIG.boards.length - 1;
    revision = 0;
    tick = -1;
    elapsedMs = 0;

    constructor(scene) {
        this.seed = scene.seed;
        this.id = scene.villageId;
        this.mode = scene.mode;
        this.openWorld = {
            generationVersion: scene.generationVersion,
            boards: [],
        };
        this.installScene(scene);
    }

    installScene(scene) {
        if (this.seed !== scene.seed || this.id !== scene.villageId)
            throw Error('Display scene does not match the multiplayer session');
        this.sceneRevision = scene.revision;
        this.boardId = scene.board;
        this.design = scene.design;
        this.base = scene.focus;
        this.openWorld.currentBoardId = scene.board;
        this.tick = -1;
        this.sourceRevision = -1;
        this.openWorld.boards[scene.board] = {
            villages: [],
            ecology: { discovered: [], habitats: [], villageSlots: [], dormantVillages: [] },
        };
    }

    boardDefinition(id = this.boardId) {
        if (id !== this.boardId)
            throw Error('No static design for current expedition board');
        return this.design;
    }

    updateView(view) {
        this.view = view.hud;
        this.status = view.hud.status;
        this.resources.parts = view.hud.parts;
        this.resources.energy = view.hud.energy;
        this.stats.kills = view.hud.kills;
        this.stats.challenges = view.hud.challenges;
        this.stats.produced = view.hud.produced;
        this.defeatedBy = view.hud.defeatedBy;
        this.energyCap = view.hud.energyCap;
        this.buildings = view.facilities;
        this.squads = view.squads;
        this.turrets = view.turrets;
        this.order = view.order;
        this.multiplayer = view.multiplayer;
        this.clearedRegions = view.clearedRegions;
        this.openedRegions = view.openedRegions;
        this.portalTravel = view.portalTravel;
        this.stronghold = view.stronghold;
        this.exploration = view.exploration;
        this.combatAlert = view.combatAlert;
        this.battleReport = view.battleReport;
        this.battleTarget = view.battleTarget;
        this.villageNews = view.villageNews;
        this.chargingPad = view.chargingPad;
        this.circuitLane = view.circuitLane;
        this.route = view.route;
        this.openWorld.boards[this.boardId].ecology = view.ecology;
    }

    updatePoses(frame) {
        if (
            frame.revision !== this.sceneRevision ||
            frame.board !== this.boardId ||
            frame.sequence < this.tick ||
            (frame.sequence === this.tick &&
                frame.sourceRevision <= this.sourceRevision)
        )
            return false;
        this.tick = frame.sequence;
        this.elapsedMs = frame.timeMs;
        this.revision = frame.sourceRevision;
        this.sourceRevision = frame.sourceRevision;
        const byVillage = new Map();
        const buildings = [];
        this.units.length =
            this.nodes.length =
            this.projectiles.length =
            this.effects.length =
            this.villages.length =
                0;
        for (const entity of frame.entities) {
            if (entity.endTimeMs !== undefined) continue;
            const [kind, owner] = entity.id.split(':');
            const model = entity.source;
            if (kind === 'village') {
                const village = {
                    id: Number(owner),
                    base: model,
                    buildings: [],
                    discovered: true,
                };
                byVillage.set(village.id, village);
                this.villages.push(village);
                if (village.id === this.id) {
                    this.base = model;
                    this.factionId = model.factionId;
                }
            } else if (kind === 'building')
                buildings.push({ owner: Number(owner), model });
            else if (kind === 'unit') this.units.push(model);
            else if (kind === 'loot') this.nodes.push(model);
            else if (kind === 'shot') this.projectiles.push(model);
            else if (kind === 'effect') this.effects.push(model);
        }
        for (const { owner, model } of buildings)
            byVillage.get(owner)?.buildings.push(model);
        this.openWorld.boards[this.boardId].villages = this.villages;
        return true;
    }
}
