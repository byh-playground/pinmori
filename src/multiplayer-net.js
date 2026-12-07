import { createRegionInputReplica, createRegionInputClient } from '@gamekit/region-sync';
import { createMultiplayerWorld, multiplayerPlayer, joinMultiplayer, leaveMultiplayer, snapshotMultiplayer, restoreMultiplayer, stepGame } from '@game/sim';
import { MULTIPLAYER_PROTOCOL, MULTIPLAYER_LIMITS, SNAPSHOT_MARKER, SNAPSHOT_LIMIT, COMMAND_LIMIT } from './multiplayer-protocol.js';

const encoder = new TextEncoder(), decoder = new TextDecoder();
export function connectMultiplayer({ url, WebSocketClass = globalThis.WebSocket, onStatus = () => {}, onWorld = () => {}, onError = () => {} }) {
    const endpoint = new URL(url);
    if (!['ws:','wss:'].includes(endpoint.protocol)) throw new Error('WebSocket server required');
    const socket = new WebSocketClass(endpoint.href);
    socket.binaryType = 'arraybuffer';
    let localId, world, replica, input, staged, transition, sequence = 0, boundary = null, boundarySent = false;
    let closed = false, failure = null;
    const listeners = new Set();
    const send = data => {
        if (closed || socket.readyState !== 1) return false;
        socket.send(data); return true;
    };
    const control = message => send(JSON.stringify(message));
    const transport = { send, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); } };
    function fail(error) {
        if (closed || failure) return;
        failure = error instanceof Error ? error : new Error(String(error));
        onError(failure);
        api.close();
    }
    function stage(snapshot = null) {
        const p = transition;
        if (!p) throw new Error('Missing membership plan');
        const next = snapshot ? restoreMultiplayer(snapshot) : world ? restoreMultiplayer(snapshotMultiplayer(world)) :
            createMultiplayerWorld({ seed:p.seed, playerId:p.joinIds[0] });
        if (next.tick !== p.tick) throw new Error('Membership boundary tick mismatch');
        for (const id of p.leaveIds) leaveMultiplayer(next,id);
        for (const id of p.joinIds) if (!multiplayerPlayer(next,id)) joinMultiplayer(next,id);
        const actual = next.multiplayer.players.map(x=>x.id).sort().join(',');
        if (actual !== [...p.group.players].sort().join(',')) throw new Error('Membership roster mismatch');
        staged = next;
        control({type:'staged',epoch:p.group.epoch});
    }
    function checkBoundary() {
        if (boundary !== null && replica?.tick === boundary && !boundarySent) {
            boundarySent = true;
            control({type:'boundary',tick:boundary});
        }
    }
    function receiveControl(message) {
        switch(message.type) {
        case 'welcome':
            localId=message.id; onStatus('waiting'); break;
        case 'prepare':
            if (!replica) throw new Error('Prepare before admission');
            boundary=message.tick;boundarySent=false;replica.stopAt(boundary);
            onStatus('synchronizing');checkBoundary();break;
        case 'stage':
            transition=message;staged=null;onStatus('synchronizing');
            if (world || !message.snapshot) stage();
            break;
        case 'snapshot-request': {
            if (!world || world.tick !== message.tick) throw new Error('Invalid snapshot boundary');
            const bytes=encoder.encode(JSON.stringify(snapshotMultiplayer(world)));
            if (bytes.byteLength+1>SNAPSHOT_LIMIT) throw new Error('World checkpoint exceeds transfer limit');
            const frame=new Uint8Array(bytes.length+1);frame[0]=SNAPSHOT_MARKER;frame.set(bytes,1);
            send(frame);break;
        }
        case 'commit':
            if (!staged || transition?.group.epoch!==message.epoch) throw new Error('Commit without staged world');
            input?.close();
            world=staged;staged=null;boundary=null;boundarySent=false;sequence=0;
            replica=createRegionInputReplica({group:transition.group,tick:world.tick,options:MULTIPLAYER_LIMITS,step({tick,commands}) {
                if(world.tick!==tick) throw new Error('Simulation tick mismatch');
                const inputCommands=[];
                for(const command of commands) {
                    let data;
                    try { data=JSON.parse(decoder.decode(command.payload)); } catch { continue; }
                    if(data && typeof data.type==='string') inputCommands.push({...data,playerId:command.playerId});
                }
                stepGame(world,inputCommands);
            }});
            input=createRegionInputClient({replica,localPlayerId:localId,transport,onError:fail});
            transition=null;onWorld(api);onStatus('playing');break;
        case 'abort':
            staged=null;transition=null;boundary=null;boundarySent=false;replica?.resume();
            onStatus(world?'playing':'waiting');break;
        case 'error': fail(new Error(message.message || 'Multiplayer unavailable'));break;
        default: throw new Error('Unknown multiplayer control');
        }
    }
    socket.addEventListener('open',()=>control({type:'hello',version:MULTIPLAYER_PROTOCOL}));
    socket.addEventListener('message',event=>{
        if(closed)return;
        try {
            if(typeof event.data==='string') receiveControl(JSON.parse(event.data));
            else {
                const bytes=new Uint8Array(event.data);
                if(bytes[0]===SNAPSHOT_MARKER) {
                    if(!transition?.snapshot || world || bytes.length>SNAPSHOT_LIMIT) throw new Error('Unexpected checkpoint');
                    stage(JSON.parse(decoder.decode(bytes.subarray(1))));
                } else for(const fn of listeners)fn(bytes);
            }
        }catch(error){fail(error);}
    });
    socket.addEventListener('error',()=>fail(new Error('Multiplayer connection failed')));
    socket.addEventListener('close',()=>{if(!closed)fail(new Error('Multiplayer connection closed'));});
    const api={
        get player(){return world && multiplayerPlayer(world,localId);},
        get world(){return world;},
        get id(){return localId;},
        get connected(){return !closed && !!replica;},
        get canAdvance(){return !closed && !!replica && replica.tick<replica.sealedThrough;},
        get transitioning(){return boundary!==null || !!transition;},
        get error(){return failure;},
        advance(maxSteps=1){
            if(!replica || closed)return 0;
            try{const n=replica.advance(replica.sealedThrough,maxSteps);checkBoundary();return n;}
            catch(error){fail(error);return 0;}
        },
        command(command){
            if(!input || closed || api.transitioning)return false;
            const bytes=encoder.encode(JSON.stringify(command));
            if(bytes.length>COMMAND_LIMIT)return false;
            return input.submit(++sequence,bytes);
        },
        close(){
            if(closed)return;
            closed=true;input?.close();listeners.clear();socket.close();
        }
    };
    onStatus('connecting');return api;
}
