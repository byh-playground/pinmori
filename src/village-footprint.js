import { deterministicMath as DMath } from './simulation-sdk.js';
import {
    ContactHit,
    MotionResult,
    ObstacleField,
    SurfaceContactGeometry,
    SurfaceMotion,
    earlierContact,
    pointSegmentDistance,
    segmentTouchesRect,
} from './simulation-sdk.js';

export const VILLAGE_CELL = Object.freeze({ width: 34, height: 34 });
const DECK_BORDER = 11;
// Keep the six-column starting pitch. Add one unit of linear density per
// 15 extra columns, so the full 40-column deck spans about 438 including its border.
export function villageCellSize(base) {
    return base.compactGrid
        ? VILLAGE_CELL.width / (1 + (base.cols - 6) / 15)
        : VILLAGE_CELL.width;
}
const deckHalfWidth = (base) => (base.cols * villageCellSize(base)) / 2 + DECK_BORDER;
const deckHalfHeight = (base) => (base.rows * villageCellSize(base)) / 2 + DECK_BORDER;

export function villageShape(base) {
    return {
        x: base.x,
        y: base.y,
        halfWidth: deckHalfWidth(base),
        halfHeight: deckHalfHeight(base),
    };
}

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const TAU = Math.PI * 2;
const TURN_RATE = Math.PI; // rad/s; all motion is advanced on the existing fixed tick.
const SWEEP_STEP = 4;
const CONTACT_SLOP = 1e-6;
const orientations = new WeakMap();

export const normalizeHeading = (angle) => ((((angle + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
export const headingDelta = (from, to) => normalizeHeading(to - from);
export const villageHeading = (base) => base.heading ?? 0;
const motionHeadingDelta = (from, to) => {
    const heading = villageHeading(from);
    return headingDelta(heading, to.heading ?? heading);
};
const cornerRadius = (base) => DMath.hypot(deckHalfWidth(base), deckHalfHeight(base));
const rotationSweepPadding = (radius, delta, steps = 1) =>
    2 * radius * DMath.sin(Math.abs(delta) / (4 * steps));

export function turnHeading(from, to, dtMs) {
    const amount = (TURN_RATE * dtMs) / 1000;
    const next = from + clamp(headingDelta(from, to), -amount, amount);
    return normalizeHeading(Math.round(next * 1e6) / 1e6);
}
function orientation(base) {
    const heading = villageHeading(base);
    let result = orientations.get(base);
    if (!result || result.heading !== heading) {
        result = { heading, c: DMath.cos(heading), s: DMath.sin(heading) };
        orientations.set(base, result);
    }
    return result;
}
export function villageTransform(base) {
    const { c, s } = orientation(base);
    return { x: base.x, y: base.y, c, s, heading: villageHeading(base) };
}
export function localToWorld(base, x, y, out = {}) {
    const { c, s } = orientation(base);
    out.x = base.x + c * x - s * y;
    out.y = base.y + s * x + c * y;
    return out;
}
export function worldToLocal(base, x, y, out = {}) {
    const { c, s } = orientation(base);
    const dx = x - base.x,
        dy = y - base.y;
    out.x = dx * c + dy * s;
    out.y = -dx * s + dy * c;
    return out;
}
export function villageBounds(base) {
    const { c, s } = orientation(base);
    const w = deckHalfWidth(base),
        h = deckHalfHeight(base);
    return {
        x: base.x,
        y: base.y,
        halfWidth: Math.abs(c) * w + Math.abs(s) * h,
        halfHeight: Math.abs(s) * w + Math.abs(c) * h,
    };
}
export function hullFarthestDistance(base, point) {
    const p = worldToLocal(base, point.x, point.y);
    return DMath.hypot(Math.abs(p.x) + deckHalfWidth(base), Math.abs(p.y) + deckHalfHeight(base));
}
export function hullTravelDistance(base, next) {
    return (
        DMath.hypot(next.x - base.x, next.y - base.y) +
        cornerRadius(base) * Math.abs(motionHeadingDelta(base, next))
    );
}
export function interpolateVillageMotion(base, next, t, out = {}) {
    out.x = base.x + (next.x - base.x) * t;
    out.y = base.y + (next.y - base.y) * t;
    out.heading = normalizeHeading(villageHeading(base) + motionHeadingDelta(base, next) * t);
    return out;
}

function rectDistance(x, y, halfWidth, halfHeight) {
    const dx = Math.abs(x) - halfWidth;
    const dy = Math.abs(y) - halfHeight;
    return DMath.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
}

export function hullDistance(base, point) {
    const { c, s } = orientation(base);
    const dx = point.x - base.x,
        dy = point.y - base.y;
    return rectDistance(
        dx * c + dy * s,
        -dx * s + dy * c,
        deckHalfWidth(base),
        deckHalfHeight(base),
    );
}
export function hullSegmentDistance(base, x, y, tx, ty) {
    const w = deckHalfWidth(base),
        h = deckHalfHeight(base);
    const a = worldToLocal(base, x, y),
        b = worldToLocal(base, tx, ty);
    if (segmentTouchesRect(a.x, a.y, b.x, b.y, -w, -h, w, h)) return 0;
    return Math.min(
        rectDistance(a.x, a.y, w, h),
        rectDistance(b.x, b.y, w, h),
        pointSegmentDistance(-w, -h, a.x, a.y, b.x, b.y),
        pointSegmentDistance(w, -h, a.x, a.y, b.x, b.y),
        pointSegmentDistance(w, h, a.x, a.y, b.x, b.y),
        pointSegmentDistance(-w, h, a.x, a.y, b.x, b.y),
    );
}

function projectExterior(x, y, halfWidth, halfHeight, clearance, out) {
    const px = clamp(x, -halfWidth, halfWidth);
    const py = clamp(y, -halfHeight, halfHeight);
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
export function hullExterior(base, point, clearance = 0, out = {}) {
    worldToLocal(base, point.x, point.y, out);
    projectExterior(out.x, out.y, deckHalfWidth(base), deckHalfHeight(base), clearance, out);
    return localToWorld(base, out.x, out.y, out);
}
export function hullRayDistance(base, dx, dy) {
    const length = DMath.hypot(dx, dy);
    const { c, s } = orientation(base);
    return length
        ? Math.min(
              deckHalfWidth(base) / Math.abs((dx * c + dy * s) / length),
              deckHalfHeight(base) / Math.abs((-dx * s + dy * c) / length),
          )
        : 0;
}

function rectangle(left, top, right, bottom) {
    return [
        { x: left, y: top },
        { x: right, y: top },
        { x: right, y: bottom },
        { x: left, y: bottom },
    ];
}

// Translate the core center to a point in configuration space. Expand map rectangles on each
// axis. A circular landmark expands to two perpendicular strips and four round corners.
export function createVillageTerrain({
    width,
    height,
    blockedRects,
    landmarks,
    base,
    fixedPoint,
    axis = 'x',
}) {
    const shape = villageShape(base);
    const radius = DMath.hypot(shape.halfWidth, shape.halfHeight);
    // Three immutable route envelopes per grid size. Orientation changes never rebuild a grid.
    const halfWidth = axis === 'wide' ? radius : axis === 'y' ? shape.halfHeight : shape.halfWidth;
    const halfHeight = axis === 'wide' ? radius : axis === 'y' ? shape.halfWidth : shape.halfHeight;
    const polygons = blockedRects.map(({ x, y, w, h }) => ({
        points: rectangle(x - 2 * halfWidth, y - 2 * halfHeight, x + w, y + h),
    }));
    const circles = [];
    for (const { x, y, r } of landmarks) {
        const left = x - 2 * halfWidth;
        const top = y - 2 * halfHeight;
        polygons.push(
            { points: rectangle(left - r, top, x + r, y) },
            { points: rectangle(left, top - r, x, y + r) },
        );
        for (const corner of rectangle(left, top, x, y)) {
            circles.push({ id: circles.length, ...corner, r });
        }
    }
    const field = new ObstacleField({
        width: width - 2 * halfWidth,
        height: height - 2 * halfHeight,
        fixedPoint,
        polygons,
        circles,
        exteriorSearchDistance: Math.max(256, halfWidth + halfHeight),
    });
    const surface = new SurfaceMotion(field);
    const motion = new MotionResult();
    const segmentClear = (x, y, tx, ty) =>
        field.segmentClear(
            x - halfWidth,
            y - halfHeight,
            tx - halfWidth,
            ty - halfHeight,
            0,
            null,
            false,
            0,
        );
    function copyMotion(out) {
        out.x = motion.x + halfWidth;
        out.y = motion.y + halfHeight;
        return out;
    }
    // Authoritative contact uses the real oriented hull, not the pathfinder's route envelope.
    const poseClear = (pose) =>
        terrainTranslationClear(boxAt(pose), pose, pose, width, height, blockedRects, landmarks);
    const sweepClear = (from, to) =>
        terrainSweepClear(from, to, width, height, blockedRects, landmarks);
    function reachablePose(from, desired) {
        if (sweepClear(from, desired)) return desired;

        // Prefer moving with the current heading, then try turning in place.
        const translated = { x: desired.x, y: desired.y, heading: villageHeading(from) };
        if (sweepClear(from, translated)) return translated;

        const turned = { x: from.x, y: from.y, heading: desired.heading };
        // Eligibility uses the requested heading. The sweep resolves a null or missing heading.
        const requestedTurn = headingDelta(villageHeading(from), desired.heading);
        if (Math.abs(requestedTurn) > CONTACT_SLOP && sweepClear(from, turned)) {
            return turned;
        }

        let low = 0;
        let high = 1;
        const sample = {};
        for (let i = 0; i < 10; i++) {
            const mid = (low + high) / 2;
            interpolateVillageMotion(from, desired, mid, sample);
            if (sweepClear(from, sample)) low = mid;
            else high = mid;
        }
        return interpolateVillageMotion(from, desired, low);
    }
    function advancePose(from, desired, out) {
        const selected = reachablePose(from, desired);
        out.x = selected.x;
        out.y = selected.y;
        out.heading = selected.heading;
        return out;
    }
    return {
        pointClear: (x, y) => segmentClear(x, y, x, y),
        segmentClear,
        poseClear,
        sweepClear,
        advancePose,
        recover(x, y, out) {
            motion.x = x - halfWidth;
            motion.y = y - halfHeight;
            if (!segmentClear(x, y, x, y)) {
                field.nearestExterior(motion.x, motion.y, 0, null, motion);
            }
            return copyMotion(out);
        },
        advance(x, y, tx, ty, out) {
            surface.advance(
                x - halfWidth,
                y - halfHeight,
                tx - halfWidth,
                ty - halfHeight,
                0,
                null,
                false,
                motion,
            );
            return copyMotion(out);
        },
    };
}

const localPoint = { x: 0, y: 0 };
const contact = new ContactHit();
const candidateHit = new ContactHit();

function considerHullEdge(x, y, dx, dy, ax, ay, bx, by, radius, key) {
    if (
        SurfaceContactGeometry.edgeCast(
            x,
            y,
            dx,
            dy,
            ax,
            ay,
            bx,
            by,
            radius,
            key,
            CONTACT_SLOP,
            candidateHit,
        ) &&
        dx * candidateHit.nx + dy * candidateHit.ny < -CONTACT_SLOP &&
        earlierContact(contact, candidateHit) === candidateHit
    ) {
        contact.t = candidateHit.t;
        contact.nx = candidateHit.nx;
        contact.ny = candidateHit.ny;
        contact.key = candidateHit.key;
    }
}

function castHull(x, y, dx, dy, halfWidth, halfHeight, radius) {
    contact.t = Infinity;
    const left = -halfWidth;
    const top = -halfHeight;
    const right = halfWidth;
    const bottom = halfHeight;
    if (
        !segmentTouchesRect(
            x,
            y,
            x + dx,
            y + dy,
            left - radius,
            top - radius,
            right + radius,
            bottom + radius,
        )
    )
        return false;
    considerHullEdge(x, y, dx, dy, left, top, right, top, radius, 0);
    considerHullEdge(x, y, dx, dy, right, top, right, bottom, radius, 4);
    considerHullEdge(x, y, dx, dy, right, bottom, left, bottom, radius, 8);
    considerHullEdge(x, y, dx, dy, left, bottom, left, top, radius, 12);
    return contact.t !== Infinity;
}

// Circle motion against an oriented, translating and turning convex deck. The
// fixed orientation case uses the existing exact cast; rotation is subdivided only
// for candidates near the swept hull, with bounded corner travel per substep.
function resolveLocalMotion(px, py, mx, my, halfWidth, halfHeight, radius, out) {
    out.nx = 0;
    out.ny = 0;
    if (rectDistance(px, py, halfWidth, halfHeight) < radius - CONTACT_SLOP) {
        projectExterior(px, py, halfWidth, halfHeight, radius, localPoint);
        const nx = localPoint.x - px,
            ny = localPoint.y - py;
        const n = DMath.hypot(nx, ny) || 1;
        out.nx = nx / n;
        out.ny = ny / n;
        px = localPoint.x;
        py = localPoint.y;
    }
    if (castHull(px, py, mx, my, halfWidth, halfHeight, radius)) {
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
    if (rectDistance(out.x, out.y, halfWidth, halfHeight) < radius - CONTACT_SLOP) {
        projectExterior(out.x, out.y, halfWidth, halfHeight, radius, localPoint);
        out.x = localPoint.x;
        out.y = localPoint.y;
    }
}
const unitLocalFrom = {},
    unitLocalTo = {},
    unitLocalResult = {};
const unitPoseA = {},
    unitPoseB = {},
    unitWorld = {};
export function hullUnitMotion(base, nextBasePosition, from, to, radius, out) {
    const w = deckHalfWidth(base),
        h = deckHalfHeight(base);
    const delta = motionHeadingDelta(base, nextBasePosition);
    const steps = Math.max(1, Math.ceil((DMath.hypot(w, h) * Math.abs(delta)) / SWEEP_STEP));
    const dx = (to.x - from.x) / steps,
        dy = (to.y - from.y) / steps;
    let x = from.x,
        y = from.y,
        nx = 0,
        ny = 0;
    for (let i = 0; i < steps; i++) {
        interpolateVillageMotion(base, nextBasePosition, i / steps, unitPoseA);
        interpolateVillageMotion(base, nextBasePosition, (i + 1) / steps, unitPoseB);
        worldToLocal(unitPoseA, x, y, unitLocalFrom);
        worldToLocal(unitPoseB, x + dx, y + dy, unitLocalTo);
        resolveLocalMotion(
            unitLocalFrom.x,
            unitLocalFrom.y,
            unitLocalTo.x - unitLocalFrom.x,
            unitLocalTo.y - unitLocalFrom.y,
            w,
            h,
            radius,
            unitLocalResult,
        );
        localToWorld(unitPoseB, unitLocalResult.x, unitLocalResult.y, unitWorld);
        x = unitWorld.x;
        y = unitWorld.y;
        if (unitLocalResult.nx || unitLocalResult.ny) {
            const { c, s } = orientation(unitPoseB);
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
function hullSegmentClear(base, x, y, tx, ty, radius) {
    const a = worldToLocal(base, x, y),
        b = worldToLocal(base, tx, ty);
    return !castHull(
        a.x,
        a.y,
        b.x - a.x,
        b.y - a.y,
        deckHalfWidth(base),
        deckHalfHeight(base),
        radius,
    );
}

export function hullDetour(base, from, goal, radius, segmentClear) {
    if (hullDistance(base, from) < radius - CONTACT_SLOP) return goal;
    if (hullDistance(base, goal) < radius - CONTACT_SLOP) {
        return hullExterior(base, goal, radius + 1);
    }
    if (hullSegmentClear(base, from.x, from.y, goal.x, goal.y, radius)) return goal;

    // Treat the corners of the inset-safe envelope as waypoints. Use the nearest complete
    // route, and let the caller's terrain router handle a blocked segment beyond the hull.
    const paddingX = deckHalfWidth(base) + radius + 2;
    const paddingY = deckHalfHeight(base) + radius + 2;
    const corners = rectangle(-paddingX, -paddingY, paddingX, paddingY).map(({ x, y }) =>
        localToWorld(base, x, y),
    );
    let best = goal;
    let bestScore = Infinity;
    let bestClear = false;
    for (let start = 0; start < corners.length; start++) {
        const first = corners[start];
        const firstLength = DMath.hypot(first.x - from.x, first.y - from.y);
        if (
            firstLength < 1 ||
            !hullSegmentClear(base, from.x, from.y, first.x, first.y, radius) ||
            !segmentClear(from.x, from.y, first.x, first.y)
        ) {
            continue;
        }
        for (const direction of [-1, 1]) {
            let length = firstLength;
            let previous = first;
            for (let offset = 0; offset < corners.length; offset++) {
                const corner =
                    corners[(start + direction * offset + corners.length) % corners.length];
                if (previous !== corner) {
                    if (!segmentClear(previous.x, previous.y, corner.x, corner.y)) break;
                    length += DMath.hypot(corner.x - previous.x, corner.y - previous.y);
                }
                previous = corner;
                if (!hullSegmentClear(base, corner.x, corner.y, goal.x, goal.y, radius)) continue;
                const score = length + DMath.hypot(goal.x - corner.x, goal.y - corner.y);
                const clear = segmentClear(corner.x, corner.y, goal.x, goal.y);
                if ((clear && !bestClear) || (clear === bestClear && score < bestScore)) {
                    best = first;
                    bestScore = score;
                    bestClear = clear;
                }
            }
        }
    }
    return best;
}

// Swept SAT for two translating OBBs at fixed angles. Each interval is the
// time during which projected intervals overlap on one separating axis.
function obbAxes(a, b) {
    return [
        [a.c, a.s],
        [-a.s, a.c],
        [b.c, b.s],
        [-b.s, b.c],
    ];
}
function projectedHalfExtent(box, x, y) {
    return box.w * Math.abs(x * box.c + y * box.s) + box.h * Math.abs(-x * box.s + y * box.c);
}
function boxAt(base, heading = villageHeading(base), pad = 0) {
    const { c, s } =
        heading === villageHeading(base)
            ? orientation(base)
            : { c: DMath.cos(heading), s: DMath.sin(heading) };
    return { c, s, w: deckHalfWidth(base) + pad, h: deckHalfHeight(base) + pad };
}
function sweptOverlap(a, b, dx, dy, mx, my) {
    let enter = 0;
    let exit = 1;
    for (const [x, y] of obbAxes(a, b)) {
        const radius = projectedHalfExtent(a, x, y) + projectedHalfExtent(b, x, y) - CONTACT_SLOP;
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
function terrainTranslationClear(box, from, to, width, height, rects, circles) {
    const extentX = projectedHalfExtent(box, 1, 0);
    const extentY = projectedHalfExtent(box, 0, 1);
    const minX = Math.min(from.x, to.x) - extentX;
    const maxX = Math.max(from.x, to.x) + extentX;
    const minY = Math.min(from.y, to.y) - extentY;
    const maxY = Math.max(from.y, to.y) + extentY;
    if (
        minX < -CONTACT_SLOP ||
        minY < -CONTACT_SLOP ||
        maxX > width + CONTACT_SLOP ||
        maxY > height + CONTACT_SLOP
    )
        return false;

    const mx = to.x - from.x;
    const my = to.y - from.y;
    for (const rect of rects) {
        if (maxX <= rect.x || minX >= rect.x + rect.w || maxY <= rect.y || minY >= rect.y + rect.h)
            continue;
        const obstacle = { c: 1, s: 0, w: rect.w / 2, h: rect.h / 2 };
        if (
            sweptOverlap(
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
        if (
            maxX <= centerX - r ||
            minX >= centerX + r ||
            maxY <= centerY - r ||
            minY >= centerY + r
        )
            continue;
        const dx = centerX - from.x;
        const dy = centerY - from.y;
        const x = dx * box.c + dy * box.s;
        const y = -dx * box.s + dy * box.c;
        const vx = -mx * box.c - my * box.s;
        const vy = mx * box.s - my * box.c;
        if (
            rectDistance(x, y, box.w, box.h) < r - CONTACT_SLOP ||
            rectDistance(x + vx, y + vy, box.w, box.h) < r - CONTACT_SLOP ||
            castHull(x, y, vx, vy, box.w, box.h, r)
        )
            return false;
    }
    return true;
}
// A rotating box is enclosed by its midpoint orientation plus the maximum
// corner displacement. Recursive subdivision near contact reduces conservatism.
function terrainSweepClear(base, target, width, height, rects, circles) {
    const radius = cornerRadius(base);
    function test(from, to, depth) {
        const delta = motionHeadingDelta(from, to);
        const heading = normalizeHeading(villageHeading(from) + delta / 2);
        const envelope = boxAt(base, heading, rotationSweepPadding(radius, delta));
        if (terrainTranslationClear(envelope, from, to, width, height, rects, circles)) return true;
        if (Math.abs(delta) < 1e-9 || depth >= 5) return false;

        const middle = interpolateVillageMotion(from, to, 0.5);
        return test(from, middle, depth + 1) && test(middle, to, depth + 1);
    }
    return test(base, target, 0);
}
export function hullMotionClear(base, next, other, otherNext = other) {
    const radius = cornerRadius(base);
    const otherRadius = cornerRadius(other);
    const x = base.x - other.x;
    const y = base.y - other.y;
    const tx = next.x - otherNext.x;
    const ty = next.y - otherNext.y;
    if (pointSegmentDistance(0, 0, x, y, tx, ty) >= radius + otherRadius) return true;

    const delta = motionHeadingDelta(base, next);
    const otherDelta = motionHeadingDelta(other, otherNext);
    const cornerTravel = Math.max(radius * Math.abs(delta), otherRadius * Math.abs(otherDelta));
    const steps = Math.max(1, Math.ceil(cornerTravel / SWEEP_STEP));
    const padding = rotationSweepPadding(radius, delta, steps);
    const otherPadding = rotationSweepPadding(otherRadius, otherDelta, steps);
    const mx = tx - x;
    const my = ty - y;
    for (let i = 0; i < steps; i++) {
        const from = i / steps;
        const to = (i + 1) / steps;
        const middle = (from + to) / 2;
        const a = boxAt(base, villageHeading(base) + delta * middle, padding);
        const b = boxAt(other, villageHeading(other) + otherDelta * middle, otherPadding);
        if (sweptOverlap(a, b, x + mx * from, y + my * from, mx / steps, my / steps)) return false;
    }
    return true;
}
// A bounded three-point turn: keep the deck facing the same way while making
// room, turn in place, then leave along a clear local leg. The caller owns the
// destination and continues normal routing after that leg.
export function planVillageTurnRecovery(base, goal, terrain, otherBases, fixedPoint) {
    const heading = villageHeading(base);
    const radius = cornerRadius(base);
    const reach = Math.max(villageCellSize(base), radius);
    const round = (value) => Math.round(value * fixedPoint) / fixedPoint;
    const point = (from, angle, distance, facing = angle) => ({
        x: round(from.x + DMath.cos(angle) * distance),
        y: round(from.y + DMath.sin(angle) * distance),
        heading: facing,
    });
    const nearby = otherBases.filter(
        (other) => DMath.hypot(other.x - base.x, other.y - base.y) <= 9 * reach + radius + cornerRadius(other),
    );
    const sweep = (from, to) => {
        const pose = { ...base, ...from };
        return terrain.sweepClear(pose, to) && nearby.every((other) => hullMotionClear(pose, to, other));
    };
    const reconnect = (exit) => {
        const angle = normalizeHeading(DMath.atan2(goal.y - exit.y, goal.x - exit.x));
        const faced = { ...exit, heading: angle };
        const distance = Math.min(4 * reach, DMath.hypot(goal.x - exit.x, goal.y - exit.y));
        if (distance < 1 / fixedPoint) return [];
        const next = point(exit, angle, distance);
        return sweep(exit, faced) && sweep(faced, next) ? [faced, next] : null;
    };
    let fallback = null;
    const candidates = [0, -0.25, 0.25, -0.5, 0.5, -1, 1, -1.5, 1.5, -2, 2];
    // Try the original direction from a clearance point before a lateral detour.
    for (const directions of [[0], [-0.25, 0.25, -0.5, 0.5, -0.75, 0.75]]) {
        for (const scale of candidates) {
            const slide = { ...base, ...point(base, heading, reach * scale, heading) };
            if (scale !== 0 && !sweep(base, slide)) continue;
            const direct = DMath.atan2(goal.y - slide.y, goal.x - slide.x);
            const remaining = DMath.hypot(goal.x - slide.x, goal.y - slide.y);
            for (const offset of directions) {
                const turn = { x: slide.x, y: slide.y, heading: normalizeHeading(direct + offset * Math.PI) };
                if (offset === 0 && (scale === 0 || Math.abs(headingDelta(heading, turn.heading)) < 0.15))
                    continue;
                if (!sweep(slide, turn)) continue;
                // A nominal shortcut that stops at the same obstruction is not a recovery.
                const distances = offset === 0 ? [Math.min(remaining, reach)] : [reach, 2 * reach, 3 * reach];
                for (const distance of distances) {
                    if (distance < 1 / fixedPoint) continue;
                    const exit = point(turn, turn.heading, distance);
                    if (!sweep(turn, exit)) continue;
                    const steps = [...(scale ? [point(base, heading, reach * scale, heading)] : []), turn, exit];
                    const continuation = reconnect(exit);
                    if (continuation) return [...steps, ...continuation];
                    fallback ??= steps;
                }
            }
        }
    }
    return fallback;
}

export function hullsCanPass(base, from, to, otherBase) {
    return hullMotionClear({ ...base, ...from }, { ...base, ...to }, otherBase);
}

export function hullSeparation(base, otherBase) {
    const dx = base.x - otherBase.x,
        dy = base.y - otherBase.y;
    const radius = cornerRadius(base) + cornerRadius(otherBase);
    if (dx * dx + dy * dy >= radius * radius) return null;
    const a = boxAt(base),
        b = boxAt(otherBase);
    let overlap = Infinity,
        nx = 0,
        ny = 0;
    // Axis order preserves the old Y preference for equal penetration.
    const axes = obbAxes(a, b).reverse();
    for (const [x, y] of axes) {
        const p = dx * x + dy * y,
            r = projectedHalfExtent(a, x, y) + projectedHalfExtent(b, x, y) - Math.abs(p);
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
