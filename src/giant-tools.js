import { solveTwoBone } from '@gamekit/kinematics';
import { project } from './art.js';
import { strikeParts as cells } from './giant-parts.js';
import { strikeParts, restingParts } from './giant-strike.js';

// Material maps are lit at the articulated part's facing. The pose centre
// comes from the simulation, never from an animation frame or attack cue.
const pt = p => project(p.x, p.y, p.z);
const length = (a,b) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z);
const dx = (a,b) => b.x-a.x;
const dy = (a,b) => b.y-a.y;
const angle = (a,b) => Math.atan2(dy(a,b),dx(a,b));
const gap = (a,b) => Math.hypot(dx(a,b),dy(a,b));

function extend(leg, part, scale, span, up) {
    const root = leg.root;
    const pole = {x: -leg.side, y: -leg.side, z: up};
    const reach = length(root,part);
    // Telescoping pistons provide the extra stroke at long reach. Keep
    // clearance at the elbow so the two links never snap through a line.
    const bone = Math.max(span*scale, reach*.514);
    const {joint} = solveTwoBone(root,part,pole,bone);
    return {...leg, joint, end:part, contact:part};
}

export function fitPinStrike(links, input) {
    if (!input.action || !input.unit) return links;
    const parts = strikeParts(input.unit,input.action);
    if (!parts.length) return links;
    return links.map(link=>{
        const legs = link.legs.map((leg,i)=>{
            if (!(i%2)) return leg;
            const part = parts[link.part*2 + (leg.side>0 ? 1:0)];
            if (!part) return leg;
            const size = input.scale*link.taper;
            const pole = { x:-Math.sin(link.dir)*leg.side, y:Math.cos(link.dir)*leg.side, z:1 };
            const bone = Math.max(6.3*size, length(leg.root,part)*.515);
            const {joint} = solveTwoBone(leg.root,part,pole,bone);
            return {...leg,joint,end:part,contact:part};
        });
        return {...link,legs};
    });
}

export function prepareTools(id, input, bearing, rig, lighting) {
    if (!cells[id] || !input.unit) return rig;
    const attacking = input.action && strikeParts(input.unit,input.action);
    const inMotion = !!attacking?.length;
    if (id===10) {
        if (inMotion) {
            rig.legs = rig.legs.map(leg => {
                if (!leg.hand) return leg;
                const contact = attacking.find(part => part.side===leg.side);
                return contact ? extend(leg,contact,input.scale,19,.53) : leg;
            });
        }
        return rig;
    }
    const parts = inMotion ? attacking : restingParts(input.unit,id,bearing);
    const centre = pt(input);
    const steel = lighting.queue('17:5',false);
    const pivot = lighting.queue('17:6',false);
    const shell = id===19 ? lighting.queue('19:2',false) : null;
    const items = parts.map(part=>{
        const pos=pt(part);
        const forward = dx(centre,pos);
        const mirror = forward<0 && id!==11;
        const sprite = lighting.queue(id+':'+cells[id],mirror);
        let a,b;
        if (part.ax != null) {
            a = project(part.ax,part.ay,part.z);
            b = project(part.bx,part.by,part.z);
        }
        if (!a && (id===1 || id===15)) {
            const half=23*input.scale-part.radius;
            const u=-Math.sin(bearing)*half,v=Math.cos(bearing)*half;
            a=project(part.x-u,part.y-v,part.z);
            b=project(part.x+u,part.y+v,part.z);
        }
        return {part,pos,sprite,mirror,a,b};
    });
    rig.tools = {items,steel,pivot,shell,active:inMotion};
    return rig;
}

function shaft(r, sprite, a, b, width) {
    const len = gap(a,b);
    if (len < .02) return;
    r.sprite(sprite,(a.x+b.x)/2,(a.y+b.y)/2,
        width/sprite.w,(len+width*.28)/sprite.h,false,angle(a,b)-Math.PI/2);
}
function pin(r, sprite, p, width) {
    r.sprite(sprite,p.x,p.y,width/sprite.w);
}
function blade(r, item, rot, w, h) {
    const {pos,sprite,mirror}=item;
    r.sprite(sprite,pos.x,pos.y,w/sprite.w,h/sprite.h,false,rot-(mirror ? Math.PI:0));
}
function basePoint(pose, x, y) {
    const {sx,sy,magnitude:s,flip,squash=1,tilt=0}=pose;
    const u=x*(flip?1:-1)*s*squash, v=y*s/squash;
    return {x:sx + u*Math.cos(tilt)-v*Math.sin(tilt),y:sy + u*Math.sin(tilt)+v*Math.cos(tilt)};
}
function bridge(r, tools, a,b,w) {
    shaft(r,tools.steel,a,b,w);
    pin(r,tools.pivot,a,w*1.4);
}

function cable(r, tools, hook, ball, s) {
    const distance=gap(hook,ball);
    const count=Math.max(4,Math.min(28,Math.ceil(distance/(2.8*s))));
    const sag=Math.max(0,5*s-distance*.028);
    let last=hook;
    for (let i=1;i<=count;i++){
        const t=i/count;
        const p={x:hook.x+dx(hook,ball)*t, y:hook.y+dy(hook,ball)*t+4*t*(1-t)*sag};
        shaft(r,tools.steel,last,p,(i%2?1.8:1.08)*s);
        last=p;
    }
}

// Ground projection of the working face determines both its apparent
// length and its yaw. Metal rails extend from the chassis to the bearings.
function ram(r,pose,item) {
    const {rig, magnitude:s} = pose;
    const {a,b,pos,part}=item;
    const barrel=rig.id===15;
    const d=gap(a,b)||1;
    const ux=dx(a,b)/d, uy=dy(a,b)/d;
    for(const sign of [-1,1]){
        const p=basePoint(pose,-5+sign*8,-12);
        const polarity = sign*(pose.flip ? 1:-1)*(ux<0?-1:1);
        const q={x:pos.x+polarity*ux*d*.37,y:pos.y+polarity*uy*d*.37};
        bridge(r,rig.tools,p,q,3.3*s);
    }
    let rot=Math.atan2(-ux,uy);
    if (Math.cos(rot)*dx(basePoint(pose,0,-10),pos)+Math.sin(rot)*dy(basePoint(pose,0,-10),pos)<0) rot+=Math.PI;
    blade(r,item,rot,Math.max(s*(barrel?18:13),2*part.radius),d+part.radius*2);
}

function claw(r,pose,item) {
    const {rig,magnitude:s}=pose;
    const {part,pos}=item;
    const side = -part.side;
    const shoulder=basePoint(pose,(pose.flip?1:-1)*side*16,-24);
    const towards = angle(shoulder,pos);
    const rot=rig.tools.active?towards:Math.atan2(3,-side*8);
    const tip={x:pos.x-Math.cos(rot)*part.radius*.50,y:pos.y-Math.sin(rot)*part.radius*.50};
    const joint = solveTwoBone({...shoulder,z:0},{...tip,z:0},
        {x:side,y:-.65,z:0},Math.max(9*s,gap(shoulder,tip)*.53)).joint;
    shaft(r,rig.joints.upper,shoulder,joint,4.5*s);
    shaft(r,rig.joints.upper,joint,tip,4*s);
    pin(r,rig.joints.pivot,joint,5.2*s);
    blade(r,item,rot,2*part.radius,1.7*part.radius);
}

function wing(r,pose,item) {
    const {pos,part}=item;
    const {rig,magnitude:s}=pose;
    const origin=basePoint(pose,-3,-18);
    const size=2*part.radius;
    if (gap(origin,pos)>part.radius) shaft(r,rig.tools.steel,origin,pos,s*3.2);
    blade(r,item,angle(origin,pos),size,size*.94);
}

function drill(r,pose,item) {
    const mount=basePoint(pose,-9,-25);
    const {pos,part}=item;
    const {rig,magnitude:s}=pose;
    bridge(r,rig.tools,mount,pos,4*s);
    blade(r,item,angle(mount,pos),part.radius*2,part.radius);
}

function tail(r,pose,item) {
    const {rig,magnitude:s}=pose;
    const root=basePoint(pose,15,-17);
    const {pos,part}=item;
    const rise=Math.max(20*s,gap(root,pos)*.26);
    const count=Math.max(6,Math.min(20,Math.round(gap(root,pos)/(7*s))+3));
    let prev=root;
    for(let i=1;i<=count;i++){
        const t=i/count, u=1-t;
        const p={
            x:root.x+dx(root,pos)*(3-2*t)*t*t+(pose.flip?1:-1)*17*s*t*u*u,
            y:root.y+dy(root,pos)*t-4*t*u*rise,
        };
        const length=gap(prev,p);
        const width=s*(7-2*t);
        const a=angle(prev,p);
        const sprite=rig.tools.shell;
        r.sprite(sprite,(prev.x+p.x)/2,(prev.y+p.y)/2,(length+width*.3)/sprite.w,width/sprite.h,false,a);
        if (i===count) blade(r,item,a,part.radius*2,part.radius);
        prev=p;
    }
}

export function drawTools(r,pose,front) {
    const {rig:m,magnitude:s}=pose;
    if (!m.tools) return;
    for (const item of m.tools.items) {
        const {pos,part,sprite}=item;
        // Wings go behind the cockpit. Crossing parts sort by actual depth.
        const foreground=m.id!==9 && (pos.depth>=m.depth || m.tools.active || m.id===11 || m.id===19);
        if (front!==foreground) continue;
        switch (m.id) {
            case 1: case 15: ram(r,pose,item); break;
            case 6: claw(r,pose,item); break;
            case 9: wing(r,pose,item); break;
            case 11: {
                const hook=basePoint(pose,14,-39);
                cable(r,m.tools,hook,pos,s);
                pin(r,sprite,pos,part.radius*2);
                break;
            }
            case 17: drill(r,pose,item); break;
            case 19: tail(r,pose,item); break;
        }
    }
}
