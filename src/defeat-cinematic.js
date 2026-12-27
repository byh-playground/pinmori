// Presentation-only. A defeated solo authority stops advancing, so the
// cinematic must sample the browser clock, never game ticks or saved state.
export class DefeatCinematic {
    #effect = null;
    constructor(durationMs) {
        this.durationMs = durationMs;
        this.reset();
    }

    reset() {
        this.#effect = null;
        this.owner = null;
        this.villageId = null;
        this.status = null;
        this.startedMs = null;
        this.ageMs = null;
    }

    update(owner, villageId, status, now, animate) {
        const continuous = owner === this.owner && villageId === this.villageId;
        const began = continuous && this.status === 'playing' && status === 'defeat' && animate;
        if (!continuous || status !== 'defeat' || !animate) this.startedMs = null;
        if (began) this.startedMs = now;
        this.owner = owner;
        this.villageId = villageId;
        this.status = status;
        this.ageMs = this.startedMs == null ? null : Math.max(0, now - this.startedMs);
        if (this.ageMs != null && this.ageMs >= this.durationMs) {
            this.startedMs = null;
            this.ageMs = null;
        }
        return began;
    }

    beginEffect(effect) {
        this.#effect = effect;
    }

    clearEffect() {
        const hadEffect = this.#effect !== null;
        this.#effect = null;
        return hadEffect;
    }

    effectFrame() {
        if (!this.active || !this.#effect) return null;
        this.#effect.ageMs = this.ageMs;
        return this.#effect;
    }

    get active() {
        return this.ageMs != null;
    }
}
