import { createGameMetrics, GameReplayRecorder } from '@gamekit/metrics';

// GameKit owns visibility timing, retries, compression and batch limits. Only the
// foreground page touches the metrics adapter; the simulation emits data events.
export class ExpeditionMetrics {
    #current;
    #ended = false;
    #writing = Promise.resolve();
    #metrics;
    constructor(metrics) {
        this.#metrics = metrics;
    }
    static #warn() {
        console.warn('공유 원정 기록을 저장하지 못했습니다.');
    }
    receive(event) {
        if (this.#ended) return;
        try {
            if (event.type === 'region-start') {
                this.#current = this.#metrics.beginMatch(
                    { mode: 'expedition', matchId: event.id, seed: event.seed },
                    GameReplayRecorder,
                );
            } else if (event.type === 'region-replay' && this.#current?.matchId === event.id) {
                const recorder = this.#current;
                this.#current = null;
                this.#writing = this.#writing
                    .then(async () => {
                        const { ticks, reason, truncated } = event.replay;
                        await recorder.prepare(event.replay);
                        await this.#metrics.recordMatch(recorder, { ticks, reason, truncated });
                    })
                    .catch(ExpeditionMetrics.#warn);
            } else if (event.type === 'expedition-ended') {
                this.#ended = true;
                this.#writing = this.#writing.then(() => this.#metrics.dispose()).catch(ExpeditionMetrics.#warn);
            }
        } catch {
            ExpeditionMetrics.#warn();
        }
        return this.#writing;
    }

    static start({ version, locale, isolated }) {
        if (
            isolated ||
            navigator.webdriver ||
            location.protocol !== 'https:' ||
            !['byh-playground.github.io', 'html-classic.itch.zone'].includes(location.hostname)
        )
            return null;
        try {
            const stream = new ExpeditionMetrics(createGameMetrics({ game: 'pinmori', version, locale, live: true }));
            return (event) => stream.receive(event);
        } catch {
            console.warn('공유 원정 지표를 시작할 수 없습니다.');
            return null;
        }
    }
}
