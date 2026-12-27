import { LiveRegionMembership, RegionRoster } from './live-region-membership.mjs';
import { RelayCounters } from './relay-counters.mjs';
import { RelayPeers, RELAY_CONTROL_LIMIT } from './relay-peers.mjs';
import { RelayAdmissions } from './relay-admissions.mjs';
import { TickTimingWindow } from '../src/multiplayer-tick-metrics.js';
import { RelayDiagnostics } from './multiplayer-diagnostics.mjs';
import { MULTIPLAYER_TICK_MS, MULTIPLAYER_CAPACITY, MULTIPLAYER_LIMITS, SNAPSHOT_MARKER, SNAPSHOT_LIMIT, COMMAND_LIMIT, REGION_REPORT_INTERVAL, LIVE_JOIN_TAIL_TICKS, LIVE_JOIN_TAIL_PACKETS, LIVE_JOIN_TAIL_BYTES, LIVE_JOIN_CAPTURE_MS } from '../src/multiplayer-protocol.js';
import { ALL_ZONES, BOARD_COUNT, ZONES_PER_BOARD, RegionGrid } from '../src/multiplayer-grid.js';

// One room-scoped input/membership coordinator, used by Node and Cloudflare Durable Objects.
const REPORT_LEAD = 12;
// Leave time to announce a shared cut before taking a region checkpoint.
// Normal inputs no longer wait extra ticks after reaching the relay.

const TRANSITION_TIMEOUT = 30000;
const HELLO_TIMEOUT = 10000;
const INPUT_PACKET_LIMIT = 1024 * 1024;
const BATCH_FLUSH_HEADROOM_MS = 8;
export class MultiplayerRelayCore {
    #now;
    #randomSeed;
    #commandMode;
    #commandOptions;
    #qaCommandStream;
    #createRegionInputHost;
    #createRegionInputRelay;
    #createRegionTransition;
    #createRegionBatchJournal;
    #createRegionCommandDispatcher;
    #encodeRegionCommands;
    #encodeRegionCommandSeal;
    #nextPulseAt;
    #diagnostics;
    #peers;
    #groups;
    #orphanZones;
    #initializedBoards;
    #clearedBoards;
    #seed;
    #epoch;
    #serial;
    #clock;
    #transition;
    #closed;
    #entryZones;
    #metrics;
    #seats;
    #membership;
    static #orderedZones(values) { return [...values].sort((a,b)=>a-b); }
    pulse;
    constructor({sdk, parseGuestProfile, clock: relayClock, now=Date.now, uuid=()=>crypto.randomUUID(), randomSeed=()=>crypto.getRandomValues(new Uint32Array(1))[0],onDiagnostics,commandMode='adaptive',commandOptions={},qaCommandStream=true,socketAdmission=()=>null}) {
        this.#now = now;
        this.#randomSeed = randomSeed;
        this.#commandMode = commandMode;
        this.#commandOptions = commandOptions;
        this.#qaCommandStream = qaCommandStream;
        this.#createRegionInputHost = sdk.createRegionInputHost;
        this.#createRegionInputRelay = sdk.createRegionInputRelay;
        this.#createRegionTransition = sdk.createRegionTransition;
        this.#createRegionBatchJournal = sdk.createRegionBatchJournal;
        this.#createRegionCommandDispatcher = sdk.createRegionCommandDispatcher;
        this.#encodeRegionCommands = sdk.encodeRegionCommands;
        this.#encodeRegionCommandSeal = sdk.encodeRegionCommandSeal;
        this.#nextPulseAt = (0, this.#now)()+MULTIPLAYER_TICK_MS;
        this.#diagnostics = new RelayDiagnostics(this.#now,onDiagnostics);
        this.#groups = new Map();
        this.#orphanZones = new Set(ALL_ZONES);
        this.#initializedBoards = new Set();
        this.#clearedBoards = new Set();
        this.#seed = (0, this.#randomSeed)();
        this.#epoch = 0;
        this.#serial = 0;
        this.#clock = 0;
        this.#transition = null;
        this.#closed = false;
        this.#entryZones = null;
        this.#metrics = new RelayCounters();
        this.#seats = new RelayAdmissions(this.#now, HELLO_TIMEOUT, MULTIPLAYER_CAPACITY);
        this.#peers = new RelayPeers({
            seats: this.#seats, now, uuid, parseGuestProfile, socketAdmission, qaCommandStream,
            closed: () => this.#closed,
            sourceForPlayer: id => this.#sourceForPlayer(id),
            resetObserver: group => this.#membership.resetObserver(group),
            abortPending: id => { if (this.#transition?.participants.has(id)) this.#abort(); },
            receive: (peer, data) => this.#receive(peer, data),
        });
        this.#membership = new LiveRegionMembership({
            now, peers: this.#peers, groups: this.#groups, orphanZones: this.#orphanZones,
            counters: this.#metrics, entryZones: () => this.#entryZones, transition: () => this.#transition,
            clock: () => this.#clock, nextSerial: () => ++this.#serial,
            sourceForPlayer: id => this.#sourceForPlayer(id), startTransition: args => this.#startTransition(args),
            usedFactions: () => this.#usedFactions(), attachInput: (group, peer) => this.#attachInput(group, peer),
        });
        this.pulse = relayClock?.createPulse({ forwardInputs: this.#forwardInputs, sealTick: this.#sealTick }) ?? (() => { this.#forwardInputs(); this.#sealTick(); });
    }
    reserveParty = (size) => { return this.#seats.reserveParty(size, this.#closed, this.#peers); };
    cancelParty = () => {
        if (!this.#seats.privateSize) return;
        this.#seats.clear();
        for(const peer of this.#peers.values())if(peer.socket)this.#peers.kick(peer,'Party admission cancelled');
    };
    reserveAdmission = () => { return this.#seats.reserve(this.#closed, this.#peers); };
    #needsCheckpoint = (source,t,id)=>!source.group.players.includes(id)||t.joins.includes(id);
    #deleteGroup(g, abandon=false) {
        g.dispatcher?.close();
        if(g.observer) this.#membership.resetObserver(g);
        g.relay.close();this.#groups.delete(g.group.id);
        if(abandon){
            for(const id of g.group.players){
                const p=this.#peers.get(id);
                if(p?.groupId!==g.group.id)continue;
                if(p.socket)this.#peers.kick(p,'No live checkpoint for this village');
                else this.#peers.delete(id);
            }
            for(const z of g.zones)this.#orphanZones.add(z);
            this.#metrics.abandon(g.zones.length);
        }
    }
    #resetWorld() {
        for(const g of this.#groups.values())this.#deleteGroup(g);
        this.#orphanZones.clear();for(const z of ALL_ZONES)this.#orphanZones.add(z);
        this.#initializedBoards.clear();this.#clearedBoards.clear();this.#seed=(0, this.#randomSeed)();this.#clock=0;this.#entryZones=null;this.#transition=null;
    }
    #nextEpoch() {
        if(this.#epoch>=2**20-1)throw new Error('Region namespace exhausted');
        return ++this.#epoch;
    }
    #makeTarget(players,zones) {
        const e=this.#nextEpoch();
        return {group:{id:'region-'+e,epoch:e,hostId:'relay',hostKind:'server',players:[...players].sort()},zones:MultiplayerRelayCore.#orderedZones(zones)};
    }
    #sourceOwner(z) { for(const g of this.#groups.values())if(g.zoneSet.has(z))return g;return null; }
    #sourceForPlayer(id){return this.#groups.get(this.#peers.get(id)?.groupId);}
    #desiredZones(g){return [...new Set([...(g.report?.required??[]),...(g.report?.players.flatMap(p=>p.zones)??[])])];}
    #gatherSources(initial,requested=[]) {
        const sources=new Set(initial), needed=new Set(requested);
        let changed=true;
        while(changed){
            changed=false;
            for(const g of sources)for(const z of this.#desiredZones(g))if(!needed.has(z)){needed.add(z);changed=true;}
            for(const z of needed){const owner=this.#sourceOwner(z);if(owner&&!sources.has(owner)){sources.add(owner);changed=true;}}
        }
        const reset=new Set();
        // Abandoned unoccupied ecology is regenerated only on demand. A previously
        // uninitialized board remains an indivisible authority allocation.
        for(const z of needed)if(this.#orphanZones.has(z)) {
            const board=Math.floor(z/ZONES_PER_BOARD);
            for(const cell of RegionGrid.board(board))if(this.#orphanZones.has(cell))reset.add(cell);
        }
        return {sources:[...sources].sort((a,b)=>a.group.epoch-b.group.epoch),resetZones:MultiplayerRelayCore.#orderedZones(reset)};
    }
    #abort() {
        const t=this.#transition;if(!t)return;
        t.sdkTransition?.abort();
        for(const id of t.participants)this.#peers.control(this.#peers.get(id),{type:'abort',transitionId:t.id});
        for(const source of t.sources)source.host.resume();
        this.#transition=null;
    }
    #startTransition({sources,partitions,joins=[],leaves=[],resetZones=[],kind,initialTick=0}) {
        if(this.#transition)throw new Error('Transition already active');
        const survivors=sources.flatMap(this.#peers.livePlayers).sort();
        const participants=new Set([...survivors,...joins]);
        if(!participants.size)throw new Error('Empty transition');
        const tick=sources.length?Math.max(...sources.map(g=>g.host.nextTick))+RegionRoster.transitionLead:initialTick;
        const reporters=new Map(sources.map(g=>[g.group.id,this.#peers.livePlayers(g)[0]]));
        if(sources.some(g=>!reporters.get(g.group.id)))throw new Error('Source has no state holder');
        const resetEpoch=resetZones.length?this.#nextEpoch():null;
        const targets=partitions.map(p=>this.#makeTarget(p.players,p.zones));
        const sdkTransition=sources.length?(0, this.#createRegionTransition)({id:'change-'+(this.#serial+1),tick,
            sources:sources.map(g=>({group:g.group,reporterId:reporters.get(g.group.id)})),
            targets:targets.map(t=>({group:t.group,sourceIds:sources.map(g=>g.group.id),readyPlayers:t.group.players.filter(id=>participants.has(id))}))}):null;
        const id=++this.#serial;
        this.#transition={id,kind,sources,targets,tick,joins,leaves,resetZones,resetEpoch,participants,reporters,sdkTransition,
            ready:new Set(),staged:new Set(),sent:new Set(),phase:sources.length?'boundary':'stage',deadline:(0, this.#now)()+TRANSITION_TIMEOUT};
        for(const source of sources){
            this.#membership.resetObserver(source);
            source.host.stopAt(tick);
        }
        if(sources.length)for(const player of survivors)this.#peers.control(this.#peers.get(player),{type:'prepare',transitionId:id,tick});
        else this.#stage();
    }
    #plan() {
        const pending=this.#peers.active().filter(p=>!p.groupId).map(p=>p.id).sort();
        if(!this.#groups.size){
            if(!pending.length||(this.#seats.privateSize&&pending.length!==this.#seats.privateSize))return;
            this.#resetWorld();
            const used=new Set();for(const id of pending){const p=this.#peers.get(id);p.factionId=RegionRoster.factions.find(f=>!used.has(f));used.add(p.factionId);}
            this.#startTransition({sources:[],partitions:[{players:pending,zones:ALL_ZONES}],joins:pending,kind:'initial'});
            return;
        }
        if ([...this.#groups.values()].some(g=>g.activation||g.departure)) return;
        for(const g of this.#groups.values()){
            if(g.observer?.returning)continue;
            const players=this.#peers.retained(g);
            const leaves=g.group.players.filter(id=>!players.includes(id));
            if(leaves.length){
                this.#membership.resetObserver(g,true);
                for(const id of leaves){
                    g.inputLinks.get(id)?.();
                    g.inputLinks.delete(id);
                }
                // Preserve all commands already announced, including a guarded
                // reservation beyond the open tick. No transition barrier.
                g.departure={tick:Math.max(g.host.nextTick+1,(g.host.lastPendingTick??0)+1),players,leaves};
            }
        }
        if([...this.#groups.values()].some(g=>g.departure))return;
        for(const g of this.#groups.values()){
            if(!g.report||g.observer?.returning)continue;
            const wanted=this.#desiredZones(g);
            if(wanted.every(z=>g.zoneSet.has(z)))continue;
            const {sources,resetZones}=this.#gatherSources([g],wanted);
            if(sources.some(source=>source.observer?.returning))continue;
            const zones=MultiplayerRelayCore.#orderedZones(new Set([...sources.flatMap(s=>s.zones),...resetZones]));
            this.#startTransition({sources,partitions:[{players:sources.flatMap(this.#peers.retained),zones}],resetZones,kind:sources.length>1?'merge':'claim'});
            return;
        }
        for(const g of this.#groups.values()){
            if(g.observer?.returning)continue;
            const joins=g.group.players.filter(id=>this.#peers.live(id)&&this.#peers.get(id).resumePending);
            if(joins.length){
                this.#startTransition({sources:[g],partitions:[{players:this.#peers.retained(g),zones:g.zones}],joins,kind:'resume'});
                return;
            }
        }
        for(const g of this.#groups.values()){
            if(!g.report||g.observer?.returning||g.group.players.length<2)continue;
            let partitions;
            try{partitions=RegionGrid.partitions(g.report.players,g.zones,g.report.links,[...this.#initializedBoards]);}catch{continue;}
            if(partitions.length>1&&partitions.every(part=>part.players.some(id=>this.#peers.live(id)&&!this.#peers.get(id).resumePending))){this.#startTransition({sources:[g],partitions,kind:'split'});return;}
        }
    }
    #sendInputFrame(p,data,early=false){
        const ok=p.socket?.readyState===1&&(p.socket.bufferedAmount??0)<=INPUT_PACKET_LIMIT&&this.#peers.send(p,data);
        if(ok){this.#metrics.fanout(data.length,early);}
        return ok;
    }
    #attachInput(g,p) {
        const owner = this;
        p.streamFrom=null;
        const detach=g.relay.attach(p.id,{
            send(data){
                if(!p.hello||p.resumePending||!p.socket)return true;
                const seal=g.streamSeal;
                const ok=owner.#sendInputFrame(p,seal&&p.streamFrom!==null&&seal.from>=p.streamFrom?seal.frame:data);
                owner.#diagnostics.send(p.id,ok);
                return ok;
            },
            subscribe(fn){p.listeners.add(fn);return()=>p.listeners.delete(fn);}
        });
        g.inputLinks.set(p.id,detach);
    }
    #usedFactions() {
        return new Set([
            ...[...this.#groups.values()].flatMap(this.#peers.retained).map(id=>this.#peers.get(id)?.factionId),
            ...[...this.#groups.values()].flatMap(g=>g.activation?[g.activation.faction]:[]),
        ]);
    }
    #stage() {
        const t=this.#transition;
        // The actual boundary may differ from the earlier report. Never split
        // a now-coupled NPC shard, moving cargo, shot, or player footprint.
        if(t.kind==='split'){
            const source=t.sources[0];
            let latest;
            try{latest=RegionGrid.partitions(source.report.players,source.zones,source.report.links,[...this.#initializedBoards]);}catch{this.#abort();return;}
            const planned=t.targets.map(x=>({players:x.group.players,zones:x.zones}));
            if(JSON.stringify(latest)!==JSON.stringify(planned)){this.#abort();return;}
        }
        t.phase='stage';
        for(const source of t.sources)t.sdkTransition.confirmSource(source.group.id,t.reporters.get(source.group.id),t.tick);
        const sources=t.sources.map(g=>({id:g.group.id,epoch:g.group.epoch,players:g.group.players}));
        const factions=Object.fromEntries(t.joins.map(id=>[id,this.#peers.get(id).factionId]));
        for(const target of t.targets)for(const id of target.group.players)if(t.participants.has(id))this.#peers.control(this.#peers.get(id),{
            type:'stage',transitionId:t.id,group:target.group,zones:target.zones,tick:t.tick,seed: this.#seed,
            ...(t.kind==='cold-entry'&&{coldEntry:true,clearedBoards:MultiplayerRelayCore.#orderedZones(this.#clearedBoards)}),
            sources,joinIds:t.joins,leaveIds:t.leaves,factions,resetZones:t.resetZones,resetEpoch:t.resetEpoch,initializedBoards:[...this.#initializedBoards].sort((a,b)=>a-b)
        });
        for(const source of t.sources){
            const receivers=[...t.participants].filter(id=>this.#needsCheckpoint(source,t,id));
            if(receivers.length)this.#peers.control(this.#peers.get(t.reporters.get(source.group.id)),{type:'snapshot-request',transitionId:t.id,sourceEpoch:source.group.epoch,tick:t.tick});
        }
    }
    #commit() {
        const owner = this;
        const t=this.#transition;
        t.sdkTransition?.commit();
        for(const g of t.sources)this.#deleteGroup(g);
        for(const target of t.targets){
            const {group,zones}=target;
            const host=(0, this.#createRegionInputHost)({group,tick:t.tick,options:MULTIPLAYER_LIMITS});
            const receiveInput=host.receiveInput.bind(host);
            let g;
            const dispatcher=this.#qaCommandStream?(0, this.#createRegionCommandDispatcher)({
                ...this.#commandOptions, now: this.#now, mode:this.#commandMode,
                deadline:at=>Math.max(at,this.#nextPulseAt-BATCH_FLUSH_HEADROOM_MS),
                dispatch(entries){
                    const rows=[];
                    for(const {id,packet,socket} of entries){
                        const peer=owner.#peers.get(id);
                        if(!peer?.hello||peer.socket!==socket||peer.resumePending||!g.inputLinks.has(id))continue;
                        const tick=receiveInput(id,packet);
                        owner.#diagnostics.input(id,group.epoch,packet.sequence,tick);
                        if(!Number.isSafeInteger(tick))continue;
                        const order=g.streamCounts.get(tick)??0;
                        g.streamCounts.set(tick,order+1);
                        rows.push({tick,order,playerIndex:host.playerIndex(id),sequence:packet.sequence,payload:new Uint8Array(packet.payload)});
                    }
                    if(!rows.length)return;
                    const frame=(0, owner.#encodeRegionCommands)(group.epoch,rows);
                    for(const peerId of g.inputLinks.keys()){
                        const p=owner.#peers.get(peerId);
                        if(p?.hello&&!p.resumePending&&p.streamFrom!==null&&p.streamFrom<=rows[0].tick&&!owner.#sendInputFrame(p,frame,true)){
                            try{p.socket?.close(1012,'Input transport unavailable');}catch{}
                        }
                    }
                },
            }):null;
            host.receiveInput=(id,packet)=>{
                if(dispatcher){
                    const peer=this.#peers.get(id);
                    // 32-bit stream sequence matches the app's bounded lifetime.
                    if(!peer?.socket||!Number.isSafeInteger(packet.sequence)||packet.sequence<0||packet.sequence>0xffffffff||
                        !(packet.payload instanceof Uint8Array)||!packet.payload.length||packet.payload.length>COMMAND_LIMIT)return false;
                    return dispatcher.enqueue({id,packet,socket:peer.socket},g.inputLinks.size);
                }
                const tick=receiveInput(id,packet);
                this.#diagnostics.input(id,group.epoch,packet.sequence,tick);
                return tick;
            };
            const relay=(0, this.#createRegionInputRelay)({host,onPeerError:(_error,id)=>{
                // A transport failure can still qualify for the existing resume lease.
                try{this.#peers.get(id)?.socket?.close(1012,'Input transport unavailable');}catch{}
            }});
            g={group,wireGroup:group,host,relay,dispatcher,zones,zoneSet:new Set(zones),report:null,reportTick:t.tick,
                streamSeal:null,streamCounts:new Map(),publishAt:null,publishTiming:new TickTimingWindow(),
                journal:(0, this.#createRegionBatchJournal)({group,maxTicks:LIVE_JOIN_TAIL_TICKS,maxPackets:LIVE_JOIN_TAIL_PACKETS,maxBytes:LIVE_JOIN_TAIL_BYTES}),
                observer:null,activation:null,departure:null,admissions:[],lastMembershipTick:t.tick,donorCooldown:new Map(),inputLinks:new Map()};
            this.#groups.set(group.id,g);
            for(const z of zones)this.#orphanZones.delete(z);
            const visibleProfiles=this.#peers.profiles(group.players);
            for(const id of group.players){
                const p=this.#peers.get(id);if(!p)continue;
                p.groupId=group.id;
                if(!p.hello||!p.socket||!t.participants.has(id))continue;
                p.resumePending=false;p.holdUntil=0;
                p.appliedTick=t.tick;
                this.#attachInput(g,p);
                this.#peers.control(p,{type:'commit',transitionId:t.id,epoch:group.epoch,profiles:visibleProfiles});
            }
        }
        this.#clock=Math.max(this.#clock,t.tick);
        this.#metrics.transition(t);
        this.#transition=null;
    }
    #forwardInputs = () => {
        // Early flushes never advance the tick. Flush before a seal as well
        // so ordered commands still belong to the open tick.
        for(const g of this.#groups.values()){g.dispatcher?.flush();g.dispatcher?.sample();}
    };
    #sealTick = () => {
        if(this.#closed)return;
        this.#nextPulseAt=(0, this.#now)()+MULTIPLAYER_TICK_MS;
        this.#diagnostics.flush(this.#clock,this.#groups.values(),this.#transition,!this.#peers.active().length);
        for(const p of this.#peers.values())if(p.socket&&!p.hello&&(0, this.#now)()-p.connectedAt>HELLO_TIMEOUT)this.#peers.kick(p,'Handshake timeout');
        if(this.#transition&&[...this.#transition.participants].some(id=>!this.#peers.live(id)))this.#abort();
        for(const g of [...this.#groups.values()])if(!this.#peers.livePlayers(g).length)this.#deleteGroup(g,true);
        if(!this.#groups.size&&!this.#peers.active().length&&!this.#transition){if(this.#entryZones)this.#resetWorld();return;}
        // A lone connected player is the entire simulation. Do not accrue clock
        // debt while their browser is hidden. Let admissions/transitions settle first.
        const occupants=this.#peers.active();
        if(this.#groups.size&&!this.#transition&&occupants.length===1&&occupants[0].hidden&&
            ![...this.#groups.values()].some(g=>g.activation||g.departure||g.observer))return;
        if(this.#groups.size)this.#clock++;
        if(!this.#transition)this.#plan();
        this.#membership.observe();
        for(const p of this.#peers.values()){
            if(!p.socket&&p.holdUntil<=(0, this.#now)()&&!this.#sourceForPlayer(p.id)?.group.players.includes(p.id))this.#peers.delete(p.id);
        }
        const t=this.#transition;
        for(const g of this.#groups.values()){
            const boundary=t?.sources.includes(g)?t.tick:Infinity;
            const target=Math.min(this.#clock,boundary,g.reportTick+REPORT_LEAD,g.host.nextTick+4);
            if(boundary!==Infinity)g.publishAt=null;
            if(target>g.host.nextTick){
                const count=target-g.host.nextTick;
                this.#membership.publishActivation(g,target);
                this.#membership.publishDeparture(g,target);
                if(this.#qaCommandStream){
                    const from=g.host.nextTick;
                    let commands=0;
                    for(let tick=from;tick<target;tick++){commands+=g.streamCounts.get(tick)??0;g.streamCounts.delete(tick);}
                    g.streamSeal={from,frame:(0, this.#encodeRegionCommandSeal)(g.group.epoch,from,target,commands)};
                }
                const {packet,bytes}=g.relay.publish(target);
                g.streamSeal=null;
                if(boundary===Infinity){
                    const published=(0, this.#now)();
                    if(g.publishAt!==null)g.publishTiming.record(published-g.publishAt);
                    g.publishAt=published;
                }
                g.journal.append(packet,bytes);
                const o=g.observer;
                if(!o?.returning&&o?.forward&&(!o.peer.socket||(o.peer.socket.bufferedAmount??0)>LIVE_JOIN_TAIL_BYTES||!this.#peers.send(o.peer,bytes))){
                    // Once the event was published, incumbents must all apply it.
                    // A disconnected entrant then follows ordinary deterministic leave.
                    if(g.activation?.phase==='published')this.#peers.kick(o.peer,'Multiplayer catch-up connection interrupted');
                    else if(g.activation?.phase==='scheduled')g.activation=null;
                    this.#membership.resetObserver(g,true);
                }
                this.#diagnostics.sealed(g.group,packet);this.#metrics.seal(count);
            }
        }
        if(!t||t!==this.#transition)return;
        if((0, this.#now)()>t.deadline){
            const missing=[...t.participants].filter(id=>t.phase==='stage'?!t.staged.has(id):!t.joins.includes(id)&&!t.ready.has(id));
            this.#abort();for(const id of missing)this.#peers.kick(this.#peers.get(id),'Region transition timeout');return;
        }
        if(t.phase==='boundary'&&t.sources.every(g=>g.host.nextTick===t.tick)&&
            [...t.participants].every(id=>t.joins.includes(id)||t.ready.has(id)))this.#stage();
        if(t===this.#transition&&t.phase==='stage'&&[...t.participants].every(id=>t.staged.has(id)))this.#commit();
    };
    #report(p,m) {
        const g=this.#sourceForPlayer(p.id);if(!g||m.epoch!==g.group.epoch||!Number.isSafeInteger(m.tick)||m.tick<g.reportTick||m.tick>g.host.nextTick)return;
        const r=m.report;
        if(!r||!Array.isArray(r.players)||r.players.length>MULTIPLAYER_CAPACITY||
            r.players.some(x=>!x||typeof x.id!=='string'||!RegionGrid.valid(x.zones)||!RegionGrid.valid(x.hard))||
            !RegionGrid.valid(r.required)||!RegionGrid.valid(r.entryZones)||
            !Array.isArray(r.links)||r.links.length>ALL_ZONES.length||r.links.some(x=>!RegionGrid.valid(x))||
            !Array.isArray(r.initializedBoards)||r.initializedBoards.some(i=>!Number.isInteger(i)||i<0||i>=BOARD_COUNT)||
            !Array.isArray(r.clearedBoards)||r.clearedBoards.some(i=>!Number.isInteger(i)||i<0||i>=BOARD_COUNT))throw new Error('Invalid region report');
        // Older reports can still arrive while other replicas apply the scheduled activation.
        if(g.activation?.phase==='published'&&m.tick>g.activation.tick)this.#membership.confirmActivation(g,m);
        if(m.tick<g.lastMembershipTick)return;
        if(!RegionRoster.same(r.players.map(x=>x.id).sort(),g.group.players))throw new Error('Invalid region roster report');
        // Accept the newest deterministic boundary from any actual replica;
        // the relay never waits for all peers to submit positions or inputs.
        if(m.tick===g.reportTick&&g.report&&JSON.stringify(g.report)!==JSON.stringify(r))throw new Error('Region metadata mismatch at equal tick');
        g.report=r;g.reportTick=m.tick;this.#entryZones=r.entryZones;p.appliedTick=m.tick;
        for(const board of r.initializedBoards)this.#initializedBoards.add(board);
        for(const board of r.clearedBoards)this.#clearedBoards.add(board);
    }
    #receive(p,data) {
        try{
            if(typeof data!=='string'){
                if(!p.hello)return;
                const bytes=data instanceof Uint8Array?data:new Uint8Array(data);
                if(bytes[0]===SNAPSHOT_MARKER){
                    if(bytes.length<9||bytes.length>SNAPSHOT_LIMIT)throw new Error('Invalid checkpoint size');
                    const header=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
                    const id=header.getUint32(1),sourceEpoch=header.getUint32(5),t=this.#transition;
                    if(this.#membership.sendObservedSnapshot(p,bytes,id,sourceEpoch))return;
                    if(!t||t.id!==id)return;
                    const source=t.sources.find(g=>g.group.epoch===sourceEpoch);
                    if(t.phase!=='stage'||!source||t.reporters.get(source.group.id)!==p.id||t.sent.has(sourceEpoch))throw new Error('Unexpected checkpoint');
                    t.sent.add(sourceEpoch);
                    for(const player of t.participants)if(this.#needsCheckpoint(source,t,player)&&this.#peers.send(this.#peers.get(player),bytes)){
                        this.#metrics.checkpoint(bytes.length);
                    }
                    return;
                }
                if(bytes.length>INPUT_PACKET_LIMIT)throw new Error('Input packet too large');
                this.#metrics.input(bytes.length);this.#diagnostics.packet(p.id,bytes.length);for(const fn of p.listeners)fn(bytes);return;
            }
            if(data.length>RELAY_CONTROL_LIMIT)throw new Error('Control packet too large');
            const m=JSON.parse(data);
            if(!p.hello)return;
            if(m.type==='net-ping'){
                const time=(0, this.#now)(),nonce=m.nonce;
                if(!p.netDiagnostics||!Number.isSafeInteger(nonce)||nonce<1||
                    (p.lastPingAt!==null&&time-p.lastPingAt<2500))return;
                p.lastPingAt=time;
                const g=this.#sourceForPlayer(p.id);
                let region;
                if(g){
                    const epoch=g.group.epoch, confirmedTick=g.host.nextTick;
                    const previous=p.badgeProbe?.epoch===epoch?p.badgeProbe:null;
                    const seconds=previous?(time-previous.at)/1000:0;
                    const onBoundary=this.#transition?.sources.includes(g)&&confirmedTick>=this.#transition.tick;
                    const gate=onBoundary?'transition':this.#clock>confirmedTick&&confirmedTick>=g.reportTick+REPORT_LEAD?'report':null;
                    region={epoch,confirmedTick,clock: this.#clock,gate,
                        tps:seconds>0?(confirmedTick-previous.confirmedTick)/seconds:null,
                        clockTps:seconds>0?(this.#clock-previous.clock)/seconds:null,
                        publishP99Ms:g.publishTiming.snapshot().p99Ms,
                        queueMaxMs:g.dispatcher?.snapshot().maxWaitMs??null,
                    };
                    p.badgeProbe={epoch,confirmedTick,clock: this.#clock,at:time};
                }
                this.#peers.control(p,{type:'net-pong',nonce,...(region&&{region})});
                this.#diagnostics.client(p.id,m.stats);
                return;
            }
            if(m.type==='leave'){p.resumeKey=null;p.holdUntil=0;return;}
            if(m.type==='tab-visibility'&&p.tabVisibility&&typeof m.hidden==='boolean'){
                p.hidden=m.hidden;
                if(p.hidden)return;
                const g=this.#sourceForPlayer(p.id);
                if(!g||!Number.isSafeInteger(m.tick)||m.tick<0)return;
                // A short gap keeps the existing replica. For longer gaps, capture
                // the shared state from a foreground peer without sealing a boundary.
                const donor=this.#peers.livePlayers(g).find(id=>id!==p.id&&!this.#peers.get(id).hidden&&
                    (this.#peers.get(id).appliedTick??-1)>=g.lastMembershipTick);
                if(!g.observer&&!g.activation&&!g.departure&&!this.#transition&&donor&&
                    (m.stale===true||g.host.nextTick-m.tick>REGION_REPORT_INTERVAL)){
                    const o={id:++this.#serial,peer:p,donor,minTick:g.host.nextTick,forward:false,
                        returning:true,captureDeadline:(0, this.#now)()+LIVE_JOIN_CAPTURE_MS};
                    g.observer=o;p.observer=g;p.tabReturn=o.id;
                    this.#peers.control(p,{type:'tab-resume-start',id:o.id,epoch:g.group.epoch});
                    this.#peers.control(this.#peers.get(donor),{type:'observe-capture',id:o.id,epoch:g.group.epoch,minTick:o.minTick});
                }else if(!p.tabReturn)this.#peers.control(p,{type:'tab-resume-keep'});
                return;
            }
            if(m.type==='tab-resume-applied'){
                const g=this.#sourceForPlayer(p.id), o=g?.observer;
                if(o?.returning&&o.peer===p&&o.forward&&o.id===m.id){
                    g.observer=null;p.observer=null;p.tabReturn=null;
                }
                return;
            }
            if(m.type==='command-stream-ready'){
                const g=this.#sourceForPlayer(p.id);
                if(this.#qaCommandStream&&p.commandStream&&g?.group.epoch===m.epoch&&g.inputLinks.has(p.id)&&p.streamFrom===null){
                    // The next open tick may already have accepted commands.
                    p.streamFrom=g.host.nextTick+1;
                }
                return;
            }
            if(m.type==='region-report'){this.#report(p,m);return;}
            if(m.type==='observe-ready'){this.#membership.scheduleObserver(p,m);return;}
            if(m.type==='observe-retry'){
                if(p.observer?.observer?.id===m.id&&!p.observer.activation)this.#membership.resetObserver(p.observer,true);
                return;
            }
            if(m.type==='observe-capture-failed'){
                const g=this.#sourceForPlayer(p.id),o=g?.observer;
                if(o?.id===m.id&&o.donor===p.id&&m.epoch===g.group.epoch&&!o.forward)this.#membership.rejectDonor(g,o);
                return;
            }
            if(m.type==='observe-captured'){
                const g=this.#sourceForPlayer(p.id),o=g?.observer;
                if(o?.id===m.id&&o.donor===p.id&&m.epoch===g.group.epoch&&
                    Number.isSafeInteger(m.tick)&&m.tick>=o.minTick&&m.tick<=g.host.nextTick)o.snapshotTick=m.tick;
                return;
            }
            const t=this.#transition;if(!t||m.transitionId!==t.id||!t.participants.has(p.id))return;
            if(m.type==='boundary'&&t.phase==='boundary'&&m.tick===t.tick&&!t.joins.includes(p.id))t.ready.add(p.id);
            if(m.type==='staged'&&t.phase==='stage'){
                const target=t.targets.find(g=>g.group.players.includes(p.id));
                if(!target||m.epoch!==target.group.epoch)throw new Error('Wrong target epoch');
                t.sdkTransition?.ready(target.group.id,p.id,t.tick);t.staged.add(p.id);
            }
        }catch(error){this.#peers.kick(p,error.message||'Invalid multiplayer packet');}
    }
    connect = socket => this.#peers.connect(socket);
    get size() {return this.#peers.size;}
    get metrics() {return {...this.#metrics.snapshot(),players:[...this.#groups.values()].reduce((n,g)=>n+g.group.players.length,0),groups:this.#groups.size,tick:this.#clock,dispatch:[...this.#groups.values()].map(g=>g.dispatcher?.snapshot()).filter(Boolean)};}
    close = () => {this.#diagnostics.flush(this.#clock,this.#groups.values(),this.#transition,true);this.#closed=true;this.#seats.clear();if(this.#transition)this.#abort();for(const g of [...this.#groups.values()])this.#deleteGroup(g);for(const p of this.#peers.values())try{p.socket?.close();}catch{}this.#peers.clear();};
}
