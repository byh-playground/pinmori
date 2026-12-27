// Private record in, validated tactical frames out. Bundled as a standalone
// Worker with the very same simulation graph used by the live expedition.
import { installReplayPlayer } from '@gamekit/replay';
import { CONFIG, restoreMultiplayer, serializeMultiplayerCheckpoint, multiplayerPlayer,
    joinMultiplayer, leaveMultiplayer, stepGame } from '@game/sim';
import { SIMULATION, SEGMENT_TICKS, TICK_RATE, ReplayEnvelope } from './expedition-replay.js';
import { DETERMINISTIC_MATH_VERSION } from './simulation-sdk.js';
import { ExpeditionProtocol } from './multiplayer-protocol.js';

const names = {
    move:'이동', attack:'공격', recall:'귀환', repair:'수리', demolish:'철거', rebuild:'재건',
    moveFacility:'시설 이동', buildRect:'건설', 'expand-village':'증축', portal:'포털 이동',
    'village-jump-aim':'점프 조준', 'village-jump':'점프', 'village-jump-cancel':'점프 취소',
};
const palette=['#6ae9bf','#71adff','#fed879','#f391eb','#b69cff','#78e4ff','#b8f87f','#ffab65'];
// GameKit owns the Worker protocol; each simulation uses a freshly restored snapshot.
class ExpeditionReplayPlayer {
    static #check(ok) {
        if (!ok) throw Error('invalid expedition');
    }
    static timeline({ build, mode, replay: r }) {
        ExpeditionReplayPlayer.#check(build === CONFIG.version && mode === 'expedition' && r.format === 1 &&
            r.simulationVersion === SIMULATION && r.math === DETERMINISTIC_MATH_VERSION &&
            r.tickRate === TICK_RATE && Number.isSafeInteger(r.start) && r.start >= 0 &&
            Number.isSafeInteger(r.ticks) && r.ticks > 0 && r.ticks <= SEGMENT_TICKS &&
            r.truncated === (r.ticks < SEGMENT_TICKS) && typeof r.initial === 'string' &&
            Array.isArray(r.changes) && r.changes.length <= r.ticks);
        const events = [{time:0,tick:r.start,label:'원정 구간 시작',action:false}];
        let prior = r.start - 1;
        for (const c of r.changes) {
            ExpeditionReplayPlayer.#check(Number.isSafeInteger(c.tick) && c.tick > prior && c.tick < r.start + r.ticks);
            prior = c.tick;
            const add = label => events.push({time:(c.tick-r.start)/TICK_RATE,tick:c.tick,label,action:true});
            if (c.join) add('원정대 합류');
            if (c.leave?.length) add('원정대 이탈');
            for (const cmd of c.commands ?? []) {
                ExpeditionReplayPlayer.#check(ExpeditionProtocol.acceptsExpeditionCommand(cmd) && ReplayEnvelope.command(cmd,cmd.playerId));
                add(names[cmd.type] + (cmd.buildingType ? ' · ' + cmd.buildingType : ''));
            }
        }
        const seconds = r.ticks / TICK_RATE;
        events.push({time:seconds,tick:r.start+r.ticks,action:false,label:r.truncated?'구간 중단':'구간 완료'});
        return { events, seconds, truncated:r.truncated };
    }

    static #pose(world) {
        const players = world.multiplayer.players.map(({id})=>multiplayerPlayer(world,id));
        const lead = players[0];
        const {x,y} = lead.base;
        const units = [];
        for (const u of lead.units) {
            if (Math.abs(u.x-x)>2200 || Math.abs(u.y-y)>1400) continue;
            units.push(u.x,u.y,players.findIndex(p=>p.id===u.villageId),u.attackMs>0?1:0);
        }
        return {
            x,y,board:lead.boardId,units:new Float32Array(units),
            team:players.map(p=>({
                x:p.base.x,y:p.base.y,board:p.boardId,hp:p.base.hp,max:p.base.maxHp,
                parts:p.resources.parts,buildings:p.buildings.length,
                target:p.base.target ?? (p.order.type==='attack'?{x:p.order.x,y:p.order.y}:null),
            })),
        };
    }
    static simulate({replay:r}) {
        const world = restoreMultiplayer(JSON.parse(r.initial));
        ExpeditionReplayPlayer.#check(world.tick===r.start && world.multiplayer.players.length>0);
        const frames=[ExpeditionReplayPlayer.#pose(world)];
        let index=0;
        for (let i=0;i<r.ticks;i++) {
            const c = r.changes[index];
            let commands=[];
            if (c?.tick===r.start+i) {
                if (c.join) joinMultiplayer(world,c.join.playerId,c.join.faction,{live:true});
                for (const id of c.leave ?? []) leaveMultiplayer(world,id);
                commands = (c.commands ?? []).map(cmd=>ReplayEnvelope.command(cmd,cmd.playerId));
                index++;
            }
            stepGame(world,commands);
            frames.push(ExpeditionReplayPlayer.#pose(world));
        }
        if (world.tick !== r.start+r.ticks || ReplayEnvelope.checkpointHash(serializeMultiplayerCheckpoint(world))!==r.hash)
            throw Error('hash');
        return frames;
    }


    static draw(canvas,frames,seconds) {
        const frame=frames[Math.min(frames.length-1,Math.floor(seconds*TICK_RATE))];
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='#101a32';
        ctx.fillRect(0,0,1200,680);
        const x=value=>415+(value-frame.x)*0.19;
        const y=value=>358+(value-frame.y)*0.19;
        ctx.save();
        ctx.beginPath();ctx.rect(16,64,800,596);ctx.clip();
        ctx.fillStyle='#182c43';ctx.fillRect(16,64,800,596);
        ctx.strokeStyle='#29415d';ctx.lineWidth=1;
        ctx.beginPath();
        for(let i=x(0)%57;i<820;i+=57){ctx.moveTo(i,64);ctx.lineTo(i,660);}
        for(let i=y(0)%57;i<666;i+=57){ctx.moveTo(16,i);ctx.lineTo(817,i);}
        ctx.stroke();
        for (let i=0;i<frame.units.length;i+=4) {
            const u=frame.units;
            ctx.fillStyle=palette[u[i+2]]??'#fe8392';
            ctx.beginPath();ctx.arc(x(u[i]),y(u[i+1]),u[i+3]?7:4,0,Math.PI*2);ctx.fill();
        }
        ctx.font='bold 20px sans-serif';
        ctx.textAlign='center';
        for (const [n,p] of frame.team.entries()) {
            if(p.board!==frame.board)continue;
            const a=x(p.x),b=y(p.y);
            ctx.strokeStyle=palette[n];ctx.lineWidth=3;
            if(p.target) {
                const tx=x(p.target.x),ty=y(p.target.y);
                ctx.setLineDash([8,6]);ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(tx,ty);ctx.stroke();ctx.setLineDash([]);
                ctx.beginPath();ctx.arc(tx,ty,12,0,Math.PI*2);ctx.stroke();
            }
            ctx.fillStyle='#172236';ctx.fillRect(a-20,b-20,40,40);ctx.strokeRect(a-20,b-20,40,40);
            ctx.fillStyle=palette[n];ctx.fillText('P'+(n+1),a,b+7);
        }
        ctx.restore();
        ctx.fillStyle='#e7edf9';ctx.font='bold 25px sans-serif';
        ctx.fillText('공유 원정   ·   기판 '+(frame.board+1),25,41);
        ctx.fillText('원정대   '+frame.team.length+'명',850,41);
        ctx.font='21px sans-serif';
        for(const [i,p] of frame.team.entries()) {
            const top=91+i*73;
            ctx.fillStyle=palette[i];ctx.fillText('P'+(i+1)+'   기판 '+(p.board+1),850,top);
            ctx.fillStyle='#33445f';ctx.fillRect(850,top+10,306,6);
            ctx.fillStyle=palette[i];ctx.fillRect(850,top+10,306*Math.max(0,Math.min(1,p.hp/p.max)),6);
            ctx.fillStyle='#e7edf9';ctx.fillText('부품 '+Math.floor(p.parts)+'  ·  건물 '+p.buildings,850,top+42);
        }
    }
}
installReplayPlayer({timeline:ExpeditionReplayPlayer.timeline, simulate:ExpeditionReplayPlayer.simulate, draw:ExpeditionReplayPlayer.draw,width:1200,height:680,
    legend:'P1 마을 주변 · 점선은 목표, 붉은 점은 원정대 외 병력, 막대는 코어 체력'});
