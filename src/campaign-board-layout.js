import { deterministicMath as DMath, statelessRandom, ObstacleField } from './simulation-sdk.js';
import { STARTER_ROUTE } from './content.js';
import { AuthoredTerrain, ROUTE_SETTLEMENTS } from './campaign-terrain.js';
import { UnitGrowth } from './unit-growth.js';
import { ChallengeSites } from './challenge-targets.js';
import { GIANTS, GIANT_HABITATS, GIANT_BOARD_LEVEL } from './giants.js';
import { OPEN_WORLD as C } from './ecology-settings.js';
import { EcologySampling, EcologyGrid } from './ecology-grid.js';
import { CampaignTerrainLayout } from './campaign-terrain-layout.js';
const Z = C.boardSize / C.zoneSize,
    N = C.boardSize / C.simulationChunk;
export class BoardLayout {
    static define(seed, boardId, boards, links, rosters, fixedSites = [], generationVersion = C.generationVersion) {
        const terrain = CampaignTerrainLayout.terrain(seed, boardId, boards, links, fixedSites, generationVersion);
        const { map, route, start, portals, ecologyAnchors, strongholds, reserved, noLandmarks } = terrain;
        const { landmarks } = map;
        const starter = generationVersion >= 2 && boardId === 0;
        const safeZones = new Set(reserved.map((p) => EcologyGrid.zone(p.x, p.y)));
        // A seed-defined connected-looking ordering, with required entry zones first.
        const zoneIds = Array.from({ length: Z * Z }, (_, id) => id);
        const anchor = EcologyGrid.zoneCenter([...safeZones][0]);
        const zoneDistance = zoneIds.map((id) => EcologyGrid.distanceSquared(EcologyGrid.zoneCenter(id), anchor));
        const order = zoneIds.sort(
            (a, b) =>
                Number(safeZones.has(b)) - Number(safeZones.has(a)) ||
                zoneDistance[a] - zoneDistance[b] ||
                statelessRandom(seed ^ boardId, a) - statelessRandom(seed ^ boardId, b) ||
                a - b,
        );
        const tiers = new Array(Z * Z);
        order.forEach((id, i) => {
            tiers[id] = Math.floor(i / ((Z * Z) / C.regionalLevels.length));
        });
        const zones = Array.from({ length: Z * Z }, (_, id) => ({ ...EcologyGrid.zoneBounds(id), tier: tiers[id] }));
        const walls = map.terrainWalls ?? [];
        const field = new ObstacleField({
            width: C.boardSize,
            height: C.boardSize,
            fixedPoint: 100,
            circles: landmarks,
            polygons: walls.map(AuthoredTerrain.polygon),
        });
        const villageCount = route ? C.routeVillageCount : C.villageCount;
        // Bind authored sites to their actual terrain zones. These are ordinary
        // slots for generation, sleeping, loot and respawning, not extra villages.
        const sites = route ? ROUTE_SETTLEMENTS[boardId] : [];
        const vacancies = villageCount - sites.length;
        const forbiddenZones = new Set([...safeZones, ...strongholds.map((p) => EcologyGrid.zone(p.x, p.y))]);
        for (const site of sites) forbiddenZones.add(EcologyGrid.zone(site.x, site.y));
        const safeHomes = map.terrainWalls
            ? new Map(
                  zones.flatMap((zone) => {
                      const home = CampaignTerrainLayout.villageHome(zone, field, noLandmarks);
                      return home ? [[zone.id, home]] : [];
                  }),
              )
            : null;
        const eligible = (zone) => !forbiddenZones.has(zone.id) && (!safeHomes || safeHomes.has(zone.id));
        const chosenZones = [];
        for (let tier = 0; tier < 4; tier++) {
            const candidates = EcologySampling.shuffle(
                zones.filter((z) => z.tier === tier && eligible(z)),
                EcologySampling.sequence(seed, boardId, 303, tier),
            );
            const quota = Math.floor(vacancies / 4) + Number(tier < vacancies % 4);
            chosenZones.push(...candidates.slice(0, quota));
        }
        const remaining = EcologySampling.shuffle(
            zones.filter((z) => !chosenZones.includes(z) && eligible(z)),
            EcologySampling.sequence(seed, boardId, 304),
        );
        while (chosenZones.length < vacancies && remaining.length) chosenZones.push(remaining.shift());
        if (chosenZones.length !== vacancies) throw new Error('Not enough open terrain for campaign villages');
        const villages = chosenZones.map((z, id) => {
            const rng = EcologySampling.sequence(seed, boardId, 305, id);
            let home = safeHomes?.get(z.id);
            for (let attempt = 0; !home && attempt < C.attempts; attempt++) {
                const p = CampaignTerrainLayout.spawnPoint(z, rng, 1400);
                if (EcologyGrid.clearOf(p, noLandmarks, C.portalClearance + 1000) && field.pointClear(p.x, p.y, 250)) {
                    home = p;
                    break;
                }
            }
            if (!home) {
                const p = EcologyGrid.zoneCenter(z.id);
                if (!EcologyGrid.clearOf(p, noLandmarks, C.portalClearance + 1000) || !field.pointClear(p.x, p.y, 250))
                    throw new Error('World cluster has no safe placement');
                home = p;
            }
            return { id, zoneId: z.id, home };
        });
        for (const { x, y } of sites) {
            const zoneId = EcologyGrid.zone(x, y);
            villages.push({ id: villages.length, zoneId, home: { x, y } });
        }
        // Rank the fixed homes, not the roaming villages. Respawns reuse the
        // same slot. Keep the total number of deposits even on unusual terrain.
        const byDepth = villages
            .map((v) => ({ v, depth: CampaignTerrainLayout.regionalDepth(v.home, portals) }))
            .sort((a, b) => a.depth - b.depth || statelessRandom(seed, a.v.id) - statelessRandom(seed, b.v.id));
        byDepth.forEach(({ v }, index) => {
            v.tier = Math.floor((index * C.depositProfiles.length) / villageCount);
            v.rank = v.tier === 0 ? 0 : v.tier === C.depositProfiles.length - 1 ? 2 : 1;
        });
        // Give a few existing sites a reproducible specialty, never the starter
        // tier. Respawning a defeated site keeps the target available to late
        // arrivals. The cost and strength ceilings still belong to its rank.
        for (const { village, specialty } of ChallengeSites.plan(byDepth, boardId)) village.specialty = specialty;
        const tierAt = (point) => {
            const depth = CampaignTerrainLayout.regionalDepth(point, portals);
            const next = byDepth.find((site) => site.depth >= depth);
            return next ? next.v.tier : C.depositProfiles.length - 1;
        };
        const deposits = [];
        function addDeposit(p, tier, clusterId = null) {
            const profile = C.depositProfiles[tier];
            deposits.push({
                id: deposits.length,
                x: Math.round(p.x),
                y: Math.round(p.y),
                clusterId,
                max: profile.max,
                perSecond: profile.perSecond,
            });
        }
        const baseVeins = Math.floor(C.clusteredDeposits / villages.length);
        for (const [index, { v }] of byDepth.entries()) {
            const rng = EcologySampling.sequence(seed, boardId, 306, v.id);
            // Keep the same vein budget when villages become more numerous.
            const count = baseVeins + Number(index >= villages.length - (C.clusteredDeposits % villages.length));
            for (let i = 0; i < count; i++) {
                let p;
                for (let attempt = 0; attempt < C.attempts; attempt++) {
                    const angle = ((i + rng.nextInt(1000) / 1000) / count) * Math.PI * 2;
                    const candidate = { x: v.home.x + DMath.cos(angle) * 800, y: v.home.y + DMath.sin(angle) * 800 };
                    if (
                        field.pointClear(candidate.x, candidate.y, 25) &&
                        EcologyGrid.clearOf(candidate, deposits, 150)
                    ) {
                        p = candidate;
                        break;
                    }
                }
                if (!p) throw new Error('World deposit has no safe placement');
                addDeposit(p, i < baseVeins ? v.tier : 0, v.id);
            }
        }
        // Route mines replace random neutral slots, sharing their stock and
        // respawn logic. Keep the same total number of nodes per board.
        const mines = route?.mines ?? [];
        for (const point of mines) addDeposit(point, C.depositProfiles.length - 1);
        // The first battle is a weak village on the opening route, not a wild
        // pack. It is an ordinary respawning slot with a capped profile; the
        // jump lesson aims at it and the landing vein sits on the approach.
        let openingVillage = null;
        if (route && starter) {
            const candidates = [
                { x: start.x + 2400, y: start.y - 600 },
                { x: start.x + 2300, y: start.y + 700 },
                { x: start.x + 2600, y: start.y - 1100 },
                { x: start.x + 2100, y: start.y - 1300 },
                { x: start.x + 2800, y: start.y + 300 },
            ];
            const home = candidates.find(
                (p) =>
                    field.pointClear(p.x, p.y, 320) &&
                    EcologyGrid.clearOf(p, deposits, 650) &&
                    EcologyGrid.clearOf(
                        p,
                        villages.map((v) => v.home),
                        2200,
                    ) &&
                    EcologyGrid.clearOf(p, portals, C.portalClearance) &&
                    EcologyGrid.clearOf(p, strongholds, 2200),
            );
            if (!home) throw new Error('No clear site for the opening village');
            openingVillage = {
                id: villages.length,
                zoneId: EcologyGrid.zone(home.x, home.y),
                home,
                rank: 0,
                tier: 0,
                opening: true,
            };
            villages.push(openingVillage);
        }
        const jumpTarget = openingVillage ? openingVillage.home : null;
        let jumpMine;
        const neutralCount = C.freeDeposits - mines.length;
        for (let i = 0; i < neutralCount; i++) {
            if (jumpTarget && i === neutralCount - 1) {
                addDeposit(
                    CampaignTerrainLayout.landingVein(start, jumpTarget, field, deposits),
                    C.depositProfiles.length - 1,
                );
                jumpMine = deposits.at(-1);
                continue;
            }
            const rng = EcologySampling.sequence(seed, boardId, 307, i);
            let point;
            for (let attempt = 0; attempt < C.attempts; attempt++) {
                const anchor = reserved[i];
                let p;
                if (route && starter && anchor === start) {
                    p = STARTER_ROUTE.mine;
                } else if (starter && anchor === start) {
                    const angle = (rng.nextInt(360) * Math.PI) / 180;
                    const radius = EcologySampling.integer(rng, ...C.starter.depositDistance);
                    p = { x: start.x + DMath.cos(angle) * radius, y: start.y + DMath.sin(angle) * radius };
                } else
                    p = anchor
                        ? {
                              x: EcologyGrid.clamp(
                                  anchor.x + EcologySampling.integer(rng, -600, 600),
                                  100,
                                  C.boardSize - 100,
                              ),
                              y: EcologyGrid.clamp(
                                  anchor.y + EcologySampling.integer(rng, -600, 600),
                                  100,
                                  C.boardSize - 100,
                              ),
                          }
                        : CampaignTerrainLayout.spawnPoint(EcologyGrid.zoneBounds(rng.nextInt(Z * Z)), rng, 100);
                if (
                    route &&
                    starter &&
                    anchor !== start &&
                    EcologyGrid.distanceSquared(p, start) < C.starter.depositDistance[1] ** 2
                )
                    continue;
                if (field.pointClear(p.x, p.y, 25) && EcologyGrid.clearOf(p, deposits, 150)) {
                    point = p;
                    break;
                }
            }
            if (!point && safeHomes)
                point = [...safeHomes.values()].find(
                    (p) => EcologyGrid.clearOf(p, deposits, 150) && field.pointClear(p.x, p.y, 25),
                );
            if (!point) throw new Error('World neutral deposit has no safe placement');
            addDeposit(point, tierAt(point));
        }
        const landing = route && portals.find((p) => p.arrival === 'distributed');
        const protectedSites = [...reserved];
        if (landing && starter) {
            // Reserve the triangle between the opening, survey mine and gate,
            // keeping giant habitats off the tutorial path.
            const { gate, surveyMine } = STARTER_ROUTE;
            protectedSites.push(landing, gate, surveyMine);
            for (const [a, b] of [
                [start, gate],
                [start, surveyMine],
                [surveyMine, gate],
            ]) {
                protectedSites.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
            }
            const mine = deposits.reduce((a, b) =>
                EcologyGrid.distanceSquared(a, start) <= EcologyGrid.distanceSquared(b, start) ? a : b,
            );
            mine.max = Math.max(mine.max, STARTER_ROUTE.mineParts);
        }
        const habitats = BoardLayout.habitats(seed, boardId, {
            field,
            start,
            starter,
            portals,
            reserved: protectedSites,
            strongholds,
            villages,
            deposits,
        });
        return {
            boardId,
            seed: seed >>> 0,
            generationVersion,
            starter,
            start,
            portals,
            reserved: protectedSites,
            landing,
            jumpTarget,
            jumpMine,
            station: route?.station,
            zones,
            habitats,
            villages,
            deposits,
            strongholds,
            ecologyAnchors,
            map,
            guardedSites: [...strongholds, ...villages.map((v) => v.home)],
        };
    }
    // Fixed giant homes. Placement is seed-deterministic and keeps habitats off
    // villages, portals, deposits and the opening route so the map reads as
    // villages plus landmarks, never a pack hiding on a resource.
    static habitats(seed, boardId, { field, start, starter, portals, reserved, strongholds, villages, deposits }) {
        const species = GIANT_HABITATS[boardId];
        const level = GIANT_BOARD_LEVEL[boardId];
        const homes = [];
        const villageHomes = villages.map((v) => v.home);
        for (const [index, giant] of species.entries()) {
            const radius = GIANTS[giant].radius * UnitGrowth.size(level);
            const rng = EcologySampling.sequence(seed, boardId, 601, index);
            let best = null;
            for (const [separation, villageClearance] of [
                [C.habitat.separation, C.habitat.villageClearance],
                [5500, 2000],
                [4000, 1500],
                [0, 1200],
            ]) {
                for (let attempt = 0; attempt < 600 && !best; attempt++) {
                    const p = {
                        x: EcologySampling.integer(rng, 1600, C.boardSize - 1600),
                        y: EcologySampling.integer(rng, 1600, C.boardSize - 1600),
                    };
                    const zone = EcologyGrid.zoneBounds(EcologyGrid.zone(p.x, p.y));
                    if (
                        p.x < zone.x + 700 ||
                        p.x > zone.x + zone.w - 700 ||
                        p.y < zone.y + 700 ||
                        p.y > zone.y + zone.h - 700
                    )
                        continue;
                    if (!field.pointClear(p.x, p.y, radius + 90)) continue;
                    if (!EcologyGrid.clearOf(p, reserved, C.portalClearance + radius)) continue;
                    if (!EcologyGrid.clearOf(p, portals, C.portalClearance + radius)) continue;
                    if (!EcologyGrid.clearOf(p, strongholds, C.habitat.villageClearance)) continue;
                    if (!EcologyGrid.clearOf(p, villageHomes, villageClearance)) continue;
                    if (!EcologyGrid.clearOf(p, deposits, C.habitat.depositClearance)) continue;
                    if (!EcologyGrid.clearOf(p, homes, separation)) continue;
                    if (starter && EcologyGrid.distanceSquared(p, start) < C.habitat.startClearance ** 2) continue;
                    // The first board's weakest giant stays a reachable first hunt.
                    if (starter && index === 0 && EcologyGrid.distanceSquared(p, start) > 9000 ** 2) continue;
                    best = p;
                }
                if (best) break;
            }
            if (!best) throw new Error('No clear habitat for giant ' + giant);
            homes.push(best);
        }
        return species.map((giant, id) => ({
            id,
            zoneId: EcologyGrid.zone(homes[id].x, homes[id].y),
            giant,
            level,
            home: homes[id],
        }));
    }
}
