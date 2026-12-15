import { CONFIG, hostile } from '@game/sim';
import {
    boardDefinition,
    boardPlayerIds,
    boardRecord,
    processingBoardId,
    savedBoardVillages,
} from '@game/board-runtime';
import { OPEN_WORLD, sleepingNear } from '@game/world-ecology';
import { ownsRegion } from './multiplayer-region.js';
import { regionZone } from './multiplayer-grid.js';

export const RADAR_LIMITS = Object.freeze({ threats: 16, villages: 32 });
const CELL = OPEN_WORLD.simulationChunk / 4;

// Only the paid pulse calls this query. Snapshot values, never references to mutable
// entities. Scanning reads sleeping groups without waking them or changing fog.
export function sampleRadar(state) {
    const boardId = processingBoardId(state);
    const board = boardRecord(state, boardId);
    const { x, y } = state.base;
    const radius = CONFIG.buildings.radar.scanRadius;
    const local = (p) => ownsRegion(state, regionZone(boardId, p.x, p.y));
    const distanceSq = (p) => (p.x - x) ** 2 + (p.y - y) ** 2;

    // Deposit locations are generated for the whole board. A distant shard's
    // remaining stock is unknown, even though its fixed position is available.
    const stocks = new Map();
    for (const node of board.nodes) {
        if (node.deposit != null && local(node)) stocks.set(node.deposit, node.parts);
    }
    const deposits = boardDefinition(state, boardId).deposits.map((point) => ({
        x: point.x,
        y: point.y,
        parts: stocks.get(point.id) ?? null,
    }));

    // Never give away a distant moving player base. Player squads can generate
    // the same coarse local warning as other groups, but cannot be targeted here.
    const players = boardPlayerIds(state);
    const villages = savedBoardVillages(board)
        .filter(
            (v) => !players.includes(v.id) && v.base.hp > 0 && hostile(state.base, v.base) && local(v.base),
        )
        .sort((a, b) => a.id - b.id)
        .slice(0, RADAR_LIMITS.villages)
        .map(({ base }) => ({ x: base.x, y: base.y }));

    const groups = new Map();
    function observe(unit) {
        if (unit.hp <= 0 || unit.type === 'worker' || !hostile(state.base, unit)) return;
        const distance = distanceSq(unit);
        if (distance > radius ** 2 || !local(unit)) return;
        if (unit.villageId == null && !unit.spawnOrigin) return;
        const key = unit.villageId ?? -(unit.spawnOrigin.groupId + 1);
        const candidate = groups.get(key);
        // A boss takes priority within a group. Resolve ties independently of
        // the order in which chunks were loaded or replicas were merged.
        const boss = Boolean(unit.boss);
        if (candidate) {
            const better = boss !== candidate.boss
                ? boss
                : distance < candidate.distance ||
                  (distance === candidate.distance && unit.id < candidate.id);
            if (!better) return;
        }
        groups.set(key, { distance, id: unit.id, boss, unit });
    }
    board.units.forEach(observe);
    sleepingNear(board.ecology, state.base, radius).forEach(observe);
    const center = (value) => (Math.floor(value / CELL) + 0.5) * CELL;
    const threats = Array.from(groups.values())
        .sort((a, b) => Number(b.boss) - Number(a.boss) || a.distance - b.distance || a.id - b.id)
        .slice(0, RADAR_LIMITS.threats)
        .map(({ unit, boss }) => ({ x: center(unit.x), y: center(unit.y), boss }));
    return { x, y, deposits, villages, threats };
}
