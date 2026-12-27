import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, relative, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { MULTIPLAYER_TICK_MS, SNAPSHOT_LIMIT } from '../src/multiplayer-protocol.js';
import { MultiplayerRelayCore } from './region-relay-core.mjs';
import { RelayDeployment } from './multiplayer-health.mjs';

// Local harness serves unchanged Pages source and the same coordinator as Workers.
// Own the actual runtime, HTTP server, WebSocket listener and their shutdown lifecycle.
export class LocalMultiplayerRelay {
    static #root = resolve(import.meta.dirname,'..');
    static #mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.webp':'image/webp'};
    #runtime;
    #server;
    #wss;
    constructor(runtime) {
        this.#runtime = runtime;
        this.#server = createServer((req,res) => this.#respond(req,res));
        this.#wss = new WebSocketServer({server:this.#server,path:'/multiplayer',maxPayload:SNAPSHOT_LIMIT,perMessageDeflate:false});
        this.#wss.on('connection',socket => this.#connect(socket));
        // Legacy harness callers could pass close as a detached cleanup callback.
        this.close = this.close.bind(this);
    }

    static async start({port=8787,hostname='127.0.0.1',sdkDir=process.env.PINMORI_GAMEKIT_DIR,tickMs=MULTIPLAYER_TICK_MS,seed,onDiagnostics,qaCommandStream,commandMode,commandOptions}={}) {
        if(!sdkDir)throw new Error('PINMORI_GAMEKIT_DIR must point at pinned GameKit dist');
        const sdk=await import(pathToFileURL(resolve(sdkDir,'region-sync.js')).href);
        const {parseGuestProfile}=await import(pathToFileURL(resolve(sdkDir,'transport.js')).href);
        const {createRelayRuntime,createStarRelayClock}=await import(pathToFileURL(resolve(sdkDir,'game-server.js')).href);
        const clock=createStarRelayClock({tickRate:1000/tickMs});
        const runtime=createRelayRuntime({
            createCore:()=>new MultiplayerRelayCore({clock,sdk,parseGuestProfile,onDiagnostics,qaCommandStream,commandMode,commandOptions,...(seed!==undefined&&{randomSeed:()=>seed>>>0})}),
            tickMs:clock.tickMs,schedule:clock.schedule,cancel:clock.cancel,onError:error=>console.error('Relay failure',error),
        });
        const relay=new LocalMultiplayerRelay(runtime);
        await relay.#listen(port,hostname);
        return relay;
    }

    async #respond(req,res) {
        try{
            const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
            if(path==='/health'&&req.method==='GET'){
                let body;
                try{body=RelayDeployment.health(this.#runtime.inspect(),process.env);}
                catch{body={available:false};}
                res.writeHead(body.available?200:503,{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});
                return res.end(JSON.stringify(body));
            }
            const root=LocalMultiplayerRelay.#root;
            const entry=resolve(root,path==='/'?'index.html':'.'+path),name=relative(root,entry);
            if(name!=='index.html'&&name!=='manifest.webmanifest'&&name!=='sw.js'&&!['src','assets','pwa'].some(d=>name.startsWith(d+sep)))return res.writeHead(404).end();
            const data=await readFile(entry);res.writeHead(200,{'Content-Type':LocalMultiplayerRelay.#mime[extname(entry)]||'application/octet-stream'});res.end(data);
        }catch{if(!res.headersSent)res.writeHead(404);res.end();}
    }
    #connect(socket) {
        try{
            if(!RelayDeployment.health(this.#runtime.inspect(),process.env).available){
                socket.close(1013,'Relay unavailable');return;
            }
            this.#runtime.connect(socket);
        }catch{socket.close(1011,'Relay unavailable');}
    }
    #listen(port,hostname) {
        return new Promise((resolve,reject)=>{this.#server.once('error',reject);this.#server.listen(port,hostname,resolve);});
    }
    get server() { return this.#server; }
    get metrics() { return this.#runtime.inspect().metrics; }
    async close() {
        this.#runtime.close();
        for(const p of this.#wss.clients)p.terminate();
        await new Promise(resolve=>this.#wss.close(resolve));
        await new Promise(resolve=>this.#server.close(resolve));
    }
}
// Existing public local harness entry; real result is now its lifecycle owner.
export const startMultiplayerRelay = LocalMultiplayerRelay.start;
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
    const relay=await startMultiplayerRelay({port:Number(process.env.PORT||8787),hostname:process.env.HOST||'127.0.0.1'});
    console.log('Pinmori input relay on port',relay.server.address().port);
}
