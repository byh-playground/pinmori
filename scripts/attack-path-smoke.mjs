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

const { applyCommand, createGame, getWorldMap, stepGame } = await import('@game/sim');
const { ObstacleField } = await import('@gamekit/geometry');
const { TerrainNavigation } = await import('../src/terrain-navigation.js');

const fixture = () => {
    const game = createGame({ mode: 'campaign', seed: 271828 });
    const units = game.units.filter((unit) => unit.side === 0 && unit.type === 'melee');
    game.units.splice(0, game.units.length, ...units);
    game.villages.splice(1);
    return [game, units];
};
const gap = (unit, point) => Math.hypot(unit.x - point.x, unit.y - point.y);
const [cornerWorld, cornerTroops] = fixture();
const map = getWorldMap(cornerWorld);
const wall = map.terrainWalls[0];
const polygons = map.terrainWalls.map(({ x, y, w, h }) => ({
    points: [{ x, y }, { x:x+w, y }, { x:x+w, y:y+h }, { x, y:y+h }],
}));
const field = new ObstacleField({ width: map.width, height: map.height, fixedPoint: 1024,
    polygons, circles: map.landmarks });
const nav = TerrainNavigation.forMap(map, field, { cellSize:40, largeRadius:110 }, true);
const grid = nav.graphFor(12).grid;
assert.equal(grid.isOpen(grid.cellAt(wall.x + wall.w / 2, wall.y + wall.h / 2)), false);
const right = wall.x + wall.w, bottom = wall.y + wall.h;
const cornerGoal = { x: right - 210, y: bottom + 115 };
Object.assign(cornerWorld.base, { x: right + 420, y: bottom - 360 });
for (const [index, unit] of cornerTroops.entries()) {
    const x = right + 62 + index * 17, y = bottom - 225 + index * 28;
    Object.assign(unit, { x, y, homeX:x, homeY:y });
    assert.equal(field.segmentClear(x, y, cornerGoal.x, cornerGoal.y, unit.radius, null, true, 0), false);
}
const side = { x: right + 62, y: bottom - 225, radius: 20 };
assert.ok(nav.staticRoutes.waypoint(side, cornerGoal.x, cornerGoal.y));
applyCommand(cornerWorld, { type:'attack', ...cornerGoal });
for (let i=0; i<90; i++) {
    stepGame(cornerWorld);
    for (const unit of cornerTroops) assert.ok(field.pointClear(unit.x, unit.y, unit.radius, 0), 'crossed solid terrain');
}
assert.ok(cornerTroops.every((unit) => gap(unit, cornerGoal) < 60), 'all five must get around the wall');

const [marchWorld, marchTroops] = fixture();
const attack = { x: marchWorld.base.x + 510, y: marchWorld.base.y };
applyCommand(marchWorld, { type:'attack', ...attack });
for (let i=0; i<90; i++) stepGame(marchWorld);
assert.equal(marchTroops.filter((u) => u.formationSlot % 4 === 0).length, 1);
assert.ok(marchTroops.every((unit) => gap(unit, attack) < 60), 'former rear guard must reach the attack line');

const [farWorld, farTroops] = fixture();
const far = { x: farWorld.base.x + 1250, y: farWorld.base.y };
const before = farTroops.map(u => gap(u, far));
applyCommand(farWorld, { type:'attack', ...far });
for (let i=0; i<13; i++) stepGame(farWorld);
assert.ok(farTroops.every((u, i) => before[i] - gap(u, far) >= 110), 'all troops depart on a distant command');
console.log('Authored corner, medium body route, full near and distant assault PASS');
