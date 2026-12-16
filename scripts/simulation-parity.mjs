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

const {
    createGame,
    createMultiplayerWorld,
    getBattleReport,
    getCampaignBoard,
    getCombatAlert,
    getPortalTravel,
    getPresentationEnds,
    snapshotGame,
    stepGame,
} = await import('@game/sim');
const { createForecast } = await import('@game/forecast');

// Start with enough parts for a full squad, and damage to repair on the first tick.
const live = createGame({ seed: 271828 });
live.resources.parts = 2250;
live.base.hp -= 500;

// The manual save intentionally cancels portal travel, so check that state separately.
function gameplay(state) {
    return {
        save: snapshotGame(state),
        travel: getPortalTravel(state),
        alert: getCombatAlert(state),
        base: structuredClone(state.base),
        order: structuredClone(state.order),
        recall: state.recallRemaining,
    };
}

function compare(label, limit, commands, until) {
    const before = gameplay(live);
    const outputs = structuredClone([live.events, live.effects, getBattleReport(live)]);
    const run = createForecast(live);
    const future = run.state;
    assert.notEqual(future, live);
    assert.deepEqual(gameplay(future), before, label + ' fork');
    assert.equal(run.step(commands(future)), future);
    const ticks = 1 + run.advance(limit - 1, { commands, until });
    assert(until(future), label + ' did not reach its objective');
    assert.equal(run.advance(1, { until }), 0, label + ' ran past the stop condition');
    assert.deepEqual(gameplay(live), before, label + ' changed the source world');
    assert.deepEqual(
        [live.events, live.effects, getBattleReport(live)],
        outputs,
        label + ' changed live output',
    );
    assert.equal(future.events.length, 0);
    assert.equal(future.effects.length, 0);
    assert.equal(getPresentationEnds(future).length, 0);
    assert(!getBattleReport(future));

    for (let i = 0; i < ticks; i++) {
        assert(!until(live), label + ' finished early in live play');
        stepGame(live, commands(live));
    }
    assert.equal(future.nextId, live.nextId, label + ' entity sequence');
    assert.deepEqual(gameplay(future), gameplay(live), label + ' gameplay');
    console.log(label, 'PASS at tick', live.tick);
}

const build = (buildingType, cells) =>
    cells.map(([col, row]) => ({ type: 'build', buildingType, col, row }));
const start = [
    ...build('socket', [
        [0, 2],
        [1, 2],
        [0, 3],
        [1, 3],
    ]),
    ...build('barracks', [
        [5, 0],
        [5, 2],
        [4, 1],
        [0, 0],
        [1, 0],
    ]),
    { type: 'move', x: live.base.x + 500, y: live.base.y },
    { type: 'repair' },
];
compare(
    'Build and repair',
    10,
    (s) => (s.tick === 0 ? start : []),
    (s) => s.tick === 10,
);
assert.equal(live.base.hp, live.base.maxHp);
assert(live.events.some((e) => e.type === 'repair'));
assert(live.effects.length > 0);
assert(live.buildings.some((b) => b.progress < 1));
assert(live.base.target);

const portal = [{ type: 'portal', to: 1 }];
compare(
    'Finish construction and depart',
    160,
    (s) => (s.tick === 151 ? portal : []),
    (s) => Boolean(getPortalTravel(s)),
);
assert(live.buildings.some((b) => b.type === 'radar' && b.scan));
assert(live.events.some((e) => e.type === 'command' && e.command === 'move'));
compare(
    'Continue portal travel',
    850,
    (s) => (getPortalTravel(s)?.held ? portal : []),
    (s) => getCampaignBoard(s) === 1,
);

const arrival = live.tick;
const advance = [{ type: 'attack', x: 14500, y: 23500 }];
compare(
    'Attack the arc village',
    600,
    (s) => (s.tick === arrival ? advance : []),
    (s) => s.projectiles.some((p) => p.special === 'artillery'),
);
const shot = live.tick;
compare(
    'In-flight shot and pulse',
    600,
    (s) => (s.tick === shot && getCombatAlert(s)?.nearby ? [{ type: 'discharge' }] : []),
    (s) => s.status === 'defeat',
);
assert(live.pulseReadyMs > 0);
assert(live.stats.kills > 0 && live.stats.losses > 0);
assert(getBattleReport(live)?.latest?.defeat);
assert.equal(createForecast(live).advance(10), 0);

// Independent siblings can explore incompatible choices at the same tick.
// Explicit step still honors commands legal after defeat, such as rebuilding.
const rebuilt = createForecast(live);
rebuilt.step([{ type: 'rebuild' }]);
assert.equal(rebuilt.state.status, 'playing');
assert.equal(live.status, 'defeat');
const sibling = createForecast(rebuilt.state);
assert.throws(() => sibling.advance(-1), RangeError);
assert.equal(sibling.advance(0), 0);
const original = gameplay(rebuilt.state);
sibling.step([{ type: 'move', x: sibling.state.base.x + 500, y: sibling.state.base.y }]);
assert.deepEqual(gameplay(rebuilt.state), original);
assert.equal(sibling.state.tick, rebuilt.state.tick + 1);
console.log('Rebuild and nested fork isolation PASS');

for (const mode of ['duel', 'showcase']) {
    const source = createGame({ mode, seed: 271828, armySize: 20 });
    for (let i = 0; i < 8; i++) stepGame(source);
    const branch = createForecast(source);
    const input = (_, i) => i === 0
        ? [{ type: 'move', x: source.base.x + 150, y: source.base.y, playerIndex: 0 }]
        : [];
    const ticks = branch.advance(24, { commands: input });
    assert.equal(ticks, 24);
    for (let i = 0; i < ticks; i++) stepGame(source, input(source, i));
    assert.deepEqual(snapshotGame(branch.state), snapshotGame(source));
    assert.equal(branch.state.effects.length, 0);
    assert.equal(branch.state.events.length, 0);
    console.log(mode, 'fork PASS');
}
assert.throws(() => createForecast(live.villages[0]), TypeError);
assert.throws(() => createForecast(createMultiplayerWorld({ seed: 271828, playerId: 'a' })), TypeError);
