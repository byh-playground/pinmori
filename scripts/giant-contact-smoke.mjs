import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const { CONFIG, TIME, FP, createBattleWorld, stepGame, restoreGame, snapshotGame, getWorldMap } = await import('@game/sim');
const { ForecastBranch } = await import('@game/forecast');
const { GIANTS, GIANT_SIZE, giantId } = await import('../src/giants.js');
const { GiantStrikeGeometry } = await import('../src/giant-strike.js');
const { unitBodyScale } = await import('../src/campaign-encounters.js');
const { giantEncounter } = await import('../src/debug-campaign.js');

const deck = {
    cols: 6,
    rows: 4,
    buildings: [
        { type: 'core', col: 2, row: 1, count: 0 },
        { type: 'barracks', col: 0, row: 0, count: 1 },
    ],
};

// A real trigger at distance 100, with other combatants and reinforcements
// out of the way. Once aimed, a dodge changes only the victim's position.
function prepare(id, range = 100) {
    const world = createBattleWorld({ a: deck, b: deck, distance: 1600 });
    for (const village of world.villages) village.buildings.length = 0;
    const [victim, boss] = world.units;
    const { role, pattern } = GIANTS[id];
    Object.assign(boss, {
        id: 500, type: role, boss: true, giant: id, x: 2300, y: 1150, dir: 0,
        radius: GIANTS[id].radius,
        specialCooldown: TIME.start(5000), hitStopMs: 5000,
    });
    assert.equal(giantId(boss), id);
    Object.assign(victim, { x: boss.x + range, y: boss.y, hp: 10000, maxHp: 10000, hitStopMs: 5000 });
    stepGame(world);
    assert.equal(boss.bossAction?.id, pattern.id);
    assert.equal(victim.hp, victim.maxHp);
    return { world, victim, boss, pattern };
}

function launch(unit) {
    unit.z = 260;
    unit.impact = {
        vxFP: 0, vyFP: 0, vzFP: 300 * FP, remainderX: 0, remainderY: 0,
        durationMs: 350, remaining: TIME.start(350), remainingMs: 350,
    };
}

function runAttack({ world, victim, boss, pattern }, dodge) {
    if (dodge === 'side') victim.y += 85 * GIANT_SIZE.body;
    if (dodge === 'far') victim.x += 160;
    if (dodge === 'inside') victim.x = boss.x + 80; // inside the doubled ball's orbit, outside the body
    const start = world.elapsedMs;
    const limit = start + boss.bossAction.durationMs + TIME.stepMs;
    let hits = 0, when, branch, launched = false;
    while (boss.bossAction && world.elapsedMs < limit) {
        const age = world.elapsedMs - start;
        // A giant body shoving the victim leaves an impact record behind;
        // the jump must still launch, so track it here instead.
        if (dodge === 'jump' && age + TIME.stepMs >= pattern.warningMs && !launched) { launched = true; launch(victim); }
        const hp = victim.hp;
        stepGame(world);
        if (branch) {
            branch.step();
            const [twin, attacker] = branch.state.units;
            assert.deepEqual(attacker.bossAction, boss.bossAction);
            assert.deepEqual(twin.impact, victim.impact);
            assert.deepEqual([twin.hp, twin.x, twin.y, twin.z], [victim.hp, victim.x, victim.y, victim.z]);
        }
        if (victim.hp === hp) continue;
        assert(!dodge, pattern.id + ' hit a target that dodged ' + dodge);
        hits++;
        when = world.elapsedMs - start;
        assert(when >= pattern.warningMs, pattern.id + ' hit in windup');
        assert(when <= pattern.warningMs + pattern.activeMs, pattern.id + ' hit during recovery');
        const visible = GiantStrikeGeometry.sample(boss, boss.bossAction, when);
        assert(visible.length > 0);
        if (pattern.id === 'pound') {
            assert.equal(visible.length, 2);
            assert(visible.some(p => p.z - p.radius <= 2 * victim.radius), 'fist still above victim');
        }
        assert(visible.every((p) => p.kind === pattern.id && p.radius > 0));
        assert(victim.impact && Math.hypot(victim.impact.vxFP, victim.impact.vyFP) > 0, 'missing physical response');
        if (pattern.id === 'wreck') assert(victim.impact.vyFP > 0, 'missing tangent impulse');
        assert.deepEqual(boss.bossAction.hitIds, [victim.id]);
        branch = new ForecastBranch(world);
        assert.notEqual(branch.state.units[1].bossAction.hitIds, boss.bossAction.hitIds);
    }
    assert(!boss.bossAction && boss.bossCooldowns?.[pattern.id], pattern.id + ' did not finish');
    assert.equal(hits, dodge ? 0 : 1, pattern.id + ' contact count');
    assert.equal(boss.exposedMs, dodge ? 2400 : undefined, 'only missed swings expose the boss');
    return when;
}

for (const [id, dodge] of [[10, 'side'], [11, 'far']]) {
    const { warningMs, activeMs } = GIANTS[id].pattern;
    const at = runAttack(prepare(id));
    // The doubled wrecking ball's wider footprint connects one tick before
    // its centre crosses the victim at mid-swing.
    assert.equal(at, warningMs + (id === 10 ? activeMs : activeMs / 2 - TIME.stepMs));
    runAttack(prepare(id), dodge);
    const interrupted = prepare(id);
    for (let ms = 0; ms < warningMs; ms += TIME.stepMs) stepGame(interrupted.world);
    assert(interrupted.boss.bossAction);
    launch(interrupted.boss);
    stepGame(interrupted.world);
    assert(!interrupted.boss.bossAction && interrupted.boss.bossCooldowns?.[interrupted.pattern.id]);
    assert.equal(interrupted.victim.hp, interrupted.victim.maxHp);
    console.log(GIANTS[id].name, 'hit at', at, 'ms; near miss, single impact, interrupt and fork PASS');
}

for (const key of Object.keys(GIANTS)) {
    if (GIANTS[key].pattern.activeMs) runAttack(prepare(Number(key)), 'jump');
}
console.log('All mechanical signatures miss airborne targets PASS');

// Near the outer edge of the blade, only its swept width can connect.
for (const id of [1, 15]) {
    const scene = prepare(id);
    scene.victim.y += 38 * GIANT_SIZE.body;
    runAttack(scene);
    runAttack(prepare(id), 'side');
}
console.log('Wide blade edge hits and outside misses PASS');

// A foot on the tail can reach an adjacent enemy well behind the head.
{
    const scene = prepare(5);
    const { boss, victim } = scene;
    const tail = boss.chain.at(-1);
    Object.assign(victim, { x: tail.x, y: tail.y + 16 * GIANT_SIZE.body });
    assert(Math.hypot(boss.x - victim.x, boss.y - victim.y) > scene.pattern.range);
    runAttack(scene);
    console.log('Centipede tail strike outside head range PASS');
}

// A target standing inside the old fan but between the hub and the ball
// must be safe. A crossing halfway between two simulation ticks must hit.
runAttack(prepare(11, 250), 'inside');
{
    const scene = prepare(11, 190 * GIANT_SIZE.reach);
    const { boss, victim, pattern } = scene;
    const crossingMs = pattern.warningMs + pattern.activeMs / 2 - TIME.stepMs / 2;
    const ballAt = (ms) => GiantStrikeGeometry.sample(boss, boss.bossAction, ms)[0];
    const crossing = ballAt(crossingMs);
    const previous = ballAt(crossingMs - TIME.stepMs / 2);
    const next = ballAt(crossingMs + TIME.stepMs / 2);
    // The doubled ball is wide enough that tick endpoints overlap its
    // mid-tick position, so stand just outside the arc: only the swept
    // mid-tick pass connects.
    const radial = Math.hypot(crossing.x - boss.x, crossing.y - boss.y);
    const dz = Math.max(0, crossing.z - 2 * victim.radius);
    const stand = Math.sqrt(crossing.radius ** 2 - dz ** 2) + victim.radius - 5;
    Object.assign(victim, {
        x: crossing.x + (crossing.x - boss.x) / radial * stand,
        y: crossing.y + (crossing.y - boss.y) / radial * stand,
    });
    for (const sample of [previous, next]) {
        const separation = Math.hypot(victim.x - sample.x, victim.y - sample.y);
        assert(separation > stand + 5, 'test requires a swept-only contact');
    }
    assert.equal(runAttack(scene), crossingMs + TIME.stepMs / 2);
    console.log('Crane inner miss and swept hit PASS');
}

// Use a fork so the terrain index is built after placing an obstacle.
// The target was acquired with an open line of sight before the obstruction.
for (const id of [10, 11]) {
    const { world, boss, pattern } = prepare(id);
    const branch = new ForecastBranch(world);
    const obstacles = getWorldMap(branch.state).landmarks;
    obstacles.push({ id: 12345, x: boss.x + 50, y: boss.y, r: 20 * GIANT_SIZE.body });
    try {
        const [victim, attacker] = branch.state.units;
        runAttack({ world: branch.state, victim, boss: attacker, pattern }, 'wall');
    } finally {
        obstacles.pop();
    }
}
console.log('No through-wall damage after windup PASS');

// Campaign saves must preserve victims already struck by a moving part.
{
    const world = restoreGame(giantEncounter(11).save);
    const boss = world.units.find(u => u.boss && giantId(u) === 11);
    const move = { type: 'move', x: boss.x, y: boss.y };
    for (let tick = 0; tick < 120 && !boss.bossAction?.hitIds.length; tick++)
        stepGame(world, tick ? [] : [move]);
    assert(boss.bossAction?.hitIds.includes(world.base.id), 'missing village contact');
    assert(boss.bossAction.remainingMs > GIANTS[11].pattern.recoveryMs, 'expected mid-swing save');
    const save = snapshotGame(world);
    const resume = restoreGame(save);
    const twin = resume.units.find(u => u.id === boss.id);
    assert.deepEqual(twin.bossAction, boss.bossAction);
    for (let tick = 0; tick < 10 && boss.bossAction; tick++) {
        stepGame(world);
        stepGame(resume);
        assert.deepEqual(twin.bossAction, boss.bossAction);
        assert.equal(resume.base.hp, world.base.hp);
    }
    assert(!boss.bossAction);
    const saved = save.openWorld.boards[save.openWorld.currentBoardId].units.find(u => u.id === boss.id);
    saved.bossAction.hitIds.push(saved.bossAction.hitIds[0]);
    assert.throws(() => restoreGame(save), /보스/);
    console.log('Live contact save, resume and duplicate victim validation PASS');
}

// Compare the same soldier attack at the same range on either side of the opening.
function counterDamage(open) {
    const scene = prepare(10);
    runAttack(scene, 'side');
    const { world, victim, boss } = scene;
    if (!open) delete boss.exposedMs;
    Object.assign(victim, { x:boss.x + 40, y:boss.y, hitStopMs:0 });
    const hp = boss.hp;
    for (let i = 0; i < 14 && boss.hp === hp; i++)
        stepGame(world, [{type:'attack', targetId:boss.id, x:boss.x, y:boss.y}]);
    assert(boss.hp < hp);
    return hp - boss.hp;
}
assert.equal(counterDamage(true), 2 * counterDamage(false));
console.log('Counter during opening deals double damage PASS');
