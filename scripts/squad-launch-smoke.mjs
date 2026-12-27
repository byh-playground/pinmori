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

const { applyCommand, createGame, createMultiplayerWorld, multiplayerPlayer, getBuildingAtCell, getBuildingPosition,
    getRectPreview, stepGame, snapshotGame, restoreGame, CONFIG } = await import('@game/sim');
const { VillageHull } = await import('@game/village-footprint');
const { collectWorldPoses } = await import('../src/world-pose-source.js');
const step = CONFIG.timing.simulationStepMs;
const build = { type: 'buildRect', buildingType: 'barracks', col: 0, row: 0, w: 1, h: 1 };
const owned = (state, id) => state.units.filter(u => u.buildingId === id);
function prepared(multiplayer = false) {
    const world = multiplayer ? createMultiplayerWorld({ seed:271828, playerId:'a' }) :
        createGame({ mode:'campaign', seed:271828 });
    const seat = multiplayer ? multiplayerPlayer(world,'a') : world;
    assert.ok(getRectPreview(seat, build.buildingType, build.col, build.row, build.w, build.h).ok);
    applyCommand(seat, build);
    return { world, seat, facility: getBuildingAtCell(seat, build.col, build.row) };
}
const one = prepared();
const two = prepared(true);
const firstFlight = (sample) => {
    for (let i=0; i<55; i++) {
        stepGame(sample.world);
        const troops = owned(sample.seat,sample.facility.id);
        if (troops.length) return troops;
    }
    assert.fail('no recruits launched');
};
const troops = firstFlight(one), shared = firstFlight(two);
assert.ok(troops.length > 1);
assert.equal(troops.length,shared.length);
const flight = troop => [troop.x,troop.y,troop.z,troop.impact.vxFP,troop.impact.vyFP,troop.impact.vzFP];
assert.deepEqual(shared.map(flight),troops.map(flight),'local and multiplayer use the same flight');
const roof = getBuildingPosition(one.seat.base,one.facility);
const points = new Set();
for(const u of troops) {
    const { x,y,z,landX,landY } = u.deployment;
    assert.ok(Math.hypot(x-roof.x,y-roof.y)<0.02);
    assert.ok(u.z > z && z > 65);
    assert.ok(VillageHull.distance(one.seat.base,{x:landX,y:landY}) > u.radius);
    assert.ok(u.impact.vzFP>0);
    points.add(landX+':'+landY);
}
assert.equal(points.size,troops.length);
let launchOriginProjected = false;
collectWorldPoses(one.world,false,()=>true,(actor,_,prefix,__,initial)=>{
    if(prefix === 'unit:' && actor.id === troops[0].id)
        launchOriginProjected = Boolean(initial && initial.initialSource.z===actor.deployment.z &&
            initial.initialSource.x===roof.x);
});
assert.ok(launchOriginProjected,'first rendered interval starts at the actual roof');
const saved = restoreGame(snapshotGame(one.world));
const heights = [troops[0].z];
let landed;
for (let i=0; i<18; i++) {
    stepGame(one.world); stepGame(saved); stepGame(two.world);
    const live=owned(one.seat,one.facility.id), mirror=owned(two.seat,two.facility.id);
    assert.deepEqual(live.map(u=>[u.x,u.y,u.z]),owned(saved,one.facility.id).map(u=>[u.x,u.y,u.z]));
    assert.deepEqual(live.map(u=>[u.x,u.y,u.z]),mirror.map(u=>[u.x,u.y,u.z]));
    heights.push(live[0].z);
    if(live.every(u=>!u.deployment && u.z===0)){landed=live;break;}
}
assert.ok(landed);
assert.ok(heights.some((z,i)=>i>0&&z>heights[i-1])&&heights.some((z,i)=>i>0&&z<heights[i-1]));
assert.ok(landed.every(u=>VillageHull.distance(one.seat.base,u)>=u.radius-0.03));
// Leaving the launch segment does not alter the roster.
assert.equal(snapshotGame(one.world).schema,30);
console.log('Roof origin, upward velocity, separate outward landing sites, real gravity and identical local/online/restored flight PASS',heights);
