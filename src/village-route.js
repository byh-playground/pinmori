import { deterministicMath as DMath } from './simulation-sdk.js';
import { VillageFrame } from './village-frame.js';
import { VillageHull } from './village-hull.js';
import { CONTACT_SLOP } from './village-contact-tolerance.js';

export class VillageRoute {
    static detour(base, from, goal, radius, segmentClear) {
        if (VillageHull.distance(base, from) < radius - CONTACT_SLOP) return goal;
        if (VillageHull.distance(base, goal) < radius - CONTACT_SLOP) {
            return VillageHull.exterior(base, goal, radius + 1);
        }
        if (VillageHull.segmentClear(base, from.x, from.y, goal.x, goal.y, radius)) return goal;

        // Treat the corners of the inset-safe envelope as waypoints. Use the nearest complete
        // route, and let the caller's terrain router handle a blocked segment beyond the hull.
        const paddingX = VillageFrame.halfWidth(base) + radius + 2;
        const paddingY = VillageFrame.halfHeight(base) + radius + 2;
        const corners = VillageHull.rectangle(-paddingX, -paddingY, paddingX, paddingY).map(({ x, y }) =>
            VillageFrame.toWorld(base, x, y),
        );
        let best = goal;
        let bestScore = Infinity;
        let bestClear = false;
        for (let start = 0; start < corners.length; start++) {
            const first = corners[start];
            const firstLength = DMath.hypot(first.x - from.x, first.y - from.y);
            if (
                firstLength < 1 ||
                !VillageHull.segmentClear(base, from.x, from.y, first.x, first.y, radius) ||
                !segmentClear(from.x, from.y, first.x, first.y)
            ) {
                continue;
            }
            for (const direction of [-1, 1]) {
                let length = firstLength;
                let previous = first;
                for (let offset = 0; offset < corners.length; offset++) {
                    const corner = corners[(start + direction * offset + corners.length) % corners.length];
                    if (previous !== corner) {
                        if (!segmentClear(previous.x, previous.y, corner.x, corner.y)) break;
                        length += DMath.hypot(corner.x - previous.x, corner.y - previous.y);
                    }
                    previous = corner;
                    if (!VillageHull.segmentClear(base, corner.x, corner.y, goal.x, goal.y, radius)) continue;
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

    // A bounded three-point turn: keep the deck facing the same way while making
    // room, turn in place, then leave along a clear local leg. The caller owns the
    // destination and continues normal routing after that leg.
    static turnRecovery(base, goal, terrain, otherBases, fixedPoint) {
        const heading = VillageFrame.heading(base);
        const radius = VillageFrame.cornerRadius(base);
        const reach = Math.max(VillageFrame.cellSize(base), radius);
        const round = (value) => Math.round(value * fixedPoint) / fixedPoint;
        const point = (from, angle, distance, facing = angle) => ({
            x: round(from.x + DMath.cos(angle) * distance),
            y: round(from.y + DMath.sin(angle) * distance),
            heading: facing,
        });
        const nearby = otherBases.filter(
            (other) =>
                DMath.hypot(other.x - base.x, other.y - base.y) <=
                9 * reach + radius + VillageFrame.cornerRadius(other),
        );
        const sweep = (from, to) => {
            const pose = { ...base, ...from };
            return terrain.sweepClear(pose, to) && nearby.every((other) => VillageHull.motionClear(pose, to, other));
        };
        const reconnect = (exit) => {
            const angle = VillageFrame.normalizeHeading(DMath.atan2(goal.y - exit.y, goal.x - exit.x));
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
                    const turn = {
                        x: slide.x,
                        y: slide.y,
                        heading: VillageFrame.normalizeHeading(direct + offset * Math.PI),
                    };
                    if (
                        offset === 0 &&
                        (scale === 0 || Math.abs(VillageFrame.headingDelta(heading, turn.heading)) < 0.15)
                    )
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

    static #canPass(base, from, to, otherBase) {
        return VillageHull.motionClear({ ...base, ...from }, { ...base, ...to }, otherBase);
    }
}
