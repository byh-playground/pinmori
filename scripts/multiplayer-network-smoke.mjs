import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root=resolve(import.meta.dirname,'..'),sdk=process.env.PINMORI_GAMEKIT_DIR||resolve(root,'.qa-gamekit');
registerHooks({resolve(spec,context,next){
    if(spec.startsWith('@game/'))return{url:pathToFileURL(resolve(root,'src',spec.slice(6)+'.js')).href,shortCircuit:true};
    if(spec.startsWith('@gamekit/'))return{url:pathToFileURL(resolve(sdk,spec.slice(9)+'.js')).href,shortCircuit:true};
    return next(spec,context);
}});
const {startMultiplayerRelay}=await import('../server/multiplayer-relay.mjs');
const {MultiplayerSession}=await import('../src/multiplayer-net.js');
const {snapshotMultiplayer}=await import('../src/sim.js');
const external=process.env.PINMORI_RELAY_URL;
const relay=external?null:await startMultiplayerRelay({port:0,sdkDir:sdk,tickMs:100,seed:271828});
const url=external||'ws://127.0.0.1:'+relay.server.address().port+'/multiplayer';
async function metrics(){
    if(relay)return relay.metrics;
    const health=new URL(url);health.protocol=health.protocol==='wss:'?'https:':'http:';health.pathname='/health';
    const response=await fetch(health);
    if(!response.ok)throw new Error('Relay health '+response.status);
    return response.json();
}
const clients=[],errors=[],statuses=new Map();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function connect(){
    const history=[];
    const c=new MultiplayerSession({url,onError:e=>errors.push(e.message),onStatus:value=>history.push(value)});
    clients.push(c);statuses.set(c,history);return c;
}
async function until(test,message,timeout=30000){
    const end=Date.now()+timeout;
    while(Date.now()<end){
        for(const c of clients)c.advance(8);
        if(errors.length)throw new Error(errors.join('; '));
        if(test())return;
        await sleep(10);
    }
    throw new Error(message);
}
try {
    const a=connect();await until(()=>a.connected&&a.world.tick>=4,'First admission');
    const b=connect();await until(()=>b.connected&&a.world.multiplayer.players.length===2&&a.world.tick===b.world.tick,'Late admission');
    assert.deepEqual(snapshotMultiplayer(a.world),snapshotMultiplayer(b.world));
    // A late join receives the whole rectangle and its owner in one checkpoint.
    const socket = (col, row = 0) => ({type:'buildRect',buildingType:'socket',col,row,w:1,h:1});
    const hasFacility = (client, type) => client.player.buildings.some(hall => hall.type === type);
    assert.equal(b.command({ ...socket(0), buildingType:'orbit' }), false);
    assert.equal(b.command({ ...socket(0), type:'unknown' }), false);
    assert.equal(b.command({ ...socket(0), buildingType:'ram' }), false);
    assert.ok(b.command({ ...socket(0), buildingType:'orbit', w:2 }));
    // A correctly formed but unearned recipe must be rejected by the
    // authoritative simulation, leaving the same cells free for a legal pair.
    assert.ok(b.command({ ...socket(0), buildingType:'range', w:2 }));
    await until(()=>hasFacility(b,'range')&&a.world.tick===b.world.tick,'Two-cell shooting range');
    assert.equal(hasFacility(b,'orbit'),false);
    assert.equal(hasFacility(a,'range'),false);
    const range = b.player.buildings.find(hall=>hall.type==='range');
    const mountId = range.id;
    assert.equal(range.invested.parts,125);
    const c=connect();await until(()=>c.connected&&a.world.multiplayer.players.length===3&&clients.every(x=>x.world.tick===a.world.tick),'Third admission');
    assert.equal((await metrics()).checkpointTransfers,2);
    const build={type:'buildRect',buildingType:'range',col:4,row:1,w:1,h:2};
    const hasRange=client=>client.player.buildings.some(x=>x.type==='range');
    // The shooting range leaves just 25 parts. The new entrant can
    // afford a barracks and adjacent diode without a nearby deposit.
    assert.ok(c.command({ ...socket(4,1), buildingType:'barracks' }));
    assert.ok(c.command(socket(4,2)));
    await until(()=>clients.every(x=>x.world.tick===a.world.tick&&x.world.multiplayer.players.length===3)&&
        c.player.buildings.filter(h=>h.type==='barracks').length===2&&hasFacility(c,'socket'),'Barracks and socket commands');
    assert.equal(b.player.buildings.find(hall=>hall.type==='range').id,mountId);
    assert.equal(hasRange(c),false);
    assert.equal(hasFacility(a,'socket') || hasFacility(b,'socket'),false);
    const diode = c.player.buildings.find(hall=>hall.type==='socket');
    assert.notEqual(diode.id,mountId);
    assert.equal(diode.invested.parts,50);
    assert.equal(diode.cells.length,1);
    for(const x of [b,c])assert.deepEqual(snapshotMultiplayer(a.world),snapshotMultiplayer(x.world));
    const checkpoints=(await metrics()).checkpointTransfers,target=a.world.tick+8;
    await until(()=>a.world.tick>=target,'Continued input-only play');
    assert.equal((await metrics()).checkpointTransfers,checkpoints,'No routine state synchronization');
    const before=await metrics(),worlds=[a.world,b.world],marks=[a,b].map(x=>statuses.get(x).length);
    c.close();
    let commandTick=-1;
    await until(()=>{
        if(a.world.multiplayer.players.length===2&&a.world.tick===b.world.tick&&hasRange(a))return true;
        assert.equal(a.transitioning,false,'Survivor stays playable during departure');
        if(commandTick!==a.world.tick){
            commandTick=a.world.tick;
            assert.ok(a.command(build),'Survivor can submit input during departure');
        }
        return false;
    },'Departure with ongoing input');
    const after=await metrics();
    assert.equal(after.checkpointTransfers,checkpoints,'Departure needs no network snapshot');
    assert.equal(after.transitions,before.transitions,'Ordinary departure needs no region transition');
    assert.equal(after.liveLeaves,before.liveLeaves+1,'Exactly one confirmed departure');
    for(const [i,x] of [a,b].entries()){
        assert.equal(x.world,worlds[i],'Survivors keep the same running world');
        assert.ok(!statuses.get(x).slice(marks[i]).includes('synchronizing'));
    }
    assert.deepEqual(snapshotMultiplayer(a.world),snapshotMultiplayer(b.world));
    console.log('Real WebSocket input-only play, late join, no-snapshot departure: PASS',await metrics());
}finally{for(const c of clients)c.close();await relay?.close();}
