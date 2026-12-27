import { deterministicMath as DMath } from './simulation-sdk.js';
import { VillageHull, VillageFrame } from './village-footprint.js';

export const ORBIT_CLEARANCE_Z = 15;

const TAU = 2 * Math.PI;

export class OrbitMotion {
    static radius(base, clearance) {
        const { halfWidth, halfHeight } = VillageFrame.shape(base);
        return DMath.hypot(halfWidth, halfHeight) + clearance;
    }

    static advance(base, state, weapon, powered, desiredClearance, dtMs) {
        const from = state?.clearance ?? weapon.idleClearance;
        const dt = dtMs / 1000;
        // Critically damped radial spring: retain velocity under retargeting,
        // not a constant-speed step that snaps to a stop at its destination.
        const damping = 1000 / weapon.radiusResponseMs;
        const error = from - desiredClearance;
        const travel = (state?.radialVelocity ?? 0) + damping * error;
        const settle = DMath.exp(-damping * dt);
        const free = desiredClearance + (error + travel * dt) * settle;
        const clearance = Math.max(weapon.orbRadius, Math.min(weapon.range, free));
        const radialVelocity = clearance === free ? (travel - damping * (error + travel * dt)) * settle : 0;
        // The motor applies torque toward cruising speed; unpowered drag takes
        // longer to coast down. Integrate distance, not just end-of-tick speed.
        const speed = state?.speed ?? weapon.idleSpeed;
        const target = powered ? weapon.activeSpeed : weapon.idleSpeed;
        const response = (powered ? weapon.spinUpMs : weapon.coastMs) / 1000;
        const alpha = -DMath.expm1(-dt / response);
        const distance = target * dt + (speed - target) * response * alpha;
        const radius = this.radius(base, (from + clearance) / 2);
        const advance = distance / (TAU * radius);
        return {
            phase: ((state?.phase ?? 0) + advance) % 1, advance, clearance, radialVelocity,
            speed: speed + (target - speed) * alpha,
        };
    }

    static point(x, y, radius, phase, out = {}) {
        const angle = phase * TAU;
        out.x = x + DMath.cos(angle) * radius;
        out.y = y + DMath.sin(angle) * radius;
        return out;
    }

    static sweep(from, to, phase, advance, t, out) {
        return this.point(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t,
            from.radius + (to.radius - from.radius) * t, phase + advance * t, out);
    }
}

export class OrbitGeometry {
    static points(base, clearance, phase, count, out = []) {
        const radius = OrbitMotion.radius(base, clearance);
        out.length = count;
        for (let i = 0; i < count; i++)
            OrbitMotion.point(base.x, base.y, radius, phase + i / count, out[i] ??= {});
        return out;
    }

    // For two separated rectangular decks, at least one of the nearest points is
    // a corner. Project both sets of corners so rotations cannot hide a close edge.
    static #cornerGap(from, to, shape, point) {
        let gap = Infinity;
        for (let i = 0; i < 4; i++) {
            const x = i & 1 ? shape.halfWidth : -shape.halfWidth;
            const y = i & 2 ? shape.halfHeight : -shape.halfHeight;
            gap = Math.min(gap, VillageHull.distance(to, VillageFrame.toWorld(from, x, y, point)));
        }
        return gap;
    }

    static gap(base, enemy, range) {
        if (!enemy.isCore) return VillageHull.distance(base, enemy) - enemy.radius;
        const a = VillageFrame.shape(base), b = VillageFrame.shape(enemy);
        const reach = DMath.hypot(a.halfWidth, a.halfHeight) + DMath.hypot(b.halfWidth, b.halfHeight) + range;
        if ((base.x - enemy.x) ** 2 + (base.y - enemy.y) ** 2 > reach ** 2) return Infinity;
        const point = {};
        return Math.min(OrbitGeometry.#cornerGap(base, enemy, a, point), OrbitGeometry.#cornerGap(enemy, base, b, point));
    }

    static targetClearance(base, enemy) {
        const target = enemy.isCore ? VillageHull.exterior(enemy, base) : enemy;
        return DMath.hypot(target.x - base.x, target.y - base.y) - OrbitMotion.radius(base, 0);
    }
}
