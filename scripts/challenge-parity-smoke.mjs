import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname,'..');
registerHooks({
    resolve(spec, context, next) {
        if (!spec.startsWith('@game/') && !spec.startsWith('@gamekit/')) return next(spec,context);
        const folder = spec.startsWith('@game/') ? 'src' : '.qa-gamekit';
        return {url:pathToFileURL(resolve(root,folder,spec.split('/')[1]+'.js')).href, shortCircuit:true};
    },
});

const { createGame, createMultiplayerWorld, multiplayerPlayer, stepGame, getRectPreview,
    restoreGame, snapshotGame, restoreMultiplayer, snapshotMultiplayer, CONFIG } = await import('../src/sim.js');
const { CHALLENGES, isUnlocked } = await import('../src/challenges.js');
const { rectangleTypes, rectangleSizes } = await import('../src/rect-build.js');
const playerId='test';
const seed=271828;
const solo=createGame({seed});
const shared=createMultiplayerWorld({seed,playerId});
const seat=multiplayerPlayer(shared,playerId);
const unlocked = v=>rectangleSizes.flatMap(([w,h])=>rectangleTypes(w,h)).filter(t=>isUnlocked(v,t));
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
for(let i=0;i<3;i++) step();
const distance=u=>Math.hypot(solo.base.x-u.x,solo.base.y-u.y);
const target=solo.units.filter(u=>u.spawnOrigin).sort((a,b)=>distance(a)-distance(b))[1];
step({type:'village-jump-aim',x:target.x,y:target.y});
for(let i=1;i<15;i++) step();
step({type:'village-jump',heldMs:1500});
for(let i=0;i<30 && solo.base.jump;i++) step();
assert(isUnlocked(solo,'ram'));
assert.equal(solo.stats.challenges.progress.flip,3);
for(const v of [solo,seat]){
    const q=getRectPreview(v,'ram',0,0,2,2);
    assert.equal(q.code,'parts');
    assert.equal(q.cost.parts,CONFIG.buildings.ram.cost.parts);
    assert.equal(q.cost.parts,800);
}
assert.equal(shared.events.filter(e=>e.type==='challenge'&&e.villageId===seat.id).length,1);
assert(isUnlocked(restoreGame(snapshotGame(solo)),'ram'));
assert(isUnlocked(multiplayerPlayer(restoreMultiplayer(snapshotMultiplayer(shared)),playerId),'ram'));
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
assert(!isUnlocked(grid,'coilTurret'));
stepGame(grid,[{type:'moveFacility',buildingId:third.id,col:1,row:2}]);
assert(isUnlocked(grid,'coilTurret'));
assert(isUnlocked(restoreGame(snapshotGame(grid)),'coilTurret'));
console.log('Power fortress: 2 links insufficient, 3rd via move, checkpoint PASS');
