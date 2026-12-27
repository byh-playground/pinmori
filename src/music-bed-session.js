// Own the current music-bed handle and one-time buffer preparation. The
// authored score stays with the existing composition callback.
export class MusicBedSession {
    #audio;
    #compose;
    #ready = false;
    #bed = null;
    constructor(audio, compose) {
        this.#audio = audio;
        this.#compose = compose;
    }
    sync({ stopped, debug, hidden, muted, volume }) {
        if (stopped) {
            this.#bed?.stop(0);
            this.#bed = null;
            return;
        }
        const context = this.#audio.context;
        if (this.#bed || debug || hidden || muted || !volume || context?.state !== 'running') return;
        if (!this.#ready) {
            this.#audio.setBuffer('score', this.#compose(context));
            this.#ready = true;
        }
        this.#bed = this.#audio.startBed('score', { fadeMs: 250 });
    }
}
