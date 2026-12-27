import assert from 'node:assert/strict';
import './lib/game-imports.mjs';
const { UnitImpactModel } = await import('../src/unit-impact.js');
const config = {
    maxSpeed: 180,
    contactMs: 50,
    durationMs: 250,
    settleSpeed: 1,
    launch: { maxSpeed: 450, liftRatio: 0.5, gravity: 900 },
};
const time = { stepMs: 50, start: (n) => n / 50, remainingMs: (n) => n * 50, advance: (n) => n - 1 };
const model = new UnitImpactModel(100, time, config, (u) => u.mass);
const a = { mass: 1 },
    b = { mass: 2 };
assert.equal(model.body(a), model.body(a));
assert.notEqual(model.body(a), model.body(b));
model.body(a).applyImpulse({ x: 30, y: 0, z: 20 });
model.body(b).applyImpulse({ x: 30, y: 0, z: 20 });
assert.equal(a.impact.vxFP, 3000);
assert.equal(b.impact.vxFP, 1500);
const restored = structuredClone(a);
assert.notEqual(model.body(restored), model.body(a));
for (let i = 0; i < 15 && UnitImpactModel.isAirborne(a); i++) {
    assert.equal(model.body(a).advanceHeight(50), model.body(restored).advanceHeight(50));
    assert.deepEqual(restored, a);
}
model.body(a).clear();
assert.ok(!('impact' in a));
assert.ok('impact' in restored && 'impact' in b);
assert.ok(model.body(a).launchArc(100, 20));
assert.equal(model.body(a).launchArc(100, 20), false);
console.log('Unit impact ownership: isolated bodies, mass response, restored trajectory, landing and clear passed.');
