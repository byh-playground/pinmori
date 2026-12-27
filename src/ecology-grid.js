import { OPEN_WORLD as C } from './ecology-settings.js';
import { UniformGrid, SeededPRNG, statelessRandom } from './simulation-sdk.js';
const Z = C.boardSize / C.zoneSize,
    N = C.boardSize / C.simulationChunk;
export class EcologySampling {
    static sequence(seed, ...keys) {
        return new SeededPRNG(keys.reduce((value, key) => statelessRandom(value, key >>> 0), seed >>> 0));
    }
    static integer(rng, min, max) {
        return min + rng.nextInt(max - min + 1);
    }
    static shuffle(list, rng) {
        for (let i = list.length - 1; i > 0; i--) {
            const j = rng.nextInt(i + 1);
            [list[i], list[j]] = [list[j], list[i]];
        }
        return list;
    }
}
export class EcologyGrid {
    static clamp(value, lo, hi) {
        return Math.max(lo, Math.min(hi, value));
    }
    static distanceSquared(a, b) {
        return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
    }
    static clearOf(p, points, radius) {
        return points.every((q) => EcologyGrid.distanceSquared(p, q) >= radius ** 2);
    }
    static zoneBounds(id) {
        return { id, x: (id % Z) * C.zoneSize, y: Math.floor(id / Z) * C.zoneSize, w: C.zoneSize, h: C.zoneSize };
    }
    static zoneCenter(id) {
        const z = EcologyGrid.zoneBounds(id);
        return { x: z.x + z.w / 2, y: z.y + z.h / 2 };
    }

    static zone(x, y) {
        return (
            EcologyGrid.clamp(Math.floor(y / C.zoneSize), 0, Z - 1) * Z +
            EcologyGrid.clamp(Math.floor(x / C.zoneSize), 0, Z - 1)
        );
    }
    static chunk(x, y) {
        return (
            EcologyGrid.clamp(Math.floor(y / C.simulationChunk), 0, N - 1) * N +
            EcologyGrid.clamp(Math.floor(x / C.simulationChunk), 0, N - 1)
        );
    }
    static active(points, radius = C.activeRadius) {
        const result = new Set();
        const footprints = new Set();
        for (const p of points) {
            const minX = EcologyGrid.clamp(Math.floor((p.x - radius) / C.simulationChunk), 0, N - 1);
            const maxX = EcologyGrid.clamp(Math.floor((p.x + radius) / C.simulationChunk), 0, N - 1);
            const minY = EcologyGrid.clamp(Math.floor((p.y - radius) / C.simulationChunk), 0, N - 1);
            const maxY = EcologyGrid.clamp(Math.floor((p.y + radius) / C.simulationChunk), 0, N - 1);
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
        const grid = new UniformGrid({
            width: C.boardSize,
            height: C.boardSize,
            cellSize,
            outside: 'clamp',
            track: 'identity',
        });
        for (const u of active) grid.insert(u, u.x, u.y);
        return grid;
    }
    // Sight and activity use the same chunk bounds. The finer fog bitmap is
    // only exploration history/terrain detail, not a second activation grid.
    static within(key, source, radius = C.activeRadius) {
        const x = (key % N) * C.simulationChunk;
        const y = Math.floor(key / N) * C.simulationChunk;
        return (
            source.x + radius >= x &&
            source.x - radius < x + C.simulationChunk &&
            source.y + radius >= y &&
            source.y - radius < y + C.simulationChunk
        );
    }
    static contains(point) {
        return point.x >= 0 && point.x < C.boardSize && point.y >= 0 && point.y < C.boardSize;
    }
    static withinOrigin(def, unit, point) {
        const z = def.zones[unit.spawnOrigin.zoneId],
            p = C.pursuit;
        return point.x >= z.x - p && point.x < z.x + z.w + p && point.y >= z.y - p && point.y < z.y + z.h + p;
    }
}
