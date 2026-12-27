import { deterministicMath as DMath } from './simulation-sdk.js';
import { PORTAL, SOLO_ROUTES } from './content.js';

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
const FORKS = ['ledge', 'memory', 'chip', 'cut', 'capacitor', 'fin'];
const PORTAL_CLEARANCE = 1800;
// Keep enough room for both a fully rotated deck and a displaced landing.
const FORK_INSET = PORTAL.landingOffset;
const FORK_SIZE = 520;
const BRIDGES = [[372, 145, 439, 218], [372, 308, 439, 384]];
export const CAMPAIGN_TERRAIN_GENERATION = 11;

// Authored locations leave the guide, mines and portals clear. Their
// resource tier and initial strength follow the same rule as wild sites.
export const ROUTE_SETTLEMENTS = [
    [
        [15500, 5750], [17000, 13000], [9250, 5500], [11500, 14000], [19500, 5500],
    ],
    [
        [29000, 19500], [19500, 23500], [10500, 22000], [24500, 23000], [14500, 23500],
        [31500, 17000], [24500, 17000], [32000, 22000], [17300, 14300], [17000, 27000],
    ],
    [
        [18500, 33500], [24500, 33000], [13500, 33000], [21500, 33500], [30500, 29500],
        [13000, 27000], [25500, 29000], [16500, 35500], [10500, 25500],
    ],
    [
        [27500, 33000], [19000, 32500], [13000, 27000], [24500, 28500], [14000, 34500],
        [34000, 30500], [15500, 24500], [31500, 28500], [21500, 27500], [11000, 34000],
    ],
    [
        [17500, 20500], [26500, 23500], [12000, 20500], [23000, 23000], [15500, 14000],
        [17500, 27000], [34500, 20500], [24500, 18000], [14500, 22000], [8000, 17500],
        [22500, 29000], [32500, 27500],
    ],
    [
        [20500, 5500], [12500, 10500], [15500, 11500], [15500, 1500], [26500, 9000],
        [13000, 4500], [23500, 13000], [18500, 3000],
    ],
].map(points => points.map(([x, y]) => ({ x, y })));

export class AuthoredTerrain {
    static polygon({ x, y, w, h }) { return {
        points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }],
    }; }
    static #point(x, y, size) {
        return {
            x: Math.round((x - FRAME.x) * size / FRAME.width),
            y: Math.round((y - FRAME.y) * size / FRAME.height),
        };
    }
    static #rect(kind, x, y, right, bottom, size) {
        const a = AuthoredTerrain.#point(x, y, size), b = AuthoredTerrain.#point(right, bottom, size);
        return { ...a, w: b.x - a.x, h: b.y - a.y, terrainKind: kind };
    }
    static distance(p, rect) {
        return DMath.hypot(
            Math.max(0, rect.x - p.x, p.x - rect.x - rect.w),
            Math.max(0, rect.y - p.y, p.y - rect.y - rect.h),
        );
    }
    static #clear(obstacle, anchors) {
        return anchors.every(({ p, radius }) => (
            obstacle.r
                ? DMath.hypot(p.x - obstacle.x, p.y - obstacle.y) >= radius + obstacle.r
                : AuthoredTerrain.distance(p, obstacle) >= radius
        ));
    }

    static build(board, size, { start, portals, ecologyAnchors, strongholds }) {
        // The existing landing search/actual OBB still validates every placement.
        const anchors = [
            { p: start, radius: 450 },
            ...portals.map((p) => ({ p, radius: PORTAL_CLEARANCE })),
            ...ecologyAnchors.map((p) => ({ p, radius: 500 })),
            ...strongholds.map((p) => ({ p, radius: 1400 })),
        ];
        const walls = WALLS[board].map((args) => AuthoredTerrain.#rect(...args, size));
        const rounds = board === 4 ? CAPACITORS.map(([x, y, r]) => ({
            ...AuthoredTerrain.#point(x, y, size), r, terrainKind: 'capacitor',
        })) : [];
        const kind = FORKS[board];
        const solids = walls.filter((wall) => AuthoredTerrain.#clear(wall, anchors));
        const cylinders = rounds.filter((round) => AuthoredTerrain.#clear(round, anchors));
        // Keep the main board clear of the landing. Only these local islands
        // split the approach, with two sides open around each real collision.
        for (const portal of portals) {
            const part = { terrainKind: kind, returnTo: portal.to };
            if (portal.arrival === 'distributed') {
                // Keep all four spawn points and the east-west starter lane clear.
                const side = FORK_SIZE / 2;
                for (const sign of [-1, 1]) {
                    const corner = sign * (FORK_INSET + side / 2) - side / 2;
                    solids.push({ ...part, x: portal.x + corner, y: portal.y + corner, w: side, h: side });
                }
                continue;
            }
            const half = FORK_SIZE / 2;
            // Put the island behind the exit, away from the route to the gate.
            const gate = SOLO_ROUTES[board].gate;
            const x = portal.x + Math.sign(portal.x - gate.x) * (FORK_INSET + half);
            const y = portal.y + Math.sign(portal.y - gate.y) * (FORK_INSET + half);
            if (kind === 'capacitor') cylinders.push({ ...part, x, y, r: half });
            else solids.push({ ...part, x: x - half, y: y - half, w: FORK_SIZE, h: FORK_SIZE });
        }
        return {
            walls: solids,
            rounds: cylinders,
            bridges: board === 3 ? BRIDGES.map((box) => AuthoredTerrain.#rect('bridge', ...box, size)) : [],
        };
    }
}
