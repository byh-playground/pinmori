import { THREE, group, box, ball, cyl, rod, tube, torus, eyes } from './kit.js';

const ink = '#1d2536', tread = '#323542', steel = '#9199af', ivory = '#fff1cf';
const gold = '#ffbb11', amber = '#ef7903', blue = '#1c58dc', navy = '#142b73';
const red = '#ec213c', light = '#fff890';
const tau = Math.PI * 2;
const both = [-1, 1];

function glow(mesh, color, energy = 1) {
    mesh.material = mesh.material.clone();
    mesh.material.emissive.set(color);
    mesh.material.emissiveIntensity = energy;
    return mesh;
}

function casting(g, color, outline, z, depth, r) {
    const geo = new THREE.ExtrudeGeometry(outline, {
        depth: depth - 2 * r, bevelEnabled: true, bevelSegments: 4, bevelThickness: r, bevelSize: r,
    });
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, metalness: 0.18, roughness: 0.32 }));
    m.position.z = z - depth / 2 + r;
    g.add(m);
    return m;
}

// Repeating steel pads travel around the sprockets rather than through the tracks.
function caterpillar(g, side, t) {
    const belt = group(g, side * 1.22, .68, 0);
    box(belt, ink, 0, 0, 0, .76, 1.24, 3.32, .34);
    const radius = .62, length = 2.1, arc = Math.PI * radius;
    const perimeter = 2 * (length + arc);
    for (let i = 0; i < 24; i++) {
        const s = ((i + t / tau * 3) / 24 * perimeter) % perimeter;
        const sign = s < length + arc ? 1 : -1;
        const u = s % (length + arc);
        const a = Math.max(0, (u - length) / radius);
        const y = sign * radius * Math.cos(a);
        const z = sign * (Math.min(length, u) - length / 2 + radius * Math.sin(a));
        box(belt, tread, 0, y, z, .87, .145, .355, .042).rotation.x = a;
    }
    for (const z of [-1, 0, 1]) {
        const axle = group(belt, side * .41, 0, z);
        cyl(axle, amber, 0, 0, 0, .475, .11, 'x');
        cyl(axle, gold, side * .055, 0, 0, .44, .13, 'x');
        cyl(axle, '#ba5807', side * .115, 0, 0, .22, .03, 'x');
        cyl(axle, gold, side * .15, 0, 0, .15, .12, 'x');
    }
}

function bulldozer(g, t, attack) {
    for (const side of both) caterpillar(g, side, t);
    const cab = group(g, 0, 1.46 + .045 * Math.sin(t * 2), -.14);
    cab.rotation.x = attack === 1 ? -.09 : attack === 2 ? .048 : 0;
    box(cab, ink, 0, -.43, 0, 2.45, .58, 2.8, .2);
    box(cab, gold, 0, .4, -.31, 2.15, 1.43, 2.34, .33);
    box(cab, '#ffcf29', 0, 1.03, -.29, 1.81, .23, 1.56, .11);
    box(cab, tread, 0, 1.14, -.72, .94, .22, .48, .09);
    for (const side of both) {
        for (const z of [-.94, -.53, -.12])
            box(cab, ink, side * 1.07, .48, z, .074, .64, .21).rotation.x = -.23;
        cyl(cab, amber, side * 1.11, -.01, -1.03, .26, .24, 'x');
        box(cab, gold, side * .98, -.02, 1.01, .37, .48, 1.26, .11);
        box(cab, ink, side * .79, .05, 1.24, .3, .54, 1.04, .1);
    }
    box(cab, ivory, 0, .58, 1.04, 1.8, 1.14, 1.12, .225);
    eyes(cab, 0, .61, 1.63, 1.53);
    for (const side of both) {
        const p = [side * (.63 + .048 * Math.sin(t)), 1.99, 1.3];
        tube(cab, tread, [[side * .32, 1.12, 1.09], [side * .38, 1.62, 1.15], p], .071);
        cyl(cab, ink, side * .32, 1.16, 1.09, .12, .09);
        glow(ball(cab, gold, ...p, .169), '#ffb604');
        glow(ball(cab, light, p[0], p[1] + .015, p[2] + .077, .118), light);
    }
    if (g.userData.detached) return;
    const blade = group(cab, 0, -.16, 1.83);
    blade.name = 'strike';
    blade.rotation.x = attack === 1 ? -.55 : attack === 2 ? -.009 : .056 * Math.sin(t) - .055;
    for (const side of both) {
        if (!g.userData.weapon) rod(blade, steel, [side * 1.07, -.34, -1.3], [side * 1.08, -.51, .3], .145);
        const flank = new THREE.Shape();
        flank.moveTo(-1.06, -.85);
        flank.lineTo(-.14, .045);
        flank.lineTo(.09, .045);
        flank.lineTo(.16, -.85);
        flank.closePath();
        const cheek = casting(blade, gold, flank, 0, .22, .042);
        cheek.position.x = side * 1.35 - .068;
        cheek.rotation.y = Math.PI / 2;
    }
    box(blade, gold, 0, -.39, .05, 2.88, 1.07, .28, .095);
    box(blade, steel, 0, -.754, .54, 2.56, .92, .15, .04).rotation.x = -.88;
    box(blade, ink, 0, -.205, .202, 2.51, .52, .06, .025);
    for (let i = -1; i <= 1; i++) {
        const stripe = new THREE.Shape();
        const c = i * .757;
        stripe.moveTo(c - .38, -.455);
        stripe.lineTo(c + .005, -.455);
        stripe.lineTo(c + .38, .045);
        stripe.lineTo(c - .005, .045);
        stripe.closePath();
        casting(blade, gold, stripe, .234, .026, .003);
    }
    box(blade, steel, 0, -1.02, .87, 2.6, .16, .55);
    for (let i = -2; i <= 2; i++)
        box(blade, ivory, i * .57, -1.037, 1.184, .35, .18, .484, .043).rotation.x = .155;
}

function capacitor(g, t, attack) {
    const load = attack === 1 ? -.54 : attack === 2 ? .54 : .14 * Math.sin(t);
    const core = group(g, 0, 2.79 + load, 0);
    cyl(core, steel, 0, -.91, 0, .84, .38);
    for (const x of [-.26,.26]) box(core, gold, x, -.972, .786, .069, .23, .074, .026);
    cyl(core, navy, 0, 0, 0, .99, 1.76);
    cyl(core, blue, 0, .055, 0, 1, 1.59);
    torus(core, '#346fed', 0, .85, 0, .932, .058, 'y');
    cyl(core, steel, 0, .85, 0, .831, .09);
    cyl(core, '#d2d8e6', 0, .9, 0, .783, .04);
    for (const a of [0, Math.PI / 2])
        box(core, tread, 0, .928, 0, .122, .032, .95, .015).rotation.y = a + .3;
    box(core, ivory, 0, -.32, .843, 1.44, .76, .44, .19);
    for (const side of both) {
        ball(core, '#101522', side * .46, -.28, 1.057, .11, .126, .072);
        ball(core, ivory, side * .46 + .02, -.24, 1.118, .024);
    }
    box(core, '#a37350', 0, -.528, 1.068, .45, .042, .025, .012);
    for (let i = 0; i < 3; i++) box(core, ivory, .996, i * .28 - .06, 0, .05, .155, .48, .018);
    for (const side of both) {
        const knee = group(core, side * 1.19, -.64, .01);
        knee.rotation.z = side * .31;
        box(knee, navy, 0, -.16, 0, 1.05, .66, 1.0, .19);
        box(knee, blue, 0, .045, 0, 1.04, .72, 1.15, .215);
        for (const axis of ['x','z']) {
            const dx = axis === 'x' ? side * .55 : 0;
            const dz = axis === 'x' ? 0 : .6;
            cyl(knee, amber, dx, 0, dz, .243, .14, axis);
            cyl(knee, gold, dx * 1.1, 0, dz * 1.1, .193, .16, axis);
        }
        if (g.userData.chassis) continue;
        rod(g, ink, [side * 1.27, 1.62 + load, .024], [side * 1.19, 2.06 + load, .01], .193);
        const foot = group(g, 1.47 * side, .24, .08);
        if (side > 0) foot.name = 'shoe';
        foot.rotation.y = side * .15;
        box(foot, navy, 0, -.035, 0, 1.13, .37, 1.14, .09);
        box(foot, blue, 0, .075, 0, 1.14, .36, 1.17, .115);
        for (let i = -1; i <= 1; i++)
            box(foot, gold, i * .379, -.03, .644, .316, .31, .54, .067).rotation.x = .25;
        cyl(foot, steel, 0, .26, 0, .429, .105);
        cyl(foot, ink, 0, .34, 0, .343, .12);
        const a = [side * 1.47, .59, .03], b = [side * 1.28, 1.8 + load, .01];
        rod(g, '#485367', a, b, .108);
        const path = Array.from({length: 61}, (_, j) => {
            const u = j / 60, phase = tau * u * 4;
            return [a[0] + (b[0] - a[0]) * u + .283 * Math.cos(phase),
                a[1] + (b[1] - a[1]) * u, .283 * Math.sin(phase)];
        });
        tube(g, '#bbb6ad', path, .074);
    }
}

// Both pole shoes are cast into the arch. The metal pieces line up with
// the field as the poles charge, then spray outward on discharge.
function magnet(g, t, attack) {
    const charge = attack === 1 ? 1 : attack === 2 ? -.7 : 0;
    const body = group(g, 0, 1.71 + .1 * Math.cos(t) + .25 * charge, 0);
    body.rotation.x = -.24 - charge * .21;
    const horseshoe = new THREE.Shape();
    horseshoe.moveTo(-1.77, .02);
    horseshoe.bezierCurveTo(-1.77, 2.21, 1.77, 2.21, 1.77, .02);
    horseshoe.lineTo(.94, .02);
    horseshoe.quadraticCurveTo(.94, .34, .61, .34);
    horseshoe.lineTo(-.61, .34);
    horseshoe.quadraticCurveTo(-.94, .34, -.94, .02);
    horseshoe.closePath();
    casting(body, red, horseshoe, 0, 1.02, .069);
    for (const side of both) {
        const pole = group(body, 1.35 * side, 0, 0);
        const shade = side < 0 ? blue : red;
        box(pole, red, 0, .064, 0, .967, .57, 1.023);
        box(pole, '#e9e5da', 0, -.386, 0, .966, .37, 1.023);
        box(pole, shade, 0, -.918, 0, .97, .8, 1.032, .083);
        box(pole, ivory, 0, -.91, .525, .49, .123, .044, .02);
        if (side > 0) box(pole, ivory, 0, -.91, .529, .123, .462, .044, .018);
        cyl(pole, gold, side * .498, .16, 0, .211, .154, 'x');
        cyl(pole, amber, side * .366, .56, 0, .196, .174, 'x');
        box(body, gold, side * .209, 1.713, .074, .224, .124, .65);
        const arc = group(pole, 0, -1.39, 0);
        for (let i = 0; i < 2; i++) {
            const u = (t / tau + i * .5) % 1;
            const pulse = torus(arc, '#5deeff', -side * u * .14, -.27 * u, 0, .19 + u * .22, .037 - u * .023, 'y');
            glow(pulse, '#23a0ff', 1.5);
        }
    }
    eyes(body, 0, .97, .533, 1.65);
    box(body, ivory, 0, .48, .39, .84, .45, .33, .067);
    box(body, red, 0, 1.59, 0, 1.09, .2, .72, .07);

    const nut = new THREE.Shape();
    for (let k = 0; k < 6; k++)
        nut[k ? 'lineTo' : 'moveTo'](.22 * Math.cos(k * tau / 6), .22 * Math.sin(k * tau / 6));
    nut.closePath();
    nut.holes.push(new THREE.Path().absarc(0, 0, .116, 0, tau, true));
    for (let i = 0; i < 5; i++) {
        const phase = i * 2.51 + t;
        const x = [-.9, -.49, .02, .465, .7][i];
        const y = [.33, .83, 1.25, .56, 1.65][i];
        const n = group(g, x * (1 - .19 * charge), y + .12 * Math.sin(phase) + .2 * charge,
            (i % 2 ? .31 : .82) + (attack === 2 ? .6 : 0));
        n.rotation.set(.29 + .37 * Math.sin(phase), .15 + .54 * Math.cos(phase), phase);
        casting(n, '#d4cfc2', nut, 0, .17, .015);
    }
}

function jellyfish(g, t, attack) {
    const pulse = (1 + Math.sin(t)) / 2;
    const shell = group(g, 0, 1.61 + pulse * .21 + (attack === 1 ? .29 : 0), 0);
    const lime = '#8ee310';
    const dome = new THREE.LatheGeometry([
        new THREE.Vector2(.01, 0), new THREE.Vector2(.985, .02),
        ...Array.from({ length: 19 }, (_, i) => {
            const angle = i * Math.PI / 36;
            return new THREE.Vector2(.98 * Math.cos(angle), 1.02 + .98 * Math.sin(angle));
        }),
    ], 44);
    const plastic = new THREE.Mesh(dome, new THREE.MeshStandardMaterial({
        color: '#7cee05', emissive: '#54bc00', emissiveIntensity: .25 + pulse * .25,
        roughness: .21, metalness: .04, transparent: true, opacity: .52, depthWrite: false,
    }));
    shell.add(plastic);
    const diode = group(shell, 0, .085, 0);
    torus(shell, '#ceff83', 0, .213, 0, .919, .021, 'y');
    glow(ball(shell, '#f7ffcd', -.063, 1.719, .661, .122, .057, .087), '#faffcc', .56);
    glow(ball(shell, '#f1ffaf', -.546, 1.434, .695, .052, .14, .049), '#edffa0', .27).rotation.z = -.35;
    for (const side of both) {
        box(diode, '#f3ffa0', side * .304, .38, 0, .183, .8, .36);
        const post = box(diode, '#eaff58', side * .274, side < 0 ? .89 : .782, 0,
            side < 0 ? .206 : .368, side < 0 ? .53 : .26, .388);
        glow(post, '#bfff10', .8);
        cyl(shell, gold, side * .41, -.15, 0, .14, .34);
    }
    glow(ball(diode, light, 0, .915, 0, .256, .198, .235), light, 1 + pulse);
    cyl(shell, lime, 0, .044, 0, 1.071, .299);
    torus(shell, '#ccff5a', 0, .187, 0, 1.031, .042, 'y');
    torus(shell, '#579113', 0, -.095, 0, 1.015, .048, 'y');
    cyl(shell, ink, 0, -.152, 0, .711, .112);
    for (const side of both) ball(shell, '#19212d', side * .406, .036, .999, .095, .109, .086);
    for (let i = 0; i < 8; i++) {
        const angle = tau * (i + .21) / 8;
        const sway = .12 * Math.sin(i * 1.7 + t);
        const r = (i % 2 ? 1.63 : 1.97) + sway + (attack === 2 ? .32 : attack === 1 ? -.41 : 0);
        const tipY = .27 + .18 * (1 + Math.cos(t + i * 2.18));
        const p = (radius, y, a = angle) => [Math.sin(a) * radius, y, Math.cos(a) * radius];
        const top = shell.position.y;
        const tip = p(r, tipY, angle + sway);
        cyl(g, '#cb852c', ...p(.517, top - .22), .127, .245);
        tube(g, '#c78d49', [p(.517, top - .24), p(.673, top - .61),
            p(r * .857, top * .55, angle + sway), tip], .065);
        glow(ball(g, '#ffca20', ...tip, .153), '#f7b300', .55);
        glow(ball(g, light, tip[0] + .033, tip[1] + .021, tip[2] + .065, .108), light);
    }
}

export const models = { 1: bulldozer, 2: capacitor, 3: magnet, 4: jellyfish };
