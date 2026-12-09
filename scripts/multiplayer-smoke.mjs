import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const root=resolve(import.meta.dirname,'..');
const sdk=process.env.PINMORI_GAMEKIT_DIR || resolve(root,'.qa-gamekit');
registerHooks({resolve(spec,context,next) {
    if (spec.startsWith('@game/')) return {url:pathToFileURL(resolve(root,'src',spec.slice(6)+'.js')).href,shortCircuit:true};
    if (spec.startsWith('@gamekit/')) return {url:pathToFileURL(resolve(sdk,spec.slice(9)+'.js')).href,shortCircuit:true};
    return next(spec,context);
}});
const {createGame,createMultiplayerWorld,joinMultiplayer,leaveMultiplayer,multiplayerPlayer,stepGame,
    snapshotMultiplayer,restoreMultiplayer,snapshotGame,CONFIG,getView,applyCommand}=await import('../src/sim.js');
const world=createMultiplayerWorld({seed:271828,playerId:'a'});
joinMultiplayer(world,'b');joinMultiplayer(world,'c');
const a=multiplayerPlayer(world,'a'),b=multiplayerPlayer(world,'b'),c=multiplayerPlayer(world,'c');
assert.equal(world.multiplayer.players.length,3);
for(const v of [a,b,c]) {
    assert.equal(v.units.filter(u=>u.villageId===v.id).length,5);
    assert.equal(v.resources.parts,a.resources.parts);
    assert.equal(v.buildings.length,2);
    assert.equal(getView(v).population,5);
}
assert.equal(new Set([a.factionId,b.factionId,c.factionId]).size,3);
stepGame(world,[{playerId:'b',type:'production',paused:true}]);
assert.equal(b.productionPaused,true);assert.equal(a.productionPaused,false);
let copy=restoreMultiplayer(snapshotMultiplayer(world));
for(let i=0;i<12;i++) {
    stepGame(world);stepGame(copy);
    assert.deepEqual(snapshotMultiplayer(world),snapshotMultiplayer(copy),'replica diverged at '+world.tick);
}
console.log('3 players, shared deterministic inputs and checkpoint restore: PASS tick',world.tick);
const respawns=[];
for(let attempt=0;attempt<3;attempt++){
    const oldTick=world.tick, before={x:b.base.x,y:b.base.y}, boardId=b.boardId;
    b.base.hp=0;stepGame(world);
    assert.equal(b.status,'defeat');assert.equal(a.status,'playing');assert.equal(world.status,'playing');
    const recovering=restoreMultiplayer(snapshotMultiplayer(world));
    const command={playerId:'b',type:'rebuild'};
    stepGame(world,[command]);stepGame(recovering,[command]);
    assert.equal(b.status,'playing');assert.ok(b.base.hp>0);assert.equal(world.tick,oldTick+2);
    assert.ok(Math.hypot(b.base.x-before.x,b.base.y-before.y)>=650);
    assert.equal(b.boardId,boardId);
    assert.equal(b.units.filter(u=>u.villageId===b.id).length,5);
    assert.deepEqual(multiplayerPlayer(recovering,'b').lastMultiplayerRebuild,b.lastMultiplayerRebuild);
    assert.deepEqual(snapshotMultiplayer(recovering),snapshotMultiplayer(world));
    respawns.push([b.base.x,b.base.y]);
}
console.log('Three multiplayer rebuilds, preserved starter crew and checkpoint parity: PASS',respawns);
leaveMultiplayer(world,'a');assert.equal(multiplayerPlayer(world,'a'),null);stepGame(world);
assert.equal(world.multiplayer.players.length,2);
assert.equal(multiplayerPlayer(world,'c').status,'playing');
const single=createGame({mode:'campaign',seed:271828});stepGame(single);assert.equal(snapshotGame(single).mode,'campaign');
const firstSingle={x:single.base.x,y:single.base.y};
single.base.hp=0;stepGame(single);
applyCommand(single,{type:'rebuild'});
assert.equal(single.status,'playing');assert.deepEqual({x:single.base.x,y:single.base.y},firstSingle);
console.log('Independent defeat/rebuild, leave and campaign save isolation: PASS');
