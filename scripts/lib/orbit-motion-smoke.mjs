import assert from 'node:assert/strict';

const { OrbitMotion, OrbitGeometry } = await import('@game/orbit');
const { CONFIG, createGame, restoreGame, snapshotGame, stepGame } = await import('@game/sim');
const weapon = CONFIG.buildings.orbit.weapon;
const ms = CONFIG.timing.simulationStepMs;
const step = (base, state, powered, clearance, dt = ms) =>
    OrbitMotion.advance(base, state, weapon, powered, clearance, dt);

const base = { x: 100, y: 200, cols: 6, rows: 4, heading: 0.9 };
const clearance = weapon.idleClearance;
const r = OrbitMotion.radius(base, clearance);
const points = OrbitGeometry.points(base, clearance, 0.31, 6);
assert.deepEqual(points, OrbitGeometry.points({ ...base, heading: 2.31 }, clearance, 0.31, 6));
for (let i = 0; i < points.length; i++) {
    const p = points[i], q = points[(i + 1) % points.length];
    assert(Math.abs(Math.hypot(p.x - base.x, p.y - base.y) - r) < 1e-9);
    assert(Math.abs(Math.hypot(p.x - q.x, p.y - q.y) - r) < 1e-9, 'equal spacing on the circle');
}
const first = step(base, null, true, clearance);
const steady = step(base, first, true, clearance, 1500);
const coasting = step(base, steady, false, clearance);
assert(first.speed > weapon.idleSpeed && first.speed < weapon.activeSpeed);
assert(steady.speed > first.speed && steady.speed < weapon.activeSpeed);
assert(coasting.speed < steady.speed && coasting.speed > weapon.idleSpeed);
const same = step(base, null, true, clearance, 2 * ms);
const split = step(base, first, true, clearance);
assert(Math.abs(same.phase - split.phase) < 1e-12 && Math.abs(same.speed - split.speed) < 1e-12);
const outward = step(base, null, true, weapon.range);
assert(outward.radialVelocity > 0 && outward.clearance > clearance && outward.clearance < weapon.range);
const retarget = step(base, outward, true, weapon.orbRadius, 1);
assert(retarget.radialVelocity > 0, 'retargeting does not reverse radial velocity instantly');

const game = createGame({ seed: 271828 });
const { completedChallenges } = await import('./unlocked-fixture.mjs');
completedChallenges(game);
game.resources.parts = 20000;
stepGame(game, [{ type: 'buildRect', buildingType: 'orbit', col: 0, row: 0, w: 2, h: 1 }]);
for (let i = 0; i < 55; i++) stepGame(game);
assert(game.base.orbit?.count === 2);
const enemy = game.units.find(u => u.factionId !== 0);
assert(enemy);

const current = game.base.orbit;
const [spot] = OrbitGeometry.points(game.base, current.clearance, current.phase + 0.01, 1);
Object.assign(enemy, { x: spot.x, y: spot.y, z: 0, hitStopMs: 1000 });
delete enemy.impact;
const before = enemy.hp;
stepGame(game);
assert(game.base.orbit.fast && game.base.orbit.speed > weapon.idleSpeed);
assert(enemy.hp < before, 'a real powered ring hits on its circular sweep');
assert(enemy.impact?.vzFP > 0, 'powered orb transfers lift');
const saved = snapshotGame(game);
assert.deepEqual(snapshotGame(restoreGame(saved)), saved, 'motor speed and radial state survive save/load');
for (const unit of game.units) if (unit.factionId !== 0) unit.x += 900;
stepGame(game);
assert(!game.base.orbit.fast && game.base.orbit.speed > weapon.idleSpeed);
console.log('Circle geometry, launch torque, coast, radial inertia, swept damage and save PASS');
