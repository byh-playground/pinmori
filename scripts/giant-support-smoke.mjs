import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const { createGiantSupport } = await import('../src/giant-support.js');
const at = (now, x = 0, extra = {}) => ({
    x, y: 0, z: 0, now, dir: 0, scale: 2, airborne: false, attack: 0, reduced: false, ...extra,
});

for (const id of [1, 11, 12, 15, 3, 4, 9, 18]) {
    const { update } = createGiantSupport(id);
    const ground = [1, 11, 12, 15].includes(id);
    const rest = { ...update(at(0)) };
    const idle = new Set();
    const travel = new Set();
    let movingTilt = 0;
    for (let i = 1; i <= 120; i++) {
        const pose = update(at(i * 16));
        idle.add(pose.frame);
        if (ground) assert.deepEqual(pose, rest, 'parked belts creep on ' + id);
    }
    if (!ground) assert.equal(idle.size, 8, 'powered idle loop');
    for (let i = 1; i <= 120; i++) {
        const p = at(1920 + i * 16, 2 * i);
        const pose = { ...update(p) };
        travel.add(pose.frame);
        assert.deepEqual(update(p), pose, 'duplicate presentation advances motion');
        assert([pose.bob, pose.tilt, pose.shift].every(Number.isFinite));
        if (Math.abs(pose.tilt) > Math.abs(movingTilt)) movingTilt = pose.tilt;
    }
    assert.equal(travel.size, 8);
    assert(Math.abs(movingTilt) > .01, 'missing weight transfer on ' + id);
    const coast = new Set();
    let braking = false;
    for (let i = 1; i <= 120; i++) {
        const pose = update(at(3840 + i * 16, 240));
        coast.add(pose.frame);
        if (pose.tilt * movingTilt < 0) braking = true;
    }
    if (ground) {
        assert.equal(coast.size, 1);
        assert(braking, 'braking must transfer weight forward');
        const lastFrame = update(at(5760, 240)).frame;
        for (let i = 1; i <= 8; i++)
            assert.equal(update(at(5760 + i * 16, 240 + i * 4, { airborne: true, z: 40 })).frame, lastFrame);
        assert(update(at(5904, 276)).bob < 0, 'suspension should compress on touchdown');
        // Equal ground distance at different refresh rates means equal axle rotation.
        const { update: step } = createGiantSupport(id);
        step(at(0));
        for (let i = 1; i <= 30; i++) step(at(i * 64, 8 * i));
        assert.equal(step(at(1920, 240)).frame, lastFrame);
    }
    assert.equal(update(at(6000, 280, { attack: 1 })).frame, 8);
    assert.equal(update(at(6016, 280, { attack: 2 })).frame, 9);
    assert.deepEqual(update(at(6032, 280, { reduced: true })), rest);
    update(at(6048, 280));
    assert.deepEqual(update(at(6064, 34000)), rest, 'discontinuous position must not retain motion');
    assert.deepEqual(update(at(0)), rest, 'rewind must reset motion');
    console.log('IK supports', id, ground ? 'ground' : 'flight', 'PASS');
}
