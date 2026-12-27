import { deterministicMath as DMath } from './simulation-sdk.js';
export const VILLAGE_CELL = Object.freeze({ width: 34, height: 34 });
const DECK_BORDER = 11;
const TAU = Math.PI * 2;
const TURN_RATE = Math.PI; // Radians per simulation second.

export class VillageFrame {
    static #orientations = new WeakMap();
    // Keep the six-column starting pitch. Add one unit of linear density per
    // 15 extra columns, so the full 40-column deck spans about 438 including its border.
    static cellSize(base) {
        return base.compactGrid ? VILLAGE_CELL.width / (1 + (base.cols - 6) / 15) : VILLAGE_CELL.width;
    }

    static halfWidth(base) {
        return (base.cols * VillageFrame.cellSize(base)) / 2 + DECK_BORDER;
    }

    static halfHeight(base) {
        return (base.rows * VillageFrame.cellSize(base)) / 2 + DECK_BORDER;
    }

    static shape(base) {
        return {
            x: base.x,
            y: base.y,
            halfWidth: VillageFrame.halfWidth(base),
            halfHeight: VillageFrame.halfHeight(base),
        };
    }

    static clamp(n, lo, hi) {
        return Math.max(lo, Math.min(hi, n));
    }

    static normalizeHeading(angle) {
        return ((((angle + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
    }

    static headingDelta(from, to) {
        return VillageFrame.normalizeHeading(to - from);
    }

    static heading(base) {
        return base.heading ?? 0;
    }

    static motionHeadingDelta(from, to) {
        const heading = VillageFrame.heading(from);
        return VillageFrame.headingDelta(heading, to.heading ?? heading);
    }

    static cornerRadius(base) {
        return DMath.hypot(VillageFrame.halfWidth(base), VillageFrame.halfHeight(base));
    }

    static sweepPadding(radius, delta, steps = 1) {
        return 2 * radius * DMath.sin(Math.abs(delta) / (4 * steps));
    }

    static turnHeading(from, to, dtMs) {
        const amount = (TURN_RATE * dtMs) / 1000;
        const next = from + VillageFrame.clamp(VillageFrame.headingDelta(from, to), -amount, amount);
        return VillageFrame.normalizeHeading(Math.round(next * 1e6) / 1e6);
    }

    static orientation(base) {
        const heading = VillageFrame.heading(base);
        let result = VillageFrame.#orientations.get(base);
        if (!result || result.heading !== heading) {
            result = { heading, c: DMath.cos(heading), s: DMath.sin(heading) };
            VillageFrame.#orientations.set(base, result);
        }
        return result;
    }

    static transform(base) {
        const { c, s } = VillageFrame.orientation(base);
        return { x: base.x, y: base.y, c, s, heading: VillageFrame.heading(base) };
    }

    static toWorld(base, x, y, out = {}) {
        const { c, s } = VillageFrame.orientation(base);
        out.x = base.x + c * x - s * y;
        out.y = base.y + s * x + c * y;
        return out;
    }

    static toLocal(base, x, y, out = {}) {
        const { c, s } = VillageFrame.orientation(base);
        const dx = x - base.x,
            dy = y - base.y;
        out.x = dx * c + dy * s;
        out.y = -dx * s + dy * c;
        return out;
    }

    static bounds(base) {
        const { c, s } = VillageFrame.orientation(base);
        const w = VillageFrame.halfWidth(base),
            h = VillageFrame.halfHeight(base);
        return {
            x: base.x,
            y: base.y,
            halfWidth: Math.abs(c) * w + Math.abs(s) * h,
            halfHeight: Math.abs(s) * w + Math.abs(c) * h,
        };
    }

    static farthestDistance(base, point) {
        const p = VillageFrame.toLocal(base, point.x, point.y);
        return DMath.hypot(Math.abs(p.x) + VillageFrame.halfWidth(base), Math.abs(p.y) + VillageFrame.halfHeight(base));
    }

    static travelDistance(base, next) {
        return (
            DMath.hypot(next.x - base.x, next.y - base.y) +
            VillageFrame.cornerRadius(base) * Math.abs(VillageFrame.motionHeadingDelta(base, next))
        );
    }

    static interpolate(base, next, t, out = {}) {
        out.x = base.x + (next.x - base.x) * t;
        out.y = base.y + (next.y - base.y) * t;
        out.heading = VillageFrame.normalizeHeading(
            VillageFrame.heading(base) + VillageFrame.motionHeadingDelta(base, next) * t,
        );
        return out;
    }
}
