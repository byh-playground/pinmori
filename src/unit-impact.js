import { deterministicMath as DMath } from './simulation-sdk.js';
import { ActorMotion } from './actor-motion.js';

export function createUnitImpact(fp, time, config, massOf) {
    const launchSpeed = config.launch.maxSpeed;
    const liftLimit = Math.round(launchSpeed * fp * config.launch.liftRatio);

    function isAirborne(unit) {
        return (unit.z ?? 0) > 0 || (unit.impact?.vzFP ?? 0) > 0;
    }

    function applyImpulse(unit, impulse, groundCap = config.maxSpeed) {
        const prior = unit.impact;
        const { x, y, z = 0 } = impulse;
        const inverseMass = fp / massOf(unit);
        const vx = (prior?.vxFP ?? 0) + x * inverseMass;
        const vy = (prior?.vyFP ?? 0) + y * inverseMass;
        const maxSpeed = z > 0 || isAirborne(unit) ? launchSpeed : groundCap;
        const scale = Math.min(1, maxSpeed * fp / (DMath.hypot(vx, vy) || 1));
        let vzFP = prior?.vzFP;
        if (z !== 0) {
            const previous = vzFP ?? 0;
            // An upward impact cannot reduce a faster voluntary takeoff.
            vzFP = Math.min(Math.max(liftLimit, previous), previous + Math.round(z * inverseMass));
        }
        const remaining = prior
            ? Math.max(prior.remaining, time.start(config.contactMs))
            : time.start(config.durationMs);
        unit.impact = {
            vxFP: Math.round(vx * scale),
            vyFP: Math.round(vy * scale),
            ...(vzFP !== undefined && { vzFP }),
            remainderX: prior?.remainderX ?? 0,
            remainderY: prior?.remainderY ?? 0,
            remaining,
            remainingMs: time.remainingMs(remaining),
            durationMs: config.durationMs,
        };
    }

    function launchArc(unit, dx, dy) {
        if (unit.impact || isAirborne(unit)) return false;
        const distance = DMath.hypot(dx, dy);
        const stepMs = time.stepMs;
        const physicalVz = ActorMotion.launchSpeed(ActorMotion.jumpHeight(distance));
        const halfStep = config.launch.gravity * stepMs / 2000;
        // advanceHeight stores old-step sample velocity. Center this launch so
        // the existing fixed-point integrator samples the same ballistic arc.
        const vzFP = Math.floor((physicalVz - halfStep) * fp);
        if (vzFP <= 0) return false;
        const durationMs = (2000 * (vzFP / fp + halfStep)) / config.launch.gravity;
        const flightMs = Math.ceil(durationMs / stepMs) * stepMs;
        const travel = ActorMotion.airTravel(flightMs, stepMs);
        const scale = Math.min(1 / travel, launchSpeed / distance);
        const remaining = time.start(config.durationMs);
        unit.impact = {
            vxFP: Math.trunc(dx * scale * fp),
            vyFP: Math.trunc(dy * scale * fp),
            vzFP,
            remainderX: 0,
            remainderY: 0,
            remaining,
            remainingMs: time.remainingMs(remaining),
            durationMs: config.durationMs,
        };
        return true;
    }

    function roofLaunch(dx, dy, z, rise) {
        const stepMs = time.stepMs;
        const gravity = config.launch.gravity;
        const vz = ActorMotion.launchSpeed(rise);
        const vzFP = Math.floor((vz - gravity * stepMs / 2000) * fp);
        const centeredVz = vzFP / fp + gravity * stepMs / 2000;
        const durationMs = 1000 * (centeredVz + Math.sqrt(centeredVz ** 2 + 2 * gravity * z)) / gravity;
        const travel = ActorMotion.airTravel(Math.ceil(durationMs / stepMs) * stepMs, stepMs);
        if (DMath.hypot(dx, dy) > travel * launchSpeed) return null;
        const remaining = time.start(config.durationMs);
        return {
            vxFP: Math.trunc(dx * fp / travel),
            vyFP: Math.trunc(dy * fp / travel),
            vzFP,
            remainderX: 0,
            remainderY: 0,
            remaining,
            remainingMs: time.remainingMs(remaining),
            durationMs: config.durationMs,
        };
    }

    function advanceHeight(unit, dtMs) {
        const impact = unit.impact;
        // This stored unit velocity is sampled at the start of its old
        // explicit-Euler step. Use the centered velocity in the shared kernel
        // so existing unit trajectories and replays stay unchanged.
        const gravity = config.launch.gravity * fp;
        const halfStep = gravity * dtMs / 2000;
        const displacement = ActorMotion.vertical(0, impact.vzFP + halfStep, dtMs, gravity);
        const height = Math.round((unit.z ?? 0) * fp) + Math.round(displacement);
        unit.z = Math.max(0, height) / fp;
        impact.vzFP -= Math.round(config.launch.gravity * fp * dtMs / 1000);
        if (unit.z > 0 || impact.vzFP > 0) return false;
        delete impact.vzFP;
        impact.remaining = Math.max(impact.remaining, time.start(config.contactMs));
        impact.remainingMs = time.remainingMs(impact.remaining);
        return true;
    }

    function storeSolvedVelocity(unit, bodies, index, decay, airDecay, groundCap) {
        const airborne = isAirborne(unit);
        const vx = bodies.ivx[index];
        const vy = bodies.ivy[index];
        const scale = Math.min(
            airborne ? airDecay : decay,
            (airborne ? launchSpeed : groundCap) * fp / (DMath.hypot(vx, vy) || 1),
        );
        const vxFP = Math.round(vx * scale);
        const vyFP = Math.round(vy * scale);
        if (!airborne && DMath.hypot(vxFP, vyFP) < config.settleSpeed * fp) {
            delete unit.impact;
            return;
        }
        const impact = (unit.impact ??= {});
        const durationMs = impact.durationMs ?? config.contactMs;
        // The action window can finish while physical momentum is still decaying.
        const remaining = Math.max(1, time.advance(impact.remaining ?? time.start(durationMs)));
        impact.vxFP = vxFP;
        impact.vyFP = vyFP;
        impact.remainderX = bodies.rx[index];
        impact.remainderY = bodies.ry[index];
        impact.remaining = remaining;
        impact.remainingMs = time.remainingMs(remaining);
        impact.durationMs = durationMs;
    }

    function capGroundVelocity(unit) {
        if (!unit.impact || isAirborne(unit)) return;
        const { vxFP, vyFP } = unit.impact;
        const scale = Math.min(1, config.maxSpeed * fp / (DMath.hypot(vxFP, vyFP) || 1));
        unit.impact.vxFP = Math.round(vxFP * scale);
        unit.impact.vyFP = Math.round(vyFP * scale);
    }

    return { isAirborne, applyImpulse, launchArc, roofLaunch, advanceHeight, storeSolvedVelocity, capGroundVelocity };
}
