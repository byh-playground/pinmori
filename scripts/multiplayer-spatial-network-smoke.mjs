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
const {multiplayerPlayer,snapshotMultiplayer}=await import('../src/sim.js');
const relay=await startMultiplayerRelay({port:0,sdkDir:sdk,tickMs:100,seed:271828});
const url='ws://127.0.0.1:'+relay.server.address().port+'/multiplayer';
const clients=[],errors=[];
let fixture=false;
function relocate(world,id,x,y){
    const p=multiplayerPlayer(world,id),dx=x-p.base.x,dy=y-p.base.y;
    p.base.x=x;p.base.y=y;p.base.target=null;p.base.route=null;p.base.moving=false;p.order={type:'follow',x,y,targetId:null};
    for(const u of p.units.filter(u=>u.villageId===p.id)){u.x+=dx;u.y+=dy;u.homeX=u.x;u.homeY=u.y;u.targetId=null;u.nodeId=null;}
}
function connect(nickname){
    let placed=false,approached=false;
    const c=new MultiplayerSession({url,profile:{nickname,displayId:'K2M9'},onError:e=>errors.push(e.message),onWorld:api=>{
        // Explicit topology fixture, applied identically by every replica at commit.
        // Movement/build commands themselves still use the actual input stream.
        if(api.world.multiplayer.players.length===2&&!placed){
            placed=true;const ids=api.world.multiplayer.players.map(p=>p.id).sort();
            relocate(api.world,ids[0],3500,3500);relocate(api.world,ids[1],35500,35500);
        }
    }});clients.push(c);return c;
}
async function until(test,message,timeout=40000){
    const end=Date.now()+timeout;
    while(Date.now()<end){
        for(const c of clients)c.advance(8);
        if(errors.length)throw new Error(errors.join('; '));
        if(test())return;
        await new Promise(r=>setTimeout(r,10));
    }
    throw new Error(message+' '+JSON.stringify(relay.metrics));
}
try{
    // Start together so the identical relocation fixture is installed in both
    // initial replicas. Warm admission has its own independent verification.
    const a=connect('말랑한 수달'),b=connect('날쌘 여우');
    await until(()=>a.connected&&b.connected&&relay.metrics.groups===2&&a.group.id!==b.group.id&&!a.transitioning&&!b.transitioning,'Spatial split');
    assert.equal(a.profileForPlayer(b.id),undefined);
    assert.equal(b.profileForPlayer(a.id),undefined);
    const count=relay.metrics.checkpointTransfers;
    assert.equal(a.world.multiplayer.players.length,1);assert.equal(b.world.multiplayer.players.length,1);
    const hasRange=client=>client.player.buildings.some(x=>x.type==='range');
    assert.ok(a.command({type:'buildRect',buildingType:'range',col:4,row:1,w:1,h:2}));
    const target=a.world.tick+6;
    await until(()=>hasRange(a)&&a.world.tick>=target&&b.world.tick>=target,'Independent input');
    assert.equal(hasRange(b),false);assert.equal(relay.metrics.checkpointTransfers,count,'Split and steady play do not transfer checkpoints');
    console.log('Network automatic split and independent input-only play: PASS',relay.metrics);
    // Reapproach fixture: move the high-coordinate player into the other region.
    const moving=a.player.base.x>b.player.base.x?a:b,other=moving===a?b:a;
    relocate(moving.world,moving.id,other.player.base.x+1800,other.player.base.y);
    await until(()=>relay.metrics.merges>=1&&a.group.id===b.group.id&&!a.transitioning&&!b.transitioning&&a.world.tick===b.world.tick,'Spatial merge');
    assert.deepEqual(snapshotMultiplayer(a.world),snapshotMultiplayer(b.world));
    assert.deepEqual(a.profileForPlayer(b.id),{nickname:'날쌘 여우',tag:'#K2M9'});
    assert.deepEqual(b.profileForPlayer(a.id),{nickname:'말랑한 수달',tag:'#K2M9'});
    assert.ok(hasRange(a));assert.equal(hasRange(b),false);
    assert.ok(relay.metrics.checkpointTransfers>count);
    console.log('Network automatic merge with preserved player state: PASS',relay.metrics);
}finally{for(const c of clients)c.close();await relay.close();}
