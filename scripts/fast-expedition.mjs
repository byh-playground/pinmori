import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import './lib/game-imports.mjs';
import { openingJump } from './lib/opening-jump.mjs';

const { values } = parseArgs({ options: {
    seed: { type: 'string', default: '271828' },
    seconds: { type: 'string', default: '180' },
    verify: { type: 'boolean' },
    stay: { type: 'boolean' },
} });
const seed = Number(values.seed);
const seconds = Number(values.seconds);
assert(Number.isSafeInteger(seed) && seed > 0 && seed <= 0xffffffff, 'Expected a positive 32-bit seed');
assert(Number.isSafeInteger(seconds) && seconds > 0, 'Expected positive whole seconds');
const { createGame, stepGame, snapshotGame, CONFIG, getRectPreview } = await import('@game/sim');
const { createForecast } = await import('@game/forecast');
const { isUnlocked } = await import('@game/challenges');

const start = performance.now();
const source = createGame({ seed });
const run = createForecast(source);
const inputs = new Map();
const build = { type: 'buildRect', buildingType: 'ram', col: 0, row: 0, w: 2, h: 2 };
const machine = s => s.buildings.find(b => b.type === 'ram');
const reached = {};
const price = CONFIG.buildings.ram.cost.parts;
function commands(s) {
    let input = openingJump(s);
    if (isUnlocked(s, 'ram')) {
        if (reached.unlock == null) {
            reached.unlock = s.tick;
            if (!values.stay) input = { type: 'move', x: source.base.x, y: source.base.y };
        }
        if (!machine(s) && s.resources.parts >= price) {
            const quote = getRectPreview(s, 'ram', build.col, build.row, build.w, build.h);
            assert(quote.ok, 'Cannot install ram: ' + quote.code);
            reached.purchase = s.tick;
            input = build;
        }
    }
    if (!input) return [];
    inputs.set(s.tick, structuredClone(input));
    return [input];
}

const complete = s => machine(s)?.progress === 1;
const ticks = run.advance(seconds * CONFIG.tickRate, { commands, until: complete });
const elapsed = (performance.now() - start) / 1000;
const duration = ticks / CONFIG.tickRate;
const s = run.state;
console.log({ seed, stay: !!values.stay, ticks, ...reached, parts: s.resources.parts, status: s.status });
console.log(duration.toFixed(1) + ' game seconds in ' + elapsed.toFixed(3) +
    's (' + (duration / elapsed).toFixed(1) + 'x, excluding Node startup and verification)');
assert.equal(source.tick, 0);
assert(complete(s), 'Ram not completed. Check unlock, parts and status above, or increase --seconds.');
assert.equal(machine(s).invested.parts, price);
if (values.verify) {
    // Replay the exact recorded commands with presentation output enabled.
    for (let tick = 0; tick < ticks; tick++) {
        const input = inputs.get(tick);
        stepGame(source, input ? [input] : []);
        assert.equal(source.tick, tick + 1);
        assert.equal(isUnlocked(source, 'ram'), source.tick >= reached.unlock);
        assert.equal(complete(source), source.tick === ticks);
    }
    assert.deepEqual(snapshotGame(source), snapshotGame(s), 'Gameplay diverged');
    console.log('Live and forecast unlock tick, completion tick and final save match');
}
