// Reuse the GameKit pin verified by npm run prepare:relay.
import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const {
    createGame,
    applyCommand,
    createBattleWorld,
    restoreGame,
    createMultiplayerWorld,
    restoreMultiplayer,
    snapshotMultiplayer,
    battleReports,
    getCampaignBoard,
    getCombatAlert,
    getPortalTravel,
    presentationTimelines,
    snapshotGame,
    stepGame,
} = await import('@game/sim');
const { completedChallenges } = await import('./lib/unlocked-fixture.mjs');
const { ForecastBranch } = await import('@game/forecast');

// Start with enough parts for a full squad, and damage to repair on the first tick.
const live = createGame({ seed: 271828 });
completedChallenges(live);
live.resources.parts = 2250;
live.base.hp -= 500;

// The manual save intentionally cancels portal travel, so check that state separately.
function gameplay(state) {
    return {
        save: snapshotGame(state),
        travel: getPortalTravel(state),
        alert: getCombatAlert(state),
        base: structuredClone(state.base),
        order: structuredClone(state.order),
        recall: state.recallRemaining,
    };
}

function compare(label, limit, commands, until) {
    const before = gameplay(live);
    const outputs = structuredClone([live.events, live.effects, battleReports.read(live)]);
    const run = new ForecastBranch(live);
    const future = run.state;
    assert.notEqual(future, live);
    assert.deepEqual(gameplay(future), before, label + ' fork');
    assert.equal(run.step(commands(future)), future);
    const ticks = 1 + run.advance(limit - 1, { commands, until });
    assert(until(future), label + ' did not reach its objective');
    assert.equal(run.advance(1, { until }), 0, label + ' ran past the stop condition');
    assert.deepEqual(gameplay(live), before, label + ' changed the source world');
    assert.deepEqual(
        [live.events, live.effects, battleReports.read(live)],
        outputs,
        label + ' changed live output',
    );
    assert.equal(future.events.length, 0);
    assert.equal(future.effects.length, 0);
    assert.equal(presentationTimelines.read(future).length, 0);
    assert(!battleReports.read(future));

    for (let i = 0; i < ticks; i++) {
        assert(!until(live), label + ' finished early in live play');
        stepGame(live, commands(live));
    }
    assert.equal(future.nextId, live.nextId, label + ' entity sequence');
    assert.deepEqual(gameplay(future), gameplay(live), label + ' gameplay');
    console.log(label, 'PASS at tick', live.tick);
}

const start = [
    { type: 'buildRect', buildingType: 'radar', col: 4, row: 2, w: 2, h: 2 },
    { type: 'buildRect', buildingType: 'artilleryHall', col: 0, row: 0, w: 2, h: 3 },
    { type: 'buildRect', buildingType: 'range', col: 4, row: 0, w: 2, h: 1 },
    { type: 'move', x: live.base.x + 500, y: live.base.y },
    { type: 'repair' },
];
compare(
    'Build and repair',
    10,
    (s) => (s.tick === 0 ? start : []),
    (s) => s.tick === 10,
);
assert.equal(live.base.hp, live.base.maxHp);
assert(live.events.some((e) => e.type === 'repair'));
assert(live.effects.length > 0);
assert(live.buildings.some((b) => b.progress < 1));
assert(live.base.target);

const portal = [{ type: 'portal', to: 1 }];
compare(
    'Finish construction and depart',
    160,
    (s) => (s.tick === 151 ? portal : []),
    (s) => Boolean(getPortalTravel(s)),
);
assert(live.buildings.some((b) => b.type === 'radar' && b.scan));
assert(live.events.some((e) => e.type === 'command' && e.command === 'move'));
compare(
    'Continue portal travel',
    850,
    // With the stronger starter guard, sustain this deliberate gate crossing
    // using the same repair command a player has, not an invulnerable fixture.
    (s) => [
        ...(getPortalTravel(s)?.held ? portal : []),
        ...(s.base.hp <= 1000 ? [{ type: 'repair' }] : []),
    ],
    (s) => getCampaignBoard(s) === 1,
);

const arrival = live.tick;
const advance = [{ type: 'attack', x: 14500, y: 23500 }];
compare(
    'Attack the southern village',
    600,
    (s) => (s.tick === arrival ? advance : []),
    (s) => s.projectiles.some((p) => p.special === 'artillery'),
);
const shot = live.tick;
compare(
    'In-flight shot and village jump',
    600,
    (s) => (s.tick === shot ? [
        { type: 'village-jump-aim', x: s.base.x + 1, y: s.base.y },
        { type: 'village-jump', heldMs: 300 },
    ] : []),
    (s) => s.status === 'defeat',
);
assert(!live.base.jump && !live.base.recoil, 'defeat retires remaining flight/contact momentum');
assert(live.stats.kills > 0 && live.stats.losses > 0);
assert(battleReports.read(live)?.latest?.defeat);
assert.equal(new ForecastBranch(live).advance(10), 0);

// Independent siblings can explore incompatible choices at the same tick.
// Explicit step still honors commands legal after defeat, such as rebuilding.
const rebuilt = new ForecastBranch(live);
rebuilt.step([{ type: 'rebuild' }]);
assert.equal(rebuilt.state.status, 'playing');
assert(!rebuilt.state.base.jump && !rebuilt.state.base.recoil, 'rebuilt village starts grounded');
assert.equal(live.status, 'defeat');
const sibling = new ForecastBranch(rebuilt.state);
assert.throws(() => sibling.advance(-1), RangeError);
assert.equal(sibling.advance(0), 0);
const original = gameplay(rebuilt.state);
sibling.step([{ type: 'move', x: sibling.state.base.x + 500, y: sibling.state.base.y }]);
assert.deepEqual(gameplay(rebuilt.state), original);
assert.equal(sibling.state.tick, rebuilt.state.tick + 1);
console.log('Rebuild and nested fork isolation PASS');

{
    const mode = 'showcase';
    const source = createGame({ mode, seed: 271828, armySize: 20 });
    for (let i = 0; i < 8; i++) stepGame(source);
    const branch = new ForecastBranch(source);
    const input = (_, i) => i === 0
        ? [{ type: 'move', x: source.base.x + 150, y: source.base.y }]
        : [];
    const ticks = branch.advance(24, { commands: input });
    assert.equal(ticks, 24);
    for (let i = 0; i < ticks; i++) stepGame(source, input(source, i));
    assert.deepEqual(snapshotGame(branch.state), snapshotGame(source));
    assert.equal(branch.state.effects.length, 0);
    assert.equal(branch.state.events.length, 0);
    console.log(mode, 'fork PASS');
}
assert.throws(() => new ForecastBranch(live.villages[0]), TypeError);
assert.throws(() => new ForecastBranch(createMultiplayerWorld({ seed: 271828, playerId: 'a' })), TypeError);


// The short forecast is a regular engine world with no outside actors or policy recursion.
const { ForecastBattle, DeckObservation } = await import('../src/battle-forecast.js');
const { TacticalStudies } = await import('../src/tactical-forecast.js');
const { BoardPopulation, CampaignBoards, CampaignNeighborhood } = await import('@game/board-runtime');
const sample = createGame({ seed: 271828 });
const own = DeckObservation.observed(sample, sample.units, true);
const home = BoardPopulation.villages(CampaignBoards.record(sample)).find(v => v.villageSlot != null);
const observation = {
    cols: home.base.cols, rows: home.base.rows, layout: home.buildings,
    resources: { parts: 99999 }, brain: home.brain,
};
const enemy = DeckObservation.scanned(observation);
assert.deepEqual(Object.keys(enemy).sort(), ['buildings', 'cols', 'rows']);
assert(enemy.buildings.every(b => !('id' in b || 'weapon' in b || 'count' in b)));
const scenario = { a: own, b: enemy };
const originalInput = structuredClone(scenario);
const trialWorld = createBattleWorld(scenario);
assert.equal(trialWorld.villages.length, 2);
assert.equal(trialWorld.openWorld, undefined);
assert(!trialWorld.villages.some(v => v.brain));
const result = new ForecastBattle(scenario).run();
assert.deepEqual(result, new ForecastBattle(scenario).run());
assert.deepEqual(scenario, originalInput);
assert(result.ticks > 0 && result.ticks <= 150);
for (let i = 0; i < result.ticks; i++) stepGame(trialWorld);
assert.deepEqual(trialWorld.villages.map(v => v.base.hp / v.base.maxHp), result.health);
assert.equal(trialWorld.effects.length + trialWorld.events.length + trialWorld.nodes.length, 0);

// Controlled observations exercise save/restore partway through the AI's trial.
const view = { power: { current: 10 }, allies: [], enemies: [], allowed: () => true, cores: [] };
const village = sample.villages[0];
const brain = home.brain;
TacticalStudies.consider(home, brain, view);
assert(!brain.study);
view.cores.push({ target: village.base, gap: 700, strength: 10 });
const observer = Object.create(home, { villages: { value: [home, village] } });
TacticalStudies.consider(observer, brain, view);
assert(brain.study.scenario.b.buildings.every(b => !b.count));
for (let i = 0; i < 13; i++) TacticalStudies.advance(brain, sample.elapsedMs);
const partial = snapshotGame(sample);
const copied = restoreGame(partial);
const savedBrain = BoardPopulation.villages(CampaignBoards.record(copied)).find(v => v.id === home.id).brain;
assert.equal(savedBrain.study.cursor, 13);
for (const subject of [brain, savedBrain]) {
    for (let i = 0; i < 23; i++) TacticalStudies.advance(subject, sample.elapsedMs);
    assert(subject.study.verdict && !subject.study.scenario);
}
assert.deepEqual(savedBrain.study, brain.study);
const broken = BoardPopulation.villages(partial.openWorld.boards[0]).find(v => v.id === home.id);
broken.brain.study.cursor = 100000;
assert.throws(() => restoreGame(partial));
view.cores = [];
TacticalStudies.consider(observer, brain, view);
assert(!brain.study);
console.log('Local battle, fog, input isolation and AI study replay PASS');


// Observe an idle start without giving the player a radar or moving its army.
// Independent ownership must also hold above the old 32-bit faction boundary.
const { FactionRelations } = await import('@game/content');
const idle = createGame({ seed: 271828 });
const record = CampaignBoards.record(idle);
const settlements = BoardPopulation.villages(record).filter(v => v.villageSlot != null);
const guard = BoardPopulation.villages(record).find(v => v.stronghold);
assert.equal(settlements.length, 33); // 32 route villages plus the weak opening village
assert.equal(new Set(settlements.map(v => v.factionId)).size, settlements.length);
for (const v of settlements) {
    assert(!FactionRelations.opponents(v, guard) && !FactionRelations.opponents(guard, v));
    assert(FactionRelations.opponents(v, idle.base) && FactionRelations.opponents(idle.base, v));
    for (const other of settlements) assert.equal(FactionRelations.opponents(v, other), v !== other);
}
assert(FactionRelations.opponents(guard, idle.base));
const positions = new Map(settlements.map(v => [v.id, { x: v.base.x, y: v.base.y }]));
// Villages may choose a nearby deposit first. Observe a full minute rather
// than requiring a raid on the exact frame of the first resource pickup.
let sawRaid = false;
for (let i = 0; i < 600 && !sawRaid; i++) {
    stepGame(idle);
    sawRaid = settlements.some(v => v.brain.tactics?.intent === 'attack' && v.brain.tactics.targetId > 0);
}
const moved = settlements.filter(v => Math.hypot(v.base.x - positions.get(v.id).x, v.base.y - positions.get(v.id).y) > 50);
assert(moved.some(v => !CampaignNeighborhood.visible(idle, v.base)));
assert(settlements.some(v => v.buildings.some(b => b.type === 'radar' &&
    b.scan?.villages.some(signal => signal.id !== v.id && signal.power > 0))));
assert(sawRaid, 'No independent raid during the opening minute');
assert.equal(idle.base.hp, idle.base.maxHp);
assert.equal(idle.stats.kills, 0);
assert.deepEqual(idle.clearedRegions, []);
const loaded = restoreGame(snapshotGame(idle));
for (let i = 0; i < 30; i++) {
    stepGame(idle);
    stepGame(loaded);
}
assert.deepEqual(snapshotGame(loaded), snapshotGame(idle));
console.log('Independent ownership, offscreen scouting, fog and replay PASS');

// Same observations, same tradeoff, regardless of who controls the opponent.
const { ExpeditionValuation } = await import('../src/expedition-value.js');
const ore = { x: 1000, y: 1200, parts: 500 };
const actor = {
    base: { x: 1000, y: 2000, hp: 4500, maxHp: 4500 },
    power: { current: 65, full: 65 },
    parts: 0, deposits: [ore],
};
const rival = { id: 0, x: 2500, y: 2000, power: { full: 35 } };
const remote = { ...rival, x: 6800 };
const third = { id: 1, x: 1950, y: 2000, power: { full: 90 } };
const valueFor = (...rivals) => new ExpeditionValuation({ ...actor, rivals });
const close = valueFor(rival), far = valueFor(remote);
const sameNPC = { target: { x: rival.x, y: rival.y, id: 77 }, strength: 35 };
assert.equal(close.attack(rival), valueFor(sameNPC).attack(sameNPC));
assert(close.attack(rival) > close.gather(ore));
assert(far.attack(remote) < far.gather(ore));
assert(valueFor(rival, third).attack(rival) < close.attack(rival));
assert(close.attack({ ...rival, fighting: true }) > close.attack(rival));
assert(close.attack({ ...rival, caution: true }) < close.attack(rival));
const damaged = new ExpeditionValuation({ ...actor, base: { ...actor.base, hp: 1500 }, rivals: [rival] });
assert(damaged.attack(rival) < damaged.gather(ore));
const clusters = [0, 1, 2].map(() => []);
const board = (await import('@game/board-runtime')).CampaignBoards.definition(idle);
for (const site of board.villages.filter(site => !site.opening)) {
    const veins = board.deposits.filter(d => d.clusterId === site.id);
    clusters[site.rank].push(veins.reduce((sum, vein) => sum + vein.perSecond, 0));
}
assert.deepEqual(clusters.map(group => group.length), [8, 16, 8]);
assert(Math.max(...clusters[0]) < Math.min(...clusters[1]));
assert(Math.max(...clusters[1]) < Math.min(...clusters[2]));
console.log('Regional resource gradient and shared raid economics PASS');

async function checkVillageHistory() {
    // A village's identity follows its lifetime, never its current configuration.
    // These observations isolate news formatting from ordinary combat decisions.
    const { VillageIdentity } = await import('../src/village-identity.js');
    const { VillageIntelligence, VillageNewsText } = await import('../src/village-news.js');
    const { FactionRelations } = await import('@game/content');
    const { RadarSurvey } = await import('@game/radar');
    const story = createGame({ seed: 271828 });
    const field = CampaignBoards.record(story);
    const villages = BoardPopulation.villages(field).filter(v => v.identity);
    const names = villages.map(v => v.name);
    assert.equal(new Set(names).size, 33);
    for (const v of villages) assert.equal(v.name, VillageIdentity.nameOf(v.identity));
    const badges = villages.map(v => {
        const next = VillageIdentity.create(story.seed, 0, v.villageSlot, v.villageSlot % 3);
        const crest = VillageIdentity.insignia(next);
        return crest.mark + crest.color;
    });
    assert.equal(new Set(badges).size, villages.length);
    const [champ, rival] = villages;
    const notify = () => {};
    const reading = RadarSurvey.snapshot(story);
    const contact = reading.villages.find(v => v.identity);
    assert(contact);
    const actual = villages.find(v => v.id === contact.id);
    assert.notEqual(contact.identity, actual.identity);
    const snapshotName = VillageIdentity.nameOf(contact.identity);
    actual.identity = { ...actual.identity, wins: 2, stage: 1 };
    assert(!VillageIdentity.isChampion(contact.identity));
    assert(VillageIdentity.isChampion(actual.identity));
    assert.equal(VillageIdentity.nameOf(actual.identity), snapshotName);
    assert.equal(VillageIdentity.insignia(actual.identity).tier, 3);
    actual.identity = { ...contact.identity };

    const scanOf = (...sites) => ({
        x: story.base.x, y: story.base.y, villages: sites.map(v => ({
            id: v.id, villageSlot: v.villageSlot, layout: v.buildings, fighting: true,
            identity: { ...v.identity },
        })),
    });
    field.combatAlerts['village:' + champ.id] = { factionId: FactionRelations.village(rival.villageSlot) };
    VillageIntelligence.of(story).scan(scanOf(champ), notify);
    assert(!VillageIntelligence.feed(story).some(item => item.kind === 'battle'));
    VillageIntelligence.of(story).scan(scanOf(champ, rival), notify);
    VillageIntelligence.of(story).scan(scanOf(champ, rival), notify);
    assert.equal(VillageIntelligence.feed(story).filter(item => item.kind === 'battle').length, 1);
    delete field.combatAlerts['village:' + champ.id];
    VillageIntelligence.of(story).scan(scanOf(), notify);
    assert(!VillageIntelligence.feed(story).some(item => item.kind === 'lost'));

    // The loss counts once, and a third-party victory never grants revenge.
    story.base.lastHitFaction = rival.factionId;
    VillageIntelligence.of(story).loss(notify);
    assert.equal(story.defeatedBy.rivalry, 1);
    assert.equal(rival.identity.wins, 0);
    const lost = snapshotGame(story);
    lost.status = 'defeat';
    lost.openWorld.boards[0].villages.find(v => v.id === 0).base.hp = 0;
    const retry = restoreGame(lost);
    const enemy = BoardPopulation.villages(CampaignBoards.record(retry)).find(v => v.id === rival.id);
    assert.equal(enemy.identity.rivalry, 1);
    assert.notEqual(enemy.identity, retry.defeatedBy);
    rival.base.lastHitFaction = champ.factionId;
    VillageIntelligence.of(story).defeat(rival, notify);
    assert.equal(champ.identity.wins, 1);
    assert(!VillageIntelligence.feed(story).some(item => item.kind === 'revenge'));
    // No unseen result before observation. A recovered crate leaves no evidence.
    assert(!VillageIntelligence.feed(story).some(item => item.kind === 'lost'));
    const evidence = { x: story.base.x, y: story.base.y, fallenId: rival.id, coreLoot: true, parts: 250 };
    field.nodes.push(evidence);
    VillageIntelligence.of(story).scan(scanOf(), notify);
    VillageIntelligence.of(story).scan(scanOf(), notify);
    assert.equal(VillageIntelligence.feed(story).filter(item => item.kind === 'lost').length, 1);
    assert.equal(VillageIntelligence.feed(story)[0].subject.code, rival.identity.code);
    field.nodes.pop();
    enemy.base.lastHitFaction = retry.base.factionId;
    VillageIntelligence.of(retry).defeat(enemy, notify);
    assert.equal(VillageIntelligence.feed(retry)[0].kind, 'revenge');
    assert(VillageNewsText.format(VillageIntelligence.feed(retry)[0]).includes(enemy.name));
    assert(VillageNewsText.format(VillageIntelligence.feed(retry)[0], 'en').includes(VillageIdentity.nameOf(enemy.identity, 'en')));
    const next = VillageIdentity.create(story.seed, 0, rival.villageSlot, 1);
    assert.notEqual(VillageIdentity.nameOf(next), rival.name);
    assert.equal(next.wins + next.rivalry + next.stage, 0);
    const invalidStory = snapshotGame(retry);
    invalidStory.openWorld.boards[0].news[0].subject.code = 256;
    assert.throws(() => restoreGame(invalidStory));
    const oldSave = snapshotGame(createGame({seed: 271828}));
    for (const v of BoardPopulation.villages(oldSave.openWorld.boards[0])) delete v.identity;
    const restored = restoreGame(oldSave);
    const oldICs = BoardPopulation.villages(CampaignBoards.record(restored)).filter(v => v.villageSlot != null);
    assert(oldICs.every(v => v.identity && !v.identity.wins && !v.identity.rivalry));
    assert.equal(VillageIntelligence.feed(restored).length, 0);
    console.log('Names, emblems, radar history, rival attribution and respawn PASS');
}
await checkVillageHistory();

// The same authoritative movement is used for hop translation, hull contact,
// landing and presentation. Test real fixed ticks, not synthetic impulses.
{
    const { VILLAGE_JUMP, VillageJump } = await import('../src/village-jump.js');
    const { VillageHull, VillageFrame } = await import('../src/village-footprint.js');
    const seed = 271828;
    const jump = { type: 'village-jump', heldMs: VILLAGE_JUMP.maxChargeMs };
    const flightTicks = distance => Math.ceil(VillageJump.duration({ distance }) / 100);
    const elapsed = (s, ticks) => { for (let i = 0; i < ticks; i++) stepGame(s); };
    const charged = createGame({ seed });
    const x = charged.base.x;
    const aim = s => ({ type: 'village-jump-aim', x: s.base.x + 1, y: s.base.y });
    const maximum = VillageJump.distance(charged.base, VILLAGE_JUMP.maxChargeMs);
    assert.equal(maximum, VillageFrame.shape(charged.base).halfWidth * 10);
    const shortDistance = VillageJump.distance(charged.base, VILLAGE_JUMP.minChargeMs);
    stepGame(charged, [{ ...jump, heldMs: 10 }]);
    assert.equal(charged.base.x, x, 'tap does not leap');
    stepGame(charged, [aim(charged), jump, jump]);
    assert(charged.base.jump && charged.base.x > x);
    const atPeak = motion => VillageJump.offset(motion, motion.startedMs + VillageJump.duration(motion) / 2);
    assert.equal(charged.base.jump.distance, maximum);
    assert(Math.abs(atPeak(charged.base.jump) - maximum / 3) < 1e-9);
    assert.equal(VillageJump.offset(charged.base.jump, charged.base.jump.startedMs), 0);
    assert.equal(VillageJump.offset(charged.base.jump, charged.base.jump.startedMs + VillageJump.duration(charged.base.jump)), 0);
    assert.deepEqual(snapshotGame(restoreGame(snapshotGame(charged))), snapshotGame(charged), 'in-flight save round-trip');
    elapsed(charged, flightTicks(maximum) - 1);
    assert.equal(Math.round(charged.base.x - x), Math.round(maximum));
    assert.equal(charged.effects.filter(e => e.type === 'village-landing').length, 1);
    stepGame(charged, [jump]);
    assert.equal(charged.base.jump, undefined, 'recovery blocks repeats');
    const short = createGame({ seed });
    stepGame(short, [aim(short), { ...jump, heldMs: VILLAGE_JUMP.minChargeMs }]);
    assert(Math.abs(atPeak(short.base.jump) - shortDistance / 3) < 1e-9);
    elapsed(short, flightTicks(shortDistance) - 1);
    assert.equal(Math.round(short.base.x - x), Math.round(shortDistance));

    const walkAndJump = () => {
        const state = createGame({ seed });
        const target = { x: state.base.x + 1800, y: state.base.y };
        stepGame(state, [{ type: 'move', ...target }]);
        const beforeCharge = state.base.x;
        stepGame(state, [aim(state)]);
        assert.equal(state.base.x, beforeCharge, 'charge still pauses ground steering');
        const order = { ...state.order };
        stepGame(state, [jump]);
        assert(state.base.jump, 'jump starts on release');
        assert.deepEqual(state.base.target, target, 'jump retains movement destination');
        assert.deepEqual(state.order, order, 'jump retains active movement order');
        assert.equal(state.base.route, null, 'old route discarded before landing');
        return { state, target };
    };
    const finishJump = (state) => {
        for (let i = 0; i < 45 && state.base.jump; i++) stepGame(state);
        assert(!state.base.jump, 'jump lands');
    };
    const continued = walkAndJump();
    finishJump(continued.state);
    const landedX = continued.state.base.x;
    elapsed(continued.state, 3);
    assert(continued.state.base.x > landedX, 'walking resumes without a new input');
    assert.deepEqual(continued.state.base.target, continued.target);

    const redirected = walkAndJump().state;
    const next = { x: redirected.base.x + 950, y: redirected.base.y + 200 };
    stepGame(redirected, [{ type: 'move', ...next }]);
    assert(redirected.base.jump, 'new command does not cancel the airborne trajectory');
    finishJump(redirected);
    assert.deepEqual(redirected.base.target, next, 'new command in flight wins after landing');
    elapsed(redirected, 3);
    assert.deepEqual(redirected.base.target, next);

    const recalled = walkAndJump().state;
    stepGame(recalled, [{ type: 'recall' }]);
    finishJump(recalled);
    assert.equal(recalled.base.target, null, 'recall in flight must not restore the old route');
    console.log('Village movement resumes after landing; in-flight move and recall take priority: OK');

    const push = createGame({ seed });
    // Wake the weak opening village so its garrison provides the enemy body.
    const opening = push.villages.find(v => v.opening);
    const wakeDx = opening.base.x - 700 - push.base.x, wakeDy = opening.base.y - push.base.y;
    push.base.x += wakeDx; push.base.y += wakeDy;
    for (const unit of push.units) { unit.x += wakeDx; unit.y += wakeDy; }
    stepGame(push); stepGame(push);
    const y = push.base.y;
    const landingX = push.base.x + shortDistance;
    const half = VillageFrame.shape(push.base).halfHeight;
    const ally = push.units.find(u => u.factionId === 0);
    const enemy = push.units.find(u => u.villageId === opening.id && u.type === 'melee');
    assert(ally && enemy);
    push.units.splice(0, push.units.length, ally, enemy);
    for (const [unit, side] of [[ally, -1], [enemy, 1]]) {
        unit.x = landingX;
        unit.y = y + side * (half + 25);
        unit.hitStopMs = flightTicks(shortDistance) * 200;
        delete unit.impact;
        unit.z = 0;
    }
    const allyHP = ally.hp, enemyHP = enemy.hp;
    stepGame(push, [aim(push), { ...jump, heldMs: VILLAGE_JUMP.minChargeMs }]);
    elapsed(push, flightTicks(shortDistance) - 1);
    assert(ally.impact.vyFP < 0 && enemy.impact.vyFP > 0, 'landing generates real opposing velocity');
    assert.equal(ally.hp, allyHP);
    assert.equal(enemy.hp, enemyHP);
    const ey = enemy.y, ay = ally.y;
    stepGame(push);
    assert(enemy.y > ey && ally.y < ay, 'existing contact solver moves both bodies');

    const hit = createGame({ seed });
    const npc = BoardPopulation.villages(CampaignBoards.record(hit)).find(v => v.villageSlot != null && !v.opening);
    const halfSum = VillageFrame.shape(hit.base).halfWidth + VillageFrame.shape(npc.base).halfWidth;
    npc.base.x = hit.base.x + halfSum + 6;
    npc.base.y = hit.base.y;
    npc.base.heading = npc.base.dir = 0;
    stepGame(hit);
    hit.units.length = 0;
    const nx = npc.base.x;
    stepGame(hit, [aim(hit), jump]);
    const contactX = hit.base.x;
    assert(hit.base.jump.vx < 0 && npc.base.recoil.vx > 0, 'swept contact exchanges momentum by mass');
    assert(Math.abs(atPeak(hit.base.jump) - maximum / 3) < 1e-9, 'rebound does not resize the arc');
    elapsed(hit, flightTicks(maximum) - 1);
    assert(hit.base.x < contactX && npc.base.x > nx, 'both hulls react rather than overlap');
    assert.equal(VillageHull.separation(hit.base, npc.base), null);
    assert(hit.effects.some(e => e.type === 'village-landing'), 'a rebound still lands once');

    const turning = createGame({ seed });
    const before = turning.base.heading;
    stepGame(turning, [{ type: 'village-jump-aim', x: turning.base.x, y: turning.base.y + 800 }]);
    const heading = turning.base.heading;
    assert(heading > before && heading < Math.PI / 2, 'charge uses gradual physical rotation');
    const idleX = turning.base.x, idleY = turning.base.y;
    assert(!restoreGame(snapshotGame(turning)).base.jumpAim, 'manual hold is not carried over on load');
    stepGame(turning, [jump]);
    const dx = turning.base.x - idleX, dy = turning.base.y - idleY;
    assert(dx > 1 && dy > 1);
    assert(Math.abs(Math.atan2(dy, dx) - heading) < 0.001, 'release uses actual heading, not target direction');
    assert(Math.abs(turning.base.heading - heading) < 1e-6, 'launch does not rotate back to the pre-charge movement direction');
    stepGame(turning, [{ type: 'move', x: idleX - 800, y: idleY }]);
    assert(turning.base.target, 'new ground order can be queued before landing');
    assert(Math.abs(turning.base.heading - heading) < 1e-6, 'queued ground movement does not steer the airborne hull');
    elapsed(turning, flightTicks(maximum) - 2);
    assert(Math.abs(turning.base.heading - heading) < 1e-6, 'heading stays fixed through landing');
    stepGame(turning);
    assert(Math.abs(turning.base.heading - heading) > 0.01, 'ground steering resumes after landing');

    const opposing = createGame({ seed });
    const other = BoardPopulation.villages(CampaignBoards.record(opposing)).find(v => v.villageSlot != null && !v.opening);
    other.base.x = opposing.base.x + 365;
    other.base.y = opposing.base.y;
    other.base.heading = other.base.dir = Math.PI;
    stepGame(opposing);
    opposing.units.length = 0;
    const { ActorMotion } = await import('../src/actor-motion.js');
    const radiusA = VillageFrame.shape(opposing.base).halfWidth;
    const radiusB = VillageFrame.shape(other.base).halfWidth;
    const distanceB = VillageJump.distance(other.base, VILLAGE_JUMP.maxChargeMs);
    assert.notEqual(distanceB, maximum);
    assert.equal(distanceB, radiusB * 10, 'full charge scales to the other hull size');
    // Launch two already charged hulls at one another. Their combined movement
    // in one tick exceeds the open gap, so an endpoint-only test would miss it.
    applyCommand(opposing, aim(opposing));
    applyCommand(opposing, jump);
    other.base.jump = {
        startedMs: opposing.elapsedMs,
        distance: distanceB,
        vx: -distanceB / ActorMotion.airTravel(VillageJump.duration({ distance: distanceB }), 100), vy: 0,
    };
    const relativeStep = (-other.base.jump.vx + opposing.base.jump.vx) * 100 / 1000;
    assert(relativeStep > other.base.x - opposing.base.x - radiusA - radiusB);
    stepGame(opposing);
    assert(opposing.base.jump.vx < 0 && other.base.jump.vx > 0, 'fast unequal moving hulls rebound');
    assert.equal(VillageHull.separation(opposing.base, other.base), null);
    assert(opposing.base.x < other.base.x, 'fast hulls do not tunnel');
    const flyover = createGame({ seed });
    const under = BoardPopulation.villages(CampaignBoards.record(flyover))[1];
    under.base.x = flyover.base.x + maximum / 2;
    under.base.y = flyover.base.y;
    under.base.heading = under.base.dir = 0;
    stepGame(flyover);
    flyover.units.length = 0;
    const sx = flyover.base.x, ux = under.base.x;
    stepGame(flyover, [aim(flyover), jump]);
    assert(Math.abs(VillageJump.launchSpeed(flyover.base.jump) ** 2 /
        (2 * ActorMotion.gravity) - maximum / 3) < 1e-9, 'height is solved from actor gravity');
    let separatedInZ = false;
    while (flyover.base.jump) {
        if (VillageHull.separation(flyover.base, under.base)) {
            assert(VillageJump.lift(flyover.base, flyover.elapsedMs) > VillageJump.deckHeight(under.base));
            separatedInZ = true;
        }
        assert.equal(flyover.base.jump.bounced, undefined);
        stepGame(flyover);
    }
    assert(separatedInZ && Math.abs(flyover.base.x - sx - maximum) < 1, 'flyover clears the ground deck');
    assert.equal(under.base.x, ux, 'flyover does not shove the grounded village');

    const descent = createGame({ seed });
    const down = BoardPopulation.villages(CampaignBoards.record(descent))[1];
    down.base.x = descent.base.x + maximum;
    down.base.y = descent.base.y;
    down.base.heading = down.base.dir = 0;
    stepGame(descent);
    descent.units.length = 0;
    stepGame(descent, [aim(descent), jump]);
    const { VillageCollision } = await import('../src/village-collision.js');
    let bouncedVertically = false;
    for (let i = 0; i < 90 && descent.base.jump; i++) {
        stepGame(descent);
        bouncedVertically ||= Boolean(descent.base.jump?.vertical);
        const collision = VillageCollision.roundedContact(descent.base, down.base, descent.elapsedMs);
        assert(!collision || collision.depth < 4, 'descending bodies do not substantially interpenetrate');
    }
    assert(bouncedVertically, 'descending onto a deck uses a vertical impulse');
    assert(!descent.base.jump && !VillageHull.separation(descent.base, down.base), 'moving hull slides off and lands');

    function roundedDrop(sign) {
        const world = createGame({ seed });
        const lower = BoardPopulation.villages(CampaignBoards.record(world))[1];
        lower.base.x = world.base.x + 650;
        lower.base.y = world.base.y;
        lower.base.dir = lower.base.heading = 0;
        stepGame(world);
        world.units.length = 0;
        const separation = VillageFrame.shape(world.base).halfWidth + VillageFrame.shape(lower.base).halfWidth - 8;
        lower.base.x = world.base.x - sign * separation;
        lower.base.y = world.base.y;
        const x = world.base.x, lowerX = lower.base.x;
        const z = VillageJump.deckHeight(lower.base) + (sign ? 4 : 22);
        world.base.jump = { startedMs: world.elapsedMs - 50, distance: maximum, vx: 0, vy: 0,
            vertical: { atMs: world.elapsedMs, z, vz: -180 } };
        stepGame(world);
        assert(world.base.jump.vertical.atMs === world.elapsedMs, 'actual contact rebases vertical velocity');
        if (!sign) {
            assert.equal(world.base.x, x, 'a centered straight drop does not teleport sideways');
            assert.equal(lower.base.x, lowerX);
            assert(world.base.jump.vertical.vz > 0, 'centered contact reflects along the vertical normal');
        } else {
            assert(world.base.jump.vx * sign > 0 && lower.base.recoil.vx * sign < 0, 'both edge-contact bodies respond');
            assert(Math.abs(world.base.x - x) < 15 && Math.abs(lower.base.x - lowerX) < 15, 'response integrates velocity instead of a position snap');
        }
    }
    roundedDrop(0);
    roundedDrop(-1);
    roundedDrop(1);

    const orbitJump = createGame({ seed });
    completedChallenges(orbitJump);
    orbitJump.resources.parts = 20000;
    stepGame(orbitJump, [{ type: 'buildRect', buildingType: 'orbit', col: 0, row: 0, w: 2, h: 1 }]);
    elapsed(orbitJump, 55);
    assert(orbitJump.base.orbit?.count, 'orbit fixture is built from a two-cell rectangle');
    const orbitTarget = orbitJump.units.find(u => u.factionId !== 0);
    assert(orbitTarget);
    orbitJump.units.splice(0, orbitJump.units.length, orbitTarget);
    const keepNear = () => {
        orbitTarget.x = orbitJump.base.x + VillageFrame.shape(orbitJump.base).halfWidth + 70;
        orbitTarget.y = orbitJump.base.y;
        orbitTarget.z = 0;
        orbitTarget.hitStopMs = 1000;
    };
    keepNear();
    stepGame(orbitJump);
    assert(orbitJump.base.orbit.enemyNearby, 'same horizontal distance powers a grounded orb');
    stepGame(orbitJump, [aim(orbitJump), jump]);
    keepNear();
    stepGame(orbitJump);
    assert(VillageJump.lift(orbitJump.base, orbitJump.elapsedMs) > 100);
    assert(!orbitJump.base.orbit.enemyNearby, 'airborne orb does not target a ground enemy below it');

    const boundary = createGame({ seed });
    boundary.base.x = 160;
    boundary.base.y = 15000;
    boundary.base.dir = boundary.base.heading = Math.PI;
    boundary.units.length = 0;
    stepGame(boundary, [aim(boundary), jump]);
    elapsed(boundary, flightTicks(maximum) - 1);
    assert(boundary.base.x >= VillageFrame.shape(boundary.base).halfWidth - 1 && boundary.base.x < 160);

    const legacy = createGame({ seed });
    stepGame(legacy, [{ type: 'discharge' }]);
    assert(!legacy.base.jump && !legacy.effects.some(e => e.type === 'discharge'));
    // A release with no aim is also inert over the shared command path.
    // A real in-flight checkpoint must replay through the same landing.
    const joined = createMultiplayerWorld({ seed, playerId: 'pilot' });
    const own = order => ({ ...order, playerId: 'pilot' });
    stepGame(joined, [own(jump)]);
    assert.equal(joined.base.jump, undefined);
    stepGame(joined, [own(aim(joined)), own(jump)]);
    assert(joined.base.jump);
    const replica = restoreMultiplayer(snapshotMultiplayer(joined));
    elapsed(joined, 24);
    elapsed(replica, 24);
    assert(!joined.base.jump);
    assert.deepEqual(snapshotMultiplayer(joined), snapshotMultiplayer(replica));
    console.log('Village jump charge, cooldown, save, unit impulse and hull rebound PASS');
}

await import('./lib/village-jump-ai-smoke.mjs');

await import('./lib/orbit-motion-smoke.mjs');

await import('./lib/bomber-entry-smoke.mjs');

await import('./expedition-goal-smoke.mjs');

{
    const {WorldPressure, WorldEcology} = await import('@game/world-ecology');
    const { BoardPopulation, CampaignBoards, CampaignNeighborhood } = await import('@game/board-runtime');
    const { joinMultiplayer, TIME } = await import('@game/sim');
    for (const [age, range] of [
        [0, [100000, 200000]],
        [75000, [87500, 175000]],
        [150000, [75000, 150000]],
        [225000, [62500, 125000]],
        [300000, [50000, 100000]],
        [900000, [50000, 100000]],
    ]) {
        assert.deepEqual(WorldPressure.villageRange(age), range);
        const sim = createGame({ seed: 271828 });
        const def = CampaignBoards.definition(sim), ecology = CampaignBoards.record(sim).ecology;
        const slot = ecology.villageSlots[0];
        const resident = slot.entityId ?? 10;
        slot.entityId = resident;
        assert.equal(WorldEcology.for(ecology).villageDeath(def, slot.id, resident, 0, age), true);
        assert(slot.dueMs >= range[0] && slot.dueMs <= range[1]);
        assert.equal(WorldEcology.for(ecology).villageDeath(def, slot.id, resident, 0, age), false);
        const due = slot.dueMs;
        const generation = slot.sequence;
        let placements = 0;
        const adapter = { canPlace: () => true, create: () => { placements++; return resident + 1; } };
        WorldEcology.for(ecology).serviceVillages(def, due - 1, adapter, s => s === slot);
        assert.equal(placements, 0);
        WorldEcology.for(ecology).serviceVillages(def, due, { ...adapter, canPlace: () => false }, s => s === slot);
        assert.equal(placements, 0);
        assert(slot.dueMs > due, 'unsafe slots retry without spawning');
        WorldEcology.for(ecology).serviceVillages(def, slot.dueMs, adapter, s => s === slot);
        WorldEcology.for(ecology).serviceVillages(def, slot.dueMs, adapter, s => s === slot);
        assert.equal(placements, 1);
        assert.equal(slot.sequence, generation + 1);
    }
    const shared = createMultiplayerWorld({ seed: 271828, playerId: 'veteran' });
    shared.elapsedMs = 600000;
    assert.equal(joinMultiplayer(shared, 'rookie').base.joinedAtMs, 600000,
        'late join starts its own survival clock');
    const sim = createGame({ seed: 271828 });
    const board = CampaignBoards.record(sim), def = CampaignBoards.definition(sim);
    const dormant = board.ecology.dormantVillages.find(({ village }) => village.villageSlot != null);
    assert(dormant, 'opening world has an authored roaming village');
    const home = def.villages[dormant.village.villageSlot].home;
    sim.base.x = home.x + (home.x < 38000 ? 1000 : -1000);
    sim.base.y = home.y;
    sim.elapsedMs = 300000;
    sim.tick = Math.round(sim.elapsedMs / TIME.stepMs);
    stepGame(sim);
    const resident = board.villages.find(v => v.id === dormant.village.id);
    assert(resident, 'nearby village wakes before its core can be destroyed');
    resident.base.hp = 0;
    stepGame(sim);
    const slot = board.ecology.villageSlots[resident.villageSlot];
    assert.equal(slot.entityId, null);
    assert(slot.dueMs - sim.elapsedMs >= 50000 && slot.dueMs - sim.elapsedMs <= 100000);
    console.log('Survival-linear village respawn, latest arrival and placement guards PASS');
}

{
    const { TIME } = await import('@game/sim');
    const {OPEN_WORLD, WorldPressure} = await import('@game/world-ecology');
    const { BoardPopulation, CampaignBoards, CampaignNeighborhood } = await import('@game/board-runtime');
    const { raidIntervalMs } = OPEN_WORLD.villagePressure;
    assert.deepEqual([0, 150000, 300000, 600000].map(age => WorldPressure.interval(raidIntervalMs, age)),
        [120000, 90000, 60000, 60000]);
    const sim = createGame({ seed: 271828 });
    const record = CampaignBoards.record(sim);
    const pulse = ms => {
        sim.tick = Math.round(ms / TIME.stepMs) - 1;
        sim.elapsedMs = TIME.tickToMs(sim.tick);
        stepGame(sim);
    };
    pulse(300000);
    assert.equal(sim.base.nextPressureRaidMs, undefined, 'starting troops do not qualify');
    const army = sim.units.filter(u => u.villageId === 0 && u.type === 'melee');
    for (const unit of army) unit.level = 3;
    const resident = record.ecology.dormantVillages.find(({ village }) => village.villageSlot != null);
    assert(resident);
    sim.base.x = resident.village.base.x + (resident.village.base.x < 38000 ? 1800 : -1800);
    sim.base.y = resident.village.base.y;
    pulse(301000);
    assert.equal(sim.base.nextPressureRaidMs, 361000, 'qualifying opens one full cadence');
    const npc = record.villages.find(v => v.id === resident.village.id);
    assert(npc);
    pulse(360000);
    assert(!npc.brain.pressureRaid, 'must not dispatch early');
    // Keep this fixture focused on a ready nearby village, not the outcome of
    // its other autonomous orders during the skipped simulation time.
    npc.order = { type: 'follow', x: npc.base.x, y: npc.base.y, targetId: null };
    delete npc.brain.tactics;
    for (const unit of record.units.filter(u => u.villageId === npc.id && u.type !== 'worker')) {
        unit.hp = unit.maxHp;
        unit.level = 2;
    }
    pulse(361000);
    const assigned = record.villages.filter(v => v.brain?.pressureRaid?.targetId === 0);
    assert.equal(assigned.length, 1, 'only one eligible village can be assigned');
    for (let i = 0; i < Math.ceil(2500 / TIME.stepMs); i++) stepGame(sim);
    assert.equal(assigned[0].order.targetId, 0, 'ordinary attack command targets the visible player');
    assert.equal(assigned[0].order.type, 'attack');
    for (const unit of army) unit.level = 1;
    pulse(365000);
    assert.equal(sim.base.nextPressureRaidMs, undefined, 'falling below threshold stops new raids');
    console.log('Village raid linear cadence, power gate, one sender and actual march command PASS');
}
