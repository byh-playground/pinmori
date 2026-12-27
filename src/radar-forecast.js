import { CONFIG, getCampaignBoard } from './sim.js';
import { rulesOf } from './mode-rules.js';
import { DeckObservation } from './battle-forecast.js';

const running = Object.freeze({ status: 'running' });
const unavailable = Object.freeze({ status: 'unavailable' });

// The map owns one disposable worker session. Detached replies/timers cannot mutate its successor.
export class RadarForecastController {
    #session;
    reset() {
        this.#session?.dispose();
        this.#session = null;
    }
    prune(ids) {
        if (!ids.length) this.reset();
        else this.#session?.prune(ids);
    }
    forecast(state, point, { cachedOnly = false } = {}) {
        if (!state?.openWorld || !rulesOf(state).soloExpedition || !point?.layout || state.status !== 'playing')
            return null;
        const board = getCampaignBoard(state);
        const facility = state.buildings.find((b) => b.type === 'radar' && b.progress === 1);
        const scan = facility?.scan;
        if (
            !scan ||
            scan.boardId !== board ||
            (state.tick - scan.tick) * CONFIG.timing.simulationStepMs >= CONFIG.buildings.radar.scanIntervalMs
        )
            return null;
        const reading = scan.villages.find((v) => v.id === point.id && v.layout === point.layout);
        if (!reading) return null;

        if (!this.#session?.matches(state, board, facility)) {
            if (cachedOnly) return null;
            this.reset();
            this.#session = new RadarForecastSession(state, board, facility);
        }
        return this.#session.forecast(state, point, reading, cachedOnly);
    }
}
export class RadarForecastSession {
    #state;
    #board;
    #facility;
    #worker;
    #timer;
    #busy;
    #queries;
    #own;
    #tick;
    #revision;
    #pending = new Map();
    #results = new Map();
    #id = 0;
    #failed = false;
    #closed = false;
    constructor(state, board, facility) {
        this.#state = state;
        this.#board = board;
        this.#facility = facility;
        try {
            const url = new URL('./battle-worker.js', import.meta.url);
            url.searchParams.set('sdk', import.meta.resolve('@gamekit/deterministic'));
            this.#worker = new Worker(url, { type: 'module', name: 'pinmori-battle' });
            this.#worker.onerror = this.#worker.onmessageerror = () => this.#fail();
            this.#worker.onmessage = ({ data }) => this.#receive(data);
        } catch {
            this.#fail();
        }
    }
    matches(state, board, facility) {
        return this.#state === state && this.#board === board && this.#facility === facility;
    }
    dispose() {
        this.#closed = true;
        clearTimeout(this.#timer);
        this.#worker?.terminate();
    }
    prune(ids) {
        for (const id of this.#pending.keys()) if (!ids.includes(id)) this.#pending.delete(id);
    }
    #dispatch() {
        if (this.#closed || this.#busy || this.#failed || !this.#pending.size) return;
        const [target, job] = this.#pending.entries().next().value;
        this.#pending.delete(target);
        const id = ++this.#id;
        this.#busy = { id, key: job.key };
        this.#timer = setTimeout(() => this.#fail(), 15000);
        try {
            this.#worker.postMessage({ id, scenario: job.scenario });
        } catch {
            this.#fail();
        }
    }
    #fail() {
        if (this.#closed) return;
        clearTimeout(this.#timer);
        this.#worker?.terminate();
        this.#failed = true;
        this.#pending.clear();
    }
    #receive(data) {
        if (this.#closed || this.#failed || data.id !== this.#busy?.id) return;
        clearTimeout(this.#timer);
        const { key } = this.#busy;
        if (this.#results.size >= 24) this.#results.delete(this.#results.keys().next().value);
        this.#results.set(key, data.error ? unavailable : { status: 'ready', ...data.result });
        this.#busy = null;
        this.#dispatch();
    }
    forecast(state, point, reading, cachedOnly) {
        if (this.#failed) return unavailable;
        if (this.#tick !== state.tick || this.#revision !== state.revision) {
            this.#tick = state.tick;
            this.#revision = state.revision;
            this.#own = DeckObservation.observed(state, state.units, true);
            this.#queries = new Map();
        }
        if (!this.#queries.has(reading)) {
            const scenario = { a: this.#own, b: DeckObservation.scanned(reading) };
            this.#queries.set(reading, { scenario, key: JSON.stringify(scenario) });
        }
        const job = this.#queries.get(reading);
        const cached = this.#results.get(job.key);
        if (cachedOnly) return cached ?? null;
        if (cached || this.#busy?.key === job.key) {
            this.#pending.delete(point.id);
            return cached ?? running;
        }
        this.#pending.set(point.id, job);
        this.#dispatch();
        return running;
    }
}
