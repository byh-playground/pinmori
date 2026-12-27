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

const { CONFIG, applyCommand, createGame, stepGame, TIME } = await import('@game/sim');
const { completedChallenges } = await import('./lib/unlocked-fixture.mjs');
const { machinePlans } = await import('../src/rect-build.js');
const { getBattleReport } = await import('../src/simulation-output.js');
const { localToWorld, villageShape } = await import('../src/village-footprint.js');

function fixture(type) {
    const game = createGame({ mode: 'campaign', seed: 271828 });
    completedChallenges(game);
    game.resources.parts = 100000;
    for (const level of [1, 2]) applyCommand(game, { type: 'expand-village', level });
    const [w, h] = machinePlans.find(([, , types]) => types.includes(type));
    applyCommand(game, { type: 'buildRect', buildingType: type, col: 0, row: 0, w: w * 2, h: h * 2 });
    const machine = game.buildings.at(-1);
    assert.equal(machine.type, type);
    while (machine.progress < 1) stepGame(game);
    const target = game.units.find((u) => u.side === 1 && !u.villageId && u.type !== 'shield');
    target.hp = target.maxHp = 100000;
    const { halfWidth } = villageShape(game.base);
    const damage = () => getBattleReport(game)?.damage.get(type) ?? 0;
    function tick(x, y) {
        // Pin the test body before each step to isolate contact cadence
        // from the normal jolt, jumps, and steering away from danger.
        const point = localToWorld(game.base, halfWidth + x, y);
        Object.assign(target, point, { homeX: point.x, homeY: point.y, z: 0 });
        delete target.impact;
        const before = damage();
        stepGame(game);
        return damage() - before;
    }
    return { game, machine, tick };
}

for (const [type, oldDamage, oldInterval, inside, outside] of [
    ['saw', 37.5, 250, [42, 40], [14, 83]],
    ['vertical', 100, 750, [58, 0], [55, 55]],
    ['drum', 50, 250, [45, 69], [114, 0]],
    ['bar', 75, 750, [52, 90], [12, 148]],
    ['ring', 100, 750, [42, 0], [175, 0]],
]) {
    const { tick, game } = fixture(type);
    const spec = CONFIG.buildings[type].machine;
    assert.equal(spec.intervalMs, 200);
    const hits = [];
    for (let i = 0; i < 1000 / TIME.stepMs; i++) {
        const damage = tick(...inside);
        if (!damage) continue;
        assert(Math.abs(damage - (oldDamage * 200) / oldInterval) < 1e-8, type + ' damage ' + damage);
        hits.push(game.tick);
    }
    assert.equal(hits.length, 5, type + ' ' + hits);
    for (let n = 1; n < hits.length; n++) assert.equal((hits[n] - hits[n - 1]) * TIME.stepMs, 200, type);
    for (let i = 0; i < 4; i++) assert.equal(tick(...outside), 0, type + ' outside');
    console.log(type, '200ms contacts', hits);
}

for (const [type, delay] of [
    ['hammer', 200],
    ['claw', 200],
    ['crusher', 300],
    ['arm', 300],
]) {
    const { tick, game, machine } = fixture(type);
    const x = type === 'hammer' ? 133 : 42;
    function windup() {
        for (let i = 0; i <= 20; i++) {
            const amount = tick(x, 0);
            if (
                game.effects.some((f) => f.type === 'machine' && f.buildingId === machine.id && f.ageMs === 0)
            ) {
                assert.equal(amount, 0, type + ' windup cannot strike');
                return;
            }
        }
        assert.fail(type + ' missing windup');
    }
    windup();
    for (let i = TIME.stepMs; i < delay; i += TIME.stepMs)
        assert.equal(tick(x, 0), 0, type + ' early impact');
    assert.equal(tick(x, 0), CONFIG.buildings[type].machine.damage, type + ' impact');
    windup();
    for (let i = 0; i < delay; i += TIME.stepMs)
        assert.equal(tick(500, 0), 0, type + ' hit a dodging target');
    console.log(type, 'windup and dodge', delay);
}
