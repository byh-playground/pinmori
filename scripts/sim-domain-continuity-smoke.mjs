import './lib/game-imports.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const { createGame, stepGame, snapshotGame, CONFIG } = await import('@game/sim');
const { CampaignBoards } = await import('@game/board-runtime');
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const observations = [];
for (const seed of [271828, 101, 983]) {
    const state = createGame({ seed });
    for (let board = 0; board < CONFIG.boards.length; board++) {
        observations.push(['map', seed, board, digest(CampaignBoards.definition(state, board))]);
    }
    for (let tick = 0; tick < 100; tick++) {
        const commands = tick === 20 ? [{ type: 'move', x: state.base.x + 450, y: state.base.y }]
            : tick === 45 ? [{ type: 'recall' }] : [];
        stepGame(state, commands);
        if (tick % 10 === 9) observations.push(['tick', seed, tick + 1, digest(snapshotGame(state))]);
    }
}
// Frozen independently from PR #263 (a94711aa, combat-identical d85286c0) by executing identical inputs.
// Intentional future gameplay changes need an explained before/after replay review.
const result = createHash('sha256').update(JSON.stringify(observations) + '\n').digest('hex');
assert.equal(result, '4da0730336749f89cf5cb3bc9120dd3445d3eb661b672fb1a6348e6759663229');
console.log('18 map definitions and 30 complete saved states: unchanged', result);
