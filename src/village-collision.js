import { deterministicMath as DMath } from './simulation-sdk.js';
import { VillageHull, VillageFrame } from './village-footprint.js';
import { VillageJump } from './village-jump.js';

const EPSILON = 1e-8;
const BEVEL = 14; // Combined rounding of the two small deck edges, in world units.
const MAX_SAMPLE_TRAVEL = BEVEL / 3;
const CROWN_DEPTH = 10;

export class VillageCollision {
    static #at(base, next, t) { return { ...base, ...VillageFrame.interpolate(base, next, t) }; }
    static #roots(a, b, c) {
        if (Math.abs(a) < EPSILON) return Math.abs(b) < EPSILON ? [] : [-c / b];
        const d = b * b - 4 * a * c;
        if (d < 0) return [];
        const root = Math.sqrt(d);
        return [(-b - root) / (2 * a), (-b + root) / (2 * a)];
    }
    // Split into intervals where the vertical hulls actually overlap. Between
    // takeoff/landing each relative height is quadratic, including two movers.
    static heightWindows(a, b, start, dt) {
        if (!a.jump && !b.jump) return [[0, 1]];
        const lower = -VillageJump.deckHeight(a), upper = VillageJump.deckHeight(b);
        const boundaries = [0, 1];
        for (const { jump } of [a, b]) {
            if (!jump) continue;
            for (const time of [jump.startedMs, jump.vertical?.atMs ?? jump.startedMs, VillageJump.endAt(jump)]) {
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
            const cuts = [0, 1, ...VillageCollision.#roots(k, m, c - lower), ...VillageCollision.#roots(k, m, c - upper)]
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

    static roundedContact(a, b, nowMs) {
        const overlap = VillageHull.separation(a, b);
        if (!overlap) return null;
        const horizontal = DMath.hypot(overlap.x, overlap.y);
        const z = VillageJump.lift(a, nowMs) - VillageJump.lift(b, nowMs);
        const deck = z > 0 ? VillageJump.deckHeight(b) : VillageJump.deckHeight(a);
        const cx = a.x - b.x, cy = a.y - b.y;
        const offset = DMath.hypot(cx, cy);
        const reach = offset + horizontal;
        const offCenter = offset / reach;
        // The lid has a slight crown. At the very center the force is purely
        // vertical; away from center, its slope lets a stacked body slide off.
        const cap = CROWN_DEPTH * offCenter * offCenter;
        const crown = Math.max(0, Math.min(1, Math.abs(z) / (deck - BEVEL)));
        const vertical = deck - Math.abs(z) - cap * crown;
        if (vertical <= 0) return null;

        // A fillet blends the side plane and the lid plane. Near the rim,
        // contact is delayed until the rounded edge touches, and its normal
        // tilts continuously from vertical to horizontal instead of snapping.
        const dx = BEVEL - horizontal, dz = BEVEL - vertical;
        const outerX = Math.max(dx, 0), outerZ = Math.max(dz, 0);
        const outer = DMath.hypot(outerX, outerZ);
        if (outer >= BEVEL) return null;
        const nx = outer ? outerX / outer : Number(dx >= dz);
        const nz = outer ? outerZ / outer : 1 - nx;
        const depth = BEVEL - outer - Math.min(Math.max(dx, dz), 0);
        const lidSlope = nz * crown * 2 * CROWN_DEPTH / (reach * reach);
        const x = nx * overlap.x / horizontal + cx * lidSlope;
        const y = nx * overlap.y / horizontal + cy * lidSlope;
        const verticalNormal = Math.sign(z) * nz;
        const length = DMath.hypot(x, y, verticalNormal) || 1;
        return { x: x / length, y: y / length, z: verticalNormal / length, depth };
    }

    static firstContact(a, na, b, nb, startMs, dt) {
        const windows = this.heightWindows(a, b, startMs, dt);
        const sweep = VillageFrame.travelDistance(a, na) + VillageFrame.travelDistance(b, nb);
        const contact = t => this.roundedContact(VillageCollision.#at(a, na, t), VillageCollision.#at(b, nb, t), startMs + dt * t);
        for (const [from, to] of windows) {
            const p = VillageCollision.#at(a, na, from), q = VillageCollision.#at(b, nb, from);
            if (!VillageHull.separation(p, q) && VillageHull.motionClear(p, VillageCollision.#at(a, na, to), q, VillageCollision.#at(b, nb, to))) continue;
            const initial = contact(from);
            if (initial) return { t: from, normal: initial };
            // Bound spatial step length so two fast hulls cannot step across
            // the small rim. Still sample a vertical-only descent during a tick.
            const steps = Math.max(8, Math.ceil(sweep * (to - from) / MAX_SAMPLE_TRAVEL));
            for (let i = 1; i <= steps; i++) {
                let low = from + (to - from) * (i - 1) / steps;
                let high = from + (to - from) * i / steps;
                let normal = contact(high);
                if (!normal) continue;
                for (let j = 0; j < 12; j++) {
                    const mid = (low + high) / 2;
                    const probe = contact(mid);
                    if (probe) { high = mid; normal = probe; }
                    else low = mid;
                }
                return { t: low, normal };
            }
        }
        return null;
    }
}
