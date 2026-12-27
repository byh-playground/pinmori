import { ExpeditionObservation } from './expedition-observations.js';

export class ExpeditionConnectionPublisher {
    #io;
    #net;
    #connectionAt = 0;
    #boardMetricsAt = -Infinity;
    #boardMetrics = [];
    constructor(io, net) {
        this.#io = io;
        this.#net = net;
    }
    report() {
        const time = performance.now();
        if (time - this.#connectionAt < 200) return;
        this.#connectionAt = time;
        if (this.#net.player && time - this.#boardMetricsAt >= 1000) {
            this.#boardMetricsAt = time;
            this.#boardMetrics = ExpeditionObservation.boardMetrics(this.#net.player);
        }
        this.#io.emit({
            type: 'connection',
            id: this.#net.id,
            group: this.#net.group,
            connected: this.#net.connected,
            transitioning: this.#net.transitioning,
            confirmedBacklog: this.#net.confirmedBacklog,
            returning: this.#net.returning,
            returnProgress: this.#net.returnProgress,
            badges: this.#net.badgeMetrics?.(),
            boardMetrics: this.#boardMetrics,
            diagnostics: this.#net.diagnostics?.(),
        });
    }
}
