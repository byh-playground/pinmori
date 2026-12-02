// Board storage and runtime selection are independent of the presentation camera.
// Only the selected processing board exposes its local arrays to the existing simulation.
import { WORLD_LINKS, WORLD_ROSTERS, SETTLEMENTS, GATES } from '@game/content';
import { OPEN_WORLD, makeBoardDefinition, createEcology, activeChunks, chunkAt, wakeChunks, sleepIdleFields, putSleeping, reveal, discoveredAt, localPortals } from '@game/world-ecology';

const processing = new WeakMap();
const definitions = new WeakMap();
const configByWorld = new WeakMap();
const fixedSites = [...GATES.map((s, gate) => ({ ...s, gate, key: 'gate-' + gate })), ...SETTLEMENTS.filter(s => s.giant)];
const localFields = ['units', 'nodes', 'villages', 'projectiles', 'effects', 'combatAlerts', 'aiAcc'];
const worldOf = state => state.world ?? state;
export const isOpenCampaign = state => !!worldOf(state)?.openWorld;
export const playerBoardId = state => worldOf(state).openWorld.currentBoardId;
export const processingBoardId = state => processing.get(worldOf(state)) ?? playerBoardId(state);
export const onPlayerBoard = state => !isOpenCampaign(state) || processingBoardId(state) === playerBoardId(state);
export const boardRecord = (state, id = processingBoardId(state)) => worldOf(state).openWorld.boards[id];
export const boardRuntimeKey = state => isOpenCampaign(state) ? boardRecord(state) : worldOf(state);
export function withBoard(state, id, fn) {
    const root = worldOf(state), previous = processing.get(root);
    processing.set(root, id);
    try { return fn(); }
    finally { if (previous === undefined) processing.delete(root); else processing.set(root, previous); }
}
export function boardDefinition(state, id = processingBoardId(state)) {
    const root = worldOf(state);
    let cache = definitions.get(root);
    if (!cache) definitions.set(root, cache = new Map());
    let definition = cache.get(id);
    if (!definition) {
        const config = configByWorld.get(root);
        if (!config) throw new Error('Campaign runtime not attached');
        definition = makeBoardDefinition(root.seed, id, config.boards, WORLD_LINKS, WORLD_ROSTERS, fixedSites);
        cache.set(id, definition);
    }
    return definition;
}
export function attachCampaignRuntime(state, config) {
    configByWorld.set(state, config);
    for (const key of localFields) {
        delete state[key];
        Object.defineProperty(state, key, {
            enumerable: false, configurable: true,
            get: () => boardRecord(state)[key],
            set: value => { boardRecord(state)[key] = value; },
        });
    }
    return state;
}
export function startCampaignWorld(state, config, boardId = 0) {
    state.openWorld = { generationVersion: OPEN_WORLD.generationVersion, currentBoardId: boardId, boards: Array(config.boards.length).fill(null) };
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
    return localPortals(processingBoardId(state), WORLD_LINKS);
}
export function playerObservers(state, units = state.units, base = state.base) {
    if (!onPlayerBoard(state) || !base || base.hp <= 0) return [];
    const observers = [{ x: base.x, y: base.y, radius: OPEN_WORLD.baseSight }];
    for (const unit of units) if (unit.villageId === 0 && unit.hp > 0)
        observers.push({ x: unit.x, y: unit.y, radius: OPEN_WORLD.unitSight });
    return observers;
}
export function campaignVisible(state, point) {
    if (!isOpenCampaign(state)) return true;
    if (point.boardId != null && point.boardId !== playerBoardId(state)) return false;
    return playerObservers(state).some(p => (p.x-point.x)**2+(p.y-point.y)**2 <= p.radius**2);
}
export function campaignDiscovered(state, x, y) {
    const record = boardRecord(state, playerBoardId(state));
    return !!record && discoveredAt(record.ecology, x, y);
}
function fieldEngaged(state, unit) {
    const alert = state.combatAlerts['spawn:' + unit.spawnOrigin?.groupId];
    return unit.targetId != null || unit.special || unit.fuseQueued || unit.impact ||
        unit.hitStopMs > 0 || unit.hitMs > 0 || unit.attackMs > 0 || unit.slowRemaining > 0 ||
        unit.action === 'return' || unit.fieldReturning || (alert && alert.expiresMs > state.elapsedMs);
}
export const fieldBusy = (state,unit) => fieldEngaged(state,unit) || !!unit.roamTarget;
export function simulationChunks(state) {
    const sources = state.villages.filter(v => v.base.hp > 0).map(v => v.base);
    for (const unit of state.units) {
        if (unit.villageId != null || fieldEngaged(state, unit)) sources.push(unit);
    }
    for (const shot of state.projectiles) {
        sources.push(shot, { x: shot.tx, y: shot.ty });
    }
    return activeChunks(sources);
}
export function activateFields(state) {
    const record = boardRecord(state);
    const chunks = simulationChunks(state);
    wakeChunks(record.ecology, chunks, record.units);
    return chunks;
}
export function settleFields(state, initial = false) {
    const record = boardRecord(state), chunks = simulationChunks(state);
    if (initial) {
        // An initially unobserved, idle unit begins in its real dormant state.
        let write = 0;
        for (const unit of record.units) {
            if (unit.spawnOrigin && !chunks.has(chunkAt(unit.x, unit.y)) && !fieldBusy(state, unit)) putSleeping(record.ecology, unit);
            else record.units[write++] = unit;
        }
        record.units.length = write;
    } else sleepIdleFields(record.ecology, record.units, chunks, state.elapsedMs, unit => fieldBusy(state, unit));
    if (onPlayerBoard(state)) reveal(record.ecology, playerObservers(state));
}
export function savedBoardUnits(record) {
    return [...record.units, ...Object.values(record.ecology.sleeping).flat()];
}
