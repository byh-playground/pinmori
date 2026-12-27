import assert from 'node:assert/strict';
import { CombatLabelMotion, CombatLabelTracks, COMBAT_LABELS } from '../src/combat-labels.js';

const sample = (type, value, ageMs, other) => ({ type, value, ageMs, ...other });
assert.equal(CombatLabelMotion.life(sample('hit', 30, 0)), COMBAT_LABELS.hit);
assert.equal(CombatLabelMotion.life(sample('hit', 75, 0, { heavyHit: true })), COMBAT_LABELS.heavy);
assert.equal(CombatLabelMotion.pose(sample('hit', 30, 65)).text, '30');
assert.equal(CombatLabelMotion.pose(sample('repair-beam', 13, 65)).text, '+13');
assert.ok(CombatLabelMotion.pose(sample('hit', 100, 65, { heavyHit: true })).scale >
    CombatLabelMotion.pose(sample('hit', 30, 65)).scale);
assert.ok(CombatLabelMotion.pose(sample('hit', 30, 65)).lift > 0);
assert.ok(CombatLabelMotion.pose(sample('hit', 30, 590)).alpha < 0.1);
assert.equal(CombatLabelMotion.pose(sample('hit', 30, 600)), null);
assert.equal(CombatLabelMotion.pose(sample('hit', 0, 15)), null);
assert.equal(CombatLabelMotion.pose(sample('deposit', 1000, 15)), null);
assert.equal(CombatLabelMotion.pose(sample('repair-beam', 13, 65), true).lift, 0);
console.log('Combat label timing, heavy hierarchy, reduced motion and resource exclusion PASS');

const launches = Array.from({ length: 30 }, (_, id) => CombatLabelMotion.launch(id));
assert.ok(launches.some(({ vx }) => vx < 0) && launches.some(({ vx }) => vx > 0));
assert.deepEqual(CombatLabelMotion.launch(7), CombatLabelMotion.launch(7));
const hit = { id: 7, type: 'hit', value: 30, ageMs: 0 };
const path = [0, 150, 300, 450, 570].map(age => CombatLabelMotion.pose(hit, false, age));
assert.notEqual(path[1].shift, 0);
assert.ok(path[1].lift > path[0].lift);
assert.ok(path[4].lift < path[2].lift);
assert.ok(path[4].scale < path[3].scale && path[3].scale < path[2].scale);
assert.equal(CombatLabelMotion.pose(hit, true, 450).shift, 0);

const tracks = new CombatLabelTracks();
const place = () => ({ x: 10, y: 20, slot: 22 });
tracks.advance('board-a', 0);
assert.ok(tracks.admit(hit, 0, 1, place));
const live = tracks.active[0];
// The next presentation sample can temporarily omit a hit, then report it again.
tracks.advance('board-a', 110);
assert.equal(tracks.age(live), 110);
assert.equal(tracks.admit({ ...hit, ageMs: 5 }, 0, 1, place), false);
assert.equal(tracks.admit({ ...hit, id: 8 }, 0, 1, place), false);
assert.ok(tracks.admit({ ...hit, id: 9, heavyHit: true }, 1, 1, place));
assert.equal(tracks.active[0], live);
assert.equal(live.slot, 22);
tracks.advance('board-a', 540);
assert.ok(!tracks.active.includes(live));
assert.equal(tracks.admit({ ...hit, id: 8 }, 0, 1, place), false, 'a previously rejected hit cannot flash in late');
assert.equal(tracks.admit(hit, 0, 1, place), false, 'an expired sample cannot respawn');
tracks.advance('board-b', 0);
assert.equal(tracks.active.length, 0);
assert.ok(tracks.admit(hit, 0, 1, place), 'a new scene may reuse an event id');
console.log('Ballistic motion, monotonic shrink, stable IDs, sample gap and crowd admission PASS');
