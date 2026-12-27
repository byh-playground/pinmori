// A replacement campaign becomes authoritative on its first world receipt;
// until then its predecessor remains usable (including after a failed launch).
export class SoloClientSession {
    #active = null;
    #pending = null;
    #control = null;
    #previous = null;

    get active() { return this.#active; }
    get pending() { return this.#pending; }
    launch(client) { this.#previous = this.#active; this.#pending = client; }
    fail(client) {
        if (this.#pending === client) { this.#pending = null; this.#previous = null; }
        if (this.#active === client) this.#active = null;
        client.close();
    }
    promote(client) {
        if (this.#pending !== client) return false;
        const previous = this.#previous;
        this.#previous = null;
        this.#pending = null;
        this.#active = client;
        previous?.close();
        this.#control = null;
        return true;
    }
    control(playing, paused, speed) {
        if (!this.#active) return;
        const key = [playing, paused, speed].join(':');
        if (this.#control === key) return;
        this.#control = key;
        this.#active.setLocalControl({ playing, paused, speed });
    }
    setHidden(hidden) {
        this.#active?.setHidden(hidden);
        this.#pending?.setHidden(hidden);
    }
}
