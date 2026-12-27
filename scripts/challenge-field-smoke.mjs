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

const fresh = (seed = 271828) => createGame({ mode: 'campaign', seed });
function holdJump(s, x, y) {
    applyCommand(s, { type: 'village-jump-aim', x, y });
    for (let i = 0; i < 15; i++) stepGame(s);
    applyCommand(s, { type: 'village-jump', heldMs: 1500 });
    for (let i = 0; i < 30 && s.base.jump; i++) stepGame(s);
    assert(!s.base.jump);
}

// Fully playable openings. No grants, coordinates injected into state, or
// fabricated enemies. The player only moves, aims, lands and attacks.
const first = fresh();
for (let i = 0; i < 3; i++) stepGame(first);
const dist = (s, p) => Math.hypot(s.base.x - p.x, s.base.y - p.y);
const near = first.units.filter((u) => u.spawnOrigin).sort((a, b) => dist(first, a) - dist(first, b))[1];
holdJump(first, near.x, near.y);
assert(isUnlocked(first, 'ram'));
assert.equal(first.stats.challenges.progress.flip, 3);
assert.equal(first.events.filter((e) => e.type === 'challenge' && e.buildingType === 'ram').length, 1);
assert(isUnlocked(restoreGame(snapshotGame(first)), 'ram'));
const larger = fresh(11);
const packs = new Map();
for (const u of larger.units)
    if (u.spawnOrigin) {
        const key = u.spawnOrigin.groupId;
        if (!packs.has(key)) packs.set(key, []);
        packs.get(key).push(u);
    }
const pack = [...packs.values()]
    .filter((list) => list.length >= 5)
    .sort((a, b) => dist(larger, a[0]) - dist(larger, b[0]))[0];
const x = pack.reduce((n, u) => n + u.x, 0) / pack.length,
    y = pack.reduce((n, u) => n + u.y, 0) / pack.length;
applyCommand(larger, { type: 'move', x, y });
for (let i = 0; i < 200 && dist(larger, { x, y }) > 1120; i++) stepGame(larger);
holdJump(larger, x, y);
assert(isUnlocked(larger, 'flip'));
console.log('Unmodified openings: ram at tick', first.tick, 'and flip at', larger.tick);

let hunter = fresh();
for (const groupId of [22, 23]) {
    const target = hunter.units.find((u) => u.spawnOrigin?.groupId === groupId);
    assert(target);
    applyCommand(hunter, { type: 'attack', x: target.x, y: target.y, targetId: target.id });
    for (let i = 0; i < 540 && hunter.units.some((u) => u.spawnOrigin?.groupId === groupId && u.hp > 0); i++)
        stepGame(hunter);
    if (groupId === 22) assert.equal(hunter.stats.challenges.progress.chargerHall, 1);
    hunter = restoreGame(snapshotGame(hunter));
}
assert(isUnlocked(hunter, 'chargerHall'));
console.log('Two real melee patrol clears, save between groups, tick', hunter.tick);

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
noteFieldKill(v, tagged, null, null, TIME.stepMs);
assert(!isUnlocked(v, 'claw'));
tagged.lastWire.tick++;
noteFieldKill(v, tagged, null, null, TIME.stepMs);
assert(isUnlocked(v, 'claw'));
const giant = { boss: true, type: 'melee' };
noteBossContact(v, giant, 'ram');
noteFieldKill(v, giant, null, null, TIME.stepMs);
assert(isUnlocked(v, 'hammer'));
for (const type of ['melee', 'melee', 'ranged', 'shield']) {
    assert(!isUnlocked(v, 'arm'));
    const target = { boss: true, type };
    noteBossContact(v, target, 'hammer');
    noteFieldKill(v, target, null, null, TIME.stepMs);
}
assert(isUnlocked(v, 'arm'));
assert(validFieldMemory(v.stats.challenges.memory));
assert(!validFieldMemory({ meleeKills: [{ key: '0:1:2', mask: -1 }] }));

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
    'Field challenge checks: hull distance, no casualty, loot attribution, boss types, wire, full repair PASS',
);
