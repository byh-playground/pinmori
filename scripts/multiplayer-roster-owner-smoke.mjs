import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = resolve(import.meta.dirname, '..');
const sdk = process.env.PINMORI_GAMEKIT_DIR || resolve(root, '.qa-gamekit');
registerHooks({ resolve(spec, context, next) {
    if (spec.startsWith('@game/')) return { url: pathToFileURL(resolve(root, 'src', spec.slice(6) + '.js')).href, shortCircuit: true };
    if (spec.startsWith('@gamekit/')) return { url: pathToFileURL(resolve(sdk, spec.slice(9) + '.js')).href, shortCircuit: true };
    return next(spec, context);
} });
const {
    createMultiplayerWorld, createColdMultiplayerRegion, multiplayerPlayer, joinMultiplayer,
    leaveMultiplayer, applyMultiplayerCommand, snapshotMultiplayer, restoreMultiplayer,
    stepGame, configureMultiplayerRegion, ExpeditionRoster,
} = await import('@game/sim');
const { RegionGrid } = await import(pathToFileURL(resolve(root,'src','multiplayer-grid.js')).href);
const trace = [];
function record(name, world, extra = null) {
    const snapshot = snapshotMultiplayer(world);
    const roster = world.multiplayer.players.map(({ id, villageId }) => {
        const p = multiplayerPlayer(world, id);
        assert.equal(p.id, villageId);
        return [id, villageId, p.factionId, p.boardId];
    });
    trace.push({ name, hash: createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'), roster, extra });
    return trace.at(-1).hash;
}
let world = createMultiplayerWorld({ seed: 271828, playerId: 'host' });
assert.deepEqual(world.multiplayer.players, [{ id: 'host', villageId: 0 }]);
const opening = record('opening', world);
assert.throws(() => leaveMultiplayer(world, 'host'), /Close the empty session instead/);
assert.equal(record('last-leave-rejected', world), opening);
assert.throws(() => joinMultiplayer(world, 'host'), /Invalid multiplayer admission/);
assert.throws(() => joinMultiplayer(world, ''), /Invalid multiplayer admission/);
assert.throws(() => joinMultiplayer(world, 'invalid', 0), /Invalid multiplayer faction assignment/);
assert.equal(record('invalid-admission', world), opening);

const second = joinMultiplayer(world, 'beta');
assert.equal(second.factionId, 5);
const secondId = second.id;
record('default-faction', world);
const third = joinMultiplayer(world, 'gamma', 6);
assert.equal(third.factionId, 6);
record('assigned-faction', world);
assert.equal(leaveMultiplayer(world, 'not-present'), false);
record('missing-leave', world);
applyMultiplayerCommand(world, { playerId: 'beta', type: 'move', x: second.base.x + 100, y: second.base.y });
applyMultiplayerCommand(world, { playerId: 'beta', type: 'attack', targetId: -1, x: second.base.x + 100, y: second.base.y });
for (let i = 0; i < 3; i++) stepGame(world);
record('participant-command', world);
assert.equal(leaveMultiplayer(world, 'host'), true);
assert.deepEqual(world.multiplayer.players.map(p => p.id), ['beta','gamma']);
assert.equal(multiplayerPlayer(world,'host'), null);
assert.equal(world.openWorld.currentBoardId,multiplayerPlayer(world,'beta').boardId);
record('primary-leave', world);
const host = joinMultiplayer(world,'host',0);
assert.equal(host.factionId, 0);
assert.notEqual(host.id, 0);
record('former-id-rejoin', world);
assert.equal(leaveMultiplayer(world,'beta'), true);
record('guest-leave', world);
world = restoreMultiplayer(snapshotMultiplayer(world));
record('membership-restore', world);
const rejoined = joinMultiplayer(world,'beta',5);
assert.notEqual(rejoined.id, secondId);
assert.deepEqual(world.multiplayer.players.map(p => p.id), ['gamma','host','beta']);
record('checkpoint-then-rejoin', world);
for (let i = 0; i < 10; i++) stepGame(world);
record('continued-ticks', world);

// A narrow live-owned region cannot reserve the full admission neighborhood;
// unsuccessful admission does not consume a permanent ID or insert a participant.
let limited = createMultiplayerWorld({ seed: 271828, playerId: 'isolated' });
const isolated = multiplayerPlayer(limited,'isolated');
const dx = 35500 - isolated.base.x, dy = 35500 - isolated.base.y;
isolated.base.x += dx; isolated.base.y += dy;
isolated.order = {type:'follow',x:isolated.base.x,y:isolated.base.y,targetId:null};
for (const u of limited.units) if (u.villageId === isolated.id) {
    u.x += dx; u.y += dy; u.homeX = u.x; u.homeY = u.y;
}
const zones = [RegionGrid.at(0, isolated.base.x, isolated.base.y)];
limited = configureMultiplayerRegion(limited, {
    id:'limited', epoch:2, hostId:'relay', hostKind:'server', players:['isolated'],
}, zones, [0]);
const beforeLimited = record('limited-region', limited);
const nextId = limited.nextId;
assert.equal(joinMultiplayer(limited,'waiting',5,{ live:true }), null);
assert.equal(limited.nextId,nextId);
assert.equal(multiplayerPlayer(limited,'waiting'),null);
assert.equal(record('no-live-placement', limited),beforeLimited);

// An abandoned region uses its epoch ID range and the assigned faction.
let cold = createColdMultiplayerRegion({ seed:271828, playerId:'cold', faction:7, epoch:4, tick:120, clearedBoards:[1] });
assert.equal(cold.tick,120);
assert.equal(cold.elapsedMs,12000);
const coldPlayer = multiplayerPlayer(cold,'cold');
assert.equal(coldPlayer.factionId,7);
assert.ok(coldPlayer.id >= 4 * 2 ** 32);
const coldUnits = cold.units.filter(u => u.villageId === coldPlayer.id);
assert.equal(coldUnits.length,8);
assert.ok(coldUnits.every(u => u.factionId === 7));
record('cold-region', cold);
assert.deepEqual(cold.clearedRegions,[1]);
cold = restoreMultiplayer(snapshotMultiplayer(cold));
record('cold-region-restored',cold);

assert.equal(ExpeditionRoster.for(world),ExpeditionRoster.for(world));
assert.notEqual(ExpeditionRoster.for(world),ExpeditionRoster.for(cold));
assert.equal(ExpeditionRoster.player(world,'beta'),multiplayerPlayer(world,'beta'));
console.log('Roster lifecycle canonical trace', JSON.stringify(trace));
console.log('Roster admission, rejoin, invalid/limited admission, cold region and rollback continuity PASS.');
