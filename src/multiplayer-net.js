import { createRegionRecorder, gameCommand } from './expedition-replay.js';
import { REGION_COMMAND_FRAME, REGION_SEAL_FRAME, createRegionCommandInbox, createRegionInputClient, RegionInputContinuityError, createSingleRegionRecovery, getRegionCatchUpProgress } from '@gamekit/multiplayer';
import {
    createMultiplayerWorld, createColdMultiplayerRegion, multiplayerPlayer, joinMultiplayer, leaveMultiplayer, snapshotMultiplayer, serializeMultiplayerCheckpoint, restoreMultiplayer, stepGame,
    configureMultiplayerRegion, composeMultiplayerRegions, recoverAbandonedMultiplayerRegions, multiplayerRegionReport,
} from '@game/sim';
import { privateExpedition, acceptsExpeditionCommand, MULTIPLAYER_CAPACITY, SNAPSHOT_MARKER, COMMAND_LIMIT, REGION_REPORT_INTERVAL, MULTIPLAYER_RECOVERY_ATTEMPT_MS, LIVE_JOIN_TAIL_BYTES, LIVE_JOIN_TAIL_PACKETS } from './multiplayer-protocol.js';
import { parseGuestProfile, formatGuestDisplayTag } from '@gamekit/transport';
import { encodeRegionCheckpoint, decodeRegionCheckpoint } from './multiplayer-checkpoint.js';

import { createMultiplayerDiagnostics } from './multiplayer-diagnostics.js';
import { pinmoriMultiplayer } from './multiplayer-controller.js';

const encoder=new TextEncoder(),decoder=new TextDecoder();
export function connectMultiplayer({url,partySeat,profile,controller=pinmoriMultiplayer,WebSocketClass=globalThis.WebSocket,initiallyHidden=false,onStatus=()=>{},onWorld=()=>{},onError=()=>{},onQaCommand=()=>{},onReplay=null}) {
    const recording=onReplay ? createRegionRecorder(onReplay) : null;
    const ownProfile=parseGuestProfile(profile), profileLabels=new Map();
    const formatProfile=value=>{
        const tag=value&&formatGuestDisplayTag(value.displayId);
        return tag?{nickname:value.nickname,tag}:null;
    };
    const ownLabel=formatProfile(ownProfile);
    function readProfileLabels(entries){
        if(!Array.isArray(entries)||entries.length>MULTIPLAYER_CAPACITY)return;
        profileLabels.clear();
        for(const entry of entries){
            if(!entry||typeof entry.id!=='string')continue;
            const label=formatProfile(parseGuestProfile(entry.profile));
            if(label)profileLabels.set(entry.id,label);
        }
    }
    const endpoint=new URL(url);
    if(partySeat!==undefined&&(!privateExpedition(partySeat?.channel)||typeof partySeat.ticket!=='string'||!partySeat.ticket)){
        throw new Error('Invalid private expedition seat');
    }
    if(partySeat)endpoint.search='';
    if(!['ws:','wss:'].includes(endpoint.protocol))throw new Error('WebSocket server required');
    let socket=null,resumeKey=null,relayChannel=null,recovering=false;
    let hidden=Boolean(initiallyHidden);
    const { protocol, tickMs, diagnostics: diagnosticSettings }=controller.settings;
    const diagnostics=createMultiplayerDiagnostics(undefined,{tickMs,serverFreshMs:diagnosticSettings.serverFreshMs});
    let probeTimer=null;
    const status=value=>{diagnostics.status(value);onStatus(value);};
    function stopProbes(){
        clearInterval(probeTimer);probeTimer=null;diagnostics.resetProbe();
    }
    function startProbes(){
        stopProbes();
        const sendProbe=()=>{if(socket?.readyState===1&&!hidden)control(diagnostics.probe());};
        sendProbe();
        probeTimer=setInterval(sendProbe,diagnosticSettings.probeMs);
    }
    let localId,world,replica,input,staged,transition,sequence=0,boundary=null,boundarySent=false,prepareId=null;
    let closed=false,failure=null,lastReport=-Infinity,observer=null,capture=null;
    let tabVisibility=false,returning=null,stale=false;
    const activations=new Map(),departures=new Map();
    let streamInbox=null,streamEnabled=false,wireReceiveAt=null,latestSealReceivedAt=null;
    function enableStream(){if(streamEnabled)control({type:'command-stream-ready',epoch:replica.group.epoch});}
    const listeners=new Set(),checkpoints=new Map();
    const send=data=>{if(closed||socket?.readyState!==1)return false;socket.send(data);return true;};
    const control=m=>send(JSON.stringify(m));
    const transport={send,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);}};
    function fail(error){
        if(closed||failure)return;
        failure=error instanceof Error?error:new Error(String(error));status('failed');onError(failure);api.close();
    }
    const recovery=createSingleRegionRecovery({
        timeoutMs:MULTIPLAYER_RECOVERY_ATTEMPT_MS,
        onTimeout:()=>fail(new Error('Multiplayer recovery timed out')),
    });
    function discardLink() {
        stopProbes();
        const current=socket;socket=null;
        try{current?.close();}catch{}
    }
    function startRecovery() {
        if(closed||!recovering||!resumeKey||hidden)return;
        const key=resumeKey;resumeKey=null;
        if(!recovery.begin())return fail(new Error('Multiplayer recovery already used'));
        try{openLink(key);}catch(error){fail(error);}
    }
    function setHidden(value) {
        if(closed||Boolean(value)===hidden)return;
        if(value)recording?.finish(world,'hidden');
        hidden=Boolean(value);
        diagnostics.visibilityChanged();
        if(hidden){
            if(tabVisibility)control({type:'tab-visibility',hidden:true});
        }else if(world&&replica&&!observer&&!recovering){
            if(!returning)returning={waiting:tabVisibility};
            if(tabVisibility)control({type:'tab-visibility',hidden:false,tick:world.tick,stale});
        }
        startRecovery();
    }
    function recoverOrFail(error,recoverable) {
        if(closed||failure)return;
        if(recoverable&&world&&resumeKey&&!recovering){
            recording?.finish(world,'recovery');
            recovering=true;returning=null;stale=false;
            input?.close();input=null;listeners.clear();
            replica=null;staged=null;transition=null;boundary=null;prepareId=null;checkpoints.clear();
            discardLink();status('recovering');startRecovery();
            return;
        }
        fail(error);
    }
    function report(force=false) {
        if(!world||!replica||closed||observer)return;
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
        }else if(p.coldEntry){
            const playerId=p.joinIds[0];
            next=createColdMultiplayerRegion({seed:p.seed,playerId,faction:p.factions[playerId],
                epoch:p.group.epoch,tick:p.tick,clearedBoards:p.clearedBoards});
        }else next=createMultiplayerWorld({seed:p.seed,playerId:p.joinIds[0]});
        for(const id of p.joinIds)if(!multiplayerPlayer(next,id))joinMultiplayer(next,id,p.factions[id]);
        staged=configureMultiplayerRegion(next,p.group,p.zones,p.initializedBoards);
        const actual=staged.multiplayer.players.map(x=>x.id).sort().join(',');
        if(actual!==[...p.group.players].sort().join(','))throw new Error('Region roster mismatch');
        control({type:'staged',transitionId:p.transitionId,epoch:p.group.epoch});
    }
    function installReplica(group, admissions=[], observing=false, allowPartialFirstBatch=observing) {
        streamInbox=null;latestSealReceivedAt=null;
        diagnostics.epoch(group.epoch,world.tick);
        replica=controller.createReplica({group,tick:world.tick,
            admissions,allowPartialFirstBatch,step({tick,commands}){
                if(world.tick!==tick)throw new Error('Simulation tick mismatch');
                const measured=!hidden&&!observer&&!world.multiplayer.held;
                const started=measured?performance.now():null;
                const join=activations.get(tick);
                const leaving=departures.get(tick);
                const inputCommands=[], localSequences=[];
                let move=null;
                const before=multiplayerPlayer(world,localId)?.base;
                for(const command of commands){
                    let data;try{data=JSON.parse(decoder.decode(command.payload));}catch{continue;}
                    if(!acceptsExpeditionCommand(data))continue;
                    const action=gameCommand(data,command.playerId);
                    if(!action)continue;
                    if(command.playerId===localId){
                        localSequences.push(command.sequence);
                        if(data?.type==='move')move=command;
                    }
                    inputCommands.push(action);
                }
                const previous=move&&before?{x:before.x,y:before.y}:null;
                if(!hidden&&!observer&&!returning&&!recovering)
                    recording?.before(world,localId,join,leaving,inputCommands);
                if(join){
                    activations.delete(tick);
                    joinMultiplayer(world,join.playerId,join.faction,{live:true});
                    lastReport=-Infinity;
                }
                if(leaving){
                    departures.delete(tick);
                    for(const id of leaving){leaveMultiplayer(world,id);profileLabels.delete(id);}
                    lastReport=-Infinity;
                }
                stepGame(world,inputCommands);
                recording?.after(world);
                const held=world.multiplayer.held===true;
                if(started!==null&&!held)diagnostics.simulation(performance.now()-started);
                for(const id of localSequences)diagnostics.applied(id,tick,held);
                diagnostics.apply(tick,move,multiplayerPlayer(world,localId),previous,held);
            }});
            const receiveBatch=replica.receive.bind(replica);
            replica.receive=(sender,packet)=>{
                const accepted=receiveBatch(sender,packet);
                if(accepted){
                    streamInbox?.discardThrough(packet.toTick);
                    latestSealReceivedAt=observer||returning||hidden?null:wireReceiveAt;
                    diagnostics.receive(packet,localId,!hidden,wireReceiveAt??undefined);
                    for(const c of packet.commands)onQaCommand('confirmed',c);
                }
                return accepted;
            };
            if(streamEnabled)streamInbox=createRegionCommandInbox({replica,onCommand:c=>{
                diagnostics.commandResponse(c,localId,!hidden,wireReceiveAt??undefined);
                onQaCommand('early',c);
            }});
            input=createRegionInputClient({replica,localPlayerId:localId,transport,observer:observing,onError:error=>{
                if(observer){
                    if(!observer.scheduled)retryObserver();else fail(error);
                }else if(error instanceof RegionInputContinuityError&&tabVisibility&&(hidden||returning))stale=true;
                else recoverOrFail(error,error instanceof RegionInputContinuityError);
            }});
    }
    function releaseObserver() {
        if(!observer?.granted||!world||!replica||!multiplayerPlayer(world,localId))return;
        if(replica.tick<observer.granted.tick)return;
        observer=null;
        lastReport=-Infinity;
        onWorld(api);status('playing');diagnostics.join('playable',{tick:world.tick});report(true);enableStream();
    }
    function reportObserver() {
        const p=observer;
        if(!p||!replica||p.scheduled||p.retry||p.lastReady===replica.tick||
            replica.sealedThrough-replica.tick>1)return;
        if(p.lastReady===undefined)diagnostics.join('caught-up',{tick:replica.tick});
        p.lastReady=replica.tick;
        control({type:'observe-ready',id:p.id,epoch:p.epoch,tick:replica.tick});
    }
    function clearObserver() {
        if(!observer)return;
        input?.close();input=null;listeners.clear();
        replica=null;world=null;observer=null;activations.clear();departures.clear();
    }
    function retryObserver() {
        if(!observer||observer.retry)return;
        observer.retry=true;
        diagnostics.join('retry');
        control({type:'observe-retry',id:observer.id});
    }
    async function sendCaptureIfReady() {
        const request=capture;
        if(!request||request.started||closed||!world||observer||transition||
            replica?.group.epoch!==request.epoch||world.tick<request.minTick)return;
        request.started=true;
        const tick=world.tick;
        try{
            const start=performance.now();
            const snapshot=serializeMultiplayerCheckpoint(world);
            const serialized=performance.now();
            const frame=await encodeRegionCheckpoint(snapshot,request.id,request.epoch);
            diagnostics.join('donor-capture',{tick,bytes:frame.length,
                serializeMs:Math.round(serialized-start),encodeMs:Math.round(performance.now()-serialized)});
            if(closed||capture!==request||replica?.group.epoch!==request.epoch)return;
            control({type:'observe-captured',id:request.id,epoch:request.epoch,tick});
            send(frame);
        }catch{
            // The observer retries with another donor; never terminate the playing donor.
            if(!closed&&capture===request)control({type:'observe-capture-failed',id:request.id,epoch:request.epoch});
        }finally{if(capture===request)capture=null;}
    }
    async function receiveObservedSnapshot(bytes,p) {
        if(p.decoding||replica)return;
        p.decoding=true;
        diagnostics.join('snapshot-received',{bytes:bytes.length,tick:p.meta.tick});
        try{
            const result=await decodeRegionCheckpoint(bytes);
            if(closed||observer!==p||p.retry)return;
            if(result.sourceEpoch!==p.epoch||result.snapshot.state.tick!==p.meta.tick||
                result.snapshot.state.multiplayer.region?.epoch!==p.epoch)
                throw new Error('Invalid observer checkpoint');
            world=restoreMultiplayer(result.snapshot);
            const actual=world.multiplayer.players.map(x=>x.id).sort();
            const members=[...p.meta.members].sort();
            if(JSON.stringify(actual)!==JSON.stringify(members)||actual.includes(localId))
                throw new Error('Invalid observer roster');
            installReplica(p.meta.group,p.meta.admissions,true);
            diagnostics.join('snapshot-restored',{tick:world.tick});
            for(const batch of p.queue)for(const fn of listeners)fn(batch);
            p.queue.length=0;p.bytes=0;
            reportObserver();
        }catch{ retryObserver(); }
    }
    function lockReturnRange(){
        if(!returning||returning.waiting||!replica||returning.range)return;
        // Use the first known sealed range; incoming live batches must not
        // enlarge the denominator and move the displayed progress backwards.
        if(replica.sealedThrough>replica.tick+1){
            returning.range={startTick:replica.tick,targetTick:replica.sealedThrough};
        }
    }
    function tabReturnProgress(){
        if(recovering)return {phase:'reconnecting',percent:null};
        if(!returning)return null;
        if(returning.waiting)return {phase:returning.id===undefined?'checking':'checkpoint',percent:null};
        const progress=replica&&returning.range&&getRegionCatchUpProgress({
            ...returning.range,appliedTick:replica.tick,
        });
        if(!progress||progress.fraction>=1)return {phase:'finalizing',percent:null};
        return {phase:'applying',percent:Math.floor(progress.fraction*100)};
    }
    function finishTabReturn(){
        if(!returning||returning.waiting||hidden||!replica||replica.sealedThrough-replica.tick>1)return;
        if(returning.id!==undefined)control({type:'tab-resume-applied',id:returning.id});
        returning=null;stale=false;lastReport=-Infinity;
        onWorld(api);status('playing');report(true);enableStream();
    }
    async function restoreTabSnapshot(bytes,p){
        const result=await decodeRegionCheckpoint(bytes);
        if(closed||returning!==p)return;
        if(result.sourceEpoch!==p.epoch||result.snapshot.state.tick!==p.meta.tick||
            result.snapshot.state.multiplayer.region?.epoch!==p.epoch)throw new Error('Invalid tab checkpoint');
        const next=restoreMultiplayer(result.snapshot);
        const roster=next.multiplayer.players.map(x=>x.id).sort();
        if(JSON.stringify(roster)!==JSON.stringify([...p.meta.members].sort())||
            !roster.includes(localId))throw new Error('Invalid tab checkpoint roster');
        world=next;activations.clear();departures.clear();
        input?.close();listeners.clear();stale=false;
        installReplica(p.meta.group,p.meta.admissions,false,true);
        diagnostics.join('tab-snapshot-restored',{tick:world.tick});
        for(const batch of p.queue)for(const fn of listeners)fn(batch);
        p.queue.length=0;p.bytes=0;p.restored=true;
        p.waiting=!p.ready;
        if(stale)throw new Error('Invalid tab checkpoint tail');
    }
    async function receiveControl(message){
        switch(message.type){
        case 'welcome':
            if(partySeat&&message.channel!==partySeat.channel)throw new Error('Unexpected private expedition channel');
            streamEnabled=message.commandStream===1;
            tabVisibility=message.tabVisibility===1;
            if(tabVisibility&&hidden)control({type:'tab-visibility',hidden:true});
            if(recovering&&(message.resumed!==true||message.id!==localId||(relayChannel&&message.channel!==relayChannel)))throw new Error('Recovery returned a different village');
            localId=message.id;
            if(message.netDiagnostics===1)startProbes();
            if(!recovering){resumeKey=message.resumeKey??null;relayChannel=message.channel??null;status('waiting');}
            break;
        case 'net-pong':diagnostics.pong(message.nonce,message.region);break;
        case 'observe-start':
            clearObserver();
            observer={id:message.id,epoch:message.epoch,queue:[],bytes:0};
            status('observing');diagnostics.join('observing',{epoch:message.epoch});break;
        case 'observe-capture':
            capture={...message,started:false};
            void sendCaptureIfReady();break;
        case 'tab-resume-start':
            returning={...message,waiting:true,queue:[],bytes:0};status('synchronizing');break;
        case 'tab-resume-keep':
            if(!returning||(message.id!==undefined&&message.id!==returning.id))break;
            if(returning.meta){returning.ready=true;returning.waiting=!returning.restored;break;}
            if(stale){recoverOrFail(new RegionInputContinuityError('Tab replica has no current checkpoint'),true);break;}
            returning={waiting:false};break;
        case 'tab-resume-ready':
            if(returning?.id===message.id){returning.ready=true;returning.waiting=!returning.restored;}
            break;
        case 'observe-snapshot':
            if(returning?.id===message.id&&returning.epoch===message.epoch){returning.meta=message;break;}
            if(observer?.id===message.id&&observer.epoch===message.epoch)observer.meta=message;
            break;
        case 'observe-reset':
            if(observer?.id===message.id){clearObserver();status('waiting');}
            break;
        case 'observe-scheduled':
            if(observer?.id===message.id){observer.scheduled=true;status('joining');diagnostics.join('scheduled',{tick:message.tick});}
            break;
        case 'activate-at':
            if(replica?.group.epoch===message.epoch&&message.tick>=replica.tick)
                activations.set(message.tick,message);
            break;
        case 'depart-at':
            if(replica?.group.epoch===message.epoch&&message.tick>=replica.tick)
                departures.set(message.tick,message.players);
            break;
        case 'member-ready':
            if(replica?.group.epoch!==message.epoch)break;
            readProfileLabels(message.profiles);
            replica.authorizePlayerAt(message.playerId,message.tick);
            if(observer&&message.playerId===localId){observer.granted=message;releaseObserver();}
            break;
        case 'prepare':
            if(!replica)throw new Error('Prepare before admission');
            prepareId=message.transitionId;boundary=message.tick;boundarySent=false;replica.stopAt(boundary);
            status('synchronizing');checkBoundary();break;
        case 'stage':
            clearObserver();capture=null;
            transition=message;staged=null;checkpoints.clear();status('synchronizing');
            if(replica&&world&&message.sources.some(source=>source.epoch===replica.group.epoch)){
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
            recording?.finish(world,'transition');
            input?.close();returning=null;stale=false;world=staged;staged=null;boundary=null;boundarySent=false;prepareId=null;sequence=0;
            activations.clear();departures.clear();
            readProfileLabels(message.profiles);
            installReplica(transition.group);
            transition=null;checkpoints.clear();lastReport=-Infinity;
            recovery.finish();recovering=false;onWorld(api);status('playing');report(true);enableStream();break;
        case 'abort':
            if(transition?.transitionId!==message.transitionId&&prepareId!==message.transitionId&&!(!world))break;
            staged=null;transition=null;checkpoints.clear();boundary=null;boundarySent=false;prepareId=null;replica?.resume();
            status(world?'playing':'waiting');break;
        case 'error':fail(new Error(message.message||'Multiplayer unavailable'));break;
        default:throw new Error('Unknown multiplayer control');
        }
    }
    async function receive(data){
        if(closed)return;
        if(typeof data==='string'){await receiveControl(JSON.parse(data));return;}
        const bytes=new Uint8Array(data);
        if(returning?.meta&&!returning.restored){
            const p=returning;
            if(bytes[0]===SNAPSHOT_MARKER&&new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(1)===p.id){
                await restoreTabSnapshot(bytes,p);return;
            }
            p.bytes+=bytes.length;
            if(p.bytes>LIVE_JOIN_TAIL_BYTES||p.queue.length>=LIVE_JOIN_TAIL_PACKETS)
                throw new Error('Tab checkpoint tail exceeded');
            p.queue.push(bytes);return;
        }
        if(stale&&bytes[0]!==SNAPSHOT_MARKER)return;
        if(bytes[0]===REGION_COMMAND_FRAME||bytes[0]===REGION_SEAL_FRAME){
            if(!streamInbox||observer)throw new Error('Command stream before playable');
            wireReceiveAt=performance.now();
            try{streamInbox.receive(bytes);}
            catch(error){
                if(error instanceof RegionInputContinuityError&&tabVisibility&&(hidden||returning))stale=true;
                else throw error;
            }finally{wireReceiveAt=null;}
            return;
        }
        if(bytes[0]===SNAPSHOT_MARKER){
            const header=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
            if(observer?.meta&&header.getUint32(1)===observer.id){
                await receiveObservedSnapshot(bytes,observer);return;
            }
            const current=transition;if(!current)return;
            if(header.getUint32(1)!==current.transitionId)return;
            const result=await decodeRegionCheckpoint(bytes);
            if(closed||transition!==current)return;
            if(!current.sources.some(s=>s.epoch===result.sourceEpoch)||checkpoints.has(result.sourceEpoch))throw new Error('Unexpected region source');
            const r=result.snapshot?.state?.multiplayer?.region;
            if(r?.epoch!==result.sourceEpoch||result.snapshot.state.tick!==current.tick)throw new Error('Invalid region source boundary');
            checkpoints.set(result.sourceEpoch,result.snapshot);stage();
        }else if(observer&&!replica){
            if(!observer.meta||observer.retry)return;
            observer.bytes+=bytes.length;
            if(observer.bytes>LIVE_JOIN_TAIL_BYTES||observer.queue.length>=LIVE_JOIN_TAIL_PACKETS){retryObserver();return;}
            observer.queue.push(bytes);
        }else if(!observer?.retry){
            wireReceiveAt=performance.now();
            try{for(const fn of listeners)fn(bytes);}finally{wireReceiveAt=null;}
        }
    }
    function openLink(key=null) {
        const destination=new URL(endpoint);
        if(key&&relayChannel)destination.searchParams.set('channel',relayChannel);
        else if(partySeat)destination.searchParams.set('partyChannel',partySeat.channel);
        else if(!key)destination.searchParams.set('channels','1');
        const link=new WebSocketClass(destination.href);
        socket=link;link.binaryType='arraybuffer';
        link.addEventListener('open',()=>{
            if(socket===link)control({type:'hello',version:protocol,recovery:1,netDiagnostics:1,commandStream:1,tabVisibility:1,...(ownProfile&&{profile:ownProfile}),...(key?{resume:key}:partySeat&&{partyTicket:partySeat.ticket})});
        });
        link.addEventListener('message',event=>{
            if(socket===link)void receive(event.data).catch(error=>{if(socket===link)fail(error);});
        });
        link.addEventListener('error',()=>{
            if(socket===link)recoverOrFail(new Error('Multiplayer connection failed'),true);
        });
        link.addEventListener('close',()=>{
            if(socket===link)recoverOrFail(new Error('Multiplayer connection closed'),true);
        });
    }
    const api={
        profileForPlayer(id){return id===localId?ownLabel:profileLabels.get(id);},
        get player(){return world&&multiplayerPlayer(world,localId);},
        get world(){return world;},
        get id(){return localId;},
        get channel(){return relayChannel;},
        get group(){
            if(!replica)return null;
            return {...replica.group,players:world.multiplayer.players.map(p=>p.id).sort()};
        },
        get connected(){return !closed&&!recovering&&!observer&&!!replica;},
        get observing(){return !!observer;},
        get recovering(){return recovering;},
        get returning(){return !!returning;},
        get returnProgress(){return tabReturnProgress();},
        get confirmedBacklog(){return closed||!replica?0:Math.max(0,replica.sealedThrough-replica.tick);},
        get canAdvance(){return api.confirmedBacklog>0;},
        get lastTickReceivedAt(){return latestSealReceivedAt;},
        get epoch(){return replica?.group.epoch ?? null;},
        get transitioning(){return !!observer||!!returning||recovering||boundary!==null||!!transition||world?.multiplayer.held===true;},
        get error(){return failure;},
        badgeMetrics(){return diagnostics.badge();},
        diagnostics(){return { peerId:localId??null,channel:relayChannel,...diagnostics.snapshot() };},
        noteMoveBlocked(reason){diagnostics.blocked(reason,world?.tick??null);},
        advance(maxSteps=1){
            if(!replica||closed||(returning?.waiting&&boundary===null)||stale)return 0;
            try{
                lockReturnRange();
                const n=replica.advance(replica.sealedThrough,maxSteps);
                if(observer){releaseObserver();reportObserver();}
                else if(n)report(world.multiplayer.held===true);
                checkBoundary();
                if(capture&&!capture.started)void sendCaptureIfReady();
                finishTabReturn();return n;
            }catch(error){if(observer&&!observer.scheduled)retryObserver();else fail(error);return 0;}
        },
        command(command){
            if(!acceptsExpeditionCommand(command))return false;
            if(!input||closed||api.transitioning){
                if(command.type==='move')api.noteMoveBlocked('not-ready');
                return false;
            }
            const bytes=encoder.encode(JSON.stringify(command));
            if(bytes.length>COMMAND_LIMIT)return false;
            const id=++sequence;
            const sent=input.submit(id,bytes);
            diagnostics.send(id,command.type,world.tick,sent);
            return sent;
        },
        setHidden,
        close(){
            if(closed)return;
            recording?.finish(world,failure?'error':'exit');
            control({type:'leave'});
            closed=true;recovery.finish();
            input?.close();listeners.clear();discardLink();
        }
    };
    openLink();
    status('connecting');return api;
}
