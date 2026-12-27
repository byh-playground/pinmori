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
    snapshotMultiplayer,restoreMultiplayer,snapshotGame,getView,getMovePreview,getRectPreview,applyCommand,multiplayerRegionReport}=await import('../src/sim.js');
const { acceptsExpeditionCommand: accepts, EXPEDITION_MANAGEMENT_COMMANDS } = await import('../src/multiplayer-protocol.js');
const { RegionGrid } = await import('../src/multiplayer-grid.js');
const { completedChallenges } = await import('./lib/unlocked-fixture.mjs');
const { CHALLENGES, ChallengeLedger } = await import('../src/challenges.js');
const checkOpening = village => {
    assert.deepEqual(village.stats.challenges.unlocked, []);
    assert.equal(Object.keys(CHALLENGES).length, 26);
    for (const type of Object.keys(CHALLENGES)) assert.equal(ChallengeLedger.unlocked(village,type),false,type);
    for (const type of ['core','barracks','range','socket','generator','radar'])
        assert.equal(ChallengeLedger.unlocked(village,type),true,type);
};
const squads = player => player.buildings.filter(hall => hall.cells && CONFIG.buildings[hall.type].squad);
const world=createMultiplayerWorld({seed:271828,playerId:'a'});
joinMultiplayer(world,'b');joinMultiplayer(world,'c');
const a=multiplayerPlayer(world,'a'),b=multiplayerPlayer(world,'b'),c=multiplayerPlayer(world,'c');
assert.equal(world.multiplayer.players.length,3);
assert.notEqual(a.stats.challenges,b.stats.challenges);
assert.notEqual(a.stats.challenges.unlocked,b.stats.challenges.unlocked);
for(const v of [a,b,c]) {
    checkOpening(v);
    assert.deepEqual(v.buildings.map(b=>b.type).sort(),['barracks','core']);
    assert.deepEqual(v.units.filter(u=>u.villageId===v.id).map(u=>u.type).sort(),[...Array(5).fill('melee'),...Array(3).fill('worker')]);
    const core = v.buildings.find(hall => hall.type === 'core');
    assert.ok(v.units.filter(u=>u.villageId===v.id && u.type==='worker').every(u=>u.buildingId===core.id));
    assert.equal(v.resources.parts,a.resources.parts);
    assert.equal(getView(v).population,8);
    assert.equal(getView(v).cap,15);
}
assert.equal(new Set([a.factionId,b.factionId,c.factionId]).size,3);
const rect = (buildingType, col, row, w = 1, h = 1) => ({ type:'buildRect', buildingType, col, row, w, h });
assert.ok(EXPEDITION_MANAGEMENT_COMMANDS.has('buildRect'));
assert.ok(!EXPEDITION_MANAGEMENT_COMMANDS.has('move'));
assert.ok(accepts(rect('range',4,1,1,2)));
assert.ok(accepts(rect('ram',1,1,2,2)));
assert.ok(accepts(rect('arm',0,0,6,4)));
assert.ok(!accepts(rect('ram',1,1)));
assert.ok(!accepts(rect('saw',0,0,2,2)));
assert.ok(!accepts(rect('range',0,1,2.5,1)));
assert.ok(!accepts(rect('orbit',-1,0,2,1)));
assert.ok(!accepts(rect('core',0,0,2,2)));
assert.ok(!accepts({...rect('barracks',0,0),type:'unknown'}));
const [original] = squads(b);
const roster = () => b.units.filter(unit => unit.buildingId === original.id);
const soldiers = roster().map(unit => unit.id);
b.resources.parts=CONFIG.buildings.shieldHall.cost.parts;
assert.equal(getRectPreview(b,'shieldHall',4,0,1,3).code,'locked');
completedChallenges(b);
assert.equal(getRectPreview(a,'shieldHall',4,0,1,3).code,'locked');
stepGame(world,[{playerId:'b', ...rect('shieldHall',4,0,1,3)}]);
const shieldGroup = b.buildings.find(x=>x.type==='shieldHall');
assert.ok(shieldGroup && shieldGroup.id!==original.id);
assert.equal(shieldGroup.cells.length,3);
assert.equal(original.type,'barracks');
assert.equal(original.cells.length,1);
assert.deepEqual(roster().map(unit => unit.id),soldiers);
assert.ok(roster().every(unit => unit.type === 'melee'));
assert.equal(squads(a).length,1);
let copy=restoreMultiplayer(snapshotMultiplayer(world));
const ticks = Math.ceil(CONFIG.buildings.shieldHall.buildMs * CONFIG.tickRate / 1000);
for(let i=0;i<ticks;i++) {
    stepGame(world);stepGame(copy);
    assert.deepEqual(snapshotMultiplayer(world),snapshotMultiplayer(copy),'replica diverged at '+world.tick);
}
assert.equal(getView(b).cap,20);
assert.ok(b.units.some(unit=>unit.buildingId===shieldGroup.id&&unit.type==='shield'));
console.log('3 players, independent adjacent squads and checkpoint restore: PASS tick',world.tick);
// Two independent choices may touch. A conflicting order in the same tick
// cannot partially reserve a footprint or spend the second building price.
const orders = [
    {playerId:'a', ...rect('range',4,1,1,2)},
    {playerId:'a', ...rect('socket',4,2)},
    {playerId:'c', ...rect('barracks',4,1)},
    {playerId:'c', ...rect('barracks',4,2)},
];
stepGame(world,orders);stepGame(copy,orders);
assert.deepEqual(snapshotMultiplayer(world),snapshotMultiplayer(copy),'Ordered placement checkpoint parity');
assert.deepEqual(squads(a).map(hall=>hall.type), ['barracks','range']);
assert.equal(a.buildings.some(hall=>hall.type==='socket'),false);
assert.deepEqual(squads(c).map(hall=>hall.type), ['barracks','barracks','barracks']);
console.log('Per-player rectangle choice and checkpoint parity: PASS');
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
    assert.ok(squads(b).some(hall=>hall.id===shieldGroup.id));
    const crew=b.units.filter(u=>u.villageId===b.id);
    assert.equal(crew.filter(u=>u.type==='worker' && u.buildingId===b.buildings.find(hall=>hall.type==='core').id).length,3);
    assert.equal(crew.filter(u=>u.type==='shield' && u.buildingId===shieldGroup.id).length,3);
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
applyCommand(separated, rect('socket',5,2));
const spacer = separated.buildings.find(b => b.type === 'socket');
assert.equal(spacer.cells.length, 1);
applyCommand(separated, rect('barracks',5,3));
assert.equal(squads(separated).length, 2);
for (let i = 0; i < 15 * CONFIG.tickRate; i++) stepGame(separated);
assert.equal(getView(separated).counts.melee, 20);
assert.equal(getView(separated).cap, 25);
console.log('Barracks, socket, barracks: two independent melee squads PASS');

const move = {type:'moveFacility', buildingId:starter.id, col:4, row:3};
assert.ok(getMovePreview(separated, starter.id, move.col, move.row).ok);
applyCommand(separated, move);
assert.deepEqual([starter.col, starter.row], [4,3]);
applyCommand(separated, {type:'demolish',buildingId:spacer.id});
assert.equal(squads(separated).length, 2);
applyCommand(separated, rect('barracks',5,2));
assert.deepEqual(squads(separated).map(hall=>hall.type), ['barracks','barracks','barracks']);
assert.equal(getView(separated).cap, 25);
console.log('Adjacent single facilities stay independent after moves and demolition: PASS');

// Both players can own a radar. Repeating the same pattern in one input
// batch cannot charge for or construct a second one in the same village.
const survey = createMultiplayerWorld({ seed: 271828, playerId: 'home' });
joinMultiplayer(survey, 'guest');
const home = multiplayerPlayer(survey, 'home');
const guest = multiplayerPlayer(survey, 'guest');
const square = (playerId, x, y) => ({playerId,...rect('radar',x,y,2,2)});
const radarPrice = CONFIG.buildings.radar.cost.parts;
const funded = 2 * radarPrice;
home.resources.parts = guest.resources.parts = funded;
const surveyCommands = [
    square('home', 0, 0),
    square('home', 4, 2),
    square('guest', 0, 0),
];
stepGame(survey, surveyCommands);
for (const village of [home, guest]) {
    const radars = village.buildings.filter(b => b.type === 'radar');
    assert.equal(radars.length, 1);
    assert.equal(radars[0].invested.parts, radarPrice);
    assert.ok(radars[0].progress < 1);
}
assert.equal(getRectPreview(home, 'radar', 4, 2, 2, 2).code, 'unique');
assert.equal(home.resources.parts, funded - radarPrice);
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
    const nearby = RegionGrid.around(village.boardId, village.base, CONFIG.buildings.radar.scanRadius);
    assert.ok(nearby.every(zone => row.hard.includes(zone)), 'Scan radius covered by region ownership');
}
multiplayerRegionReport(resumed);
assert.deepEqual(snapshotMultiplayer(resumed), snapshotMultiplayer(survey), 'Radar checkpoint parity');
console.log('Per-village radar limit, construction reservation, atomic cost and scan parity: PASS');

// A machine needs whole 2×2 units, not an even starting coordinate.
const workshop = createMultiplayerWorld({ seed: 271828, playerId: 'builder' });
joinMultiplayer(workshop, 'rival');
const equipment = CONFIG.buildings.ram;
const builder = multiplayerPlayer(workshop, 'builder');
const rival = multiplayerPlayer(workshop, 'rival');
builder.resources.parts = rival.resources.parts = equipment.cost.parts * 2;
assert.equal(getRectPreview(builder,'ram',0,1,2,2).code,'locked');
assert.equal(getRectPreview(rival,'ram',0,1,2,2).code,'locked');
completedChallenges(builder);
const cost = getRectPreview(builder,'ram',0,1,2,2).cost.parts;
assert.ok(cost > 0);
assert.equal(getRectPreview(rival,'ram',0,1,2,2).code,'locked');
completedChallenges(rival);
builder.resources.parts = rival.resources.parts = cost * 2;
const ram = {playerId:'builder', ...rect('ram',0,1,2,2)};
stepGame(workshop, [ram, {...ram,col:4,row:2}, {...ram,playerId:'rival'}]);
for (const player of [builder, rival]) {
    const machines = player.buildings.filter(b=>b.type==='ram');
    assert.equal(machines.length, 1);
    assert.equal(machines[0].cells.length, 4);
    assert.equal(player.resources.parts, cost);
}
const replica = restoreMultiplayer(snapshotMultiplayer(workshop));
for (let tick = 0; tick < equipment.buildMs * CONFIG.tickRate / 1000; tick++) {
    stepGame(workshop);
    stepGame(replica);
}
assert.equal(builder.buildings.find(b=>b.type==='ram').progress, 1);
assert.deepEqual(snapshotMultiplayer(replica), snapshotMultiplayer(workshop));
console.log('Independent machine ownership and checkpoint parity after activation: PASS');
