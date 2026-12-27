import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const { TIME, CONFIG, createBattleWorld, createGame, stepGame, snapshotGame, restoreGame,
    getWorldPortals, getCampaignBoard } = await import('@game/sim');
const { GIANTS, giantId } = await import('../src/giants.js');
const { bossPatternsFor, CAMPAIGN_BOSS } = await import('../src/campaign-encounters.js');
const { validBossPatterns, bossPatternSpec, stepBossPatterns } = await import('../src/boss-patterns.js');
const { boardRecord, savedBoardUnits } = await import('../src/board-runtime.js');
const { createForecast } = await import('../src/forecast.js');

const ids = Object.keys(GIANTS).map(Number);
assert.deepEqual(ids, [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 15, 17, 18, 19]);
assert.equal(new Set(ids.map(id => GIANTS[id].pattern.id)).size, ids.length);

// Real map generation, including sleeping patrols. Move only the observation
// party to the portal. No grants, synthetic spawns or hand-picked boss IDs.
const found = new Set();
let seeds = 0;
for (let seed = 1; seed <= 24 && found.size < ids.length; seed++) {
    seeds = seed;
    const campaign = createGame({ seed });
    for (const to of [0, 1, 2, 4, 3, 4, 5]) {
        if (to) {
            const { x, y } = getWorldPortals(campaign).find(p => p.to === to);
            for (const u of campaign.units.filter(u => u.villageId === 0)) {
                u.x += x - campaign.base.x;
                u.y += y - campaign.base.y;
            }
            Object.assign(campaign.base, { x, y });
            stepGame(campaign, [{ type: 'portal', to }]);
        }
        assert.equal(getCampaignBoard(campaign), to);
        for (const u of savedBoardUnits(boardRecord(campaign))) {
            if (!u.boss) continue;
            assert(to > 0);
            const id = giantId(u);
            assert.equal(GIANTS[id].role, u.type);
            found.add(id);
        }
    }
    if (seed === 1) {
        // A frozen patrol's warning must survive a full campaign round-trip.
        const board = campaign.openWorld.boards[1];
        const boss = savedBoardUnits(board).find(u => u.boss);
        stepBossPatterns(boss, bossPatternsFor(boss), TIME, {
            grounded: true, targetInReach: () => ({ x: boss.x + 1, y: boss.y }),
        });
        assert.equal(boss.bossAction.id, GIANTS[giantId(boss)].pattern.id);
        const restored = restoreGame(snapshotGame(campaign));
        const after = savedBoardUnits(restored.openWorld.boards[1]).find(u => u.id === boss.id);
        assert.equal(giantId(after), giantId(boss));
        assert.deepEqual(after.bossAction, boss.bossAction);
    }
}
console.log('Natural encounters across', seeds, 'seeds', [...found].sort((a, b) => a - b));
assert.deepEqual(found, new Set(ids));

// Isolate a single signature attack. The same combat path must telegraph,
// transfer momentum and consume the warning both live and in a forecast.
const deck = { cols: 6, rows: 4, buildings: [
    { type: 'core', col: 2, row: 1, count: 0 },
    { type: 'barracks', col: 0, row: 0, count: 1 },
] };
for (const id of ids) {
    const { role, pattern } = GIANTS[id];
    const game = createBattleWorld({ a: deck, b: deck, distance: 1600 });
    const [target, boss] = game.units;
    Object.assign(boss, {
        id: 500, type: role, boss: true, x: 2300, y: 1150, dir: 0,
        radius: CONFIG.units[role].radius * CAMPAIGN_BOSS.scale, specialCooldown: TIME.start(5000),
    });
    while (giantId(boss) !== id && boss.id < 550) boss.id++;
    assert.equal(giantId(boss), id);
    Object.assign(target, { x: 2400, y: 1150, hitStopMs: 5000, hp: 10000, maxHp: 10000 });
    boss.hitStopMs = 5000;
    const patterns = bossPatternsFor(boss);
    assert.equal(bossPatternSpec(patterns[0]), pattern);
    stepGame(game);
    assert.equal(boss.bossAction?.id, pattern.id);
    assert(validBossPatterns(boss, patterns, TIME));
    assert(!validBossPatterns({ ...boss, bossAction: { ...boss.bossAction, id: 'unknown' } }, patterns, TIME));
    const escaped = createForecast(game);
    const [runner, missed] = escaped.state.units;
    runner.y += 450;
    for (let n = 0; n < 32 && missed.bossAction; n++) escaped.step();
    assert.equal(runner.hp, runner.maxHp);
    assert.equal(missed.exposedMs, 2400, pattern.id + ' did not leave an opening');
    assert(validBossPatterns(missed, patterns, TIME));
    for (let n = 0; n < 24; n++) escaped.step();
    assert.equal(missed.exposedMs, undefined);
    const forecast = createForecast(game);
    for (let n = 0; n < 32 && boss.bossAction; n++) {
        if (n*TIME.stepMs < pattern.warningMs) assert.equal(target.hp,target.maxHp);
        assert(!boss.special && !game.projectiles.some(p=>p.sourceId===boss.id));
        stepGame(game);
        forecast.step();
    }
    assert(!boss.bossAction);
    assert(boss.bossCooldowns[pattern.id]);
    assert.equal(boss.exposedMs, undefined);
    assert(validBossPatterns(boss, patterns, TIME));
    assert(target.hp < target.maxHp && target.impact, pattern.id + ' missing impact');
    assert.equal(target.hp, forecast.state.units[0].hp);
    assert.deepEqual(target.impact, forecast.state.units[0].impact);
    assert.deepEqual(boss.impact, forecast.state.units[1].impact);
    if (pattern.slowMs) assert(target.slowRemaining > 0);
    if (pattern.drive) assert(boss.impact.vxFP * pattern.drive > 0);
    if (pattern.hop) assert(!boss.z,'pulse occurs on landing');
    if (pattern.force === 'forward') assert(target.impact.vxFP > 0);
    if (pattern.force === 'pull') assert(target.impact.vxFP < 0);
    if (pattern.force === 'pinch') assert(Math.abs(target.impact.vyFP)>0);
    if (pattern.force === 'split' || pattern.force === 'swing') assert(target.impact.vyFP > 0);
}
console.log('16 signature shapes, impulses, cooldowns, validation and deterministic forecasts PASS');
