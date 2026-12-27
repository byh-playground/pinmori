import { deterministicMath as DMath, DYNAMIC } from './simulation-sdk.js';
import { VILLAGE_JUMP, VillageJump } from './village-jump.js';
import { ActorMotion } from './actor-motion.js';
import { StrikePhysics } from './combat-vitals.js';
import { CONFIG, FP } from './expedition-config.js';
import { VillageCollision } from './village-collision.js';
import { OrbitGeometry } from './orbit.js';
import { VillageFrame, VillageHull } from './village-footprint.js';

export class HullKinematics {
    static airVillageBody(base, next, dtMs, nowMs, contactMs) {
        const { jump } = base;
        const vertical = jump ? VillageJump.verticalAt(jump, contactMs) : { z: 0, vz: 0 };
        const inverseMass = 1 / (base.cols * base.rows);
        return {
            base, jump, inverseMass,
            supported: jump?.vertical?.supported && jump.vertical.atMs === nowMs - dtMs,
            z: vertical.z, vz: vertical.vz,
            vx: (next.x - base.x) * 1000 / dtMs, vy: (next.y - base.y) * 1000 / dtMs,
            displacement: jump ? VillageJump.horizontalSeconds(jump, nowMs - dtMs, nowMs, dtMs) * 1000 / dtMs : 1,
        };
    }
    static supportingBody(a, b, normalZ) {
        if (normalZ > 0.7 && !b.jump) return a;
        if (normalZ < -0.7 && !a.jump) return b;
        return null;
    }
    static airContactImpulse(a, b, n, ms, dtMs) {
        const vx = a.vx - b.vx, vy = a.vy - b.vy, vz = a.vz - b.vz;
        const closing = -(vx * n.x + vy * n.y + vz * n.z);
        const upper = HullKinematics.supportingBody(a, b, n.z);
        const resting = Boolean(upper?.jump && (upper.supported || Math.abs(closing) < 8));
        if (closing <= 0 && !resting) return null;
        const inverseXY = a.inverseMass + b.inverseMass;
        const inverseZ = (a.jump ? a.inverseMass : 0) + (b.jump ? b.inverseMass : 0);
        const up = Math.abs(n.z);
        const inverseNormal = (1 - up * up) * inverseXY + up * up * inverseZ;
        const restitution = VILLAGE_JUMP.restitution * (1 - up) + 0.22 * up;
        const push = (resting ? ActorMotion.gravity * (upper.supported ? dtMs : ms) / 1000 * Math.abs(n.z) : (1 + restitution) * closing) /
            inverseNormal;
        // On the lid, sliding friction transfers lateral momentum in both bodies.
        // Its impulse cannot exceed the available normal force.
        const tx = vx + closing * n.x, ty = vy + closing * n.y, tz = vz + closing * n.z;
        const slip = DMath.hypot(tx, ty, tz);
        const inverseTangent = slip ? ((tx * tx + ty * ty) * inverseXY + tz * tz * inverseZ) / (slip * slip) : 0;
        const friction = inverseTangent ? Math.min(push * (resting ? 0.006 : 0.22) * up, slip / inverseTangent) / slip : 0;
        return { x: n.x * push - tx * friction, y: n.y * push - ty * friction, z: n.z * push - tz * friction, resting };
    }
}

export class HullManifold {
    static exchangeVillageMomentum(a, b, na, nb, dtMs, contact) {
        // No new impact when steering keeps two hulls pressed together.
        if (!a.recoil && !b.recoil && OrbitGeometry.gap(a, b, 0.1) <= 0.1) return;
        const x = contact?.x ?? a.x - b.x;
        const y = contact?.y ?? a.y - b.y;
        const length = DMath.hypot(x, y);
        if (length < (contact ? 1e-9 : 1 / FP)) return;
        const nx = x / length, ny = y / length;
        const avx = (na.x - a.x) * 1000 / dtMs, avy = (na.y - a.y) * 1000 / dtMs;
        const bvx = (nb.x - b.x) * 1000 / dtMs, bvy = (nb.y - b.y) * 1000 / dtMs;
        const closing = (bvx - avx) * nx + (bvy - avy) * ny;
        if (closing <= 0) return;
        const ma = a.cols * a.rows, mb = b.cols * b.rows;
        const impulse = StrikePhysics.collisionImpulse(ma, closing, mb, (1 + VILLAGE_JUMP.restitution) / (1 + CONFIG.impact.restitution));
        for (const [base, sign, mass] of [[a, 1, ma], [b, -1, mb]]) {
            const vx = base.recoil?.vx ?? 0, vy = base.recoil?.vy ?? 0;
            const speed = sign * impulse / mass;
            const motion = (base.recoil ??= {});
            motion.vx = Math.round((vx + nx * speed) * FP) / FP;
            motion.vy = Math.round((vy + ny * speed) * FP) / FP;
        }
        return impulse;
    }
    static applyAirContact(body, impulse, sign, n, nowMs, contactMs, anchor, againstGround) {
        const { base, jump, inverseMass, displacement } = body;
        const ratio = sign * inverseMass;
        if (displacement > 0 && (jump || DMath.hypot(impulse.x, impulse.y) > 1e-6)) {
            const motion = jump ?? (base.recoil ??= {});
            motion.vx = Math.round((body.vx + impulse.x * ratio) * FP / displacement) / FP;
            motion.vy = Math.round((body.vy + impulse.y * ratio) * FP / displacement) / FP;
            if (jump) jump.bounced = true;
        }
        if (!jump || Math.abs(n.z) < 1e-6 || anchor.has(base)) return;
        const dt = nowMs - contactMs;
        const vz0 = body.vz + impulse.z * ratio;
        const z = Math.max(0, ActorMotion.vertical(body.z, vz0, dt));
        const vz = vz0 - ActorMotion.gravity * dt / 1000;
        // If a small hop comes back to the supporting deck within this tick,
        // leave it on the surface; the next fixed step handles gravity and sliding.
        const supported = againstGround && sign * n.z > 0 && (impulse.resting || z < body.z);
        anchor.set(base, { atMs: nowMs, z: supported ? body.z + n.depth * Math.abs(n.z) : z, vz: supported ? 0 : vz, supported });
    }
    static airContactRemainder(rt, body, pose, impulse, sign, ms) {
        const ratio = sign * body.inverseMass;
        const x = pose.x + (body.vx + impulse.x * ratio) * ms / 1000;
        const y = pose.y + (body.vy + impulse.y * ratio) * ms / 1000;
        const out = { ...pose };
        rt.villageNavigation.for(body.base).terrain.advancePose({ ...body.base, ...pose }, { ...pose, x, y }, out);
        return out;
    }
    static solveAirVillageContact(bases, motions, rt, i, j, nowMs, dtMs, anchor) {
        const a = bases[i].base, b = bases[j].base;
        const na = motions[i], nb = motions[j];
        if (VillageHull.motionClear(a, na, b, nb) && !VillageHull.separation(a, b) &&
            !VillageHull.separation({ ...a, ...na }, { ...b, ...nb })) return;
        const start = nowMs - dtMs;
        const contact = VillageCollision.firstContact(a, na, b, nb, start, dtMs);
        if (!contact) return;
        const { t, normal } = contact;
        const atMs = start + t * dtMs;
        const pa = HullKinematics.airVillageBody(a, na, dtMs, nowMs, atMs);
        const pb = HullKinematics.airVillageBody(b, nb, dtMs, nowMs, atMs);
        const impulse = HullKinematics.airContactImpulse(pa, pb, normal, nowMs - atMs, dtMs);
        if (!impulse) return;
        if (!impulse.resting && t > 0)
            rt.hullHits.push({ a, b, impulse: DMath.hypot(DMath.hypot(impulse.x, impulse.y), impulse.z) });
        HullManifold.applyAirContact(pa, impulse, 1, normal, nowMs, atMs, anchor, !b.jump);
        HullManifold.applyAirContact(pb, impulse, -1, normal, nowMs, atMs, anchor, !a.jump);
        motions[i] = HullManifold.airContactRemainder(rt, pa, VillageFrame.interpolate(a, na, t), impulse, 1, nowMs - atMs);
        motions[j] = HullManifold.airContactRemainder(rt, pb, VillageFrame.interpolate(b, nb, t), impulse, -1, nowMs - atMs);
    }
    static #resolvePenetration(bases, motions, rt, i, j, dtMs) {
        const a = bases[i].base, b = bases[j].base;
        // Existing hull overlap is legal in old saves and during expansion. A separating move is not a new hit.
        const overlap = VillageHull.separation({ ...a, ...motions[i] }, { ...b, ...motions[j] });
        if (!overlap) return;
        HullManifold.exchangeVillageMomentum(a, b, motions[i], motions[j], dtMs, overlap);
        const first = VillageFrame.travelDistance(a, motions[i]) > 0 ? i : j;
        for (const k of [first, first === i ? j : i]) {
            const sign = k === i ? 1 : -1, base = bases[k].base, at = motions[k];
            const next = { ...at, x: at.x + sign * overlap.x, y: at.y + sign * overlap.y };
            if (rt.villageNavigation.for(base).terrain.poseClear({ ...base, ...next })) { motions[k] = next; break; }
        }
    }
    static #resolveSweep(bases, motions, rt, i, j, dtMs) {
        const a = bases[i].base, b = bases[j].base, na = motions[i], nb = motions[j];
        if (VillageHull.motionClear(a, na, b, nb)) return;
        let low = 0, high = 1;
        for (let k = 0; k < 10; k++) {
            const mid = (low + high) / 2;
            if (VillageHull.motionClear(a, VillageFrame.interpolate(a, na, mid), b, VillageFrame.interpolate(b, nb, mid))) low = mid;
            else high = mid;
        }
        const ca = VillageFrame.interpolate(a, na, high), cb = VillageFrame.interpolate(b, nb, high);
        const impulse = HullManifold.exchangeVillageMomentum(a, b, na, nb, dtMs, VillageHull.separation({ ...a, ...ca }, { ...b, ...cb }));
        if (impulse && OrbitGeometry.gap(a, b, 0.1) > 0.1) rt.hullHits.push({ a, b, impulse });
        motions[i] = VillageFrame.interpolate(a, na, low);
        motions[j] = VillageFrame.interpolate(b, nb, low);
    }
    // One coupled fixed-step solve in deterministic pair order. The candidate poses, typed lanes and
    // hull-hit output are frame-owned scratch, intentionally not cloned or wrapped per candidate pair.
    static separateVillagePositions(bases, motions, rt, dtMs, nowMs) {
        rt.hullHits ??= [];
        rt.hullHits.length = 0;
        const anchor = new Map();
        for (let i = 0; i < bases.length; i++) for (let j = i + 1; j < bases.length; j++) {
            const a = bases[i].base, b = bases[j].base;
            if (a.jump || b.jump) HullManifold.solveAirVillageContact(bases, motions, rt, i, j, nowMs, dtMs, anchor);
            else if (VillageHull.separation(a, b)) HullManifold.#resolvePenetration(bases, motions, rt, i, j, dtMs);
            else HullManifold.#resolveSweep(bases, motions, rt, i, j, dtMs);
        }
        for (const [base, vertical] of anchor) base.jump.vertical = vertical;
    }
    static unitHullContact(rt, base, next, unit, endpoint, bodies, index) {
        VillageHull.unitMotion(base, next, unit, endpoint, unit.radius, rt.motion);
        if (bodies && bodies.flags[index] & DYNAMIC) {
            const { nx, ny } = rt.motion;
            const inward = bodies.ivx[index] * nx + bodies.ivy[index] * ny;
            if (inward < 0) {
                bodies.ivx[index] -= Math.round(inward * nx);
                bodies.ivy[index] -= Math.round(inward * ny);
            }
        }
        if (rt.motion.x === endpoint.x && rt.motion.y === endpoint.y) return endpoint;
        const x = rt.motion.x,
            y = rt.motion.y;
        rt.surface.advance(unit.x, unit.y, x, y, unit.radius, null, false, rt.motion);
        return { x: rt.motion.x, y: rt.motion.y };
    }
    static recordVelocity(rt, body, next, dtMs) {
        const v = rt.contactVelocity.get(body) ?? {};
        v.x = (next.x - body.x) * 1000 / dtMs;
        v.y = (next.y - body.y) * 1000 / dtMs;
        rt.contactVelocity.set(body, v);
    }
}
