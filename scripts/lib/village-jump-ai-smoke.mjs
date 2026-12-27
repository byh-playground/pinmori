import assert from 'node:assert/strict';

const { VillageHull } = await import('@game/village-footprint');
const { VillageTactics } = await import('@game/village-tactics');
const { VillageJumpPolicy } = await import('@game/village-jump-policy');

const base = (x, y, flags = {}) => ({
    x, y, rows: 6, cols: 6, hp: 2000, maxHp: 2000, radius: 112,
    heading: 0, ...flags,
});
const unit = (x, y, type = 'ranged', flags = {}) => ({
    id: Math.round(x + y), x, y, type, hp: 60, maxHp: 60,
    radius: 8, level: 1, factionId: 10, villageId: 2, ...flags,
});
const facility = (type, flags = {}) => ({ type, progress: 1, col: 5, row: 2, w: 1, h: 1, ...flags });
const village = (b, flags = {}) => ({
    id: 1, factionId: 9, mode: 'showcase', base: b, buildings: [facility('socket')],
    home: { x: b.x + 650, y: b.y }, elapsedMs: 1000,
    units: [], villages: [], nodes: [], order: { type: 'follow' },
    resources: { energy: 100, parts: 0 }, ...flags,
});
const view = (flags = {}) => ({
    allies: [], enemies: [], cores: [], fortifications: [], reports: [], allowed: () => true,
    sees: () => true, ...flags,
});
const options = { jumpAllowed: () => true,
    finishShotClear: (origin, target, range) => VillageHull.distance(target, origin) <= range };
const aim = 'village-jump-aim';
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// A ranged enemy currently enveloping the hull: a short, well-aligned hop
// home clears it, while an already safe walk, unknown or blocked landing may not.
const escaping = village(base(2000, 2000));
const danger = unit(2000, 2015);
const trapped = view({ enemies: [danger] });
const escape = VillageJumpPolicy.escape(escaping, trapped, options, escaping.home);
assert.equal(escape?.type, aim);
assert.ok(escape.x > escaping.base.x);
assert.ok(escape.releaseAfterMs <= 850);
assert.equal(VillageJumpPolicy.escape(escaping, trapped, { jumpAllowed: () => false }, escaping.home), null);
assert.equal(VillageJumpPolicy.escape(escaping, view({ enemies: [unit(1900, 2000, 'melee')] }), options, escaping.home), null);
assert.equal(VillageJumpPolicy.escape(escaping, view({ enemies: [danger], sees: () => false }), options, escaping.home), null);

const attacker = village(base(2000, 3000));
const target = base(2780, 3000, { id: 2, isCore: true, hp: 7, moving: true,
    factionId: 10, lastHitFaction: 9, target: { x: 3500, y: 3000 } });
const foe = village(target, { id: 2, factionId: 10, order: { type: 'move' }, buildings: [] });
const allies = [unit(2370, 3230, 'ranged', { factionId: 9, villageId: 1 })];
const chase = view({ allies, cores: [{ target, village: foe }], fortifications: [foe] });
attacker.villages = [attacker, foe];
const finish = VillageJumpPolicy.finish(attacker, chase, options, target);
assert.equal(finish?.type, aim);
assert.ok(finish.releaseAfterMs <= 950);
assert.equal(VillageJumpPolicy.finish(attacker, chase, { ...options, finishShotClear: () => false }, target), null);
target.lastHitFaction = 7;
assert.equal(VillageJumpPolicy.finish(attacker, chase, options, target), null);
target.lastHitFaction = 9;
target.rebuildUntilMs = 3000;
assert.equal(VillageJumpPolicy.finish(attacker, chase, options, target), null);
delete target.rebuildUntilMs;
target.moving = false;
assert.equal(VillageJumpPolicy.finish(attacker, chase, options, target), null);
target.moving = true;
assert.equal(VillageJumpPolicy.finish(attacker, view({ ...chase, allies: [] }), options, target), null);
foe.buildings = [facility('coilTurret')];
assert.equal(VillageJumpPolicy.finish(attacker, chase, options, target), null);
foe.buildings = [];
assert.equal(VillageJumpPolicy.finish(attacker, view({ ...chase, enemies: [unit(2700, 3000)] }), options, target), null);
assert.equal(VillageJumpPolicy.finish(attacker, view({ ...chase, reports: [{ target: { x: 2630, y: 3000 } }] }), options, target), null);

// Generic clustered fighters must never trigger the old opening jump.
const attack = village(base(2000, 2000), {
    buildings: [facility('barracks'), facility('socket')],
});
attack.units = Array.from({ length: 6 }, (_, i) =>
    unit(1880 - i * 20, 1960, 'melee', { id: 10 + i, villageId: 1, factionId: 9 }));
attack.units.push(unit(2550, 1970, 'melee'), unit(2550, 2020, 'melee'));
const opener = VillageTactics.decide(attack, { style: 'rotor', seed: 5, turn: 1 }, options);
assert.equal(opener.command?.type, 'attack');


attacker.buildings.push(facility('barracks'));
attacker.units = Array.from({ length: 7 }, (_, i) =>
    unit(2320, 3170 + i * 10, 'melee', { id: 80 + i, villageId: 1, factionId: 9 }));
const brain = { style: 'rotor', seed: 9, turn: 1 };
assert.equal(VillageTactics.decide(attacker, brain, options).command?.type, 'attack',
    'Even a retreating target does not allow a jump into a new engagement');
assert.equal(VillageTactics.decide(attacker, brain, options).command?.type, aim,
    'A proven attack engagement may take the one-shot finish');
assert.equal(brain.finishJumpTargetId, target.id);
assert.notEqual(VillageTactics.decide(attacker, brain, options).command?.type, aim,
    'No reattempt against the same target even if the previous hop failed');

console.log('AI jump policy: opener %s, escape %dms/%du, finish %dms/%du; blocked/shallow/safe/unsupported/fortified/guarded cases pass',
    opener.command.type, escape.releaseAfterMs, Math.round(escape.x - escaping.base.x),
    finish.releaseAfterMs, Math.round(finish.x - attacker.base.x));

// A real, awakened settlement consumes the accepted escape aim through its
// ordinary shared sim provider. The fixture merely places the observing core
// nearby; the same charge, free flight and landing run in both game modes.
const { createGame, createMultiplayerWorld, applyCommand, stepGame } = await import('@game/sim');
const {BoardPopulation, CampaignBoards} = await import('@game/board-runtime');
function observeMotion(world) {
    const site = BoardPopulation.villages(CampaignBoards.record(world)).filter(v => v.brain && !v.stronghold)
        .sort((a, b) => distance(a.base, world.base) - distance(b.base, world.base))[0];
    const spot = { x: site.base.x - 500, y: site.base.y };
    for (const u of world.units.filter(u => u.villageId === world.base.id)) {
        u.x += spot.x - world.base.x;
        u.y += spot.y - world.base.y;
    }
    Object.assign(world.base, spot);
    stepGame(world);
    const actor = world.villages.find(v => v.id === site.id);
    assert.ok(actor?.brain);
    const start = { x: actor.base.x, y: actor.base.y };
    actor.base.heading = 0;
    applyCommand(actor, {
        ...escape, x: start.x + escape.x - escaping.base.x, y: start.y,
    });
    assert.equal(actor.base.jumpAim?.heldMs, escape.releaseAfterMs);
    let airFrames = 0, distanceAtLanding = 0;
    for (let tick = 0; tick < 24; tick++) {
        const airborne = Boolean(actor.base.jump);
        stepGame(world);
        if (actor.base.jump) airFrames++;
        if (airborne && !actor.base.jump) {
            distanceAtLanding = Math.round(distance(actor.base, start));
            break;
        }
    }
    assert.ok(airFrames > 0 && distanceAtLanding > 0);
    return { airFrames, distanceAtLanding };
}
const solo = observeMotion(createGame({ seed: 271828 }));
const online = observeMotion(createMultiplayerWorld({ seed: 271828, playerId: 'test' }));
assert.deepEqual(solo, online);
console.log('Shared authoritative motion, solo vs online:', solo);
