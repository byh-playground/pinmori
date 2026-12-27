import { deterministicMath as DMath } from './simulation-sdk.js';

export class UnitLocomotion {
    static #owners = new WeakMap();
    #unit;
    static for(unit) {
        let owner = UnitLocomotion.#owners.get(unit);
        if (!owner) { owner = new UnitLocomotion(unit); UnitLocomotion.#owners.set(unit, owner); }
        return owner;
    }
    constructor(unit) { this.#unit = unit; }
    faceDelta(dx, dy) { this.#unit.dir = DMath.atan2(dy, dx); }
    faceTarget(target) { this.faceDelta(target.x - this.#unit.x, target.y - this.#unit.y); }
    directStep(gx, gy, speed, dtMs, settleDistance = 1) {
        const unit = this.#unit;
        const dx = gx - unit.x;
        const dy = gy - unit.y;
        const distance = DMath.hypot(dx, dy);
        if (distance < settleDistance) return { x: unit.x, y: unit.y };
        const stride = Math.min(distance, (speed * dtMs) / 1000);
        this.faceDelta(dx, dy);
        return { x: unit.x + (dx / distance) * stride, y: unit.y + (dy / distance) * stride };
    }
}
