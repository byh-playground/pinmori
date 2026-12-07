import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, relative, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID, randomInt } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { MULTIPLAYER_PROTOCOL, MULTIPLAYER_TICK_MS, MULTIPLAYER_CAPACITY, MULTIPLAYER_LIMITS, SNAPSHOT_MARKER, SNAPSHOT_LIMIT } from '../src/multiplayer-protocol.js';

// No Pinmori simulation import. This process handles only membership, ordered inputs,
// and transient checkpoint forwarding when a new client joins the replicated region.
export async function startMultiplayerRelay({ port=8787, hostname='127.0.0.1', sdkDir=process.env.PINMORI_GAMEKIT_DIR, tickMs=MULTIPLAYER_TICK_MS }={}) {
    if(!sdkDir) throw new Error('PINMORI_GAMEKIT_DIR must point at GameKit dist b198fcc5fa0af5f0f6ca89a89b90fedd3b301f0f');
    const {createRegionInputHost,createRegionInputRelay}=await import(pathToFileURL(resolve(sdkDir,'region-sync.js')).href);
    const root=resolve(import.meta.dirname,'..');
    const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.webp':'image/webp'};
    const server=createServer(async(req,res)=>{
        try {
            const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
            const entry=resolve(root,path==='/'?'index.html':'.'+path), name=relative(root,entry);
            if(name!=='index.html'&&name!=='manifest.webmanifest'&&name!=='sw.js'&& !['src','assets','pwa'].some(d=>name.startsWith(d+sep))) return res.writeHead(404).end();
            res.writeHead(200,{'Content-Type':mime[extname(entry)]||'application/octet-stream'});
            res.end(await readFile(entry));
        }catch{if(!res.headersSent)res.writeHead(404);res.end();}
    });
    const wss=new WebSocketServer({server,path:'/multiplayer',maxPayload:SNAPSHOT_LIMIT,perMessageDeflate:false});
    const peers=new Map();let host=null,relay=null,group=null,transition=null,epoch=0,seed=randomInt(2**31),closed=false;
    const metrics={sealedTicks:0,inputBytes:0,checkpointBytes:0,checkpointTransfers:0,transitions:0};
    const live=id=>peers.get(id)?.hello===true;
    const send=(p,msg)=>{if(p?.socket.readyState===1)p.socket.send(JSON.stringify(msg));};
    const kick=(p,message)=>{if(!p)return;send(p,{type:'error',message});p.socket.close(1008,'multiplayer');};
    function reset(){
        relay?.close();relay=null;host=null;group=null;transition=null;seed=randomInt(2**31);
    }
    function abort(){
        if(!transition)return;
        for(const id of new Set([...transition.target.players,...(group?.players||[])]))send(peers.get(id),{type:'abort'});
        host?.resume();transition=null;
    }
    function startTransition(){
        const active=[...peers.values()].filter(p=>p.hello).map(p=>p.id).sort();
        if(!active.length){reset();return;}
        const old=group?.players||[];
        const survivors=old.filter(live);
        if(group&&!survivors.length){reset();return;}
        const joins=active.filter(id=>!old.includes(id));
        const leaves=old.filter(id=>!live(id));
        if(group&&!joins.length&&!leaves.length)return;
        const target={id:'pinmori-region-1',epoch:++epoch,hostId:'relay',hostKind:'server',players:[...survivors,...joins].sort()};
        const tick=host?host.nextTick+host.limits.inputDelayTicks+1:0;
        host?.stopAt(tick);
        transition={target,tick,joins,leaves,survivors,ready:new Set(),staged:new Set(),phase:host?'boundary':'stage',deadline:Date.now()+30000,donor:null,checkpoint:false};
        if(host)for(const id of survivors)send(peers.get(id),{type:'prepare',tick});
        else stage();
    }
    function stage(){
        const t=transition;t.phase='stage';
        const needsSnapshot=!!group&&t.joins.length>0;
        t.donor=needsSnapshot?t.survivors[0]:null;
        for(const id of t.target.players)send(peers.get(id),{type:'stage',group:t.target,tick:t.tick,seed,joinIds:t.joins,leaveIds:t.leaves,snapshot:needsSnapshot&&t.joins.includes(id)});
        if(t.donor)send(peers.get(t.donor),{type:'snapshot-request',tick:t.tick});
    }
    function commit(){
        const t=transition;relay?.close();
        group=t.target;
        host=createRegionInputHost({group,tick:t.tick,options:MULTIPLAYER_LIMITS});
        relay=createRegionInputRelay({host,onPeerError:(_error,id)=>kick(peers.get(id),'Input transport unavailable')});
        for(const id of group.players){
            const p=peers.get(id);
            relay.attach(id,{
                send(data){if(p.socket.readyState!==1||p.socket.bufferedAmount>1024*1024)return false;p.socket.send(data);return true;},
                subscribe(fn){p.listeners.add(fn);return()=>p.listeners.delete(fn);}
            });
            send(p,{type:'commit',epoch:group.epoch});
        }
        transition=null;metrics.transitions++;
    }
    function pulse(){
        if(closed)return;
        if(transition&&transition.target.players.some(id=>!live(id))){abort();return;}
        if(!transition)startTransition();
        const t=transition;
        if(host&&(!t||host.nextTick<t.tick)){
            relay.publish(host.nextTick+1);metrics.sealedTicks++;
        }
        if(!t)return;
        if(Date.now()>t.deadline){
            const missing=t.phase==='boundary'?t.survivors.filter(id=>!t.ready.has(id)):t.target.players.filter(id=>!t.staged.has(id));
            for(const id of missing)kick(peers.get(id),'Membership synchronization timed out');
            abort();return;
        }
        if(t.phase==='boundary'&&host.nextTick===t.tick&&t.survivors.every(id=>t.ready.has(id)))stage();
        if(t.phase==='stage'&&t.target.players.every(id=>t.staged.has(id)))commit();
    }
    wss.on('connection',socket=>{
        if(peers.size>=MULTIPLAYER_CAPACITY){socket.close(1013,'Region full');return;}
        const p={id:randomUUID(),socket,hello:false,listeners:new Set()};
        peers.set(p.id,p);const handshake=setTimeout(()=>{if(!p.hello)socket.close(1008,'Handshake');},10000);
        socket.on('error',()=>socket.close());
        socket.on('close',()=>{clearTimeout(handshake);peers.delete(p.id);});
        socket.on('message',(data,binary)=>{
            try{
                if(binary){
                    if(!p.hello)return;
                    if(data[0]===SNAPSHOT_MARKER){
                        const t=transition;
                        if(!t||t.phase!=='stage'||t.donor!==p.id||t.checkpoint||data.length>SNAPSHOT_LIMIT)return kick(p,'Unexpected checkpoint');
                        t.checkpoint=true;
                        for(const id of t.joins){const dest=peers.get(id);if(dest?.socket.readyState===1){dest.socket.send(data,{binary:true});metrics.checkpointTransfers++;metrics.checkpointBytes+=data.length;}}
                        return;
                    }
                    if(data.length>1024*1024)return kick(p,'Input packet too large');
                    metrics.inputBytes+=data.length;
                    for(const fn of p.listeners)fn(new Uint8Array(data.buffer,data.byteOffset,data.byteLength));
                    return;
                }
                if(data.length>4096)return kick(p,'Control packet too large');
                const m=JSON.parse(data.toString());
                if(m.type==='hello'&&!p.hello){
                    if(m.version!==MULTIPLAYER_PROTOCOL)return kick(p,'Version mismatch');
                    p.hello=true;clearTimeout(handshake);send(p,{type:'welcome',id:p.id});return;
                }
                if(!p.hello||!transition)return;
                const t=transition;
                if(m.type==='boundary'&&t.phase==='boundary'&&m.tick===t.tick&&t.survivors.includes(p.id))t.ready.add(p.id);
                if(m.type==='staged'&&t.phase==='stage'&&m.epoch===t.target.epoch&&t.target.players.includes(p.id))t.staged.add(p.id);
            }catch(error){kick(p,'Invalid multiplayer packet');}
        });
    });
    const timer=setInterval(()=>{try{pulse();}catch(error){console.error('Relay failure',error);for(const p of peers.values())kick(p,'Region unavailable');reset();}},tickMs);
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,hostname,resolve);});
    return {server,get metrics(){return {...metrics,players:group?.players.length||0,tick:host?.nextTick||0};},async close(){closed=true;clearInterval(timer);relay?.close();for(const p of peers.values())p.socket.terminate();await new Promise(resolve=>wss.close(resolve));await new Promise(resolve=>server.close(resolve));}};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
    const relay=await startMultiplayerRelay({port:Number(process.env.PORT||8787),hostname:process.env.HOST||'127.0.0.1'});
    console.log('Pinmori input relay on port',relay.server.address().port);
}
