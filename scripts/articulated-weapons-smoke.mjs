import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const { CONFIG, createBattleWorld, getBuildingPosition, stepGame, TIME } = await import('@game/sim');
const { ForecastBranch } = await import('@game/forecast');
const { rectangleSizes, GridRectangle, FacilityRecipe } = await import('@game/rect-build');
const { ArticulatedBody } = await import('../src/articulated-body.js');
const { VillageFrame } = await import('../src/village-footprint.js');
const { OrbitMotion } = await import('../src/orbit.js');

// Straighten one real boss across the edge of the weapon query so that the
// head is always outside it. No collision or targeting functions are mocked.
function encounter(type, distance) {
    const core = { type:'core', col: 4, row: 2, count: 0 };
    const [w,h] = rectangleSizes.find(([x,y]) => FacilityRecipe.types(x,y).includes(type));
    const world = createBattleWorld({
        a: { cols:10, rows:6, buildings:[core,{ type, col:0, row:0, cells:GridRectangle.cells(w,h) }] },
        b: { cols:10, rows:6, buildings:[core,{ type:'barracks', col:0, row:0, count:1 }] },
        distance: 1800,
    });
    for (const v of world.villages)
        v.order = { type:'follow', x:v.base.x, y:v.base.y, targetId:null };
    const building = world.buildings.at(-1);
    const weapon = CONFIG.buildings[type].weapon;
    const origin = weapon ? getBuildingPosition(world.base,building) :
        { x:world.base.x+VillageFrame.shape(world.base).halfWidth, y:world.base.y };
    if (weapon) building.weapon.fireAcc = TIME.start(weapon.intervalMs);
    const boss = world.units.at(-1);
    boss.type = 'charger';
    boss.boss = true;
    boss.giant = 5;
    const { spacing: stride } = ArticulatedBody.spec(boss);
    const x = origin.x + distance + 6 * stride, y = origin.y;
    Object.assign(boss, { x, y, homeX:x, homeY:y,
        dir:0, hp:15000, maxHp:15000, hitStopMs:5000, specialCooldown:TIME.start(5000) });
    ArticulatedBody.of(boss).initialize();
    const tail = ArticulatedBody.contacts(boss).at(-1);
    assert(tail.ownerUnit === boss && tail.linkIndex === 6);
    const restored = structuredClone(boss);
    const restoredTail = ArticulatedBody.contacts(restored).at(-1);
    assert.equal(ArticulatedBody.of(restored),ArticulatedBody.of(restored));
    assert.notEqual(ArticulatedBody.of(restored),ArticulatedBody.of(boss));
    assert.notEqual(restoredTail.motion,tail.motion);
    assert(!Object.keys(restoredTail).includes('motion'));
    const previous = tail.link.vz;
    restoredTail.motion.impulse(0,0,2,800);
    assert.equal(restoredTail.link.vz,previous+2);
    assert.equal(tail.link.vz,previous);
    return { world, boss, tail, weapon };
}

for (const type of ['socket','missileTurret','coilTurret','capacitorTurret']) {
    const { world, boss, tail, weapon } = encounter(type,CONFIG.buildings[type].weapon.range-40);
    stepGame(world);
    if (type === 'coilTurret') {
        assert.equal(boss.maxHp-boss.hp, weapon.damage, 'no second arc to the same enemy');
        assert(boss.slowRemaining > 0);
        continue;
    }
    const shot = world.projectiles[0];
    assert(shot,type + ' missed tail');
    if (type !== 'capacitorTurret') {
        assert(world.projectiles.every(p=>p.targetId === boss.id && p.targetLink === tail.linkIndex));
    } else {
        assert.equal(shot.targetId,null,'lob keeps its ground mark');
        assert(Math.abs(shot.tx-tail.x)<1);
    }
    const forecast = new ForecastBranch(world);
    for (let n=0;n<30 && boss.hp===boss.maxHp;n++) {
        stepGame(world);
        forecast.step();
    }
    assert(boss.hp < boss.maxHp,type + ' no impact');
    if (type !== 'missileTurret')
        assert.equal(boss.maxHp-boss.hp, weapon.damage, type + ' dealt duplicate damage');
    assert.deepEqual(forecast.state.units.find(u => u.id === boss.id).chain, boss.chain);
}

// Put two neighboring contacts inside the same powered orb. A latched
// contact stores exactly one ID and the tail takes the impulse locally.
{
    const { world, boss, weapon } = encounter('orbit', 0);
    const radius = OrbitMotion.radius(world.base, weapon.idleClearance);
    const tail = ArticulatedBody.contacts(boss).at(-1);
    const dx = world.base.x + radius - tail.x, dy = world.base.y - tail.y;
    for (const body of ArticulatedBody.contacts(boss)) {
        body.x += dx;
        body.y += dy;
    }
    stepGame(world);
    assert.equal(world.base.orbit.contacts.flat().filter(id => id === boss.id).length, 1);
    assert(boss.hp < boss.maxHp && tail.link.vx > 0);
    assert(!boss.impact);
}

// A long beam passes through multiple links, but spends one penetration.
{
    const { world, boss, tail } = encounter('piercerHall', 250);
    const soldier = world.units[0];
    const x = tail.x - 140, y = tail.y;
    Object.assign(soldier, { x, y });
    soldier.special = {
        kind: 'piercer', phase: 'warning', remaining: TIME.start(TIME.stepMs),
        remainingMs: TIME.stepMs, durationMs: TIME.stepMs,
        originX: x, originY: y, targetX: tail.x + 46, targetY: y, angle: 0,
    };
    stepGame(world);
    assert.equal(boss.maxHp-boss.hp, CONFIG.units.piercer.special.damage);
}
console.log('Articulated tracking, single blast, single arc, orbital contact, piercing and forecast PASS');
