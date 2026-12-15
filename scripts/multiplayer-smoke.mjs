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
    assert.deepEqual(v.buildings.map(b=>b.type).sort(),['barracks','core','workshop']);
    assert.deepEqual(v.units.filter(u=>u.villageId===v.id).map(u=>u.type).sort(),[...Array(5).fill('melee'),...Array(3).fill('worker')]);
    assert.equal(v.resources.parts,a.resources.parts);
    assert.equal(getView(v).population,8);
    assert.equal(getView(v).cap,15);
}
assert.equal(new Set([a.factionId,b.factionId,c.factionId]).size,3);
stepGame(world,[{playerId:'b',type:'build',buildingType:'barracks',col:4,row:1}]);
const barracks = v => v.buildings.filter(building => building.type==='barracks');
assert.equal(barracks(b).length,2);assert.equal(barracks(a).length,1);
let copy=restoreMultiplayer(snapshotMultiplayer(world));
for(let i=0;i<12;i++) {
    stepGame(world);stepGame(copy);
    assert.deepEqual(snapshotMultiplayer(world),snapshotMultiplayer(copy),'replica diverged at '+world.tick);
}
console.log('3 players, shared deterministic inputs and checkpoint restore: PASS tick',world.tick);
const [original, second] = barracks(b);
const promotion = {playerId:'b', type:'mergeFacility', buildingId:original.id, otherId:second.id};
const ticks = Math.ceil(CONFIG.buildings.barracks.buildMs * CONFIG.tickRate / 1000);
for(let i=0;i<ticks;i++) stepGame(world);
assert.equal(second.progress,1);
assert.equal(getView(b).cap,25);
stepGame(world,[{...promotion, otherId:barracks(a)[0].id}]);
assert.equal(barracks(b).length,2,'Another player’s building cannot be merged');
copy=restoreMultiplayer(snapshotMultiplayer(world));
stepGame(world,[promotion]);stepGame(copy,[promotion]);
assert.deepEqual(snapshotMultiplayer(world),snapshotMultiplayer(copy),'Facility merge checkpoint parity');
assert.equal(barracks(b).length,0);
assert.equal(getView(b).cap,15);
const elite = b.buildings.find(x=>x.type==='shieldHall');
assert.deepEqual([elite.col,elite.row],[5,1]);
assert.ok(b.units.some(u=>u.villageId===b.id && u.buildingId===elite.id && u.type==='shield'));
assert.equal(barracks(a).length,1);
console.log('Per-player squad ownership, promotion and checkpoint parity: PASS');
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
    const crew=b.units.filter(u=>u.villageId===b.id);
    assert.equal(crew.filter(u=>u.type==='worker').length,3);
    assert.equal(crew.filter(u=>u.type==='shield' && u.buildingId===elite.id).length,5);
    assert.deepEqual(multiplayerPlayer(recovering,'b').lastMultiplayerRebuild,b.lastMultiplayerRebuild);
    assert.deepEqual(snapshotMultiplayer(recovering),snapshotMultiplayer(world));
    respawns.push([b.base.x,b.base.y]);
}
console.log('Three multiplayer rebuilds, preserved elite squad and checkpoint parity: PASS',respawns);
leaveMultiplayer(world,'a');assert.equal(multiplayerPlayer(world,'a'),null);stepGame(world);
assert.equal(world.multiplayer.players.length,2);
assert.equal(multiplayerPlayer(world,'c').status,'playing');
const single=createGame({mode:'campaign',seed:271828});stepGame(single);assert.equal(snapshotGame(single).mode,'campaign');
const firstSingle={x:single.base.x,y:single.base.y};
single.base.hp=0;stepGame(single);
applyCommand(single,{type:'rebuild'});
assert.equal(single.status,'playing');assert.deepEqual({x:single.base.x,y:single.base.y},firstSingle);
console.log('Independent defeat/rebuild, leave and campaign save isolation: PASS');
