// Board storage and runtime selection are independent of the presentation camera.
// Campaign selects a board record. A duel owns the same arrays directly for its one board.
import { WORLD_LINKS, WORLD_ROSTERS, STRONGHOLDS } from './content.js';
import { createDuelLayout } from './duel-rules.js';
import { ObstacleField } from './simulation-sdk.js';
import {
    OPEN_WORLD,
    makeBoardDefinition,
    makeBoardTerrain,
    createEcology,
    activeChunks,
    chunkAt,
    chunkWithinRadius,
    onBoard,
    wakeChunks,
    putSleeping,
    reveal,
    discoveredAt,
    localPortals,
} from './world-ecology.js';

const processing = new WeakMap();
const campaignDefinitions = new WeakMap();
const configByWorld = new WeakMap();
const duelBoards = new WeakMap();
const recentDuelBoards = new WeakMap();
// A recent board also owns its prepared navigation graphs. Retain one between
// rollback restores without keeping the previous round's graphs after rematch.
const DUEL_BOARD_CACHE_SIZE = 1;
const CAMPAIGN_PLAYER_IDS = Object.freeze([0]);
const localFields = ['units', 'nodes', 'villages', 'projectiles', 'effects', 'combatAlerts', 'aiAcc'];
const worldOf = (state) => state?.world ?? state;
export const isOpenCampaign = (state) => Boolean(worldOf(state)?.openWorld);
export function hasBoardEcology(state) {
    const root = worldOf(state);
    return Boolean(root?.openWorld || (root?.mode === 'duel' && root.ecology));
}
export const boardPlayerIds = (state) => worldOf(state)?.multiplayer?.players.map(p => p.villageId) ?? worldOf(state)?.duel?.playerIds ?? CAMPAIGN_PLAYER_IDS;
export function playerBoardId(state) {
    const root = worldOf(state);
    return (root.multiplayer && state !== root ? state.boardId : undefined) ?? root.openWorld?.currentBoardId ?? root.duel?.boardId;
}
export const processingBoardId = (state) => processing.get(worldOf(state)) ?? playerBoardId(state);
export const onPlayerBoard = (state) => {
    const root = worldOf(state);
    if (root.multiplayer) return !!boardRecord(state)?.villages.some(v => boardPlayerIds(root).includes(v.id));
    return !isOpenCampaign(state) || processingBoardId(state) === playerBoardId(state);
};
export function boardRecord(state, id = processingBoardId(state)) {
    const root = worldOf(state);
    return root.mode === 'duel' ? root : root.openWorld.boards[id];
}
export const boardRuntimeKey = (state) => isOpenCampaign(state) ? boardRecord(state) : worldOf(state);
export function withBoard(state, id, fn) {
    const root = worldOf(state), previous = processing.get(root);
    processing.set(root, id);
    try { return fn(); }
    finally { if (previous === undefined) processing.delete(root); else processing.set(root, previous); }
}
export function boardDefinition(state, id = processingBoardId(state)) {
    const root = worldOf(state);
    if (root.expeditionDisplay) return root.boardDefinition(id);
    if (root.mode === 'duel') return preparedDuelBoard(root).definition;
    let cache = campaignDefinitions.get(root);
    if (!cache) campaignDefinitions.set(root, cache = new Map());
    let definition = cache.get(id);
    if (!definition) {
        const config = configByWorld.get(root);
        if (!config) throw new Error('Campaign runtime not attached');
        definition = makeBoardDefinition(root.seed, id, config.boards, WORLD_LINKS, WORLD_ROSTERS, STRONGHOLDS, root.openWorld.generationVersion);
        cache.set(id, definition);
    }
    return definition;
}

// Rollback creates new authoritative state objects. Definitions and initial placements
// are immutable inputs, so a restored state can attach the existing static board.
export function prepareDuelBoard(state, config) {
    const root = worldOf(state);
    const id = root.duel.boardId;
    let cache = recentDuelBoards.get(config);
    if (!cache) recentDuelBoards.set(config, cache = new Map());
    const key = root.seed + ':' + id;
    let board = cache.get(key);
    if (!board) {
        const terrain = makeBoardTerrain(root.seed, id, config.boards, WORLD_LINKS, STRONGHOLDS);
        const { width, height, landmarks } = terrain.map;
        const field = new ObstacleField({ width, height, fixedPoint: 100, circles: landmarks });
        const layout = createDuelLayout(root.seed, terrain.map, field);
        const openings = layout.players.map((p, i) => ({ ...p, supply: layout.startingDeposits[i] }));
        const definition = makeBoardDefinition(
            root.seed,
            id,
            config.boards,
            WORLD_LINKS,
            WORLD_ROSTERS,
            STRONGHOLDS,
            OPEN_WORLD.generationVersion,
            { terrain, openings },
        );
        board = { definition, layout };
    }
    cache.delete(key);
    cache.set(key, board);
    if (cache.size > DUEL_BOARD_CACHE_SIZE) cache.delete(cache.keys().next().value);
    duelBoards.set(root, board);
    return board.definition;
}

function preparedDuelBoard(state) {
    const board = duelBoards.get(worldOf(state));
    if (!board) throw new Error('Duel board is not prepared');
    return board;
}
export const duelBoardLayout = (state) => preparedDuelBoard(state).layout;

export function attachCampaignRuntime(state, config, source) {
    // Board definitions and their terrain graphs are immutable simulation inputs.
    // Copy the cache itself so opening a new board only affects this branch.
    if (source) campaignDefinitions.set(state, new Map(campaignDefinitions.get(source)));
    configByWorld.set(state, config);
    for (const key of localFields) {
        delete state[key];
        Object.defineProperty(state, key, {
            enumerable: false, configurable: true,
            get() { return boardRecord(this)[key]; },
            set(value) { boardRecord(this)[key] = value; },
        });
    }
    return state;
}
export function startCampaignWorld(state, config, boardId = 0, generationVersion = OPEN_WORLD.generationVersion) {
    state.openWorld = { generationVersion, currentBoardId: boardId, boards: Array(config.boards.length).fill(null) };
    state.schema = OPEN_WORLD.schema;
    state.unlockedBoard = config.boards.length - 1;
    state.openedRegions = [];
    attachCampaignRuntime(state, config);
}
export function newBoardRecord(state, id) {
    if (boardRecord(state, id)) throw new Error('Board already initialized');
    const def = boardDefinition(state, id);
    const record = { boardId: id, units: [], nodes: [], villages: [], projectiles: [], effects: [], combatAlerts: {}, aiAcc: 0, ecology: createEcology(def) };
    state.openWorld.boards[id] = record;
    state.openedRegions.push(id);
    return record;
}
export function portalsFor(state) {
    // Also works on a borrowed presentation frame, which carries no authoritative runtime.
    const root = worldOf(state);
    return root.mode === 'duel' ? [] :
        localPortals(processingBoardId(state), WORLD_LINKS, root.openWorld?.generationVersion);
}
// The same authority-independent neighborhood definition serves active simulation
// and the interpolated presentation. The camera is never an activity source.
function playerSources(base, units, id) {
    if (!base || base.hp <= 0) return [];
    return [base, ...units.filter((unit) => unit.villageId === id && unit.hp > 0)];
}
export function playerNeighborhood(base, units, id = 0, radius = OPEN_WORLD.activeRadius) {
    return activeChunks(playerSources(base, units, id), radius);
}
export function campaignVisible(state, point) {
    if (!isOpenCampaign(state)) return true;
    if (!onPlayerBoard(state) || !onBoard(point) || !state.base || state.base.hp <= 0 ||
        (point.boardId != null && point.boardId !== playerBoardId(state))) return false;
    const key = chunkAt(point.x, point.y);
    if (chunkWithinRadius(key, state.base)) return true;
    return state.units.some((unit) =>
        unit.villageId === (state.id ?? (worldOf(state).multiplayer ? state.villages.find(v => v.base === state.base)?.id : 0)) &&
        unit.hp > 0 && chunkWithinRadius(key, unit));
}
export function campaignDiscovered(state, x, y) {
    const record = boardRecord(state, playerBoardId(state));
    return !!record && discoveredAt(record.ecology, x, y);
}
// Only player-owned live actors are activity sources. A camera, enemy, or shot
// never recursively expands the active area; the retained ring prevents edge churn.
export function simulationChunks(state, retained = false) {
    const radius = OPEN_WORLD.activeRadius +
        (retained ? OPEN_WORLD.retentionChunks * OPEN_WORLD.simulationChunk : 0);
    if (!onPlayerBoard(state)) return new Set();
    const playerIds = boardPlayerIds(state);
    const players = state.villages.filter((v) => playerIds.includes(v.id) && v.base.hp > 0);
    const liveIds = new Set(players.map((v) => v.id));
    return activeChunks(
        [
            ...players.map((v) => v.base),
            ...state.units.filter((unit) => liveIds.has(unit.villageId) && unit.hp > 0),
        ],
        radius,
    );
}
const contains = (chunks, point) => chunks.has(chunkAt(point.x, point.y));
const shotNear = (chunks, shot) => contains(chunks, shot) ||
    (Number.isFinite(shot.tx) && Number.isFinite(shot.ty) && chunks.has(chunkAt(shot.tx, shot.ty)));
const villageChunks = new WeakMap();
export function changedDormantPosition(entry) { villageChunks.delete(entry); }
function dormantNear(entry, chunks) {
    let occupied = villageChunks.get(entry);
    if (!occupied) {
        occupied = new Set([chunkAt(entry.village.base.x, entry.village.base.y)]);
        for (const unit of entry.units) occupied.add(chunkAt(unit.x, unit.y));
        villageChunks.set(entry, occupied);
    }
    for (const key of occupied) if (chunks.has(key)) return true;
    return false;
}
export function activateNeighborhood(state, remote = [], chunks = simulationChunks(state)) {
    const record = boardRecord(state), ec = record.ecology;
    wakeChunks(ec, chunks, record.units);
    const remaining = [];
    for (const entry of ec.dormantVillages) {
        if (!remote.includes(entry.village.id) && !dormantNear(entry, chunks)) { remaining.push(entry); continue; }
        record.villages.push(entry.village);
        for (const unit of entry.units) record.units.push(unit);
    }
    if (remaining.length !== ec.dormantVillages.length) {
        ec.dormantVillages = remaining;
        record.villages.sort((a, b) => a.id - b.id);
    }
    const remoteSides = record.villages.filter(v => remote.includes(v.id)).map(v => v.factionId);
    const shots = [];
    for (const shot of ec.dormantProjectiles) {
        if (shotNear(chunks, shot) || remoteSides.includes(shot.factionId)) record.projectiles.push(shot);
        else shots.push(shot);
    }
    ec.dormantProjectiles = shots;
    return chunks;
}
// Villages and their resident armies sleep together so capacity, formation slots,
// squad counts, ownership, and reinforcements never observe a partial population.
export function settleNeighborhood(state, releaseWorker, initial = false, remote = []) {
    const record = boardRecord(state), ec = record.ecology;
    const chunks = simulationChunks(state, !initial);
    const playerIds = boardPlayerIds(state);
    const activeOwners = new Set([...playerIds, ...remote]);
    for (const v of record.villages)
        if (contains(chunks, v.base) || v.base.jump || v.base.jumpAim || v.base.recoil) activeOwners.add(v.id);
    for (const unit of record.units) if (unit.villageId != null && contains(chunks, unit))
        activeOwners.add(unit.villageId);
    const dormant = new Map();
    record.villages = record.villages.filter((v) => {
        if (activeOwners.has(v.id)) return true;
        dormant.set(v.id, { village: v, units: [] });
        return false;
    });
    // Release shared cargo reservations before removing any member from the live list.
    for (const unit of record.units)
        if (dormant.has(unit.villageId) && unit.type === 'worker') releaseWorker(unit);
    let write = 0;
    for (const unit of record.units) {
        delete unit.idleSinceMs;
        const entry = dormant.get(unit.villageId);
        if (entry) { entry.units.push(unit); continue; }
        if (unit.spawnOrigin && !contains(chunks, unit)) {
            putSleeping(ec, unit);
            continue;
        }
        record.units[write++] = unit;
    }
    record.units.length = write;
    if (dormant.size) ec.dormantVillages = [...ec.dormantVillages, ...dormant.values()];
    const activeFactions = new Set();
    if (onPlayerBoard(state))
        for (const village of record.villages)
            if (playerIds.includes(village.id) || remote.includes(village.id)) activeFactions.add(village.factionId);
    record.projectiles = record.projectiles.filter((shot) => {
        if (shotNear(chunks, shot) || activeFactions.has(shot.factionId)) return true;
        ec.dormantProjectiles.push(shot);
        return false;
    });
    record.effects = record.effects.filter((fx) => contains(chunks, fx));
    if (isOpenCampaign(state) && activeFactions.size) reveal(ec, simulationChunks(state));
}
export function savedBoardVillages(record) {
    return [...record.villages, ...record.ecology.dormantVillages.map((entry) => entry.village)];
}
export function savedBoardUnits(record) {
    return [
        ...record.units, ...Object.values(record.ecology.sleeping).flat(),
        ...record.ecology.dormantVillages.flatMap((entry) => entry.units),
    ];
}
export function savedBoardProjectiles(record) {
    return [...record.projectiles, ...record.ecology.dormantProjectiles];
}
