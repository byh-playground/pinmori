import { hullMotionClear, hullSeparation, interpolateVillageMotion } from './village-footprint.js';
import { VillageJump } from './village-jump.js';

const at = (base, next, t) => ({ ...base, ...interpolateVillageMotion(base, next, t) });
const EPSILON = 1e-8;

function roots(a, b, c) {
    if (Math.abs(a) < EPSILON) return Math.abs(b) < EPSILON ? [] : [-c / b];
    const d = b * b - 4 * a * c;
    if (d < 0) return [];
    const root = Math.sqrt(d);
    return [(-b - root) / (2 * a), (-b + root) / (2 * a)];
}

export class VillageCollision {
    // Split into intervals where the vertical hulls actually overlap. Between
    // takeoff/landing each relative height is quadratic, including two movers.
    static heightWindows(a, b, start, dt) {
        if (!a.jump && !b.jump) return [[0, 1]];
        const lower = -VillageJump.deckHeight(a), upper = VillageJump.deckHeight(b);
        const boundaries = [0, 1];
        for (const { jump } of [a, b]) {
            if (!jump) continue;
            for (const time of [jump.startedMs, jump.startedMs + VillageJump.duration(jump)]) {
                const t = (time - start) / dt;
                if (t > 0 && t < 1) boundaries.push(t);
            }
        }
        boundaries.sort((x, y) => x - y);
        const relative = (t) => VillageJump.lift(a, start + dt * t) - VillageJump.lift(b, start + dt * t);
        const windows = [];
        for (let i = 1; i < boundaries.length; i++) {
            const from = boundaries[i - 1], to = boundaries[i];
            if (to - from < EPSILON) continue;
            const c = relative(from), end = relative(to);
            const k = 2 * (end + c - 2 * relative((from + to) / 2));
            const m = end - c - k;
            const cuts = [0, 1, ...roots(k, m, c - lower), ...roots(k, m, c - upper)]
                .filter(t => t >= 0 && t <= 1).sort((x, y) => x - y);
            for (let j = 1; j < cuts.length; j++) {
                const lo = cuts[j - 1], hi = cuts[j], mid = (lo + hi) / 2;
                if (hi - lo < EPSILON) continue;
                const height = (k * mid + m) * mid + c;
                if (height > lower && height < upper)
                    windows.push([from + lo * (to - from), from + hi * (to - from)]);
            }
        }
        return windows;
    }

    static firstContact(a, na, b, nb, windows) {
        for (const [start, end] of windows) {
            const p = at(a, na, start), q = at(b, nb, start);
            const overlap = hullSeparation(p, q);
            if (overlap) return { t: start, overlap };
            if (hullMotionClear(p, at(a, na, end), q, at(b, nb, end))) continue;
            let low = start, high = end;
            for (let i = 0; i < 12; i++) {
                const mid = (low + high) / 2;
                if (hullMotionClear(p, at(a, na, mid), q, at(b, nb, mid))) low = mid;
                else high = mid;
            }
            const contact = hullSeparation(at(a, na, high), at(b, nb, high));
            return { t: low, normal: contact };
        }
        return null;
    }
}
