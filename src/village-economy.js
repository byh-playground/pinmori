export class VillageWallet {
    static #wallets = new WeakMap();
    #resources;
    constructor(snapshot) {
        this.#resources = snapshot;
    }
    static for(resources) {
        let w = this.#wallets.get(resources);
        if (!w) {
            w = new VillageWallet(resources);
            this.#wallets.set(resources, w);
        }
        return w;
    }
    static affordable(resources, cost) {
        return resources.parts >= cost.parts && resources.energy >= cost.energy;
    }
    spend(cost) {
        this.#resources.parts -= cost.parts;
        this.#resources.energy -= cost.energy;
    }
    setParts(value) {
        this.#resources.parts = value;
    }
    addParts(amount) {
        this.#resources.parts += amount;
    }
    payParts(amount) {
        this.#resources.parts -= amount;
    }
    setEnergy(value) {
        this.#resources.energy = value;
    }
    capEnergy(cap) {
        this.#resources.energy = Math.min(cap, this.#resources.energy);
    }
    addEnergy(amount, cap) {
        const previous = this.#resources.energy;
        this.#resources.energy = Math.min(cap, previous + amount);
        return this.#resources.energy - previous;
    }
    refund(refund, cap) {
        this.addParts(refund.parts);
        this.addEnergy(refund.energy, cap);
    }
    retain(fraction, cap) {
        const r = this.#resources;
        r.parts = Math.floor(r.parts * fraction);
        r.energy = Math.min(cap, Math.floor(r.energy * fraction));
    }
}
export class VillageEconomy {
    #history = new WeakMap();
    #settings;
    #writeOwner;
    #readOwner;
    #hasOutput;
    constructor(settings, { writeOwner, readOwner, hasOutput }) {
        this.#settings = settings;
        this.#writeOwner = writeOwner;
        this.#readOwner = readOwner;
        this.#hasOutput = hasOutput;
    }
    spend(state, cost, category) {
        VillageWallet.for(state.resources).spend(cost);
        if (cost.energy && category) this.record(state, category, cost.energy);
    }
    record(state, category, value) {
        if (!this.#hasOutput(state)) return;
        const owner = this.#writeOwner(state);
        let ledger = this.#history.get(owner);
        if (!ledger) {
            ledger = new VillagePowerHistory(this.#settings);
            this.#history.set(owner, ledger);
        }
        ledger.record(state.elapsedMs, category, value);
    }
    rates(state) {
        return (
            this.#history.get(this.#readOwner(state))?.rates(state.elapsedMs) ?? {
                ...VillagePowerHistory.blank(),
                net: 0,
            }
        );
    }
}
export class VillagePowerHistory {
    #sampleMs;
    #windowMs;
    #samples;
    constructor({ energySampleMs, energyWindowMs }) {
        this.#sampleMs = energySampleMs;
        this.#windowMs = energyWindowMs;
        this.#samples = Array(energyWindowMs / energySampleMs).fill(null);
    }
    static blank() {
        return { repair: 0, turret: 0, orbit: 0, engine: 0, magnet: 0, radar: 0, generation: 0 };
    }
    record(elapsed, category, value) {
        const second = Math.floor(elapsed / this.#sampleMs),
            idx = second % this.#samples.length;
        if (this.#samples[idx]?.second !== second) this.#samples[idx] = { second, ...VillagePowerHistory.blank() };
        this.#samples[idx][category] += value;
    }
    rates(elapsed) {
        const rates = VillagePowerHistory.blank(),
            second = Math.floor(elapsed / this.#sampleMs);
        for (const h of this.#samples)
            if (h && second - h.second < this.#samples.length)
                for (const k of Object.keys(rates)) rates[k] += (h[k] * 1000) / this.#windowMs;
        rates.net =
            rates.generation - rates.repair - rates.turret - rates.orbit - rates.engine - rates.magnet - rates.radar;
        return rates;
    }
}
