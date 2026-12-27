export class RelayCounters {
    #totals = {
        sealedTicks: 0,
        inputBytes: 0,
        checkpointBytes: 0,
        checkpointTransfers: 0,
        transitions: 0,
        splits: 0,
        merges: 0,
        abandonedZones: 0,
        liveJoins: 0,
        liveLeaves: 0,
        observerRestarts: 0,
        inputFanoutFrames: 0,
        inputFanoutBytes: 0,
        earlyCommandFrames: 0,
    };
    snapshot() {
        return { ...this.#totals };
    }
    abandon(count) {
        this.#totals.abandonedZones += count;
    }
    restart() {
        this.#totals.observerRestarts++;
    }
    checkpoint(bytes) {
        this.#totals.checkpointTransfers++;
        this.#totals.checkpointBytes += bytes;
    }
    join() {
        this.#totals.liveJoins++;
    }
    depart(count) {
        this.#totals.liveLeaves += count;
    }
    transition(state) {
        this.#totals.transitions++;
        if (state.kind === 'split') this.#totals.splits++;
        if (state.sources.length > 1) this.#totals.merges++;
    }
    seal(count) {
        this.#totals.sealedTicks += count;
    }
    input(bytes) {
        this.#totals.inputBytes += bytes;
    }
    fanout(bytes, early) {
        this.#totals.inputFanoutFrames++;
        this.#totals.inputFanoutBytes += bytes;
        if (early) this.#totals.earlyCommandFrames++;
    }
}
