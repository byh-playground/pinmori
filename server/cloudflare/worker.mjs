import { DurableObject } from 'cloudflare:workers';
import { createCloudflareRelayAdapter } from '../../.qa-gamekit/game-server-cloudflare.js';
import { createChannelDirectory, createStarRelayClock } from '../../.qa-gamekit/game-server.js';
import * as sdk from '../../.qa-gamekit/region-sync.js';
import { parseGuestProfile } from '../../.qa-gamekit/transport.js';
import { createMultiplayerRelayCore } from '../region-relay-core.mjs';
import { readMultiplayerHealth } from '../multiplayer-health.mjs';
import { MULTIPLAYER_PROTOCOL, PINMORI_NETWORK_SETTINGS } from '../../src/multiplayer-protocol.js';

const socketAdmissions=new WeakMap();
const channelHeader='x-pinmori-channel',ticketHeader='x-pinmori-ticket',resumeHeader='x-pinmori-recovery';
const reservationRpcMs=1500;
const locationHint=env=>env.PINMORI_ROOM_LOCATION_HINT||'apac-ne';
const roomName=env=>(env.PINMORI_ROOM_NAME||'public-world-apac-ne-v1')+':'+MULTIPLAYER_PROTOCOL;
const channelName=(env,index)=>index===0?roomName(env):roomName(env)+':channel:'+String(index+1);
const enabled=env=>env.PINMORI_MULTIPLAYER_ENABLED!=='0';
function channelCount(env){
    const value=Number(env.PINMORI_MAX_CHANNELS??2);
    return Number.isInteger(value)&&value>=1&&value<=16?value:2;
}
function roomStub(env,name){
    const ns=env.PINMORI_ROOM;
    return ns.get(ns.idFromName(name),{locationHint:locationHint(env)});
}

const clock = createStarRelayClock(PINMORI_NETWORK_SETTINGS);
const relay=createCloudflareRelayAdapter({
    durableObjectBase:DurableObject,
    binding:'PINMORI_ROOM',
    tickMs:clock.tickMs,
    schedule:clock.schedule,
    cancel:clock.cancel,
    selectRoom:(_request,env)=>({name:roomName(env),locationHint:locationHint(env)}),
    createCore:env=>createMultiplayerRelayCore({
        clock,sdk,parseGuestProfile,socketAdmission:socket=>socketAdmissions.get(socket),
        qaCommandStream:env.PINMORI_COMMAND_MODE!=='off',
        commandMode:env.PINMORI_COMMAND_MODE==='immediate'?'immediate':'adaptive',
        onDiagnostics:record=>console.log(record),
    }),
    readHealth:readMultiplayerHealth,
    onError:error=>console.error('Pinmori relay',error),
});
export class PinmoriRoom extends relay.Room {
    constructor(ctx,env){
        super(ctx,env);
        this.directory=null;
    }
    assign(){
        if(!this.directory){
            const env=this.env,count=channelCount(env);
            const instances=Array.from({length:count},(_,index)=>({
                id:'relay-'+String(index+1),maxChannels:1,
                open(){},
                async reserve(channelId){
                    const response=await roomStub(env,channelId).fetch('https://pinmori.internal/reserve',{method:'POST',signal:AbortSignal.timeout(reservationRpcMs)});
                    if(!response.ok)throw new Error('Channel reservation unavailable');
                    return response.json();
                },
                retire(){return false;},
            }));
            this.directory=createChannelDirectory({
                instances,maxChannels:count,
                placements:instances.map((instance,index)=>({channelId:channelName(env,index),instanceId:instance.id})),
            });
        }
        return this.directory.assign();
    }
    async fetch(request){
        const path=new URL(request.url).pathname,env=this.env;
        if(path==='/assign'&&request.method==='POST'){
            if(!enabled(env))return new Response(null,{status:503});
            return Response.json(await this.assign());
        }
        if(path==='/reserve'&&request.method==='POST'){
            if(!enabled(env))return new Response(null,{status:503});
            return Response.json(this.runtime.inspect().reserveAdmission());
        }
        if(path!=='/multiplayer')return super.fetch(request);
        if(!enabled(env))return new Response('Relay unavailable',{status:503});
        if(request.method!=='GET'||request.headers.get('Upgrade')?.toLowerCase()!=='websocket'){
            return new Response('WebSocket required',{status:426});
        }
        const [client,server]=Object.values(new globalThis.WebSocketPair());
        server.accept();
        socketAdmissions.set(server,{
            channel:request.headers.get(channelHeader),
            ticket:request.headers.get(ticketHeader),
            resumeOnly:request.headers.get(resumeHeader)==='1',
        });
        try{
            this.runtime.connect(server);
            return new Response(null,{status:101,webSocket:client});
        }catch(error){
            console.error('Pinmori relay upgrade',error);
            try{server.close(1011,'Relay unavailable');}catch{}
            return new Response('Relay unavailable',{status:503});
        }
    }
}

export default {
    async fetch(request,env){
        const url=new URL(request.url);
        if(url.pathname!=='/multiplayer'){
            if(url.pathname!=='/health'||request.method!=='GET'||!enabled(env))return relay.worker.fetch(request,env);
            let primary;
            try{
                primary=await relay.worker.fetch(request,env);
                if(primary.ok)return primary;
            }catch(error){console.error('Pinmori primary health',error);}
            for(let index=1;index<channelCount(env);index++){
                try{
                    const secondary=await roomStub(env,channelName(env,index)).fetch(request);
                    if(secondary.ok)return secondary;
                }catch(error){console.error('Pinmori channel health',error);}
            }
            return primary??Response.json({available:false,commit:env.BLOOM_RELAY_COMMIT},{status:503,headers:{'access-control-allow-origin':'*','cache-control':'no-store'}});
        }
        if(!enabled(env))return new Response('Relay unavailable',{status:503});
        if(request.method!=='GET'||request.headers.get('Upgrade')?.toLowerCase()!=='websocket'){
            return new Response('WebSocket required',{status:426});
        }
        const hint=url.searchParams.get('channel');
        const headers=new Headers(request.headers);
        for(const key of [channelHeader,ticketHeader,resumeHeader])headers.delete(key);
        let channel=roomName(env);
        // One fixed, isolated room exercises the real relay without joining a player's world.
        if(url.searchParams.get('deployment-check')==='1'){
            channel=roomName(env)+':deployment-check';
        }else if(hint!==null){
            const valid=Array.from({length:channelCount(env)},(_,i)=>channelName(env,i)).includes(hint);
            if(!valid)return new Response('Unknown channel',{status:404});
            channel=hint;headers.set(resumeHeader,'1');
        }else if(url.searchParams.get('channels')==='1'){
            try{
                const directory=roomStub(env,roomName(env)+':directory');
                const response=await directory.fetch('https://pinmori.internal/assign',{method:'POST'});
                // Old directory code does not recognize this route during a deferred rollout.
                if(response.status!==404){
                    if(!response.ok)return new Response('Relay unavailable',{status:503});
                    const result=await response.json();
                    if(result.status!=='assigned')return new Response(result.status==='full'?'All channels full':'Relay unavailable',{status:503});
                    channel=result.route.channelId;headers.set(ticketHeader,result.ticket);
                }
            }catch(error){
                console.error('Pinmori channel assignment',error);
                return new Response('Relay unavailable',{status:503});
            }
        }
        headers.set(channelHeader,channel);
        return roomStub(env,channel).fetch(new Request(request,{headers}));
    },
};
