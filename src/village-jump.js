export const VILLAGE_JUMP = Object.freeze({
    minChargeMs: 200,
    maxChargeMs: 600,
    flightMs: 500,
    recoveryMs: 500,
    minDistance: 75,
    maxDistance: 225,
    height: 90,
    squash: 16,
    landingMargin: 60,
    momentumHalfLifeMs: 200,
    restitution: 0.65,
});

export class VillageJump {
    static charge(ms) {
        const { minChargeMs, maxChargeMs } = VILLAGE_JUMP;
        return Math.min(1, Math.max(0, (ms - minChargeMs) / (maxChargeMs - minChargeMs)));
    }

    static progress(startedMs, nowMs) {
        return Math.min(1, Math.max(0, (nowMs - startedMs) / VILLAGE_JUMP.flightMs));
    }

    static offset(startedMs, nowMs) {
        const t = this.progress(startedMs, nowMs);
        return VILLAGE_JUMP.height * 4 * t * (1 - t);
    }
}
