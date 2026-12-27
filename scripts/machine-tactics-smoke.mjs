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

const { createBattleWorld, applyCommand, stepGame } = await import('@game/sim');
const { tacticalDecision } = await import('@game/village-tactics');
const { machineApproach, workingGap } = await import('@game/machine-tactics');
const { rectangleCells, machinePlans } = await import('@game/rect-build');
const { villageShape } = await import('@game/village-footprint');

function deck(type) {
    const buildings = [{ type: 'core', col: 4, row: 2, count: 0 }];
    if (type) {
        const [w, h] = machinePlans.find(([, , types]) => types.includes(type));
        buildings.push({ type, col: 0, row: 0, cells: rectangleCells(w * 2, h * 2) });
    }
    return { cols: 10, rows: 6, buildings };
}
const options = { duel: true, opponentId: 1, advanceToCenter: () => null };
const brain = () => ({ style: 'mixed', seed: 2, turn: 1 });
function duel(own, enemy, distance = 690) {
    const world = createBattleWorld({ a: deck(own), b: deck(enemy), distance });
    const [v, other] = world.villages;
    const view = {
        cores: [{ target: other.base, village: other }],
        enemies: [],
        allowed: () => true,
        sees: () => true,
    };
    return { world, v, other, view };
}

// The normal move command itself must deliver each hull to a damaging
// position, without overriding physics or manufacturing damage in the AI.
for (const type of ['ram', 'saw', 'vertical', 'bar', 'drum', 'hammer', 'claw', 'crusher', 'arm', 'ring']) {
    const { world, v, other } = duel(type);
    const hp = other.base.hp;
    const controller = brain();
    for (let tick = 0; tick < 130 && other.base.hp === hp; tick++) {
        if (tick % 10 === 0) {
            const action = tacticalDecision(v, controller, options);
            if (!tick) {
                assert.equal(action.command?.type, 'move', type);
                assert.equal(action.view.cores[0].target, other.base);
            }
            if (action.command) applyCommand(v, action.command);
        }
        stepGame(world);
    }
    assert(other.base.hp < hp, type + ' did not hit');
    console.log(type, world.tick, hp - other.base.hp);
}

const charge = duel('ram', 'hammer');
const { v, other, view } = charge;
const flank = machineApproach(v, view, other.base);
assert.notEqual(flank.y, v.base.y, 'a defended nose is approached from the side');
other.base.heading = 0;
assert.equal(machineApproach(v, view, other.base).y, v.base.y, 'no detour around an exposed rear');
assert.equal(machineApproach(v, { ...view, allowed: () => false }, other.base), null);
assert.equal(machineApproach(v, { ...view, sees: () => false }, other.base), null);
assert.equal(machineApproach(v, { ...view, cores: [] }, other.base), null);
assert.equal(machineApproach(v, { ...view, cores: [{ ...view.cores[0], caution: true }] }, other.base), null);
other.buildings.at(-1).type = 'ring';
assert.equal(machineApproach(v, view, other.base), null, 'do not ram a spinning rim');
other.buildings.at(-1).progress = 0.5;
assert.equal(machineApproach(v, view, other.base).y, v.base.y, 'unfinished rim does not block the attack');
v.buildings.at(-1).progress = 0.5;
assert.equal(machineApproach(v, view, other.base), null, 'finish construction before committing the hull');

for (const type of ['wire', 'flip']) {
    const { v, view, other } = duel(type);
    const guard = { x: v.base.x + 550, y: v.base.y + 110, villageId: other.id, type: 'melee' };
    view.enemies = [guard];
    const point = machineApproach(v, view, other.base);
    assert(point.y > v.base.y);
    const spacing = Math.hypot(point.x - guard.x, point.y - guard.y) - villageShape(v.base).halfWidth;
    assert(Math.abs(spacing - workingGap(type, v.base)) < 1e-6);
}
const far = duel('boost', null, 1500);
assert(machineApproach(far.v, far.view, far.other.base));
far.v.buildings.at(-1).type = 'saw';
assert.equal(machineApproach(far.v, far.view, far.other.base), null);
console.log('Visible guards, flank, rim avoidance, caution, threat boundaries and boosted approach PASS');

const risky = duel('ram');
const retreat = { type: 'move', x: risky.v.base.x - 200, y: risky.v.base.y };
assert.deepEqual(
    tacticalDecision(risky.v, brain(), {
        ...options,
        atRisk: true,
        advanceToCenter: () => retreat,
    }).command,
    retreat,
    'the storm still takes priority over a charge',
);
risky.v.base.hp = 1;
assert.equal(tacticalDecision(risky.v, brain(), options).retreat, true, 'a damaged village disengages first');
