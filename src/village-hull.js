import {
    deterministicMath as DMath,
    ContactHit,
    SurfaceContactGeometry,
    earlierContact,
    pointSegmentDistance,
    segmentTouchesRect,
} from './simulation-sdk.js';
import { VillageFrame } from './village-frame.js';
import { CONTACT_SLOP } from './village-contact-tolerance.js';

const SWEEP_STEP = 4;
// These fixed synchronous query scratch records are private per JS realm. None is returned or serialized.
const localPoint = { x: 0, y: 0 };
const contact = new ContactHit();
const candidateHit = new ContactHit();

const unitLocalFrom = {},
    unitLocalTo = {},
    unitLocalResult = {};
const unitPoseA = {},
    unitPoseB = {},
    unitWorld = {};

export class VillageHull {
    static #rectDistance(x, y, halfWidth, halfHeight) {
        const dx = Math.abs(x) - halfWidth;
        const dy = Math.abs(y) - halfHeight;
        return DMath.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
    }

    static distance(base, point) {
        const { c, s } = VillageFrame.orientation(base);
        const dx = point.x - base.x,
            dy = point.y - base.y;
        return VillageHull.#rectDistance(
            dx * c + dy * s,
            -dx * s + dy * c,
            VillageFrame.halfWidth(base),
            VillageFrame.halfHeight(base),
        );
    }

    static segmentDistance(base, x, y, tx, ty) {
        const w = VillageFrame.halfWidth(base),
            h = VillageFrame.halfHeight(base);
        const a = VillageFrame.toLocal(base, x, y),
            b = VillageFrame.toLocal(base, tx, ty);
        if (segmentTouchesRect(a.x, a.y, b.x, b.y, -w, -h, w, h)) return 0;
        return Math.min(
            VillageHull.#rectDistance(a.x, a.y, w, h),
            VillageHull.#rectDistance(b.x, b.y, w, h),
            pointSegmentDistance(-w, -h, a.x, a.y, b.x, b.y),
            pointSegmentDistance(w, -h, a.x, a.y, b.x, b.y),
            pointSegmentDistance(w, h, a.x, a.y, b.x, b.y),
            pointSegmentDistance(-w, h, a.x, a.y, b.x, b.y),
        );
    }

    static #projectExterior(x, y, halfWidth, halfHeight, clearance, out) {
        const px = VillageFrame.clamp(x, -halfWidth, halfWidth);
        const py = VillageFrame.clamp(y, -halfHeight, halfHeight);
        const dx = x - px;
        const dy = y - py;
        const distance = DMath.hypot(dx, dy);
        if (distance) {
            out.x = px + (dx / distance) * clearance;
            out.y = py + (dy / distance) * clearance;
        } else if (halfWidth - Math.abs(x) < halfHeight - Math.abs(y)) {
            out.x = (x < 0 ? -1 : 1) * (halfWidth + clearance);
            out.y = y;
        } else {
            out.x = x;
            out.y = (y < 0 ? -1 : 1) * (halfHeight + clearance);
        }
        return out;
    }

    // Project to the nearest face or rounded corner at this circle-center clearance.
    static exterior(base, point, clearance = 0, out = {}) {
        VillageFrame.toLocal(base, point.x, point.y, out);
        VillageHull.#projectExterior(
            out.x,
            out.y,
            VillageFrame.halfWidth(base),
            VillageFrame.halfHeight(base),
            clearance,
            out,
        );
        return VillageFrame.toWorld(base, out.x, out.y, out);
    }

    static rayDistance(base, dx, dy) {
        const length = DMath.hypot(dx, dy);
        const { c, s } = VillageFrame.orientation(base);
        return length
            ? Math.min(
                  VillageFrame.halfWidth(base) / Math.abs((dx * c + dy * s) / length),
                  VillageFrame.halfHeight(base) / Math.abs((-dx * s + dy * c) / length),
              )
            : 0;
    }

    static rectangle(left, top, right, bottom) {
        return [
            { x: left, y: top },
            { x: right, y: top },
            { x: right, y: bottom },
            { x: left, y: bottom },
        ];
    }

    static #considerEdge(x, y, dx, dy, ax, ay, bx, by, radius, key) {
        if (
            SurfaceContactGeometry.edgeCast(x, y, dx, dy, ax, ay, bx, by, radius, key, CONTACT_SLOP, candidateHit) &&
            dx * candidateHit.nx + dy * candidateHit.ny < -CONTACT_SLOP &&
            earlierContact(contact, candidateHit) === candidateHit
        ) {
            contact.t = candidateHit.t;
            contact.nx = candidateHit.nx;
            contact.ny = candidateHit.ny;
            contact.key = candidateHit.key;
        }
    }

    static #cast(x, y, dx, dy, halfWidth, halfHeight, radius) {
        contact.t = Infinity;
        const left = -halfWidth;
        const top = -halfHeight;
        const right = halfWidth;
        const bottom = halfHeight;
        if (!segmentTouchesRect(x, y, x + dx, y + dy, left - radius, top - radius, right + radius, bottom + radius))
            return false;
        VillageHull.#considerEdge(x, y, dx, dy, left, top, right, top, radius, 0);
        VillageHull.#considerEdge(x, y, dx, dy, right, top, right, bottom, radius, 4);
        VillageHull.#considerEdge(x, y, dx, dy, right, bottom, left, bottom, radius, 8);
        VillageHull.#considerEdge(x, y, dx, dy, left, bottom, left, top, radius, 12);
        return contact.t !== Infinity;
    }

    // Circle motion against an oriented, translating and turning convex deck. The
    // fixed orientation case uses the existing exact cast; rotation is subdivided only
    // for candidates near the swept hull, with bounded corner travel per substep.
    static #resolveLocalMotion(px, py, mx, my, halfWidth, halfHeight, radius, out) {
        out.nx = 0;
        out.ny = 0;
        if (VillageHull.#rectDistance(px, py, halfWidth, halfHeight) < radius - CONTACT_SLOP) {
            VillageHull.#projectExterior(px, py, halfWidth, halfHeight, radius, localPoint);
            const nx = localPoint.x - px,
                ny = localPoint.y - py;
            const n = DMath.hypot(nx, ny) || 1;
            out.nx = nx / n;
            out.ny = ny / n;
            px = localPoint.x;
            py = localPoint.y;
        }
        if (VillageHull.#cast(px, py, mx, my, halfWidth, halfHeight, radius)) {
            const { t, nx, ny } = contact;
            px += mx * t;
            py += my * t;
            const inward = mx * nx + my * ny;
            mx = (mx - inward * nx) * (1 - t);
            my = (my - inward * ny) * (1 - t);
            out.nx = nx;
            out.ny = ny;
        }
        out.x = px + mx;
        out.y = py + my;
        if (VillageHull.#rectDistance(out.x, out.y, halfWidth, halfHeight) < radius - CONTACT_SLOP) {
            VillageHull.#projectExterior(out.x, out.y, halfWidth, halfHeight, radius, localPoint);
            out.x = localPoint.x;
            out.y = localPoint.y;
        }
    }

    static unitMotion(base, nextBasePosition, from, to, radius, out) {
        const w = VillageFrame.halfWidth(base),
            h = VillageFrame.halfHeight(base);
        const delta = VillageFrame.motionHeadingDelta(base, nextBasePosition);
        const steps = Math.max(1, Math.ceil((DMath.hypot(w, h) * Math.abs(delta)) / SWEEP_STEP));
        const dx = (to.x - from.x) / steps,
            dy = (to.y - from.y) / steps;
        let x = from.x,
            y = from.y,
            nx = 0,
            ny = 0;
        for (let i = 0; i < steps; i++) {
            VillageFrame.interpolate(base, nextBasePosition, i / steps, unitPoseA);
            VillageFrame.interpolate(base, nextBasePosition, (i + 1) / steps, unitPoseB);
            VillageFrame.toLocal(unitPoseA, x, y, unitLocalFrom);
            VillageFrame.toLocal(unitPoseB, x + dx, y + dy, unitLocalTo);
            VillageHull.#resolveLocalMotion(
                unitLocalFrom.x,
                unitLocalFrom.y,
                unitLocalTo.x - unitLocalFrom.x,
                unitLocalTo.y - unitLocalFrom.y,
                w,
                h,
                radius,
                unitLocalResult,
            );
            VillageFrame.toWorld(unitPoseB, unitLocalResult.x, unitLocalResult.y, unitWorld);
            x = unitWorld.x;
            y = unitWorld.y;
            if (unitLocalResult.nx || unitLocalResult.ny) {
                const { c, s } = VillageFrame.orientation(unitPoseB);
                nx = c * unitLocalResult.nx - s * unitLocalResult.ny;
                ny = s * unitLocalResult.nx + c * unitLocalResult.ny;
            }
        }
        out.x = x;
        out.y = y;
        out.nx = nx;
        out.ny = ny;
        return out;
    }

    static segmentClear(base, x, y, tx, ty, radius) {
        const a = VillageFrame.toLocal(base, x, y),
            b = VillageFrame.toLocal(base, tx, ty);
        return !VillageHull.#cast(
            a.x,
            a.y,
            b.x - a.x,
            b.y - a.y,
            VillageFrame.halfWidth(base),
            VillageFrame.halfHeight(base),
            radius,
        );
    }

    // Swept SAT for two translating OBBs at fixed angles. Each interval is the
    // time during which projected intervals overlap on one separating axis.
    static #axes(a, b) {
        return [
            [a.c, a.s],
            [-a.s, a.c],
            [b.c, b.s],
            [-b.s, b.c],
        ];
    }

    static #projectedExtent(box, x, y) {
        return box.w * Math.abs(x * box.c + y * box.s) + box.h * Math.abs(-x * box.s + y * box.c);
    }

    static boxAt(base, heading = VillageFrame.heading(base), pad = 0) {
        const { c, s } =
            heading === VillageFrame.heading(base)
                ? VillageFrame.orientation(base)
                : { c: DMath.cos(heading), s: DMath.sin(heading) };
        return { c, s, w: VillageFrame.halfWidth(base) + pad, h: VillageFrame.halfHeight(base) + pad };
    }

    static #sweptOverlap(a, b, dx, dy, mx, my) {
        let enter = 0;
        let exit = 1;
        for (const [x, y] of VillageHull.#axes(a, b)) {
            const radius = VillageHull.#projectedExtent(a, x, y) + VillageHull.#projectedExtent(b, x, y) - CONTACT_SLOP;
            const offset = dx * x + dy * y;
            const motion = mx * x + my * y;
            if (Math.abs(motion) < 1e-12) {
                if (Math.abs(offset) >= radius) return false;
                continue;
            }
            const t0 = (-radius - offset) / motion;
            const t1 = (radius - offset) / motion;
            enter = Math.max(enter, Math.min(t0, t1));
            exit = Math.min(exit, Math.max(t0, t1));
            if (enter >= exit) return false;
        }
        return enter < exit;
    }

    static translationClear(box, from, to, width, height, rects, circles) {
        const extentX = VillageHull.#projectedExtent(box, 1, 0);
        const extentY = VillageHull.#projectedExtent(box, 0, 1);
        const minX = Math.min(from.x, to.x) - extentX;
        const maxX = Math.max(from.x, to.x) + extentX;
        const minY = Math.min(from.y, to.y) - extentY;
        const maxY = Math.max(from.y, to.y) + extentY;
        if (minX < -CONTACT_SLOP || minY < -CONTACT_SLOP || maxX > width + CONTACT_SLOP || maxY > height + CONTACT_SLOP)
            return false;

        const mx = to.x - from.x;
        const my = to.y - from.y;
        for (const rect of rects) {
            if (maxX <= rect.x || minX >= rect.x + rect.w || maxY <= rect.y || minY >= rect.y + rect.h) continue;
            const obstacle = { c: 1, s: 0, w: rect.w / 2, h: rect.h / 2 };
            if (
                VillageHull.#sweptOverlap(
                    box,
                    obstacle,
                    from.x - rect.x - obstacle.w,
                    from.y - rect.y - obstacle.h,
                    mx,
                    my,
                )
            ) {
                return false;
            }
        }
        for (const { x: centerX, y: centerY, r } of circles) {
            if (maxX <= centerX - r || minX >= centerX + r || maxY <= centerY - r || minY >= centerY + r) continue;
            const dx = centerX - from.x;
            const dy = centerY - from.y;
            const x = dx * box.c + dy * box.s;
            const y = -dx * box.s + dy * box.c;
            const vx = -mx * box.c - my * box.s;
            const vy = mx * box.s - my * box.c;
            if (
                VillageHull.#rectDistance(x, y, box.w, box.h) < r - CONTACT_SLOP ||
                VillageHull.#rectDistance(x + vx, y + vy, box.w, box.h) < r - CONTACT_SLOP ||
                VillageHull.#cast(x, y, vx, vy, box.w, box.h, r)
            )
                return false;
        }
        return true;
    }

    // A rotating box is enclosed by its midpoint orientation plus the maximum
    // corner displacement. Recursive subdivision near contact reduces conservatism.
    static terrainSweepClear(base, target, width, height, rects, circles) {
        const radius = VillageFrame.cornerRadius(base);
        function test(from, to, depth) {
            const delta = VillageFrame.motionHeadingDelta(from, to);
            const heading = VillageFrame.normalizeHeading(VillageFrame.heading(from) + delta / 2);
            const envelope = VillageHull.boxAt(base, heading, VillageFrame.sweepPadding(radius, delta));
            if (VillageHull.translationClear(envelope, from, to, width, height, rects, circles)) return true;
            if (Math.abs(delta) < 1e-9 || depth >= 5) return false;

            const middle = VillageFrame.interpolate(from, to, 0.5);
            return test(from, middle, depth + 1) && test(middle, to, depth + 1);
        }
        return test(base, target, 0);
    }

    static motionClear(base, next, other, otherNext = other) {
        const radius = VillageFrame.cornerRadius(base);
        const otherRadius = VillageFrame.cornerRadius(other);
        const x = base.x - other.x;
        const y = base.y - other.y;
        const tx = next.x - otherNext.x;
        const ty = next.y - otherNext.y;
        if (pointSegmentDistance(0, 0, x, y, tx, ty) >= radius + otherRadius) return true;

        const delta = VillageFrame.motionHeadingDelta(base, next);
        const otherDelta = VillageFrame.motionHeadingDelta(other, otherNext);
        const cornerTravel = Math.max(radius * Math.abs(delta), otherRadius * Math.abs(otherDelta));
        const steps = Math.max(1, Math.ceil(cornerTravel / SWEEP_STEP));
        const padding = VillageFrame.sweepPadding(radius, delta, steps);
        const otherPadding = VillageFrame.sweepPadding(otherRadius, otherDelta, steps);
        const mx = tx - x;
        const my = ty - y;
        for (let i = 0; i < steps; i++) {
            const from = i / steps;
            const to = (i + 1) / steps;
            const middle = (from + to) / 2;
            const a = VillageHull.boxAt(base, VillageFrame.heading(base) + delta * middle, padding);
            const b = VillageHull.boxAt(other, VillageFrame.heading(other) + otherDelta * middle, otherPadding);
            if (VillageHull.#sweptOverlap(a, b, x + mx * from, y + my * from, mx / steps, my / steps)) return false;
        }
        return true;
    }

    static separation(base, otherBase) {
        const dx = base.x - otherBase.x,
            dy = base.y - otherBase.y;
        const radius = VillageFrame.cornerRadius(base) + VillageFrame.cornerRadius(otherBase);
        if (dx * dx + dy * dy >= radius * radius) return null;
        const a = VillageHull.boxAt(base),
            b = VillageHull.boxAt(otherBase);
        let overlap = Infinity,
            nx = 0,
            ny = 0;
        // Axis order preserves the old Y preference for equal penetration.
        const axes = VillageHull.#axes(a, b).reverse();
        for (const [x, y] of axes) {
            const p = dx * x + dy * y,
                r = VillageHull.#projectedExtent(a, x, y) + VillageHull.#projectedExtent(b, x, y) - Math.abs(p);
            if (r <= CONTACT_SLOP) return null;
            if (r < overlap) {
                overlap = r;
                const sign = p < 0 ? -1 : 1;
                nx = x * sign;
                ny = y * sign;
            }
        }
        return { x: nx * overlap, y: ny * overlap };
    }
}
