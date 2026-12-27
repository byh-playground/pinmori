import { group, box, ball, cyl, rod, tube, torus, eyes } from './kit.js';

const carbon = 0x293047, tire = 0x1b1d2a, iron = 0x51586b;
const ivory = 0xffedcf, white = 0xfffaf1, steel = 0xbfc6cf;
const red = 0xe82132, oxblood = 0x971431, amber = 0xffb714, yellow = 0xffd529;
const sides = [-1, 1];

function pistonGorilla(g, t, attack) {
    // Tucked legs stay behind the shoulders. The pistons telescope as the
    // fist follows its shoulder through the wind-up and ground strike.
    const body = group(g);
    body.rotation.y = 0.25;
    const gait = Math.sin(t);
    for (const s of sides) {
        if (g.userData.chassis) continue;
        const leg = group(body, s * 0.81, 0, -0.54 + 0.13 * s * gait);
        if (s > 0) leg.name = 'shoe';
        const lift = 0.13 * Math.max(0, s * gait);
        box(leg, ivory, 0, 0.15 + lift, 0.04, 0.73, 0.31, 0.88, 0.09);
        box(leg, carbon, 0, 0.41 + lift, -0.05, 0.63, 0.32, 0.58, 0.09);
        box(leg, red, 0, 0.77, 0, 0.65, 0.72, 0.62, 0.17).rotation.x = -0.3;
        cyl(leg, iron, s * 0.33, 0.8, -0.04, 0.2, 0.08, 'x');
    }
    const chest = group(body, 0, 1.49 + 0.06 * Math.sin(2 * t) + [0, 0.25, -0.23][attack], 0);
    box(chest, carbon, 0, -0.18, -0.17, 1.77, 1.18, 1.4, 0.35);
    box(chest, ivory, 0, -0.45, 0.36, 1.13, 0.51, 0.44, 0.13);
    box(chest, oxblood, 0, 0.36, -0.15, 2.09, 1.19, 1.43, 0.4);
    for (const s of sides) {
        const shoulder = group(chest, 1.35 * s, 0.32, 0.03);
        ball(shoulder, carbon, 0, -0.02, 0, 0.55);
        const cap = group(shoulder);
        cap.rotation.z = -s * 0.58;
        box(cap, red, 0, 0.25, 0, 1.1, 0.67, 1.16, 0.21);
        for (const z of [-0.18, 0.06]) box(cap, amber, 0, 0.588, z, 0.66, 0.025, 0.133, 0.01);
        cyl(cap, iron, s * 0.18, 0.24, 0.58, 0.067, 0.04, 'z');
        if (g.userData.chassis) continue;
        const elbow = [s * 1.81, 1.23 + [0, 0.86, -0.14][attack], 0.31 + s * gait * 0.13];
        const hand = [s * (1.58 - (attack === 2 ? 0.43 : 0)),
            0.64 + [0, 1.32, -0.03][attack] + 0.14 * Math.max(0, -s * gait),
            1.08 + s * gait * 0.2 + [0, -0.08, 0.38][attack]];
        rod(body, ivory, [s * 1.35, chest.position.y + 0.33, 0], elbow, 0.37);
        ball(body, carbon, ...elbow, 0.434);
        cyl(body, red, elbow[0] + s * 0.34, elbow[1], elbow[2], 0.305, 0.23, 'x');
        rod(body, steel, elbow, hand, 0.342);
        const fist = group(body, ...hand);
        if (s > 0) fist.name = 'fist';
        fist.rotation.z = -s * 0.18;
        fist.rotation.x = attack === 1 ? -0.28 : 0.38;
        box(fist, carbon, 0, -0.05, 0, 1.02, 0.88, 0.92, 0.19);
        box(fist, ivory, 0, 0.23, -0.27, 1.07, 0.7, 0.55, 0.16);
        box(fist, red, 0, 0.24, 0.23, 1.13, 0.65, 0.82, 0.125);
        for (const dx of [-0.336, 0, 0.336])
            box(fist, ivory, dx, -0.236, 0.398, 0.308, 0.54, 0.432, 0.08);
        box(fist, iron, -s * 0.516, -0.083, 0.123, 0.287, 0.49, 0.422, 0.132);
        for (const dx of [-0.33, 0.33]) cyl(fist, iron, dx, 0.176, 0.64, 0.051, 0.047, 'z');
    }
    const head = group(chest, 0, 0.51, 0.66);
    box(head, red, 0, 0.21, 0, 1.29, 1.22, 1.12, 0.31);
    box(head, red, 0, 0.69, 0, 0.63, 0.54, 1.15, 0.165);
    box(head, ivory, 0, 0.1, 0.39, 1.14, 0.96, 0.55, 0.18);
    eyes(head, 0, 0.264, 0.658, 1.019);
    box(head, ivory, 0, -0.176, 0.622, 1.25, 0.52, 0.526, 0.17);
    for (const s of sides) {
        cyl(head, oxblood, s * 0.6, 0.27, -0.025, 0.34, 0.23, 'x');
        cyl(head, amber, s * 0.72, 0.27, -0.025, 0.21, 0.07, 'x');
        ball(head, tire, s * 0.104, 0.079, 0.771, 0.063, 0.042, 0.048);
    }
}

function wreckingCrane(g, t, attack) {
    const cab = group(g, -0.81, 0, 0);
    cab.rotation.y = 0.06;
    box(cab, iron, 0, 0.43, 0, 1.55, 0.47, 1.89, 0.13);
    for (const s of sides) {
        const tread = group(cab, s * 0.709, 0.389, 0);
        box(tread, tire, 0, 0, 0, 0.54, 0.765, 2.11, 0.266);
        for (let i = -2; i <= 2; i++) {
            box(tread, carbon, 0, 0.367, 0.322 * i, 0.59, 0.094, 0.24, 0.04);
            box(tread, carbon, 0, 0.183 * i, 1.029 - 0.027 * i * i, 0.59, 0.109, 0.1, 0.025);
        }
        for (const z of [-0.655, 0, 0.655]) {
            cyl(tread, amber, s * 0.282, 0, z, 0.246, 0.111, 'x');
            cyl(tread, iron, s * 0.347, 0, z, 0.131, 0.056, 'x');
            const bolt = box(tread, yellow, s * 0.382, 0, z, 0.046, 0.105, 0.125, 0.014);
            bolt.rotation.x = t;
        }
    }
    cyl(cab, carbon, 0, 0.84, 0, 0.689, 0.25);
    box(cab, amber, 0, 1.144, -0.23, 1.724, 0.552, 1.31, 0.14);
    box(cab, amber, 0, 1.454, 0.52, 1.272, 1.164, 1.095, 0.166);
    eyes(cab, 0, 1.593, 1.069, 1.042);
    box(cab, carbon, 0, 1.076, 1.041, 0.878, 0.299, 0.222, 0.04);
    for (const x of [-0.23, 0, 0.23]) box(cab, yellow, x, 1.084, 1.16, 0.14, 0.19, 0.049);
    for (const s of sides) {
        box(cab, carbon, s * 0.635, 1.646, 0.54, 0.042, 0.464, 0.451);
        for (let i = -1; i <= 1; i++)
            box(cab, tire, s * 0.858, 1.144, -0.51 + i * 0.28, 0.036, 0.39, 0.164, 0.014).rotation.x = -0.4;
    }
    const pivot = group(cab, -0.51, 1.95, -0.41);
    cyl(pivot, carbon, 0, 0, 0, 0.444, 0.7, 'z');
    cyl(pivot, yellow, 0, 0, 0.365, 0.239, 0.075, 'z');
    const boom = group(pivot);
    boom.rotation.z = g.userData.detached ? 0.524 : 0.524 + 0.026 * Math.sin(t) + [0, 0.142, -0.241][attack];
    const span = 3.24;
    for (const s of sides) {
        box(boom, amber, span / 2, s * 0.187, 0, span, 0.122, 0.33);
        cyl(boom, amber, span, 0, s * 0.184, 0.3, 0.118, 'z');
    }
    for (let i = 0; i < 7; i++)
        box(boom, yellow, span * (i + 0.5) / 7, 0, 0, 0.125, 0.61, 0.24).rotation.z = (i % 2 ? 1 : -1) * 0.896;
    cyl(boom, carbon, span, 0, 0, 0.236, 0.308, 'z');
    cyl(boom, iron, span, 0, 0.255, 0.115, 0.089, 'z');
    if (g.userData.detached) return;
    const chain = group(boom, span + 0.247, 0, 0);
    chain.rotation.z = -boom.rotation.z + 0.17 * Math.sin(t + 0.49) + [0, 0.338, -0.25][attack];
    for (let i = 0; i < 5; i++) {
        const link = torus(chain, steel, 0, -0.129 - i * 0.229, 0, 0.093, 0.037, i % 2 ? 'x' : 'z');
        link.scale.y = 1.82;
    }
    cyl(chain, amber, 0, -1.22, 0, 0.22, 0.194);
    const weight = group(chain, 0, -1.878, 0);
    weight.name = 'strike';
    weight.rotation.y = 0.29 * Math.sin(t);
    ball(weight, iron, 0, 0, 0, 0.644);
    for (const latitude of [-0.82, 0, 0.82]) {
        const count = latitude ? 4 : 6;
        for (let i = 0; i < count; i++) {
            const spoke = group(weight);
            spoke.rotation.order = 'YXZ';
            spoke.rotation.y = 2 * Math.PI * (i + (latitude ? 0.5 : 0)) / count;
            spoke.rotation.x = Math.PI / 2 - latitude;
            cyl(spoke, amber, 0, 0.623, 0, 0.146, 0.077);
            cyl(spoke, ivory, 0, 0.79, 0, 0.133, 0.29, 'y', 0.009);
        }
    }
}

function coilSnail(g, t, attack) {
    const mint = 0x23bf80, forest = 0x086353, lime = 0xacf74e;
    const body = group(g);
    body.rotation.y = -0.47;
    box(body, ivory, 0, 0.28, -0.07, 1.78, 0.47, 3.94, 0.233);
    box(body, forest, 0, 0.53, -0.14, 1.721, 0.25, 3.59, 0.121);
    box(body, mint, 0, 0.68, -0.123, 1.65, 0.202, 3.51, 0.09);
    for (const s of sides) {
        for (let i = 0; i < 5; i++) {
            const pad = group(body, s * 0.846, 0.178, -1.45 + 0.46 * i);
            pad.position.z += 0.071 * Math.sin(t - i);
            box(pad, amber, 0, 0, 0, 0.207, 0.214, 0.298, 0.044);
        }
    }

    // A single wire winds around a dark ferrite toroid. Every turn crosses
    // the outer rim and returns through the bore, as on a real choke.
    const coil = group(body, 0, 1.89, -0.59);
    coil.rotation.x = 0.04 * Math.sin(t) + [0, -0.13, 0.21][attack];
    const major = 0.871, minor = 0.355, windings = 22;
    torus(coil, 0x67321e, 0, 0, 0, major, minor - 0.01, 'x');
    const path = [];
    for (let i = 0; i <= 16 * windings; i++) {
        const u = 2 * Math.PI * i / (16 * windings);
        const a = u * windings;
        const r = major + minor * Math.cos(a);
        path.push([minor * Math.sin(a), -r * Math.cos(u), r * Math.sin(u)]);
    }
    tube(coil, attack === 2 ? 0xffb338 : 0xe8792e, path, 0.111);
    cyl(coil, carbon, 0, 0, 0, 0.431, 0.978, 'x');
    cyl(coil, steel, 0.51, 0, 0, 0.315, 0.076, 'x');
    cyl(coil, iron, 0.56, 0, 0, 0.249, 0.068, 'x');
    cyl(coil, forest, -0.511, 0, 0, 1.285, 0.211, 'x');
    torus(coil, lime, -0.393, 0, 0, 1.206, 0.116, 'x');
    const neck = group(body, 0, 0.65, 1.46);
    neck.rotation.x = 0.021 * Math.sin(t) + [0, -0.16, 0.177][attack];
    box(neck, mint, 0, 0.317, -0.181, 1.499, 1.489, 1.158, 0.329);
    box(neck, ivory, 0, 0.437, 0.24, 1.389, 1.034, 1.057, 0.248);
    box(neck, iron, 0, -0.205, 0.316, 1.267, 0.442, 0.923, 0.171);
    for (const s of sides) {
        box(neck, lime, s * 0.737, 0.483, -0.24, 0.102, 0.296, 0.254, 0.042);
        const base = [s * 0.32, 0.908, 0.313];
        const tip = [s * (0.51 + 0.071 * Math.sin(t)), 1.829 + 0.053 * s * Math.sin(t), 0.532];
        rod(neck, iron, base, tip, 0.059);
        ball(neck, amber, ...tip, 0.174);
        ball(neck, 0xfffa90, tip[0], tip[1] + 0.026, tip[2] + 0.069, 0.126);
        ball(neck, 0x151329, s * 0.333, 0.473, 0.755, 0.087, 0.113, 0.067);
        ball(neck, white, s * 0.333 + 0.02, 0.524, 0.813, 0.023);
        cyl(neck, amber, s * 0.62, -0.097, 0.652, 0.222, 0.227, 'z');
        cyl(neck, 0xfffa9d, s * 0.62, -0.097, 0.784, 0.146, 0.099, 'z');
    }
}

function rocketWalker(g, t, attack) {
    const body = group(g);
    body.rotation.y = -0.119;
    const hull = group(body, 0, 1.311 + 0.055 * Math.sin(2 * t) - (attack === 2 ? 0.108 : 0), 0);
    box(hull, carbon, 0, -0.288, 0, 1.746, 0.56, 2.762, 0.184);
    box(hull, ivory, 0, 0.243, 0, 1.77, 1.04, 2.525, 0.2);
    box(hull, white, 0, 0.213, 1.194, 1.59, 0.997, 0.697, 0.15);
    eyes(hull, 0, 0.276, 1.529, 1.315);
    for (const s of sides) {
        box(hull, red, s * 0.864, 0.262, 0.082, 0.141, 0.765, 1.463, 0.068);
        for (const z of [-0.35, 0, 0.35])
            box(hull, white, s * 0.943, 0.251, z, 0.044, 0.41, 0.14, 0.012).rotation.x = -0.5;
        if (g.userData.chassis) continue;
        for (const f of sides) {
            const foot = group(body, s * 1.31, 0.151, f * 1.143 + s * f * 0.131 * Math.sin(t));
            if (s > 0 && f > 0) foot.name = 'shoe';
            foot.position.y += Math.max(0, s * f * Math.cos(t)) * 0.142;
            const hip = [s * 0.728, hull.position.y - 0.275, f * 0.868];
            const knee = [s * 1.123, 1.012, foot.position.z];
            rod(body, iron, hip, knee, 0.247);
            ball(body, carbon, ...knee, 0.308);
            const armor = group(body, s * 1.24, foot.position.y + 0.541, foot.position.z);
            armor.rotation.z = s * 0.342;
            box(armor, ivory, 0, 0.012, 0, 0.529, 0.931, 0.626, 0.147);
            cyl(armor, amber, s * 0.263, 0.167, 0, 0.112, 0.084, 'x');
            box(foot, carbon, 0, 0.18, 0, 0.437, 0.374, 0.523);
            box(foot, red, 0, 0, 0, 0.645, 0.32, 0.751, 0.091);
            box(foot, amber, s * 0.328, 0, 0, 0.045, 0.206, 0.132, 0.022);
        }
    }
    box(hull, carbon, 0, 0.855, -0.11, 1.591, 0.45, 1.312, 0.125);
    const rack = group(hull, 0, 1.501, -0.106);
    rack.rotation.x = -0.306 - (attack === 1 ? 0.207 : 0) - 0.044 * Math.cos(t);
    for (const x of [-0.654, 0, 0.654]) for (const y of [-0.329, 0.329]) {
        cyl(rack, carbon, x, y, -0.571, 0.318, 1.428, 'z');
        cyl(rack, amber, x, y, -0.86, 0.345, 0.221, 'z');
        const shot = group(rack, x, y, attack === 2 && y > 0 && !x ? 0.525 : 0);
        cyl(shot, white, 0, 0, 0.54, 0.299, 1.214, 'z');
        cyl(shot, iron, 0, 0, 1.136, 0.312, 0.107, 'z');
        cyl(shot, red, 0, 0, 1.429, 0.29, 0.505, 'z', 0.076);
        ball(shot, red, 0, 0, 1.667, 0.084);
    }
}

export const models = {
    10: pistonGorilla,
    11: wreckingCrane,
    12: coilSnail,
    13: rocketWalker,
};
