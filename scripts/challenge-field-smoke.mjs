// Reuse the GameKit pin verified by npm run prepare:relay.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const sdk = process.env.PINMORI_GAMEKIT_DIR || resolve(root, '.qa-gamekit');
registerHooks({
    resolve(spec, context, next) {
        if (spec.startsWith('@game/')) {
            const url = pathToFileURL(resolve(root, 'src', spec.slice(6) + '.js'));
            return { url: url.href, shortCircuit: true };
        }
        if (spec.startsWith('@gamekit/')) {
            const url = pathToFileURL(resolve(sdk, spec.slice(9) + '.js'));
            return { url: url.href, shortCircuit: true };
        }
        return next(spec, context);
    },
});

const { createGame, applyCommand, snapshotGame, restoreGame, stepGame, TIME } = await import('../src/sim.js');
const { ChallengeLedger } = await import('../src/challenges.js');
const { FieldChallengeTracker, CargoChallengeMark, FieldChallengeContract } = await import('../src/challenge-field.js');
const { CombatChallengeTracker } = await import('../src/challenge-combat.js');
const {BoardPopulation, CampaignBoards} = await import('../src/board-runtime.js');

const fresh = (seed = 271828) => createGame({ mode: 'campaign', seed });
function holdJump(s, x, y, heldMs = 1500) {
    applyCommand(s, { type: 'village-jump-aim', x, y });
    for (let i = 0; i < 15; i++) stepGame(s);
    applyCommand(s, { type: 'village-jump', heldMs });
    for (let i = 0; i < 80 && s.base.jump; i++) stepGame(s);
    assert(!s.base.jump);
}

// Fully playable openings. No grants, coordinates injected into state, or
// fabricated enemies. The player only moves, aims, lands and attacks. The
// opening village garrison is the clustered first target now.
const dist = (s, p) => Math.hypot(s.base.x - p.x, s.base.y - p.y);
function jumpAtOpening(s, approach, heldMs) {
    const opening = s.villages.find((v) => v.opening);
    assert(opening);
    applyCommand(s, { type: 'move', x: opening.base.x, y: opening.base.y });
    for (let i = 0; i < 800 && dist(s, opening.base) > approach; i++) stepGame(s);
    assert(dist(s, opening.base) <= approach);
    holdJump(s, opening.base.x, opening.base.y, heldMs);
}
const first = fresh();
jumpAtOpening(first, 1300, 1300);
assert(ChallengeLedger.unlocked(first, 'ram'));
assert.equal(first.stats.challenges.progress.flip, 4);
assert.equal(first.events.filter((e) => e.type === 'challenge' && e.buildingType === 'ram').length, 1);
assert(ChallengeLedger.unlocked(restoreGame(snapshotGame(first)), 'ram'));
const larger = fresh(11);
jumpAtOpening(larger, 1200, 1300);
assert(ChallengeLedger.unlocked(larger, 'flip'));
console.log('Unmodified openings: ram at tick', first.tick, 'and flip at', larger.tick);

// Melee-only giant hunt: relocate only the observation party to each fixed
// habitat, then use the ordinary attack order and save between species.
let hunter = fresh();
for (const giant of [6, 4]) {
    const boss = BoardPopulation.units(CampaignBoards.record(hunter)).find((u) => u.boss && u.giant === giant);
    assert(boss, 'habitat giant ' + giant);
    const dx = boss.x - 435 - hunter.base.x, dy = boss.y - hunter.base.y;
    hunter.base.x += dx; hunter.base.y += dy;
    for (const unit of hunter.units.filter((u) => u.villageId === 0)) { unit.x += dx; unit.y += dy; }
    stepGame(hunter, [{ type: 'recall' }]);
    assert(hunter.units.includes(boss), 'habitat giant wakes');
    applyCommand(hunter, { type: 'attack', x: boss.x, y: boss.y, targetId: boss.id });
    for (let i = 0; i < 1800 && boss.hp > 0; i++) stepGame(hunter);
    assert.equal(boss.hp, 0, 'melee squad kills giant ' + giant);
    if (giant === 6) assert.equal(hunter.stats.challenges.progress.chargerHall, 1);
    hunter = restoreGame(snapshotGame(hunter));
    // Bosses doubled again in 0.74.23: a core already mauled by the first
    // hunt cannot tank a second one, so the village recovers between hunts
    // (this smoke covers challenge tracking, not consecutive-hunt balance).
    hunter.base.hp = hunter.base.maxHp;
    for (const unit of hunter.units.filter((u) => u.villageId === 0)) unit.hp = unit.maxHp;
}
assert(ChallengeLedger.unlocked(hunter, 'chargerHall'));
console.log('Two real melee giant kills, save between species, tick', hunter.tick);

// Synthetic combat boundaries use the normal challenge callbacks.
const siege = fresh(),
    v = siege.villages[0];
const hostileVillage = {
    id: 901,
    base: { ...v.base, id: 901, villageId: 901, factionId: 901, x: v.base.x + 287 },
    buildings: ['shieldHall', 'piercerHall', 'orbit', 'missileTurret', 'vertical', 'bomberHall'].map(
        (type) => ({ type, progress: 1 }),
    ),
};
v.villages.push(hostileVillage);
FieldChallengeTracker.of(v).landing(0, true);
assert(!ChallengeLedger.unlocked(v, 'boost'));
hostileVillage.base.x -= 1;
FieldChallengeTracker.of(v).landing(0, false);
assert(!ChallengeLedger.unlocked(v, 'boost'));
FieldChallengeTracker.of(v).landing(0, true);
assert(ChallengeLedger.unlocked(v, 'boost'));
FieldChallengeTracker.of(v).markSiege(hostileVillage.base);
v.stats.losses++;
FieldChallengeTracker.of(v).conquest(hostileVillage);
assert(!ChallengeLedger.unlocked(v, 'bomberHall'));
for (const type of ['shieldHall', 'piercerHall', 'orbit', 'missileTurret', 'vertical'])
    assert(ChallengeLedger.unlocked(v, type));
FieldChallengeTracker.of(v).markSiege(hostileVillage.base);
FieldChallengeTracker.of(v).conquest(hostileVillage);
assert(ChallengeLedger.unlocked(v, 'bomberHall'));

const worker = { type: 'worker', carry: 10, hp: 100, x: v.base.x, y: v.base.y };
FieldChallengeTracker.of(v).pickup(worker, { x: hostileVillage.base.x, y: v.base.y, deposit: 0 });
FieldChallengeTracker.of(v).delivery(worker);
assert(!ChallengeLedger.unlocked(v, 'wire'));
FieldChallengeTracker.of(v).pickup(worker, { x: hostileVillage.base.x, y: v.base.y });
assert(!ChallengeLedger.unlocked(v, 'wire'));
assert(FieldChallengeContract.cargo(worker));
FieldChallengeTracker.of(v).delivery(worker);
assert(ChallengeLedger.unlocked(v, 'wire'));
const crate = { coreLoot: true, coreSourceId: 901, coreWinnerId: v.id };
FieldChallengeTracker.of(v).delivery(crate);
FieldChallengeTracker.of(v).delivery({ ...CargoChallengeMark.origin(crate), coreLoot: true });
FieldChallengeTracker.of(v).delivery({ ...crate, coreSourceId: 902, coreWinnerId: 402 });
assert(!ChallengeLedger.unlocked(v, 'magnet'));
FieldChallengeTracker.of(v).delivery({ ...crate, coreSourceId: 902 });
assert(ChallengeLedger.unlocked(v, 'magnet'));
assert(!FieldChallengeContract.cargo({ coreSourceId: 901, coreWinnerId: 0 }));

siege.tick = 100;
const tagged = { lastWire: { villageId: v.id, tick: 69 }, lastSoldierHit: true };
FieldChallengeTracker.of(v).kill(tagged, null, TIME.stepMs);
assert(!ChallengeLedger.unlocked(v, 'claw'));
tagged.lastWire.tick++;
FieldChallengeTracker.of(v).kill(tagged, null, TIME.stepMs);
assert(ChallengeLedger.unlocked(v, 'claw'));
const giant = { boss: true, type: 'melee', giant: 6 };
CombatChallengeTracker.of(v).bossContact(giant, 'ram');
FieldChallengeTracker.of(v).kill(giant, null, TIME.stepMs);
assert(ChallengeLedger.unlocked(v, 'hammer'));
for (const giantId of [6, 6, 1, 4]) {
    assert(!ChallengeLedger.unlocked(v, 'arm'));
    const target = { boss: true, giant: giantId };
    CombatChallengeTracker.of(v).bossContact(target, 'hammer');
    FieldChallengeTracker.of(v).kill(target, null, TIME.stepMs);
}
assert(ChallengeLedger.unlocked(v, 'arm'));
assert(FieldChallengeContract.memory(v.stats.challenges.memory));
assert(!FieldChallengeContract.memory({ meleeGiants: [-1] }));

const damaged = fresh(),
    village = damaged.villages[0];
const { base } = village;
base.hp = base.maxHp * 0.3;
CombatChallengeTracker.of(damaged).damage(base, { factionId: 901 }, null, 100);
assert(!ChallengeLedger.unlocked(village, 'repairHall'));
for (let i = 0; i < 3; i++) applyCommand(village, { type: 'repair' });
assert.equal(base.hp, base.maxHp);
assert(ChallengeLedger.unlocked(village, 'repairHall'));
console.log(
    'Field challenge checks: hull distance, no casualty, loot attribution, giant species, wire, full repair PASS',
);
