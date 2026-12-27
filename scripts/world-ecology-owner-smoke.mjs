import assert from 'node:assert/strict';
import './lib/game-imports.mjs';
const { WorldEcology, EcologyGrid, WorldPressure } = await import('../src/world-ecology.js');
const shape = { habitats: [], villages: [] };
const data = WorldEcology.initial(shape),
    owner = WorldEcology.for(data);
const unit = { x: 100, y: 300, idleSinceMs: 14 };
owner.putSleeping(unit);
const cloned = structuredClone(data),
    other = WorldEcology.for(cloned);
assert.notEqual(owner, other);
assert.equal(owner, WorldEcology.for(data));
assert.deepEqual(other.sleepingNear(unit, 25), [unit]);
const key = EcologyGrid.chunk(unit.x, unit.y),
    active = [];
owner.wakeChunks(new Set([key]), active);
assert.deepEqual(active, [unit]);
assert.equal(unit.idleSinceMs, undefined);
assert.equal(other.sleepingNear(unit, 25).length, 1);
assert.equal(owner.discoveredAt(100, 300), false);
owner.reveal(new Set([key]));
assert.equal(owner.discoveredAt(100, 300), true);
assert.equal(other.discoveredAt(100, 300), false);
const initial = owner.dormantResidentBuckets();
assert.equal(owner.dormantResidentBuckets(), initial);
data.dormantVillages = [{ units: [unit] }];
const now = owner.dormantResidentBuckets();
assert.notEqual(now, initial);
assert.deepEqual(now.get(key), [unit]);
assert.equal(other.dormantResidentBuckets().size, 0);
assert.deepEqual(WorldPressure.villageRange(300000), [50000, 100000]);
console.log('World ecology owner: clone-isolated sleep/wake, fog and resident caches; pressure cap preserved.');
