import { CONFIG, FP } from './expedition-config.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { FactionRelations } from './content.js';
import { VillageFrame } from './village-frame.js';
import { VillageHull } from './village-hull.js';
import { StrikePhysics } from './combat-vitals.js';

// BoardPhysics HAS-A contact frame; no fork, save, or render layer can retain another board's contacts.
export class RamContactFrame {
    #rt; #drivers = []; #contacts = []; #hulls = []; #lift = new Set();
    constructor(runtime) { this.#rt = runtime; }
    begin(size) {
        this.#drivers.length = size;
        this.#contacts.length = this.#hulls.length = 0;
        this.#lift.clear();
    }
    drive(index, active) { this.#drivers[index] = active; }
    isDriving(index) { return this.#drivers[index]; }
    lifts(index) { return this.#lift.has(index); }

    // Bound the motor before pair resolution so it cannot strike through an occupied deck.
    boundByHull(bases, motions, unit, i, dtMs) {
        const rt = this.#rt;
        const bodies = rt.solver.bodies;
        const vx = bodies.ivx[i] / FP, vy = bodies.ivy[i] / FP;
        let end = { x: unit.x + vx * dtMs / 1000, y: unit.y + vy * dtMs / 1000 };
        for (let j = 0; j < bases.length; j++) {
            const { base } = bases[j];
            if (rt.movementHulls[j].liftMin > (unit.z ?? 0) + 2 * unit.radius) continue;
            const next = motions[j];
            const reach = DMath.hypot(unit.x - end.x, unit.y - end.y) + unit.radius + VillageFrame.travelDistance(base, next);
            if (VillageHull.distance(base, unit) > reach) continue;
            VillageHull.unitMotion(base, next, unit, end, unit.radius, rt.motion);
            const { x, y, nx, ny } = rt.motion;
            if (DMath.hypot(x - end.x, y - end.y) < 1 / FP) continue;
            end = { x, y };
            const closing = -(vx * nx + vy * ny);
            if (closing > 0) {
                this.#hulls[i] = { base, x, y, nx, ny, closing };
            }
        }
        if (!this.#hulls[i]) return;
        bodies.ivx[i] = Math.round((end.x - unit.x) * FP * 1000 / dtMs);
        bodies.ivy[i] = Math.round((end.y - unit.y) * FP * 1000 / dtMs);
    }

    static mayHit(source, target) {
        const attack = source.special;
        return target.hp > 0 && FactionRelations.opponents(source, target) && !attack.hitIds.includes(target.id);
    }

    #record(source, target, x, y, nx, ny, impulse, closing) {
        source.special.hitIds.push(target.id);
        this.#contacts.push({ source, target, x, y, nx, ny, impulse, closing });
    }

    static contactGain(bodies, index, nx, ny, impulse) {
        const vx = bodies.vx[index], vy = bodies.vy[index];
        const along = vx * nx + vy * ny;
        const sideways = vx * ny - vy * nx;
        const cap = CONFIG.impact.launch.maxSpeed;
        // Bound the receiving velocity before the solver spends the remainder of the tick.
        const room = Math.sqrt(Math.max(0, cap * cap - sideways * sideways)) - along;
        const available = Math.max(0, room - 1 / FP) * bodies.mass[index];
        const gain = CONFIG.impact.launch.ramGain;
        return Math.min(gain, available / impulse);
    }

    solve(state, movers, ev) {
        const rt = this.#rt;
        const { i, j, nx, ny } = ev;
        if (j < 0 || ev.stuck || (!this.#drivers[i] && !this.#drivers[j])) return false;
        const a = movers[i], b = movers[j];
        const hitA = this.#drivers[j] && RamContactFrame.mayHit(b, a);
        const hitB = this.#drivers[i] && RamContactFrame.mayHit(a, b);
        if (!hitA && !hitB) return false;
        const closing = rt.solver.closing(ev);
        if (closing <= 0) return false;
        const bodies = rt.solver.bodies;
        const ax = bodies.x[i] / FP, ay = bodies.y[i] / FP;
        const bx = bodies.x[j] / FP, by = bodies.y[j] / FP;
        // A village has a separate hull sweep from the circular-body solver.
        for (const { base } of state.villages) {
            if (VillageHull.segmentDistance(base, ax, ay, bx, by) <= 0) return false;
        }
        const restitution = CONFIG.impact.restitution;
        const expected = (1 + restitution) * closing / (1 / bodies.mass[i] + 1 / bodies.mass[j]);
        const gainA = hitA ? RamContactFrame.contactGain(bodies, i, nx, ny, expected) : 1;
        const gainB = hitB ? RamContactFrame.contactGain(bodies, j, -nx, -ny, expected) : 1;
        const impulse = rt.solver.exchange(ev, restitution, gainA, gainB);
        if (hitA && impulse * gainA > 0) this.#lift.add(i);
        if (hitB && impulse * gainB > 0) this.#lift.add(j);
        if (hitA) this.#record(b, a, ax - nx * a.radius, ay - ny * a.radius, nx, ny, impulse * gainA);
        if (hitB) this.#record(a, b, bx + nx * b.radius, by + ny * b.radius, -nx, -ny, impulse * gainB);
        return true;
    }

    finish(unit, index, endpoint) {
        const rt = this.#rt;
        const contact = this.#hulls[index];
        if (!contact || DMath.hypot(endpoint.x - contact.x, endpoint.y - contact.y) > 2 / FP) return;
        const { base, nx, ny, closing } = contact;
        const bodies = rt.solver.bodies;
        const inward = bodies.ivx[index] * nx + bodies.ivy[index] * ny;
        // Keep the solved tangent velocity and reflect the incoming normal at the hull.
        const rebound = closing * CONFIG.impact.restitution * FP - inward;
        bodies.ivx[index] += Math.round(nx * rebound);
        bodies.ivy[index] += Math.round(ny * rebound);
        if (RamContactFrame.mayHit(unit, base)) {
            this.#record(unit, base, endpoint.x - nx * unit.radius, endpoint.y - ny * unit.radius, -nx, -ny, 0, closing);
        }
    }

    apply(state, damage, attackEffect) {
        for (const { source, target, x, y, nx, ny, impulse, closing } of this.#contacts) {
            if (target.hp <= 0) continue;
            const dir = DMath.atan2(ny, nx);
            const delivered = target.isCore
                ? StrikePhysics.collisionImpulse(StrikePhysics.mass(source), closing, target.cols * target.rows, 1) : impulse;
            if (!(delivered > 0)) continue;
            damage(state, target, StrikePhysics.damage(delivered), source, {
                kind: 'charge',
                origin: { x, y },
                ...(target.isCore ? { impulseAngle: dir, transferred: delivered } : { solvedImpulse: delivered }),
            });
            attackEffect(state, 'special-impact', 'charger', source.id, x, y, {
                z: target.z ?? 0,
                targetId: target.id,
                dir,
                side: source.side,
                radius: source.radius,
                durationMs: 360,
            });
        }
    }
}
