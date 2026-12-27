import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const { CONFIG, FP, createBattleWorld, restoreGame, snapshotGame, stepGame, TIME } = await import('@game/sim');
const { createForecast } = await import('@game/forecast');
const { rectangleCells } = await import('@game/rect-build');
const { villageShape, hullDistance } = await import('@game/village-footprint');
const { CAMPAIGN_BOSS, unitBodyScale } = await import('../src/campaign-encounters.js');
const { chainSpec, contactBodies, initArticulation } = await import('../src/articulated-body.js');
const { giantEncounter } = await import('../src/debug-campaign.js');
const { giantId } = await import('../src/giants.js');

const bossOf = world => world.units.find(u => u.boss && giantId(u) === 5);
const bodyState = u => [u.x, u.y, u.z, u.hp, u.impact, u.chain];
const stride = chainSpec({ type: 'charger', boss: true, level: 1 }).spacing;
const move = v => [{ type: 'move', x: v.base.x + 450, y: v.base.y }];
const stop = [{ type: 'recall' }];

// Rotate the same seven-link body across the nose. Placement happens once,
// before the first tick. The live steering, hull sweeps and weapons do the rest.
function encounter(index, { gap = 56, ram = true, angle = -Math.PI / 2 } = {}) {
    const core = { type: 'core', col: 2, row: 1, count: 0 };
    const a = { cols: 6, rows: 4, buildings: [core] };
    if (ram) a.buildings.push({ type: 'ram', col: 0, row: 0, cells: rectangleCells(2, 2) });
    const b = { cols: 6, rows: 4, buildings: [core,
        { type: 'barracks', col: 0, row: 0, count: 1 }] };
    const world = createBattleWorld({ a, b, distance: 1100 });
    const boss = world.units[0];
    const dx = Math.cos(angle) * stride, dy = Math.sin(angle) * stride;
    const x = world.base.x + villageShape(world.base).halfWidth + gap + dx * index;
    const y = world.base.y + dy * index;
    const hp = CONFIG.units.charger.hp * CAMPAIGN_BOSS.hpMultiplier;
    Object.assign(boss, { type: 'charger', boss: true, x, y, homeX: x, homeY: y, dir: angle,
        hp, maxHp: hp, radius: CONFIG.units.charger.radius * unitBodyScale(1, true),
        hitStopMs: 2000, hitStopCooldownMs: 2000, specialCooldown: TIME.start(2000) });
    initArticulation(boss);
    assert.equal(boss.chain.length, 6);
    boss.chain.forEach((link, i) => Object.assign(link, {
        x: x - dx * (i + 1), y: y - dy * (i + 1), z: 0, dir: angle, vx: 0, vy: 0, vz: 0,
    }));
    return { world, boss, x };
}

const miss = encounter(6, { gap: 170 });
stepGame(miss.world, move(miss.world));
assert.equal(miss.boss.hp, miss.boss.maxHp, 'ram cannot hit empty space');

function strike(index) {
    const { world, boss, x } = encounter(index);
    assert.equal(contactBodies(boss).length, 7);
    if (index === 6)
        assert(hullDistance(world.base, boss) > CONFIG.buildings.ram.machine.reach,
            'the head must be out of reach during a tail strike');
    stepGame(world, move(world));
    const loss = boss.maxHp - boss.hp;
    assert(loss > 0, 'no ram damage at segment ' + index);
    assert.equal(world.units.filter(u => u.boss).length, 1, 'one boss per chain');
    assert.equal(world.villages[0].buildings.find(b => b.type === 'ram').contacts.length, 1,
        'one contact, even when multiple adjacent links touch');
    if (!index) {
        assert(boss.impact?.vxFP > 0, 'head receives its own impulse');
        return;
    }
    const link = boss.chain[index - 1];
    assert(link.vx > 0, 'the contacted link must receive a forward impulse');
    assert(link.vx > (boss.impact?.vxFP ?? 0) / FP, 'the head must not take the tail impulse');
    if (index !== 6) return;

    const branch = createForecast(world);
    const twin = bossOf(branch.state);
    assert.notEqual(twin.chain[5], link);
    let tail = 0, neighbor = 0, body = 0, head = 0;
    for (let tick = 0; tick < 10; tick++) {
        const inputs = tick ? [] : stop;
        stepGame(world, inputs);
        branch.step(inputs);
        assert.deepEqual(bodyState(twin), bodyState(boss), 'forecast mismatch at ' + tick);
        tail = Math.max(tail, boss.chain[5].x - x);
        neighbor = Math.max(neighbor, boss.chain[4].x - x);
        body = Math.max(body, boss.chain[3].x - x);
        head = Math.max(head, boss.x - x);
        const parts = [boss, ...boss.chain];
        for (let i = 1; i < parts.length; i++) {
            const delta = Math.hypot(parts[i].x - parts[i - 1].x, parts[i].y - parts[i - 1].y);
            assert(delta < stride * 1.5, 'body segment disconnected');
        }
    }
    assert(tail > neighbor && neighbor > body && body > head + 0.05,
        'a lateral kick should propagate inward with diminishing displacement');
    assert.equal(boss.maxHp - boss.hp, loss, 'single ram strike cannot deal repeat damage');
    console.log('Lateral travel (tail, first neighbor, second neighbor, head)',
        [tail, neighbor, body, head].map(n => n.toFixed(2)));
}

for (let index = 0; index <= 6; index++) strike(index);

// Proxies must never own a separate health pool or reward.
{
    const { world, boss } = encounter(6);
    boss.hp = 1;
    const kills = world.stats.kills;
    stepGame(world, move(world));
    assert.equal(boss.hp, 0);
    assert.equal(world.stats.kills, kills + 1);
    stepGame(world, stop);
    assert.equal(world.stats.kills, kills + 1);
    assert.equal(bossOf(world), undefined);
}

// From behind, the same weapon should compress the links and transmit the
// push all the way to the head, without giving it a second direct hit.
{
    const { world, boss, x } = encounter(6, { angle: 0 });
    const tail = boss.chain.at(-1);
    const originalX = tail.x;
    stepGame(world, move(world));
    assert(tail.vx > 0);
    const hp = boss.hp;
    stepGame(world, stop);
    assert(tail.x > originalX);
    for (let i = 0; i < 4; i++) stepGame(world);
    assert(boss.x > x + 0.05, 'an axial tail hit did not push the head');
    assert.equal(boss.hp, hp, 'constraint reactions cannot credit additional hits');
}

// A deck has a collider even with no machine installed. Sweep into the last
// pin from the side, while all other body parts lie further ahead.
{
    const { world, boss } = encounter(6, { gap: 25, ram: false, angle: -Math.PI / 4 });
    const before = boss.chain.at(-1).x;
    stepGame(world, move(world));
    for (let i = 0; i < 5; i++) stepGame(world);
    const tail = contactBodies(boss).at(-1);
    assert(tail.x > before, 'bare hull passes through the tail');
    assert(hullDistance(world.base, tail) >= tail.radius - 0.1, 'tail left embedded in moving deck');
}

// Restore a real patrol in motion and advance all three copies independently.
{
    const state = restoreGame(giantEncounter(5).save);
    const boss = bossOf(state);
    stepGame(state, [{ type: 'move', x: boss.x, y: boss.y }]);
    assert.equal(boss.chain.length, 6);
    assert(boss.chain.some(p => p.vx || p.vy), 'exercise non-zero momentum in the save');
    const saved = snapshotGame(state);
    const activeBoss = save => bossOf(save.openWorld.boards[save.openWorld.currentBoardId]);
    const broken = structuredClone(saved);
    activeBoss(broken).chain.pop();
    assert.throws(() => restoreGame(broken), 'a missing segment must be rejected');
    const corrupt = structuredClone(saved);
    activeBoss(corrupt).chain.at(-1).vx = Infinity;
    assert.throws(() => restoreGame(corrupt), 'invalid tail velocity must be rejected');
    const restored = restoreGame(structuredClone(saved));
    const forecast = createForecast(state);
    assert.deepEqual(bodyState(bossOf(restored)), bodyState(boss));
    for (let i = 0; i < 30; i++) {
        stepGame(state);
        stepGame(restored);
        forecast.step();
        assert.deepEqual(bodyState(bossOf(restored)), bodyState(boss), 'restored contacts diverged at ' + i);
        assert.deepEqual(bodyState(bossOf(forecast.state)), bodyState(boss), 'live contacts diverged at ' + i);
    }
}
console.log('Centipede contact regions, physical hull, shared HP, patrol save and forecast PASS');
