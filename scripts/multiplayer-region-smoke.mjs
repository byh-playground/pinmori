import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = resolve(import.meta.dirname, '..'),
    sdk = process.env.PINMORI_GAMEKIT_DIR || resolve(root, '.qa-gamekit');
registerHooks({
    resolve(spec, context, next) {
        if (spec.startsWith('@game/'))
            return { url: pathToFileURL(resolve(root, 'src', spec.slice(6) + '.js')).href, shortCircuit: true };
        if (spec.startsWith('@gamekit/'))
            return { url: pathToFileURL(resolve(sdk, spec.slice(9) + '.js')).href, shortCircuit: true };
        return next(spec, context);
    },
});
const {
    createGame,
    applyCommand,
    createMultiplayerWorld,
    joinMultiplayer,
    multiplayerPlayer,
    stepGame,
    snapshotMultiplayer,
    configureMultiplayerRegion,
    composeMultiplayerRegions,
    multiplayerRegionReport,
    recoverAbandonedMultiplayerRegions,
    getWorldPortals,
    restoreMultiplayer,
} = await import('../src/sim.js');
const { ALL_ZONES, RegionGrid } = await import('../src/multiplayer-grid.js');
const { BoardPopulation } = await import('../src/board-runtime.js');
const trace = createHash('sha256');
const record = (...values) => trace.update(JSON.stringify(values) + '\n');
const group = (epoch, players) => ({ id: 'region-' + epoch, epoch, hostId: 'relay', hostKind: 'server', players });
function relocate(world, id, x, y) {
    const p = multiplayerPlayer(world, id),
        dx = x - p.base.x,
        dy = y - p.base.y;
    p.base.x = x;
    p.base.y = y;
    p.base.target = null;
    p.base.route = null;
    p.base.moving = false;
    p.order = { type: 'follow', x, y, targetId: null };
    for (const u of p.units.filter((u) => u.villageId === p.id)) {
        u.x += dx;
        u.y += dy;
        u.homeX = u.x;
        u.homeY = u.y;
        u.targetId = null;
        u.nodeId = null;
    }
}
function entityIds(w) {
    const ids = [];
    for (const b of w.openWorld.boards)
        if (b) {
            for (const v of BoardPopulation.villages(b)) {
                ids.push(v.id, ...v.buildings.map((x) => x.id));
            }
            ids.push(
                ...BoardPopulation.units(b).map((x) => x.id),
                ...b.nodes.map((x) => x.id),
                ...b.projectiles.map((x) => x.id),
                ...b.ecology.dormantProjectiles.map((x) => x.id),
                ...b.effects.map((x) => x.id),
            );
        }
    assert.equal(new Set(ids).size, ids.length, 'Entity IDs must remain globally unique');
    return ids.sort((a, b) => a - b);
}
let world = createMultiplayerWorld({ seed: 271828, playerId: 'a' });
joinMultiplayer(world, 'b', 5);
world = configureMultiplayerRegion(world, group(1, ['a', 'b']), ALL_ZONES, [0]);
relocate(world, 'a', 3500, 3500);
relocate(world, 'b', 35500, 35500);
for (let i = 0; i < 2; i++) stepGame(world);
const report = multiplayerRegionReport(world);
record(report, snapshotMultiplayer(world));
const parts = RegionGrid.partitions(report.players, ALL_ZONES, report.links, report.initializedBoards);
console.log(
    'Spatial fixture',
    report.players.map((p) => ({ id: p.id, zones: p.zones.length })),
    parts.map((p) => ({ players: p.players, zones: p.zones.length })),
);
assert.equal(parts.length, 2, 'Distant players must split');
const initialIds = entityIds(world);
const a = configureMultiplayerRegion(world, group(2, ['a']), parts.find((p) => p.players.includes('a')).zones, [0]);
const b = configureMultiplayerRegion(world, group(3, ['b']), parts.find((p) => p.players.includes('b')).zones, [0]);
assert.equal(a.multiplayer.players.length, 1);
assert.equal(b.multiplayer.players.length, 1);
assert.equal(multiplayerPlayer(a, 'b'), null);
assert.equal(multiplayerPlayer(b, 'a'), null);
record(snapshotMultiplayer(a), snapshotMultiplayer(b));
const splitIds = [...entityIds(a), ...entityIds(b)].sort((x, y) => x - y);
assert.equal(new Set(splitIds).size, splitIds.length, 'Split duplicated an entity');
const aNodes = a.openWorld.boards[0].nodes,
    bNodes = b.openWorld.boards[0].nodes;
assert.ok(aNodes.length && bNodes.length);
const aNode = aNodes.find((n) => n.parts > 1),
    bNode = bNodes.find((n) => n.parts > 1);
aNode.parts--;
bNode.parts--;
const aParts = aNode.parts,
    bParts = bNode.parts,
    aId = aNode.id,
    bId = bNode.id;
stepGame(a, [{ playerId: 'a', type: 'buildRect', buildingType: 'range', col: 4, row: 1, w: 1, h: 2 }]);
stepGame(b, [{ playerId: 'b', type: 'buildRect', buildingType: 'barracks', col: 0, row: 1, w: 1, h: 1 }]);
assert.equal(a.multiplayer.held, false);
assert.equal(b.multiplayer.held, false);
assert.equal(a.tick, b.tick);
const merged = composeMultiplayerRegions([snapshotMultiplayer(a), snapshotMultiplayer(b)]);
record(snapshotMultiplayer(merged));
world = configureMultiplayerRegion(merged, group(4, ['a', 'b']), ALL_ZONES, [0]);
entityIds(world);
const connected = multiplayerPlayer(world, 'a').buildings.find((x) => x.type === 'range');
assert.equal(connected.type, 'range');
assert.equal(connected.cells.length, 2);
const separate = multiplayerPlayer(world, 'b').buildings.filter((x) => x.type === 'barracks');
assert.deepEqual(
    separate.map((x) => [x.col, x.row]),
    [
        [5, 1],
        [0, 1],
    ],
);
assert.equal(world.openWorld.boards[0].nodes.find((n) => n.id === aId)?.parts, aParts);
assert.equal(world.openWorld.boards[0].nodes.find((n) => n.id === bId)?.parts, bParts);
assert.equal(
    world.openWorld.boards[0].ecology.habitats.filter((h) => !h.regionAbsent).length,
    merged.openWorld.boards[0].ecology.habitats.length,
);
console.log('Sparse split/compose, disjoint resource changes and unique IDs: PASS', {
    before: initialIds.length,
    after: entityIds(world).length,
});
const ab = parts.find((p) => p.players.includes('a'));
const survivor = configureMultiplayerRegion(world, group(5, ['a']), ab.zones, [0]);
const recovered = recoverAbandonedMultiplayerRegions(
    survivor,
    ALL_ZONES.filter((z) => !ab.zones.includes(z)),
    6,
    [0],
);
assert.equal(recovered.multiplayer.players.length, 1);
entityIds(recovered);
record(snapshotMultiplayer(world), snapshotMultiplayer(recovered));
console.log('Abandoned empty region reset without live player duplication: PASS');

let portalWorld = createMultiplayerWorld({ seed: 271828, playerId: 'portal-player' });
portalWorld = configureMultiplayerRegion(portalWorld, group(7, ['portal-player']), ALL_ZONES, [0]);
const entrance = getWorldPortals(multiplayerPlayer(portalWorld, 'portal-player'))[0];
assert.ok(entrance);
const campaign = createGame({ seed: 271828 });
assert.deepEqual(
    entrance,
    getWorldPortals(campaign)[0],
    'Solo and shared use the same seeded entrance and destination',
);
assert.deepEqual([entrance.x, entrance.y, entrance.exit.x, entrance.exit.y], [16967, 8800, 13000, 20000]);
assert.deepEqual(
    [campaign.base.x, campaign.base.y],
    [12051, 8722],
    'Seed 271828 keeps its terrain-safe start separate from the moved portal',
);
relocate(portalWorld, 'portal-player', entrance.x, entrance.y);
stepGame(portalWorld, [{ playerId: 'portal-player', type: 'portal', to: entrance.to }]);
let portalCopy = restoreMultiplayer(snapshotMultiplayer(portalWorld));
for (let i = 0; i < 60 && multiplayerPlayer(portalWorld, 'portal-player').boardId !== entrance.to; i++) {
    stepGame(portalWorld);
    stepGame(portalCopy);
}
assert.equal(multiplayerPlayer(portalWorld, 'portal-player').boardId, entrance.to, 'Portal arrival');
const v = multiplayerPlayer(portalWorld, 'portal-player');
assert.ok(Math.hypot(v.base.x - entrance.exit.x, v.base.y - entrance.exit.y) >= 480, 'Arrival uses a distributed pad');
assert.deepEqual(snapshotMultiplayer(portalWorld), snapshotMultiplayer(portalCopy), 'Portal checkpoint continuity');
const exit = getWorldPortals(multiplayerPlayer(portalWorld, 'portal-player')).find((p) => p.to === entrance.from);
assert.ok(exit);
relocate(portalWorld, 'portal-player', exit.x, exit.y);
for (let i = 0; i < 60 && multiplayerPlayer(portalWorld, 'portal-player').boardId !== entrance.from; i++)
    stepGame(portalWorld, i === 0 ? [{ playerId: 'portal-player', type: 'portal', to: entrance.from }] : []);
assert.equal(multiplayerPlayer(portalWorld, 'portal-player').boardId, entrance.from, 'Portal return');
entityIds(portalWorld);
record(snapshotMultiplayer(portalWorld), snapshotMultiplayer(portalCopy));
console.log('Actual portal commands, checkpoint continuation and return: PASS');

const digest = trace.digest('hex');
assert.equal(digest, '72c4a1b1967aa669ae94ca81c9a677b3026738e23bb96611be281ab741c6f01e');
console.log('Region canonical snapshot trace SHA256:', digest);

// A repeated portal tap must preserve the current planned route and retry
// time; restoring or canceling the lease must not mutate the original.
let routeWorld = createMultiplayerWorld({ seed: 271828, playerId: 'route' });
routeWorld = configureMultiplayerRegion(routeWorld, group(8, ['route']), ALL_ZONES, [0]);
const routePlayer = multiplayerPlayer(routeWorld, 'route');
const routeEntrance = getWorldPortals(routePlayer).find((p) => !p.locked);
assert(routeEntrance);
applyCommand(routePlayer, { type: 'portal', to: routeEntrance.to });
const planned = snapshotMultiplayer(routeWorld);
assert.equal(planned.travels.length, 1);
assert.equal(planned.travels[0].data.to, routeEntrance.to);
applyCommand(routePlayer, { type: 'portal', to: routeEntrance.to });
const repeated = snapshotMultiplayer(routeWorld);
assert.equal(repeated.state.revision, planned.state.revision + 1);
assert.deepEqual(repeated.travels, planned.travels, 'same tap retains existing route and clock');
assert.deepEqual({ ...repeated.state, revision: planned.state.revision }, planned.state);
const routeCopy = restoreMultiplayer(repeated);
assert.deepEqual(snapshotMultiplayer(routeCopy), repeated);
const copiedPlayer = multiplayerPlayer(routeCopy, 'route');
applyCommand(copiedPlayer, { type: 'move', x: copiedPlayer.base.x + 80, y: copiedPlayer.base.y });
assert.equal(snapshotMultiplayer(routeCopy).travels.length, 0);
assert.deepEqual(snapshotMultiplayer(routeWorld), repeated, 'cancelling restored route must not alter original');
const leaseDigest = createHash('sha256')
    .update(JSON.stringify([planned, repeated, snapshotMultiplayer(routeCopy)]))
    .digest('hex');
assert.equal(leaseDigest, '37518fdc3bb7a0583746bd6cfcc2679dcd4c5314528c29ae666fc8336a22833d');
console.log('Repeated tap, route restore and independent cancellation:', leaseDigest);
