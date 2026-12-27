import {
    battleReports,
    getRectPreview,
    getChargingPad,
    getCombatAlert,
    getCircuitLane,
    getSalvageApproach,
    getCampaignBoard,
    getDemolitionPreview,
    getMovePreview,
    getPortalTravel,
    getRegionalStronghold,
    getSquadStatus,
    getTurretStatus,
    getView,
    getVillageExpansion,
    getVillagePath,
} from '@game/sim';
import { campaignVisible, simulationChunks } from '@game/board-runtime';
import { battleTarget, exploration } from './exploration.js';
import { villageNews } from './village-news.js';

function readHUD(player) {
    const { parts, energy } = player.resources;
    return {
        ...getView(player),
        parts,
        energy,
        energyCap: player.energyCap,
        status: player.status,
        defeatedBy: player.defeatedBy,
        kills: player.stats.kills,
        challenges: player.stats.challenges && {
            unlocked: [...player.stats.challenges.unlocked],
            progress: { ...player.stats.challenges.progress },
        },
        produced: player.stats.produced,
    };
}

function readFacilities(player) {
    return player.buildings.map(
        ({ id, type, progress, col, row, w, h, cells, invested }) => ({
            id,
            type,
            progress,
            col,
            row,
            w,
            h,
            cells,
            invested,
        }),
    );
}

// Reliable low-rate, local-facing observations. Never transfer dormant
// actor state, layouts, or runtime internals; the minimap needs dots only.
export function readExpeditionView(player) {
    const record = player.openWorld.boards[getCampaignBoard(player)];
    return {
        hud: readHUD(player),
        facilities: readFacilities(player),
        squads: Object.fromEntries(
            player.buildings.flatMap((building) => {
                const status = getSquadStatus(player, building.id);
                return status ? [[building.id, status]] : [];
            }),
        ),
        turrets: Object.fromEntries(
            player.buildings.flatMap((building) => {
                const status = getTurretStatus(player, building.id);
                return status.code === 'missing' ? [] : [[building.id, status]];
            }),
        ),
        order: {
            type: player.order.type,
            x: player.order.x,
            y: player.order.y,
            targetId: player.order.targetId,
            ...(player.order.targetPart != null && { targetPart: player.order.targetPart }),
        },
        openedRegions: player.openedRegions,
        clearedRegions: player.clearedRegions,
        multiplayer: player.multiplayer
            ? {
                  players: player.multiplayer.players.map(
                      ({ id, villageId }) => ({
                          id,
                          villageId,
                      }),
                  ),
                  region: { zones: player.multiplayer.region.zones },
              }
            : null,
        route: getVillagePath(player),
        portalTravel: getPortalTravel(player),
        stronghold: getRegionalStronghold(player),
        exploration: exploration(player),
        combatAlert: getCombatAlert(player),
        battleReport: battleReports.read(player),
        battleTarget: battleTarget(player),
        villageNews: villageNews(player),
        circuitLane: getCircuitLane(player),
        chargingPad: getChargingPad(player),
        ecology: {
            discovered: record.ecology.discovered,
            habitats: record.ecology.habitats.map(({ home, generation, giant, entityId }) =>
                player.mode === 'campaign' || (home && campaignVisible(player, home))
                    ? { generation, giant, entityId }
                    : null,
            ),
            // Slot sequence/entityId let the guide tell whether the opening
            // village has been defeated once, on the display model too.
            villageSlots: record.ecology.villageSlots.map(({ sequence, entityId }) =>
                ({ sequence, entityId })),
            dormantVillages: record.ecology.dormantVillages
                .filter(
                    ({ village }) => village.discovered && village.base.hp > 0,
                )
                .map(
                    ({
                        village: {
                            id,
                            opening,
                            base: { x, y, hp },
                        },
                    }) => ({
                        village: { id, base: { x, y, hp }, discovered: true,
                            ...(opening && { opening: true }) },
                    }),
                ),
        },
    };
}

export function readExpeditionBoardMetrics(player) {
    return player.openWorld.boards.flatMap((record, boardId) =>
        record
            ? [
                  {
                      boardId,
                      activeUnits: record.units.length,
                      sleepingUnits:
                          Object.values(record.ecology.sleeping).reduce(
                              (sum, units) => sum + units.length,
                              0,
                          ) +
                          record.ecology.dormantVillages.reduce(
                              (sum, entry) => sum + entry.units.length,
                              0,
                          ),
                      villages: record.villages.length,
                      sleepingVillages: record.ecology.dormantVillages.length,
                      projectiles: record.projectiles.length,
                      sleepingProjectiles:
                          record.ecology.dormantProjectiles.length,
                      activeChunks:
                          boardId === getCampaignBoard(player)
                              ? simulationChunks(player).size
                              : 0,
                  },
              ]
            : [],
    );
}

// Commands still validate against current authority if the user clicks after
// the preview tick. UI queries never submit commands, fork or restore a world.
export function readExpeditionObservation(player, request) {
    switch (request.kind) {
        case 'hud':
            return readHUD(player);
        case 'facilities':
            return readFacilities(player);
        case 'buildRect':
            return getRectPreview(
                player,
                request.buildingType,
                request.col,
                request.row,
                request.w,
                request.h,
            );
        case 'move-facility':
            return getMovePreview(
                player,
                request.buildingId,
                request.col,
                request.row,
            );
        case 'demolition':
            return getDemolitionPreview(player, request.buildingId);
        case 'squad':
            return getSquadStatus(player, request.buildingId);
        case 'turret':
            return getTurretStatus(player, request.buildingId);
        case 'expand':
            return getVillageExpansion(player);
        case 'salvage': {
            const node =
                player.nodes.find((item) => item.id === request.nodeId) ??
                request.point;
            const result = node ? getSalvageApproach(player, node) : null;
            return result
                ? {
                      node: { id: node.id, x: node.x, y: node.y },
                      point: result.point,
                  }
                : null;
        }
        case 'route':
            return {
                path: getVillagePath(player),
                travel: getPortalTravel(player),
            };
        default:
            return null;
    }
}
