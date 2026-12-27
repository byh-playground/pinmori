import { deterministicMath as D, pointSegmentDistance } from './simulation-sdk.js';
import { VillageHull } from './village-footprint.js';
import { VillageJump } from './village-jump.js';
import { GiantStrikeGeometry } from './giant-strike.js';

// Sample within the tick at most a fraction of the smallest pin width apart.
// Reconstruct the same interpolated centres used by the presentation clock.
class SweepGeometry {
    static sample(body,from,t) {
        if(!from || t===1) return body;
        const mix=(x,y)=>x+(y-x)*t;
        const angle=(x,y)=>x+t*D.atan2(D.sin(y-x),D.cos(y-x));
        const p={x:mix(from.x,body.x),y:mix(from.y,body.y),z:mix(from.z,body.z??0),
            dir:angle(from.dir,body.dir??0),level:body.level,taper:body.taper};
        if(body.isCore){
            p.cols=body.cols;
            p.rows=body.rows;
            p.compactGrid=body.compactGrid;
            p.heading=angle(from.heading,body.heading??0);
        }
        return p;
    }
    static poseAt(source,starts,t) {
        const p=SweepGeometry.sample(source,starts.get(source),t);
        if(p!==source && source.chain) p.chain=source.chain.map(link=>SweepGeometry.sample(link,starts.get(link),t));
        return p;
    }
    static intersects(part,target,position,z) {
        const top=z+(target.isCore ? VillageJump.deckHeight(target) : 2*target.radius);
        const dz=Math.max(0,z-part.z,part.z-top);
        if(dz>part.radius)return false;
        const span=Math.sqrt(Math.max(0,part.radius*part.radius-dz*dz));
        const bar=part.ax!=null;
        if(target.isCore) return (bar
            ? VillageHull.segmentDistance(position,part.ax,part.ay,part.bx,part.by)
            : VillageHull.distance(position,part))<=span;
        const distance=bar
            ? pointSegmentDistance(position.x,position.y,part.ax,part.ay,part.bx,part.by)
            : D.hypot(position.x-part.x,position.y-part.y);
        return distance<=target.radius+span;
    }
}

export class SweepHistory {
    static #histories = new WeakMap();
    #starts=new WeakMap();
    #runtime;
    constructor(runtime){this.#runtime=runtime;}
    static of(runtime){
        let history=this.#histories.get(runtime);
        if(!history){history=new SweepHistory(runtime);this.#histories.set(runtime,history);}
        return history;
    }
    capture(targets,nowMs) {
        const starts=this.#starts;
        for (const b of targets) {
            const o=starts.get(b) ?? {};
            o.x=b.x; o.y=b.y; o.z=b.isCore ? VillageJump.lift(b,nowMs) : b.z??0;
            o.dir=b.dir??0;
            o.heading=b.heading??0;
            starts.set(b,o);
        }
    }
    sweep(source,action,from,to,nowMs) {
        return new WeaponSweep(this.#runtime,this.#starts,source,action,from,to,nowMs);
    }
}
class WeaponSweep {
    #samples=[]; #runtime; #starts; #action; #nowMs;
    constructor(rt,starts,source,action,from,to,nowMs) {
        this.#runtime=rt;this.#starts=starts;this.#action=action;this.#nowMs=nowMs;
        const slices=Math.ceil((to-from)/5);
        const samples=this.#samples;
        for(let i=0;i<=slices;i++){
            const t=i/slices;
            const at=SweepGeometry.poseAt(source,starts,t);
            samples.push({t,at,parts:GiantStrikeGeometry.sample(at,action,from+t*(to-from))});
        }
    }
    hit(target) {
        const action=this.#action,starts=this.#starts,nowMs=this.#nowMs,samples=this.#samples,rt=this.#runtime;

        if(action.hitIds.includes(target.id))return;
        const start=starts.get(target);
        const z=target.isCore?VillageJump.lift(target,nowMs):target.z??0;
        for(const {t,parts,at} of samples){
            const pos=SweepGeometry.sample(target,start,t);
            const altitude=start ? start.z+(z-start.z)*t : z;
            for(const part of parts) {
                if(!SweepGeometry.intersects(part,target,pos,altitude))continue;
                const anchor=part.anchor ?? at;
                if(!rt.field.segmentClear(anchor.x,anchor.y,part.x,part.y,0,null,true,0))continue;
                if(!target.isCore && !rt.field.segmentClear(part.x,part.y,pos.x,pos.y,0,null,true,0))continue;
                return {part,t};
            }
        }
    }
}
