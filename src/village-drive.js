import { CONFIG, FP, VILLAGE_TURN_STALL_MS } from './expedition-config.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { VillageFrame } from './village-frame.js';
import { VILLAGE_JUMP, VillageJump } from './village-jump.js';

// The solver writes fixed-point contact lanes; a village driver accepts the
// solved pose, schedules the blocked-turn recovery, and pays its own drive.
export class VillageDrivers {
    #owners = new WeakMap();
    #port;
    constructor(port) { this.#port = port; }
    for(village) {
        let owner = this.#owners.get(village);
        if (!owner) { owner = new VillageDrive(village, this.#port); this.#owners.set(village, owner); }
        return owner;
    }
}
class VillageDrive {
    #village;
    #port;
    constructor(village, port) { this.#village = village; this.#port = port; }
    #momentum(desired, dtMs, nowMs) {
        const base = this.#village.base;
        const passive = base.recoil;
        if (!base.jump && !passive) return desired;
        const motion = base.jump ?? passive;
        const seconds = base.jump
            ? VillageJump.horizontalSeconds(base.jump, nowMs - dtMs, nowMs, dtMs)
            : dtMs / 1000;
        return {
            x: (base.jump ? base.x : desired.x) + motion.vx * seconds,
            y: (base.jump ? base.y : desired.y) + motion.vy * seconds,
            turnTo: desired.turnTo,
        };
    }
    #decay(dtMs) {
        const base = this.#village.base;
        if (!base.recoil) return;
        const k = DMath.pow(2, -dtMs / VILLAGE_JUMP.momentumHalfLifeMs);
        base.recoil.vx *= k;
        base.recoil.vy *= k;
        if (DMath.hypot(base.recoil.vx, base.recoil.vy) < 1) delete base.recoil;
    }
    plan(state, rt, dtMs) {
        const v = this.#village, base = v.base;
        // Capture before motion, including the first step after restore. This
        // excludes teleporting between boards from the swept orb paths.
        if (base.orbit) {
            rt.orbitStarts ??= new WeakMap();
            let pose = rt.orbitStarts.get(base);
            if (!pose) rt.orbitStarts.set(base, pose = {});
            pose.x = base.x;
            pose.y = base.y;
            pose.heading = VillageFrame.heading(base);
            pose.lift = VillageJump.lift(base, state.elapsedMs - dtMs);
            pose.cols = base.cols;
            pose.rows = base.rows;
            pose.compactGrid = base.compactGrid;
        }
        this.#decay(dtMs);
        const drive = this.#port.drive(v, rt, dtMs);
        const desired = this.#momentum(drive, dtMs, state.elapsedMs);
        const terrain = rt.villageNavigation.for(base).terrain;
        const moving = desired.x !== base.x || desired.y !== base.y;
        let motion = { x:base.x,y:base.y,heading:VillageFrame.heading(base) };
        if (moving || desired.turnTo != null) {
            // Airborne momentum translates the hull; only ground steering can rotate it.
            const targetHeading = base.jump ? motion.heading : VillageFrame.turnHeading(motion.heading, desired.turnTo ?? base.dir, dtMs);
            terrain.advancePose(base, { ...desired, heading:targetHeading }, motion);
            if (desired.march) motion.march = true;
        }
        return motion;
    }
    chargeDrive(next, dtMs) {
        const village = this.#village, base = village.base;
        if (!base.moving || !base.overclock || this.#port.distance(base, next) <= 1 / FP) {
            delete base.overclock;
            return;
        }
        const energy = base.overclock * CONFIG.buildings.engine.energyPerSecond * dtMs / 1000;
        this.#port.spendEngine(village, energy);
    }
    #recoverRoute(rt) {
        const v = this.#village, base = v.base;
        const { portalFor, distance, arrival, setBaseDestination, beginVillageTurnRecovery, stopBlockedVillage } = this.#port;
        if (portalFor(v)) return;
        if (distance(base, base.target) < arrival) { setBaseDestination(base); return; }
        const rerouting = !!base.turnRecovery?.steps;
        const route = rerouting || base.route?.axis === 'wide' ? null : rt.villageNavigation.for(base, 'wide').route(base, base.target);
        if (route) base.route = route;
        else if (!beginVillageTurnRecovery(v, rt)) stopBlockedVillage(v);
    }
    #watchStall(rt, travel, dtMs) {
        const base = this.#village.base;
        if (!base.target || base.jumpAim || base.jump || !(travel < 1 / FP)) { base.turnBlockedMs = 0; return; }
        base.turnBlockedMs = (base.turnBlockedMs ?? 0) + dtMs;
        if (base.turnBlockedMs >= VILLAGE_TURN_STALL_MS) { this.#recoverRoute(rt); base.turnBlockedMs = 0; }
    }
    commit(state, rt, next, dtMs) {
        const base = this.#village.base;
        const { recordVelocity, land } = this.#port;
        const travel = VillageFrame.travelDistance(base, next);
        this.#watchStall(rt, travel, dtMs);
        recordVelocity(rt, base, next, dtMs);
        base.moving=travel>1/FP;
        base.x=next.x;
        base.y=next.y;
        base.heading=next.heading??VillageFrame.heading(base);
        if (base.jump) land(base, state, rt);
    }
}
