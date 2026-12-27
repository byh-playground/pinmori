import assert from 'node:assert/strict';
import './lib/game-imports.mjs';
import { openingJump } from './lib/opening-jump.mjs';

const { createGame, createMultiplayerWorld, multiplayerPlayer, stepGame, getRectPreview,
    restoreGame, snapshotGame, restoreMultiplayer, snapshotMultiplayer, CONFIG } = await import('../src/sim.js');
const { CHALLENGES, ChallengeLedger } = await import('../src/challenges.js');
const { rectangleSizes, FacilityRecipe } = await import('../src/rect-build.js');
const playerId='test';
const seed=271828;
const solo=createGame({seed});
const shared=createMultiplayerWorld({seed,playerId});
const seat=multiplayerPlayer(shared,playerId);
const unlocked = v=>rectangleSizes.flatMap(([w,h])=>FacilityRecipe.types(w,h)).filter(t=>ChallengeLedger.unlocked(v,t));
assert.equal(Object.keys(CHALLENGES).length,26);
for (const v of [solo, seat]) {
    assert.deepEqual(unlocked(v), ['barracks','socket','range','generator','radar']);
    assert.equal(getRectPreview(v,'ram',0,0,2,2).code,'locked');
    assert.equal(v.resources.parts,150);
}
function step(command) {
    stepGame(solo, command ? [command] : []);
    stepGame(shared,command ? [{...command,playerId}] : []);
    assert.deepEqual(solo.stats.challenges,seat.stats.challenges);
}
for (let i = 0; i < 160 && !ChallengeLedger.unlocked(solo, 'ram'); i++) step(openingJump(solo));
for(let i=0;i<30 && solo.base.jump;i++) step();
assert(ChallengeLedger.unlocked(solo,'ram'));
assert.equal(solo.stats.challenges.progress.flip,4);
for(const v of [solo,seat]){
    const q=getRectPreview(v,'ram',0,0,2,2);
    assert.equal(q.code,'parts');
    assert.equal(q.cost.parts,CONFIG.buildings.ram.cost.parts);
    assert.equal(q.cost.parts,800);
}
assert.equal(shared.events.filter(e=>e.type==='challenge'&&e.villageId===seat.id).length,1);
assert(ChallengeLedger.unlocked(restoreGame(snapshotGame(solo)),'ram'));
assert(ChallengeLedger.unlocked(multiplayerPlayer(restoreMultiplayer(snapshotMultiplayer(shared)),playerId),'ram'));
console.log('Solo and shared: same opening, jump, progress, original price and checkpoint restore PASS');


// A real starting wallet and worker deliveries fund this layout. The third
// diode starts out separated, then closes the circuit with a free relocation.
const grid = createGame({seed});
const build = (buildingType,col,row,w=1,h=1) => {
    const cost = CONFIG.buildings[buildingType].cost.parts;
    while (grid.resources.parts < cost && grid.tick < 600) stepGame(grid);
    const quote = getRectPreview(grid,buildingType,col,row,w,h);
    assert(quote.ok,quote.code);
    stepGame(grid,[{type:'buildRect',buildingType,col,row,w,h}]);
    return grid.buildings.at(-1);
};
build('generator',0,0,1,3);
build('socket',1,0);
build('socket',1,1);
const third=build('socket',5,3);
for(let i=0;i<45;i++) stepGame(grid);
assert.equal(grid.stats.challenges.progress.coilTurret,2);
assert(!ChallengeLedger.unlocked(grid,'coilTurret'));
stepGame(grid,[{type:'moveFacility',buildingId:third.id,col:1,row:2}]);
assert(ChallengeLedger.unlocked(grid,'coilTurret'));
assert(ChallengeLedger.unlocked(restoreGame(snapshotGame(grid)),'coilTurret'));
console.log('Power fortress: 2 links insufficient, 3rd via move, checkpoint PASS');
