import { BoardLayout } from './campaign-board-layout.js';
import { CampaignTerrainLayout } from './campaign-terrain-layout.js';
// Board storage and runtime selection are independent of the presentation camera.
import { WORLD_LINKS, WORLD_ROSTERS, STRONGHOLDS } from './content.js';
import { OPEN_WORLD, WorldEcology, EcologyGrid } from './world-ecology.js';

const CAMPAIGN_PLAYER_IDS = Object.freeze([0]);
const localFields = ['units', 'nodes', 'villages', 'projectiles', 'effects', 'combatAlerts', 'aiAcc'];

// A save/view remains plain data. Only an authoritative branch owns terrain
// definitions and a temporary processing-board override; neither crosses Worker IO.
export class CampaignBoards {
    static #worlds = new WeakMap();
    #root;
    #processing;
    #definitions = new Map();
    #config;
    #populations = new WeakMap();
    static population(state) {
        return CampaignBoards.for(state).#population(state);
    }
    #population(state) {
        const record = CampaignBoards.record(state);
        let population = this.#populations.get(record);
        if (!population) {
            population = new BoardPopulation(record);
            this.#populations.set(record, population);
        }
        return population;
    }

    constructor(root) {
        this.#root = root;
    }
    static root(state) {
        return state?.world ?? state;
    }
    static for(state) {
        const root = CampaignBoards.root(state);
        let owner = CampaignBoards.#worlds.get(root);
        if (!owner) {
            owner = new CampaignBoards(root);
            CampaignBoards.#worlds.set(root, owner);
        }
        return owner;
    }
    static isOpen(state) {
        return Boolean(CampaignBoards.root(state)?.openWorld);
    }
    static playerIds(state) {
        return CampaignBoards.root(state)?.multiplayer?.players.map((p) => p.villageId) ?? CAMPAIGN_PLAYER_IDS;
    }
    static playerBoard(state) {
        const root = CampaignBoards.root(state);
        return (root.multiplayer && state !== root ? state.boardId : undefined) ?? root.openWorld?.currentBoardId;
    }
    static processingBoard(state) {
        return CampaignBoards.#worlds.get(CampaignBoards.root(state))?.#processing ?? CampaignBoards.playerBoard(state);
    }
    static onPlayerBoard(state) {
        const root = CampaignBoards.root(state);
        if (root.multiplayer)
            return !!CampaignBoards.record(state)?.villages.some((v) => CampaignBoards.playerIds(root).includes(v.id));
        return (
            !CampaignBoards.isOpen(state) || CampaignBoards.processingBoard(state) === CampaignBoards.playerBoard(state)
        );
    }
    static record(state, id = CampaignBoards.processingBoard(state)) {
        return CampaignBoards.root(state).openWorld.boards[id];
    }
    static runtimeKey(state) {
        return CampaignBoards.isOpen(state) ? CampaignBoards.record(state) : CampaignBoards.root(state);
    }
    withBoard(id, fn) {
        const previous = this.#processing;
        this.#processing = id;
        try {
            return fn();
        } finally {
            this.#processing = previous;
        }
    }
    // Cross-board membership and the primary board pointer change as one owned transaction.
    transferVillage(state, to, playerId, army, relocate, releaseWorker) {
        const source = CampaignBoards.record(state);
        const target = CampaignBoards.record(state, to);
        const player = source.villages.find(v => v.id === playerId);
        const world = this.#root;
        relocate();
        this.withBoard(source.boardId, () => this.#population(world).departVillage(player, army));
        player.boardId = player.base.boardId = to;
        for (const unit of army) unit.boardId = to;
        this.withBoard(target.boardId, () => this.#population(world).receiveVillage(player, army, Boolean(world.multiplayer)));
        if (!world.multiplayer || world.multiplayer.players[0].villageId === player.id) world.openWorld.currentBoardId = to;
        this.withBoard(source.boardId, () => this.#population(world).settle(world, releaseWorker, true));
        this.withBoard(to, () => {
            const population = this.#population(world);
            population.activate(world);
            population.settle(world, releaseWorker, true);
        });
    }
    static definition(state, id = CampaignBoards.processingBoard(state)) {
        const root = CampaignBoards.root(state);
        if (root.expeditionDisplay) return root.boardDefinition(id);
        return CampaignBoards.for(root).#definition(id);
    }
    #definition(id) {
        let result = this.#definitions.get(id);
        if (!result) {
            if (!this.#config) throw new Error('Campaign runtime not attached');
            result = BoardLayout.define(
                this.#root.seed,
                id,
                this.#config.boards,
                WORLD_LINKS,
                WORLD_ROSTERS,
                STRONGHOLDS,
                this.#root.openWorld.generationVersion,
            );
            this.#definitions.set(id, result);
        }
        return result;
    }
    attach(config, source) {
        if (source) this.#definitions = new Map(CampaignBoards.#worlds.get(source)?.#definitions);
        this.#config = config;
        for (const key of localFields) {
            delete this.#root[key];
            Object.defineProperty(this.#root, key, {
                enumerable: false,
                configurable: true,
                get() {
                    return CampaignBoards.record(this)[key];
                },
                set(value) {
                    CampaignBoards.record(this)[key] = value;
                },
            });
        }
        return this.#root;
    }
    start(config, boardId = 0, generationVersion = OPEN_WORLD.generationVersion) {
        const state = this.#root;
        state.openWorld = {
            generationVersion,
            currentBoardId: boardId,
            boards: Array(config.boards.length).fill(null),
        };
        state.schema = OPEN_WORLD.schema;
        state.unlockedBoard = config.boards.length - 1;
        state.openedRegions = [];
        this.attach(config);
    }
    newRecord(id) {
        const state = this.#root;
        if (CampaignBoards.record(state, id)) throw new Error('Board already initialized');
        const def = this.#definition(id);
        const record = {
            boardId: id,
            units: [],
            nodes: [],
            villages: [],
            projectiles: [],
            effects: [],
            combatAlerts: {},
            aiAcc: 0,
            ecology: WorldEcology.initial(def),
        };
        state.openWorld.boards[id] = record;
        state.openedRegions.push(id);
        return record;
    }
    static portals(state) {
        // Also works on a borrowed presentation frame, which carries no authoritative runtime.
        const root = CampaignBoards.root(state);
        return CampaignTerrainLayout.portals(
            CampaignBoards.processingBoard(state),
            WORLD_LINKS,
            root.openWorld?.generationVersion,
        );
    }
}

export class CampaignNeighborhood {
    // The same authority-independent neighborhood definition serves active simulation
    // and the interpolated presentation. The camera is never an activity source.
    static #playerSources(base, units, id) {
        if (!base || base.hp <= 0) return [];
        return [base, ...units.filter((unit) => unit.villageId === id && unit.hp > 0)];
    }
    static playerNeighborhood(base, units, id = 0, radius = OPEN_WORLD.activeRadius) {
        return EcologyGrid.active(CampaignNeighborhood.#playerSources(base, units, id), radius);
    }
    static visible(state, point) {
        if (!CampaignBoards.isOpen(state)) return true;
        if (
            !CampaignBoards.onPlayerBoard(state) ||
            !EcologyGrid.contains(point) ||
            !state.base ||
            state.base.hp <= 0 ||
            (point.boardId != null && point.boardId !== CampaignBoards.playerBoard(state))
        )
            return false;
        const key = EcologyGrid.chunk(point.x, point.y);
        if (EcologyGrid.within(key, state.base)) return true;
        return state.units.some(
            (unit) =>
                unit.villageId ===
                    (state.id ??
                        (CampaignBoards.root(state).multiplayer
                            ? state.villages.find((v) => v.base === state.base)?.id
                            : 0)) &&
                unit.hp > 0 &&
                EcologyGrid.within(key, unit),
        );
    }
    static discovered(state, x, y) {
        const record = CampaignBoards.record(state, CampaignBoards.playerBoard(state));
        return !!record && WorldEcology.for(record.ecology).discoveredAt(x, y);
    }
    // Only player-owned live actors are activity sources. A camera, enemy, or shot
    // never recursively expands the active area; the retained ring prevents edge churn.
    static simulationChunks(state, retained = false) {
        const radius =
            OPEN_WORLD.activeRadius + (retained ? OPEN_WORLD.retentionChunks * OPEN_WORLD.simulationChunk : 0);
        if (!CampaignBoards.onPlayerBoard(state)) return new Set();
        const playerIds = CampaignBoards.playerIds(state);
        const players = state.villages.filter((v) => playerIds.includes(v.id) && v.base.hp > 0);
        const liveIds = new Set(players.map((v) => v.id));
        return EcologyGrid.active(
            [
                ...players.map((v) => v.base),
                ...state.units.filter((unit) => liveIds.has(unit.villageId) && unit.hp > 0),
            ],
            radius,
        );
    }
}

export class BoardPopulation {
    #record;
    constructor(record) {
        this.#record = record;
    }
    removeClearedStrongholds() {
        const board = this.#record;
        const removed = new Set(
            [...board.villages, ...board.ecology.dormantVillages.map(e => e.village)]
                .filter(v => v.stronghold)
                .map(v => v.id),
        );
        board.villages = board.villages.filter(v => !removed.has(v.id));
        board.units = board.units.filter(u => !removed.has(u.villageId));
        board.ecology.dormantVillages = board.ecology.dormantVillages.filter(e => !removed.has(e.village.id));
    }
    departVillage(player, army) {
        const record = this.#record, travelers = new Set(army);
        record.units = record.units.filter(unit => !travelers.has(unit));
        record.villages = record.villages.filter(village => village !== player);
        if (record.combatAlerts) delete record.combatAlerts['village:' + player.id];
    }
    receiveVillage(player, army, sorted) {
        const record = this.#record;
        record.villages.unshift(player);
        if (sorted) record.villages.sort((a, b) => a.id - b.id);
        record.units.push(...army);
    }
    static #contains(chunks, point) {
        return chunks.has(EcologyGrid.chunk(point.x, point.y));
    }
    static #shotNear(chunks, shot) {
        return (
            BoardPopulation.#contains(chunks, shot) ||
            (Number.isFinite(shot.tx) && Number.isFinite(shot.ty) && chunks.has(EcologyGrid.chunk(shot.tx, shot.ty)))
        );
    }
    static #villageChunks = new WeakMap();
    static invalidateDormant(entry) {
        BoardPopulation.#villageChunks.delete(entry);
    }
    static #dormantNear(entry, chunks) {
        let occupied = BoardPopulation.#villageChunks.get(entry);
        if (!occupied) {
            occupied = new Set([EcologyGrid.chunk(entry.village.base.x, entry.village.base.y)]);
            for (const unit of entry.units) occupied.add(EcologyGrid.chunk(unit.x, unit.y));
            BoardPopulation.#villageChunks.set(entry, occupied);
        }
        for (const key of occupied) if (chunks.has(key)) return true;
        return false;
    }
    activate(state, remote = [], chunks = CampaignNeighborhood.simulationChunks(state)) {
        const record = this.#record,
            ec = record.ecology;
        WorldEcology.for(ec).wakeChunks(chunks, record.units);
        const remaining = [];
        for (const entry of ec.dormantVillages) {
            if (!remote.includes(entry.village.id) && !BoardPopulation.#dormantNear(entry, chunks)) {
                remaining.push(entry);
                continue;
            }
            record.villages.push(entry.village);
            for (const unit of entry.units) record.units.push(unit);
        }
        if (remaining.length !== ec.dormantVillages.length) {
            ec.dormantVillages = remaining;
            record.villages.sort((a, b) => a.id - b.id);
        }
        const remoteSides = record.villages.filter((v) => remote.includes(v.id)).map((v) => v.factionId);
        const shots = [];
        for (const shot of ec.dormantProjectiles) {
            if (BoardPopulation.#shotNear(chunks, shot) || remoteSides.includes(shot.factionId))
                record.projectiles.push(shot);
            else shots.push(shot);
        }
        ec.dormantProjectiles = shots;
        return chunks;
    }
    // Villages and their resident armies sleep together so capacity, formation slots,
    // squad counts, ownership, and reinforcements never observe a partial population.
    settle(state, releaseWorker, initial = false, remote = []) {
        const record = this.#record,
            ec = record.ecology;
        const chunks = CampaignNeighborhood.simulationChunks(state, !initial);
        const playerIds = CampaignBoards.playerIds(state);
        const activeOwners = new Set([...playerIds, ...remote]);
        for (const v of record.villages)
            if (BoardPopulation.#contains(chunks, v.base) || v.base.jump || v.base.jumpAim || v.base.recoil)
                activeOwners.add(v.id);
        for (const unit of record.units)
            if (unit.villageId != null && BoardPopulation.#contains(chunks, unit)) activeOwners.add(unit.villageId);
        const dormant = new Map();
        record.villages = record.villages.filter((v) => {
            if (activeOwners.has(v.id)) return true;
            dormant.set(v.id, { village: v, units: [] });
            return false;
        });
        // Release shared cargo reservations before removing any member from the live list.
        for (const unit of record.units) if (dormant.has(unit.villageId) && unit.type === 'worker') releaseWorker(unit);
        let write = 0;
        for (const unit of record.units) {
            delete unit.idleSinceMs;
            const entry = dormant.get(unit.villageId);
            if (entry) {
                entry.units.push(unit);
                continue;
            }
            if (unit.spawnOrigin && !BoardPopulation.#contains(chunks, unit)) {
                WorldEcology.for(ec).putSleeping(unit);
                continue;
            }
            record.units[write++] = unit;
        }
        record.units.length = write;
        if (dormant.size) ec.dormantVillages = [...ec.dormantVillages, ...dormant.values()];
        const activeFactions = new Set();
        if (CampaignBoards.onPlayerBoard(state))
            for (const village of record.villages)
                if (playerIds.includes(village.id) || remote.includes(village.id))
                    activeFactions.add(village.factionId);
        record.projectiles = record.projectiles.filter((shot) => {
            if (BoardPopulation.#shotNear(chunks, shot) || activeFactions.has(shot.factionId)) return true;
            ec.dormantProjectiles.push(shot);
            return false;
        });
        record.effects = record.effects.filter((fx) => BoardPopulation.#contains(chunks, fx));
        if (CampaignBoards.isOpen(state) && activeFactions.size)
            WorldEcology.for(ec).reveal(CampaignNeighborhood.simulationChunks(state));
    }
    static villages(record) {
        return [...record.villages, ...record.ecology.dormantVillages.map((entry) => entry.village)];
    }
    static units(record) {
        return [
            ...record.units,
            ...Object.values(record.ecology.sleeping).flat(),
            ...record.ecology.dormantVillages.flatMap((entry) => entry.units),
        ];
    }
    static projectiles(record) {
        return [...record.projectiles, ...record.ecology.dormantProjectiles];
    }
}
