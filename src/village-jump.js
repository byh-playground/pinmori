import { villageShape } from './village-footprint.js';

export const VILLAGE_JUMP = Object.freeze({
    minChargeMs: 200,
    maxChargeMs: 1500,
    flightMs: 500,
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

    static progress(startedMs, nowMs) {
        return Math.min(1, Math.max(0, (nowMs - startedMs) / VILLAGE_JUMP.flightMs));
    }

    static offset(jump, nowMs) {
        const t = this.progress(jump.startedMs, nowMs);
        const peak = jump.distance === undefined ? 90 : jump.distance * VILLAGE_JUMP.heightPerDistance;
        return peak * 4 * t * (1 - t);
    }

    static ready(base, nowMs) {
        return base.hp > 0 && !base.jump && !base.recoil && (base.jumpReadyMs ?? 0) <= nowMs;
    }
}
