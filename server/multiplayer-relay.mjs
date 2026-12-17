import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, relative, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { MULTIPLAYER_TICK_MS, SNAPSHOT_LIMIT } from '../src/multiplayer-protocol.js';
import { createMultiplayerRelayCore } from './region-relay-core.mjs';
import { readMultiplayerHealth } from './multiplayer-health.mjs';

// Local harness serves unchanged Pages source and the same coordinator as Workers.
export async function startMultiplayerRelay({port=8787,hostname='127.0.0.1',sdkDir=process.env.PINMORI_GAMEKIT_DIR,tickMs=MULTIPLAYER_TICK_MS,seed,onDiagnostics,qaCommandStream,commandMode,commandOptions}={}) {
    if(!sdkDir)throw new Error('PINMORI_GAMEKIT_DIR must point at pinned GameKit dist');
    const sdk=await import(pathToFileURL(resolve(sdkDir,'region-sync.js')).href);
    const {parseGuestProfile}=await import(pathToFileURL(resolve(sdkDir,'transport.js')).href);
    const {createRelayRuntime,createStarRelayClock}=await import(pathToFileURL(resolve(sdkDir,'game-server.js')).href);
    const clock=createStarRelayClock({tickRate:1000/tickMs});
    const runtime=createRelayRuntime({
        createCore:()=>createMultiplayerRelayCore({clock,sdk,parseGuestProfile,onDiagnostics,qaCommandStream,commandMode,commandOptions,...(seed!==undefined&&{randomSeed:()=>seed>>>0})}),
        tickMs:clock.tickMs,schedule:clock.schedule,cancel:clock.cancel,onError:error=>console.error('Relay failure',error),
    });
    const root=resolve(import.meta.dirname,'..');
    const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.webp':'image/webp'};
    const server=createServer(async(req,res)=>{
        try{
            const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
            if(path==='/health'&&req.method==='GET'){
                let body;
                try{body=readMultiplayerHealth(runtime.inspect(),process.env);}
                catch{body={available:false};}
                res.writeHead(body.available?200:503,{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});
                return res.end(JSON.stringify(body));
            }
            const entry=resolve(root,path==='/'?'index.html':'.'+path),name=relative(root,entry);
            if(name!=='index.html'&&name!=='manifest.webmanifest'&&name!=='sw.js'&&!['src','assets','pwa'].some(d=>name.startsWith(d+sep)))return res.writeHead(404).end();
            const data=await readFile(entry);res.writeHead(200,{'Content-Type':mime[extname(entry)]||'application/octet-stream'});res.end(data);
        }catch{if(!res.headersSent)res.writeHead(404);res.end();}
    });
    const wss=new WebSocketServer({server,path:'/multiplayer',maxPayload:SNAPSHOT_LIMIT,perMessageDeflate:false});
    wss.on('connection',socket=>{
        try{
            if(!readMultiplayerHealth(runtime.inspect(),process.env).available){
                socket.close(1013,'Relay unavailable');return;
            }
            runtime.connect(socket);
        }catch{socket.close(1011,'Relay unavailable');}
    });
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,hostname,resolve);});
    return {server,get metrics(){return runtime.inspect().metrics;},async close(){runtime.close();for(const p of wss.clients)p.terminate();await new Promise(resolve=>wss.close(resolve));await new Promise(resolve=>server.close(resolve));}};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
    const relay=await startMultiplayerRelay({port:Number(process.env.PORT||8787),hostname:process.env.HOST||'127.0.0.1'});
    console.log('Pinmori input relay on port',relay.server.address().port);
}
