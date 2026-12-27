import assert from 'node:assert/strict';
import './lib/game-imports.mjs';
const {createMultiplayerWorld,multiplayerPlayer,stepGame,getWorldPortals,
    snapshotMultiplayer,restoreMultiplayer} = await import('@game/sim');
const {ReplayEnvelope} = await import('../src/expedition-replay.js');
const {acceptsExpeditionCommand} = await import('../src/multiplayer-protocol.js');
const {BoardPopulation, CampaignBoards} = await import('../src/board-runtime.js');
const playerId = 'tail';
const world = createMultiplayerWorld({seed:1,playerId});
const v = multiplayerPlayer(world,playerId);
function place({x,y}) {
    for(const u of v.units.filter(u=>u.villageId===v.id)){
        u.x += x-v.base.x;
        u.y += y-v.base.y;
    }
    Object.assign(v.base,{x,y});
}
for(const to of [1,3]){
    place(getWorldPortals(v).find(p=>p.to===to));
    stepGame(world,[{type:'portal',to,playerId}]);
    assert.equal(v.boardId,to);
}
const boss = BoardPopulation.units(CampaignBoards.record(v)).find(u=>u.chain);
assert(boss);
place({x:boss.x-307,y:boss.y-307});
stepGame(world,[{type:'recall',playerId}]);
assert(v.units.includes(boss));
const tail = boss.chain.at(-1);
const input = {type:'attack',x:tail.x,y:tail.y,targetId:boss.id,targetPart:6,playerId};
assert(acceptsExpeditionCommand(input));
assert(!acceptsExpeditionCommand({...input,targetPart:7}));
assert.deepEqual(ReplayEnvelope.command(input,playerId),input);
stepGame(world,[input]);
assert.equal(v.order.targetPart,6);
const restored = restoreMultiplayer(snapshotMultiplayer(world));
assert.equal(multiplayerPlayer(restored,playerId).order.targetPart,6);
for(let i=0;i<25;i++){
    stepGame(world);stepGame(restored);
    const twin=multiplayerPlayer(restored,playerId).units.find(u=>u.id===boss.id);
    assert.deepEqual(twin.chain,boss.chain);
}
console.log('Linked body: shared aim, checkpoint, replay command and 25 ticks PASS');
