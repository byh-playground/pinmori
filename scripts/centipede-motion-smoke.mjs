import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const { createCentipede } = await import('../src/centipede-motion.js');
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const near = (a, b) => assert(Math.abs(a - b) < 1e-7, a + ' vs ' + b);
const input = Object.freeze({ x: 5000, y: 32000, scale: 2.31, dir: 0, now: 0 });
function validate(chain, { scale, z = 0 }) {
    assert.equal(chain.length, 7);
    for (const [i, segment] of chain.entries()) {
        if (i) {
            const previous = chain[i - 1];
            near(Math.hypot(previous.x - segment.x, previous.y - segment.y), 9 * scale);
            assert(Math.cos(previous.dir - segment.dir) >= Math.cos(.521));
        }
        assert.equal(segment.legs.length, 4);
        if (!z) assert(segment.legs.filter(f => f.end.z === 0).length >= 2);
        for (const { root, joint, end } of segment.legs) {
            near(distance(root, joint), 5.8 * segment.taper * scale);
            near(distance(joint, end), 6.8 * segment.taper * scale);
            assert(end.z >= z && joint.z > z);
        }
    }
}

for (const [speed, turn] of [[150, 0], [360, 0], [150, 2], [150, 4]]) {
    const solver = createCentipede();
    let previous = solver.update(input);
    const pose = { ...input };
    const stepped = new Set();
    for (let i = 1; i <= 180; i++) {
        pose.dir = i * turn / 60;
        pose.now = i * 1000 / 60;
        pose.x += speed * Math.cos(pose.dir) / 60;
        pose.y += speed * Math.sin(pose.dir) / 60;
        const current = solver.update(pose);
        validate(current, pose);
        for (const [index, chip] of current.entries()) {
            for (const [pin, leg] of chip.legs.entries()) {
                const last = previous[index].legs[pin].end;
                if (leg.end.z > 0) stepped.add(index * 4 + pin);
                else if (!last.z) near(distance(last, leg.end), 0);
            }
        }
        previous = current;
    }
    assert.equal(stepped.size, 28);
    // A re-render of an unchanged tick must not advance a foot or a joint.
    assert.deepEqual(solver.update(pose), previous);
    for (let i = 0; i < 30; i++) {
        pose.now += 20;
        solver.update(pose);
    }
    const rested = solver.update(pose);
    const brace = solver.update({ ...pose, attack: 1, now: pose.now + 150 });
    assert(brace[0].z > rested[0].z);
    for (let i = 0; i < rested.length; i++) {
        for (const [pin, { end }] of rested[i].legs.entries()) {
            assert.equal(end.z, 0);
            near(distance(end, brace[i].legs[pin].end), 0);
        }
    }
}

const solver = createCentipede();
solver.update(input);
const jump = { ...input, now: 100, x: input.x + 26, airborne: true, z: 53 };
validate(solver.update(jump), jump);
const ground = { ...input, now: 200, x: input.x + 40 };
const landed = solver.update(ground);
validate(landed, ground);
assert(landed.every(link => link.legs.every(f => f.end.z === 0)));
for (const p of [input, { ...input, now: 80, y: 500 }, { ...input, now: 150, scale: 4 }]) {
    assert.deepEqual(solver.update(p), createCentipede().update(p));
}
console.log('Chip Centipede: 7 linked packages, 28 alternating pins, turn/charge contact, air, pause and reset PASS');
