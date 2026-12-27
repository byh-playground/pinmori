import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const { createGame } = await import('@game/sim');
const { GIANTS, GIANT_SIZE, GIANT_HABITATS } = await import('../src/giants.js');
const { GIANT_SCALE, unitBodyScale } = await import('../src/campaign-encounters.js');
const { BoardPopulation, CampaignBoards } = await import('../src/board-runtime.js');

// The grown body is one table: visual scale, collision radius and the
// related stats all read from GIANT_SIZE, species proportions preserved.
// 0.74.23 doubled the 0.74.12 body and HP again.
assert.equal(GIANT_SIZE.body, 4);
assert.equal(GIANT_SIZE.hp, 3.5);
assert.equal(GIANT_SCALE, 2.15 * GIANT_SIZE.body);
assert.equal(unitBodyScale(1, true), GIANT_SCALE);
for (const giant of Object.values(GIANTS)) {
    assert.ok(giant.radius >= 80 && giant.radius <= 120, giant.name + ' radius ' + giant.radius);
    assert.ok(giant.pattern.radius > giant.radius, giant.name + ' telegraph covers body');
    assert.equal(giant.pattern.warningMs % 100, 0, giant.name + ' warning on tick');
    assert.ok(giant.hp >= 2450 && giant.mass >= 36 && giant.loot >= 193, giant.name + ' stats grew');
}
// Species ordering survives the growth: the frog stays the board-0 wall,
// the crab stays the readable first hunt.
assert.ok(GIANTS[2].hp > GIANTS[6].hp * 2);
assert.ok(GIANTS[6].radius < GIANTS[5].radius);

// Habitat placement still succeeds with doubled radii across seeds, and
// every board keeps its four fixed homes.
for (let seed = 1; seed <= 12; seed++) {
    const campaign = createGame({ seed });
    const bosses = BoardPopulation.units(CampaignBoards.record(campaign)).filter(u => u.boss);
    assert.equal(bosses.length, GIANT_HABITATS[0].length, 'seed ' + seed + ' board 0 habitats');
    for (const boss of bosses) {
        assert.equal(boss.radius, GIANTS[boss.giant].radius, 'seed ' + seed + ' radius');
        assert.equal(boss.maxHp, GIANTS[boss.giant].hp, 'seed ' + seed + ' hp');
    }
}
// Boss loot drops as one indivisible crate (coreLoot), hauled whole like a
// village core instead of ten parts per worker trip.
{
    const { stepGame } = await import('@game/sim');
    const campaign = createGame({ seed: 7 });
    const record = CampaignBoards.record(campaign);
    const sleeping = BoardPopulation.units(record).find(u => u.boss);
    // Wake the habitat by bringing the village next to it.
    const dx = sleeping.x - campaign.base.x, dy = sleeping.y - campaign.base.y;
    for (const u of campaign.units.filter(u => u.villageId === 0)) { u.x += dx; u.y += dy; }
    campaign.base.x += dx; campaign.base.y += dy;
    for (let i = 0; i < 30 && !campaign.units.some(u => u.boss); i++) stepGame(campaign);
    const boss = campaign.units.find(u => u.boss);
    assert.ok(boss, 'habitat boss woke');
    const nodesBefore = new Set(campaign.nodes.map(n => n.id));
    boss.hp = 0;
    stepGame(campaign);
    const drops = campaign.nodes.filter(n => !nodesBefore.has(n.id));
    console.log('boss loot drop', drops.map(n => ({ parts: n.parts, coreLoot: n.coreLoot })));
    assert.equal(drops.length, 1, 'boss loot is a single drop');
    assert.equal(drops[0].coreLoot, true, 'boss loot crate is indivisible');
    assert.equal(drops[0].parts, boss.loot, 'boss loot total in one crate');
}
console.log('Giant scale x4: body, stats, telegraphs, habitat placement and loot crate PASS');
