import assert from 'node:assert/strict';
import { ActorMotion } from '../../src/actor-motion.js';
import { VillageJump } from '../../src/village-jump.js';
import { CONFIG, createBattleWorld, forkGame, stepGame } from '../../src/sim.js';

const N = CONFIG.units.bomber.special;
const a = {
    cols: 6, rows: 4,
    buildings: [{
        type: 'bomberHall', col: 0, row: 0, count: 1,
        cells: [{ col: 0, row: 0 }, { col: 0, row: 1 }, { col: 0, row: 2 }, { col: 1, row: 2 }],
    }],
};
const b = { cols: 6, rows: 4, buildings: [{ type: 'barracks', col: 0, row: 0, count: 1 }] };

function scenario(gap) {
    const world = createBattleWorld({ a, b });
    const [bomber, target] = world.units;
    bomber.x = world.base.x + 160;
    bomber.y = world.base.y + 220;
    target.x = bomber.x + gap;
    target.y = bomber.y;
    for (const unit of world.units) {
        unit.homeX = unit.x;
        unit.homeY = unit.y;
    }
    return { world, bomber, target };
}
function advanceUntil(world, condition, label) {
    for (let ticks = 0; ticks < 40; ticks++) {
        if (condition()) return;
        stepGame(world);
    }
    assert.fail(label);
}

const { world, bomber, target } = scenario(295);
advanceUntil(world, () => bomber.fuseEntryLeap, 'entry leap must launch');
assert.equal(bomber.special, undefined);
assert.equal(bomber.z, 0, 'launch sets velocity, not immediate height');
assert(bomber.impact?.vzFP > 0);
const origin = { x: bomber.x, y: bomber.y };
const branch = forkGame(world);
let apex = 0;
while (!bomber.special) {
    assert(bomber.fuseEntryLeap, 'cannot start a second leap');
    stepGame(world);
    stepGame(branch);
    assert.deepEqual(branch.units, world.units, 'forked active leap stays deterministic');
    apex = Math.max(apex, bomber.z);
    assert(Math.hypot(bomber.x - origin.x, bomber.y - origin.y) <= N.leap.maxDistance + 0.02);
    assert(world.tick < 32, 'a leap grounds within finite time');
}
assert(apex > 40 && apex <= ActorMotion.jumpHeight(N.leap.maxDistance));
assert.equal(VillageJump.launchSpeed({ distance: 300 }), ActorMotion.launchSpeed(100));
assert.equal(bomber.z, 0);
assert.equal(bomber.fuseEntryLeap, undefined);
assert.equal(bomber.special.remainingMs, N.leap.tellMs);
assert.equal(target.hp, target.maxHp);
stepGame(world);
stepGame(world);
assert(world.units.includes(bomber));
assert.equal(target.hp, target.maxHp);
stepGame(world);
assert(!world.units.includes(bomber));
assert.equal(target.maxHp - target.hp, N.damage);

// A stationary target leaves clearance for near-maximum actual travel on
// open terrain. Choose the fixture gap independently of the bomber walk speed.
let longest;
for (let gap = 318; gap <= 370; gap++) {
    const open = scenario(gap);
    open.target.hitStopMs = 2500;
    advanceUntil(open.world, () => open.bomber.fuseEntryLeap, 'open launch');
    const from = { x: open.bomber.x, y: open.bomber.y };
    let maxZ = 0;
    advanceUntil(open.world, () => {
        maxZ = Math.max(maxZ, open.bomber.z);
        return Boolean(open.bomber.special);
    }, 'open landing');
    const travel = Math.hypot(open.bomber.x - from.x, open.bomber.y - from.y);
    assert(travel <= N.leap.maxDistance + 0.02, `Exceeded maximum by ${travel - N.leap.maxDistance}`);
    if (travel > N.leap.maxDistance - 1) {
        longest = { travel, maxZ };
        break;
    }
}
assert(longest && longest.maxZ >= 95 && longest.maxZ <= 100, JSON.stringify(longest));

const near = scenario(44);
advanceUntil(near.world, () => near.bomber.special, 'normal ground fuse must start');
assert.equal(near.bomber.z, 0);
assert(!near.bomber.fuseEntryLeap);
assert.equal(near.bomber.special.remainingMs, N.tellMs);

const lost = scenario(240);
advanceUntil(lost.world, () => lost.bomber.z > 0, 'lost-target fixture must leave ground');
lost.target.hp = 0;
while (lost.bomber.fuseEntryLeap) {
    assert.equal(lost.bomber.special, undefined);
    assert(lost.world.tick < 32, 'target loss cannot strand an airborne bomber');
    stepGame(lost.world);
}
assert.equal(lost.bomber.z, 0);
assert.equal(lost.bomber.special.remainingMs, N.leap.tellMs);

const chained = scenario(240);
advanceUntil(chained.world, () => chained.bomber.z > 0, 'chain fixture must leave ground');
// The normal damage/chain paths enqueue this same flag; start from that state
// to cover a lethal chain during travel without coupling to a second blast.
chained.bomber.fuseQueued = true;
chained.bomber.hp = 0;
while (chained.bomber.fuseEntryLeap) {
    assert.equal(chained.bomber.special, undefined);
    assert(chained.world.tick < 32);
    stepGame(chained.world);
}
assert.equal(chained.bomber.z, 0);
assert.equal(chained.bomber.special.remainingMs, N.leap.tellMs);

const groundChain = scenario(240);
groundChain.bomber.fuseQueued = true;
groundChain.bomber.hp = 0;
stepGame(groundChain.world);
assert.equal(groundChain.bomber.special.remainingMs, N.chainTellMs);
console.log('Bomber physical entry, bounded flight, touchdown fuse, ground fuse, lost target, chain and fork PASS', { apex, longest });
