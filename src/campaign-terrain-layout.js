import { deterministicMath as DMath } from './simulation-sdk.js';
import { SOLO_ROUTES, STARTER_ROUTE, ENTRY_OFFSET, boardPoint } from './content.js';
import {
    CAMPAIGN_TERRAIN_GENERATION,
    campaignTerrain,
    distanceToTerrainRect,
    ROUTE_SETTLEMENTS,
} from './campaign-terrain.js';
import { OPEN_WORLD as C } from './ecology-settings.js';
import { EcologySampling, EcologyGrid } from './ecology-grid.js';
const Z = C.boardSize / C.zoneSize,
    N = C.boardSize / C.simulationChunk;
export class CampaignTerrainLayout {
    static portals(boardId, links, generation) {
        const endpoint =
            generation === CAMPAIGN_TERRAIN_GENERATION
                ? (from, to) => SOLO_ROUTES[from].portals[to]
                : (from, to, point) => boardPoint(point);
        return links.flatMap(([a, b, pa, pb, options]) => {
            if (boardId !== a && boardId !== b) return [];
            const [to, local, remote] =
                boardId === a
                    ? [b, endpoint(a, b, pa), endpoint(b, a, pb)]
                    : [a, endpoint(b, a, pb), endpoint(a, b, pa)];
            return [
                {
                    from: boardId,
                    to,
                    ...local,
                    exit: { ...remote },
                    locked: false,
                    ...(options?.arrival && { arrival: options.arrival }),
                },
            ];
        });
    }
    static portalAnchors(boardId, links) {
        return links.flatMap(([a, b, pa, pb, options]) => {
            if (boardId !== a && boardId !== b) return [];
            const pair = options?.seedAnchors ?? [pa, pb];
            return [boardPoint(pair[boardId === a ? 0 : 1])];
        });
    }
    // The PRNG accepts only positive integer bounds. Quantize the sampling inset,
    // not the physical collision radius or formation spacing.
    static spawnPoint(z, rng, margin) {
        const inset = Math.ceil(margin);
        if (2 * inset >= Math.min(z.w, z.h)) return null;
        return {
            x: EcologySampling.integer(rng, z.x + inset, z.x + z.w - inset - 1),
            y: EcologySampling.integer(rng, z.y + inset, z.y + z.h - inset - 1),
        };
    }
    static terrain(seed, boardId, boards, links, fixedSites, generation = C.generationVersion) {
        if (!Number.isInteger(boardId) || !boards[boardId]) throw new RangeError('Invalid board ID');
        const route = generation === CAMPAIGN_TERRAIN_GENERATION ? SOLO_ROUTES[boardId] : null;
        const portals = CampaignTerrainLayout.portals(boardId, links, generation);
        const ecologyAnchors =
            route && boardId !== STARTER_ROUTE.board ? portals : CampaignTerrainLayout.portalAnchors(boardId, links);
        const entry = ecologyAnchors[0] ?? { x: 2500, y: 2500 };
        const start = {
            x: EcologyGrid.clamp(entry.x + ENTRY_OFFSET, ENTRY_OFFSET, C.boardSize - ENTRY_OFFSET),
            y: entry.y,
        };
        const strongholds = fixedSites
            .filter((s) => s.board === boardId)
            .map((site) => ({
                ...site,
                ...(route ? route.gate : boardPoint([site.x - boards[boardId].x, site.y])),
            }));
        const reserved = [...ecologyAnchors, start];
        const noLandmarks = [...reserved, ...strongholds];
        if (route) {
            noLandmarks.push(...route.mines, ...ROUTE_SETTLEMENTS[boardId]);
            if (route.station) noLandmarks.push(route.station);
            if (boardId === STARTER_ROUTE.board) noLandmarks.push(...portals);
        }
        const fixed = [
            { x: 10000, y: 10000 },
            { x: 30000, y: 10000 },
            { x: 10000, y: 30000 },
            { x: 30000, y: 30000 },
        ].filter((p) => EcologyGrid.clearOf(p, noLandmarks, C.portalClearance));
        const assets = ['fixedChip', 'resistor', 'spool', 'capBlue', 'capTeal'];
        const scenery = fixed.map((p, i) => ({
            ...p,
            asset: assets[(i + boardId) % assets.length],
            r: C.landmarkRadius,
            scale: 1.5,
        }));
        // Small components are surface decoration, never physical obstacles.
        for (let cy = 0; cy < N; cy++)
            for (let cx = 0; cx < N; cx++) {
                const id = cy * N + cx;
                const rng = EcologySampling.sequence(seed, C.terrainGenerationVersion, boardId, 101, id);
                if (rng.nextInt(16) !== 0) continue;
                const p = {
                    x:
                        cx * C.simulationChunk +
                        EcologySampling.integer(rng, C.terrainChunkMargin, C.simulationChunk - C.terrainChunkMargin),
                    y:
                        cy * C.simulationChunk +
                        EcologySampling.integer(rng, C.terrainChunkMargin, C.simulationChunk - C.terrainChunkMargin),
                };
                if (
                    !EcologyGrid.clearOf(p, noLandmarks, C.portalClearance) ||
                    !EcologyGrid.clearOf(p, fixed, C.simulationChunk)
                )
                    continue;
                scenery.push({ ...p, asset: assets[rng.nextInt(assets.length)], r: C.landmarkRadius, scale: 1.5 });
            }
        const authored = route
            ? campaignTerrain(boardId, C.boardSize, { start, portals, ecologyAnchors, strongholds })
            : null;
        if (authored) {
            // Decorative parts do not overlap the authored collision surfaces.
            for (let i = scenery.length - 1; i >= 0; i--) {
                const p = scenery[i];
                if (
                    authored.walls.some((wall) => distanceToTerrainRect(p, wall) < p.r) ||
                    authored.rounds.some((round) => EcologyGrid.distanceSquared(p, round) < (p.r + round.r) ** 2)
                )
                    scenery.splice(i, 1);
            }
        }
        scenery.forEach((p, id) => {
            p.id = id;
            p.boardId = boardId;
        });
        const landmarks = authored?.rounds ?? [];
        landmarks.forEach((p, id) => {
            p.id = id;
            p.boardId = boardId;
        });
        const map = {
            width: C.boardSize,
            height: C.boardSize,
            boards: [{ ...boards[boardId], x: 0, y: 0, w: C.boardSize, h: C.boardSize }],
            bridges: [],
            landmarks,
            scenery,
            ...(authored && { terrainWalls: authored.walls, terrainBridges: authored.bridges }),
        };
        return { map, portals, ecologyAnchors, start, strongholds, reserved, noLandmarks, route };
    }
    static cellSpan(lo, hi, origin) {
        const first = Math.max(0, Math.ceil((lo - origin) / C.pathCell - 0.5));
        const end = Math.min(C.zoneSize / C.pathCell, Math.floor((hi - origin) / C.pathCell - 0.5) + 1);
        return Math.max(0, end - first);
    }
    static wallCells(zone, walls) {
        return walls.reduce(
            (sum, { x, y, w, h }) =>
                sum +
                CampaignTerrainLayout.cellSpan(x, x + w, zone.x) * CampaignTerrainLayout.cellSpan(y, y + h, zone.y),
            0,
        );
    }
    static circleCells(zone, circle) {
        let cells = 0;
        const radius = circle.r;
        for (let y = zone.y + C.pathCell / 2; y < zone.y + C.zoneSize; y += C.pathCell) {
            const dy = Math.abs(y - circle.y);
            if (dy > radius) continue;
            const half = Math.sqrt(radius ** 2 - dy ** 2);
            cells += CampaignTerrainLayout.cellSpan(circle.x - half, circle.x + half, zone.x);
        }
        return cells;
    }
    static villageHome(zone, field, anchors) {
        const offsets = [0.5, 0.3, 0.7];
        for (const ox of offsets)
            for (const oy of offsets) {
                const p = { x: zone.x + ox * C.zoneSize, y: zone.y + oy * C.zoneSize };
                if (EcologyGrid.clearOf(p, anchors, C.portalClearance + 1000) && field.pointClear(p.x, p.y, 960))
                    return p;
            }
        return null;
    }
    // Distance into the interior determines local wealth. Every portal is a
    // second edge, regardless of who entered it or where the armies now stand.
    static regionalDepth({ x, y }, portals) {
        const edge = Math.min(x, y, C.boardSize - x, C.boardSize - y);
        const portal = Math.min(...portals.map((p) => DMath.hypot(x - p.x, y - p.y)));
        // A portal remains an outer edge a little farther inland than a wall.
        return Math.min(edge, portal * 0.72);
    }
    // Offset from the jump axis so the deck doesn't cover the vein. Keep the
    // deposit on the workers' approach from the first mine.
    static landingVein(start, target, field, deposits) {
        const length = DMath.hypot(target.x - start.x, target.y - start.y);
        const dx = (target.x - start.x) / length,
            dy = (target.y - start.y) / length;
        for (const forward of [1160, 1100, 1020, 950]) {
            for (const side of [180, -180, 250, -250]) {
                const p = {
                    x: Math.round(start.x + dx * forward - dy * side),
                    y: Math.round(start.y + dy * forward + dx * side),
                };
                if (field.pointClear(p.x, p.y, 25) && EcologyGrid.clearOf(p, deposits, 150)) return p;
            }
        }
        throw new Error('No clear site for the opening landing vein');
    }
}
