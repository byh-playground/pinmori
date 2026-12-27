import { deterministicMath as DMath, MotionResult, ObstacleField, SurfaceMotion } from './simulation-sdk.js';
import { VillageFrame } from './village-frame.js';
import { VillageHull } from './village-hull.js';
import { CONTACT_SLOP } from './village-contact-tolerance.js';

// Inflate route envelopes per orientation; use the actual hull for movement and physical contacts.
export class VillageTerrain {
    #width;
    #height;
    #blockedRects;
    #landmarks;
    #halfWidth;
    #halfHeight;
    #field;
    #surface;
    #motion;
    constructor({ width, height, blockedRects, landmarks, base, fixedPoint, axis = 'x' }) {
        this.#width = width;
        this.#height = height;
        this.#blockedRects = blockedRects;
        this.#landmarks = landmarks;
        const shape = VillageFrame.shape(base);
        const radius = DMath.hypot(shape.halfWidth, shape.halfHeight);
        // Three immutable route envelopes per grid size. Orientation changes never rebuild a grid.
        const halfWidth = axis === 'wide' ? radius : axis === 'y' ? shape.halfHeight : shape.halfWidth;
        const halfHeight = axis === 'wide' ? radius : axis === 'y' ? shape.halfWidth : shape.halfHeight;
        const polygons = blockedRects.map(({ x, y, w, h }) => ({
            points: VillageHull.rectangle(x - 2 * halfWidth, y - 2 * halfHeight, x + w, y + h),
        }));
        const circles = [];
        for (const { x, y, r } of landmarks) {
            const left = x - 2 * halfWidth;
            const top = y - 2 * halfHeight;
            polygons.push(
                { points: VillageHull.rectangle(left - r, top, x + r, y) },
                { points: VillageHull.rectangle(left, top - r, x, y + r) },
            );
            for (const corner of VillageHull.rectangle(left, top, x, y)) {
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
        this.#field = field;
        this.#surface = new SurfaceMotion(field);
        this.#motion = new MotionResult();
        this.#halfWidth = halfWidth;
        this.#halfHeight = halfHeight;
    }
    segmentClear(x, y, tx, ty) {
        return this.#field.segmentClear(
            x - this.#halfWidth,
            y - this.#halfHeight,
            tx - this.#halfWidth,
            ty - this.#halfHeight,
            0,
            null,
            false,
            0,
        );
    }
    #copyMotion(out) {
        out.x = this.#motion.x + this.#halfWidth;
        out.y = this.#motion.y + this.#halfHeight;
        return out;
    }
    // Authoritative contact uses the real oriented hull, not the pathfinder's route envelope.
    poseClear(pose) {
        return VillageHull.translationClear(
            VillageHull.boxAt(pose),
            pose,
            pose,
            this.#width,
            this.#height,
            this.#blockedRects,
            this.#landmarks,
        );
    }
    sweepClear(from, to) {
        return VillageHull.terrainSweepClear(from, to, this.#width, this.#height, this.#blockedRects, this.#landmarks);
    }
    #reachablePose(from, desired) {
        if (this.sweepClear(from, desired)) return desired;

        // Prefer moving with the current heading, then try turning in place.
        const translated = { x: desired.x, y: desired.y, heading: VillageFrame.heading(from) };
        if (this.sweepClear(from, translated)) return translated;

        const turned = { x: from.x, y: from.y, heading: desired.heading };
        // Eligibility uses the requested heading. The sweep resolves a null or missing heading.
        const requestedTurn = VillageFrame.headingDelta(VillageFrame.heading(from), desired.heading);
        if (Math.abs(requestedTurn) > CONTACT_SLOP && this.sweepClear(from, turned)) {
            return turned;
        }

        let low = 0;
        let high = 1;
        const sample = {};
        for (let i = 0; i < 10; i++) {
            const mid = (low + high) / 2;
            VillageFrame.interpolate(from, desired, mid, sample);
            if (this.sweepClear(from, sample)) low = mid;
            else high = mid;
        }
        return VillageFrame.interpolate(from, desired, low);
    }
    advancePose(from, desired, out) {
        const selected = this.#reachablePose(from, desired);
        out.x = selected.x;
        out.y = selected.y;
        out.heading = selected.heading;
        return out;
    }
    pointClear(x, y) {
        return this.segmentClear(x, y, x, y);
    }
    recover(x, y, out) {
        this.#motion.x = x - this.#halfWidth;
        this.#motion.y = y - this.#halfHeight;
        if (!this.segmentClear(x, y, x, y)) {
            this.#field.nearestExterior(this.#motion.x, this.#motion.y, 0, null, this.#motion);
        }
        return this.#copyMotion(out);
    }
    advance(x, y, tx, ty, out) {
        this.#surface.advance(
            x - this.#halfWidth,
            y - this.#halfHeight,
            tx - this.#halfWidth,
            ty - this.#halfHeight,
            0,
            null,
            false,
            this.#motion,
        );
        return this.#copyMotion(out);
    }
}
