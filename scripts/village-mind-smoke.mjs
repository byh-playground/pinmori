import assert from 'node:assert/strict';
import { VillageMind } from '../src/village-mind.js';
const original = VillageMind.record('rotor', 37);
const owner = VillageMind.of(original);
assert.equal(owner, VillageMind.of(original));
owner.nextTurn();
owner.budget.reserveExpansion(2, 17, 500);
owner.combat.assignRaid(7, 1300);
const fork = structuredClone(original);
const copy = VillageMind.of(fork);
assert.notEqual(copy, owner);
copy.budget.clear();
copy.combat.retireRaid();
copy.combat.commitTactic('probe', 9, { x: 2, y: 3 }, 700);
assert.deepEqual(original, {
    style: 'rotor',
    seed: 37,
    limit: Infinity,
    turn: 1,
    savingLevel: 2,
    savingSinceMs: 500,
    savingParts: 17,
    pressureRaid: { targetId: 7, untilMs: 1300 },
});
assert.equal(fork.savingLevel, undefined);
assert.equal(fork.pressureRaid, undefined);
assert.equal(fork.tactics.targetId, 9);
assert.deepEqual(Object.getOwnPropertySymbols(original), []);
console.log('independent structured-clone village mind/budget/combat owners ok');
