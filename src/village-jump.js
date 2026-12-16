import { ActorMotion } from './actor-motion.js';
import { villageShape } from './village-footprint.js';

export const VILLAGE_JUMP = Object.freeze({
    minChargeMs: 200,
    maxChargeMs: 1500,
    recoveryMs: 500,
    fullHullLengths: 5,
    heightPerDistance: 1 / 3,
    squash: 16,
    landingMargin: 60,
    momentumHalfLifeMs: 200,
    restitution: 0.65,
});

export class VillageJump {
    static charge(ms) {
        return Math.min(1, Math.max(0, ms / VILLAGE_JUMP.maxChargeMs));
    }

    static distance(base, heldMs) {
        return 2 * villageShape(base).halfWidth * VILLAGE_JUMP.fullHullLengths * this.charge(heldMs);
    }

    static deckHeight(base) {
        return 35 + base.stage * 2;
    }

    static launchSpeed(jump) {
        return ActorMotion.launchSpeed((jump.distance ?? 270) * VILLAGE_JUMP.heightPerDistance);
    }

    static duration(jump) {
        return 2000 * this.launchSpeed(jump) / ActorMotion.gravity;
    }

    static offset(jump, nowMs) {
        const age = nowMs - jump.startedMs;
        if (age <= 0 || age >= this.duration(jump)) return 0;
        return Math.max(0, ActorMotion.vertical(0, this.launchSpeed(jump), age));
    }

    static lift(base, nowMs) {
        return base.jump ? this.offset(base.jump, nowMs) : 0;
    }

    static horizontalSeconds(jump, fromMs, toMs, stepMs) {
        const age = (time) => Math.min(this.duration(jump), Math.max(0, time - jump.startedMs));
        return ActorMotion.airTravel(age(toMs), stepMs) - ActorMotion.airTravel(age(fromMs), stepMs);
    }

    static ready(base, nowMs) {
        return base.hp > 0 && !base.jump && !base.recoil && (base.jumpReadyMs ?? 0) <= nowMs;
    }
}
