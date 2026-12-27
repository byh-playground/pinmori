// Feed the interpolated combat path from an actual debug patrol through
// the same presentation state used by GameRenderer, without a wall clock.
import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const { createGiantGait, giantFeet } = await import('../src/giant-gait.js');
const { giantEncounter } = await import('../src/debug-campaign.js');
const { giantId, GIANTS } = await import('../src/giants.js');
const { restoreGame, stepGame, TIME } = await import('@game/sim');
const { unitBodyScale } = await import('../src/campaign-encounters.js');

const length = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
for (const id of [2, 6, 7, 10, 13, 17, 19]) {
    const game = restoreGame(giantEncounter(id).save);
    const boss = game.units.find(u => u.boss && giantId(u) === id);
    const gait = createGiantGait(id);
    const scale = .86 * unitBodyScale(boss.level, true);
    const home = { x: boss.x, y: boss.y, dir: 2.9, scale, now: 0 };
    const idle = gait.update(home);
    assert.equal(idle.legs.length, giantFeet(id).length);
    assert(idle.legs.every(f => f.end.z === 0));
    assert.deepEqual(gait.update({ ...home, now: 100 }), idle);

    // A steady approach, then a turn and a stop. At least half of the
    // feet support each stride and planted feet do not follow the body.
    let previous = idle;
    let swings = 0;
    const stride = { ...home, now: 100 };
    for (let frame = 1; frame <= 140; frame++) {
        stride.now += 16;
        if (frame <= 90) stride.x += 2;
        if (frame === 60) stride.dir = 1.3;
        const pose = gait.update(stride);
        const planted = pose.legs.filter(f => f.end.z === 0);
        assert(planted.length >= pose.legs.length / 2, id + ' lost ground support');
        for (const [i, f] of pose.legs.entries()) {
            const prior = previous.legs[i];
            if (f.end.z > 0 && prior.end.z === 0) swings++;
            if (f.end.z === 0 && prior.end.z === 0) assert.deepEqual(f.end, prior.end);
            assert(Math.abs(length(f.root, f.joint) - length(prior.root, prior.joint)) < 1e-6);
            assert(Math.abs(length(f.end, f.joint) - length(prior.end, prior.joint)) < 1e-6);
        }
        previous = pose;
    }
    assert(swings > 1);
    assert(previous.legs.every(f => f.end.z === 0));
    assert.deepEqual(gait.update(stride), previous, 'pause');

    let warned = false;
    const skill = GIANTS[id].pattern.id;
    const order = { type: 'move', x: boss.x, y: boss.y };
    for (let tick = 0; tick < 120; tick++) {
        stepGame(game, tick ? [] : [order]);
        const attack = boss.bossAction?.id === skill ? 1 : boss.bossCooldowns?.[skill] ? 2 : 0;
        const pose = gait.update({ ...home, now: game.tick * TIME.stepMs, x: boss.x, y: boss.y, z: boss.z,
            airborne: boss.z > 0 || boss.impact?.vzFP > 0, attack });
        for (const leg of pose.legs) {
            for (const point of [leg.root, leg.joint, leg.end]) {
                assert(Number.isFinite(point.x + point.y + point.z));
                assert(point.z >= 0);
            }
        }
        if (attack === 1) warned = true;
        if (id === 10 && attack === 1 && boss.bossAction.remainingMs <= 200)
            assert(pose.legs.filter(f => f.hand).every(f => f.end.z > scale * 10));
        if (attack === 2) break;
    }
    assert(warned && boss.bossCooldowns?.[skill]);
    gait.update({ ...home, now: 120000 });
    assert.deepEqual(gait.update(home), idle, 'scene rewind');
    const air = gait.update({ ...home, now: 40, z: 34, airborne: true });
    assert(air.legs.every(f => f.end.z >= 34));
    const landed = gait.update({ ...home, now: 160, z: 0 });
    assert(landed.legs.every(f => f.end.z === 0));
    console.log(id, skill, 'planted stride, attack, pause, rewind and landing PASS');
}
