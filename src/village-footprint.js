import {
    ContactHit,
    MotionResult,
    ObstacleField,
    SurfaceContactGeometry,
    SurfaceMotion,
    earlierContact,
    pointSegmentDistance,
    segmentTouchesRect,
} from '@gamekit/geometry';

export const VILLAGE_CELL = Object.freeze({ width: 34, height: 34 });
const DECK_BORDER = 11;
const deckHalfWidth = (base) => (base.cols * VILLAGE_CELL.width) / 2 + DECK_BORDER;
const deckHalfHeight = (base) => (base.rows * VILLAGE_CELL.height) / 2 + DECK_BORDER;

export function villageShape(base) {
    return {
        x: base.x,
        y: base.y,
        halfWidth: deckHalfWidth(base),
        halfHeight: deckHalfHeight(base),
    };
}

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

function rectDistance(x, y, halfWidth, halfHeight) {
    const dx = Math.abs(x) - halfWidth;
    const dy = Math.abs(y) - halfHeight;
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
}

export function hullDistance(base, point) {
    return rectDistance(
        point.x - base.x,
        point.y - base.y,
        deckHalfWidth(base),
        deckHalfHeight(base),
    );
}

export function hullSegmentDistance(base, x, y, tx, ty) {
    const halfWidth = deckHalfWidth(base);
    const halfHeight = deckHalfHeight(base);
    const left = base.x - halfWidth;
    const right = base.x + halfWidth;
    const top = base.y - halfHeight;
    const bottom = base.y + halfHeight;
    if (segmentTouchesRect(x, y, tx, ty, left, top, right, bottom)) return 0;
    return Math.min(
        rectDistance(x - base.x, y - base.y, halfWidth, halfHeight),
        rectDistance(tx - base.x, ty - base.y, halfWidth, halfHeight),
        pointSegmentDistance(left, top, x, y, tx, ty),
        pointSegmentDistance(right, top, x, y, tx, ty),
        pointSegmentDistance(right, bottom, x, y, tx, ty),
        pointSegmentDistance(left, bottom, x, y, tx, ty),
    );
}

function projectExterior(x, y, halfWidth, halfHeight, clearance, out) {
    const px = clamp(x, -halfWidth, halfWidth);
    const py = clamp(y, -halfHeight, halfHeight);
    const dx = x - px;
    const dy = y - py;
    const distance = Math.hypot(dx, dy);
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
    projectExterior(
        point.x - base.x,
        point.y - base.y,
        deckHalfWidth(base),
        deckHalfHeight(base),
        clearance,
        out,
    );
    out.x += base.x;
    out.y += base.y;
    return out;
}

export function hullRayDistance(base, dx, dy) {
    const length = Math.hypot(dx, dy);
    return length
        ? Math.min(
              deckHalfWidth(base) / Math.abs(dx / length),
              deckHalfHeight(base) / Math.abs(dy / length),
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
export function createVillageTerrain({ width, height, blockedRects, landmarks, base, fixedPoint }) {
    const { halfWidth, halfHeight } = villageShape(base);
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
    return {
        pointClear: (x, y) => segmentClear(x, y, x, y),
        segmentClear,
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

const CONTACT_SLOP = 1e-6;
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

export function hullUnitMotion(base, nextBasePosition, from, to, radius, out) {
    const halfWidth = deckHalfWidth(base);
    const halfHeight = deckHalfHeight(base);
    let px = from.x - base.x;
    let py = from.y - base.y;
    let mx = to.x - nextBasePosition.x - px;
    let my = to.y - nextBasePosition.y - py;
    out.nx = 0;
    out.ny = 0;
    if (rectDistance(px, py, halfWidth, halfHeight) < radius - CONTACT_SLOP) {
        projectExterior(px, py, halfWidth, halfHeight, radius, localPoint);
        px = localPoint.x;
        py = localPoint.y;
    }
    // Solve in the moving village's frame. A convex hull permits sliding along the first
    // separating tangent for the remainder of the step without entering another face.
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
    out.x = px + mx + nextBasePosition.x;
    out.y = py + my + nextBasePosition.y;
    return out;
}

function hullSegmentClear(base, x, y, tx, ty, radius) {
    return !castHull(
        x - base.x,
        y - base.y,
        tx - x,
        ty - y,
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
    const corners = rectangle(
        base.x - paddingX,
        base.y - paddingY,
        base.x + paddingX,
        base.y + paddingY,
    );
    let best = goal;
    let bestScore = Infinity;
    let bestClear = false;
    for (let start = 0; start < corners.length; start++) {
        const first = corners[start];
        const firstLength = Math.hypot(first.x - from.x, first.y - from.y);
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
                    length += Math.hypot(corner.x - previous.x, corner.y - previous.y);
                }
                previous = corner;
                if (!hullSegmentClear(base, corner.x, corner.y, goal.x, goal.y, radius)) continue;
                const score = length + Math.hypot(goal.x - corner.x, goal.y - corner.y);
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

export function hullsCanPass(base, from, to, otherBase) {
    const { x, y } = otherBase;
    const halfWidth = deckHalfWidth(base) + deckHalfWidth(otherBase);
    const halfHeight = deckHalfHeight(base) + deckHalfHeight(otherBase);
    const startDistance = rectDistance(from.x - x, from.y - y, halfWidth, halfHeight);
    if (startDistance < -CONTACT_SLOP) {
        return rectDistance(to.x - x, to.y - y, halfWidth, halfHeight) >= startDistance;
    }
    return !segmentTouchesRect(
        from.x,
        from.y,
        to.x,
        to.y,
        x - halfWidth + CONTACT_SLOP,
        y - halfHeight + CONTACT_SLOP,
        x + halfWidth - CONTACT_SLOP,
        y + halfHeight - CONTACT_SLOP,
    );
}

export function hullSeparation(base, otherBase) {
    const dx = base.x - otherBase.x;
    const dy = base.y - otherBase.y;
    const overlapX = deckHalfWidth(base) + deckHalfWidth(otherBase) - Math.abs(dx);
    const overlapY = deckHalfHeight(base) + deckHalfHeight(otherBase) - Math.abs(dy);
    if (overlapX <= CONTACT_SLOP || overlapY <= CONTACT_SLOP) return null;
    return overlapX < overlapY
        ? { x: (dx < 0 ? -1 : 1) * overlapX, y: 0 }
        : { x: 0, y: (dy < 0 ? -1 : 1) * overlapY };
}
