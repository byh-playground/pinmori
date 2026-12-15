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
const {CONFIG,createGame,createMultiplayerWorld,joinMultiplayer,leaveMultiplayer,multiplayerPlayer,stepGame,
    snapshotMultiplayer,restoreMultiplayer,snapshotGame,getView,getMovePreview,getBuildPreview,applyCommand,multiplayerRegionReport}=await import('../src/sim.js');
const { zonesAround } = await import('../src/multiplayer-grid.js');
const squads = player => player.buildings.filter(hall => hall.cells && CONFIG.buildings[hall.type].squad);
const world=createMultiplayerWorld({seed:271828,playerId:'a'});
joinMultiplayer(world,'b');joinMultiplayer(world,'c');
const a=multiplayerPlayer(world,'a'),b=multiplayerPlayer(world,'b'),c=multiplayerPlayer(world,'c');
assert.equal(world.multiplayer.players.length,3);
for(const v of [a,b,c]) {
    assert.deepEqual(v.buildings.map(b=>b.type).sort(),['barracks','core']);
    assert.deepEqual(v.units.filter(u=>u.villageId===v.id).map(u=>u.type).sort(),[...Array(5).fill('melee'),...Array(3).fill('worker')]);
    const core = v.buildings.find(hall => hall.type === 'core');
    assert.ok(v.units.filter(u=>u.villageId===v.id && u.type==='worker').every(u=>u.buildingId===core.id));
    assert.equal(v.resources.parts,a.resources.parts);
    assert.equal(getView(v).population,8);
    assert.equal(getView(v).cap,15);
}
assert.equal(new Set([a.factionId,b.factionId,c.factionId]).size,3);
const build = (col, row) => ({playerId:'b', type:'build', buildingType:'barracks', col, row});
const [original] = squads(b);
const roster = () => b.units.filter(unit => unit.buildingId === original.id);
const soldiers = roster().map(unit => unit.id);
stepGame(world,[build(4,1)]);
assert.equal(original.type,'range');
assert.equal(original.cells.length,2);
assert.equal(getView(b).cap,15);
assert.deepEqual(roster().map(unit => unit.id),soldiers);
assert.ok(roster().every(unit => unit.type === 'ranged'));
assert.equal(squads(a)[0].type,'barracks');
let copy=restoreMultiplayer(snapshotMultiplayer(world));
for(let i=0;i<12;i++) {
    stepGame(world);stepGame(copy);
    assert.deepEqual(snapshotMultiplayer(world),snapshotMultiplayer(copy),'replica diverged at '+world.tick);
}
console.log('3 players, shared deterministic inputs and checkpoint restore: PASS tick',world.tick);
const turn = build(4,2);
stepGame(world,[turn]);stepGame(copy,[turn]);
assert.deepEqual(snapshotMultiplayer(world),snapshotMultiplayer(copy),'Connected barracks checkpoint parity');
assert.equal(getView(b).cap,15);
const shieldGroup = b.buildings.find(x=>x.type==='shieldHall');
assert.equal(shieldGroup.id,original.id);
assert.equal(shieldGroup.cells.length,3);
assert.ok(roster().every(unit => unit.type === 'shield'));
assert.equal(squads(a)[0].type,'barracks');
console.log('Per-player chain ownership, evolution and checkpoint parity: PASS');
// The same four cells and the same spending can produce different squads.
// Network batching must preserve each player's input order within a tick.
const line = (playerId, rows) => rows.map(row => ({...build(5,row),playerId}));
const orders = [...line('a',[0,2,3]),...line('c',[3,0,2])];
stepGame(world,orders);stepGame(copy,orders);
assert.deepEqual(snapshotMultiplayer(world),snapshotMultiplayer(copy),'Ordered placement checkpoint parity');
assert.deepEqual(squads(a).map(hall=>hall.type), ['chargerHall']);
// C starts at row 1, builds a separate group at 3, then returns to 0 beside the
// first group. Row 2 touches both groups, so it must join the smaller one.
assert.deepEqual(squads(c).map(hall=>[hall.type,hall.row,hall.cells[1].row]),
    [['range',1,-1],['range',3,-1]]);
console.log('Detached group, return to older barracks and prefer the smaller neighbor: PASS');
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
    assert.equal(squads(b)[0].id,shieldGroup.id);
    const crew=b.units.filter(u=>u.villageId===b.id);
    assert.equal(crew.filter(u=>u.type==='worker' && u.buildingId===b.buildings.find(hall=>hall.type==='core').id).length,3);
    assert.equal(crew.filter(u=>u.type==='shield' && u.buildingId===shieldGroup.id).length,5);
    assert.deepEqual(multiplayerPlayer(recovering,'b').lastMultiplayerRebuild,b.lastMultiplayerRebuild);
    assert.deepEqual(snapshotMultiplayer(recovering),snapshotMultiplayer(world));
    respawns.push([b.base.x,b.base.y]);
}
console.log('Three multiplayer rebuilds, preserved shield squad and checkpoint parity: PASS',respawns);
leaveMultiplayer(world,'a');assert.equal(multiplayerPlayer(world,'a'),null);stepGame(world);
assert.equal(world.multiplayer.players.length,2);
assert.equal(multiplayerPlayer(world,'c').status,'playing');
const single=createGame({mode:'campaign',seed:271828});stepGame(single);assert.equal(snapshotGame(single).mode,'campaign');
const firstSingle={x:single.base.x,y:single.base.y};
single.base.hp=0;stepGame(single);
applyCommand(single,{type:'rebuild'});
assert.equal(single.status,'playing');assert.deepEqual({x:single.base.x,y:single.base.y},firstSingle);
console.log('Independent defeat/rebuild, leave and campaign save isolation: PASS');

// A diode separates two squads. Removing it does not change existing squads.
const separated = createGame({ mode: 'campaign', seed: 271828 });
const [starter] = squads(separated);
applyCommand(separated, { type: 'build', buildingType: 'socket', col: 5, row: 2 });
const spacer = separated.buildings.find(b => b.type === 'socket');
assert.equal(spacer.cells.length, 1);
applyCommand(separated, { type: 'build', buildingType: 'barracks', col: 5, row: 3 });
assert.equal(squads(separated).length, 2);
for (let i = 0; i < 15 * CONFIG.tickRate; i++) stepGame(separated);
assert.equal(getView(separated).counts.melee, 20);
assert.equal(getView(separated).cap, 25);
console.log('Barracks, socket, barracks: two independent melee squads PASS');

const move = {type:'moveFacility', buildingId:starter.id, col:4, row:3};
assert.equal(getMovePreview(separated, starter.id, move.col, move.row).code, 'connect');
applyCommand(separated, move);
assert.deepEqual([starter.col, starter.row], [5,1], 'Repositioning cannot bypass adjacency');
applyCommand(separated, {type:'demolish',buildingId:spacer.id});
assert.equal(squads(separated).length, 2);
applyCommand(separated, {type:'build', buildingType:'barracks', col:5, row:2});
assert.deepEqual(squads(separated).map(hall=>hall.type), ['range','barracks']);
assert.equal(starter.type, 'range', 'Tied neighbors choose the older squad');
assert.equal(getView(separated).cap, 25);
console.log('Blocked adjacent singles and deterministic tie after socket removal: PASS');

// Both players can own a radar. Repeating the same pattern in one input
// batch cannot charge for or construct a second one in the same village.
const survey = createMultiplayerWorld({ seed: 271828, playerId: 'home' });
joinMultiplayer(survey, 'guest');
const home = multiplayerPlayer(survey, 'home');
const guest = multiplayerPlayer(survey, 'guest');
const square = (playerId, x, y) => [[0,0],[1,0],[0,1],[1,1]].map(([dx,dy]) => ({
    playerId, type: 'build', buildingType: 'socket', col: x + dx, row: y + dy,
}));
const radarPrice = CONFIG.buildings.radar.cost.parts;
const funded = 2 * radarPrice;
home.resources.parts = guest.resources.parts = funded;
const surveyCommands = [
    ...square('home', 0, 0),
    ...square('home', 4, 2),
    ...square('guest', 0, 0),
];
stepGame(survey, surveyCommands);
for (const village of [home, guest]) {
    const radars = village.buildings.filter(b => b.type === 'radar');
    assert.equal(radars.length, 1);
    assert.equal(radars[0].invested.parts, radarPrice);
    assert.ok(radars[0].progress < 1);
}
assert.equal(getBuildPreview(home, 'socket', 5, 3).code, 'unique');
assert.equal(home.resources.parts, funded - radarPrice - CONFIG.buildings.generator.cost.parts);
assert.equal(guest.resources.parts, funded - radarPrice);
const resumed = restoreMultiplayer(snapshotMultiplayer(survey));
const advance = Math.ceil((CONFIG.buildings.socket.buildMs + CONFIG.buildings.radar.scanIntervalMs) * CONFIG.tickRate / 1000);
for (let i = 0; i < advance; i++) {
    stepGame(survey);
    stepGame(resumed);
}
const coverage = multiplayerRegionReport(survey);
for (const village of [home, guest]) {
    const radar = village.buildings.find(b => b.type === 'radar');
    assert.equal(radar.scan?.boardId, village.boardId);
    const row = coverage.players.find(player => player.id === village.regionPlayer);
    const nearby = zonesAround(village.boardId, village.base, CONFIG.buildings.radar.scanRadius);
    assert.ok(nearby.every(zone => row.hard.includes(zone)), 'Scan radius covered by region ownership');
}
multiplayerRegionReport(resumed);
assert.deepEqual(snapshotMultiplayer(resumed), snapshotMultiplayer(survey), 'Radar checkpoint parity');
console.log('Per-village radar limit, construction reservation, cost delta and scan parity: PASS');
