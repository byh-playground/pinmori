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


// Independent RAF cadence for presentation and panel layout, not simulation.
export class PresentationFrames {
    #lastFrame = 0;
    #lastHud = 0;
    #layout = 0;
    #schedule;
    #cancel;
    constructor(schedule, cancel) {
        this.#schedule = schedule;
        this.#cancel = cancel;
    }
    get layoutPending() { return Boolean(this.#layout); }
    renderDelta(timestamp, maxDelta, firstDelta) {
        const delta = this.#lastFrame ? Math.min(maxDelta, Math.max(0, timestamp - this.#lastFrame)) : firstDelta;
        this.#lastFrame = timestamp;
        return delta;
    }
    hudDue(timestamp, interval) {
        if (timestamp - this.#lastHud <= interval) return false;
        this.#lastHud = timestamp;
        return true;
    }
    invalidateHud() { this.#lastHud = 0; }
    resetRenderClock() { this.#lastFrame = 0; }
    requestLayout(callback) {
        if (this.#layout) this.#cancel(this.#layout);
        this.#layout = this.#schedule(() => {
            this.#layout = 0;
            callback();
        });
    }
}

// The camera tracks the local village until a manual view or a saved view takes over.
export class FieldCameraSession {
    #following = true;
    get following() { return this.#following; }
    resume() { this.#following = true; }
    manual() { this.#following = false; }
    restore(following) { this.#following = following; }
}
