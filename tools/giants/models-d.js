import { THREE, group, box, ball, cyl, rod, tube, torus, eyes } from './kit.js';

const iron = 0x343441, rubber = 0x20212c, steel = 0x818598, silver = 0xd6d6e3;
const red = 0xe93039, wine = 0x8d1027, gold = 0xffad0a, lemon = 0xffda34, cream = 0xffedd1;
const sides = [-1, 1];
const tau = 2 * Math.PI;

function lens(g, x, y, z, r) {
    const lamp = ball(g, 0xffe871, x, y, z, r);
    lamp.material = new THREE.MeshBasicMaterial({ color: 0xfff6af });
    return lamp;
}

// Bevel the thin edges of the bird's armour and the slicing faces of the claws.
function blade(g, color, path, depth, bevel = 0.035) {
    const outline = new THREE.Shape(path.map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ExtrudeGeometry(outline, {
        depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3,
    });
    geo.translate(0, 0, -depth / 2);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.33, metalness: 0.13 }));
    g.add(mesh);
    return mesh;
}

function roller(g, t, attack) {
    const orange = 0xff7d07;
    for (const side of sides) {
        const x = side * 1.04;
        box(g, rubber, x, 0.54, -0.65, 0.7, 1.02, 2.26, 0.36);
        for (const z of [-1.23, -0.12]) {
            cyl(g, gold, x + side * 0.31, 0.55, z, 0.392, 0.14, 'x');
            cyl(g, orange, x + side * 0.394, 0.55, z, 0.16, 0.04, 'x');
        }
        for (let i = 0; i < 6; ++i) {
            const z = -1.39 + i * 0.3;
            box(g, iron, x, 1.03, z, 0.73, 0.17, 0.24, 0.05);
            box(g, iron, x, 0.08, z, 0.73, 0.15, 0.24, 0.05);
        }
    }

    const cab = group(g, 0, 1.6 + 0.035 * Math.sin(2 * t), -0.55);
    cab.rotation.x = attack === 1 ? -0.18 : attack === 2 ? 0.12 : 0;
    box(cab, iron, 0, -0.42, 0, 2.44, 0.49, 2.02, 0.17);
    box(cab, orange, 0, 0.11, -0.53, 2.44, 0.89, 1.39, 0.19);
    box(cab, cream, 0, 0.49, 0.26, 1.93, 1.47, 1.32, 0.22);
    eyes(cab, 0, 0.62, 0.94, 1.57);
    box(cab, silver, 0, 1.06, 0.93, 1.68, 0.12, 0.26);
    for (const s of sides) {
        box(cab, iron, 1.205 * s, 0.13, -0.56, 0.09, 0.56, 0.95);
        for (const z of [-0.84, -0.56, -0.28]) box(cab, lemon, 1.26 * s, 0.13, z, 0.04, 0.35, 0.14);
        cyl(cab, gold, s * 0.59, 1.26, 0.38, 0.255, 0.12);
        cyl(cab, orange, s * 0.59, 1.45, 0.38, 0.181, 0.33, 'y', 0.156);
        lens(cab, s * 0.59, 1.58, 0.38, 0.155);
        cyl(cab, steel, s * 0.89, 0.78, -0.68, 0.172, 0.64);
        tube(cab, silver, [[s * 0.89, 1.05, -0.68], [s * 0.89, 1.47, -0.68], [s * 0.89, 1.56, -0.94]], 0.108);
    }

    if (g.userData.detached) return;
    const rollerHead = group(g);
    rollerHead.name = 'strike';
    const drum = group(rollerHead, 0, 0.99, 1.32);
    drum.rotation.x = t + (attack === 2 ? 0.4 : 0);
    cyl(drum, steel, 0, 0, 0, 0.85, 3.1, 'x');
    const toothGeometry = new THREE.ConeGeometry(0.198, 0.268, 4);
    const toothFinish = new THREE.MeshStandardMaterial({ color: cream, metalness: 0.28, roughness: 0.34 });
    for (let i = 0; i < 8; ++i) {
        const row = group(drum);
        row.rotation.x = tau * i / 8;
        for (let j = 0; j < 5; ++j) {
            const x = (j - 2) * 0.56 + (i % 2 ? 0.085 : -0.085);
            const tooth = new THREE.Mesh(toothGeometry, toothFinish);
            tooth.position.set(x, 0, 0.945);
            tooth.rotation.x = Math.PI / 2;
            row.add(tooth);
        }
    }
    box(rollerHead, orange, 0, 1.93, 0.72, 3.54, 0.21, 0.28, 0.098);
    for (const s of sides) {
        cyl(rollerHead, iron, s * 1.54, 0.99, 1.32, 0.81, 0.13, 'x');
        box(rollerHead, orange, s * 1.676, 1.44, 1.04, 0.2, 1.27, 0.32, 0.083).rotation.x = -0.59;
        cyl(rollerHead, orange, s * 1.697, 0.99, 1.32, 0.41, 0.27, 'x');
        cyl(rollerHead, wine, s * 1.84, 0.99, 1.32, 0.24, 0.08, 'x');
        cyl(rollerHead, lemon, s * 1.89, 0.99, 1.32, 0.161, 0.06, 'x');
    }
}

function woodpecker(root, t, attack) {
    const g = group(root);
    g.rotation.y = -0.56;
    const green = 0x7baa18, lime = 0xb9de33;
    const hips = group(g, 0, 1.24 + 0.055 * Math.sin(2 * t), 0);
    for (const s of sides) {
        if (root.userData.chassis) continue;
        const knee = [s * 0.55, 0.68 + 0.06 * Math.cos(t), -0.05];
        const foot = group(g, s * 0.57, 0.18 + Math.max(0, s * Math.sin(t)) * 0.2, 0.28 + s * Math.sin(t) * 0.25);
        if (s > 0) foot.name = 'shoe';
        rod(g, iron, [s * 0.52, hips.position.y, 0.26], knee, 0.174);
        cyl(g, steel, ...knee, 0.183, 0.325, 'x');
        rod(g, silver, knee, foot.position.toArray(), 0.111);
        box(foot, iron, 0, 0.03, 0, 0.65, 0.3, 0.43, 0.12);
        for (const x of [-0.22, 0.22]) {
            tube(foot, gold, [[x, 0.06, 0.03], [x, 0.055, 0.24], [x * 1.25, -0.11, 0.5]], 0.093);
        }
        cyl(hips, steel, s * 0.56, 0, 0.18, 0.25, 0.26, 'x');
        cyl(hips, gold, s * 0.72, 0, 0.18, 0.149, 0.09, 'x');
    }
    hips.rotation.x = root.userData.detached ? 0.11 : attack === 1 ? -0.42 : attack === 2 ? 0.86 : 0.11 + 0.065 * Math.sin(t);
    ball(hips, iron, 0, 0.51, -0.03, 0.79, 0.8, 0.87);
    box(hips, green, 0, 0.54, 0.46, 1.06, 0.68, 0.87, 0.2).rotation.x = -0.37;
    box(hips, lemon, 0, 0.49, 0.935, 0.54, 0.19, 0.076).rotation.x = -0.37;
    for (const s of sides) {
        const wing = group(hips, s * 0.81, 0.95, -0.12);
        wing.rotation.y = -s * (0.35 + (attack === 2 ? 0.54 : 0.08 * Math.cos(t)));
        wing.rotation.x = 0.7;
        box(wing, green, 0, -0.48, 0, 0.46, 1.74, 0.75, 0.21);
        box(wing, lime, 0, 0, 0, 0.6, 0.78, 0.93, 0.16);
        box(wing, iron, s * 0.253, -0.38, 0, 0.15, 0.5, 0.75);
        for (const z of [-0.222, 0, 0.222]) box(wing, gold, s * 0.334, -0.38, z, 0.037, 0.31, 0.121, 0.017);
    }
    const head = group(hips, 0, 1.518, 0.5);
    head.rotation.x = 0.12;
    box(head, cream, 0, 0, 0, 1.31, 1, 1.27, 0.29);
    // The drill masks the centre of the face. Continue the visor onto both cheeks.
    for (const s of sides) {
        const cheek = group(head, s * 0.641, 0.087, 0.384);
        cheek.rotation.y = s * 1.08;
        box(cheek, rubber, 0, 0, 0, 0.702, 0.456, 0.246, 0.078).rotation.z = s * 0.207;
        const slit = box(cheek, 0xff8c12, 0, 0, 0.138, 0.457, 0.172, 0.073);
        slit.rotation.z = s * 0.392;
        box(cheek, new THREE.MeshBasicMaterial({ color: 0xffe65c }), 0, 0, 0.174, 0.358, 0.106, 0.049).rotation.z = s * 0.392;
    }
    box(head, lime, 0, 0.5, 0.196, 0.59, 0.25, 1.42, 0.113);
    for (const dy of [0.36, -0.085]) {
        const crest = group(head, 0, dy, -0.37);
        crest.rotation.x = -Math.PI / 2 + 0.28;
        cyl(crest, red, 0, 0.413, 0, 0.39, dy > 0 ? 1.54 : 0.873, 'y', 0.026);
    }
    if (root.userData.detached) {
        cyl(head, iron, 0, -0.19, 0.677, 0.395, 0.2, 'z');
        return;
    }
    const drill = group(head, 0, -0.19, 0.762);
    drill.name = 'strike';
    drill.rotation.z = -t;
    cyl(drill, iron, 0, 0, 0, 0.395, 0.23, 'z');
    cyl(drill, gold, 0, 0, 0.82, 0.34, 1.51, 'z', 0.009);
    const thread = [];
    for (let i = 0; i <= 88; i++) {
        const u = i / 88, a = u * 4.5 * tau, r = 0.341 - 0.286 * u;
        thread.push([r * Math.cos(a), r * Math.sin(a), 0.074 + u * 1.301]);
    }
    tube(drill, lemon, thread, 0.055);
}

function bee(g, t, attack) {
    const body = group(g, 0, 1.32 + 0.093 * Math.sin(t), attack === 2 ? 0.24 : 0);
    body.rotation.x = attack === 1 ? -0.4 : attack === 2 ? 0.186 : 0.021 * Math.cos(t);
    ball(body, iron, 0, 0, -0.24, 0.884, 0.82, 1.57);
    for (const z of [-1.21, -0.488, 0.267]) {
        const r = 0.869 * Math.sqrt(1 - ((z + 0.24) / 1.57) ** 2);
        cyl(body, gold, 0, 0, z, r + 0.011, 0.388, 'z', r + (z < -0.25 ? 0.115 : -0.042)).scale.y = 0.948;
    }
    cyl(body, silver, 0, 0, -1.88, 0.01, 0.82, 'z', 0.274);
    ball(body, gold, 0, 0.05, 0.746, 0.99, 0.925, 0.862);
    box(body, cream, 0, -0.087, 1, 1.55, 1.06, 1.21, 0.43);
    eyes(body, 0, 0.106, 1.49, 1.64);
    cyl(body, steel, 0, -0.742, 1.019, 0.25, 0.518, 'y', 0.314);
    cyl(body, gold, 0, -1.104, 1.019, 0, 0.571, 'y', 0.21);

    for (const side of sides) {
        tube(body, rubber, [[0.286 * side, 0.775, 1], [0.407 * side, 1.182, 1.214], [0.566 * side, 1.375, 1.474]], 0.073);
        ball(body, gold, side * 0.566, 1.375, 1.474, 0.165);
        lens(body, side * 0.566, 1.39, 1.523, 0.127);
        const wing = group(body, side * 0.42, 0.61, -0.46);
        wing.rotation.z = side * (0.927 + 0.318 * Math.sin(t * 2));
        wing.rotation.x = -0.426;
        const glass = ball(wing, 0xb3deff, 0, 1, 0, 0.526, 1.217, 0.077);
        glass.material = new THREE.MeshStandardMaterial({ color: 0xc0e7ff, transparent: true, opacity: 0.616, roughness: 0.232 });
        const rim = torus(wing, cream, 0, 1, 0, 1, 0.037, 'z');
        rim.scale.set(0.51, 1.2, 1);
        tube(wing, cream, [[0, 0, 0.076], [0.093, 0.81, 0.076], [-0.113, 1.46, 0.076], [0, 2.15, 0.052]], 0.019);
        for (const [x, y, start] of [[-0.49, 1.06, 0.81], [0.47, 1.45, 0.81], [-0.294, 1.973, 1.46], [0.349, 1.86, 1.46]]) {
            rod(wing, cream, [start > 1 ? -0.113 : 0.093, start, 0.076], [x, y, 0.045], 0.021);
        }
        const pod = group(body, 1.287 * side, -0.29, 0.113);
        pod.rotation.y = 0.143 * side;
        pod.position.z += attack === 1 ? -0.212 : attack === 2 ? 0.44 : 0;
        const hex = (color, z, radius, depth) => {
            const part = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, depth, 6),
                new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.19 }));
            part.rotation.x = Math.PI / 2;
            part.position.z = z;
            pod.add(part);
        };
        hex(gold, 0, 0.676, 1.36);
        hex(iron, -0.545, 0.692, 0.198);
        hex(silver, 0.498, 0.726, 0.238);
        hex(cream, 0.722, 0.702, 0.21);
        hex(iron, 0.837, 0.567, 0.071);
        for (let i = 0; i < 7; i++) {
            const a = tau * i / 6, r = i === 6 ? 0 : 0.348;
            const x = r * Math.cos(a), y = r * Math.sin(a);
            cyl(pod, 0xff9205, x, y, 0.887, 0.147, 0.072, 'z');
            lens(pod, x, y, 0.922, attack === 2 ? 0.146 : 0.106);
        }
    }
}

function scorpion(g, t, attack) {
    const shell = group(g, 0, 0.68 + 0.034 * Math.sin(2 * t), 0);
    box(shell, rubber, 0, 0, -0.138, 1.431, 0.825, 2.155, 0.27);
    for (let i = 0; i < 3; i++) {
        box(shell, i === 1 ? cream : red, 0, 0.13, 0.323 - i * 0.575, 1.49 - i * 0.148, 0.894, 0.535, 0.165);
    }
    box(shell, red, 0, 0.082, 0.93, 1.598, 0.966, 1.207, 0.313);
    box(shell, cream, 0, 0.018, 1.332, 1.429, 0.755, 0.638, 0.19);
    eyes(shell, 0, 0.071, 1.604, 1.273);
    box(shell, red, 0, 0.424, 1.254, 0.96, 0.23, 0.71, 0.104);

    for (const side of sides) {
        if (!g.userData.chassis) for (let i = 0; i < 3; ++i) {
            const z = -0.96 + i * 0.543;
            const angle = t + Math.PI * i + side * Math.PI / 2;
            const knee = [side * (1.157 + i * 0.084), 0.848, z + 0.15 * Math.sin(angle)];
            const ankle = [side * (1.405 + i * 0.084), 0.186 + 0.15 * Math.max(0, Math.cos(angle)), z + 0.224 * Math.sin(angle)];
            rod(g, iron, [side * 0.5, 0.63, z], knee, 0.16);
            rod(g, red, knee, ankle, 0.152);
            ball(g, wine, ...knee, 0.245);
            ball(g, silver, knee[0] + side * 0.065, knee[1], knee[2], 0.208);
            cyl(g, iron, ...ankle, 0.104, 0.296, 'y', 0.177);
        }
        const pincer = group(shell, 1.545 * side, -0.06, 1.446);
        rod(shell, iron, [0.626 * side, -0.06, 0.642], pincer.position.toArray(), 0.178);
        pincer.rotation.y = -side * (0.086 + (attack === 1 ? -0.29 : attack === 2 ? 0.37 : 0.059 * Math.sin(t)));
        box(pincer, red, 0, 0, 0.26, 0.872, 0.716, 0.891, 0.264);
        cyl(pincer, wine, 0, 0, 0.528, 0.396, 0.29, 'z');
        box(pincer, gold, 0, 0.367, 0.242, 0.233, 0.046, 0.237, 0.021);
        const pincerSpread = attack === 2 ? -0.146 : 0.175 + 0.136 * Math.sin(t);
        for (const jaw of sides) {
            const claw = group(pincer, 0, jaw * 0.148, 0.57);
            claw.rotation.y = -Math.PI / 2;
            claw.rotation.z = jaw * pincerSpread;
            blade(claw, cream, [[0, jaw * 0.208], [0.368, jaw * 0.233], [0.636, jaw * 0.165],
                [0.919, 0], [0.536, jaw * 0.028], [0.15, -jaw * 0.096], [0, -jaw * 0.079]], 0.342);
        }
    }

    if (g.userData.detached) {
        ball(shell, iron, 0, 0.17, -1.09, .34);
        return;
    }
    // Each shell rotates about the previous joint, keeping the links in contact.
    const tail = group(shell, 0, 0.17, -1.09);
    tail.rotation.y = (attack === 2 ? 0.075 : -0.45) + 0.12 * Math.sin(t);
    tail.scale.setScalar(1.28);
    const curl = attack === 2 ? 0.183 : attack === 1 ? -0.084 : 0.03 * Math.sin(t);
    let joint = tail;
    for (const [index, angle] of [-0.415, 0.414, 0.391, 0.658, 0.54, 0.408].entries()) {
        if (index === 4) joint.name = 'tailLink';
        joint.rotation.x = angle + curl * (index < 3 ? 1 : -0.4);
        ball(joint, iron, 0, 0, 0, 0.278);
        box(joint, index === 1 ? cream : red, 0, 0.295, 0, 0.66 - 0.031 * index, 0.471, 0.64 - 0.028 * index, 0.15);
        if (index < 4) box(joint, gold, 0.331 - 0.015 * index, 0.305, 0, 0.025, 0.076, 0.265, 0.011);
        joint = group(joint, 0, 0.564, 0);
    }
    joint.name = 'strike';
    joint.rotation.x = attack === 2 ? -0.42 : 0.319;
    cyl(joint, iron, 0, 0.118, 0, 0.254, 0.405, 'y', 0.206);
    cyl(joint, cream, 0, 0.345, 0, 0.233, 0.165, 'y');
    cyl(joint, gold, 0, 0.655, 0, 0.142, 0.521, 'y', 0.082);
    cyl(joint, 0xffec85, 0, 0.999, 0, 0.077, 0.288, 'y', 0.004);
}

export const models = { 15: roller, 17: woodpecker, 18: bee, 19: scorpion };
