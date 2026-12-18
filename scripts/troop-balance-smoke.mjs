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
    applyCommand, capacity, CONFIG, createBattleWorld, createGame, getBuildPreview, getBuildingAtCell,
    isOutdatedCampaignSave, restoreGame, snapshotGame, stepGame,
} = await import('@game/sim');
const { hullDistance } = await import('@game/village-footprint');
const { BuildStroke } = await import('@game/build-stroke');
const { BARRACKS_SHAPES, barracksType } = await import('@game/barracks');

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
    if (damage != null) assert.equal(unit.heal?.amount ?? unit.special?.damage ?? unit.damage, damage, type);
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
const current = snapshotGame(createGame({ mode: 'campaign', seed: 271828 }));
assert.equal(current.schema, 23);
const older = { ...current, schema: 22 };
assert.ok(isOutdatedCampaignSave(older));
assert.throws(() => restoreGame(older), /이전 버전/);
assert.equal(older.schema, 22, 'validating an older campaign does not rewrite the save');


function place(state, col, row, type = 'barracks') {
    const check = getBuildPreview(state, type, col, row);
    assert.ok(check.ok, JSON.stringify({ col, row, cap: capacity(state, true), check }));
    const before = state.resources.parts;
    applyCommand(state, { type: 'build', buildingType: type, col, row });
    assert.equal(before - state.resources.parts, check.cost.parts);
    return getBuildingAtCell(state, col, row);
}

const roster = createGame({ seed: 271828 });
roster.resources.parts = 10000;
const newBarracks = place(roster, 0, 0);
for (let i = 0; i < 40; i++) stepGame(roster);
const previous = roster.units.filter(u => u.buildingId === newBarracks.id);
assert.ok(previous.some(u => u.hp > 0 && u.type === 'melee'));
assert.equal(getBuildPreview(roster, 'barracks', 1, 0).cost.parts, 75);
roster.projectiles.push({ sourceId: previous[0].id });
const kills = roster.stats.kills;
const ranged = place(roster, 1, 0);
assert.ok(roster.projectiles.every(shot => shot.sourceId !== previous[0].id));
assert.equal(roster.stats.kills, kills);
assert.equal(ranged.id, newBarracks.id);
assert.equal(ranged.invested.parts, 125);
const recruited = roster.units.filter(u => u.buildingId === ranged.id);
assert.equal(recruited.length, 5);
assert.ok(recruited.every(u => u.type === 'ranged' && previous.every(old => old.id !== u.id)));

const world = createGame({ seed: 271828 });
world.resources.parts = 1000000;
for (let level = 1; level <= 12; level++) applyCommand(world, { type: 'expand-village', level });
const slots = [];
for (let row = 3; row + 2 < world.base.rows; row += 4)
    for (let col = 0; col + 4 < world.base.cols; col += 6) slots.push({ col, row });
assert.ok(slots.length >= 10);
function slotBuild(shape, offset = slots.shift()) {
    let result;
    for (const cell of shape) result = place(world, offset.col + cell.col, offset.row + cell.row);
    return result;
}
const shieldSlot = slots.shift();
const bomberShape = [{ col: 0, row: 0 }, { col: 0, row: 1 },
    { col: 1, row: 1 }, { col: 0, row: -1 }];
assert.equal(barracksType(bomberShape.slice(0, 3)), 'shieldHall');
assert.equal(barracksType(bomberShape), 'bomberHall');
const shield = slotBuild(bomberShape.slice(0, 3), shieldSlot);
assert.equal(shield.invested.parts, 200);

// Pending works reserve capacity, so no fast batch can sneak over the gate.
for (let i = 0; i < 2; i++) slotBuild(BARRACKS_SHAPES.piercerHall);
for (let i = 0; i < 3; i++) slotBuild(BARRACKS_SHAPES.chargerHall);
for (let row = 0; row < world.base.rows && capacity(world, true) < 299; row++) {
    for (let col = 0; col < world.base.cols && capacity(world, true) < 299; col++) {
        const check = getBuildPreview(world, 'barracks', col, row);
        // Leave a gap around the fixture so the last cell stays unambiguous.
        if (Math.abs(col - shieldSlot.col) <= 2 && Math.abs(row - shieldSlot.row) <= 2) continue;
        if (check.ok && check.chain.buildingId == null) place(world, col, row);
    }
}
assert.equal(capacity(world, true), 299);
const last = { col: shieldSlot.col, row: shieldSlot.row - 1 };
const quote = getBuildPreview(world, 'barracks', last.col, last.row);
assert.deepEqual([quote.previousCapacity, quote.nextCapacity, quote.replacesSquad, quote.cost.parts],
    [5, 25, true, 400]);
const stroke = new BuildStroke(1, 'barracks', 0);
stroke.samplePointer({ x: last.col * 10, y: last.row * 10 }, (x, y) => ({
    inBounds: true, col: Math.round(x / 10), row: Math.round(y / 10),
}));
stroke.update(world, getBuildPreview);
assert.deepEqual(stroke.accepted, [last]);
assert.equal(stroke.cost, 400);
assert.equal(place(world, last.col, last.row).invested.parts, 600);
assert.equal(capacity(world, true), 319);
let blocked = 0;
let socket;
for (let row = 0; row < world.base.rows; row++) for (let col = 0; col < world.base.cols; col++) {
    if (getBuildingAtCell(world, col, row)) continue;
    const troop = getBuildPreview(world, 'barracks', col, row);
    assert.equal(troop.code, 'capacity');
    blocked++;
    if (getBuildPreview(world, 'socket', col, row).ok) socket ??= { col, row };
}
assert.ok(blocked > 0 && socket);
place(world, socket.col, socket.row, 'socket');
const saved = restoreGame(snapshotGame(world));
assert.equal(capacity(saved, true), 319);
console.log('Pinmori unit balance: fresh roster %d→%d, reserved %d→%d, draft/charged 400, %d troop cells blocked and socket allowed',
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
            cells: BARRACKS_SHAPES[hall], count: 1 }] },
        b: deck,
        distance: 1500,
    });
    const actor = battle.units.find(u => u.type === type);
    const enemy = battle.villages[1].base;
    Object.assign(actor, { x: enemy.x - enemy.radius - start, y: enemy.y });
    let cue;
    for (let i = 0; i < 24 && enemy.hp === enemy.maxHp; i++) {
        stepGame(battle);
        if (cue == null && actor.special) cue = hullDistance(enemy, actor);
    }
    assert.ok(cue >= lowerRange);
    assert.equal(enemy.maxHp - enemy.hp, damage);
    console.log('%s actual warning at %su and hit %d HP', type, cue, damage);
}
