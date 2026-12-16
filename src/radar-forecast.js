import { CONFIG, getCampaignBoard } from './sim.js';
import { rulesOf } from './mode-rules.js';
import { observedDeck, scannedDeck } from './battle-forecast.js';

// One worker per open map. Only the current selection and recommendation can
// occupy the queue. Obsolete replies never change a newer card or game state.
let session;
const running = Object.freeze({ status: 'running' });
const unavailable = Object.freeze({ status: 'unavailable' });

export function resetRadarForecast() {
    if (!session) return;
    clearTimeout(session.timer);
    session.worker?.terminate();
    session = null;
}

export function pruneRadarForecast(ids) {
    if (!session) return;
    if (!ids.length) return resetRadarForecast();
    for (const id of session.pending.keys()) if (!ids.includes(id)) session.pending.delete(id);
}

function dispatch(s) {
    if (s !== session || s.busy || s.failed || !s.pending.size) return;
    const [target, job] = s.pending.entries().next().value;
    s.pending.delete(target);
    const id = ++s.id;
    s.busy = { id, key: job.key };
    s.timer = setTimeout(() => fail(s), 15000);
    try {
        s.worker.postMessage({ id, scenario: job.scenario });
    } catch {
        fail(s);
    }
}

function fail(s) {
    if (s !== session) return;
    clearTimeout(s.timer);
    s.worker?.terminate();
    s.failed = true;
    s.pending.clear();
}

function start(state, board, facility) {
    resetRadarForecast();
    const s = session = { state, board, facility, pending: new Map(), results: new Map(), id: 0 };
    try {
        const url = new URL('./battle-worker.js', import.meta.url);
        url.searchParams.set('sdk', import.meta.resolve('@gamekit/deterministic'));
        s.worker = new Worker(url, { type: 'module', name: 'pinmori-battle' });
        s.worker.onerror = s.worker.onmessageerror = () => fail(s);
        s.worker.onmessage = ({ data }) => {
            if (session !== s || s.failed || data.id !== s.busy?.id) return;
            clearTimeout(s.timer);
            const { key } = s.busy;
            if (s.results.size >= 24) s.results.delete(s.results.keys().next().value);
            s.results.set(key, data.error ? unavailable : { status: 'ready', ...data.result });
            s.busy = null;
            dispatch(s);
        };
    } catch {
        fail(s);
    }
    return s;
}

export function radarForecast(state, point, { cachedOnly = false } = {}) {
    if (!state?.openWorld || !rulesOf(state).soloExpedition || !point?.layout || state.status !== 'playing') return null;
    const board = getCampaignBoard(state);
    const facility = state.buildings.find(b => b.type === 'radar' && b.progress === 1);
    const scan = facility?.scan;
    if (!scan || scan.boardId !== board || (state.tick - scan.tick) * CONFIG.timing.simulationStepMs >= CONFIG.buildings.radar.scanIntervalMs) return null;
    const reading = scan.villages.find(v => v.id === point.id && v.layout === point.layout);
    if (!reading) return null;
    const attached = session?.state === state && session.board === board && session.facility === facility;
    if (cachedOnly && !attached) return null;
    const s = attached ? session : start(state, board, facility);
    if (s.failed) return unavailable;
    if (s.tick !== state.tick || s.revision !== state.revision) {
        s.tick = state.tick;
        s.revision = state.revision;
        s.own = observedDeck(state, state.units, true);
        s.queries = new Map();
    }
    if (!s.queries.has(reading)) {
        const scenario = { a: s.own, b: scannedDeck(reading) };
        s.queries.set(reading, { scenario, key: JSON.stringify(scenario) });
    }
    const job = s.queries.get(reading);
    const cached = s.results.get(job.key);
    if (cachedOnly) return cached ?? null;
    if (cached || s.busy?.key === job.key) {
        s.pending.delete(point.id);
        return cached ?? running;
    }
    s.pending.set(point.id, job);
    dispatch(s);
    return running;
}
