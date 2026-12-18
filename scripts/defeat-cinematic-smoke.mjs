import assert from 'node:assert/strict';
import { DefeatCinematic } from '../src/defeat-cinematic.js';

const local = new DefeatCinematic(1050);
const other = new DefeatCinematic(1050);
const a = {}, b = {};
const observe = (clip, seat, id, status, now, animate = true) =>
    clip.update(seat, id, status, now, animate);

assert.equal(observe(local, a, 7, 'defeat', 10), false, 'Do not replay a restored defeat');
assert.equal(local.active, false);
assert.equal(observe(local, a, 7, 'playing', 20), false);
assert.equal(observe(other, b, 9, 'playing', 20), false);
assert.equal(observe(local, a, 7, 'defeat', 40), true);
assert.equal(local.ageMs, 0);
assert.equal(observe(other, b, 9, 'playing', 40), false, 'Other seat remains unaffected');
assert.equal(other.active, false);
assert.equal(observe(local, a, 7, 'defeat', 1089), false);
assert.equal(local.ageMs, 1049);
assert.equal(observe(local, a, 7, 'defeat', 1090), false);
assert.equal(local.active, false, 'Wall-clock deadline does not require a new simulation tick');
assert.equal(observe(local, a, 7, 'defeat', 3500), false, 'No duplicate edge');
assert.equal(observe(local, a, 7, 'playing', 3600), false, 'Rebuild rearms the next live defeat');
assert.equal(observe(local, a, 7, 'defeat', 3700, false), false, 'Reduced motion skips collapse');
assert.equal(local.active, false);
assert.equal(observe(local, a, 7, 'playing', 3800), false);
assert.equal(observe(local, b, 7, 'defeat', 3850), false, 'Replacement client is a new seat');
assert.equal(observe(local, b, 8, 'playing', 3900), false);
assert.equal(observe(local, b, 9, 'defeat', 3950), false, 'New local village is not an observed loss');
console.log('Core defeat: live seat edge, 1050ms wall-clock, reload/rebuild, reduced motion, owner isolation PASS');
