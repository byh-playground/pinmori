// A replacement campaign becomes authoritative on its first world receipt;
// until then its predecessor remains usable (including after a failed launch).
export class SoloClientSession {
    #active = null;
    #pending = null;
    #control = null;
    #finishLaunch = null;

    get active() { return this.#active; }
    get pending() { return this.#pending; }
    launch(client) {
        if (this.#pending) throw new Error('Campaign launch already in progress');
        this.#pending = client;
        return new Promise((resolve) => {
            this.#finishLaunch = resolve;
        });
    }
    #completeLaunch(promoted) {
        this.#pending = null;
        this.#finishLaunch(promoted);
        this.#finishLaunch = null;
    }
    fail(client) {
        if (this.#pending === client) this.#completeLaunch(false);
        if (this.#active === client) this.#active = null;
        client.close();
    }
    promote(client) {
        if (this.#pending !== client) return false;
        const previous = this.#active;
        this.#active = client;
        previous?.close();
        this.#control = null;
        this.#completeLaunch(true);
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
