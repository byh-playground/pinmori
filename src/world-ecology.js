import { deterministicMath as DMath } from './simulation-sdk.js';
// Campaign ecology is deterministic data, independent of the camera, render rate and combat engine.
// GameKit provides the PRNG, spatial index and actual collision geometry.
import { SeededPRNG, statelessRandom, UniformGrid, ObstacleField } from './simulation-sdk.js';
import { SOLO_ROUTES, STARTER_ROUTE, ENTRY_OFFSET, boardPoint } from './content.js';
import { BOARD_SIZE, ECOLOGY_ZONE_SIZE } from './multiplayer-grid.js';
import { settlementProfile } from './settlement-profile.js';
import { CAMPAIGN_TERRAIN_GENERATION, ROUTE_SETTLEMENTS, campaignTerrain, distanceToTerrainRect, terrainRectPolygon } from './campaign-terrain.js';
import { unitLevelPower } from './unit-growth.js';
import {
    CAMPAIGN_BOSS, encounterLevelMix,
} from './campaign-encounters.js';

export const OPEN_WORLD = Object.freeze({
    generationVersion: 3,
    terrainGenerationVersion: 1,
    schema: 24,
    boardSize: BOARD_SIZE,
    zoneSize: ECOLOGY_ZONE_SIZE,
    patrolsPerVillage: 0.75,
    simulationChunk: 1000,
    pathCell: 40,
    fogCell: 200,
    classWeights: Object.freeze([30, 55, 15]),
    classSize: Object.freeze([[3, 4], [4, 6], [6, 8], [3, 5]]),
    starter: Object.freeze({ classId: 3, groups: 4, levelRange: Object.freeze([1, 1]),
        distance: Object.freeze([1300, 1800]), separation: 500, protectedRadius: 2000,
        depositDistance: Object.freeze([300, 500]), advance: 250, mineClearance: 200,
        patrolClearance: 200 }),
    regionalLevels: Object.freeze([1, 1, 1, 2]),
    elite: Object.freeze({
        boardLevel: Object.freeze([1, 2, 2, 2, 3, 3]),
        bossChance: 0.1,
        guardDistance: 2000,
        depositDistance: 450,
    }),
    respawnMs: Object.freeze([60000, 120000]),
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
    fieldRadius: 12,
    formationSpacing: 28,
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
export const worldLoot = (level, base = C.baseLoot) => Math.round(base * unitLevelPower(level));
export const zoneAt = (x, y) => clamp(Math.floor(y / C.zoneSize), 0, Z - 1) * Z +
    clamp(Math.floor(x / C.zoneSize), 0, Z - 1);
export const chunkAt = (x, y) => clamp(Math.floor(y / C.simulationChunk), 0, N - 1) * N +
    clamp(Math.floor(x / C.simulationChunk), 0, N - 1);

// Largest remainder, stable numeric ID tie. The total and class mix are derived, not hard-coded.
export function apportion(values, total = Math.round(values.reduce((sum, v) => sum + v, 0))) {
    const floors = values.map(Math.floor);
    const rank = values.map((v, i) => ({ i, fraction: v - floors[i] }))
        .sort((a, b) => b.fraction - a.fraction || a.i - b.i);
    const left = total - floors.reduce((sum, v) => sum + v, 0);
    if (left < 0 || left > rank.length) throw new RangeError('Invalid apportionment');
    for (let i = 0; i < left; i++) floors[rank[i].i]++;
    return floors;
}
function allocateGroups(passableCells, total) {
    const area = passableCells.reduce((sum, cells) => sum + cells, 0);
    const counts = apportion(passableCells.map(n => total * n / area), total);
    return { counts, total, classes: apportion(C.classWeights.map(w => total * w / 100), total) };
}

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
function chunkBounds(id) {
    const size = C.simulationChunk;
    return { x: id % N * size, y: Math.floor(id / N) * size, w: size, h: size };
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
const oppositePoint = ({ x, y }) => ({ x: C.boardSize - x, y: C.boardSize - y });

// Assign an ordinary duel slot a fixed chunk before any players explore it.
// Reserve enough space for the largest formation the slot can generate.
function duelGroupOrigin(seed, boardId, group, zone, starts, field) {
    const margin = Math.ceil(Math.sqrt(C.classSize[group.classId][1])) * C.formationSpacing;
    const rng = rand(seed, boardId, 402, group.id, 1, 0);
    const safe = (point) => {
        const chunk = chunkBounds(chunkAt(point.x, point.y));
        return point.x >= chunk.x + margin && point.x < chunk.x + chunk.w - margin &&
            point.y >= chunk.y + margin && point.y < chunk.y + chunk.h - margin &&
            away(point, starts, C.starter.protectedRadius + C.wanderRadius + margin) &&
            field.pointClear(point.x, point.y, margin);
    };
    for (let attempt = 0; attempt < C.attempts; attempt++) {
        const point = spawnPoint(zone, rng, margin);
        if (safe(point)) return point;
    }
    const across = C.zoneSize / C.simulationChunk;
    const count = across ** 2;
    const first = rng.nextInt(count);
    for (let i = 0; i < count; i++) {
        const index = (first + i) % count;
        const point = {
            x: zone.x + (index % across + 0.5) * C.simulationChunk,
            y: zone.y + (Math.floor(index / across) + 0.5) * C.simulationChunk,
        };
        if (safe(point)) return point;
    }
    throw new Error(`No safe duel group origin for board ${boardId}, zone ${zone.id}, group ${group.id}`);
}

// Starter slots are board-local, seeded and bounded; no camera/player-follow spawning.
function starterHomes(seed, boardId, start, portals, strongholds, field, otherStart) {
    const S = C.starter, rng = rand(seed, boardId, 308);
    const margin = Math.ceil(Math.sqrt(C.classSize[S.classId][1])) * C.formationSpacing;
    const angleOffset = rng.nextInt(360) * Math.PI / 180;
    const valid = (p, origin) => {
        const z = zoneBounds(zoneAt(p.x, p.y));
        const distance = Math.sqrt(distance2(p, origin));
        return distance >= S.distance[0] + margin / 2 && distance <= S.distance[1] - margin / 2 &&
            p.x >= z.x + margin && p.x <= z.x + z.w - margin &&
            p.y >= z.y + margin && p.y <= z.y + z.h - margin &&
            away(p, portals, C.portalClearance + margin) && away(p, strongholds, S.protectedRadius) &&
            field.pointClear(p.x, p.y, margin);
    };
    const candidates = [];
    for (const radius of [1500, 1650, 1750, 1400]) for (let i = 0; i < 72; i++) {
        const angle = angleOffset + i * Math.PI / 36;
        const p = { x: Math.round(start.x + DMath.cos(angle) * radius), y: Math.round(start.y + DMath.sin(angle) * radius) };
        if (valid(p, start) && (!otherStart || valid(oppositePoint(p), otherStart))) candidates.push(p);
    }
    const homes = [];
    while (homes.length < S.groups) {
        let best = null, score = -1;
        for (const p of candidates) {
            if (!away(p, homes, S.separation)) continue;
            const distance = homes.length ? Math.min(...homes.map(q => distance2(p, q))) : 0;
            if (distance > score) { best = p; score = distance; }
        }
        if (!best) throw new Error('No safe starter field placement');
        homes.push(best);
    }
    return homes;
}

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

// Give a patrol a first home near a site in its own zone. The normal placement
// solver checks the complete formation against the actual live and sleeping map.
function assignGuardHomes(def, field) {
    const posts = new Map();
    const reserve = (point, distance) => {
        const zoneId = zoneAt(point.x, point.y);
        if (!posts.has(zoneId)) posts.set(zoneId, []);
        posts.get(zoneId).push({ point, distance });
    };
    for (const portal of def.portals) reserve(portal, C.portalClearance + C.exclusion + C.wanderRadius);
    for (const mine of def.deposits)
        if (mine.clusterId == null) reserve(mine, C.elite.depositDistance);
    for (const village of def.villages) reserve(village.home, C.elite.guardDistance);
    for (const group of def.groups) {
        const targets = posts.get(group.zoneId);
        if (!targets?.length || group.starterHome) continue;
        const rng = rand(def.seed, def.boardId, 409, group.id);
        const start = rng.nextInt(360);
        const margin = Math.ceil(Math.sqrt(C.classSize[group.classId][1])) * C.formationSpacing;
        for (let i = 0; i < C.attempts; i++) {
            const { point, distance } = targets[i % targets.length];
            const angle = (start + i * 360 / C.attempts) * Math.PI / 180;
            const p = {
                x: Math.round(point.x + DMath.cos(angle) * distance),
                y: Math.round(point.y + DMath.sin(angle) * distance),
            };
            if (zoneAt(p.x, p.y) !== group.zoneId || !field.pointClear(p.x, p.y, margin) ||
                !away(p, def.reserved, C.portalClearance + margin) || !fieldSpawnAllowed(def, group, p))
                continue;
            group.originHome = p;
            break;
        }
    }
}

// Distance into the interior determines local wealth. Every portal is a
// second edge, regardless of who entered it or where the armies now stand.
function regionalDepth({ x, y }, portals) {
    const edge = Math.min(x, y, C.boardSize - x, C.boardSize - y);
    const portal = Math.min(...portals.map(p => DMath.hypot(x - p.x, y - p.y)));
    // A portal remains an outer edge a little farther inland than a wall.
    return Math.min(edge, portal * 0.72);
}

export function makeBoardDefinition(
    seed, boardId, boards, links, rosters, fixedSites = [], generationVersion = C.generationVersion,
    { terrain = makeBoardTerrain(seed, boardId, boards, links, fixedSites, generationVersion), openings } = {},
) {
    const { map, route } = terrain;
    const { landmarks } = map;
    const starts = openings?.map(({ x, y }) => ({ x, y }));
    const [start, otherStart] = starts ?? [terrain.start];
    const portals = starts ? [] : terrain.portals;
    const ecologyAnchors = starts ? [] : terrain.ecologyAnchors;
    const strongholds = starts
        ? terrain.strongholds.filter((site) => away(site, starts, C.starter.protectedRadius))
        : terrain.strongholds;
    const reserved = starts ?? terrain.reserved;
    const noLandmarks = starts ? [...reserved, ...strongholds] : terrain.noLandmarks;
    const starter = Boolean(starts) || (generationVersion >= 2 && boardId === 0);
    const safeZones = new Set(reserved.map(p => zoneAt(p.x, p.y)));
    // A seed-defined connected-looking ordering, with required entry zones first.
    const zoneIds = Array.from({ length: Z * Z }, (_, id) => id);
    const oppositeZone = (id) => zoneIds.length - 1 - id;
    if (starts) for (const id of [...safeZones]) safeZones.add(oppositeZone(id));
    const anchors = starts ?? [zoneCenter([...safeZones][0])];
    const zoneDistance = zoneIds.map((id) => {
        const center = zoneCenter(id);
        return Math.min(...anchors.map((anchor) => distance2(center, anchor)));
    });
    const tieKey = (id) => starts ? Math.min(id, oppositeZone(id)) : id;
    const order = zoneIds
        .sort((a, b) => Number(safeZones.has(b)) - Number(safeZones.has(a)) ||
            zoneDistance[a] - zoneDistance[b] ||
            statelessRandom(seed ^ boardId, tieKey(a)) - statelessRandom(seed ^ boardId, tieKey(b)) || a - b);
    const tiers = new Array(Z * Z);
    order.forEach((id, i) => { tiers[id] = Math.floor(i / (Z * Z / C.regionalLevels.length)); });
    const pool = rosters[boardId].filter(type => type !== 'worker' && type !== 'repair');
    const zones = Array.from({ length: Z * Z }, (_, id) => ({ ...zoneBounds(id), tier: tiers[id], pool }));
    const walls = map.terrainWalls ?? [];
    const field = new ObstacleField({
        width: C.boardSize, height: C.boardSize, fixedPoint: 100, circles: landmarks,
        polygons: walls.map(terrainRectPolygon),
    });
    const perZone = (C.zoneSize / C.pathCell) ** 2;
    const passableCells = zones.map(zone => perZone - terrainWallCells(zone, walls) -
        landmarks.reduce((count, circle) => count + terrainCircleCells(zone, circle), 0));
    // Opening patrols also count toward the board budget. Keep ICs the
    // majority of encounter sites even on a completely unobstructed board.
    const villageCount = route ? C.routeVillageCount : C.villageCount;
    const openingCount = starter ? C.starter.groups * (otherStart ? 2 : 1) : 0;
    const allocation = allocateGroups(passableCells,
        Math.max(0, Math.round(villageCount * C.patrolsPerVillage) - openingCount));
    zones.forEach((z, id) => { z.target = allocation.counts[id]; z.passableCells = passableCells[id]; });
    const classes = shuffle(allocation.classes.flatMap((n, i) => Array(n).fill(i)), rand(seed, boardId, 202));
    let slot = 0;
    const groups = zones.flatMap(z => Array.from({ length: z.target }, () => ({
        id: slot, zoneId: z.id, classId: classes[slot++],
    })));
    if (starts) for (const group of groups) {
        group.originHome = duelGroupOrigin(seed, boardId, group, zones[group.zoneId], starts, field);
        group.originChunk = chunkAt(group.originHome.x, group.originHome.y);
    }
    const addStarterGroup = (home, opening = {}) => groups.push({
        id: groups.length, zoneId: zoneAt(home.x, home.y), classId: C.starter.classId, starterHome: home, ...opening,
    });
    if (starter) for (const home of starterHomes(seed, boardId, start, ecologyAnchors, strongholds, field, otherStart)) {
        if (otherStart) {
            // Match the opening armies' size and level while keeping separate spawn slots.
            const pairId = groups.length;
            addStarterGroup(home, { starterOrigin: start, pairId });
            addStarterGroup(oppositePoint(home), { starterOrigin: otherStart, pairId, mirrorFormation: true });
        } else addStarterGroup(home);
    }
    // Bind authored sites to their actual terrain zones. These are ordinary
    // slots for generation, sleeping, loot and respawning, not extra villages.
    const sites = route ? ROUTE_SETTLEMENTS[boardId] : [];
    const vacancies = villageCount - sites.length;
    const forbiddenZones = new Set([...safeZones, ...strongholds.map(p => zoneAt(p.x,p.y))]);
    for (const site of sites) forbiddenZones.add(zoneAt(site.x, site.y));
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
        const zoneId = zoneAt(x, y);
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
    for (const { supply } of openings ?? []) addDeposit(supply, 0);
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
    const neutrals = openings ? [] : reserved;
    for (let i = 0; i < C.freeDeposits - mines.length - (openings?.length ?? 0); i++) {
        const rng = rand(seed, boardId, 307, i);
        let point;
        for (let attempt = 0; attempt < C.attempts; attempt++) {
            const anchor = neutrals[i];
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
        // Reserve the triangle between the opening, survey mine and gate for
        // small patrols, keeping elite packs off the tutorial path.
        const { gate, surveyMine } = STARTER_ROUTE;
        protectedSites.push(landing, gate, surveyMine);
        for (const [a, b] of [[start, gate], [start, surveyMine], [surveyMine, gate]]) {
            protectedSites.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        }
        const mine = deposits.reduce((a, b) => distance2(a, start) <= distance2(b, start) ? a : b);
        mine.max = Math.max(mine.max, STARTER_ROUTE.mineParts);
    }
    const definition = {
        boardId, seed: seed >>> 0, generationVersion, starter, start, portals, reserved: protectedSites,
        landing, station: route?.station,
        zones, groups, villages, deposits, allocation, strongholds, ecologyAnchors,
        map, ...(starts && { starts }),
        guardedSites: [...strongholds, ...villages.map(v => v.home)],
    };
    if (!starts) assignGuardHomes(definition, field);
    return definition;
}

export function createEcology(definition) {
    return {
        groups: definition.groups.map(({ id, zoneId, classId }) => ({ id, zoneId, classId, generation: 0, home: null, members: [], attempt: 0, dueMs: 0 })),
        villageSlots: definition.villages.map(v => ({ id: v.id, entityId: null, dueMs: 0, sequence: 0 })),
        sleeping: {},
        dormantVillages: [],
        dormantProjectiles: [],
        discovered: Array(Math.ceil(F * F / 32)).fill(0),
    };
}
// Power affects the next generation's ranks, never the number of patrol members.
// A zone's patrol specializes in one of its board's combat roles.
export function fieldGroupRules(def, group, growthForce = group.growthForce) {
    const z = def.zones[group.zoneId];
    const starter = Boolean(def.groups[group.id].starterHome);
    const size = C.classSize[group.classId];
    if (starter) return { size, levels: C.starter.levelRange, pool: ['melee'], maxBosses: 0 };
    const floor = Math.max(C.elite.boardLevel[def.boardId], C.regionalLevels[z.tier]);
    const mix = growthForce != null ? encounterLevelMix(growthForce, floor) : null;
    const levels = mix ? [mix.lower, mix.upper] : [floor, floor];
    return { size, levels, mix, pool: z.pool, maxBosses: def.starts || def.starter ? 0 : 1 };
}

// Keep the first hunt clear. Two other squads watch the nearest deposit and
// the approach to the survey mine. Only their first formation is staged;
// seed-owned homes, vein stocks and later generations stay unchanged.
export function openingGuards(def, firstId) {
    const guards = new Map();
    if (!def.landing || !def.starter) return guards;
    const { start, groups, deposits } = def;
    const available = groups.filter(g => g.starterHome && g.id !== firstId);
    const [near] = deposits.filter(p => p.clusterId == null && distance2(start, p) >
        C.starter.depositDistance[1] ** 2).sort((a, b) => distance2(a, start) - distance2(b, start));
    const [min, max] = C.starter.distance;
    const margin = C.formationSpacing * 2;
    for (const [site, type] of [[near, 'ranged'], [STARTER_ROUTE.surveyMine, 'shield']]) {
        if (!site || !available.length) continue;
        const distance = Math.sqrt(distance2(site, start));
        const radius = clamp(distance - C.starter.patrolClearance, min + margin, max - margin);
        const point = {
            x: Math.round(start.x + (site.x - start.x) * radius / distance),
            y: Math.round(start.y + (site.y - start.y) * radius / distance),
        };
        available.sort((a, b) => distance2(a.starterHome, point) - distance2(b.starterHome, point));
        const slot = available.shift();
        guards.set(slot.id, { point, type });
    }
    return guards;
}

// Stochastic rounding is deterministic for a generation. The quota is within
// one actor of the ideal and placement retries never reroll it.
function mixedLevels(def, group, generation, count, mix, fallbackLevel) {
    if (!mix || mix.lower === mix.upper) return Array(count).fill(mix?.lower ?? fallbackLevel);
    const rng = rand(def.seed, def.boardId, 406, group.id, generation);
    const expected = count * mix.fraction;
    const upperCount = Math.floor(expected) + Number(rng.nextUint32() / 4294967296 < expected % 1);
    return shuffle(Array.from({ length: count }, (_, i) => i < upperCount ? mix.upper : mix.lower), rng);
}
function generationTemplate(def, group, generation, growthForce) {
    const rng = rand(def.seed, def.boardId, 401, def.groups[group.id].pairId ?? group.id, generation);
    const { size, levels, pool, mix, maxBosses } = fieldGroupRules(def, group, growthForce ?? null);
    const count = int(rng, ...size);
    const primary = pool[rng.nextInt(pool.length)];
    // A specialist leads with a small escort. Fuse carriers and chargers stay together.
    const escort = pool.includes('shield') ? 'shield' : pool.includes('melee') ? 'melee' : primary;
    const escorts = primary === 'charger' || primary === 'bomber' ? 0 : Math.floor(count / 3);
    const types = Array.from({ length: count }, (_, i) => i < count - escorts ? primary : escort);
    const bossCount = maxBosses && rng.nextUint32() / 4294967296 < C.elite.bossChance ? 1 : 0;
    return { levels: mixedLevels(def, group, generation, count, mix, levels[0]), types, bossCount };
}

function fieldFormation(types, bossCount, radiusOf, levels) {
    let bossSpacing = C.formationSpacing * CAMPAIGN_BOSS.scale;
    let escortSpacing = C.formationSpacing;
    if (radiusOf) for (let i = 0; i < types.length; i++) {
        const boss = i < bossCount;
        const space = 2 * radiusOf(types[i], boss, levels[i]) + 1;
        if (boss) bossSpacing = Math.max(bossSpacing, space);
        else escortSpacing = Math.max(escortSpacing, space);
    }
    return { bossCount, bossSpacing, escortSpacing };
}
// Keep returning starter patrols in the original protected annulus.
function starterFormationPoints(home, count, layout, origin) {
    const { bossCount, bossSpacing, escortSpacing } = layout;
    const escorts = count - bossCount;
    const [min, max] = C.starter.distance;
    const edge = 0.01;
    const gap = bossCount && escorts ? (bossSpacing + escortSpacing) / 2 : 0;
    const maxRows = Math.max(1, Math.floor((max - min - gap - 2 * edge) / escortSpacing) + 1);
    const rows = escorts ? Math.min(Math.ceil(Math.sqrt(escorts)), maxRows) : 0;
    const columns = rows ? Math.ceil(escorts / rows) : 0;
    const span = gap + Math.max(0, rows - 1) * escortSpacing;
    const distance = DMath.hypot(home.x - origin.x, home.y - origin.y);
    const start = clamp(distance - span / 2, min + edge, max - span - edge);
    const angle = DMath.atan2(home.y - origin.y, home.x - origin.x);
    const point = (radius, index, width, spacing) => {
        const step = 2 * DMath.asin(Math.min(1, spacing / (2 * radius)));
        const a = angle + (index - (width - 1) / 2) * step;
        return { x: origin.x + radius * DMath.cos(a), y: origin.y + radius * DMath.sin(a) };
    };
    return Array.from({ length: count }, (_, i) => {
        if (i < bossCount) return point(start, i, bossCount, bossSpacing);
        const escort = i - bossCount;
        const row = Math.floor(escort / columns);
        const width = Math.min(columns, escorts - row * columns);
        return point(start + gap + row * escortSpacing, escort % columns, width, escortSpacing);
    });
}
function formationPoints(home, count, mirror = false, layout = null, starterOrigin = null) {
    if (starterOrigin) return starterFormationPoints(home, count, layout, starterOrigin);
    const bossCount = layout?.bossCount ?? 0;
    const escortCount = count - bossCount;
    const escortSpacing = layout?.escortSpacing ?? C.formationSpacing;
    const columns = Math.ceil(Math.sqrt(escortCount)), rows = columns ? Math.ceil(escortCount / columns) : 0;
    const direction = mirror ? -1 : 1;
    const bossSpacing = layout?.bossSpacing ?? 0;
    // Lead with the bosses. The spacing between rows includes both body sizes.
    const leadY = home.y - (rows ? (rows * escortSpacing + bossSpacing) / 2 : 0) * direction;
    return Array.from({ length: count }, (_, i) => {
        if (i < bossCount) return {
            x: home.x + (i - (bossCount - 1) / 2) * bossSpacing * direction,
            y: leadY,
        };
        const escort = i - bossCount;
        return {
            x: home.x + (escort % columns - (columns - 1) / 2) * escortSpacing * direction,
            y: home.y + (Math.floor(escort / columns) - (rows - 1) / 2) * escortSpacing * direction,
        };
    });
}
function planEncounterGroup(def, group, adapter, near, growthForce) {
    const generation = group.generation + 1;
    const { levels, types, bossCount } = generationTemplate(def, group, generation, growthForce);
    const guard = adapter.openingPatrol?.guards?.get(group.id);
    if (guard) types[0] = guard.type;
    const continuous = growthForce != null;
    const z = def.zones[group.zoneId];
    const slot = def.groups[group.id];
    const area = slot.originChunk === undefined ? z : chunkBounds(slot.originChunk);
    const layout = fieldFormation(types, bossCount, adapter.radiusOf, levels);
    const margin = Math.ceil(Math.sqrt(types.length)) * layout.escortSpacing + (bossCount ? layout.bossSpacing : 0);
    const rng = rand(def.seed, def.boardId, 402, group.id, generation, group.attempt);
    const { starterHome, originHome } = slot;
    const firstHome = (continuous ? group.home : starterHome) ??
        (group.generation === 0 || group.attempt > 0 ? originHome : null);
    const starterOrigin = continuous && starterHome ? slot.starterOrigin ?? def.start : null;
    const starterShift = C.starter.separation / 2;
    for (let i = 0; i < (starterHome && !continuous ? 1 : C.attempts); i++) {
        const home = i === 0 && firstHome ? { ...firstHome } : starterHome ? {
            x: starterHome.x + int(rng, -starterShift, starterShift),
            y: starterHome.y + int(rng, -starterShift, starterShift),
        } : spawnPoint(area, rng, margin);
        if (!home) break;
        if (continuous && (!near(home) || !fieldGroupHomeAllowed(def, group, home, true))) continue;
        if (!away(home, starterHome ? def.ecologyAnchors : def.reserved, C.portalClearance + (continuous ? 0 : margin))) continue;
        // Stage only the first patrol ahead of its fixed respawn home. Every
        // formation, including this forward position, uses the same safety checks.
        const front = adapter.openingPatrol?.id === group.id ? adapter.openingPatrol.point : guard?.point;
        for (let center = front ?? home; center; center = center === home ? null : home) {
            const points = formationPoints(center, types.length, slot.mirrorFormation, layout, starterOrigin);
            if (points.every((p, index) => (growthForce == null || near(p)) && fieldSpawnAllowed(def, group, p) &&
                adapter.canPlace(p, types[index], z, group, index < bossCount, levels[index])))
                return { generation, home, levels, types, points, bossCount };
        }
    }
    return null;
}
function fieldSpawnAllowed(def, group, p) {
    // Small starter patrols remain on the approach. Keep elite groups beyond the
    // range of the four possible arrival positions on either side of the gateway.
    if (def.landing && group.classId !== C.starter.classId &&
        distance2(def.landing, p) < (C.portalClearance + C.exclusion) ** 2) return false;
    // Camps and villages are hostile to one another. A guard should not start
    // inside the firing line of the very camp it borders.
    if (!def.starts && group.classId !== C.starter.classId &&
        !away(p, def.guardedSites, C.portalClearance)) return false;
    if (!def.starter) return true;
    if (group.classId === C.starter.classId) {
        const [min, max] = C.starter.distance;
        const d = distance2(p, def.groups[group.id].starterOrigin ?? def.start);
        return d >= min ** 2 && d <= max ** 2;
    }
    return away(p, def.starts ?? [def.start], C.starter.protectedRadius + C.wanderRadius);
}
export function fieldGroupHomeAllowed(def, group, home, pressure = group.growthForce != null) {
    if (!home || !Number.isFinite(home.x) || !Number.isFinite(home.y) ||
        zoneAt(home.x, home.y) !== group.zoneId) return false;
    const starterHome = def.groups[group.id].starterHome;
    if (!starterHome) return true;
    return pressure
        ? distance2(home, starterHome) <= (C.starter.separation / 2) ** 2 && fieldSpawnAllowed(def, group, home)
        : home.x === starterHome.x && home.y === starterHome.y;
}
function planMember(def, group, member, index, adapter, near, formationPoint) {
    const z = def.zones[group.zoneId];
    const slot = def.groups[group.id];
    const area = slot.originChunk === undefined ? z : chunkBounds(slot.originChunk);
    const rng = rand(def.seed, def.boardId, 403, group.id, group.generation, index, member.attempt);
    const starter = Boolean(slot.starterHome);
    const spread = starter ? C.formationSpacing * 2 : 400;
    for (let attempt = 0; attempt < C.attempts; attempt++) {
        const p = attempt === 0 ? formationPoint :
            starter || attempt < C.attempts / 2 ? {
                x: group.home.x + int(rng, -spread, spread), y: group.home.y + int(rng, -spread, spread),
            } : spawnPoint(area, rng, C.fieldRadius);
        if (slot.originChunk !== undefined && chunkAt(p.x, p.y) !== slot.originChunk) continue;
        if ((!member.boss || near?.(p)) && fieldSpawnAllowed(def, group, p) &&
            adapter.canPlace(p, member.type, z, group, member.boss, member.level)) return p;
    }
    return null;
}
const occupied = member => member.entityId !== null;
const nextGroupDue = group => {
    if (!group.members.length || !group.members.some(occupied)) return group.dueMs;
    let due = Infinity;
    for (const member of group.members) if (!occupied(member)) due = Math.min(due, member.dueMs);
    return due;
};
// Only groups with work are scanned. The derived index is rebuilt from serialized deadlines.
const pendingByEcology = new WeakMap();
function pending(ecology) {
    let index = pendingByEcology.get(ecology);
    if (!index) {
        index = new Map();
        for (const group of ecology.groups) {
            if (group.regionAbsent) continue;
            const due = nextGroupDue(group);
            if (Number.isFinite(due)) index.set(group.id, due);
        }
        pendingByEcology.set(ecology, index);
    }
    return index;
}
function refreshPending(ecology, group) {
    const index = pending(ecology), due = nextGroupDue(group);
    if (Number.isFinite(due)) index.set(group.id, due);
    else index.delete(group.id);
}
export function fieldDeath(def, ecology, origin, entityId, nowMs) {
    const group = ecology.groups[origin.groupId];
    const member = group?.members[origin.memberIndex];
    if (!group || origin.boardId !== def.boardId || origin.zoneId !== group.zoneId ||
        origin.generation !== group.generation || member?.entityId !== entityId) return false;
    const rng = rand(def.seed, def.boardId, 404, group.id, group.generation, origin.memberIndex, entityId & KEY_LIMIT);
    member.entityId = null;
    member.dueMs = nowMs + int(rng, ...C.respawnMs);
    member.attempt = 0;
    if (!group.members.some(occupied)) {
        group.dueMs = Math.max(...group.members.map(m => m.dueMs));
        group.attempt = 0;
    }
    refreshPending(ecology, group);
    return true;
}
export function hasDueFields(ecology, nowMs, eligible = () => true) {
    for (const [id, due] of pending(ecology)) if (due <= nowMs && eligible(ecology.groups[id])) return true;
    return false;
}
export function serviceFields(def, ecology, nowMs, adapter, eligible = () => true, encounter = null) {
    const index = pending(ecology);
    const due = [...index].filter(([id, at]) => at <= nowMs && eligible(ecology.groups[id])).map(([id]) => id).sort((a,b) => a-b);
    let created = 0;
    const campaign = def.starts ? null : encounter;
    for (const id of due) {
        const group = ecology.groups[id];
        const origin = memberIndex => ({ boardId: def.boardId, zoneId: group.zoneId, groupId: group.id, generation: group.generation, memberIndex });
        if (!group.members.some(occupied)) {
            // Only a fresh generation changes strength. Individual replacements keep their assigned role.
            const growthForce = campaign && group.home && campaign.near(group.home)
                ? campaign.force : undefined;
            const plan = planEncounterGroup(def, group, adapter, campaign?.near, growthForce);
            if (!plan) { group.attempt++; group.dueMs = nowMs + C.retryMs; refreshPending(ecology, group); continue; }
            group.generation = plan.generation;
            group.home = plan.home;
            group.attempt = 0;
            group.dueMs = 0;
            if (growthForce !== undefined) group.growthForce = growthForce;
            else delete group.growthForce;
            group.members = plan.types.map((type, i) => {
                const boss = i < plan.bossCount;
                return {
                    type,
                    level: plan.levels[i],
                    entityId: adapter.create(type, plan.points[i], group.home, plan.levels[i], origin(i), boss),
                    dueMs: 0,
                    attempt: 0,
                    ...(boss && { boss: true }),
                };
            });
            created += plan.types.length;
        } else {
            let formation;
            for (let i = 0; i < group.members.length; i++) {
                const m = group.members[i];
                if (occupied(m) || m.dueMs > nowMs) continue;
                if (!formation) {
                    const bossCount = group.members[0].boss ? group.members.filter(member => member.boss).length : 0;
                    const layout = fieldFormation(group.members.map(member => member.type), bossCount, adapter.radiusOf, group.members.map(member => member.level));
                    const slot = def.groups[id];
                    const starterOrigin = group.growthForce != null && slot.starterHome
                        ? slot.starterOrigin ?? def.start : null;
                    formation = formationPoints(group.home, group.members.length, slot.mirrorFormation, layout, starterOrigin);
                }
                const p = planMember(def, group, m, i, adapter, campaign?.near, formation[i]);
                if (!p) { m.attempt++; m.dueMs = nowMs + C.retryMs; continue; }
                m.entityId = adapter.create(m.type, p, group.home, m.level, origin(i), m.boss);
                m.dueMs = 0;
                m.attempt = 0;
                created++;
            }
        }
        refreshPending(ecology, group);
    }
    return created;
}
export function survivalWait(ms, survivalMs) {
    const { fullAtMs, maxRate } = C.villagePressure;
    const progress = clamp(survivalMs / fullAtMs, 0, 1);
    return Math.round(ms * (1 - progress * (1 - 1 / maxRate)));
}

export const villageRespawnRange = survivalMs => C.villageRespawnMs.map(ms => survivalWait(ms, survivalMs));

export function villageDeath(def, ecology, slotId, entityId, nowMs, survivalMs = 0) {
    const slot = ecology.villageSlots[slotId];
    if (!slot || slot.entityId !== entityId) return false;
    slot.entityId = null;
    slot.dueMs = nowMs + int(rand(def.seed, def.boardId, 501, slot.id, slot.sequence), ...villageRespawnRange(survivalMs));
    return true;
}
export const hasDueVillages = (ecology, nowMs, eligible = () => true) =>
    ecology.villageSlots.some(s => !s.regionAbsent && s.entityId === null && s.dueMs <= nowMs && eligible(s));
export function serviceVillages(def, ecology, nowMs, adapter, eligible = () => true) {
    for (const slot of ecology.villageSlots) {
        if (slot.regionAbsent || slot.entityId !== null || slot.dueMs > nowMs || !eligible(slot)) continue;
        const site = def.villages[slot.id], z = def.zones[site.zoneId];
        const rng = rand(def.seed, def.boardId, 502, slot.id, slot.sequence, slot.dueMs);
        const profile = settlementProfile(def.boardId, site.rank, site.id, def.seed);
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

export function activeChunks(points, radius = C.activeRadius) {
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
export function putSleeping(ecology, unit) {
    const key = chunkAt(unit.x, unit.y);
    (ecology.sleeping[key] ??= []).push(unit);
}
export function wakeChunks(ecology, chunks, active) {
    for (const key of [...chunks].sort((a,b) => a-b)) {
        const bucket = ecology.sleeping[key];
        if (!bucket) continue;
        for (const unit of bucket) { delete unit.idleSinceMs; active.push(unit); }
        delete ecology.sleeping[key];
    }
}
// Dormant resident armies keep ownership and production capacity intact. Their spatial
// buckets are derived only when the immutable list of dormant entries changes.
const residentBuckets = new WeakMap();
export function dormantResidentBuckets(ecology) {
    const entries = ecology.dormantVillages;
    let buckets = residentBuckets.get(entries);
    if (!buckets) {
        buckets = new Map();
        for (const entry of entries) for (const unit of entry.units) {
            const key = chunkAt(unit.x, unit.y);
            let bucket = buckets.get(key);
            if (!bucket) buckets.set(key, bucket = []);
            bucket.push(unit);
        }
        residentBuckets.set(entries, buckets);
    }
    return buckets;
}
// A placement index uses actual units (including sleepers), not logical group centroids.
export function createPlacementIndex(active, ecology, cellSize = 80) {
    const grid = new UniformGrid({ width: C.boardSize, height: C.boardSize, cellSize, outside: 'clamp', track: 'identity' });
    for (const u of active) grid.insert(u, u.x, u.y);
    return grid;
}
export function sleepingNear(ecology, point, radius) {
    const result = [];
    const residents = dormantResidentBuckets(ecology);
    for (const key of activeChunks([point], radius)) {
        const bucket = ecology.sleeping[key];
        if (bucket) result.push(...bucket);
        const army = residents.get(key);
        if (army) result.push(...army);
    }
    return result;
}
// Sight and activity use the same chunk bounds. The finer fog bitmap is
// only exploration history/terrain detail, not a second activation grid.
export function chunkWithinRadius(key, source, radius = C.activeRadius) {
    const x = (key % N) * C.simulationChunk;
    const y = Math.floor(key / N) * C.simulationChunk;
    return source.x + radius >= x && source.x - radius < x + C.simulationChunk &&
        source.y + radius >= y && source.y - radius < y + C.simulationChunk;
}
export function onBoard(point) {
    return point.x >= 0 && point.x < C.boardSize && point.y >= 0 && point.y < C.boardSize;
}
export function reveal(ecology, chunks) {
    const cellsPerChunk = C.simulationChunk / C.fogCell;
    for (const key of chunks) {
        const x = (key % N) * cellsPerChunk;
        const y = Math.floor(key / N) * cellsPerChunk;
        for (let cy = y; cy < y + cellsPerChunk; cy++) {
            for (let cx = x; cx < x + cellsPerChunk; cx++) {
                const bit = cy * F + cx;
                ecology.discovered[bit >>> 5] = (ecology.discovered[bit >>> 5] | (1 << (bit & 31))) >>> 0;
            }
        }
    }
}
export function discoveredAt(ecology, x, y) {
    if (x < 0 || x >= C.boardSize || y < 0 || y >= C.boardSize) return false;
    const bit = Math.floor(y / C.fogCell) * F + Math.floor(x / C.fogCell);
    return Boolean(ecology.discovered[bit >>> 5] & (1 << (bit & 31)));
}
export function withinOrigin(def, unit, point) {
    const z = def.zones[unit.spawnOrigin.zoneId], p = C.pursuit;
    return point.x >= z.x-p && point.x < z.x+z.w+p && point.y >= z.y-p && point.y < z.y+z.h+p;
}
