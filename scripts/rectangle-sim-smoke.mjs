import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
registerHooks({
    resolve(spec, context, next) {
        if (spec.startsWith('@game/'))
            return {
                url: pathToFileURL(resolve(root, 'src', spec.slice(6) + '.js')).href,
                shortCircuit: true,
            };
        if (spec.startsWith('@gamekit/'))
            return {
                url: pathToFileURL(
                    resolve(
                        process.env.PINMORI_GAMEKIT_DIR || resolve(root, '.qa-gamekit'),
                        spec.slice(9) + '.js',
                    ),
                ).href,
                shortCircuit: true,
            };
        return next(spec, context);
    },
});
const {
    CONFIG,
    createGame,
    stepGame,
    snapshotGame,
    restoreGame,
    getRectPreview,
    getMovePreview,
    applyCommand,
    getVillageExpansion,
    forkGame,
} = await import('../src/sim.js');
const { completedChallenges } = await import('./lib/unlocked-fixture.mjs');
const { rectangleSizes, FacilityRecipe } = await import('../src/rect-build.js');
const test = createGame({ seed: 271828 });
const cmd = (buildingType, w, h, col = 0, row = 0) => ({ type: 'buildRect', col, row, w, h, buildingType });
for (const command of [
    cmd('ram', 1, 1),
    cmd('ram', 2, 2),
    cmd('range', 1, 2, 2, 1),
    cmd('core', 2, 2),
    cmd('barracks', 1, 1, -1, 0),
    cmd('range', 2, 1, 5, 3),
]) {
    const count = test.buildings.length,
        parts = test.resources.parts;
    applyCommand(test, command);
    assert.equal(test.buildings.length, count);
    assert.equal(test.resources.parts, parts);
}
applyCommand(test, cmd('barracks', 1, 1, 5, 2));
assert.equal(test.buildings.length, 3);
assert.equal(test.resources.parts, 100);
assert.equal(getMovePreview(test, test.buildings[1].id, 4, 2).ok, true);
restoreGame(snapshotGame(test));
const state = createGame({ seed: 271828 });
state.resources.parts = 30000;
for (let n = 1; n <= 2; n++) {
    const plan = getVillageExpansion(state);
    assert(plan.ok, plan.code);
    applyCommand(state, { type: 'expand-village', level: n });
}
// A fresh expedition must reject every locked recipe even after expansion
// and with enough funds. Only the five player-buildable basics remain open.
const basics = new Set(['barracks', 'range', 'socket', 'radar', 'generator']);
for (const [w, h] of rectangleSizes) {
    for (const type of FacilityRecipe.types(w, h)) {
        const quote = getRectPreview(state, type, 0, 0, w, h);
        if (basics.has(type)) {
            assert.ok(quote.ok, type);
        } else {
            const parts = state.resources.parts;
            assert.equal(quote.code, 'locked', type);
            applyCommand(state, cmd(type, w, h));
            assert.equal(state.resources.parts, parts);
            assert.equal(state.buildings.length, 2);
        }
    }
}
// Adjacent basic cells must not combine into an unearned two-cell facility.
const adjacent = forkGame(state);
const remaining = adjacent.resources.parts;
for (const col of [0, 1]) applyCommand(adjacent, cmd('socket', 1, 1, col, 0));
assert.deepEqual(adjacent.buildings.slice(-2).map(b => b.type), ['socket', 'socket']);
assert.equal(adjacent.resources.parts, remaining - 2 * CONFIG.buildings.socket.cost.parts);
assert.equal(getRectPreview(adjacent, 'orbit', 0, 1, 2, 1).code, 'locked');

completedChallenges(state);
let count = 0;
for (const [w, h] of rectangleSizes)
    for (const type of FacilityRecipe.types(w, h)) {
        const v = forkGame(state);
        const budget = v.resources.parts;
        const preview = getRectPreview(v, type, 0, 0, w, h);
        assert(preview.ok, type + ' ' + preview.reason);
        const cost = preview.cost.parts;
        assert.ok(cost > 0);
        if (!CONFIG.buildings[type].machine) assert.equal(cost, CONFIG.buildings[type].cost.parts);
        applyCommand(v, cmd(type, w, h));
        assert.equal(v.buildings.length, 3);
        const b = v.buildings.at(-1);
        assert.equal(b.type, type);
        assert.equal(v.resources.parts, budget - cost);
        assert.equal(b.invested.parts, cost);
        assert.equal(b.cells.length, w * h);
        assert.equal(getRectPreview(v, type, 0, 0, w, h).code, 'occupied');
        if (CONFIG.buildings[type].unique) {
            const full = forkGame(v);
            applyCommand(full, { type: 'demolish', buildingId: full.buildings[1].id });
            assert.equal(getRectPreview(full, type, 6, 0, w, h).code, 'unique');
        }
        restoreGame(snapshotGame(v));
        count++;
    }
assert.equal(count, 31);
console.log('All 31 construction choices and campaign saves passed');
for (const type of ['arm', 'hammer', 'boost', 'wire', 'saw', 'ring', 'range', 'generator', 'radar']) {
    const [w, h] = rectangleSizes.find(([w, h]) => FacilityRecipe.types(w, h).includes(type));
    const v = forkGame(state);
    applyCommand(v, cmd(type, w, h));
    for (let n = 0; n < 5 * CONFIG.tickRate; n++) stepGame(v);
    assert.equal(v.buildings.at(-1).progress, 1);
    const restored = restoreGame(snapshotGame(v));
    assert.equal(restored.buildings.at(-1).type, type);
    console.log('Completion + restore', type);
}

for (const [type,w,h] of [['artilleryHall',2,3],['engine',2,3],['bomberHall',2,4],['magnet',2,4]]) {
    assert.equal(getRectPreview(state,type,0,0,2,2).code,'shape');
    assert.ok(getRectPreview(state,type,0,0,h,w).ok);
}
const fitted = forkGame(state);
applyCommand(fitted, cmd('hammer',4,4));
const left = fitted.resources.parts;
const blocked = cmd('claw',4,4,6,0);
applyCommand(fitted, {type:'demolish',buildingId:fitted.buildings[1].id});
const afterRefund = fitted.resources.parts;
assert.ok(afterRefund >= left);
assert.equal(getRectPreview(fitted,'claw',6,0,4,4).code,'mount');
applyCommand(fitted,blocked);
assert.equal(fitted.resources.parts,afterRefund);
assert.ok(!fitted.buildings.some(b=>b.type==='claw'));
applyCommand(fitted,cmd('boost',2,2,0,4));
applyCommand(fitted,cmd('ring',4,6,6,0));
assert.deepEqual(fitted.buildings.slice(-3).map(b=>b.type),['hammer','boost','ring']);
const saved = snapshotGame(fitted);
restoreGame(saved);
const player = saved.openWorld.boards[saved.openWorld.currentBoardId].villages.find(v=>v.id===0);
player.buildings.find(b=>b.type==='ring').type='arm';
assert.throws(()=>restoreGame(saved),/장착 위치/);
applyCommand(fitted,{type:'demolish',buildingId:fitted.buildings.find(b=>b.type==='hammer').id});
applyCommand(fitted,cmd('claw',4,4));
assert.equal(fitted.buildings.at(-1).type,'claw');
console.log('Exclusive front mount, compatible rear and rim, release after demolition PASS');
