import { TICK_TIMING_WINDOW_SAMPLES } from '../src/multiplayer-tick-metrics.js';

// Sampled session diagnostics. No payloads, coordinates, credentials, or network addresses.
const WINDOW_MS=10000;
const MAX_PEERS=16;
const integer=(x,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=0&&x<=max?x:null;
const duration=ms=>Number.isFinite(ms)&&ms>=0&&ms<=600000?ms:null;
const timing=row=>row&&typeof row==='object'?{
    samples:integer(row.samples,TICK_TIMING_WINDOW_SAMPLES),
    p50Ms:duration(row.p50Ms),p95Ms:duration(row.p95Ms),p99Ms:duration(row.p99Ms),maxMs:duration(row.maxMs),
    ...(Object.hasOwn(row,'overBudget')&&{overBudget:integer(row.overBudget,TICK_TIMING_WINDOW_SAMPLES)}),
}:null;
const outcomes=new Set(['moved','target-blocked','route-blocked','village-inactive','no-target','no-progress','superseded','region-change','region-held']);

export function createRelayDiagnostics(now, write) {
    const peers=new Map();
    let started=null;
    function row(id) {
        if(!write)return null;
        let result=peers.get(id);
        if(!result){
            if(peers.size>=MAX_PEERS)return null;
            result={peerId:id,packets:0,bytes:0,accepted:0,rejected:0,sealed:0,sentBatches:0,sendErrors:0,
                lastSend:null,recent:[],client:null};
            peers.set(id,result);
        }
        started??=now();
        return result;
    }
    function sample(r,event){
        if(r.recent.length===12)r.recent.shift();
        r.recent.push({...event,atMs:now()-started});
    }
    return {
        packet(id,bytes){const r=row(id);if(r){r.packets++;r.bytes+=bytes;}},
        input(id,epoch,sequence,tick){
            const r=row(id);if(!r)return;
            const accepted=Number.isSafeInteger(tick);
            r[accepted?'accepted':'rejected']++;
            sample(r,{stage:accepted?'accepted':'rejected',epoch,sequence,tick:accepted?tick:null});
        },
        sealed(group,packet){
            for(const c of packet.commands){
                const r=row(c.playerId);if(!r)continue;
                r.sealed++;
                sample(r,{stage:'sealed',epoch:group.epoch,sequence:c.sequence,tick:c.tick});
            }
        },
        send(id,ok){const r=row(id);if(r){r[ok?'sentBatches':'sendErrors']++;if(ok)r.lastSend=now();}},
        client(id,stats){
            const r=row(id);if(!r||!stats||typeof stats!=='object')return;
            r.client={
                epoch:integer(stats.epoch),sealedThrough:integer(stats.sealedThrough),appliedThrough:integer(stats.appliedThrough),
                received:integer(stats.received),applied:integer(stats.applied),rttMs:integer(stats.rttMs,60000),
                probeTimeouts:integer(stats.probeTimeouts),lastBatchAgeMs:integer(stats.lastBatchAgeMs,600000),
                inputTiming:{
                    sendToAuthoritativeResponse:timing(stats.inputTiming?.sendToAuthoritativeResponse),
                    authoritativeResponseSources:{
                        stream:integer(stats.inputTiming?.authoritativeResponseSources?.stream),
                        sealedBatch:integer(stats.inputTiming?.authoritativeResponseSources?.sealedBatch),
                    },
                    sendToConfirmedBatch:timing(stats.inputTiming?.sendToConfirmedBatch),
                    sendToSimulation:timing(stats.inputTiming?.sendToSimulation),
                    confirmedBatchToSimulation:timing(stats.inputTiming?.confirmedBatchToSimulation),
                },
                tickTiming:{
                    simulation:timing(stats.tickTiming?.simulation),
                    batchArrival:timing(stats.tickTiming?.batchArrival),
                },
                move:outcomes.has(stats.move?.outcome)&&integer(stats.move.sequence)!==null
                    ?{sequence:stats.move.sequence,outcome:stats.move.outcome}:null,
            };
        },
        flush(clock, groups, transition, force=false) {
            if(started===null||(!force&&now()-started<WINDOW_MS))return;
            const sampleAt=now();
            const record={event:'pinmori-net-window',windowMs:sampleAt-started,tick:clock,
                transition:transition?{phase:transition.phase,tick:transition.tick,
                    ready:transition.ready.size,staged:transition.staged.size,participants:transition.participants.size}:null,
                groups:[...groups].map(g=>({epoch:g.group.epoch,players:g.group.players.length,
                    nextTick:g.host.nextTick,reportTick:g.reportTick,
                    publishGap:g.publishTiming.snapshot()})),
                peers:[...peers.values()].map(({lastSend,...p})=>({...p,lastSendAgeMs:lastSend===null?null:sampleAt-lastSend}))};
            peers.clear();started=null;
            // Diagnostics must never reset or delay the relay on a logger failure.
            try{write(record);}catch{}
        },
    };
}
