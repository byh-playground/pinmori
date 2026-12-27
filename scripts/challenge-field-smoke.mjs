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
const { isUnlocked } = await import('../src/challenges.js');
const {
    markSiege,
    noteConquest,
    noteFieldKill,
    noteDelivery,
    notePickup,
    noteLanding,
    crateOrigin,
    validFieldMemory,
    validCargoMarks,
} = await import('../src/challenge-field.js');
const { noteDamage, noteBossContact } = await import('../src/challenge-combat.js');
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
assert(isUnlocked(first, 'ram'));
assert.equal(first.stats.challenges.progress.flip, 4);
assert.equal(first.events.filter((e) => e.type === 'challenge' && e.buildingType === 'ram').length, 1);
assert(isUnlocked(restoreGame(snapshotGame(first)), 'ram'));
const larger = fresh(11);
jumpAtOpening(larger, 1200, 1300);
assert(isUnlocked(larger, 'flip'));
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
}
assert(isUnlocked(hunter, 'chargerHall'));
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
noteLanding(v, 0, true);
assert(!isUnlocked(v, 'boost'));
hostileVillage.base.x -= 1;
noteLanding(v, 0, false);
assert(!isUnlocked(v, 'boost'));
noteLanding(v, 0, true);
assert(isUnlocked(v, 'boost'));
markSiege(v, hostileVillage.base);
v.stats.losses++;
noteConquest(v, hostileVillage);
assert(!isUnlocked(v, 'bomberHall'));
for (const type of ['shieldHall', 'piercerHall', 'orbit', 'missileTurret', 'vertical'])
    assert(isUnlocked(v, type));
markSiege(v, hostileVillage.base);
noteConquest(v, hostileVillage);
assert(isUnlocked(v, 'bomberHall'));

const worker = { type: 'worker', carry: 10, hp: 100, x: v.base.x, y: v.base.y };
notePickup(v, worker, { x: hostileVillage.base.x, y: v.base.y, deposit: 0 });
noteDelivery(v, worker);
assert(!isUnlocked(v, 'wire'));
notePickup(v, worker, { x: hostileVillage.base.x, y: v.base.y });
assert(!isUnlocked(v, 'wire'));
assert(validCargoMarks(worker));
noteDelivery(v, worker);
assert(isUnlocked(v, 'wire'));
const crate = { coreLoot: true, coreSourceId: 901, coreWinnerId: v.id };
noteDelivery(v, crate);
noteDelivery(v, { ...crateOrigin(crate), coreLoot: true });
noteDelivery(v, { ...crate, coreSourceId: 902, coreWinnerId: 402 });
assert(!isUnlocked(v, 'magnet'));
noteDelivery(v, { ...crate, coreSourceId: 902 });
assert(isUnlocked(v, 'magnet'));
assert(!validCargoMarks({ coreSourceId: 901, coreWinnerId: 0 }));

siege.tick = 100;
const tagged = { lastWire: { villageId: v.id, tick: 69 }, lastSoldierHit: true };
noteFieldKill(v, tagged, null, TIME.stepMs);
assert(!isUnlocked(v, 'claw'));
tagged.lastWire.tick++;
noteFieldKill(v, tagged, null, TIME.stepMs);
assert(isUnlocked(v, 'claw'));
const giant = { boss: true, type: 'melee', giant: 6 };
noteBossContact(v, giant, 'ram');
noteFieldKill(v, giant, null, TIME.stepMs);
assert(isUnlocked(v, 'hammer'));
for (const giantId of [6, 6, 1, 4]) {
    assert(!isUnlocked(v, 'arm'));
    const target = { boss: true, giant: giantId };
    noteBossContact(v, target, 'hammer');
    noteFieldKill(v, target, null, TIME.stepMs);
}
assert(isUnlocked(v, 'arm'));
assert(validFieldMemory(v.stats.challenges.memory));
assert(!validFieldMemory({ meleeGiants: [-1] }));

const damaged = fresh(),
    village = damaged.villages[0];
const { base } = village;
base.hp = base.maxHp * 0.3;
noteDamage(damaged, base, { factionId: 901 }, null, 100);
assert(!isUnlocked(village, 'repairHall'));
for (let i = 0; i < 3; i++) applyCommand(village, { type: 'repair' });
assert.equal(base.hp, base.maxHp);
assert(isUnlocked(village, 'repairHall'));
console.log(
    'Field challenge checks: hull distance, no casualty, loot attribution, giant species, wire, full repair PASS',
);
