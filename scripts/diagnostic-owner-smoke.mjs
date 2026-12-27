import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const { TickTimingWindow } = await import('../src/multiplayer-tick-metrics.js');
const { MultiplayerDiagnostics } = await import('../src/multiplayer-diagnostics.js');
const { UnitGrowth } = await import('../src/unit-growth.js');
const window = new TickTimingWindow();
const other = new TickTimingWindow();
for (const input of [-1, Infinity, NaN]) window.record(input);
assert.deepEqual(window.snapshot(), other.snapshot());
for (let i = 0; i < 299; i++) window.record(500.049);
assert.equal(window.snapshot(500).withinBudget, null);
window.record(500.049);
assert.equal(window.snapshot(500).p99Ms, 500);
assert.equal(window.snapshot(500).withinBudget, false);
for (let i = 0; i < 601; i++) window.record(10);
assert.deepEqual(window.snapshot(500), {
    samples: 600, p50Ms: 10, p95Ms: 10, p99Ms: 10, maxMs: 10,
    budgetMs: 500, overBudget: 0, withinBudget: true,
});
assert.equal(other.snapshot().samples, 0);

let clock = 0;
const client = new MultiplayerDiagnostics(() => clock);
const independent = new MultiplayerDiagnostics(() => clock);
client.status('playing');
client.epoch(2, 10);
client.send(1, 'move', 10, true);
const cmd = { sequence: 1, playerId: 9, tick: 11 };
clock = 14;
client.commandResponse(cmd, 9);
clock = 20;
client.receive({ toTick: 11, commands: [cmd] }, 9);
clock = 25;
client.applied(1, 11, false);
const snapshot = client.snapshot();
assert.equal(snapshot.inputTiming.sendToAuthoritativeResponse.p99Ms, 14);
assert.equal(snapshot.inputTiming.sendToConfirmedBatch.p99Ms, 20);
assert.equal(snapshot.inputTiming.sendToSimulation.p99Ms, 25);
assert.equal(snapshot.inputTiming.confirmedBatchToSimulation.p99Ms, 5);
assert.deepEqual(snapshot.inputTiming.authoritativeResponseSources, { stream: 1, sealedBatch: 0 });
assert.equal(independent.snapshot().recentInputs.length, 0);
snapshot.recentInputs[0].sequence = 999;
assert.equal(client.snapshot().recentInputs[0].sequence, 1);
assert.equal(UnitGrowth.levelOf({}), 1);
assert.equal(UnitGrowth.power(3), 4);
assert.equal(UnitGrowth.size(20), 2.25);
assert.equal(UnitGrowth.isValidLevel(0), false);
assert.equal(UnitGrowth.isValidLevel(20), true);
assert.equal(UnitGrowth.isValidLevel(21), false);
console.log('Verified isolated tick/client diagnostics, unrounded P99 gate, owner snapshots and unit growth.');
