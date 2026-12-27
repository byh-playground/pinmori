import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const sdk = process.env.PINMORI_GAMEKIT_DIR || resolve(root, '.qa-gamekit');
registerHooks({
    resolve(spec, context, next) {
        if (!spec.startsWith('@game/') && !spec.startsWith('@gamekit/')) return next(spec, context);
        const folder = spec.startsWith('@game/') ? resolve(root, 'src') : sdk;
        return { url: pathToFileURL(resolve(folder, spec.split('/')[1] + '.js')).href, shortCircuit: true };
    },
});

const { createDebugSave, withDebugParts } = await import('../src/debug-campaign.js');
const { applyCommand, createGame, restoreGame, snapshotGame, stepGame } = await import('../src/sim.js');

for (const options of [{ seed: -1 }, { level: 6 }, { parts: 0.5 }, { parts: 10_000_000 }])
    assert.throws(() => createDebugSave(options), RangeError);
assert.throws(() => withDebugParts({ mode: 'multiplayer' }, 10), TypeError);
assert.equal(restoreGame(createDebugSave()).resources.parts, 100_000);
for (const [seed, level, parts] of [
    [0, 1, 0],
    [42, 2, 1],
    [271828, 3, 9_999_999],
    [0xffffffff, 5, 0],
]) {
    const save = createDebugSave({ seed, level, parts });
    const state = restoreGame(save);
    assert.equal(state.seed, seed);
    assert.equal(state.tick, 0);
    assert.equal(state.resources.parts, parts);
    assert.deepEqual([state.base.cols, state.base.rows], [4 + level * 2, 3 + level]);
    assert.equal(state.base.maxHp, [0, 1500, 2500, 4500, 4500, 4500][level]);
    assert.equal(state.buildings.find((b) => b.type === 'core').col, state.base.cols / 2 - 1);
}

const options = { seed: 12345, parts: 4800, level: 5 };
const first = createDebugSave(options);
const second = createDebugSave(options);
assert.deepEqual(first, second);
const state = restoreGame(first);
applyCommand(state, { type: 'buildRect', buildingType: 'arm', col: 0, row: 0, w: 4, h: 6 });
assert.equal(state.resources.parts, 0);
stepGame(state);
const checkpoint = snapshotGame(state);
const changed = withDebugParts(checkpoint, 765432);
assert.equal(restoreGame(checkpoint).resources.parts, 0);
assert.equal(restoreGame(changed).resources.parts, 765432);
assert.deepEqual(withDebugParts(changed, 0), checkpoint);
const a = restoreGame(checkpoint);
const b = restoreGame(JSON.parse(JSON.stringify(checkpoint)));
stepGame(a);
stepGame(b);
assert.deepEqual(snapshotGame(a), snapshotGame(b));
assert.equal(createGame({ mode: 'campaign' }).resources.parts, 150);
console.log(
    'Debug expedition: deterministic startup, grid size, wallet isolation and checkpoint replay PASS',
);
