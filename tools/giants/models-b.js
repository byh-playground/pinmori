import { THREE, group, box, ball, cyl, rod, tube, torus, eyes } from './kit.js';

const ink = '#232536', carbon = '#30344c', edge = '#656e8a', silver = '#d6ddea';
const gold = '#ffb017', lemon = '#ffeb72', cream = '#fff5dc', orange = '#ff700f';
const darkOrange = '#ae3707', cyan = '#20eaff', jade = '#148d90';
const sides = [-1, 1], tau = 2 * Math.PI;

// Draw the custom stamped parts in the XY plane, with their front facing +Z.
function stamp(g, color, path, depth, bevel = .025) {
    const shape = path instanceof THREE.Shape ? path : new THREE.Shape(path.map(([x, y]) => new THREE.Vector2(x, y)));
    const geometry = new THREE.ExtrudeGeometry(shape, {
        depth, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 12,
    });
    geometry.translate(0, 0, -depth / 2);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: .36, metalness: .16 }));
    g.add(mesh);
    return mesh;
}

// Each link is a DIP package. Its two rows of flat pins walk in opposite phases.
function centipede(g, t, attack) {
    const wave = attack === 1 ? .86 : attack === 2 ? .30 : .62;
    const xAt = i => wave * Math.sin(i * 1.12 - .7 + .3 * Math.sin(t));
    const spacing = attack === 1 ? .84 : .94;
    for (let i = 6; i >= 0; i--) {
        const head = i === 0;
        const tailScale = 1 - Math.max(0, i - 3) * .085;
        const y = .59 + .045 * Math.sin(t - i * .97) + (head ? attack === 1 ? .42 : .05 : 0);
        const link = group(g, xAt(i), y, (3 - i) * spacing);
        link.rotation.y = Math.atan2(xAt(i - 1) - xAt(i + 1), 2 * spacing);
        link.scale.set(tailScale, tailScale, 1);
        if (!head) box(link, ink, 0, -.08, .49, .91, .33, .58, .13);
        box(link, ink, 0, 0, 0, 1.33, .62, .93, .14);
        box(link, carbon, 0, .17, 0, 1.32, .43, .92, .13);
        if (head) {
            box(link, cream, 0, -.19, .19, 1.27, .31, .73, .11);
            eyes(link, 0, .13, .46, 1.23);
            for (const s of sides) {
                const pin = [s * .45, .98 + .06 * Math.sin(t), .43];
                cyl(link, edge, .35 * s, .4, .17, .11, .1);
                rod(link, silver, [s * .35, .42, .17], pin, .052);
                ball(link, gold, ...pin, .146);
                ball(link, lemon, pin[0], pin[1] + .04, pin[2] + .055, .10);
            }
        } else {
            box(link, edge, 0, .38, 0, .59, .05, .46, .02);
            box(link, gold, 0, .42, 0, .47, .07, .35, .027);
            box(link, lemon, 0, .46, 0, .30, .025, .21, .01);
        }
        if (g.userData.chassis) continue;
        for (const s of sides) for (const z of [-.24, .24]) {
            const step = t - i * 1.1 + (z > 0 ? Math.PI : 0);
            const foot = group(link, .56 * s, .025, z);
            foot.rotation.x = s * Math.sin(step) * .33;
            foot.rotation.z = s * Math.max(0, s * Math.cos(step)) * .26;
            const h = y / tailScale;
            box(foot, silver, .18 * s, 0, 0, .42, .16, .19, .052);
            const drop = h - .08;
            box(foot, silver, .43 * s, -drop / 2, 0, .16, Math.hypot(.20, drop) + .035, .19, .048)
                .rotation.z = s * Math.atan2(.20, drop);
            box(foot, cream, .53 * s, -h + .08, 0, .27, .15, .20, .045);
        }
    }
}

function crab(g, t, attack) {
    const body = group(g, 0, 1.16 + .05 * Math.sin(t), 0);
    body.rotation.y = .21;
    box(body, ink, 0, -.13, 0, 1.87, .82, 1.26, .24);
    box(body, orange, 0, .15, -.05, 1.94, .69, 1.29, .22);
    box(body, gold, 0, .02, .62, 1.11, .66, .19, .1);
    box(body, ink, 0, .02, .71, 1.02, .56, .14, .1);
    for (const x of [-.33, -.11, .11, .33]) box(body, lemon, x, .02, .79, .12, .35, .07, .035);
    for (const s of sides) {
        const side = group(body);
        side.scale.x = s;
        rod(side, ink, [.4, .38, .21], [.49, .94, .25], .107);
        box(side, cream, .49, .99, .25, .47, .44, .40, .13);
        ball(side, ink, .49, .98, .45, .113, .127, .05);
        ball(side, '#ffffff', .46, 1.03, .49, .029);
        if (!g.userData.chassis) for (let j = 0; j < 3; j++) {
            const stride = Math.sin(t + j * 2.1) * s;
            const hip = [.68, -.22, .35 - j * .49];
            const knee = [1.36 + j * .18, -.30, .74 - j * .85 + .08 * stride];
            const toe = [knee[0] + .45, -1.11 + .17 * Math.max(0, stride), knee[2] + .21 * stride];
            rod(side, orange, hip, knee, .19);
            ball(side, ink, ...knee, .21);
            rod(side, silver, knee, toe, .132);
            rod(side, gold, toe, toe.map((v, k) => v * .66 + .34 * knee[k]), .143);
        }
        // Shoulder, elbow, and wrist keep a closed mechanical chain while the two jaws articulate.
        const reach = attack === 1 ? -.5 : attack === 2 ? .61 : .08 * Math.cos(t);
        const pivot = [1.64 - reach * .37, .09 - reach * .3, 1.2 + reach];
        const elbow = [1.49, .21, -.16];
        rod(side, ink, [.76, .13, 0], elbow, .262);
        if (!g.userData.detached) rod(side, darkOrange, elbow, pivot, .29);
        box(side, orange, ...elbow, .74, .65, .79, .2).rotation.z = -.47;
        if (g.userData.detached) continue;
        const claw = group(side, ...pivot);
        if (s > 0) claw.name = 'strike';
        claw.rotation.y = -.15;
        claw.rotation.z = .66 + .04 * Math.sin(t);
        claw.scale.setScalar(1.04);
        for (const jaw of sides) {
            const blade = group(claw);
            blade.scale.y = jaw;
            blade.rotation.z = jaw * (attack === 1 ? -.35 : attack === 2 ? .11 : -.14 + .05 * Math.sin(t));
            stamp(blade, silver, [[.04,.12],[-.3,.54],[-.74,.59],[-1.07,.45],[-1.27,.16],[-.99,.24],
                [-.93,.16],[-.87,.25],[-.8,.16],[-.73,.25],[-.66,.14],[-.60,.23],[-.51,.11],[-.46,.21],[-.17,.08]], .22);
            stamp(blade, orange, [[.35,-.02],[.33,.29],[.03,.56],[-.44,.55],[-.54,.22],[-.17,.03],[.02,-.24]], .38, .05);
        }
        box(claw, orange, .09, 0, 0, .69, .69, .61, .19);
        cyl(claw, darkOrange, 0, 0, .3, .25, .1, 'z');
        cyl(claw, gold, 0, 0, .36, .18, .10, 'z');
        box(claw, lemon, -.05, .05, .41, .13, .076, .03, .012);
    }
}

function fan(g, t, attack) {
    const blue = '#458bc9';
    const frame = group(g, 0, 1.94 + .04 * Math.cos(t), 0);
    frame.rotation.y = .16;
    frame.rotation.x = attack === 1 ? -.18 : attack === 2 ? .1 : -.05;
    box(frame, ink, 0, 0, -.16, 3.14, 3.14, .63, .28);
    box(frame, blue, 0, 0, -.11, 3.23, 3.23, .41, .25);
    box(frame, silver, 0, 0, .135, 3.19, 3.19, .27, .24);
    cyl(frame, ink, 0, 0, .29, 1.48, .09, 'z');
    torus(frame, '#256b94', 0, 0, .34, 1.41, .058);
    const rotor = group(frame, 0, 0, .39);
    // One complete turn plus a blade passage over eight frames loops seamlessly.
    rotor.rotation.z = 7 * t / 6 + (attack === 2 ? .33 : 0);
    const profile = new THREE.Shape();
    profile.moveTo(.13, .27);
    profile.bezierCurveTo(.23, .69, -.19, 1.22, -.36, 1.23);
    profile.quadraticCurveTo(-.06, 1.42, .35, 1.27);
    profile.bezierCurveTo(.67, 1.18, .58, .63, .35, .18);
    profile.closePath();
    for (let i = 0; i < 6; i++) {
        const blade = group(rotor);
        blade.rotation.z = tau * i / 6;
        stamp(blade, attack === 2 ? '#6afffe' : '#00c7e1', profile, .062, .035);
        tube(blade, cyan, [[.15,.5,.065],[.05,.90,.065],[-.28,1.22,.065]], .029);
    }
    cyl(frame, blue, 0, 0, .45, .54, .22, 'z');
    cyl(frame, cream, 0, 0, .59, .48, .16, 'z');
    eyes(frame, 0, .01, .68, .82);
    box(frame, ink, 0, 1.6, -.06, 1.46, .18, .53, .08);
    box(frame, blue, 0, 1.71, -.06, 1.2, .22, .4, .10);
    box(frame, cyan, 0, 1.75, .105, .87, .105, .14, .04);
    for (const s of sides) {
        const side = group(frame);
        side.scale.x = s;
        for (const h of sides) {
            cyl(side, ink, 1.28, h * 1.28, .31, .17, .09, 'z');
            cyl(side, gold, 1.28, h * 1.28, .38, .107, .095, 'z');
        }
        const flap = group(side, 1.65, 0, 0);
        flap.rotation.z = attack === 2 ? .43 : .08 * Math.sin(t);
        box(flap, carbon, 0, 0, 0, .25, .87, .46, .1);
        stamp(flap, '#72bfe7', [[.09,.67],[.29,.62],[.69,-.80],[.10,-.47]], .26, .06);
        for (const y of [-.04, -.27]) box(flap, gold, .29, y, .19, .35, .1, .07, .03).rotation.z = -.48;
        if (g.userData.chassis) continue;
        const foot = group(g, 1.22 * s, .18, .06);
        if (s > 0) foot.name = 'shoe';
        box(foot, ink, 0, .24, 0, .56, .56, .68, .12);
        box(foot, silver, 0, 0, .12, .76, .42, 1.04, .14);
        for (const j of sides) box(foot, gold, j * .117, -.05, .64, .19, .21, .2, .06);
    }
}

// PCB copper paths follow the exact crease of each banking wing.
function manta(g, t, attack) {
    const body = group(g, 0, 1.34 + .17 * Math.sin(t), 0);
    body.rotation.x = (attack === 1 ? -.06 : attack === 2 ? .42 : .19) + .06 * Math.sin(t);
    body.rotation.z = .09 * Math.cos(t);
    body.rotation.y = .15;
    tube(body, gold, [[0,0,-.76],[.09,.1,-1.57],[-.29,.24,-2.15],[-.27,.52,-2.62],[.24,.75,-3]], .09);
    tube(body, jade, [[0,.02,-.75],[.09,.14,-1.62],[-.29,.28,-2.15],[-.27,.55,-2.62],[.24,.78,-3]], .075);
    ball(body, cyan, .24, .76, -3, .095);
    const wing = new THREE.Shape();
    wing.moveTo(.18,1.15);
    wing.bezierCurveTo(.72,1.06,1.33,.37,2.35,-.11);
    wing.bezierCurveTo(2.68,-.25,2.81,-.9,2.56,-1.06);
    wing.bezierCurveTo(2.40,-1.18,1.22,-.74,.18,-1.34);
    wing.closePath();
    for (const s of sides) {
        // The whiskers stay at the roots when the blade wings sweep out.
        const hinge = group(body);
        hinge.scale.x = s;
        hinge.rotation.z = .07 + .17 * Math.sin(t) + (attack === 1 ? .31 : attack === 2 ? -.34 : 0);
        tube(hinge, cream, [[.27,-.19,1.05],[.36,-.38,1.4],[.38,-.66,1.68]], .075);
        ball(hinge, cyan, .38, -.66, 1.68, .075);
        if (g.userData.detached) continue;
        const side = group(hinge);
        if (s > 0) side.name = 'strike';
        const panel = group(side);
        panel.rotation.x = Math.PI / 2;
        stamp(panel, gold, wing, .14, .055);
        stamp(panel, '#00b4b4', wing, .14, .035).position.z = -.086;
        const copper = group(panel, 0, 0, -.206);
        for (const [x,y,bend] of [[1.07,.31,.10],[1.66,-.09,-.24],[2.13,-.64,-.51]]) {
            const elbow = x - Math.abs(y - bend);
            rod(copper, gold, [.35,bend,0], [elbow,bend,0], .028);
            rod(copper, gold, [elbow,bend,0], [x,y,0], .028);
            cyl(copper, gold, x, y, 0, .099, .033, 'z');
            cyl(copper, jade, x, y, -.018, .051, .04, 'z');
        }
        for (let i=0; i<9; i++) {
            const x = .86 + i * .166;
            const z = .82 - .64 * (x - .86);
            box(side, lemon, x, .03, z, .109, .28, .225, .024).rotation.y = .56;
        }
    }
    box(body, cream, 0, -.21, .06, 1.03, .33, 2.39, .15);
    box(body, jade, 0, .02, 0, 1.14, .45, 2.63, .20);
    eyes(body, 0, -.06, 1.27, .99);
    box(body, carbon, 0, .29, .23, .82, .2, 1.15, .075);
    box(body, gold, 0, .41, .23, .51, .066, .57, .03);
    box(body, lemon, 0, .452, .23, .37, .034, .43, .014);
    for (const s of sides) for (let j = 0; j < 4; j++)
        box(body, silver, .424 * s, .257, -.13 + j * .236, .13, .12, .115, .022);
    box(body, carbon, 0, .254, -.77, .68, .17, .59, .066);
}

export const models = { 5: centipede, 6: crab, 7: fan, 9: manta };
