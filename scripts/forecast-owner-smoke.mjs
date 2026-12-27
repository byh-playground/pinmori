import assert from 'node:assert/strict';
import './lib/game-imports.mjs';
const { RadarForecastSession } = await import('../src/radar-forecast.js');
const workers = [];
globalThis.Worker = class {
    jobs = [];
    postMessage(job) {
        this.jobs.push(job);
    }
    terminate() {
        this.terminated = true;
    }
    constructor() {
        workers.push(this);
    }
};
const home = { tick: 120, revision: 1, units: [], base: { rows: 6, cols: 6, hp: 100, maxHp: 100 }, buildings: [] };
const target = { id: 7, layout: [], rows: 5, cols: 5 };
const facility = {},
    session = new RadarForecastSession(home, 4, facility),
    w = workers[0];
assert.equal(session.matches(home, 4, facility), true);
assert.equal(session.matches({ ...home }, 4, facility), false);
assert.equal(session.forecast(home, target, target, true), null);
assert.equal(w.jobs.length, 0);
assert.equal(session.forecast(home, target, target, false).status, 'running');
assert.equal(session.forecast(home, target, target, false).status, 'running');
assert.equal(w.jobs.length, 1);
w.onmessage({ data: { id: 99, result: { winner: 'wrong' } } });
assert.equal(session.forecast(home, target, target, true), null);
w.onmessage({ data: { id: 1, result: { winner: 'blue' } } });
assert.deepEqual(session.forecast(home, target, target, true), { status: 'ready', winner: 'blue' });
const target2 = { ...target, id: 8, cols: 7 };
session.forecast(home, target2, target2, false);
const late = w.onmessage;
session.dispose();
assert.equal(w.terminated, true);
const fresh = new RadarForecastSession(home, 4, facility);
late({ data: { id: 2, result: { winner: 'old' } } });
assert.equal(fresh.forecast(home, target2, target2, true), null);
workers[1].onerror();
assert.equal(fresh.forecast(home, target, target, false).status, 'unavailable');
fresh.dispose();
console.log(
    'Radar session: cache-only does not dispatch; duplicate selects coalesce; mismatched/late answers do not replace the new mirror; fail remains unavailable.',
);
