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

const {
    applyCommand, capacity, CONFIG, createBattleWorld, createGame, getRectPreview, getBuildingAtCell,
    isOutdatedCampaignSave, restoreGame, snapshotGame, stepGame,
} = await import('@game/sim');
const { VillageHull } = await import('@game/village-footprint');
const { GridRectangle } = await import('../src/rect-build.js');

const roles = [
    ['barracks', 'melee', 50, 10, 200, 150, 30, 5, 750],
    ['shieldHall', 'shield', 200, 5, 900, 112.5, 24, 5, 1000],
    ['chargerHall', 'charger', 350, 1, 3000, 150, 100, 200, 1500],
    ['range', 'ranged', 125, 10, 120, 125, 30, 300, 1000],
    ['piercerHall', 'piercer', 300, 3, 150, 125, 100, 600, 2000],
    ['artilleryHall', 'artillery', 400, 2, 125, 100, 150, 800, 3000],
    ['electricHall', 'electric', 500, 10, 150, 150, 30, 125, 500],
    ['repairHall', 'repair', 350, 5, 250, 100, 50, 150, 1000],
    ['bomberHall', 'bomber', 600, 25, 75, 250, 75, 60, null],
];
for (const [facility, type, parts, cap, hp, speed, damage, range, period] of roles) {
    const b = CONFIG.buildings[facility], unit = CONFIG.units[type];
    assert.deepEqual([b.cost.parts, b.squad.capacity, unit.hp, unit.speed], [parts, cap, hp, speed], type);
    assert.equal(unit.special?.range ?? unit.range, range, type);
    if (damage != null) assert.equal(unit.heal?.amount ?? unit.special?.referenceDamage ?? unit.special?.damage ?? unit.damage, damage, type);
    if (period != null) assert.equal(unit.special?.cooldownMs ?? unit.attackIntervalMs, period, type);
}
assert.equal(CONFIG.units.charger.radius, 20);
assert.equal(CONFIG.units.electric.radius, 20);
assert.equal(CONFIG.units.charger.renderScale, 1.88);
assert.equal(CONFIG.units.electric.renderScale, undefined, 'electric art is sized by the melee reference');
assert.equal(CONFIG.units.charger.special.distance, 180);
assert.equal(CONFIG.units.piercer.special.penetrations, 5);
assert.equal(CONFIG.units.artillery.special.minRange, 100);
assert.equal(CONFIG.units.bomber.special.blastRadius, 75);
assert.deepEqual(CONFIG.units.bomber.special.leap, { maxDistance: 300, tellMs: 300 });
assert.equal(CONFIG.units.repair.damage, 0);
assert.equal(CONFIG.units.repair.heal.energy, 1);
assert.equal(CONFIG.buildings.coilTurret.weapon.damage, 25);
assert.equal(CONFIG.buildings.capacitorTurret.weapon.damage, 50);
assert.equal(CONFIG.buildings.missileTurret.weapon.damage, 25);
assert.deepEqual([CONFIG.units.worker.hp, CONFIG.units.worker.speed], [75, 100]);
const { completedChallenges } = await import('./lib/unlocked-fixture.mjs');
const current = snapshotGame(createGame({ mode: 'campaign', seed: 271828 }));
assert.equal(current.schema, 30);
const older = { ...current, schema: 29 };
assert.ok(isOutdatedCampaignSave(older));
assert.throws(() => restoreGame(older), /이전 버전/);
assert.equal(older.schema, 29, 'validating an older campaign does not rewrite the save');


function place(state, col, row, type = 'barracks', w = 1, h = 1) {
    const check = getRectPreview(state, type, col, row, w, h);
    assert.ok(check.ok, JSON.stringify({ col, row, cap: capacity(state, true), check }));
    const before = state.resources.parts;
    applyCommand(state, { type: 'buildRect', buildingType: type, col, row, w, h });
    assert.equal(before - state.resources.parts, check.cost.parts);
    const hall = getBuildingAtCell(state, col, row);
    assert.equal(hall.type, type);
    assert.equal(hall.invested.parts, check.cost.parts);
    assert.deepEqual(hall.cells, GridRectangle.cells(w, h));
    return hall;
}

// An adjacent purchase leaves the first roster intact. Recruitment begins
// only when the new hall is complete and belongs to that separate building.
const roster = createGame({ seed: 271828 });
roster.resources.parts = 10000;
const newBarracks = place(roster, 0, 0);
for (let i = 0; i < 40; i++) stepGame(roster);
const previous = roster.units.filter(u => u.buildingId === newBarracks.id);
assert.ok(previous.some(u => u.hp > 0 && u.type === 'melee'));
const kills = roster.stats.kills;
const ranged = place(roster, 1, 0, 'range', 2, 1);
assert.equal(roster.stats.kills, kills);
assert.notEqual(ranged.id, newBarracks.id);
assert.equal(ranged.invested.parts, 125);
assert.deepEqual(roster.units.filter(u => u.buildingId === newBarracks.id), previous);
assert.ok(!roster.units.some(u => u.buildingId === ranged.id));
for (let i = 0; i < 40; i++) stepGame(roster);
const recruited = roster.units.filter(u => u.buildingId === ranged.id);
assert.equal(recruited.length, 5);
assert.ok(recruited.every(u => u.type === 'ranged' && previous.every(old => old.id !== u.id)));

const world = createGame({ seed: 271828 });
completedChallenges(world);
world.resources.parts = 1000000;
for (let level = 1; level <= 12; level++) applyCommand(world, { type: 'expand-village', level });

// The starting core and barracks reserve 15. Add 5 + 2×3 + 3×1 + 27×10
// places on the same tick to reach the last legal reservation at 299.
assert.equal(place(world, 0, 3, 'shieldHall', 3, 1).invested.parts, 200);
for (const col of [4, 8]) place(world, col, 3, 'piercerHall', 3, 1);
for (const col of [12, 16, 20]) place(world, col, 3, 'chargerHall', 4, 1);
for (let col = 0; col < 27; col++) place(world, col, 4);
assert.equal(capacity(world, true), 299);
const quote = getRectPreview(world, 'bomberHall', 0, 0, 4, 2);
assert.ok(quote.ok);
assert.equal(quote.cost.parts, 600);
assert.equal(place(world, 0, 0, 'bomberHall', 4, 2).invested.parts, 600);
assert.equal(capacity(world, true), 324);
let blocked = 0;
let socket;
for (let row = 0; row < world.base.rows; row++) for (let col = 0; col < world.base.cols; col++) {
    if (getBuildingAtCell(world, col, row)) continue;
    const troop = getRectPreview(world, 'barracks', col, row, 1, 1);
    assert.equal(troop.code, 'capacity');
    blocked++;
    if (getRectPreview(world, 'socket', col, row, 1, 1).ok) socket ??= { col, row };
}
assert.ok(blocked > 0 && socket);
place(world, socket.col, socket.row, 'socket');
const saved = restoreGame(snapshotGame(world));
assert.equal(capacity(saved, true), 324);
console.log('Pinmori unit balance: fresh roster %d→%d, reserved %d→%d, quoted/charged 600, %d troop cells blocked and socket allowed',
    previous.length, recruited.length, 299, capacity(saved, true), blocked);

// Confirm the published special range is actually acquired and used by the
// player simulation, rather than only appearing in stats/UI. These targets
// are both beyond the legacy 260-unit player acquisition ceiling.
for (const [type, hall, start, lowerRange, damage] of [
    ['piercer', 'piercerHall', 550, 500, 100],
    ['artillery', 'artilleryHall', 730, 700, 150],
]) {
    const core = { type: 'core', col: 2, row: 1, count: 0 };
    const deck = { cols: 6, rows: 4, buildings: [core] };
    const battle = createBattleWorld({
        a: { ...deck, buildings: [core, { type: hall, col: 0, row: 0,
            cells: GridRectangle.cells(type === 'piercer' ? 1 : 2, 3), count: 1 }] },
        b: deck,
        distance: 1500,
    });
    const actor = battle.units.find(u => u.type === type);
    const enemy = battle.villages[1].base;
    Object.assign(actor, { x: enemy.x - enemy.radius - start, y: enemy.y });
    let cue;
    for (let i = 0; i < 24 && enemy.hp === enemy.maxHp; i++) {
        stepGame(battle);
        if (cue == null && actor.special) cue = VillageHull.distance(enemy, actor);
    }
    assert.ok(cue >= lowerRange);
    assert.equal(enemy.maxHp - enemy.hp, damage);
    console.log('%s actual warning at %su and hit %d HP', type, cue, damage);
}
