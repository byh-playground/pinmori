import { DurableObject } from 'cloudflare:workers';
import * as sdk from '../../.qa-gamekit/region-sync.js';
import { createMultiplayerRelayCore } from '../region-relay-core.mjs';
import { MULTIPLAYER_TICK_MS, MULTIPLAYER_PROTOCOL } from '../../src/multiplayer-protocol.js';

function createCore(env) {
    const mode=env.PINMORI_COMMAND_MODE;
    return createMultiplayerRelayCore({
        sdk,
        qaCommandStream:mode!=='off',
        commandMode:mode==='immediate'?'immediate':'adaptive',
        onDiagnostics:record=>console.log(record),
    });
}

export class PinmoriRoom extends DurableObject {
    constructor(ctx,env) {
        super(ctx,env);
        this.env=env;
        this.core=createCore(env);
        this.timer=null;
    }
    start() {
        if(this.timer!==null)return;
        this.timer=setInterval(()=>{
            try{this.core.pulse();}
            catch(error){console.error('Pinmori relay',error);this.core.close();this.core=createCore(this.env);}
            if(!this.core.size){clearInterval(this.timer);this.timer=null;}
        },MULTIPLAYER_TICK_MS);
    }
    async fetch(request) {
        const url=new URL(request.url);
        if(url.pathname==='/health'){
            const {dispatch:_dispatch,...metrics}=this.core.metrics;
            return Response.json({protocol:MULTIPLAYER_PROTOCOL,...metrics});
        }
        if(url.pathname!=='/multiplayer')return new Response('Not found',{status:404});
        if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response('WebSocket required',{status:426});
        const [client,server]=Object.values(new WebSocketPair());
        server.accept();
        this.core.connect(server);
        this.start();
        return new Response(null,{status:101,webSocket:client});
    }
}
export default {
    fetch(request,env) {
        const path=new URL(request.url).pathname;
        if(path!=='/multiplayer'&&path!=='/health')return new Response('Not found',{status:404});
        return env.PINMORI_ROOM.get(env.PINMORI_ROOM.idFromName('public-world')).fetch(request);
    }
};
