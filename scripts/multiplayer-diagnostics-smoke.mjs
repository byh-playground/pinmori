import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root=resolve(import.meta.dirname,'..'),sdk=resolve(root,'.qa-gamekit');
registerHooks({resolve(spec,ctx,next){
    if(spec.startsWith('@game/'))return {url:pathToFileURL(resolve(root,'src',spec.slice(6)+'.js')).href,shortCircuit:true};
    if(spec.startsWith('@gamekit/'))return {url:pathToFileURL(resolve(sdk,spec.slice(9)+'.js')).href,shortCircuit:true};
    return next(spec,ctx);
}});
const {MultiplayerSession}=await import('../src/multiplayer-net.js');
const {startMultiplayerRelay}=await import('../server/multiplayer-relay.mjs');
const external=process.env.PINMORI_RELAY_URL;
const windows=[], errors=[], clients=[];
const relay=external?null:await startMultiplayerRelay({port:0,sdkDir:sdk,seed:271828,onDiagnostics: row=>windows.push(row)});
const url=external??('ws://127.0.0.1:'+relay.server.address().port+'/multiplayer');
const count=Number(process.env.PINMORI_QA_PLAYERS??(external?3:8));
let legacyPongs=0;
class OldHello extends WebSocket {
    constructor(...args){
        super(...args);
        this.addEventListener('message',e=>{
            if(typeof e.data==='string'&&JSON.parse(e.data).type==='net-pong')legacyPongs++;
        });
    }
    send(data){
        if(typeof data==='string'){
            const m=JSON.parse(data);
            if(m.type==='hello'){delete m.netDiagnostics;data=JSON.stringify(m);}
        }
        return super.send(data);
    }
}
async function until(match,label,skip=null) {
    const deadline=Date.now()+35000;
    while(Date.now()<deadline){
        for(const client of clients)if(client!==skip)client.advance();
        if(errors.length)throw new Error(errors.join('; '));
        if(match())return;
        await new Promise(r=>setTimeout(r,15));
    }
    throw new Error(label);
}
try {
    for(let i=0;i<count;i++){
        const client=new MultiplayerSession({url,WebSocketClass:i===0?OldHello:WebSocket,onError:e=>errors.push(e.message)});
        clients.push(client);
        await until(()=>clients.every(c=>c.connected&&!c.transitioning&&c.group.players.length===clients.length),'admission '+(i+1));
    }
    const b=clients.at(-1);
    const tick=b.world.tick;
    assert(b.player.id!==0);
    assert(b.command({type:'move',x:-1,y:-1}));
    await until(()=>b.diagnostics().recentInputs.at(-1)?.confirmedTick!=null,'receive with local advance held',b);
    assert.equal(b.world.tick,tick);
    assert.equal(b.diagnostics().recentInputs.at(-1).appliedTick,undefined);
    await until(()=>b.diagnostics().recentInputs.at(-1)?.moveOutcome==='target-blocked','blocked move reason');
    const trace=b.diagnostics().recentInputs.at(-1);
    assert.equal(trace.confirmedTick,trace.appliedTick);
    assert(trace.appliedMs>=trace.confirmedMs);
    assert(b.command({type:'move',x:b.player.base.x+180,y:b.player.base.y+60}));
    await until(()=>b.diagnostics().recentInputs.at(-1)?.moveOutcome==='moved','unobstructed move reason');
    await until(()=>b.diagnostics().rtt.samples>=2,'roundtrip ping/pong');
    assert.equal(legacyPongs,0);
    assert.equal(clients[0].diagnostics().rtt.samples,0);
    const d=b.diagnostics();
    assert(d.appliedThrough<=d.sealedThrough);
    if(relay){
        await until(()=>windows.some(w=>w.peers.some(p=>p.peerId===b.id&&p.client?.move?.outcome==='moved'&&p.client?.rttMs!==null)),'server diagnostic RTT and outcome');
        const rows=windows.flatMap(w=>w.peers).filter(p=>p.peerId===b.id);
        assert(rows.some(p=>p.accepted>=2&&p.sealed>=2&&p.sentBatches>0&&p.recent.some(e=>e.tick===trace.confirmedTick&&e.sequence===trace.sequence)));
        assert(!JSON.stringify(windows).includes('resumeKey'));
        assert(!JSON.stringify(windows).includes('payload'));
    }
    console.log(JSON.stringify({ players:count, legacyPongs, trace, moved:d.recentInputs.at(-1), rtt:d.rtt, peerId:b.id }));
}finally{
    for(const client of clients)client.close();
    await relay?.close();
}
