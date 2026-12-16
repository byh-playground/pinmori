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
const keyOf = (x, y) => y * COLS + x;
const distance2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

// Pure, stable placement per chunk; a separate random stream leaves world generation intact.
export function surfaceDetailChunk(seed, boardId, cx, cy, reserved = [], landmarks = []) {
    if (cx < 0 || cy < 0 || cx >= COLS || cy >= COLS) return [];
    const theme = BOARD_ART[boardId];
    const result = [];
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
            const id = keyOf(cx, cy) * 16 + y * 4 + x;
            const rng = statelessRandom(statelessRandom(seed, boardId + 700), id);
            if (rng % 4 === 0) continue;
            const p = {
                x: cx * SIZE + (x + 0.25 + ((rng >>> 8) & 255) / 512) * DETAIL_CELL,
                y: cy * SIZE + (y + 0.25 + ((rng >>> 16) & 255) / 512) * DETAIL_CELL,
            };
            if (
                reserved.some((q) => distance2(p, q) < (q.clearance ?? DETAIL_CELL) ** 2) ||
                local.some((q) => distance2(p, q) < ((q.r ?? 50) + DETAIL_CELL / 2) ** 2)
            )
                continue;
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

// Only chunks touching the current view are generated; bounded cache avoids
// accumulating the entire explored board in renderer memory.
export class SurfaceDetails {
    constructor(seed, boardId, map, reserved) {
        this.seed = seed;
        this.boardId = boardId;
        this.exclusions = [...map.landmarks, ...map.scenery];
        this.reserved = reserved;
        this.cache = new Map();
    }
    inBounds(bounds) {
        const { loX, loY, hiX, hiY } = bounds;
        const previous = this.visibleBounds;
        if (
            previous &&
            previous.loX === loX &&
            previous.loY === loY &&
            previous.hiX === hiX &&
            previous.hiY === hiY
        )
            return this.visibleItems;
        const result = [];
        const minX = Math.max(0, Math.floor(loX / SIZE)),
            maxX = Math.min(COLS - 1, Math.floor(hiX / SIZE));
        const minY = Math.max(0, Math.floor(loY / SIZE)),
            maxY = Math.min(COLS - 1, Math.floor(hiY / SIZE));
        const keep = new Set();
        for (let y = minY; y <= maxY; y++)
            for (let x = minX; x <= maxX; x++) {
                const key = keyOf(x, y);
                keep.add(key);
                let chunk = this.cache.get(key);
                if (!chunk) {
                    chunk = surfaceDetailChunk(
                        this.seed,
                        this.boardId,
                        x,
                        y,
                        this.reserved,
                        this.exclusions,
                    );
                    this.cache.set(key, chunk);
                }
                for (const p of chunk)
                    if (p.x >= loX && p.x <= hiX && p.y >= loY && p.y <= hiY) result.push(p);
            }
        for (const key of this.cache.keys()) if (!keep.has(key)) this.cache.delete(key);
        this.visibleBounds = { loX, loY, hiX, hiY };
        this.visibleItems = result;
        return result;
    }
}
