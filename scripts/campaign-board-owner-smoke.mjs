import assert from 'node:assert/strict';
import './lib/game-imports.mjs';
const { CampaignBoards, CampaignNeighborhood, BoardPopulation } = await import('../src/board-runtime.js');
const { createGame, CONFIG } = await import('@game/sim');
const state = createGame({ seed: 271828 });
const first = CampaignBoards.for(state);
const view = { world: state };
assert.equal(CampaignBoards.for(view), first);
const firstBoard = CampaignBoards.processingBoard(state);
assert.throws(
    () =>
        first.withBoard(2, () => {
            assert.equal(CampaignBoards.processingBoard(view), 2);
            first.withBoard(3, () => assert.equal(CampaignBoards.processingBoard(state), 3));
            assert.equal(CampaignBoards.processingBoard(state), 2);
            throw Error('restore');
        }),
    /restore/,
);
assert.equal(CampaignBoards.processingBoard(state), firstBoard);
const owner = CampaignBoards.population(state);
assert.ok(owner instanceof BoardPopulation);
assert.equal(CampaignBoards.population(view), owner);
const original = CampaignBoards.definition(state, firstBoard);
const branch = structuredClone(state);
const fork = CampaignBoards.for(branch);
assert.notEqual(first, fork);
fork.attach(CONFIG, state);
assert.equal(CampaignBoards.definition(branch, firstBoard), original);
assert.notEqual(CampaignBoards.population(branch), owner);
assert.equal(Object.keys(branch).includes('units'), false);
assert.equal(CampaignBoards.definition({ expeditionDisplay: true, boardDefinition: (id) => id }, 37), 37);
assert.equal(CampaignNeighborhood.visible({ ...state, openWorld: undefined }, {}), true);
console.log(
    'Campaign board owner: views share identity; branches isolate state and share immutable definition; nested exception restores; read-only display carries no authority.',
);
