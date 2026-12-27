// Render-only PCB surface detail. Never added to the authoritative map landmarks,
// physics, spawn planner, snapshots or active simulation sources.
import { statelessRandom } from '@gamekit/deterministic';
import { OPEN_WORLD } from '@game/world-ecology';

export const BOARD_ART = Object.freeze([
    {
        parts: ['resistor', 'ledGreen', 'capTeal', 'fixedChip', 'resistor'],
        mask: [27, 115, 89],
        metal: [250, 177, 64],
        motif: 'branch',
    },
    {
        parts: ['fixedChip', 'fixedChip', 'resistor', 'ledGreen', 'spool'],
        mask: [22, 100, 119],
        metal: [218, 214, 143],
        motif: 'pins',
    },
    {
        parts: ['fixedChip', 'resistor', 'ledAmber', 'fixedChip', 'capPink'],
        mask: [132, 96, 34],
        metal: [253, 200, 79],
        motif: 'pins',
    },
    {
        parts: ['resistor', 'spool', 'resistor', 'ledAmber', 'fixedChip'],
        mask: [133, 69, 40],
        metal: [255, 164, 83],
        motif: 'bus',
    },
    {
        parts: ['capBlue', 'capTeal', 'capPink', 'spool', 'ledPink'],
        mask: [52, 83, 134],
        metal: [155, 199, 240],
        motif: 'branch',
    },
    {
        parts: ['spool', 'fixedChip', 'capBlue', 'resistor', 'ledAmber'],
        mask: [79, 64, 105],
        metal: [234, 153, 109],
        motif: 'bus',
    },
]);

const SIZE = OPEN_WORLD.simulationChunk;
const DETAIL_CELL = SIZE / 4;
const COLS = OPEN_WORLD.boardSize / SIZE;
// Only chunks touching the current view are generated; bounded cache avoids
// accumulating the entire explored board in renderer memory.
export class SurfaceDetails {
    #seed;
    #boardId;
    #exclusions;
    #reserved;
    #clearings;
    #cache;
    #visibleBounds;
    #visibleItems;
    static #keyOf(x, y) {
        return y * COLS + x;
    }
    static #distance2(a, b) {
        return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
    }

    // Thin passive parts along the approach to the opening village and around
    // fixed encounters. Blend the density at the edges without tracking actors,
    // so a given part never disappears as a unit or the camera moves past it.
    static #clearing(a, b, core, edge) {
        return {
            a,
            b,
            core,
            edge,
            left: Math.min(a.x, b.x) - edge,
            right: Math.max(a.x, b.x) + edge,
            top: Math.min(a.y, b.y) - edge,
            bottom: Math.max(a.y, b.y) + edge,
        };
    }

    static clearingsFor(definition) {
        const { start, jumpTarget, guardedSites } = definition;
        const clearings = [SurfaceDetails.#clearing(start, start, 390, 660)];
        if (jumpTarget) {
            clearings.push(SurfaceDetails.#clearing(start, jumpTarget, 275, 510));
            clearings.push(SurfaceDetails.#clearing(jumpTarget, jumpTarget, 360, 610));
        }
        for (const site of guardedSites) clearings.push(SurfaceDetails.#clearing(site, site, 420, 740));
        return clearings;
    }

    static #clearingStrength(point, areas) {
        let strength = 0;
        for (const { a, b, core, edge, left, right, top, bottom } of areas) {
            if (point.x < left || point.x > right || point.y < top || point.y > bottom) continue;
            const dx = b.x - a.x,
                dy = b.y - a.y;
            const length2 = dx * dx + dy * dy;
            const t = length2 ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2)) : 0;
            const distance = Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
            strength = Math.max(strength, Math.min(1, (edge - distance) / (edge - core)));
        }
        return strength;
    }

    // Pure, stable placement per chunk; a separate random stream leaves world generation intact.
    static chunk(seed, boardId, cx, cy, reserved = [], landmarks = [], clearings = []) {
        if (cx < 0 || cy < 0 || cx >= COLS || cy >= COLS) return [];
        const theme = BOARD_ART[boardId];
        const result = [];
        const areas = clearings.filter(
            ({ left, right, top, bottom }) =>
                left <= (cx + 1) * SIZE && right >= cx * SIZE && top <= (cy + 1) * SIZE && bottom >= cy * SIZE,
        );
        const local = landmarks.filter((p) => {
            // Large capacitor bodies span chunks well beyond their center.
            const margin = Math.max(DETAIL_CELL, (p.r ?? 50) + DETAIL_CELL / 2);
            return (
                p.x >= cx * SIZE - margin &&
                p.x <= (cx + 1) * SIZE + margin &&
                p.y >= cy * SIZE - margin &&
                p.y <= (cy + 1) * SIZE + margin
            );
        });
        for (let y = 0; y < 4; y++)
            for (let x = 0; x < 4; x++) {
                const id = SurfaceDetails.#keyOf(cx, cy) * 16 + y * 4 + x;
                const rng = statelessRandom(statelessRandom(seed, boardId + 700), id);
                if (rng % 4 === 0) continue;
                const p = {
                    x: cx * SIZE + (x + 0.25 + ((rng >>> 8) & 255) / 512) * DETAIL_CELL,
                    y: cy * SIZE + (y + 0.25 + ((rng >>> 16) & 255) / 512) * DETAIL_CELL,
                };
                if (
                    reserved.some((q) => SurfaceDetails.#distance2(p, q) < (q.clearance ?? DETAIL_CELL) ** 2) ||
                    local.some((q) => SurfaceDetails.#distance2(p, q) < ((q.r ?? 50) + DETAIL_CELL / 2) ** 2)
                )
                    continue;
                const strength = SurfaceDetails.#clearingStrength(p, areas);
                if (strength > 0 && statelessRandom(rng, 977) / 0x100000000 < (strength * 4) / 7) continue;
                const variant = statelessRandom(rng, 733);
                result.push({
                    id,
                    ...p,
                    asset: theme.parts[variant % theme.parts.length],
                    scale: 0.8 + (variant % 5) * 0.1,
                });
            }
        return result;
    }

    constructor(seed, boardId, map, reserved, clearings = []) {
        this.#seed = seed;
        this.#boardId = boardId;
        this.#exclusions = [...map.landmarks, ...map.scenery];
        this.#reserved = reserved;
        this.#clearings = clearings;
        this.#cache = new Map();
    }
    #chunk(x, y, key) {
        let chunk = this.#cache.get(key);
        if (!chunk) {
            chunk = SurfaceDetails.chunk(
                this.#seed,
                this.#boardId,
                x,
                y,
                this.#reserved,
                this.#exclusions,
                this.#clearings,
            );
            this.#cache.set(key, chunk);
        }
        return chunk;
    }
    #sameBounds({ loX, loY, hiX, hiY }) {
        const previous = this.#visibleBounds;
        return previous && previous.loX === loX && previous.loY === loY && previous.hiX === hiX && previous.hiY === hiY;
    }
    inBounds(bounds) {
        const { loX, loY, hiX, hiY } = bounds;
        if (this.#sameBounds(bounds)) return this.#visibleItems;
        const result = [];
        const minX = Math.max(0, Math.floor(loX / SIZE)),
            maxX = Math.min(COLS - 1, Math.floor(hiX / SIZE));
        const minY = Math.max(0, Math.floor(loY / SIZE)),
            maxY = Math.min(COLS - 1, Math.floor(hiY / SIZE));
        const keep = new Set();
        for (let y = minY; y <= maxY; y++)
            for (let x = minX; x <= maxX; x++) {
                const key = SurfaceDetails.#keyOf(x, y);
                keep.add(key);
                const chunk = this.#chunk(x, y, key);
                for (const p of chunk) if (p.x >= loX && p.x <= hiX && p.y >= loY && p.y <= hiY) result.push(p);
            }
        for (const key of this.#cache.keys()) if (!keep.has(key)) this.#cache.delete(key);
        this.#visibleBounds = { loX, loY, hiX, hiY };
        this.#visibleItems = result;
        return result;
    }
}
