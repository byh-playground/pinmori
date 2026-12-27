import { deterministicMath as D } from './simulation-sdk.js';

import { BODY_LAYOUTS } from './body-layout.js';
import { giantId } from './giants.js';
import { unitBodyScale } from './campaign-encounters.js';

// The cached owner and collision views are runtime-only; serialized link records stay plain.
export class ArticulatedBody {
    static #distance(a,b) { return D.hypot(a.x-b.x,a.y-b.y); }
    static limit(value,magnitude) { return Math.max(-magnitude,Math.min(value,magnitude)); }
    static quantize(value) { return Math.round(value*1000)/1000 + 0; }
    static #owners = new WeakMap();
    #unit;
    #contacts;
    constructor(unit) { this.#unit=unit; }
    static of(unit) {
        let owner=this.#owners.get(unit);
        if (!owner) { owner=new ArticulatedBody(unit); this.#owners.set(unit,owner); }
        return owner;
    }
    static contacts(unit) { return unit.chain ? this.of(unit).contacts() : [unit]; }
    static closest(unit,point,index) {
        return unit?.chain ? this.of(unit).closest(point,index) : unit;
    }
    static spec(unit) {
        const layout = unit.boss && BODY_LAYOUTS[giantId(unit)];
        if (!layout) return null;
        const scale = layout.scale * unitBodyScale(unit.level ?? 1,true);
        return {count:layout.count,spacing:layout.spacing*scale,radius:layout.radius*scale,taper:layout.taper};
    }
    static valid(unit,spec,width,height) {
        if(!spec)return unit.chain===undefined;
        if(!Array.isArray(unit.chain)||unit.chain.length!==spec.count)return false;
        let prior=unit;
        for(const [i,l] of unit.chain.entries()){
            if(!l||!['x','y','z','vx','vy','vz','dir'].every(k=>Number.isFinite(l[k]))||
                l.x<0||l.y<0||l.x>width||l.y>height||l.z<0||l.z>1200||
                Math.abs(l.dir)>Math.PI||Math.max(Math.abs(l.vx),Math.abs(l.vy),Math.abs(l.vz))>2000||
                l.taper!==spec.taper(i+1)||ArticulatedBody.#distance(l,prior)>spec.spacing*4)return false;
            prior=l;
        }
        return true;
    }

    initialize(clear) {
        const unit=this.#unit;
        if (!unit.chain) {
            const spec=ArticulatedBody.spec(unit);
            if (spec) this.#create(spec,clear);
        }
        return unit.chain;
    }

    #create({count,spacing,radius,taper},clear) {
        const unit=this.#unit;
        unit.radius = radius;
        let best=[];
        for (let attempt=0; attempt<16; attempt++) {
            const dir=unit.dir + (attempt%2?-1:1)*Math.ceil(attempt/2)*Math.PI/8;
            const parts=[];
            for(let i=1;i<=count;i++) {
                const p={x:ArticulatedBody.quantize(unit.x-D.cos(dir)*spacing*i),y:ArticulatedBody.quantize(unit.y-D.sin(dir)*spacing*i),
                    z:unit.z??0,dir:D.atan2(D.sin(dir),D.cos(dir)),vx:0,vy:0,vz:0,taper:taper(i)};
                if(clear&&!clear(p,radius*p.taper,parts.at(-1)??unit))break;
                parts.push(p);
            }
            if(parts.length>best.length)best=parts;
            if(parts.length===count)break;
        }
        // A blocked spawn unfolds within the collision solver instead of crossing a wall.
        while(best.length<count){
            const {x,y,z,dir}=best.at(-1)??unit;
            best.push({x,y,z:z??0,dir,vx:0,vy:0,vz:0,taper:taper(best.length+1)});
        }
        unit.chain=best;
    }

// Only the root owns AI, health and loot. Contacts are derived views.
    contacts() {
        const unit=this.#unit;
        if (!unit.chain) return [unit];
        let list = this.#contacts;
        if (list && list[1]?.link === unit.chain[0]) return list;
        list=[unit];
        for (const [index,link] of unit.chain.entries()) {
            const part = Object.create(unit); // Collision facade delegates live faction/HP to the root, never a saved unit.
            Object.assign(part, {link,ownerUnit:unit,linkIndex:index+1,chain:null,
                radius:unit.radius*link.taper,impact:null,special:null});
            for (const key of ['x','y','z','dir']) Object.defineProperty(part,key,{
                get:()=>link[key],set:v=>{link[key]=v;},
            });
            Object.defineProperty(part,'motion',{value:new ArticulatedLink(part)});
            list.push(part);
        }
        this.#contacts=list;
        return list;
    }

    closest(point,index) {
        const unit=this.#unit;
        if (!unit?.chain) return unit;
        const bodies=this.contacts();
        if (Number.isInteger(index) && bodies[index]) return bodies[index];
        let best=unit, gap=ArticulatedBody.#distance(unit,point)-unit.radius;
        for(let i=1;i<bodies.length;i++){
            const part=bodies[i], d=ArticulatedBody.#distance(part,point)-part.radius;
            if(d<gap) { best=part; gap=d; }
        }
        return best;
    }

// Bilateral distance and bend constraints. The motor on the head is
// heavier than the followers, but a pull can still move the entire body.
    couple(spec,seconds,move,react) {
        const bodies=this.contacts();
        const p=bodies.map((b,i)=>({x:b.x,y:b.y,z:b.z??0,dir:b.dir,weight:i?1/b.link.taper:.24}));
        const rest=spec.spacing;
        for(let pass=0;pass<10;pass++){
            for(let k=1;k<p.length;k++){
                const i=pass%2 ? p.length-k : k;
                const a=p[i-1],b=p[i];
                const dx=a.x-b.x,dy=a.y-b.y;
                const heading=dx||dy ? D.atan2(dy,dx):b.dir;
                const angle=i===1 ? heading : a.dir+ArticulatedBody.limit(D.atan2(D.sin(heading-a.dir),D.cos(heading-a.dir)),.69);
                b.dir=D.atan2(D.sin(angle),D.cos(angle));
                const z=ArticulatedBody.limit(a.z-b.z,rest*.86);
                const span=Math.sqrt(Math.max(0,rest*rest-z*z));
                const ex=dx-span*D.cos(angle),ey=dy-span*D.sin(angle);
                const share=a.weight/(a.weight+b.weight);
                a.x-=share*ex;
                a.y-=share*ey;
                b.x+=(1-share)*ex;
                b.y+=(1-share)*ey;
                const ez=a.z-b.z-z;
                if(i>1)a.z=Math.max(0,a.z-ez*share);
                b.z=Math.max(0,b.z+ez*(i===1?1:1-share));
            }
        }
        const changes=[];
        for(let i=0;i<p.length;i++){
            const part=bodies[i],beforeX=part.x,beforeY=part.y;
            const dst=move(part,p[i]);
            part.x=ArticulatedBody.quantize(dst.x);part.y=ArticulatedBody.quantize(dst.y);
            changes.push({x:(part.x-beforeX)/seconds,y:(part.y-beforeY)/seconds});
            if(!i)continue;
            const l=part.link,prior=bodies[i-1];
            l.dir=D.atan2(prior.y-l.y,prior.x-l.x);
            l.vz=ArticulatedBody.quantize(ArticulatedBody.limit(l.vz+(p[i].z-l.z)*.45/seconds,560));
            l.z=ArticulatedBody.quantize(p[i].z);
        }
        const {x,y}=changes[0];
        if(D.hypot(x,y)>1)react(x*.35,y*.35);
        // Shear transfer gives an off-axis strike a delayed, local response.
        const v=bodies.map((b,i)=>i?{x:b.link.vx,y:b.link.vy}:changes[0]);
        for(let i=1;i<bodies.length;i++){
            const l=bodies[i].link;
            for(const axis of ['x','y']){
                const neighbor=(v[i-1][axis]+(v[i+1]??v[i])[axis])*.5;
                const key=axis==='x'?'vx':'vy';
                l[key]=ArticulatedBody.quantize(ArticulatedBody.limit(l[key]*.72+neighbor*.28+changes[i][axis]*.55,560));
            }
        }
    }
}

class ArticulatedLink {
    #body;
    constructor(body){this.#body=body;}
    impulse(vx,vy,vz,cap) {
        const part=this.#body;
        const {link}=part;
        const x=link.vx+vx,y=link.vy+vy;
        const f=Math.min(1,cap/(D.hypot(x,y)||1));
        link.vx=ArticulatedBody.quantize(x*f);
        link.vy=ArticulatedBody.quantize(y*f);
        link.vz=ArticulatedBody.quantize(ArticulatedBody.limit(link.vz+vz,cap));
    }

    prepare(seconds,gravity,fp) {
        const body=this.#body;
        const l=body.link;
        l.z=ArticulatedBody.quantize(Math.max(0,l.z+seconds*(l.vz-gravity*seconds*.5)));
        l.vz=l.z>0?ArticulatedBody.quantize(l.vz-gravity*seconds):0;
        body.impact={vxFP:Math.round(l.vx*fp),vyFP:Math.round(l.vy*fp),vzFP:Math.round(l.vz*fp)};
    }

    finish(bodies,i,dt,fp) {
        const body=this.#body;
        const l=body.link;
        const drag=D.pow(.5,dt/(l.z>0?410:215));
        l.vx=ArticulatedBody.quantize(bodies.ivx[i]/fp*drag);
        l.vy=ArticulatedBody.quantize(bodies.ivy[i]/fp*drag);
    }

}
