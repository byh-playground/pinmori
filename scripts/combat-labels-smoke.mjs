import assert from 'node:assert/strict';
import { combatLabelLife, combatLabelPose, COMBAT_LABELS } from '../src/combat-labels.js';

const sample = (type, value, ageMs, other) => ({ type, value, ageMs, ...other });
assert.equal(combatLabelLife(sample('hit', 30, 0)), COMBAT_LABELS.hit);
assert.equal(combatLabelLife(sample('hit', 75, 0, { heavyHit: true })), COMBAT_LABELS.heavy);
assert.equal(combatLabelPose(sample('hit', 30, 65)).text, '30');
assert.equal(combatLabelPose(sample('repair-beam', 13, 65)).text, '+13');
assert.ok(combatLabelPose(sample('hit', 100, 65, { heavyHit: true })).scale >
    combatLabelPose(sample('hit', 30, 65)).scale);
assert.ok(combatLabelPose(sample('hit', 30, 65)).lift > 0);
assert.ok(combatLabelPose(sample('hit', 30, 590)).alpha < 0.1);
assert.equal(combatLabelPose(sample('hit', 30, 600)), null);
assert.equal(combatLabelPose(sample('hit', 0, 15)), null);
assert.equal(combatLabelPose(sample('deposit', 1000, 15)), null);
assert.equal(combatLabelPose(sample('repair-beam', 13, 65), true).lift, 0);
console.log('Combat label timing, heavy hierarchy, reduced motion and resource exclusion PASS');
