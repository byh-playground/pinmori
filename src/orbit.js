import { hullDistance, localToWorld, villageShape } from './village-footprint.js';

export const ORBIT_CLEARANCE_Z = 15;

const HALF_PI = Math.PI / 2;

// Rounded rectangle parallel to the body, not its bounding circle. Arc length
// gives each orb the same world speed on a long edge and around a corner.
export function orbitLength(base, clearance) {
    const { halfWidth, halfHeight } = villageShape(base);
    return 4 * (halfWidth + halfHeight) + 2 * Math.PI * clearance;
}

export function orbitGeometry(base, clearance, phase, count, out = []) {
    const { halfWidth: w, halfHeight: h } = villageShape(base);
    const r = clearance;
    const corner = HALF_PI * r;
    const half = 2 * (w + h + corner);
    out.length = count;
    for (let i = 0; i < count; i++) {
        let distance = ((phase + i / count) % 1) * (2 * half);
        const sign = distance < half ? 1 : -1;
        if (sign < 0) distance -= half;
        let x, y;
        if (distance < 2 * w) {
            x = distance - w;
            y = -h - r;
        } else if (distance < 2 * w + corner) {
            const angle = (distance - 2 * w) / r;
            x = w + r * Math.sin(angle);
            y = -h - r * Math.cos(angle);
        } else if (distance < half - corner) {
            x = w + r;
            y = distance - 2 * w - corner - h;
        } else {
            const angle = (distance - half + corner) / r;
            x = w + r * Math.cos(angle);
            y = h + r * Math.sin(angle);
        }
        localToWorld(base, x * sign, y * sign, out[i] ??= {});
    }
    return out;
}

// For two separated rectangular decks, at least one of the nearest points is
// a corner. Project both sets of corners so rotations cannot hide a close edge.
function cornerGap(from, to, shape, point) {
    let gap = Infinity;
    for (let i = 0; i < 4; i++) {
        const x = i & 1 ? shape.halfWidth : -shape.halfWidth;
        const y = i & 2 ? shape.halfHeight : -shape.halfHeight;
        gap = Math.min(gap, hullDistance(to, localToWorld(from, x, y, point)));
    }
    return gap;
}

export function orbitGap(base, enemy, range) {
    if (!enemy.isCore) return hullDistance(base, enemy) - enemy.radius;
    const a = villageShape(base), b = villageShape(enemy);
    const reach = Math.hypot(a.halfWidth, a.halfHeight) + Math.hypot(b.halfWidth, b.halfHeight) + range;
    if ((base.x - enemy.x) ** 2 + (base.y - enemy.y) ** 2 > reach ** 2) return Infinity;
    const point = {};
    return Math.min(cornerGap(base, enemy, a, point), cornerGap(enemy, base, b, point));
}
