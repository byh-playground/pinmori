import { createPartyLobby } from '../../src/community/community.generated.js';
import { DurableObject } from 'cloudflare:workers';
import { createCloudflareRelayAdapter } from '../../.qa-gamekit/game-server-cloudflare.js';
import { createChannelDirectory, createStarRelayClock } from '../../.qa-gamekit/game-server.js';
import * as sdk from '../../.qa-gamekit/region-sync.js';
import { parseGuestProfile } from '../../.qa-gamekit/transport.js';
import { MultiplayerRelayCore } from '../region-relay-core.mjs';
import { RelayDeployment } from '../multiplayer-health.mjs';
import { MULTIPLAYER_PROTOCOL, MULTIPLAYER_CAPACITY, ExpeditionProtocol, PINMORI_NETWORK_SETTINGS } from '../../src/multiplayer-protocol.js';

const channelHeader='x-pinmori-channel',ticketHeader='x-pinmori-ticket',resumeHeader='x-pinmori-recovery';
const reservationRpcMs=1500;

// Cloudflare room naming and socket admission are one deployment routing scope.
class HostedRoomRouting {
    static #socketAdmissions = new WeakMap();
    static locationHint(env) { return env.PINMORI_ROOM_LOCATION_HINT || 'apac-ne'; }
    static roomName(env) { return (env.PINMORI_ROOM_NAME || 'public-world-apac-ne-v1') + ':' + MULTIPLAYER_PROTOCOL; }
    static channelName(env,index) {
        return index === 0 ? HostedRoomRouting.roomName(env) : HostedRoomRouting.roomName(env) + ':channel:' + String(index+1);
    }
    static privateName(env,channel) { return HostedRoomRouting.roomName(env) + ':' + channel; }
    static channelCount(env) {
        const value=Number(env.PINMORI_MAX_CHANNELS??2);
        return Number.isInteger(value)&&value>=1&&value<=16?value:2;
    }
    static roomStub(env,name) {
        const ns=env.PINMORI_ROOM;
        return ns.get(ns.idFromName(name),{locationHint:HostedRoomRouting.locationHint(env)});
    }
    static recordAdmission(socket,headers) {
        HostedRoomRouting.#socketAdmissions.set(socket,{
            channel:headers.get(channelHeader),
            ticket:headers.get(ticketHeader),
            resumeOnly:headers.get(resumeHeader)==='1',
            party:headers.get(resumeHeader)==='party',
        });
    }
    static admission(socket) { return HostedRoomRouting.#socketAdmissions.get(socket); }
}

const clock = createStarRelayClock(PINMORI_NETWORK_SETTINGS);
const relay=createCloudflareRelayAdapter({
    durableObjectBase:DurableObject,
    binding:'PINMORI_ROOM',
    tickMs:clock.tickMs,
    schedule:clock.schedule,
    cancel:clock.cancel,
    selectRoom:(_request,env)=>({name:HostedRoomRouting.roomName(env),locationHint:HostedRoomRouting.locationHint(env)}),
    createCore:env=>new MultiplayerRelayCore({
        clock,sdk,parseGuestProfile,socketAdmission:HostedRoomRouting.admission,
        qaCommandStream:env.PINMORI_COMMAND_MODE!=='off',
        commandMode:env.PINMORI_COMMAND_MODE==='immediate'?'immediate':'adaptive',
        onDiagnostics:record=>console.log(record),
    }),
    readHealth:RelayDeployment.health,
    onError:error=>console.error('Pinmori relay',error),
});
export class PinmoriRoom extends relay.Room {
    constructor(ctx,env){
        super(ctx,env);
        this.directory=null;
    }
    assign(){
        if(!this.directory){
            const env=this.env,count=HostedRoomRouting.channelCount(env);
            const instances=Array.from({length:count},(_,index)=>({
                id:'relay-'+String(index+1),maxChannels:1,
                open(){},
                async reserve(channelId){
                    const response=await HostedRoomRouting.roomStub(env,channelId).fetch('https://pinmori.internal/reserve',{method:'POST',signal:AbortSignal.timeout(reservationRpcMs)});
                    if(!response.ok)throw new Error('Channel reservation unavailable');
                    return response.json();
                },
                retire(){return false;},
            }));
            this.directory=createChannelDirectory({
                instances,maxChannels:count,
                placements:instances.map((instance,index)=>({channelId:HostedRoomRouting.channelName(env,index),instanceId:instance.id})),
            });
        }
        return this.directory.assign();
    }
    async privateRequest(channel,operation,size) {
        const response=await HostedRoomRouting.roomStub(this.env,HostedRoomRouting.privateName(this.env,channel)).fetch('https://pinmori.internal/'+operation,{
            method:'POST',body:JSON.stringify({size}),signal:AbortSignal.timeout(reservationRpcMs),
        });
        if(!response.ok)throw new Error('Private expedition unavailable');
        return response.json();
    }
    acceptParty(){
        this.lobby??=createPartyLobby({
            protocol:MULTIPLAYER_PROTOCOL,
            maxPartySize:MULTIPLAYER_CAPACITY,
            assign:async(_negotiated,size)=>{
                const channel='private-'+crypto.randomUUID();
                const lease=await this.privateRequest(channel,'reserve-party',size);
                return lease?{status:'assigned',channel,...lease}:{status:'unavailable'};
            },
            cancel:(_negotiated,lease)=>this.privateRequest(lease.channel,'cancel-party'),
        });
        const [client,server]=Object.values(new globalThis.WebSocketPair());
        server.accept();
        this.lobby(server);
        return new Response(null,{status:101,webSocket:client});
    }
    async fetch(request){
        const path=new URL(request.url).pathname,env=this.env;
        if(path==='/party'&&request.headers.get('Upgrade')?.toLowerCase()==='websocket')return this.acceptParty();
        if(path==='/reserve-party'&&request.method==='POST'){
            if(!RelayDeployment.enabled(env))return new Response(null,{status:503});
            return Response.json(this.runtime.inspect().reserveParty((await request.json()).size));
        }
        if(path==='/cancel-party'&&request.method==='POST'){
            this.runtime.inspect().cancelParty();
            return Response.json(true);
        }
        if(path==='/assign'&&request.method==='POST'){
            if(!RelayDeployment.enabled(env))return new Response(null,{status:503});
            return Response.json(await this.assign());
        }
        if(path==='/reserve'&&request.method==='POST'){
            if(!RelayDeployment.enabled(env))return new Response(null,{status:503});
            return Response.json(this.runtime.inspect().reserveAdmission());
        }
        if(path!=='/multiplayer')return super.fetch(request);
        if(!RelayDeployment.enabled(env))return new Response('Relay unavailable',{status:503});
        if(request.method!=='GET'||request.headers.get('Upgrade')?.toLowerCase()!=='websocket'){
            return new Response('WebSocket required',{status:426});
        }
        const [client,server]=Object.values(new globalThis.WebSocketPair());
        server.accept();
        HostedRoomRouting.recordAdmission(server,request.headers);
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
        if(url.pathname==='/party'){
            if(!RelayDeployment.enabled(env))return new Response('Relay unavailable',{status:503});
            if(request.method!=='GET'||request.headers.get('Upgrade')?.toLowerCase()!=='websocket'){
                return new Response('WebSocket required',{status:426});
            }
            return HostedRoomRouting.roomStub(env,HostedRoomRouting.roomName(env)+':party-lobby').fetch(request);
        }
        if(url.pathname!=='/multiplayer'){
            if(url.pathname!=='/health'||request.method!=='GET'||!RelayDeployment.enabled(env))return relay.worker.fetch(request,env);
            let primary;
            try{
                primary=await relay.worker.fetch(request,env);
                if(primary.ok)return primary;
            }catch(error){console.error('Pinmori primary health',error);}
            for(let index=1;index<HostedRoomRouting.channelCount(env);index++){
                try{
                    const secondary=await HostedRoomRouting.roomStub(env,HostedRoomRouting.channelName(env,index)).fetch(request);
                    if(secondary.ok)return secondary;
                }catch(error){console.error('Pinmori channel health',error);}
            }
            return primary??Response.json({available:false,commit:env.BLOOM_RELAY_COMMIT},{status:503,headers:{'access-control-allow-origin':'*','cache-control':'no-store'}});
        }
        if(!RelayDeployment.enabled(env))return new Response('Relay unavailable',{status:503});
        if(request.method!=='GET'||request.headers.get('Upgrade')?.toLowerCase()!=='websocket'){
            return new Response('WebSocket required',{status:426});
        }
        const hint=url.searchParams.get('channel');
        const headers=new Headers(request.headers);
        for(const key of [channelHeader,ticketHeader,resumeHeader])headers.delete(key);
        const party=url.searchParams.get('partyChannel');
        if(party!==null||ExpeditionProtocol.privateExpedition(hint)){
            const id=party??hint;
            if(!ExpeditionProtocol.privateExpedition(id)||(party!==null&&hint!==null)||
                url.searchParams.has('channels')||url.searchParams.has('deployment-check')){
                return new Response('Invalid private route',{status:400});
            }
            headers.set(channelHeader,id);
            headers.set(resumeHeader,party?'party':'1');
            return HostedRoomRouting.roomStub(env,HostedRoomRouting.privateName(env,id)).fetch(new Request(request,{headers}));
        }
        let channel=HostedRoomRouting.roomName(env);
        // One fixed, isolated room exercises the real relay without joining a player's world.
        if(url.searchParams.get('deployment-check')==='1'){
            channel=HostedRoomRouting.roomName(env)+':deployment-check';
        }else if(hint!==null){
            const valid=Array.from({length:HostedRoomRouting.channelCount(env)},(_,i)=>HostedRoomRouting.channelName(env,i)).includes(hint);
            if(!valid)return new Response('Unknown channel',{status:404});
            channel=hint;headers.set(resumeHeader,'1');
        }else if(url.searchParams.get('channels')==='1'){
            try{
                const directory=HostedRoomRouting.roomStub(env,HostedRoomRouting.roomName(env)+':directory');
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
        return HostedRoomRouting.roomStub(env,channel).fetch(new Request(request,{headers}));
    },
};
