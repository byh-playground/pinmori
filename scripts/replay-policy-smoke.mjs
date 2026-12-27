import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const sdk = resolve(root, '.qa-gamekit');
registerHooks({
    resolve(spec, context, next) {
        if (spec.startsWith('@game/'))
            return { url: pathToFileURL(resolve(root, 'src', spec.slice(6) + '.js')).href, shortCircuit: true };
        if (spec.startsWith('@gamekit/'))
            return { url: pathToFileURL(resolve(sdk, spec.slice(9) + '.js')).href, shortCircuit: true };
        return next(spec, context);
    },
});
const {
    createMultiplayerWorld,
    joinMultiplayer,
    stepGame,
    configureMultiplayerRegion,
    restoreMultiplayer,
    serializeMultiplayerCheckpoint,
    snapshotMultiplayer,
} = await import('../src/sim.js');
const { ALL_ZONES } = await import('../src/multiplayer-grid.js');
const { RegionReplayRecorder, ReplayEnvelope, SEGMENT_TICKS } =
    await import('../src/expedition-replay.js');
const { ExpeditionMetrics } = await import('../src/expedition-metrics.js');
const players = [crypto.randomUUID(), crypto.randomUUID()];
let world = createMultiplayerWorld({ seed: 271828, playerId: players[0] });
joinMultiplayer(world, players[1]);
world = configureMultiplayerRegion(
    world,
    { id: 'private-region', epoch: 1, hostId: 'relay', hostKind: 'server', players },
    ALL_ZONES,
    [0],
);
const initial = restoreMultiplayer(snapshotMultiplayer(world));
const records = [];
const owner = new RegionReplayRecorder((e) => records.push(e));
const secondary = [];
const follower = new RegionReplayRecorder((e) => secondary.push(e));
const c = ReplayEnvelope.command({ type: 'move', x: 12500, y: 8850, extra: 'private-data', ticket: 'secret' }, players[1]);
assert.deepEqual(c, { type: 'move', playerId: players[1], x: 12500, y: 8850 });
assert.equal(ReplayEnvelope.command({ type: 'attack', x: 0, y: NaN }, players[0]), null);
let mid;
for (let i = 0; i < SEGMENT_TICKS + 7; i++) {
    const input = i % 50 === 2 ? [c] : [];
    owner.before(world, players[0], null, null, input);
    follower.before(world, players[1], null, null, input);
    stepGame(world, input);
    owner.after(world);
    follower.after(world);
    if (i === 149)
        mid = ReplayEnvelope.checkpointHash(
            serializeMultiplayerCheckpoint(world)
                .replaceAll(players[0], 'seat-1')
                .replaceAll(players[1], 'seat-2')
                .replaceAll('private-region', 'region'),
        );
}
owner.finish(world, 'transition');
owner.finish(world, 'exit');
assert.equal(secondary.length, 0);
const parts = records.filter((e) => e.type === 'region-replay');
assert.equal(parts.length, 2);
assert.deepEqual(
    parts.map(({ replay: r }) => [r.start, r.ticks, r.truncated, r.reason]),
    [
        [0, 300, false, 'interval'],
        [300, 7, true, 'transition'],
    ],
);
const raw = JSON.stringify(records);
for (const sensitive of [
    ...players,
    'private-region',
    'private-data',
    'secret',
    'partyTicket',
    'resumeKey',
    'nickname',
])
    assert.ok(!raw.includes(sensitive));
for (const { id, replay: r } of parts) {
    assert.ok(id.length <= 64);
    const state = restoreMultiplayer(JSON.parse(r.initial));
    for (let i = 0; i < r.ticks; i++) {
        stepGame(state, r.changes.find((c) => c.tick === state.tick)?.commands ?? []);
        if (state.tick === 150) assert.equal(ReplayEnvelope.checkpointHash(serializeMultiplayerCheckpoint(state)), mid);
    }
    assert.equal(ReplayEnvelope.checkpointHash(serializeMultiplayerCheckpoint(state)), r.hash);
}
owner.before(initial, players[0], null, null, []);
assert.equal(new Set(records.filter((r) => r.type === 'region-start').map((r) => r.id)).size, 3);
const failure = new RegionReplayRecorder(() => {
    throw Error('transport failed');
});
failure.before(initial, players[0], null, null, []);
stepGame(initial, []);
failure.finish(initial, 'exit');
assert.equal(initial.tick, 1);
let closed = false;
const failing = new ExpeditionMetrics({
    beginMatch: ({ matchId }) => ({ matchId, prepare: async () => {} }),
    recordMatch: async () => {
        throw Error('unavailable');
    },
    dispose: () => {
        closed = true;
    },
});
for (const rec of records) await failing.receive(rec);
await failing.receive({ type: 'expedition-ended' });
assert.ok(closed);
console.log(
    '300 ticks, independent checkpoint restore, transition, one writer, IDs, privacy and upload failure passed',
);
