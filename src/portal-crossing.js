import { PORTAL } from './content.js';

// Identity-keyed handles are transient. Network checkpoints intentionally include waiting,
// retry and yielding decisions, but never the mutable navigation object.
export class PortalCrossings {
    #active = new WeakMap();
    get(key) { return this.#active.get(key); }
    has(key) { return this.#active.has(key); }
    cancel(key) { return this.#active.delete(key); }
    begin(key, portal) {
        const crossing = new PortalCrossing({ ...portal, yielding: new Set(), waiting: false });
        this.#active.set(key, crossing);
        return crossing;
    }
    restore(key, data, nav) {
        this.#active.set(key, new PortalCrossing({ ...data, nav, yielding: new Set(data.yielding) }));
    }
}

class PortalCrossing {
    constructor(fields) { Object.assign(this, fields); }
    networkData() {
        const { nav, yielding, ...data } = this;
        return { ...data, yielding: [...yielding] };
    }
    forkData() { return { ...this, nav: undefined }; }
    acknowledgeHold() {
        if (this.held) {
            this.held = false;
            this.acknowledged = true;
        }
    }
    holdForDanger() { if (!this.acknowledged && !this.waiting) this.held = true; }
    updateRoute(plan, position, nowMs) {
        this.approach = plan.approach;
        this.nav = plan.nav;
        this.navSpec = plan.navSpec;
        this.sampleProgress(position, nowMs);
    }
    sampleProgress({ x, y }, nowMs) {
        this.sample = { x, y };
        this.retryAtMs = nowMs + PORTAL.retryMs;
    }
    wait(nowMs) {
        this.waiting = true;
        if (nowMs !== undefined) this.retryAtMs = nowMs + PORTAL.retryMs;
    }
    resume() { this.waiting = false; }
    clearYielding() { this.yielding.clear(); }
    yieldTo(id) { this.yielding.add(id); }
    isYielding(id) { return this.yielding.has(id); }
}
