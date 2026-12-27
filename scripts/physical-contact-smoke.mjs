import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const { createBattleWorld, stepGame, CONFIG, FP, TIME, impulseDamage } = await import('@game/sim');
const { ForecastBranch } = await import('@game/forecast');
const { rectangleSizes, GridRectangle, FacilityRecipe } = await import('@game/rect-build');
const { VillageFrame } = await import('@game/village-footprint');

function clash(type, cols = 6, soldier = false) {
    const [w, h] = rectangleSizes.find(([x, y]) => FacilityRecipe.types(x, y).includes(type));
    const core = { type: 'core', col: 4, row: 2, count: 0 };
    const a = { cols: 10, rows: 6, buildings: [core, { type, col: 0, row: 0, cells: GridRectangle.cells(w, h) }] };
    const b = { cols, rows: cols === 6 ? 4 : 6, buildings: [{ ...core, col: 2, row: 1 }] };
    if (soldier) b.buildings.push({ type: 'barracks', col: 0, row: 0, count: 1 });
    const world = createBattleWorld({ a, b, distance: 900 });
    for (const v of world.villages) v.order = { type: 'follow', x: v.base.x, y: v.base.y, targetId: null };
    return world;
}

// Give the body a single initial position. Never pin it between contacts.
for (const [type, x, y] of [
    ['saw', 68, 40], ['saw', 68, -40], ['bar', 130, 0],
    ['drum', 65, 0], ['vertical', 75, 0], ['ring', 40, 0],
]) {
    const game = clash(type, 6, true);
    const enemy = game.units[0];
    const base = game.base;
    const start = VillageFrame.toWorld(base, VillageFrame.shape(base).halfWidth + x, y);
    Object.assign(enemy, start, { homeX: start.x, homeY: start.y, hp: 5000, maxHp: 5000, hitStopMs: 500 });
    for (let i = 0; i < 2 && enemy.hp === 5000; i++) stepGame(game);
    assert(enemy.hp < 5000 && enemy.impact?.vzFP > 0, type + ' missing launch');
    if (type === 'saw') assert(enemy.impact.vyFP * y > 0, 'opposite blade tangents');
    const hp = enemy.hp;
    let peak = 0;
    for (let i = 0; i < 12; i++) {
        stepGame(game);
        peak = Math.max(peak, enemy.z);
        if (!enemy.z) break;
    }
    const travel = Math.hypot(enemy.x - start.x, enemy.y - start.y);
    console.log(type, y, 'height', peak, 'travel', travel.toFixed(1));
    assert(peak > 0 && travel > 10 && !enemy.z, type + ' failed free flight');
    assert.equal(enemy.hp, hp, type + ' hit again outside reach');
}

function hullStrike(type, cols) {
    const world = clash(type, cols);
    const [a, b] = world.villages.map(v => v.base);
    b.x = a.x + VillageFrame.shape(a).halfWidth + VillageFrame.shape(b).halfWidth + 60;
    const start = b.x;
    for (let i = 0; i < 2 && b.hp === b.maxHp; i++) stepGame(world);
    assert(b.hp < b.maxHp && b.recoil?.vx > 0, type + ' missing hull impulse');
    assert(Math.hypot(b.recoil.vx, b.recoil.vy) <= CONFIG.impact.hullKickLimit + 1 / FP);
    const kick = b.recoil.vx;
    const afterHit = b.hp;
    const impulse = Math.hypot(b.recoil.vx, b.recoil.vy) * b.cols * b.rows;
    assert(Math.abs(b.maxHp - b.hp - impulseDamage(impulse)) < 0.1);
    const forecast = new ForecastBranch(world);
    forecast.advance(5);
    for (let i = 0; i < 5; i++) stepGame(world);
    assert.deepEqual(forecast.state.villages[1].base, b);
    assert(b.x > start);
    assert.equal(b.hp, afterHit, 'no extra damage for continuous contact');
    console.log(type, cols, 'core damage', (b.maxHp - b.hp).toFixed(1), 'push', (b.x - start).toFixed(1));
    return kick;
}
assert(hullStrike('saw', 6) > hullStrike('saw', 10));
for (const type of ['bar', 'drum', 'vertical', 'ring']) hullStrike(type, 6);

function collide(speed, airborne = false) {
    const deck = { cols: 6, rows: 4, buildings: [{ type: 'core', col: 2, row: 1, count: 0 }] };
    const world = createBattleWorld({ a: deck, b: deck });
    const [a, b] = world.villages.map(v => v.base);
    world.order = { type: 'follow', x: a.x, y: a.y, targetId: null };
    b.x = a.x + 2 * VillageFrame.shape(a).halfWidth + 1;
    a.recoil = { vx: speed, vy: 0 };
    if (airborne) {
        delete a.recoil;
        a.jump = { startedMs: 0, distance: 500, vx: speed, vy: 0 };
    }
    stepGame(world);
    assert(b.recoil?.vx > 0);
    assert.equal(a.hp, b.hp);
    assert(a.hp < a.maxHp);
    const received = a.maxHp - a.hp;
    console.log('hull', speed, airborne, received);
    return received;
}
assert(collide(100) > collide(40));
collide(300, true);

function charge(vx) {
    const world = clash('boost', 6, true);
    const driver = world.units[0];
    const hull = world.base;
    const edge = hull.x + VillageFrame.shape(hull).halfWidth;
    Object.assign(driver, {
        x: edge + 24, y: hull.y, type: 'charger', radius: CONFIG.units.charger.radius,
        special: { kind: 'charger', phase: 'charge', angle: Math.PI, motorStarted: true,
            hitIds: [], remaining: TIME.start(500), remainingMs: 500 },
        impact: { vxFP: -vx * FP, vyFP: 0, remaining: TIME.start(350), remainingMs: 350,
            durationMs: 350, remainderX: 0, remainderY: 0 },
    });
    stepGame(world);
    assert(hull.recoil?.vx < 0 && driver.impact.vxFP > 0);
    const hit = hull.maxHp - hull.hp;
    assert(hit > 0);
    stepGame(world);
    assert.equal(hull.maxHp - hull.hp, hit);
    return hit;
}
assert(charge(320) > charge(140));
console.log('Charger speed, recoil and single impact PASS');
