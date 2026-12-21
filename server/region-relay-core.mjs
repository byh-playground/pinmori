import { createTickTimingWindow } from '../src/multiplayer-tick-metrics.js';
import { createRelayDiagnostics } from './multiplayer-diagnostics.mjs';
import { MULTIPLAYER_PROTOCOL, MULTIPLAYER_TICK_MS, MULTIPLAYER_CAPACITY, MULTIPLAYER_LIMITS, SNAPSHOT_MARKER, SNAPSHOT_LIMIT, COMMAND_LIMIT, REGION_REPORT_INTERVAL, MULTIPLAYER_RECOVERY_GRACE_MS, LIVE_JOIN_TAIL_TICKS, LIVE_JOIN_TAIL_PACKETS, LIVE_JOIN_TAIL_BYTES, LIVE_JOIN_WINDOW_MS, LIVE_JOIN_CAPTURE_MS } from '../src/multiplayer-protocol.js';
import { ALL_ZONES, BOARD_COUNT, ZONES_PER_BOARD, boardZones, validZones, planRegionPartitions } from '../src/multiplayer-grid.js';

// One pure input/membership coordinator, used by Node and Cloudflare Durable Objects.
const REPORT_LEAD = 12;
// Leave time to announce a shared cut before taking a region checkpoint.
// Normal inputs no longer wait extra ticks after reaching the relay.
const REGION_TRANSITION_LEAD_TICKS = 3;
const CONTROL_LIMIT = 64 * 1024;
const TRANSITION_TIMEOUT = 30000;
const HELLO_TIMEOUT = 10000;
const INPUT_PACKET_LIMIT = 1024 * 1024;
const factionSlots = [0,5,6,7,8,9,10,11];
const sorted = values => [...values].sort((a,b)=>a-b);
const same = (a,b) => a.length===b.length && a.every((x,i)=>x===b[i]);
export function createMultiplayerRelayCore({sdk, parseGuestProfile, clock: relayClock, now=Date.now, uuid=()=>crypto.randomUUID(), randomSeed=()=>crypto.getRandomValues(new Uint32Array(1))[0],onDiagnostics,commandMode='adaptive',commandOptions={},qaCommandStream=true,socketAdmission=()=>null}) {
    const { createRegionInputHost,createRegionInputRelay,createRegionTransition,createRegionBatchJournal,createRegionCommandDispatcher,encodeRegionCommands,encodeRegionCommandSeal }=sdk;
    // Wake the batch early, but don't turn the wake allowance into an input
    // delay. The open tick can still accept ordered commands until it seals.
    const BATCH_FLUSH_HEADROOM_MS=8;
    let nextPulseAt=now()+MULTIPLAYER_TICK_MS;
    const diagnostics=createRelayDiagnostics(now,onDiagnostics);
    const peers=new Map(), groups=new Map(), orphanZones=new Set(ALL_ZONES), initializedBoards=new Set(),clearedBoards=new Set();
    let seed=randomSeed(), epoch=0, serial=0, clock=0, transition=null, closed=false, entryZones=null;
    const metrics={sealedTicks:0,inputBytes:0,checkpointBytes:0,checkpointTransfers:0,transitions:0,splits:0,merges:0,abandonedZones:0,liveJoins:0,liveLeaves:0,observerRestarts:0,inputFanoutFrames:0,inputFanoutBytes:0,earlyCommandFrames:0};
    const admissionTickets=new Map();
    let privateSize=0;
    // Each reserved party has an unlisted room. Never send a party ticket in the URL.
    function reserveParty(size) {
        if(closed||privateSize||peers.size||!Number.isInteger(size)||size<2||size>MULTIPLAYER_CAPACITY)return null;
        const tickets=new Set(Array.from({length:size},()=>crypto.randomUUID()));
        if(tickets.size!==size)return null;
        const expiresAt=now()+HELLO_TIMEOUT;
        for(const ticket of tickets)admissionTickets.set(ticket,expiresAt);
        privateSize=size;
        return {tickets:[...tickets],expiresAt};
    }
    function cancelParty() {
        if(!privateSize)return;
        admissionTickets.clear();
        for(const peer of peers.values())if(peer.socket)kick(peer,'Party admission cancelled');
    }
    function pruneAdmissions() {
        const at=now();
        for(const [ticket,expiresAt] of admissionTickets)if(expiresAt<=at)admissionTickets.delete(ticket);
    }
    function admissionCount(except=null) {
        pruneAdmissions();
        return admissionTickets.size+[...peers.values()].filter(p=>p!==except&&
            (p.hello||p.holdUntil>now()||(p.socket&&p.reservedAdmission))).length;
    }
    function reserveAdmission() {
        if(closed||privateSize||admissionCount()>=MULTIPLAYER_CAPACITY)return null;
        const ticket=crypto.randomUUID(),expiresAt=now()+HELLO_TIMEOUT;
        admissionTickets.set(ticket,expiresAt);
        return {ticket,expiresAt};
    }
    const live=id=>peers.get(id)?.hello===true;
    const livePlayers=g=>g.group.players.filter(id=>live(id)&&!peers.get(id).resumePending);
    const retained=g=>g.group.players.filter(id=>live(id)||(peers.get(id)?.holdUntil??0)>now());
    const needsCheckpoint=(source,t,id)=>!source.group.players.includes(id)||t.joins.includes(id);
    const active=()=>[...peers.values()].filter(p=>p.hello);
    const send=(p,data)=>{
        if(!p||p.socket?.readyState!==1)return false;
        try {p.socket.send(data);return true;}catch{p.hello=false;try{p.socket.close();}catch{}return false;}
    };
    const control=(p,m)=>send(p,JSON.stringify(m));
    const profiles=ids=>ids.flatMap(id=>{
        const profile=peers.get(id)?.profile;
        return profile?[{id,profile}]:[];
    });
    const kick=(p,message)=>{
        if(!p)return;
        control(p,{type:'error',message});p.hello=false;p.resumeKey=null;p.holdUntil=0;
        try{p.socket.close(1008,'multiplayer');}catch{}
    };
    function deleteGroup(g, abandon=false) {
        g.dispatcher?.close();
        if(g.observer) resetObserver(g);
        g.relay.close();groups.delete(g.group.id);
        if(abandon){
            for(const id of g.group.players){
                const p=peers.get(id);
                if(p?.groupId!==g.group.id)continue;
                if(p.socket)kick(p,'No live checkpoint for this village');
                else peers.delete(id);
            }
            for(const z of g.zones)orphanZones.add(z);
            metrics.abandonedZones+=g.zones.length;
        }
    }
    function resetWorld() {
        for(const g of groups.values())deleteGroup(g);
        orphanZones.clear();for(const z of ALL_ZONES)orphanZones.add(z);
        initializedBoards.clear();clearedBoards.clear();seed=randomSeed();clock=0;entryZones=null;transition=null;
    }
    function nextEpoch() {
        if(epoch>=2**20-1)throw new Error('Region namespace exhausted');
        return ++epoch;
    }
    function makeTarget(players,zones) {
        const e=nextEpoch();
        return {group:{id:'region-'+e,epoch:e,hostId:'relay',hostKind:'server',players:[...players].sort()},zones:sorted(zones)};
    }
    function sourceOwner(z) { for(const g of groups.values())if(g.zoneSet.has(z))return g;return null; }
    function sourceForPlayer(id){return groups.get(peers.get(id)?.groupId);}
    function desiredZones(g){return [...new Set([...(g.report?.required??[]),...(g.report?.players.flatMap(p=>p.zones)??[])])];}
    function gatherSources(initial,requested=[]) {
        const sources=new Set(initial), needed=new Set(requested);
        let changed=true;
        while(changed){
            changed=false;
            for(const g of sources)for(const z of desiredZones(g))if(!needed.has(z)){needed.add(z);changed=true;}
            for(const z of needed){const owner=sourceOwner(z);if(owner&&!sources.has(owner)){sources.add(owner);changed=true;}}
        }
        const reset=new Set();
        // Abandoned unoccupied ecology is regenerated only on demand. A previously
        // uninitialized board remains an indivisible authority allocation.
        for(const z of needed)if(orphanZones.has(z)) {
            const board=Math.floor(z/ZONES_PER_BOARD);
            for(const cell of boardZones(board))if(orphanZones.has(cell))reset.add(cell);
        }
        return {sources:[...sources].sort((a,b)=>a.group.epoch-b.group.epoch),resetZones:sorted(reset)};
    }
    function abort() {
        const t=transition;if(!t)return;
        t.sdkTransition?.abort();
        for(const id of t.participants)control(peers.get(id),{type:'abort',transitionId:t.id});
        for(const source of t.sources)source.host.resume();
        transition=null;
    }
    function startTransition({sources,partitions,joins=[],leaves=[],resetZones=[],kind,initialTick=0}) {
        if(transition)throw new Error('Transition already active');
        const survivors=sources.flatMap(livePlayers).sort();
        const participants=new Set([...survivors,...joins]);
        if(!participants.size)throw new Error('Empty transition');
        const tick=sources.length?Math.max(...sources.map(g=>g.host.nextTick))+REGION_TRANSITION_LEAD_TICKS:initialTick;
        const reporters=new Map(sources.map(g=>[g.group.id,livePlayers(g)[0]]));
        if(sources.some(g=>!reporters.get(g.group.id)))throw new Error('Source has no state holder');
        const resetEpoch=resetZones.length?nextEpoch():null;
        const targets=partitions.map(p=>makeTarget(p.players,p.zones));
        const sdkTransition=sources.length?createRegionTransition({id:'change-'+(serial+1),tick,
            sources:sources.map(g=>({group:g.group,reporterId:reporters.get(g.group.id)})),
            targets:targets.map(t=>({group:t.group,sourceIds:sources.map(g=>g.group.id),readyPlayers:t.group.players.filter(id=>participants.has(id))}))}):null;
        const id=++serial;
        transition={id,kind,sources,targets,tick,joins,leaves,resetZones,resetEpoch,participants,reporters,sdkTransition,
            ready:new Set(),staged:new Set(),sent:new Set(),phase:sources.length?'boundary':'stage',deadline:now()+TRANSITION_TIMEOUT};
        for(const source of sources){
            resetObserver(source);
            source.host.stopAt(tick);
        }
        if(sources.length)for(const player of survivors)control(peers.get(player),{type:'prepare',transitionId:id,tick});
        else stage();
    }
    function plan() {
        const pending=active().filter(p=>!p.groupId).map(p=>p.id).sort();
        if(!groups.size){
            if(!pending.length||(privateSize&&pending.length!==privateSize))return;
            resetWorld();
            const used=new Set();for(const id of pending){const p=peers.get(id);p.factionId=factionSlots.find(f=>!used.has(f));used.add(p.factionId);}
            startTransition({sources:[],partitions:[{players:pending,zones:ALL_ZONES}],joins:pending,kind:'initial'});
            return;
        }
        if ([...groups.values()].some(g=>g.activation||g.departure)) return;
        for(const g of groups.values()){
            if(g.observer?.returning)continue;
            const players=retained(g);
            const leaves=g.group.players.filter(id=>!players.includes(id));
            if(leaves.length){
                resetObserver(g,true);
                for(const id of leaves){
                    g.inputLinks.get(id)?.();
                    g.inputLinks.delete(id);
                }
                // Preserve all commands already announced, including a guarded
                // reservation beyond the open tick. No transition barrier.
                g.departure={tick:Math.max(g.host.nextTick+1,(g.host.lastPendingTick??0)+1),players,leaves};
            }
        }
        if([...groups.values()].some(g=>g.departure))return;
        for(const g of groups.values()){
            if(!g.report||g.observer?.returning)continue;
            const wanted=desiredZones(g);
            if(wanted.every(z=>g.zoneSet.has(z)))continue;
            const {sources,resetZones}=gatherSources([g],wanted);
            if(sources.some(source=>source.observer?.returning))continue;
            const zones=sorted(new Set([...sources.flatMap(s=>s.zones),...resetZones]));
            startTransition({sources,partitions:[{players:sources.flatMap(retained),zones}],resetZones,kind:sources.length>1?'merge':'claim'});
            return;
        }
        for(const g of groups.values()){
            if(g.observer?.returning)continue;
            const joins=g.group.players.filter(id=>live(id)&&peers.get(id).resumePending);
            if(joins.length){
                startTransition({sources:[g],partitions:[{players:retained(g),zones:g.zones}],joins,kind:'resume'});
                return;
            }
        }
        for(const g of groups.values()){
            if(!g.report||g.observer?.returning||g.group.players.length<2)continue;
            let partitions;
            try{partitions=planRegionPartitions(g.report.players,g.zones,g.report.links,[...initializedBoards]);}catch{continue;}
            if(partitions.length>1&&partitions.every(part=>part.players.some(id=>live(id)&&!peers.get(id).resumePending))){startTransition({sources:[g],partitions,kind:'split'});return;}
        }
    }
    function sendInputFrame(p,data,early=false){
        const ok=p.socket?.readyState===1&&(p.socket.bufferedAmount??0)<=INPUT_PACKET_LIMIT&&send(p,data);
        if(ok){metrics.inputFanoutFrames++;metrics.inputFanoutBytes+=data.length;if(early)metrics.earlyCommandFrames++;}
        return ok;
    }
    function attachInput(g,p) {
        p.streamFrom=null;
        const detach=g.relay.attach(p.id,{
            send(data){
                if(!p.hello||p.resumePending||!p.socket)return true;
                const seal=g.streamSeal;
                const ok=sendInputFrame(p,seal&&p.streamFrom!==null&&seal.from>=p.streamFrom?seal.frame:data);
                diagnostics.send(p.id,ok);
                return ok;
            },
            subscribe(fn){p.listeners.add(fn);return()=>p.listeners.delete(fn);}
        });
        g.inputLinks.set(p.id,detach);
    }
    function usedFactions() {
        return new Set([
            ...[...groups.values()].flatMap(retained).map(id=>peers.get(id)?.factionId),
            ...[...groups.values()].flatMap(g=>g.activation?[g.activation.faction]:[]),
        ]);
    }
    function resetObserver(g,restart=false) {
        const o=g.observer;
        if(!o)return;
        g.observer=null;
        if(o.peer.observer===g)o.peer.observer=null;
        if(o.peer.hello){
            if(o.returning){
                o.peer.tabReturn=null;
                control(o.peer,{type:'tab-resume-keep',id:o.id});
            }else control(o.peer,{type:'observe-reset',id:o.id});
            if(restart)metrics.observerRestarts++;
        }
    }
    function observe() {
        for(const p of active()){
            if(p.groupId||transition?.joins.includes(p.id))continue;
            if(now()-p.joinStartedAt>LIVE_JOIN_WINDOW_MS){
                if(p.observer?.activation?.phase==='published')continue;
                if(p.observer)resetObserver(p.observer);
                kick(p,p.retryAfter.size?'No free starting position':'Multiplayer catch-up timed out');
            }
        }
        for(const g of groups.values()){
            const o=g.observer;
            if(!o||g.activation)continue;
            if(!o.peer.hello||!live(o.donor))resetObserver(g,true);
            else if(o.returning&&now()>o.captureDeadline)resetObserver(g);
            else if(!o.forward&&now()>o.captureDeadline)rejectDonor(g,o);
        }
        if(!entryZones||transition)return;
        const p=active().find(peer=>!peer.groupId&&!peer.observer);
        if(!p)return;
        const sources=[...groups.values()].map(g=>({g,overlap:entryZones.filter(z=>g.zoneSet.has(z)).length}))
            .filter(source=>source.overlap>0)
            .sort((a,b)=>b.overlap-a.overlap||a.g.group.epoch-b.g.group.epoch);
        if(!sources.length&&entryZones.every(z=>orphanZones.has(z))){
            const used=usedFactions();
            const faction=factionSlots.find(id=>!used.has(id));
            if(faction===undefined)return;
            // No incumbent owns these starting zones. Create a separate seeded group.
            p.factionId=faction;
            startTransition({sources:[],partitions:[{players:[p.id],zones:boardZones(0).filter(z=>orphanZones.has(z))}],
                joins:[p.id],kind:'cold-entry',initialTick:clock});
            return;
        }
        const g=sources.find(({g})=>!g.observer&&!g.activation&&!g.departure&&g.reportTick>=g.lastMembershipTick&&
            (p.retryAfter.get(g.group.epoch)??0)<=now())?.g;
        if(!g)return;
        if(g.wireGroup.players.length+g.admissions.length>=MULTIPLAYER_LIMITS.maxPlayers){
            // The wire indices never change within an epoch. Reclaim them using
            // the existing checkpoint path only when another admission needs space.
            startTransition({sources:[g],partitions:[{players:retained(g),zones:g.zones}],kind:'wire-renew'});
            return;
        }
        const donor=livePlayers(g).find(id=>!peers.get(id).hidden&&(peers.get(id)?.appliedTick??-1)>=g.lastMembershipTick&&
            (g.donorCooldown.get(id)??0)<=now());
        if(!donor)return;
        const o={id:++serial,peer:p,donor,minTick:g.lastMembershipTick,forward:false,captureDeadline:now()+LIVE_JOIN_CAPTURE_MS};
        g.observer=o;p.observer=g;
        control(p,{type:'observe-start',id:o.id,epoch:g.group.epoch});
        control(peers.get(donor),{type:'observe-capture',id:o.id,epoch:g.group.epoch,minTick:o.minTick});
    }
    function rejectDonor(g,o) {
        g.donorCooldown.set(o.donor,now()+LIVE_JOIN_WINDOW_MS);
        resetObserver(g,true);
    }
    function sendObservedSnapshot(donor,bytes,id,epoch) {
        const g=sourceForPlayer(donor.id),o=g?.observer;
        if(!o||o.id!==id||o.donor!==donor.id||g.group.epoch!==epoch||o.forward)return false;
        if(o.snapshotTick===undefined)return true;
        const tail=g.journal.readFrom(o.snapshotTick);
        if(!tail){rejectDonor(g,o);return true;}
        if(o.returning)o.peer.streamFrom=null;
        const meta={type:'observe-snapshot',id,epoch,tick:o.snapshotTick,group:g.wireGroup,
            admissions:g.admissions.filter(a=>a.tick<=o.snapshotTick),
            members:g.group.players};
        if(!control(o.peer,meta)||!send(o.peer,bytes)){resetObserver(g);return true;}
        metrics.checkpointTransfers++;metrics.checkpointBytes+=bytes.length;
        for(const batch of tail)if(!send(o.peer,batch)){resetObserver(g);return true;}
        o.forward=true;
        if(o.returning)control(o.peer,{type:'tab-resume-ready',id:o.id});
        return true;
    }
    function scheduleObserver(p,m) {
        const g=p.observer,o=g?.observer;
        if(!o||o.id!==m.id||o.peer!==p||!o.forward||m.epoch!==g.group.epoch||
            g.activation||g.departure||transition||!Number.isSafeInteger(m.tick)||
            m.tick<o.snapshotTick||m.tick>g.host.nextTick||g.host.nextTick-m.tick>3)return;
        const used=usedFactions();
        const faction=factionSlots.find(id=>!used.has(id));
        if(faction===undefined)return;
        g.activation={tick:g.host.nextTick+REGION_TRANSITION_LEAD_TICKS,phase:'scheduled',peer:p,faction};
        control(p,{type:'observe-scheduled',id:o.id,tick:g.activation.tick});
    }
    function publishActivation(g,target) {
        const a=g.activation;
        if(!a||a.phase!=='scheduled'||target<=a.tick)return;
        if(!a.peer.hello){g.activation=null;resetObserver(g);return;}
        const notice={type:'activate-at',epoch:g.group.epoch,tick:a.tick,playerId:a.peer.id,faction:a.faction};
        a.phase='published';
        for(const id of g.group.players)control(peers.get(id),notice);
        control(a.peer,notice);
    }
    function confirmActivation(g,m) {
        const a=g.activation;
        if(a?.phase!=='published'||m.tick<=a.tick)return;
        const ids=m.report?.players?.map(x=>x.id).sort();
        if(!ids)return;
        const expected=[...g.group.players,a.peer.id].sort();
        if(!same(ids,expected)&&!same(ids,g.group.players))return;
        const p=a.peer;
        g.activation=null;
        if(!same(ids,expected)){
            p.retryAfter.set(g.group.epoch,now()+2500);
            resetObserver(g,true);
            return;
        }
        // Authorize input only once a playing replica has actually created the new village.
        const tick=g.host.nextTick;
        g.host.authorizePlayerAt(p.id,tick);
        g.admissions.push({playerId:p.id,tick});
        g.lastMembershipTick=tick;
        g.group={...g.group,players:expected};
        p.groupId=g.group.id;p.factionId=a.faction;p.appliedTick=a.tick+1;
        const notice={type:'member-ready',epoch:g.group.epoch,tick,playerId:p.id,profiles:profiles(expected)};
        for(const id of expected)control(peers.get(id)??{},notice);
        if(p.hello)attachInput(g,p);
        g.observer=null;p.observer=null;
        metrics.liveJoins++;
    }

    function publishDeparture(g,target) {
        const d=g.departure;
        if(!d||target<=d.tick)return;
        const notice={type:'depart-at',epoch:g.group.epoch,tick:d.tick,players:d.leaves};
        for(const id of d.players)control(peers.get(id),notice);
        g.group={...g.group,players:d.players};
        g.lastMembershipTick=d.tick+1;
        g.report=null;
        g.departure=null;
        for(const id of d.leaves)g.donorCooldown.delete(id);
        metrics.liveLeaves+=d.leaves.length;
    }

    function stage() {
        const t=transition;
        // The actual boundary may differ from the earlier report. Never split
        // a now-coupled NPC shard, moving cargo, shot, or player footprint.
        if(t.kind==='split'){
            const source=t.sources[0];
            let latest;
            try{latest=planRegionPartitions(source.report.players,source.zones,source.report.links,[...initializedBoards]);}catch{abort();return;}
            const planned=t.targets.map(x=>({players:x.group.players,zones:x.zones}));
            if(JSON.stringify(latest)!==JSON.stringify(planned)){abort();return;}
        }
        t.phase='stage';
        for(const source of t.sources)t.sdkTransition.confirmSource(source.group.id,t.reporters.get(source.group.id),t.tick);
        const sources=t.sources.map(g=>({id:g.group.id,epoch:g.group.epoch,players:g.group.players}));
        const factions=Object.fromEntries(t.joins.map(id=>[id,peers.get(id).factionId]));
        for(const target of t.targets)for(const id of target.group.players)if(t.participants.has(id))control(peers.get(id),{
            type:'stage',transitionId:t.id,group:target.group,zones:target.zones,tick:t.tick,seed,
            ...(t.kind==='cold-entry'&&{coldEntry:true,clearedBoards:sorted(clearedBoards)}),
            sources,joinIds:t.joins,leaveIds:t.leaves,factions,resetZones:t.resetZones,resetEpoch:t.resetEpoch,initializedBoards:[...initializedBoards].sort((a,b)=>a-b)
        });
        for(const source of t.sources){
            const receivers=[...t.participants].filter(id=>needsCheckpoint(source,t,id));
            if(receivers.length)control(peers.get(t.reporters.get(source.group.id)),{type:'snapshot-request',transitionId:t.id,sourceEpoch:source.group.epoch,tick:t.tick});
        }
    }
    function commit() {
        const t=transition;
        t.sdkTransition?.commit();
        for(const g of t.sources)deleteGroup(g);
        for(const target of t.targets){
            const {group,zones}=target;
            const host=createRegionInputHost({group,tick:t.tick,options:MULTIPLAYER_LIMITS});
            const receiveInput=host.receiveInput.bind(host);
            let g;
            const dispatcher=qaCommandStream?createRegionCommandDispatcher({
                ...commandOptions, now, mode:commandMode,
                deadline:at=>Math.max(at,nextPulseAt-BATCH_FLUSH_HEADROOM_MS),
                dispatch(entries){
                    const rows=[];
                    for(const {id,packet,socket} of entries){
                        const peer=peers.get(id);
                        if(!peer?.hello||peer.socket!==socket||peer.resumePending||!g.inputLinks.has(id))continue;
                        const tick=receiveInput(id,packet);
                        diagnostics.input(id,group.epoch,packet.sequence,tick);
                        if(!Number.isSafeInteger(tick))continue;
                        const order=g.streamCounts.get(tick)??0;
                        g.streamCounts.set(tick,order+1);
                        rows.push({tick,order,playerIndex:host.playerIndex(id),sequence:packet.sequence,payload:new Uint8Array(packet.payload)});
                    }
                    if(!rows.length)return;
                    const frame=encodeRegionCommands(group.epoch,rows);
                    for(const peerId of g.inputLinks.keys()){
                        const p=peers.get(peerId);
                        if(p?.hello&&!p.resumePending&&p.streamFrom!==null&&p.streamFrom<=rows[0].tick&&!sendInputFrame(p,frame,true)){
                            try{p.socket?.close(1012,'Input transport unavailable');}catch{}
                        }
                    }
                },
            }):null;
            host.receiveInput=(id,packet)=>{
                if(dispatcher){
                    const peer=peers.get(id);
                    // 32-bit stream sequence matches the app's bounded lifetime.
                    if(!peer?.socket||!Number.isSafeInteger(packet.sequence)||packet.sequence<0||packet.sequence>0xffffffff||
                        !(packet.payload instanceof Uint8Array)||!packet.payload.length||packet.payload.length>COMMAND_LIMIT)return false;
                    return dispatcher.enqueue({id,packet,socket:peer.socket},g.inputLinks.size);
                }
                const tick=receiveInput(id,packet);
                diagnostics.input(id,group.epoch,packet.sequence,tick);
                return tick;
            };
            const relay=createRegionInputRelay({host,onPeerError:(_error,id)=>{
                // A transport failure can still qualify for the existing resume lease.
                try{peers.get(id)?.socket?.close(1012,'Input transport unavailable');}catch{}
            }});
            g={group,wireGroup:group,host,relay,dispatcher,zones,zoneSet:new Set(zones),report:null,reportTick:t.tick,
                streamSeal:null,streamCounts:new Map(),publishAt:null,publishTiming:createTickTimingWindow(),
                journal:createRegionBatchJournal({group,maxTicks:LIVE_JOIN_TAIL_TICKS,maxPackets:LIVE_JOIN_TAIL_PACKETS,maxBytes:LIVE_JOIN_TAIL_BYTES}),
                observer:null,activation:null,departure:null,admissions:[],lastMembershipTick:t.tick,donorCooldown:new Map(),inputLinks:new Map()};
            groups.set(group.id,g);
            for(const z of zones)orphanZones.delete(z);
            const visibleProfiles=profiles(group.players);
            for(const id of group.players){
                const p=peers.get(id);if(!p)continue;
                p.groupId=group.id;
                if(!p.hello||!p.socket||!t.participants.has(id))continue;
                p.resumePending=false;p.holdUntil=0;
                p.appliedTick=t.tick;
                attachInput(g,p);
                control(p,{type:'commit',transitionId:t.id,epoch:group.epoch,profiles:visibleProfiles});
            }
        }
        clock=Math.max(clock,t.tick);
        metrics.transitions++;if(t.kind==='split')metrics.splits++;if(t.sources.length>1)metrics.merges++;
        transition=null;
    }
    function forwardInputs() {
        // Early flushes never advance the tick. Flush before a seal as well
        // so ordered commands still belong to the open tick.
        for(const g of groups.values()){g.dispatcher?.flush();g.dispatcher?.sample();}
    }
    function sealTick() {
        if(closed)return;
        nextPulseAt=now()+MULTIPLAYER_TICK_MS;
        diagnostics.flush(clock,groups.values(),transition,!active().length);
        for(const p of peers.values())if(p.socket&&!p.hello&&now()-p.connectedAt>HELLO_TIMEOUT)kick(p,'Handshake timeout');
        if(transition&&[...transition.participants].some(id=>!live(id)))abort();
        for(const g of [...groups.values()])if(!livePlayers(g).length)deleteGroup(g,true);
        if(!groups.size&&!active().length&&!transition){if(entryZones)resetWorld();return;}
        // A lone connected player is the entire simulation. Do not accrue clock
        // debt while their browser is hidden. Let admissions/transitions settle first.
        const occupants=active();
        if(groups.size&&!transition&&occupants.length===1&&occupants[0].hidden&&
            ![...groups.values()].some(g=>g.activation||g.departure||g.observer))return;
        if(groups.size)clock++;
        if(!transition)plan();
        observe();
        for(const p of peers.values()){
            if(!p.socket&&p.holdUntil<=now()&&!sourceForPlayer(p.id)?.group.players.includes(p.id))peers.delete(p.id);
        }
        const t=transition;
        for(const g of groups.values()){
            const boundary=t?.sources.includes(g)?t.tick:Infinity;
            const target=Math.min(clock,boundary,g.reportTick+REPORT_LEAD,g.host.nextTick+4);
            if(boundary!==Infinity)g.publishAt=null;
            if(target>g.host.nextTick){
                const count=target-g.host.nextTick;
                publishActivation(g,target);
                publishDeparture(g,target);
                if(qaCommandStream){
                    const from=g.host.nextTick;
                    let commands=0;
                    for(let tick=from;tick<target;tick++){commands+=g.streamCounts.get(tick)??0;g.streamCounts.delete(tick);}
                    g.streamSeal={from,frame:encodeRegionCommandSeal(g.group.epoch,from,target,commands)};
                }
                const {packet,bytes}=g.relay.publish(target);
                g.streamSeal=null;
                if(boundary===Infinity){
                    const published=now();
                    if(g.publishAt!==null)g.publishTiming.record(published-g.publishAt);
                    g.publishAt=published;
                }
                g.journal.append(packet,bytes);
                const o=g.observer;
                if(!o?.returning&&o?.forward&&(!o.peer.socket||(o.peer.socket.bufferedAmount??0)>LIVE_JOIN_TAIL_BYTES||!send(o.peer,bytes))){
                    // Once the event was published, incumbents must all apply it.
                    // A disconnected entrant then follows ordinary deterministic leave.
                    if(g.activation?.phase==='published')kick(o.peer,'Multiplayer catch-up connection interrupted');
                    else if(g.activation?.phase==='scheduled')g.activation=null;
                    resetObserver(g,true);
                }
                diagnostics.sealed(g.group,packet);metrics.sealedTicks+=count;
            }
        }
        if(!t||t!==transition)return;
        if(now()>t.deadline){
            const missing=[...t.participants].filter(id=>t.phase==='stage'?!t.staged.has(id):!t.joins.includes(id)&&!t.ready.has(id));
            abort();for(const id of missing)kick(peers.get(id),'Region transition timeout');return;
        }
        if(t.phase==='boundary'&&t.sources.every(g=>g.host.nextTick===t.tick)&&
            [...t.participants].every(id=>t.joins.includes(id)||t.ready.has(id)))stage();
        if(t===transition&&t.phase==='stage'&&[...t.participants].every(id=>t.staged.has(id)))commit();
    }
    function report(p,m) {
        const g=sourceForPlayer(p.id);if(!g||m.epoch!==g.group.epoch||!Number.isSafeInteger(m.tick)||m.tick<g.reportTick||m.tick>g.host.nextTick)return;
        const r=m.report;
        if(!r||!Array.isArray(r.players)||r.players.length>MULTIPLAYER_CAPACITY||
            r.players.some(x=>!x||typeof x.id!=='string'||!validZones(x.zones)||!validZones(x.hard))||
            !validZones(r.required)||!validZones(r.entryZones)||
            !Array.isArray(r.links)||r.links.length>ALL_ZONES.length||r.links.some(x=>!validZones(x))||
            !Array.isArray(r.initializedBoards)||r.initializedBoards.some(i=>!Number.isInteger(i)||i<0||i>=BOARD_COUNT)||
            !Array.isArray(r.clearedBoards)||r.clearedBoards.some(i=>!Number.isInteger(i)||i<0||i>=BOARD_COUNT))throw new Error('Invalid region report');
        // Older reports can still arrive while other replicas apply the scheduled activation.
        if(g.activation?.phase==='published'&&m.tick>g.activation.tick)confirmActivation(g,m);
        if(m.tick<g.lastMembershipTick)return;
        if(!same(r.players.map(x=>x.id).sort(),g.group.players))throw new Error('Invalid region roster report');
        // Accept the newest deterministic boundary from any actual replica;
        // the relay never waits for all peers to submit positions or inputs.
        if(m.tick===g.reportTick&&g.report&&JSON.stringify(g.report)!==JSON.stringify(r))throw new Error('Region metadata mismatch at equal tick');
        g.report=r;g.reportTick=m.tick;entryZones=r.entryZones;p.appliedTick=m.tick;
        for(const board of r.initializedBoards)initializedBoards.add(board);
        for(const board of r.clearedBoards)clearedBoards.add(board);
    }
    function receive(p,data) {
        try{
            if(typeof data!=='string'){
                if(!p.hello)return;
                const bytes=data instanceof Uint8Array?data:new Uint8Array(data);
                if(bytes[0]===SNAPSHOT_MARKER){
                    if(bytes.length<9||bytes.length>SNAPSHOT_LIMIT)throw new Error('Invalid checkpoint size');
                    const header=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
                    const id=header.getUint32(1),sourceEpoch=header.getUint32(5),t=transition;
                    if(sendObservedSnapshot(p,bytes,id,sourceEpoch))return;
                    if(!t||t.id!==id)return;
                    const source=t.sources.find(g=>g.group.epoch===sourceEpoch);
                    if(t.phase!=='stage'||!source||t.reporters.get(source.group.id)!==p.id||t.sent.has(sourceEpoch))throw new Error('Unexpected checkpoint');
                    t.sent.add(sourceEpoch);
                    for(const player of t.participants)if(needsCheckpoint(source,t,player)&&send(peers.get(player),bytes)){
                        metrics.checkpointTransfers++;metrics.checkpointBytes+=bytes.length;
                    }
                    return;
                }
                if(bytes.length>INPUT_PACKET_LIMIT)throw new Error('Input packet too large');
                metrics.inputBytes+=bytes.length;diagnostics.packet(p.id,bytes.length);for(const fn of p.listeners)fn(bytes);return;
            }
            if(data.length>CONTROL_LIMIT)throw new Error('Control packet too large');
            const m=JSON.parse(data);
            if(!p.hello)return;
            if(m.type==='net-ping'){
                const time=now(),nonce=m.nonce;
                if(!p.netDiagnostics||!Number.isSafeInteger(nonce)||nonce<1||
                    (p.lastPingAt!==null&&time-p.lastPingAt<2500))return;
                p.lastPingAt=time;
                const g=sourceForPlayer(p.id);
                let region;
                if(g){
                    const epoch=g.group.epoch, confirmedTick=g.host.nextTick;
                    const previous=p.badgeProbe?.epoch===epoch?p.badgeProbe:null;
                    const seconds=previous?(time-previous.at)/1000:0;
                    const onBoundary=transition?.sources.includes(g)&&confirmedTick>=transition.tick;
                    const gate=onBoundary?'transition':clock>confirmedTick&&confirmedTick>=g.reportTick+REPORT_LEAD?'report':null;
                    region={epoch,confirmedTick,clock,gate,
                        tps:seconds>0?(confirmedTick-previous.confirmedTick)/seconds:null,
                        clockTps:seconds>0?(clock-previous.clock)/seconds:null,
                        publishP99Ms:g.publishTiming.snapshot().p99Ms,
                        queueMaxMs:g.dispatcher?.snapshot().maxWaitMs??null,
                    };
                    p.badgeProbe={epoch,confirmedTick,clock,at:time};
                }
                control(p,{type:'net-pong',nonce,...(region&&{region})});
                diagnostics.client(p.id,m.stats);
                return;
            }
            if(m.type==='leave'){p.resumeKey=null;p.holdUntil=0;return;}
            if(m.type==='tab-visibility'&&p.tabVisibility&&typeof m.hidden==='boolean'){
                p.hidden=m.hidden;
                if(p.hidden)return;
                const g=sourceForPlayer(p.id);
                if(!g||!Number.isSafeInteger(m.tick)||m.tick<0)return;
                // A short gap keeps the existing replica. For longer gaps, capture
                // the shared state from a foreground peer without sealing a boundary.
                const donor=livePlayers(g).find(id=>id!==p.id&&!peers.get(id).hidden&&
                    (peers.get(id).appliedTick??-1)>=g.lastMembershipTick);
                if(!g.observer&&!g.activation&&!g.departure&&!transition&&donor&&
                    (m.stale===true||g.host.nextTick-m.tick>REGION_REPORT_INTERVAL)){
                    const o={id:++serial,peer:p,donor,minTick:g.host.nextTick,forward:false,
                        returning:true,captureDeadline:now()+LIVE_JOIN_CAPTURE_MS};
                    g.observer=o;p.observer=g;p.tabReturn=o.id;
                    control(p,{type:'tab-resume-start',id:o.id,epoch:g.group.epoch});
                    control(peers.get(donor),{type:'observe-capture',id:o.id,epoch:g.group.epoch,minTick:o.minTick});
                }else if(!p.tabReturn)control(p,{type:'tab-resume-keep'});
                return;
            }
            if(m.type==='tab-resume-applied'){
                const g=sourceForPlayer(p.id), o=g?.observer;
                if(o?.returning&&o.peer===p&&o.forward&&o.id===m.id){
                    g.observer=null;p.observer=null;p.tabReturn=null;
                }
                return;
            }
            if(m.type==='command-stream-ready'){
                const g=sourceForPlayer(p.id);
                if(qaCommandStream&&p.commandStream&&g?.group.epoch===m.epoch&&g.inputLinks.has(p.id)&&p.streamFrom===null){
                    // The next open tick may already have accepted commands.
                    p.streamFrom=g.host.nextTick+1;
                }
                return;
            }
            if(m.type==='region-report'){report(p,m);return;}
            if(m.type==='observe-ready'){scheduleObserver(p,m);return;}
            if(m.type==='observe-retry'){
                if(p.observer?.observer?.id===m.id&&!p.observer.activation)resetObserver(p.observer,true);
                return;
            }
            if(m.type==='observe-capture-failed'){
                const g=sourceForPlayer(p.id),o=g?.observer;
                if(o?.id===m.id&&o.donor===p.id&&m.epoch===g.group.epoch&&!o.forward)rejectDonor(g,o);
                return;
            }
            if(m.type==='observe-captured'){
                const g=sourceForPlayer(p.id),o=g?.observer;
                if(o?.id===m.id&&o.donor===p.id&&m.epoch===g.group.epoch&&
                    Number.isSafeInteger(m.tick)&&m.tick>=o.minTick&&m.tick<=g.host.nextTick)o.snapshotTick=m.tick;
                return;
            }
            const t=transition;if(!t||m.transitionId!==t.id||!t.participants.has(p.id))return;
            if(m.type==='boundary'&&t.phase==='boundary'&&m.tick===t.tick&&!t.joins.includes(p.id))t.ready.add(p.id);
            if(m.type==='staged'&&t.phase==='stage'){
                const target=t.targets.find(g=>g.group.players.includes(p.id));
                if(!target||m.epoch!==target.group.epoch)throw new Error('Wrong target epoch');
                t.sdkTransition?.ready(target.group.id,p.id,t.tick);t.staged.add(p.id);
            }
        }catch(error){kick(p,error.message||'Invalid multiplayer packet');}
    }
    function connect(socket) {
        const admission=socketAdmission(socket);
        pruneAdmissions();
        if(admission?.ticket&&!admissionTickets.delete(admission.ticket)){
            socket.close(1013,'Admission expired');return false;
        }
        if(closed||peers.size>=2*MULTIPLAYER_CAPACITY){socket.close(1013,'Region full');return false;}
        let p={id:uuid(),socket,hello:false,reservedAdmission:!!admission?.ticket,connectedAt:now(),groupId:null,factionId:null,
            listeners:new Set(),netDiagnostics:false,commandStream:false,lastPingAt:null,resumeKey:null,resumePending:false,holdUntil:0,
            observer:null,joinStartedAt:now(),appliedTick:0,retryAfter:new Map(),tabVisibility:false,hidden:false,tabReturn:null};
        peers.set(p.id,p);socket.binaryType='arraybuffer';
        function offline(){
            if(p.socket!==socket)return;
            const g=sourceForPlayer(p.id);
            p.socket=null;p.hello=false;p.listeners.clear();
            if(p.observer&&!p.observer.activation)resetObserver(p.observer);
            if(p.observer?.activation?.peer===p)return;

            if(p.resumeKey&&g?.group.players.includes(p.id)&&!p.resumePending&&livePlayers(g).length){
                p.holdUntil=now()+MULTIPLAYER_RECOVERY_GRACE_MS;
            }else{
                peers.delete(p.id);
            }
        }
        socket.addEventListener('message',event=>{
            if(p.socket!==socket)return;
            if(!p.hello&&typeof event.data==='string'&&event.data.length<=CONTROL_LIMIT){
                let m;
                try{m=JSON.parse(event.data);}catch{return kick(p,'Invalid multiplayer hello');}
                if(m?.type==='hello'){
                    if(m.version!==MULTIPLAYER_PROTOCOL)return kick(p,'Version mismatch');
                    if(admission?.resumeOnly&&m.resume===undefined)return kick(p,'Recovery credential required');
                    if(admission?.party){
                        pruneAdmissions();
                        if(!privateSize||m.resume!==undefined||!admissionTickets.delete(m.partyTicket))return kick(p,'Invalid party seat');
                        p.reservedAdmission=true;
                    }else if(m.partyTicket!==undefined||(privateSize&&!admission?.resumeOnly))return kick(p,'Private expedition requires a seat');
                    if(m.resume!==undefined){
                        const old=typeof m.resume==='string'&&m.resume.length>0
                            ? [...peers.values()].find(q=>q!==p&&q.resumeKey===m.resume)
                            : null;
                        const g=old&&sourceForPlayer(old.id);
                        if(!old||!g||(!old.hello&&old.holdUntil<=now())||
                            !livePlayers(g).some(id=>id!==old.id)){
                            return kick(p,'No live checkpoint for this village');
                        }
                        const previous=old.socket;
                        if(transition?.participants.has(old.id))abort();
                        peers.delete(p.id);
                        p=old;p.socket=socket;p.hello=true;p.resumeKey=null;p.resumePending=true;
                        p.listeners.clear();
                        try{previous?.close();}catch{}
                        p.netDiagnostics=m.netDiagnostics===1;p.commandStream=qaCommandStream&&m.commandStream===1;p.lastPingAt=null;
                        p.tabVisibility=m.tabVisibility===1;p.hidden=false;p.tabReturn=null;
                        control(p,{type:'welcome',id:p.id,resumed:true,...(admission?.channel&&{channel:admission.channel}),...(p.tabVisibility&&{tabVisibility:1}),...(p.netDiagnostics&&{netDiagnostics:1}),...(p.commandStream&&{commandStream:1})});
                        return;
                    }
                    if(admissionCount(p)>=MULTIPLAYER_CAPACITY){
                        return kick(p,'Region full');
                    }
                    p.profile=parseGuestProfile(m.profile);
                    p.hello=true;p.joinStartedAt=now();p.netDiagnostics=m.netDiagnostics===1;p.commandStream=qaCommandStream&&m.commandStream===1;
                    if(m.recovery===1)p.resumeKey=crypto.randomUUID()+crypto.randomUUID();
                    p.tabVisibility=m.tabVisibility===1;
                    control(p,{type:'welcome',id:p.id,...(admission?.channel&&{channel:admission.channel}),...(p.tabVisibility&&{tabVisibility:1}),...(p.netDiagnostics&&{netDiagnostics:1}),...(p.commandStream&&{commandStream:1}),...(p.resumeKey&&{resumeKey:p.resumeKey})});
                    return;
                }
            }
            receive(p,event.data);
        });
        socket.addEventListener('error',()=>{offline();try{socket.close();}catch{}});
        socket.addEventListener('close',offline);
        return true;
    }
    const pulse = relayClock?.createPulse({ forwardInputs, sealTick }) ?? (() => { forwardInputs(); sealTick(); });
    return {connect,pulse,reserveAdmission,reserveParty,cancelParty,get size(){return peers.size;},get metrics(){return {...metrics,players:[...groups.values()].reduce((n,g)=>n+g.group.players.length,0),groups:groups.size,tick:clock,dispatch:[...groups.values()].map(g=>g.dispatcher?.snapshot()).filter(Boolean)};},
        close(){diagnostics.flush(clock,groups.values(),transition,true);closed=true;admissionTickets.clear();if(transition)abort();for(const g of [...groups.values()])deleteGroup(g);for(const p of peers.values())try{p.socket?.close();}catch{}peers.clear();}};
}
