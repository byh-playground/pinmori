import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, relative, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { MULTIPLAYER_TICK_MS, SNAPSHOT_LIMIT } from '../src/multiplayer-protocol.js';
import { createMultiplayerRelayCore } from './region-relay-core.mjs';

// Local harness serves unchanged Pages source and the same coordinator as Workers.
export async function startMultiplayerRelay({port=8787,hostname='127.0.0.1',sdkDir=process.env.PINMORI_GAMEKIT_DIR,tickMs=MULTIPLAYER_TICK_MS,seed,onDiagnostics,qaCommandStream,commandMode,commandOptions}={}) {
    if(!sdkDir)throw new Error('PINMORI_GAMEKIT_DIR must point at pinned GameKit dist');
    const sdk=await import(pathToFileURL(resolve(sdkDir,'region-sync.js')).href);
    const core=createMultiplayerRelayCore({sdk,onDiagnostics,qaCommandStream,commandMode,commandOptions,...(seed!==undefined&&{randomSeed:()=>seed>>>0})});
    const root=resolve(import.meta.dirname,'..');
    const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.webp':'image/webp'};
    const server=createServer(async(req,res)=>{
        try{
            const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
            const entry=resolve(root,path==='/'?'index.html':'.'+path),name=relative(root,entry);
            if(name!=='index.html'&&name!=='manifest.webmanifest'&&name!=='sw.js'&&!['src','assets','pwa'].some(d=>name.startsWith(d+sep)))return res.writeHead(404).end();
            const data=await readFile(entry);res.writeHead(200,{'Content-Type':mime[extname(entry)]||'application/octet-stream'});res.end(data);
        }catch{if(!res.headersSent)res.writeHead(404);res.end();}
    });
    const wss=new WebSocketServer({server,path:'/multiplayer',maxPayload:SNAPSHOT_LIMIT,perMessageDeflate:false});
    wss.on('connection',socket=>core.connect(socket));
    const timer=setInterval(()=>{try{core.pulse();}catch(error){console.error('Relay failure',error);core.close();}},tickMs);
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,hostname,resolve);});
    return {server,get metrics(){return core.metrics;},async close(){clearInterval(timer);core.close();for(const p of wss.clients)p.terminate();await new Promise(resolve=>wss.close(resolve));await new Promise(resolve=>server.close(resolve));}};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
    const relay=await startMultiplayerRelay({port:Number(process.env.PORT||8787),hostname:process.env.HOST||'127.0.0.1'});
    console.log('Pinmori input relay on port',relay.server.address().port);
}
