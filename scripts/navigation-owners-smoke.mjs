import assert from 'node:assert/strict';
import './lib/game-imports.mjs';
const { VillageFrame, VillageTerrain, VillageHull } = await import('../src/village-footprint.js');
const { TerrainNavigation } = await import('../src/terrain-navigation.js');
const a = { x: 300, y: 300, cols: 4, rows: 3, heading: 0 };
const opts = { width: 1000, height: 1000, blockedRects: [], landmarks: [], fixedPoint: 256, base: a };
const terrain = new VillageTerrain(opts),
    fenced = new VillageTerrain({ ...opts, blockedRects: [{ x: 260, y: 260, w: 80, h: 80 }] });
assert.equal(terrain.poseClear(a), true);
assert.equal(fenced.poseClear(a), false);
const before = VillageFrame.toWorld(a, 35, 0);
a.heading = Math.PI / 2;
const after = VillageFrame.toWorld(a, 35, 0);
assert.deepEqual(before, { x: 335, y: 300 });
assert(Math.abs(after.x - 300) < 0.001 && Math.abs(after.y - 335) < 0.001);
assert.equal(VillageHull.distance(a, a), -Math.min(VillageFrame.halfWidth(a), VillageFrame.halfHeight(a)));
const map = { width: 160, height: 160, landmarks: [], terrainWalls: [] },
    field = { pointClear: () => true, segmentClear: () => true };
const config = { cellSize: 40, largeRadius: 30 };
const nav = TerrainNavigation.forMap(map, field, config, true);
assert.equal(nav, TerrainNavigation.forMap(map, field, config, true));
assert.notEqual(nav, TerrainNavigation.forMap(map, field, config, false));
assert.equal(nav.graphFor(10), nav.graphFor(10));
assert.notEqual(nav.graphFor(8), nav.graphFor(10));
console.log('Live heading invalidation, isolated terrain, static-map identity and radius-specific graph reuse PASS');
