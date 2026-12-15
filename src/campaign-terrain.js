import { PORTAL } from './content.js';

// The approved terrain sketch uses a shared 720 × 390 board frame in its drawings.
// These authored solids are the source for movement, ecology and rendering.
const FRAME = { x: 40, y: 55, width: 720, height: 390 };
const WALLS = [
    [
        ['cut', 62, 105, 165, 215], ['cut', 68, 312, 234, 417],
        ['cut', 318, 65, 746, 125], ['ledge', 542, 275, 740, 318],
        ['chip', 353, 355, 498, 428],
    ],
    [
        ['memory', 73, 156, 130, 319], ['memory', 249, 85, 307, 195],
        ['memory', 247, 302, 307, 422], ['memory', 388, 139, 446, 219],
        ['memory', 388, 303, 446, 432], ['memory', 688, 153, 738, 225],
        ['memory', 688, 290, 738, 346],
    ],
    [
        ['socket', 315, 165, 513, 325], ['chip', 75, 68, 172, 180],
        ['chip', 73, 330, 195, 425], ['chip', 612, 188, 651, 284],
    ],
    [
        ['cut', 372, 55, 439, 144], ['cut', 372, 218, 439, 308],
        ['cut', 372, 384, 439, 445], ['chip', 553, 73, 730, 110],
    ],
    [
        ['chip', 522, 340, 567, 420],
    ],
    [
        // A continuous wall west of the power core leaves both ends open.
        ['fin', 346, 167, 436, 310],
        ['fin', 430, 69, 521, 91], ['coil', 646, 65, 727, 166],
        ['coil', 615, 331, 737, 411], ['fin', 75, 197, 172, 348],
        ['fin', 254, 203, 303, 278],
    ],
];
const CAPACITORS = [
    [304, 132, 1900], [378, 144, 1450], [304, 360, 2150], [384, 385, 1650],
    [552, 221, 1900], [617, 266, 1630], [629, 379, 1600], [681, 389, 1600],
];
// Each approach splits around a component beyond the portal landing area.
// Direction is keyed by the return destination, independent of link order.
const FORKS = [
    { kind: 'ledge', direction: {} },
    { kind: 'memory', direction: { 2: -1, 3: -1 } },
    { kind: 'chip', direction: { 1: 1, 4: -1 } },
    { kind: 'cut', direction: { 1: 1, 4: -1 } },
    { kind: 'capacitor', direction: { 2: 1, 3: 1, 5: -1 } },
    { kind: 'fin', direction: { 4: 1 } },
];
const PORTAL_CLEARANCE = 1800;
// The nearest corner clears the fully rotated compact village (radius 251).
const FORK_INSET = 220;
const FORK_SIZE = 520;
const BRIDGES = [[372, 145, 439, 218], [372, 308, 439, 384]];
export const CAMPAIGN_TERRAIN_GENERATION = 4;

export const terrainRectPolygon = ({ x, y, w, h }) => ({
    points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }],
});
function onBoard(x, y, size) {
    return {
        x: Math.round((x - FRAME.x) * size / FRAME.width),
        y: Math.round((y - FRAME.y) * size / FRAME.height),
    };
}
function toRect(kind, x, y, right, bottom, size) {
    const a = onBoard(x, y, size), b = onBoard(right, bottom, size);
    return { ...a, w: b.x - a.x, h: b.y - a.y, terrainKind: kind };
}
export function distanceToTerrainRect(p, rect) {
    return Math.hypot(
        Math.max(0, rect.x - p.x, p.x - rect.x - rect.w),
        Math.max(0, rect.y - p.y, p.y - rect.y - rect.h),
    );
}
function protectedFrom(obstacle, anchors) {
    return anchors.every(({ p, radius }) => (
        obstacle.r
            ? Math.hypot(p.x - obstacle.x, p.y - obstacle.y) >= radius + obstacle.r
            : distanceToTerrainRect(p, obstacle) >= radius
    ));
}

export function campaignTerrain(board, size, { start, portals, ecologyAnchors, strongholds }) {
    // The existing landing search/actual OBB still validates every placement.
    const anchors = [
        { p: start, radius: 450 },
        ...portals.map((p) => ({ p, radius: PORTAL_CLEARANCE })),
        ...ecologyAnchors.map((p) => ({ p, radius: 500 })),
        ...strongholds.map((p) => ({ p, radius: 1400 })),
    ];
    const walls = WALLS[board].map((args) => toRect(...args, size));
    const rounds = board === 4 ? CAPACITORS.map(([x, y, r]) => ({
        ...onBoard(x, y, size), r, terrainKind: 'capacitor',
    })) : [];
    const { kind, direction } = FORKS[board];
    const solids = walls.filter((wall) => protectedFrom(wall, anchors));
    const cylinders = rounds.filter((round) => protectedFrom(round, anchors));
    // Keep the main board clear of the landing. Only these local islands
    // split the approach, with two sides open around each real collision.
    for (const portal of portals) {
        const part = { terrainKind: kind, returnTo: portal.to };
        if (portal.arrival === 'distributed') {
            // Four possible landing points share two diagonally opposite islands.
            const side = PORTAL.landingOffset - 2 * FORK_INSET;
            for (const sign of [-1, 1]) {
                const corner = sign * PORTAL.landingOffset / 2 - side / 2;
                solids.push({ ...part, x: portal.x + corner, y: portal.y + corner, w: side, h: side });
            }
            continue;
        }
        const half = FORK_SIZE / 2;
        const offset = direction[portal.to] * (FORK_INSET + half);
        const x = portal.x + offset, y = portal.y - offset;
        if (kind === 'capacitor') cylinders.push({ ...part, x, y, r: half });
        else solids.push({ ...part, x: x - half, y: y - half, w: FORK_SIZE, h: FORK_SIZE });
    }
    return {
        walls: solids,
        rounds: cylinders,
        bridges: board === 3 ? BRIDGES.map((box) => toRect('bridge', ...box, size)) : [],
    };
}
