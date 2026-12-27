// Reuse the GameKit pin verified by npm run prepare:relay.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const sdk = process.env.PINMORI_GAMEKIT_DIR || resolve(root, '.qa-gamekit');
registerHooks({
    resolve(spec, context, next) {
        if (spec.startsWith('@game/')) {
            const url = pathToFileURL(resolve(root, 'src', spec.slice(6) + '.js'));
            return { url: url.href, shortCircuit: true };
        }
        if (spec.startsWith('@gamekit/')) {
            const url = pathToFileURL(resolve(sdk, spec.slice(9) + '.js'));
            return { url: url.href, shortCircuit: true };
        }
        return next(spec, context);
    },
});

const { createBattleWorld, stepGame } = await import('@game/sim');
const { ForecastBattle, DeckObservation } = await import('../src/battle-forecast.js');
const { TacticalStudies } =
    await import('../src/tactical-forecast.js');
const { machinePlans, GridRectangle } = await import('../src/rect-build.js');

function deck(type) {
    const buildings = [{ type: 'core', col: 4, row: 2, count: 0 }];
    if (type) {
        const [w, h] = machinePlans.find((plan) => plan[2].includes(type));
        buildings.push({ type, col: 0, row: 0, cells: GridRectangle.cells(2 * w, 2 * h) });
    }
    return { cols: 10, rows: 6, buildings };
}
const plain = { a: deck(), b: deck() };
const gap = (trial) => trial.world.villages[1].base.x - trial.world.villages[0].base.x;
assert.equal(gap(TacticalStudies.beginBattle(plain)), 750);

for (const weapon of ['ram', 'ring', 'saw', 'drum', 'vertical'])
    for (const side of ['a', 'b']) {
        const scenario = { ...plain, [side]: deck(weapon) };
        const normal = new ForecastBattle(scenario);
        const trial = TacticalStudies.beginBattle(scenario);
        assert.equal(gap(normal), 750);
        assert(gap(trial) < 750);
        const [ours, theirs] = side === 'a' ? trial.world.villages : [...trial.world.villages].reverse();
        const start = ours.base.x,
            hp = theirs.base.hp;
        assert.equal(ours.buildings[1].type, weapon);
        for (let i = 0; i < 36; i++) stepGame(trial.world);
        assert.notEqual(ours.base.x, start);
        assert(theirs.base.hp < hp, weapon + ' must hit the opposing core in a short forecast');
        const replay = TacticalStudies.beginBattle(structuredClone(scenario));
        for (let i = 0; i < 36; i++) stepGame(replay.world);
        assert.deepEqual(trial.result(), replay.result());
    }

// A booster needs enough room for its actual drive cycle.
const boost = TacticalStudies.beginBattle({ a: deck('boost'), b: deck() });
assert.equal(gap(boost), 750);
const start = boost.world.base.x;
for (let i = 0; i < 10; i++) stepGame(boost.world);
assert(boost.world.base.x - start > 60);

// Only a visible, completed installation can invalidate an observation.
const world = createBattleWorld({ a: deck('ram'), b: deck('saw') });
const [ours, rival] = world.villages;
const brain = {};
const contact = { target: rival.base, village: rival, gap: 300, strength: 10 };
const view = { power: { current: 10 }, allies: [], enemies: [], allowed: () => true, cores: [contact] };
const observe = () => TacticalStudies.consider(ours, brain, view);
const unfinished = { ...deck('boost').buildings.at(-1), id: 900, col: 7, row: 1, progress: 0.5 };
rival.buildings.push(unfinished);
observe();
const started = brain.study;
assert.equal(started.scenario.b.buildings.length, 2);
assert.deepEqual(started.scenario.b, DeckObservation.observed(rival, []));
assert(!('energy' in started.scenario.b));
rival.resources.parts += 1;
unfinished.progress = 0.75;
observe();
assert.equal(brain.study, started);
TacticalStudies.advance(brain, 100);
unfinished.progress = 1;
observe();
assert.notEqual(brain.study, started);
assert.equal(brain.study.cursor, 0);
assert.equal(brain.study.scenario.b.buildings.length, 3);
for (let i = 1; i <= 36; i++) TacticalStudies.advance(brain, i * 100);
assert.ok(brain.study.verdict);
assert(TacticalStudies.isValid(brain.study, world, () => {}));
const completed = brain.study;
observe();
assert.equal(brain.study, completed);
ours.buildings.pop();
observe();
assert.notEqual(brain.study, completed);
assert.equal(brain.study.scenario.a.buildings.length, 1);
view.cores = [];
observe();
assert.equal(brain.study, undefined);
console.log(
    'Machine trial: real contact on both sides, replay, completed-layout refresh and loss of sight PASS',
);
