export class ExpeditionLobbyEntry {
    #attempt = 0;
    #pending = false;
    #availability = null;
    #endpoint = null;
    #lastNetwork = null;
    configure(endpoint, availability, onChange) {
        this.#endpoint = endpoint;
        this.#availability = availability;
        availability.subscribe(onChange);
    }
    get endpoint() {
        return this.#endpoint;
    }
    get availability() {
        return this.#availability;
    }
    get pending() {
        return this.#pending;
    }
    get lastNetwork() {
        return this.#lastNetwork;
    }
    begin() {
        this.#pending = true;
        return ++this.#attempt;
    }
    isCurrent(attempt) {
        return attempt === this.#attempt;
    }
    reject() {
        this.#pending = false;
    }
    admitted() {
        this.#pending = false;
        this.#lastNetwork = null;
    }
    close(connection) {
        ++this.#attempt;
        this.#pending = false;
        if (connection) this.#lastNetwork = connection.diagnostics();
    }
}
export class GameFrameWindow {
    #metrics;
    #schedule;
    #reset = false;
    #requested = 0;
    #committed = 0;
    constructor(metrics, schedule) {
        this.#metrics = metrics;
        this.#schedule = schedule;
    }
    restart() {
        this.#reset = true;
    }
    requestSave() {
        this.#requested++;
    }
    commitSave() {
        this.#committed++;
    }
    get storage() {
        return { policy: 'manual-only', manualSaveRequests: this.#requested, manualSaveCommits: this.#committed };
    }
    request(callback) {
        return this.#schedule((timestamp) => {
            if (this.#reset) {
                this.#metrics.clear();
                this.#reset = false;
            }
            this.#metrics.beginFrame(timestamp);
            try {
                callback(timestamp);
            } finally {
                this.#metrics.endFrame();
            }
        });
    }
}
export class ConfirmationChoice {
    #resolve = null;
    get pending() {
        return this.#resolve !== null;
    }
    wait() {
        return new Promise((resolve) => {
            this.#resolve = resolve;
        });
    }
    finish(value, resume) {
        const resolve = this.#resolve;
        this.#resolve = null;
        resume();
        resolve?.(value);
    }
}
