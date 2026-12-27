import { createGameMetrics, GameReplayRecorder } from '@gamekit/metrics';

// GameKit owns visibility timing, retries, compression and batch limits. Only the
// foreground page touches the metrics adapter; the simulation emits data events.
export function expeditionMetrics(metrics) {
    let current, ended = false;
    let writing = Promise.resolve();
    const warn = () => console.warn('공유 원정 기록을 저장하지 못했습니다.');
    return (event) => {
        if (ended) return;
        try {
            if (event.type === 'region-start') {
                current = metrics.beginMatch({ mode: 'expedition', matchId: event.id, seed: event.seed }, GameReplayRecorder);
            } else if (event.type === 'region-replay' && current?.matchId === event.id) {
                const recorder = current;
                current = null;
                writing = writing.then(async () => {
                    const { ticks, reason, truncated } = event.replay;
                    await recorder.prepare(event.replay);
                    await metrics.recordMatch(recorder, { ticks, reason, truncated });
                }).catch(warn);
            } else if (event.type === 'expedition-ended') {
                ended = true;
                writing = writing.then(() => metrics.dispose()).catch(warn);
            }
        } catch { warn(); }
        return writing;
    };
}

export function startExpeditionMetrics({ version, locale, isolated }) {
    if (isolated || navigator.webdriver || location.protocol !== 'https:' ||
        !['byh-playground.github.io', 'html-classic.itch.zone'].includes(location.hostname)) return null;
    try {
        return expeditionMetrics(createGameMetrics({ game: 'pinmori', version, locale, live: true }));
    } catch {
        console.warn('공유 원정 지표를 시작할 수 없습니다.');
        return null;
    }
}
