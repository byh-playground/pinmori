import { createRegionInputReplica, createRegionInputClient } from '@gamekit/region-sync';
import {
    createMultiplayerWorld, multiplayerPlayer, joinMultiplayer, leaveMultiplayer, snapshotMultiplayer, stepGame,
    configureMultiplayerRegion, composeMultiplayerRegions, recoverAbandonedMultiplayerRegions, multiplayerRegionReport,
} from '@game/sim';
import { MULTIPLAYER_PROTOCOL, MULTIPLAYER_LIMITS, SNAPSHOT_MARKER, COMMAND_LIMIT, REGION_REPORT_INTERVAL } from './multiplayer-protocol.js';
import { encodeRegionCheckpoint, decodeRegionCheckpoint } from './multiplayer-checkpoint.js';

const encoder=new TextEncoder(),decoder=new TextDecoder();
export function connectMultiplayer({url,WebSocketClass=globalThis.WebSocket,onStatus=()=>{},onWorld=()=>{},onError=()=>{}}) {
    const endpoint=new URL(url);
    if(!['ws:','wss:'].includes(endpoint.protocol))throw new Error('WebSocket server required');
    const socket=new WebSocketClass(endpoint.href);socket.binaryType='arraybuffer';
    let localId,world,replica,input,staged,transition,sequence=0,boundary=null,boundarySent=false,prepareId=null;
    let closed=false,failure=null,lastReport=-Infinity;
    const listeners=new Set(),checkpoints=new Map();
    const send=data=>{if(closed||socket.readyState!==1)return false;socket.send(data);return true;};
    const control=m=>send(JSON.stringify(m));
    const transport={send,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);}};
    function fail(error){
        if(closed||failure)return;
        failure=error instanceof Error?error:new Error(String(error));onError(failure);api.close();
    }
    function report(force=false) {
        if(!world||!replica||closed)return;
        if(!force&&world.tick-lastReport<REGION_REPORT_INTERVAL)return;
        const data=multiplayerRegionReport(world);
        control({type:'region-report',epoch:replica.group.epoch,tick:world.tick,report:data});
        lastReport=world.tick;
    }
    function checkBoundary(){
        if(boundary!==null&&replica?.tick===boundary&&!boundarySent){
            report(true);boundarySent=true;control({type:'boundary',transitionId:prepareId,tick:boundary});
        }
    }
    function stage(){
        const p=transition;
        if(!p||staged||p.sources.some(source=>!checkpoints.has(source.epoch)))return;
        let next;
        if(p.sources.length){
            next=composeMultiplayerRegions(p.sources.map(source=>checkpoints.get(source.epoch)));
            if(next.tick!==p.tick)throw new Error('Region boundary tick mismatch');
            for(const id of p.leaveIds)if(multiplayerPlayer(next,id))leaveMultiplayer(next,id);
            if(p.resetZones.length)next=recoverAbandonedMultiplayerRegions(next,p.resetZones,p.resetEpoch,p.initializedBoards);
        }else next=createMultiplayerWorld({seed:p.seed,playerId:p.joinIds[0]});
        for(const id of p.joinIds)if(!multiplayerPlayer(next,id))joinMultiplayer(next,id,p.factions[id]);
        staged=configureMultiplayerRegion(next,p.group,p.zones,p.initializedBoards);
        const actual=staged.multiplayer.players.map(x=>x.id).sort().join(',');
        if(actual!==[...p.group.players].sort().join(','))throw new Error('Region roster mismatch');
        control({type:'staged',transitionId:p.transitionId,epoch:p.group.epoch});
    }
    async function receiveControl(message){
        switch(message.type){
        case 'welcome':
            localId=message.id;onStatus('waiting');break;
        case 'prepare':
            if(!replica)throw new Error('Prepare before admission');
            prepareId=message.transitionId;boundary=message.tick;boundarySent=false;replica.stopAt(boundary);
            onStatus('synchronizing');checkBoundary();break;
        case 'stage':
            transition=message;staged=null;checkpoints.clear();onStatus('synchronizing');
            if(world&&message.sources.some(source=>source.epoch===replica.group.epoch)){
                if(world.tick!==message.tick)throw new Error('Local checkpoint boundary mismatch');
                checkpoints.set(replica.group.epoch,snapshotMultiplayer(world));
            }
            stage();break;
        case 'snapshot-request': {
            if(!world||world.tick!==message.tick||replica.group.epoch!==message.sourceEpoch||transition?.transitionId!==message.transitionId)throw new Error('Invalid checkpoint request');
            const current=transition;
            const frame=await encodeRegionCheckpoint(checkpoints.get(message.sourceEpoch),message.transitionId,message.sourceEpoch);
            if(!closed&&transition===current)send(frame);
            break;
        }
        case 'commit':
            if(!staged||transition?.transitionId!==message.transitionId||transition.group.epoch!==message.epoch)throw new Error('Commit without staged world');
            input?.close();world=staged;staged=null;boundary=null;boundarySent=false;prepareId=null;sequence=0;
            replica=createRegionInputReplica({group:transition.group,tick:world.tick,options:MULTIPLAYER_LIMITS,step({tick,commands}){
                if(world.tick!==tick)throw new Error('Simulation tick mismatch');
                const inputCommands=[];
                for(const command of commands){
                    let data;try{data=JSON.parse(decoder.decode(command.payload));}catch{continue;}
                    if(data&&typeof data.type==='string')inputCommands.push({...data,playerId:command.playerId});
                }
                stepGame(world,inputCommands);
            }});
            input=createRegionInputClient({replica,localPlayerId:localId,transport,onError:fail});
            transition=null;checkpoints.clear();lastReport=-Infinity;
            onWorld(api);onStatus('playing');report(true);break;
        case 'abort':
            if(transition?.transitionId!==message.transitionId&&prepareId!==message.transitionId&&!(!world))break;
            staged=null;transition=null;checkpoints.clear();boundary=null;boundarySent=false;prepareId=null;replica?.resume();
            onStatus(world?'playing':'waiting');break;
        case 'error':fail(new Error(message.message||'Multiplayer unavailable'));break;
        default:throw new Error('Unknown multiplayer control');
        }
    }
    async function receive(data){
        if(closed)return;
        if(typeof data==='string'){await receiveControl(JSON.parse(data));return;}
        const bytes=new Uint8Array(data);
        if(bytes[0]===SNAPSHOT_MARKER){
            const current=transition;if(!current)return;
            const header=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
            if(header.getUint32(1)!==current.transitionId)return;
            const result=await decodeRegionCheckpoint(bytes);
            if(closed||transition!==current)return;
            if(!current.sources.some(s=>s.epoch===result.sourceEpoch)||checkpoints.has(result.sourceEpoch))throw new Error('Unexpected region source');
            const r=result.snapshot?.state?.multiplayer?.region;
            if(r?.epoch!==result.sourceEpoch||result.snapshot.state.tick!==current.tick)throw new Error('Invalid region source boundary');
            checkpoints.set(result.sourceEpoch,result.snapshot);stage();
        }else for(const fn of listeners)fn(bytes);
    }
    socket.addEventListener('open',()=>control({type:'hello',version:MULTIPLAYER_PROTOCOL}));
    socket.addEventListener('message',event=>{void receive(event.data).catch(fail);});
    socket.addEventListener('error',()=>fail(new Error('Multiplayer connection failed')));
    socket.addEventListener('close',()=>{if(!closed)fail(new Error('Multiplayer connection closed'));});
    const api={
        get player(){return world&&multiplayerPlayer(world,localId);},
        get world(){return world;},
        get id(){return localId;},
        get group(){return replica?.group??null;},
        get connected(){return !closed&&!!replica;},
        get canAdvance(){return !closed&&!!replica&&replica.tick<replica.sealedThrough;},
        get transitioning(){return boundary!==null||!!transition||world?.multiplayer.held===true;},
        get error(){return failure;},
        advance(maxSteps=1){
            if(!replica||closed)return 0;
            try{
                const budget=maxSteps===1&&replica.sealedThrough-replica.tick>3?4:maxSteps;
                const n=replica.advance(replica.sealedThrough,budget);
                if(n)report(world.multiplayer.held===true);
                checkBoundary();return n;
            }catch(error){fail(error);return 0;}
        },
        command(command){
            if(!input||closed||api.transitioning)return false;
            const bytes=encoder.encode(JSON.stringify(command));
            if(bytes.length>COMMAND_LIMIT)return false;
            return input.submit(++sequence,bytes);
        },
        close(){if(closed)return;closed=true;input?.close();listeners.clear();socket.close();}
    };
    onStatus('connecting');return api;
}
