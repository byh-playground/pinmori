// Reuse the GameKit pin verified by npm run prepare:relay.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const sdk = process.env.PINMORI_GAMEKIT_DIR || resolve(root, '.qa-gamekit');
registerHooks({
    resolve(spec, context, next) {
        if (spec.startsWith('@game/')) {
            const url = pathToFileURL(resolve(root, 'src', spec.slice(6) + '.js'));
            return { url: url.href, shortCircuit: true };
        }
        if (spec.startsWith('@gamekit/')) {
            const url = pathToFileURL(resolve(sdk, spec.slice(9) + '.js'));
            return { url: url.href, shortCircuit: true };
        }
        return next(spec, context);
    },
});

const { createGame, createBattleWorld, applyCommand, stepGame } = await import('@game/sim');
const { ChallengeLedger } = await import('../src/challenges.js');
const { CombatChallengeTracker } = await import('../src/challenge-combat.js');
const { rectangleSizes, GridRectangle, FacilityRecipe } = await import('../src/rect-build.js');
const { VillageFrame } = await import('../src/village-footprint.js');
const { OrbitMotion } = await import('../src/orbit.js');

function fixture(type) {
    const game = createGame({ mode: 'campaign', seed: 271828 });
    game.resources.parts = 100000;
    for (const level of [1, 2]) applyCommand(game, { type: 'expand-village', level });
    const [w, h] = rectangleSizes.find(([x, y]) => FacilityRecipe.types(x, y).includes(type));
    const tracker = game.stats.challenges;
    if (type !== 'socket') tracker.unlocked.push(type);
    for (let col = 0; col < (type === 'socket' ? 3 : 1); col++) {
        applyCommand(game, { type: 'buildRect', buildingType: type, col, row: 0, w, h });
        assert.equal(game.buildings.at(-1).type, type);
    }
    while (game.buildings.at(-1).progress < 1) stepGame(game);
    // The opening village garrison is the nearest real enemy squad now that
    // wild packs are gone. Move only the observation party into wake range.
    const opening = game.villages.find((v) => v.opening);
    assert(opening);
    const dx = opening.base.x - 700 - game.base.x, dy = opening.base.y - game.base.y;
    game.base.x += dx; game.base.y += dy;
    for (const unit of game.units.filter((u) => u.villageId === 0)) { unit.x += dx; unit.y += dy; }
    for (let i = 0; i < 2; i++) stepGame(game);
    const enemies = game.units.filter((u) => u.villageId === opening.id && u.type === 'melee' && u.hp > 0).slice(0, 3);
    assert.equal(enemies.length, 3);
    // Return to the empty start area so the fixture weapon cannot score the
    // challenge against the garrison before the controlled strike begins.
    game.base.x -= dx; game.base.y -= dy;
    for (const unit of game.units.filter((u) => u.villageId === 0 || enemies.includes(u))) {
        unit.x -= dx; unit.y -= dy;
    }
    delete game.buildings.at(-1).contacts;
    for (const enemy of enemies) enemy.hp = enemy.maxHp = 5000;
    // Rebuild the spatial index after teleporting the garrison back with us;
    // otherwise the first controlled tick can miss a target entirely.
    stepGame(game);
    if (type === 'ram') applyCommand(game, { type: 'move', x: game.base.x + 500, y: game.base.y });
    return { game, tracker, enemies };
}

// Keep targets in the intended arc to isolate the normal targeting,
// projectile, impulse and award paths from a particular steering pattern.
function strike(type, reward, offsets) {
    const { game, tracker, enemies } = fixture(type);
    const { halfWidth } = VillageFrame.shape(game.base);
    assert(!tracker.unlocked.includes(reward));
    for (let n = 0; n < 48 && !tracker.unlocked.includes(reward); n++) {
        for (const [i, [dx, dy]] of offsets.entries()) {
            const [x, y] =
                type === 'orbit' ? [dx * OrbitMotion.radius(game.base, 35), 0] : [halfWidth + dx, dy];
            const point = VillageFrame.toWorld(game.base, x, y);
            const enemy = enemies[i];
            Object.assign(enemy, point, { homeX: point.x, homeY: point.y, z: 0 });
            delete enemy.impact;
        }
        stepGame(game);
    }
    assert(tracker.unlocked.includes(reward), type + ' failed: ' + JSON.stringify(tracker.progress));
    console.log(type, reward, game.tick);
}
strike('socket', 'capacitorTurret', [[90, 0]]);
strike('coilTurret', 'electricHall', [
    [60, -34],
    [60, 0],
    [60, 34],
]);
strike('capacitorTurret', 'artilleryHall', [
    [220, -32],
    [220, 0],
    [220, 32],
]);
strike('orbit', 'ring', [
    [1, 0],
    [-1, 0],
]);
strike('ram', 'saw', [
    [42, -30],
    [42, 0],
    [42, 30],
]);
strike('saw', 'bar', [
    [42, 40],
    [42, -40],
]);
strike('vertical', 'drum', [
    [35, 0],
    [78, 0],
]);
strike('claw', 'crusher', [
    [68, -50],
    [68, 0],
    [68, 50],
]);

// Touching two enemies repeatedly on the same blade is still only one side.
{
    const { game, tracker, enemies } = fixture('saw');
    const { halfWidth } = VillageFrame.shape(game.base);
    for (let i = 0; i < 9; i++) {
        for (const [index, y] of [35, 65].entries()) {
            const p = VillageFrame.toWorld(game.base, halfWidth + 42, y);
            Object.assign(enemies[index], p, { homeX: p.x, homeY: p.y, z: 0 });
            delete enemies[index].impact;
        }
        stepGame(game);
    }
    assert.equal(tracker.progress.bar, 1);
    assert(!tracker.unlocked.includes('bar'));
}

{
    const { game, tracker, enemies } = fixture('orbit');
    const v = game.villages[0];
    const p = (sign) => VillageFrame.toWorld(game.base, sign * 200, 0);
    CombatChallengeTracker.of(v).orbit(enemies[0], p(1));
    CombatChallengeTracker.of(v).orbit(enemies[0], p(-1));
    assert(!tracker.unlocked.includes('ring'));
    for (let i = 0; i < 21; i++) stepGame(game);
    CombatChallengeTracker.of(v).orbit(enemies[1], p(1));
    assert(!tracker.unlocked.includes('ring'));
    CombatChallengeTracker.of(v).orbit(enemies[2], p(-1));
    assert(tracker.unlocked.includes('ring'));
}

function ramCore(boost, distance, expected) {
    const core = { type: 'core', col: 4, row: 2, count: 0 };
    const a = {
        cols: 10,
        rows: 6,
        buildings: [core, { type: 'ram', col: 0, row: 0, cells: GridRectangle.cells(2, 2) }],
    };
    if (boost) a.buildings.push({ type: 'boost', col: 0, row: 2, cells: GridRectangle.cells(2, 2) });
    const b = { cols: 10, rows: 6, buildings: [core] };
    const game = createBattleWorld({ a, b, distance });
    const [v, rival] = game.villages;
    const tracker = (v.stats.challenges = ChallengeLedger.empty());
    applyCommand(v, { type: 'move', x: rival.base.x, y: rival.base.y });
    for (let i = 0; i < 80 && !tracker.unlocked.includes('engine'); i++) stepGame(game);
    assert(rival.base.hp < rival.base.maxHp);
    assert.equal(tracker.unlocked.includes('engine'), expected);
}
ramCore(false, 480, false);
ramCore(true, 440, false); // Boost starts after contact. No extra damage while pressed.
ramCore(true, 480, true);
console.log('Orb window, separate targets, ram with and without boost PASS');
// A real pull is insufficient by itself. A friendly soldier must finish the
// target in the short window. The wire's own damage cannot claim this.
for (const lethalWire of [false, true]) {
    const {
        game,
        tracker,
        enemies: [enemy],
    } = fixture('wire');
    const point = VillageFrame.toWorld(game.base, VillageFrame.shape(game.base).halfWidth + 240, 0);
    const ally = game.units.find((u) => u.type === 'melee' && u.villageId === 0);
    Object.assign(enemy, point, { homeX: point.x, homeY: point.y, hp: lethalWire ? 1 : 5000 });
    for (let n = 0; n < 18 && !enemy.lastWire && enemy.hp > 0; n++) {
        Object.assign(enemy, point);
        stepGame(game);
    }
    assert(!tracker.unlocked.includes('claw'));
    if (lethalWire) {
        assert.equal(enemy.hp, 0);
        assert(!enemy.lastSoldierHit);
    } else {
        assert.equal(enemy.lastWire.villageId, 0);
        assert(enemy.impact.vxFP < 0);
        enemy.hp = 1;
        applyCommand(game, { type: 'attack', targetId: enemy.id, x: enemy.x, y: enemy.y });
        for (let n = 0; n < 30 && enemy.hp > 0; n++) {
            Object.assign(ally, { x: enemy.x + 22, y: enemy.y });
            stepGame(game);
        }
        assert(enemy.lastSoldierHit);
        assert(tracker.unlocked.includes('claw'));
    }
}

for (const type of ['ram', 'hammer']) {
    const {
        game,
        tracker,
        enemies: [enemy],
    } = fixture(type);
    for (const u of game.units)
        if (u.villageId === 0 && u.type !== 'worker') {
            u.x = game.base.x - 450;
            u.y = game.base.y;
        }
    enemy.boss = true;
    enemy.giant = 6;
    enemy.hp = 1;
    for (let n = 0; n < 18 && enemy.hp > 0; n++) {
        const dx = type === 'ram' ? 42 : 133;
        const point = VillageFrame.toWorld(game.base, VillageFrame.shape(game.base).halfWidth + dx, 0);
        Object.assign(enemy, point, { homeX: point.x, homeY: point.y });
        stepGame(game);
    }
    assert.equal(enemy.hp, 0);
    assert.deepEqual(enemy[type + 'By'], [0]);
    if (type === 'ram') assert(tracker.unlocked.includes('hammer'));
    else assert.equal(tracker.progress.arm, 1);
}
console.log('Harpoon lethal-source distinction and attributed boss strikes PASS');
