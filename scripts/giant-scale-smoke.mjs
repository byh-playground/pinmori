import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const { createGame } = await import('@game/sim');
const { GIANTS, GIANT_SIZE, GIANT_HABITATS } = await import('../src/giants.js');
const { GIANT_SCALE, unitBodyScale } = await import('../src/campaign-encounters.js');
const { BoardPopulation, CampaignBoards } = await import('../src/board-runtime.js');

// The doubled body is one table: visual scale, collision radius and the
// related stats all read from GIANT_SIZE, species proportions preserved.
assert.equal(GIANT_SIZE.body, 2);
assert.equal(GIANT_SCALE, 2.15 * GIANT_SIZE.body);
assert.equal(unitBodyScale(1, true), GIANT_SCALE);
for (const giant of Object.values(GIANTS)) {
    assert.ok(giant.radius >= 40 && giant.radius <= 60, giant.name + ' radius ' + giant.radius);
    assert.ok(giant.pattern.radius > giant.radius, giant.name + ' telegraph covers body');
    assert.equal(giant.pattern.warningMs % 100, 0, giant.name + ' warning on tick');
    assert.ok(giant.hp >= 1225 && giant.mass >= 12 && giant.loot >= 193, giant.name + ' stats grew');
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
console.log('Giant scale x2: body, stats, telegraphs and habitat placement PASS');
