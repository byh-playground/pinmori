import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
export { THREE };

const materials = new Map();
// Shared model swatches carry a physical finish independently of lighting.
const finishes = new Map([
    [[0xe8792e,0xffb338,0xffad0a,0xffb017,0xffbb11,0xffb714], [.34,.54]],
    [[0x9199af,0xd6ddea,0x656e8a,0xbfc6cf,0x51586b,0x818598,0xd6d6e3], [.37,.62]],
    [[0x323542,0x20212c,0x1b1d2a,0x201e2a,0x232536], [.84,.02]],
].flatMap(([colors,finish])=>colors.map(c=>[c,finish])));
function finish(color) {
    if (color?.isMaterial) return color;
    if (!materials.has(color)) {
        const [roughness,metalness] = finishes.get(new THREE.Color(color).getHex()) ?? [.48,.08];
        materials.set(color,new THREE.MeshStandardMaterial({ color, roughness, metalness }));
    }
    return materials.get(color);
}
function place(g, obj, x, y, z) {
    obj.position.set(x,y,z);
    g.add(obj);
    return obj;
}
function mesh(g,c,geo,x,y,z) {
    return place(g,new THREE.Mesh(geo,finish(c)),x,y,z);
}
export function group(g,x=0,y=0,z=0) {
    return place(g,new THREE.Group(),x,y,z);
}
export function box(g,c,x,y,z,w,h,d,r=.06) {
    const geo = r ? new RoundedBoxGeometry(w,h,d,3,Math.min(w/2,h/2,d/2,r)) : new THREE.BoxGeometry(w,h,d);
    return mesh(g,c,geo,x,y,z);
}
export function ball(g,c,x,y,z,rx,ry=rx,rz=rx) {
    const obj = mesh(g,c,new THREE.SphereGeometry(1,32,20),x,y,z);
    obj.scale.set(rx,ry,rz);
    return obj;
}
function axisOf(o,axis,initial) {
    const target = new THREE.Vector3(+(axis==='x'),+(axis==='y'),+(axis==='z'));
    o.quaternion.setFromUnitVectors(initial,target);
    return o;
}
export function cyl(g,c,x,y,z,r,h,axis='y',topRadius=r) {
    return axisOf(mesh(g,c,new THREE.CylinderGeometry(topRadius,r,h,40),x,y,z),axis,new THREE.Vector3(0,1,0));
}
export function rod(g,c,a,b,r) {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b);
    const mid = p.clone().lerp(q,.5);
    const o = cyl(g,c,mid.x,mid.y,mid.z,r,p.distanceTo(q));
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),q.sub(p).normalize());
    return o;
}
export function tube(g,c,points,r) {
    const curve = new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
    return mesh(g,c,new THREE.TubeGeometry(curve,Math.max(24,points.length*3),r,10,false),0,0,0);
}
export function torus(g,c,x,y,z,r,rs,axis='z') {
    return axisOf(mesh(g,c,new THREE.TorusGeometry(r,rs,12,48),x,y,z),axis,new THREE.Vector3(0,0,1));
}
const glow = new THREE.MeshBasicMaterial({color:0xffea65});
export function eyes(g,x,y,z,w=1) {
    const visor=group(g,x,y,z);
    visor.scale.setScalar(w);
    box(visor,0x201e2a,0,0,0,1,.41,.15,.073);
    for(const s of [-1,1]){
        box(visor,0xff7800,.214*s,0,.08,.308,.137,.055,.027).rotation.z=s*.33;
        box(visor,glow,.214*s,0,.108,.255,.092,.022,.011).rotation.z=s*.33;
    }
    return visor;
}
