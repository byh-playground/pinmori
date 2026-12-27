import { deterministicMath as DMath } from './simulation-sdk.js';
// Campaign ecology is deterministic data, independent of the camera, render rate and combat engine.
// GameKit provides the PRNG, spatial index and actual collision geometry.
import { SeededPRNG, statelessRandom, UniformGrid, ObstacleField } from './simulation-sdk.js';
import { SOLO_ROUTES, STARTER_ROUTE, ENTRY_OFFSET, boardPoint } from './content.js';
import { BOARD_SIZE, ECOLOGY_ZONE_SIZE } from './multiplayer-grid.js';
import { SettlementProfile } from './settlement-profile.js';
import { assignChallengeSites } from './challenge-targets.js';
import { GIANTS, GIANT_HABITATS, GIANT_BOARD_LEVEL } from './giants.js';
import { CAMPAIGN_TERRAIN_GENERATION, ROUTE_SETTLEMENTS, campaignTerrain, distanceToTerrainRect, terrainRectPolygon } from './campaign-terrain.js';
import { UnitGrowth } from './unit-growth.js';

export const OPEN_WORLD = Object.freeze({
    generationVersion: 3,
    terrainGenerationVersion: 1,
    schema: 30,
    boardSize: BOARD_SIZE,
    zoneSize: ECOLOGY_ZONE_SIZE,
    simulationChunk: 1000,
    pathCell: 40,
    fogCell: 200,
    starter: Object.freeze({ protectedRadius: 2000,
        depositDistance: Object.freeze([300, 500]), advance: 250, mineClearance: 200 }),
    regionalLevels: Object.freeze([1, 1, 1, 2]),
    // Giant habitats are fixed landmarks: one species per home, no escort.
    habitat: Object.freeze({
        respawnMs: Object.freeze([120000, 180000]),
        villageClearance: 2600,
        depositClearance: 700,
        separation: 7000,
        startClearance: 3500,
    }),
    villageRespawnMs: Object.freeze([100000, 200000]),
    villagePressure: Object.freeze({
        fullAtMs: 300000, maxRate: 2, raidIntervalMs: 120000, raidMinTroops: 25, pulseMs: 1000,
    }),
    retryMs: 5000,
    attempts: 32,
    exclusion: 1000,
    portalClearance: 1600,
    pursuit: 1000,
    activeRadius: 2000,
    radarRadius: 6000,
    retentionChunks: 1,
    villageCount: 16,
    routeVillageCount: 32,
    clusteredDeposits: 48,
    freeDeposits: 16,
    depositProfiles: Object.freeze([
        { max: 200, perSecond: 2 },
        { max: 300, perSecond: 3 },
        { max: 400, perSecond: 4 },
        { max: 500, perSecond: 6 },
    ]),
    baseLoot: 10,
    terrainChunkMargin: 350,
    landmarkRadius: 50,
    wanderMs: 5000,
    wanderRadius: 200,
});
const C = OPEN_WORLD;
const Z = C.boardSize / C.zoneSize;
const N = C.boardSize / C.simulationChunk;
const F = C.boardSize / C.fogCell;
const KEY_LIMIT = 0xffffffff;
const rand = (seed, ...keys) => new SeededPRNG(keys.reduce(
    (value, key) => statelessRandom(value, key >>> 0), seed >>> 0));
const int = (rng, min, max) => min + rng.nextInt(max - min + 1);
const distance2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const shuffle = (list, rng) => {
    for (let i = list.length - 1; i > 0; i--) {
        const j = rng.nextInt(i + 1);
        [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
};

export function localPortals(boardId, links, generation) {
    const endpoint = generation === CAMPAIGN_TERRAIN_GENERATION
        ? (from, to) => SOLO_ROUTES[from].portals[to]
        : (from, to, point) => boardPoint(point);
    return links.flatMap(([a, b, pa, pb, options]) => {
        if (boardId !== a && boardId !== b) return [];
        const [to, local, remote] = boardId === a
            ? [b, endpoint(a, b, pa), endpoint(b, a, pb)]
            : [a, endpoint(b, a, pb), endpoint(a, b, pa)];
        return [{ from: boardId, to, ...local, exit: { ...remote }, locked: false,
            ...(options?.arrival && { arrival: options.arrival }) }];
    });
}
function ecologyPortalAnchors(boardId, links) {
    return links.flatMap(([a,b,pa,pb,options]) => {
        if (boardId !== a && boardId !== b) return [];
        const pair = options?.seedAnchors ?? [pa,pb];
        return [boardPoint(pair[boardId === a ? 0 : 1])];
    });
}
function zoneBounds(id) {
    return { id, x: id % Z * C.zoneSize, y: Math.floor(id / Z) * C.zoneSize, w: C.zoneSize, h: C.zoneSize };
}
function zoneCenter(id) {
    const z = zoneBounds(id);
    return { x: z.x + z.w / 2, y: z.y + z.h / 2 };
}
// The PRNG accepts only positive integer bounds. Quantize the sampling inset,
// not the physical collision radius or formation spacing.
function spawnPoint(z, rng, margin) {
    const inset = Math.ceil(margin);
    if (2 * inset >= Math.min(z.w, z.h)) return null;
    return {
        x: int(rng, z.x + inset, z.x + z.w - inset - 1),
        y: int(rng, z.y + inset, z.y + z.h - inset - 1),
    };
}
const away = (p, points, radius) => points.every(q => distance2(p, q) >= radius ** 2);
export function makeBoardTerrain(seed, boardId, boards, links, fixedSites, generation = C.generationVersion) {
    if (!Number.isInteger(boardId) || !boards[boardId]) throw new RangeError('Invalid board ID');
    const route = generation === CAMPAIGN_TERRAIN_GENERATION ? SOLO_ROUTES[boardId] : null;
    const portals = localPortals(boardId, links, generation);
    const ecologyAnchors = route && boardId !== STARTER_ROUTE.board ? portals : ecologyPortalAnchors(boardId, links);
    const entry = ecologyAnchors[0] ?? { x: 2500, y: 2500 };
    const start = { x: clamp(entry.x + ENTRY_OFFSET, ENTRY_OFFSET, C.boardSize - ENTRY_OFFSET), y: entry.y };
    const strongholds = fixedSites.filter(s => s.board === boardId).map(site => ({
        ...site, ...(route ? route.gate : boardPoint([site.x - boards[boardId].x, site.y])),
    }));
    const reserved = [...ecologyAnchors, start];
    const noLandmarks = [...reserved, ...strongholds];
    if (route) {
        noLandmarks.push(...route.mines, ...ROUTE_SETTLEMENTS[boardId]);
        if (route.station) noLandmarks.push(route.station);
        if (boardId === STARTER_ROUTE.board) noLandmarks.push(...portals);
    }
    const fixed = [
        { x: 10000, y: 10000 }, { x: 30000, y: 10000 },
        { x: 10000, y: 30000 }, { x: 30000, y: 30000 },
    ].filter(p => away(p, noLandmarks, C.portalClearance));
    const assets = ['fixedChip', 'resistor', 'spool', 'capBlue', 'capTeal'];
    const scenery = fixed.map((p, i) => ({ ...p, asset: assets[(i + boardId) % assets.length], r: C.landmarkRadius, scale: 1.5 }));
    // Small components are surface decoration, never physical obstacles.
    for (let cy = 0; cy < N; cy++) for (let cx = 0; cx < N; cx++) {
        const id = cy * N + cx;
        const rng = rand(seed, C.terrainGenerationVersion, boardId, 101, id);
        if (rng.nextInt(16) !== 0) continue;
        const p = {
            x: cx * C.simulationChunk + int(rng, C.terrainChunkMargin, C.simulationChunk - C.terrainChunkMargin),
            y: cy * C.simulationChunk + int(rng, C.terrainChunkMargin, C.simulationChunk - C.terrainChunkMargin),
        };
        if (!away(p, noLandmarks, C.portalClearance) || !away(p, fixed, C.simulationChunk)) continue;
        scenery.push({ ...p, asset: assets[rng.nextInt(assets.length)], r: C.landmarkRadius, scale: 1.5 });
    }
    const authored = route
        ? campaignTerrain(boardId, C.boardSize, { start, portals, ecologyAnchors, strongholds }) : null;
    if (authored) {
        // Decorative parts do not overlap the authored collision surfaces.
        for (let i = scenery.length - 1; i >= 0; i--) {
            const p = scenery[i];
            if (authored.walls.some((wall) => distanceToTerrainRect(p, wall) < p.r) ||
                authored.rounds.some((round) => distance2(p, round) < (p.r + round.r) ** 2)) scenery.splice(i, 1);
        }
    }
    scenery.forEach((p, id) => { p.id = id; p.boardId = boardId; });
    const landmarks = authored?.rounds ?? [];
    landmarks.forEach((p, id) => { p.id = id; p.boardId = boardId; });
    const map = {
        width: C.boardSize, height: C.boardSize,
        boards: [{ ...boards[boardId], x: 0, y: 0, w: C.boardSize, h: C.boardSize }],
        bridges: [], landmarks, scenery,
        ...(authored && { terrainWalls: authored.walls, terrainBridges: authored.bridges }),
    };
    return { map, portals, ecologyAnchors, start, strongholds, reserved, noLandmarks, route };
}

function cellSpan(lo, hi, origin) {
    const first = Math.max(0, Math.ceil((lo - origin) / C.pathCell - 0.5));
    const end = Math.min(C.zoneSize / C.pathCell, Math.floor((hi - origin) / C.pathCell - 0.5) + 1);
    return Math.max(0, end - first);
}

function terrainWallCells(zone, walls) {
    return walls.reduce((sum, { x, y, w, h }) => sum +
        cellSpan(x, x + w, zone.x) * cellSpan(y, y + h, zone.y), 0);
}

function terrainCircleCells(zone, circle) {
    let cells = 0;
    const radius = circle.r;
    for (let y = zone.y + C.pathCell / 2; y < zone.y + C.zoneSize; y += C.pathCell) {
        const dy = Math.abs(y - circle.y);
        if (dy > radius) continue;
        const half = Math.sqrt(radius ** 2 - dy ** 2);
        cells += cellSpan(circle.x - half, circle.x + half, zone.x);
    }
    return cells;
}

function findTerrainVillageHome(zone, field, anchors) {
    const offsets = [0.5, 0.3, 0.7];
    for (const ox of offsets) for (const oy of offsets) {
        const p = { x: zone.x + ox * C.zoneSize, y: zone.y + oy * C.zoneSize };
        if (away(p, anchors, C.portalClearance + 1000) && field.pointClear(p.x, p.y, 960)) return p;
    }
    return null;
}

// Distance into the interior determines local wealth. Every portal is a
// second edge, regardless of who entered it or where the armies now stand.
function regionalDepth({ x, y }, portals) {
    const edge = Math.min(x, y, C.boardSize - x, C.boardSize - y);
    const portal = Math.min(...portals.map(p => DMath.hypot(x - p.x, y - p.y)));
    // A portal remains an outer edge a little farther inland than a wall.
    return Math.min(edge, portal * 0.72);
}

// Offset from the jump axis so the deck doesn't cover the vein. Keep the
// deposit on the workers' approach from the first mine.
function landingVein(start, target, field, deposits) {
    const length = DMath.hypot(target.x - start.x, target.y - start.y);
    const dx = (target.x - start.x) / length, dy = (target.y - start.y) / length;
    for (const forward of [1160, 1100, 1020, 950]) {
        for (const side of [180, -180, 250, -250]) {
            const p = {
                x: Math.round(start.x + dx * forward - dy * side),
                y: Math.round(start.y + dy * forward + dx * side),
            };
            if (field.pointClear(p.x, p.y, 25) && away(p, deposits, 150)) return p;
        }
    }
    throw new Error('No clear site for the opening landing vein');
}

export function makeBoardDefinition(
    seed, boardId, boards, links, rosters, fixedSites = [], generationVersion = C.generationVersion,
) {
    const terrain = makeBoardTerrain(seed, boardId, boards, links, fixedSites, generationVersion);
    const { map, route, start, portals, ecologyAnchors, strongholds, reserved, noLandmarks } = terrain;
    const { landmarks } = map;
    const starter = generationVersion >= 2 && boardId === 0;
    const safeZones = new Set(reserved.map(p => EcologyGrid.zone(p.x, p.y)));
    // A seed-defined connected-looking ordering, with required entry zones first.
    const zoneIds = Array.from({ length: Z * Z }, (_, id) => id);
    const anchor = zoneCenter([...safeZones][0]);
    const zoneDistance = zoneIds.map(id => distance2(zoneCenter(id), anchor));
    const order = zoneIds
        .sort((a, b) => Number(safeZones.has(b)) - Number(safeZones.has(a)) ||
            zoneDistance[a] - zoneDistance[b] ||
            statelessRandom(seed ^ boardId, a) - statelessRandom(seed ^ boardId, b) || a - b);
    const tiers = new Array(Z * Z);
    order.forEach((id, i) => { tiers[id] = Math.floor(i / (Z * Z / C.regionalLevels.length)); });
    const zones = Array.from({ length: Z * Z }, (_, id) => ({ ...zoneBounds(id), tier: tiers[id] }));
    const walls = map.terrainWalls ?? [];
    const field = new ObstacleField({
        width: C.boardSize, height: C.boardSize, fixedPoint: 100, circles: landmarks,
        polygons: walls.map(terrainRectPolygon),
    });
    const villageCount = route ? C.routeVillageCount : C.villageCount;
    // Bind authored sites to their actual terrain zones. These are ordinary
    // slots for generation, sleeping, loot and respawning, not extra villages.
    const sites = route ? ROUTE_SETTLEMENTS[boardId] : [];
    const vacancies = villageCount - sites.length;
    const forbiddenZones = new Set([...safeZones, ...strongholds.map(p => EcologyGrid.zone(p.x,p.y))]);
    for (const site of sites) forbiddenZones.add(EcologyGrid.zone(site.x, site.y));
    const safeHomes = map.terrainWalls ? new Map(zones.flatMap((zone) => {
        const home = findTerrainVillageHome(zone, field, noLandmarks);
        return home ? [[zone.id, home]] : [];
    })) : null;
    const eligible = (zone) => !forbiddenZones.has(zone.id) && (!safeHomes || safeHomes.has(zone.id));
    const chosenZones = [];
    for (let tier = 0; tier < 4; tier++) {
        const candidates = shuffle(zones.filter(z => z.tier === tier && eligible(z)), rand(seed, boardId, 303, tier));
        const quota = Math.floor(vacancies / 4) + Number(tier < vacancies % 4);
        chosenZones.push(...candidates.slice(0, quota));
    }
    const remaining = shuffle(zones.filter(z => !chosenZones.includes(z) && eligible(z)), rand(seed, boardId, 304));
    while (chosenZones.length < vacancies && remaining.length) chosenZones.push(remaining.shift());
    if (chosenZones.length !== vacancies) throw new Error('Not enough open terrain for campaign villages');
    const villages = chosenZones.map((z, id) => {
        const rng = rand(seed, boardId, 305, id);
        let home = safeHomes?.get(z.id);
        for (let attempt = 0; !home && attempt < C.attempts; attempt++) {
            const p = spawnPoint(z, rng, 1400);
            if (away(p, noLandmarks, C.portalClearance + 1000) && field.pointClear(p.x, p.y, 250)) { home = p; break; }
        }
        if (!home) {
            const p = zoneCenter(z.id);
            if (!away(p, noLandmarks, C.portalClearance + 1000) || !field.pointClear(p.x, p.y, 250))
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
    const byDepth = villages.map(v => ({ v, depth: regionalDepth(v.home, portals) }))
        .sort((a, b) => a.depth - b.depth || statelessRandom(seed, a.v.id) - statelessRandom(seed, b.v.id));
    byDepth.forEach(({ v }, index) => {
        v.tier = Math.floor(index * C.depositProfiles.length / villageCount);
        v.rank = v.tier === 0 ? 0 : v.tier === C.depositProfiles.length - 1 ? 2 : 1;
    });
    // Give a few existing sites a reproducible specialty, never the starter
    // tier. Respawning a defeated site keeps the target available to late
    // arrivals. The cost and strength ceilings still belong to its rank.
    assignChallengeSites(byDepth, boardId);
    const tierAt = point => {
        const depth = regionalDepth(point, portals);
        const next = byDepth.find(site => site.depth >= depth);
        return next ? next.v.tier : C.depositProfiles.length - 1;
    };
    const deposits = [];
    function addDeposit(p, tier, clusterId = null) {
        const profile = C.depositProfiles[tier];
        deposits.push({ id: deposits.length, x: Math.round(p.x), y: Math.round(p.y), clusterId, max: profile.max, perSecond: profile.perSecond });
    }
    const baseVeins = Math.floor(C.clusteredDeposits / villages.length);
    for (const [index, { v }] of byDepth.entries()) {
        const rng = rand(seed, boardId, 306, v.id);
        // Keep the same vein budget when villages become more numerous.
        const count = baseVeins +
            Number(index >= villages.length - C.clusteredDeposits % villages.length);
        for (let i = 0; i < count; i++) {
            let p;
            for (let attempt = 0; attempt < C.attempts; attempt++) {
                const angle = ((i + rng.nextInt(1000) / 1000) / count) * Math.PI * 2;
                const candidate = { x: v.home.x + DMath.cos(angle) * 800, y: v.home.y + DMath.sin(angle) * 800 };
                if (field.pointClear(candidate.x, candidate.y, 25) && away(candidate, deposits, 150)) { p = candidate; break; }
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
        const home = candidates.find(p => field.pointClear(p.x, p.y, 320) &&
            away(p, deposits, 650) && away(p, villages.map(v => v.home), 2200) &&
            away(p, portals, C.portalClearance) && away(p, strongholds, 2200));
        if (!home) throw new Error('No clear site for the opening village');
        openingVillage = { id: villages.length, zoneId: EcologyGrid.zone(home.x, home.y), home, rank: 0, tier: 0, opening: true };
        villages.push(openingVillage);
    }
    const jumpTarget = openingVillage ? openingVillage.home : null;
    let jumpMine;
    const neutralCount = C.freeDeposits - mines.length;
    for (let i = 0; i < neutralCount; i++) {
        if (jumpTarget && i === neutralCount - 1) {
            addDeposit(landingVein(start, jumpTarget, field, deposits), C.depositProfiles.length - 1);
            jumpMine = deposits.at(-1);
            continue;
        }
        const rng = rand(seed, boardId, 307, i);
        let point;
        for (let attempt = 0; attempt < C.attempts; attempt++) {
            const anchor = reserved[i];
            let p;
            if (route && starter && anchor === start) {
                p = STARTER_ROUTE.mine;
            } else if (starter && anchor === start) {
                const angle = rng.nextInt(360) * Math.PI / 180;
                const radius = int(rng, ...C.starter.depositDistance);
                p = { x: start.x + DMath.cos(angle) * radius, y: start.y + DMath.sin(angle) * radius };
            } else p = anchor ? {
                x: clamp(anchor.x + int(rng, -600, 600), 100, C.boardSize - 100),
                y: clamp(anchor.y + int(rng, -600, 600), 100, C.boardSize - 100),
            } : spawnPoint(zoneBounds(rng.nextInt(Z * Z)), rng, 100);
            if (route && starter && anchor !== start && distance2(p, start) < C.starter.depositDistance[1] ** 2) continue;
            if (field.pointClear(p.x, p.y, 25) && away(p, deposits, 150)) { point = p; break; }
        }
        if (!point && safeHomes) point = [...safeHomes.values()].find(
            (p) => away(p, deposits, 150) && field.pointClear(p.x, p.y, 25),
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
        for (const [a, b] of [[start, gate], [start, surveyMine], [surveyMine, gate]]) {
            protectedSites.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        }
        const mine = deposits.reduce((a, b) => distance2(a, start) <= distance2(b, start) ? a : b);
        mine.max = Math.max(mine.max, STARTER_ROUTE.mineParts);
    }
    const habitats = placeHabitats(seed, boardId, {
        field, start, starter, portals, reserved: protectedSites, strongholds, villages, deposits,
    });
    return {
        boardId, seed: seed >>> 0, generationVersion, starter, start, portals, reserved: protectedSites,
        landing, jumpTarget, jumpMine, station: route?.station,
        zones, habitats, villages, deposits, strongholds, ecologyAnchors,
        map,
        guardedSites: [...strongholds, ...villages.map(v => v.home)],
    };
}

// Fixed giant homes. Placement is seed-deterministic and keeps habitats off
// villages, portals, deposits and the opening route so the map reads as
// villages plus landmarks, never a pack hiding on a resource.
function placeHabitats(seed, boardId, { field, start, starter, portals, reserved, strongholds, villages, deposits }) {
    const species = GIANT_HABITATS[boardId];
    const level = GIANT_BOARD_LEVEL[boardId];
    const homes = [];
    const villageHomes = villages.map(v => v.home);
    for (const [index, giant] of species.entries()) {
        const radius = GIANTS[giant].radius * UnitGrowth.size(level);
        const rng = rand(seed, boardId, 601, index);
        let best = null;
        for (const [separation, villageClearance] of [
            [C.habitat.separation, C.habitat.villageClearance],
            [5500, 2000], [4000, 1500], [0, 1200],
        ]) {
            for (let attempt = 0; attempt < 600 && !best; attempt++) {
                const p = {
                    x: int(rng, 1600, C.boardSize - 1600),
                    y: int(rng, 1600, C.boardSize - 1600),
                };
                const zone = zoneBounds(EcologyGrid.zone(p.x, p.y));
                if (p.x < zone.x + 700 || p.x > zone.x + zone.w - 700 ||
                    p.y < zone.y + 700 || p.y > zone.y + zone.h - 700) continue;
                if (!field.pointClear(p.x, p.y, radius + 90)) continue;
                if (!away(p, reserved, C.portalClearance + radius)) continue;
                if (!away(p, portals, C.portalClearance + radius)) continue;
                if (!away(p, strongholds, C.habitat.villageClearance)) continue;
                if (!away(p, villageHomes, villageClearance)) continue;
                if (!away(p, deposits, C.habitat.depositClearance)) continue;
                if (!away(p, homes, separation)) continue;
                if (starter && distance2(p, start) < C.habitat.startClearance ** 2) continue;
                // The first board's weakest giant stays a reachable first hunt.
                if (starter && index === 0 && distance2(p, start) > 9000 ** 2) continue;
                best = p;
            }
            if (best) break;
        }
        if (!best) throw new Error('No clear habitat for giant ' + giant);
        homes.push(best);
    }
    return species.map((giant, id) => ({
        id, zoneId: EcologyGrid.zone(homes[id].x, homes[id].y), giant, level, home: homes[id],
    }));
}

export class WorldPressure {
static loot(level, base = C.baseLoot) {return Math.round(base * UnitGrowth.power(level));}
static interval(ms, survivalMs) {
    const { fullAtMs, maxRate } = C.villagePressure;
    const progress = clamp(survivalMs / fullAtMs, 0, 1);
    return Math.round(ms * (1 - progress * (1 - 1 / maxRate)));
}
static villageRange(survivalMs) {return C.villageRespawnMs.map(ms => WorldPressure.interval(ms, survivalMs));}
}

export class EcologyGrid {
static zone(x, y) {return clamp(Math.floor(y / C.zoneSize), 0, Z - 1) * Z +
    clamp(Math.floor(x / C.zoneSize), 0, Z - 1);}
static chunk(x, y) {return clamp(Math.floor(y / C.simulationChunk), 0, N - 1) * N +
    clamp(Math.floor(x / C.simulationChunk), 0, N - 1);}
static active(points, radius = C.activeRadius) {
    const result = new Set();
    const footprints = new Set();
    for (const p of points) {
        const minX = clamp(Math.floor((p.x - radius) / C.simulationChunk), 0, N - 1);
        const maxX = clamp(Math.floor((p.x + radius) / C.simulationChunk), 0, N - 1);
        const minY = clamp(Math.floor((p.y - radius) / C.simulationChunk), 0, N - 1);
        const maxY = clamp(Math.floor((p.y + radius) / C.simulationChunk), 0, N - 1);
        // Units occupying the same chunk footprint reveal exactly the same cells.
        const footprint = ((minY * N + maxY) * N + minX) * N + maxX;
        if (footprints.has(footprint)) continue;
        footprints.add(footprint);
        for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) result.add(y * N + x);
    }
    return result;
}
// This index contains active units; sleeping residents are looked up from their own chunk buckets.
static placement(active, cellSize = 80) {
    const grid = new UniformGrid({ width: C.boardSize, height: C.boardSize, cellSize, outside: 'clamp', track: 'identity' });
    for (const u of active) grid.insert(u, u.x, u.y);
    return grid;
}
// Sight and activity use the same chunk bounds. The finer fog bitmap is
// only exploration history/terrain detail, not a second activation grid.
static within(key, source, radius = C.activeRadius) {
    const x = (key % N) * C.simulationChunk;
    const y = Math.floor(key / N) * C.simulationChunk;
    return source.x + radius >= x && source.x - radius < x + C.simulationChunk &&
        source.y + radius >= y && source.y - radius < y + C.simulationChunk;
}
static contains(point) {
    return point.x >= 0 && point.x < C.boardSize && point.y >= 0 && point.y < C.boardSize;
}
static withinOrigin(def, unit, point) {
    const z = def.zones[unit.spawnOrigin.zoneId], p = C.pursuit;
    return point.x >= z.x-p && point.x < z.x+z.w+p && point.y >= z.y-p && point.y < z.y+z.h+p;
}
}

export class WorldEcology {
// The persisted ecology is deliberately a DTO: forks and Worker/region receipts carry no owner,
// cache, or methods. Restore and normal creation take exactly the same lookup path.
static #owners = new WeakMap();
#snapshot;
#residentEntries;
#residentBuckets;
constructor(snapshot){this.#snapshot=snapshot}
static for(snapshot){let owner=this.#owners.get(snapshot);if(!owner){owner=new WorldEcology(snapshot);this.#owners.set(snapshot,owner)}return owner}
static initial(definition) {
    return {
        habitats: definition.habitats.map(({ id, zoneId, giant, home }) => ({ id, zoneId, giant, home: { ...home }, generation: 0, entityId: null, attempt: 0, dueMs: 0 })),
        villageSlots: definition.villages.map(v => ({ id: v.id, entityId: null, dueMs: 0, sequence: 0 })),
        sleeping: {},
        dormantVillages: [],
        dormantProjectiles: [],
        discovered: Array(Math.ceil(F * F / 32)).fill(0),
    };
}
habitatDeath(def, origin, entityId, nowMs) {
    const habitat = this.#snapshot.habitats[origin.habitatId];
    if (!habitat || origin.boardId !== def.boardId || origin.zoneId !== habitat.zoneId ||
        origin.generation !== habitat.generation || habitat.entityId !== entityId) return false;
    const rng = rand(def.seed, def.boardId, 604, habitat.id, habitat.generation, entityId & KEY_LIMIT);
    habitat.entityId = null;
    habitat.dueMs = nowMs + int(rng, ...C.habitat.respawnMs);
    habitat.attempt = 0;
    return true;
}
hasDueHabitats(nowMs, eligible = () => true) {return this.#snapshot.habitats.some(h => !h.regionAbsent && h.entityId === null && h.dueMs <= nowMs && eligible(h));}
// One giant per habitat, always the same species. The adapter owns the
// player-exclusion and collision checks; a blocked home retries later
// instead of popping in next to the player.
serviceHabitats(def, nowMs, adapter, eligible = () => true) {
    let created = 0;
    for (const habitat of this.#snapshot.habitats) {
        if (habitat.regionAbsent || habitat.entityId !== null || habitat.dueMs > nowMs || !eligible(habitat)) continue;
        const site = def.habitats[habitat.id];
        const rng = rand(def.seed, def.boardId, 602, habitat.id, habitat.generation + 1, habitat.attempt);
        let placed = null;
        for (let attempt = 0; attempt < C.attempts; attempt++) {
            const point = attempt === 0 ? site.home : {
                x: site.home.x + int(rng, -500, 500),
                y: site.home.y + int(rng, -500, 500),
            };
            if (EcologyGrid.zone(point.x, point.y) !== site.zoneId) continue;
            if (adapter.canPlace(point, site)) { placed = point; break; }
        }
        if (!placed) { habitat.attempt++; habitat.dueMs = nowMs + C.retryMs; continue; }
        habitat.generation++;
        habitat.entityId = adapter.create(site, placed, habitat.generation);
        habitat.attempt = 0;
        habitat.dueMs = 0;
        created++;
    }
    return created;
}
villageDeath(def, slotId, entityId, nowMs, survivalMs = 0) {
    const slot = this.#snapshot.villageSlots[slotId];
    if (!slot || slot.entityId !== entityId) return false;
    slot.entityId = null;
    slot.dueMs = nowMs + int(rand(def.seed, def.boardId, 501, slot.id, slot.sequence), ...WorldPressure.villageRange(survivalMs));
    return true;
}
hasDueVillages(nowMs, eligible = () => true) {return this.#snapshot.villageSlots.some(s => !s.regionAbsent && s.entityId === null && s.dueMs <= nowMs && eligible(s));}
serviceVillages(def, nowMs, adapter, eligible = () => true) {
    for (const slot of this.#snapshot.villageSlots) {
        if (slot.regionAbsent || slot.entityId !== null || slot.dueMs > nowMs || !eligible(slot)) continue;
        const site = def.villages[slot.id], z = def.zones[site.zoneId];
        const rng = rand(def.seed, def.boardId, 502, slot.id, slot.sequence, slot.dueMs);
        const profile = SettlementProfile.forSite(def.boardId, site, def.seed);
        if (site.specialty) profile.specialty = site.specialty;
        let p;
        for (let i = 0; i < C.attempts; i++) {
            const point = i === 0 ? site.home : { x: site.home.x + int(rng, -400, 400), y: site.home.y + int(rng, -400, 400) };
            if (adapter.canPlace(point, profile, z)) { p = point; break; }
        }
        if (!p) { slot.dueMs = nowMs + C.retryMs; continue; }
        slot.entityId = adapter.create({ ...site, ...p, profile, sequence: slot.sequence });
        slot.sequence++;
        slot.dueMs = 0;
    }
}
putSleeping(unit) {
    const key = EcologyGrid.chunk(unit.x, unit.y);
    (this.#snapshot.sleeping[key] ??= []).push(unit);
}
wakeChunks(chunks, active) {
    for (const key of [...chunks].sort((a,b) => a-b)) {
        const bucket = this.#snapshot.sleeping[key];
        if (!bucket) continue;
        for (const unit of bucket) { delete unit.idleSinceMs; active.push(unit); }
        delete this.#snapshot.sleeping[key];
    }
}
// Dormant resident armies keep ownership and production capacity intact. Their spatial
// buckets are derived only when the immutable list of dormant entries changes.
dormantResidentBuckets() {
    const entries = this.#snapshot.dormantVillages;
    let buckets = this.#residentEntries === entries ? this.#residentBuckets : undefined;
    if (!buckets) {
        buckets = new Map();
        for (const entry of entries) for (const unit of entry.units) {
            const key = EcologyGrid.chunk(unit.x, unit.y);
            let bucket = buckets.get(key);
            if (!bucket) buckets.set(key, bucket = []);
            bucket.push(unit);
        }
        this.#residentEntries = entries; this.#residentBuckets = buckets;
    }
    return buckets;
}
sleepingNear(point, radius) {
    const result = [];
    const residents = this.dormantResidentBuckets();
    for (const key of EcologyGrid.active([point], radius)) {
        const bucket = this.#snapshot.sleeping[key];
        if (bucket) result.push(...bucket);
        const army = residents.get(key);
        if (army) result.push(...army);
    }
    return result;
}
reveal(chunks) {
    const cellsPerChunk = C.simulationChunk / C.fogCell;
    for (const key of chunks) {
        const x = (key % N) * cellsPerChunk;
        const y = Math.floor(key / N) * cellsPerChunk;
        for (let cy = y; cy < y + cellsPerChunk; cy++) {
            for (let cx = x; cx < x + cellsPerChunk; cx++) {
                const bit = cy * F + cx;
                this.#snapshot.discovered[bit >>> 5] = (this.#snapshot.discovered[bit >>> 5] | (1 << (bit & 31))) >>> 0;
            }
        }
    }
}
discoveredAt(x, y) {
    if (x < 0 || x >= C.boardSize || y < 0 || y >= C.boardSize) return false;
    const bit = Math.floor(y / C.fogCell) * F + Math.floor(x / C.fogCell);
    return Boolean(this.#snapshot.discovered[bit >>> 5] & (1 << (bit & 31)));
}
}
