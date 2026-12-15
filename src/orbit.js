import { localToWorld, villageShape } from './village-footprint.js';

const HALF_PI = Math.PI / 2;

// Rounded rectangle parallel to the body, not its bounding circle. Arc length
// gives each orb the same world speed on a long edge and around a corner.
export function orbitLength(base, weapon) {
    const { halfWidth, halfHeight } = villageShape(base);
    return 4 * (halfWidth + halfHeight) + 2 * Math.PI * weapon.clearance;
}

export function orbitGeometry(base, weapon, phase, count, out = []) {
    const { halfWidth: w, halfHeight: h } = villageShape(base);
    const r = weapon.clearance;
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
