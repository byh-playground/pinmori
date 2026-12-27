import { THREE, box, cyl, ball, tube } from './kit.js';

// Straight, foreshortenable piston skins. End caps extend across the pivot
// so the pins stay closed when an ankle crosses in front of its elbow.
const finishes = {
    2: [0x34394c,0xbfc6cf,0x203981],
    6: [0xf57921,0xd6ddea,0xffad0a],
    10: [0xc71633,0xbfc6cf,0xe52132],
    13: [0x51586b,0xffedcf,0xffad0a],
    17: [0x434556,0xbfc6cf,0xffb714],
    19: [0x721936,0xe82637,0x9f1425],
};
export function jointModel(id,frame) {
    const [upper,lower,accent] = finishes[id];
    const g = new THREE.Group();
    if (frame===6) {
        cyl(g,0x262538,0,0,0,.52,.43,'z');
        cyl(g,accent,0,0,.24,.435,.22,'z');
        ball(g,0xbfc6cf,0,0,.35,.245,.245,.095);
    } else if (id===2 && frame===5) {
        cyl(g,upper,0,0,0,.22,2.9);
        const points=[];
        for(let i=0;i<=80;i++) {
            const theta=i*Math.PI/8;
            points.push([.53*Math.sin(theta),i/80*2.7-1.35,.53*Math.cos(theta)]);
        }
        tube(g,lower,points,.117);
    } else {
        const color=frame===4 ? upper : lower;
        box(g,color,0,0,0,.84,2.75,.76,.19);
        for (const s of [-1,1]) {
            box(g,0x30344c,0,s*1.22,0,.87,.19,.79,.065);
            box(g,color,0,s*1.04,0,.97,.22,.89,.08);
        }
    }
    g.userData.independent=true;
    return g;
}
