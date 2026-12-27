import { deterministicMath as D } from './simulation-sdk.js';
import { GIANTS } from './giants.js';
import { unitBodyScale } from './campaign-encounters.js';

// World-space tool centres. Rendering, warnings and contact tests sample
// this one path. Local dimensions are in the model's original sprite units.
const rest = {
    1:[20,0,11,7], 6:[14,18,20,10], 9:[0,15,27,12], 10:[11,17,8,9],
    11:[4,-24,31,10], 15:[17,0,10,10], 17:[45,0,85,8], 19:[36,0,76,6],
};
const paired = new Set([6,9,10]);
const ids = new Map(Object.entries(GIANTS).map(([id,g])=>[g.pattern.id,Number(id)]));

export class GiantStrikeGeometry {
    static #scale(unit,id) { return (id===5?1.17:.86)*unitBodyScale(unit.level??1,true); }
    static #mix(a,b,t) { return a+(b-a)*t; }
    static #clamp(v) { return Math.max(0,Math.min(1,v)); }
    static #ease(t) { return t*t*(3-2*t); }
    static #point(o,dir,x,y,z,radius,side,kind) { return {
        x:o.x+x*D.cos(dir)-y*D.sin(dir), y:o.y+x*D.sin(dir)+y*D.cos(dir),
        z:(o.z??0)+z, radius, side, kind,
    }; }
    static rest(unit,id,dir) {
        const s=GiantStrikeGeometry.#scale(unit,id), kind=GIANTS[id].pattern.id;
        if(id===5) return [unit,...unit.chain].flatMap(link=>[-1,1].map(side=>{
            const size=s*(link.taper??1);
            return GiantStrikeGeometry.#point(link,link.dir,0,side*11.6*size,1.2*size,2.1*size,side,kind);
        }));
        if(!rest[id]) return [];
        const [x,offset,z,r]=rest[id];
        const y=id===11 && D.cos(dir)+D.sin(dir)>0 ? -offset : offset;
        return (paired.has(id)?[-1,1]:[0]).map(side=>GiantStrikeGeometry.#point(unit,dir,x*s,(side||1)*y*s,z*s,r*s,side,kind));
    }


    static sample(unit,action,elapsed=action ? action.durationMs-action.remainingMs : 0) {
        if (!action) return [];
        const id=ids.get(action.id);
        if (!id) return [];
        const p=GIANTS[id].pattern;
        if(!p.activeMs) return [];
        const a=action.angle, s=GiantStrikeGeometry.#scale(unit,id);
        const left=(D.cos(a)+D.sin(a))*Math.SQRT1_2 < -.24;
        const home=GiantStrikeGeometry.rest(unit,id,Math.PI*.75+(left ? .5 : -.5));
        const t=GiantStrikeGeometry.#clamp((elapsed-p.warningMs)/p.activeMs);
        const wind=GiantStrikeGeometry.#ease(GiantStrikeGeometry.#clamp(elapsed/p.warningMs));
        const back=GiantStrikeGeometry.#ease(GiantStrikeGeometry.#clamp((elapsed-p.warningMs-p.activeMs)/p.recoveryMs));
        const weight=wind*(1-back);
        const reach=action.reach;
        return home.map((start,index)=>{
            const {side,kind,radius:r}=start;
            const out=(x,y,z)=>GiantStrikeGeometry.#point(unit,a,x,y,z,r,side,kind);
            let end;
            switch (kind) {
                case 'pound': {
                    // The twins drop vertically. They never share a splash disk.
                    // Fists land low enough that a troop between them is inside
                    // the contact sphere; at body scale x4 a centre at z=r
                    // left the gap between the twins untouched.
                    end=out(reach,side*r*.9,r*.75+18*s*(1-t*t));
                    break;
                }
                case 'wreck': {
                    const angle=a+(t-.5)*Math.PI*.75;
                    end=GiantStrikeGeometry.#point(unit,angle,reach,0,r, r,0,kind);
                    break;
                }
                case 'pincer':
                    end=out(reach,side*GiantStrikeGeometry.#mix(23*s,r*.7,t),r*.75);
                    break;
                case 'wings':
                    end=out(GiantStrikeGeometry.#mix(8*s,reach,t),side*GiantStrikeGeometry.#mix(22*s,r*.7,t),r*.75);
                    break;
                case 'solder':
                    end=out(reach,0,r+18*s*(1-t*t));
                    break;
                case 'drill':
                    end=out(GiantStrikeGeometry.#mix(13*s,reach,t),0,r+12*s*(1-t));
                    break;
                case 'skitter': {
                    const i=Math.floor(index/2), link=i===0?unit:unit.chain[i-1];
                    const size=s*(link.taper??1);
                    end=GiantStrikeGeometry.#point(link,i?link.dir:a,i?0:reach*t,side*size*(i?10+10*t:10-8*t),2*size,r,side,kind);
                    break;
                }
                case 'plow':
                case 'press':
                    end=out(GiantStrikeGeometry.#mix(13*s,reach,t),0,r);
                    break;
            }
            const part={...start,x:GiantStrikeGeometry.#mix(start.x,end.x,weight),y:GiantStrikeGeometry.#mix(start.y,end.y,weight),z:GiantStrikeGeometry.#mix(start.z,end.z,weight)};
            if(kind==='skitter') part.anchor=index<2 ? unit : unit.chain[Math.floor(index/2)-1];
            if (kind==='press'||kind==='plow') {
                const half=23*s-r;
                const bearing=Math.PI*.75+(left ? .5 : -.5);
                const turn=bearing+weight*D.atan2(D.sin(a-bearing),D.cos(a-bearing));
                const dx=-D.sin(turn)*half,dy=D.cos(turn)*half;
                Object.assign(part,{ax:part.x-dx,ay:part.y-dy,bx:part.x+dx,by:part.y+dy});
            }
            return part;
        });
    }
}
