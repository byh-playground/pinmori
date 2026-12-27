import { FactionRelations } from './content.js';
import { rulesOf } from './mode-rules.js';
import { CONFIG } from './expedition-config.js';

import { CombatPower } from './combat-power.js';
import { SettlementProfile } from './settlement-profile.js';
import { BoardPopulation, CampaignBoards } from './board-runtime.js';
import { OPEN_WORLD, WorldEcology } from './world-ecology.js';
import { RegionAuthority } from './multiplayer-region.js';
import { RegionGrid } from './multiplayer-grid.js';
import { VillageIntelligence } from './village-news.js';

export const RADAR_LIMITS = Object.freeze({ threats: 16, villages: 32 });
const CELL = OPEN_WORLD.simulationChunk / 4;

export class RadarSurvey {
    static contains(scan, point) {
        return (point.x - scan.x) ** 2 + (point.y - scan.y) ** 2 <= CONFIG.buildings.radar.scanRadius ** 2;
    }
    static deposits(world, boardId, center) {
        const spots = CampaignBoards.definition(world, boardId).deposits;
        return rulesOf(world).localRadar ? spots.filter((p) => RadarSurvey.contains(center, p)) : spots;
    }
    static isFighting(board, id, now) {
        return board.combatAlerts?.['village:' + id]?.expiresMs > now;
    }
    // A scan can outlive several builds, transformations and a deck expansion.
    // Retain only the completed cells needed for a map preview, not the AI's state.
    static #design(state, village) {
        const { id, base, buildings, brain } = village;
        const layout = buildings
            .filter((b) => b.progress === 1)
            .map(({ type, col, row, w, h, cells }) => ({
                type,
                col,
                row,
                w,
                h,
                progress: 1,
                ...(cells && { cells: cells.map((c) => ({ col: c.col, row: c.row })) }),
            }));
        return {
            id,
            cols: base.cols,
            rows: base.rows,
            layout,
            ...(village.villageSlot != null && { villageSlot: village.villageSlot }),
            ...(village.identity && { identity: VillageIntelligence.identity(state, village.identity) }),
            style: SettlementProfile.styleOf(layout, brain.style),
        };
    }
    // Only the paid pulse calls this query. Snapshot values, never references to mutable
    // entities. Scanning reads sleeping habitats without waking them or changing fog.
    static snapshot(state) {
        const boardId = CampaignBoards.processingBoard(state);
        const board = CampaignBoards.record(state, boardId);
        const { x, y } = state.base;
        const radius = CONFIG.buildings.radar.scanRadius;
        const local = (p) => RegionAuthority.owns(state.world ?? state, RegionGrid.at(boardId, p.x, p.y));
        const rules = rulesOf(state);
        const detailed = rules.localRadar;

        // Deposit locations are generated for the whole board. A distant shard's
        // remaining stock is unknown, even though its fixed position is available.
        const stocks = new Map();
        for (const node of board.nodes) {
            if (node.deposit != null && local(node)) stocks.set(node.deposit, node.parts);
        }
        const deposits = RadarSurvey.deposits(state.world ?? state, boardId, state.base).map((point) => ({
            x: point.x,
            y: point.y,
            parts: stocks.get(point.id) ?? null,
        }));

        // Private field scans store a contact's last position and completed force
        // only. Owned players and settlements use the same local contact radius.
        // Shared sessions never broadcast other players' remote coordinates.
        const scouting = rules.roamingVillages && state.villageSlot != null;
        const players = CampaignBoards.playerIds(state);
        const villages = BoardPopulation.villages(board)
            .filter(
                (v) =>
                    (scouting ? !v.stronghold : !players.includes(v.id)) &&
                    v.base.hp > 0 &&
                    FactionRelations.opponents(state.base, v.base) &&
                    local(v.base) &&
                    (!detailed || RadarSurvey.contains(state.base, v.base)),
            )
            .sort((a, b) => a.id - b.id)
            .slice(0, RADAR_LIMITS.villages)
            .map((v) => ({
                x: v.base.x,
                y: v.base.y,
                ...(scouting
                    ? { id: v.id, power: CombatPower.ofVillage(v, []).full }
                    : detailed && RadarSurvey.#design(state, v)),
                ...(detailed && RadarSurvey.isFighting(board, v.id, state.elapsedMs) && { fighting: true }),
            }));

        const threats = scouting
            ? []
            : RadarSurvey.signals(
                  state,
                  board.units,
                  (p) => RadarSurvey.contains(state.base, p) && local(p),
                  WorldEcology.for(board.ecology).sleepingNear(state.base, radius),
              );
        return { x, y, deposits, villages, threats };
    }
    // Threat signals are giant habitats in detailed (single) radar and village
    // forces in shared radar. A habitat signal carries its species so the map
    // can label the landmark instead of an anonymous dot.
    static signals(state, units, contains, sleeping = []) {
        const signals = new Map();
        const detailed = rulesOf(state.world ?? state).localRadar;
        function observe(unit) {
            if (unit.hp <= 0 || unit.type === 'worker' || !FactionRelations.opponents(state.base, unit)) return;
            if ((detailed && unit.villageId != null) || !contains(unit)) return;
            const distance = (unit.x - state.base.x) ** 2 + (unit.y - state.base.y) ** 2;
            if (unit.villageId == null && !unit.spawnOrigin) return;
            const key = unit.villageId ?? -(unit.spawnOrigin.habitatId + 1);
            const candidate = signals.get(key);
            // Resolve ties independently of the order in which chunks were
            // loaded or replicas were merged.
            if (
                candidate &&
                (distance > candidate.distance || (distance === candidate.distance && unit.id >= candidate.id))
            )
                return;
            signals.set(key, { distance, id: unit.id, unit });
        }
        units.forEach(observe);
        sleeping.forEach(observe);
        const center = (value) => (Math.floor(value / CELL) + 0.5) * CELL;
        return Array.from(signals.values())
            .sort(
                (a, b) =>
                    Number(Boolean(b.unit.boss)) - Number(Boolean(a.unit.boss)) ||
                    a.distance - b.distance ||
                    a.id - b.id,
            )
            .slice(0, RADAR_LIMITS.threats)
            .map(({ unit }) => ({
                x: center(unit.x),
                y: center(unit.y),
                boss: Boolean(unit.boss),
                ...(unit.boss && { giant: unit.giant, habitat: unit.spawnOrigin.habitatId }),
            }));
    }
}
