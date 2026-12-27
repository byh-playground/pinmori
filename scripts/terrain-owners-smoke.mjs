import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import './lib/game-imports.mjs';
const { CampaignBoards } = await import('../src/board-runtime.js');
const { createGame } = await import('../src/sim.js');
const { TerrainPresentation } = await import('../src/campaign-terrain-render.js');
const { SurfaceDetails } = await import('../src/world-scenery.js');
const { project, YAW_COS, YAW_SIN, PITCH_COS, PITCH_SIN } = await import('../src/art.js');
const projection = {
    projectInto: project,
    groundInto(x, y, out, z = 0) {
        const axis = (y + z * PITCH_COS) / PITCH_SIN;
        out.x = x * YAW_COS - axis * YAW_SIN;
        out.y = x * YAW_SIN + axis * YAW_COS;
        out.z = z;
        return out;
    },
};
const hash = createHash('sha256');
let samples = 0,
    polygons = 0,
    items = 0;
const record = (v) => hash.update(JSON.stringify(v) + '\n');
const world = createGame({ seed: 271828 });
for (let boardId = 0; boardId < 6; boardId++) {
    const def = CampaignBoards.definition(world, boardId),
        map = def.map;
    const terrain = new TerrainPresentation(map, projection);
    const projectPolygon = (ps) => ps.map(([x, y]) => project(x, y));
    for (const item of [
        ...(map.terrainBridges ?? []),
        ...(map.terrainWalls ?? []),
        ...map.landmarks.filter((i) => i.terrainKind),
    ]) {
        const cx = item.x + (item.w ?? 0) / 2,
            cy = item.y + (item.h ?? 0) / 2;
        for (const [x, y] of [
            [item.x - 213, item.y - 293],
            [cx - 380, cy - 193],
            [cx - 70, cy - 55],
        ]) {
            const tile = terrain.tile(x, y, 625, projectPolygon);
            record(tile);
            samples++;
            polygons += tile.length;
        }
    }
    const clearings = SurfaceDetails.clearingsFor(def);
    const reserved = [def.start, ...def.portals, ...def.deposits].map((p) => ({ ...p, clearance: 250 }));
    const details = new SurfaceDetails(world.seed, boardId, map, reserved, clearings);
    for (const [x, y] of [
        [def.start.x, def.start.y],
        [1000, 1000],
        [19000, 23000],
        [39500, 39500],
        [def.start.x, def.start.y],
    ]) {
        const bounds = { loX: x - 450, loY: y - 600, hiX: x + 700, hiY: y + 700 };
        const list = details.inBounds(bounds);
        assert.equal(details.inBounds(bounds), list);
        record(list);
        items += list.length;
    }
    record(clearings);
    record(SurfaceDetails.chunk(world.seed, boardId, -1, 0));
    record(SurfaceDetails.chunk(world.seed, boardId, 0, 0, reserved, map.landmarks, clearings));
}
const digest = hash.digest('hex');
assert.deepEqual([samples, polygons, items], [147, 4800, 447]);
assert.equal(digest, 'e1112b756f4440d050d261a804bf04dba8f8a7b2fd3fb1f85bf72a6ae9afc3fc');
console.log('Terrain/scenery trace', samples, polygons, items, digest);
