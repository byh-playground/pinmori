import { worldToLocal } from '@game/village-footprint';
import { fistPose, FIST_HIT } from './machine-fist.js';

const tau = 2 * Math.PI;
const inkBlue = '#314360',
    steel = '#7795b5',
    ice = '#dceefe';
const lerp = (a, b, t) => a + (b - a) * t;
const tools = new Set(['wire', 'drum', 'bar', 'arm']);

// All contact points are in the deck frame. Reproject anchors from the
// simulation on every pose so a tether stays attached during a turn or jump.
export function drawSpecial(renderer, player, time, front, g) {
    const tool = player.tool;
    if (!tools.has(tool.kind)) return false;
    const { kind, phase: t, anchor, ready } = tool;
    const { point, stroke, plate, face, rivet, disc, uy, vy, ink, brass, cream, chrome } = g;
    const near = vy >= 0 ? 1 : -1;
    const rival = player.kind === 'rival' || player.factionId > 0;
    const team = rival ? '#ef586f' : '#29c7b6',
        glow = rival ? '#ffb69a' : '#92fff3';
    const lamp = ready || t > 0 ? glow : '#5b718d';
    const paint = renderer.painter;
    function pin(p, r, color = brass) {
        paint.circle(p.x, p.y, r + 2, ink, 14);
        paint.circle(p.x, p.y, r, color, 14);
        paint.circle(p.x, p.y, r * 0.63, inkBlue, 12);
        paint.circle(p.x - 1, p.y - 1, r * 0.32, chrome, 10);
    }
    function strut(a, b, w, color = steel, trim = ice) {
        stroke(a, b, ink, w + 4);
        stroke(a, b, color, w);
        stroke({ x: a.x, y: a.y - w * 0.23 }, { x: b.x, y: b.y - w * 0.23 }, trim, w * 0.24);
    }
    function socket(y, w = 17) {
        plate(
            [
                [96, y - w],
                [126, y - w],
                [133, y],
                [126, y + w],
                [96, y + w],
            ],
            19,
            41,
            inkBlue,
        );
        face(
            [
                [101, y - w + 2],
                [110, y - w + 2],
                [110, y + w - 2],
                [101, y + w - 2],
            ],
            42,
            team,
        );
        rivet(117, y, 43);
    }
    function local(target) {
        const xy = worldToLocal(player, target.x, target.y);
        return [xy.x, xy.y, (target.z ?? 0) - (player.z ?? 0)];
    }
    function wire() {
        const base = point(133, 0, 37);
        const tip = anchor ? local(anchor) : [190, 0, 34];
        const end = point(...tip);
        if (anchor) {
            stroke(base, end, ink, 7);
            stroke(base, end, steel, 4.5);
            stroke({ x: base.x, y: base.y - 1 }, { x: end.x, y: end.y - 1 }, ice, 1.7);
            const links = Math.ceil(Math.hypot(base.x - end.x, base.y - end.y) / 28);
            for (let i = 0; i < links; i++) {
                const u = (i + 1 - (renderer.reducedMotion ? 0 : (time * 6) % 1)) / links;
                paint.circle(lerp(base.x, end.x, u), lerp(base.y, end.y, u), 2.7, brass, 8);
            }
        }
        for (const sign of [-near, near]) {
            socket(sign * 30, 14);
            strut(point(118, sign * 29, 31), point(164, sign * 22, 33), 11);
        }
        // Orange copper winding, two raised flanges and the ratchet.
        disc(point(137, 0, 28), 31, ink);
        for (let i = 0; i < 5; i++) {
            disc(point(137, 0, 31 + i * 5), 25, '#893e2c');
            disc(point(137, 0, 33 + i * 5), 24, '#ed8541');
        }
        const hub = point(137, 0, 58);
        disc(hub, 30, ink);
        disc(hub, 27, chrome);
        disc(hub, 23, inkBlue);
        for (let i = 0; i < 6; i++) {
            const a = (tau * i) / 6 - (anchor && !renderer.reducedMotion ? time * 8 : 0);
            const at = (r) => point(137 + Math.cos(a) * r, Math.sin(a) * r, 59);
            stroke(at(11), at(20), i % 2 ? brass : lamp, 4);
        }
        disc(hub, 9, ink);
        disc(hub, 6, team);
        const dir = Math.atan2(tip[1], tip[0] - 133),
            c = Math.cos(dir),
            s = Math.sin(dir);
        const barb = (u, v) => point(tip[0] + c * u - s * v, tip[1] + s * u + c * v, tip[2]);
        for (const side of [-1, 1]) {
            const fin = [barb(-16, 0), barb(-25, side * 18), barb(5, 0)];
            renderer.fill(fin, chrome);
            stroke(fin[1], fin[2], ink, 2);
            stroke(fin[1], barb(-23, side * 6), brass, 4);
        }
        pin(end, 6, team);
    }
    function drum() {
        const r = 38;
        const roll = tool.rotorAngle ?? tau * 6 * t;
        const cyl = (a, y, radius = 30) => point(160 + radius * Math.cos(a), y, 39 + radius * Math.sin(a));
        const bracket = (sign) => {
            const y = sign * 88;
            socket(y * 0.78, 11);
            strut(point(107, y * 0.78, 30), point(160, y, 39), 16, inkBlue);
        };
        bracket(-near);
        // A continuous transverse barrel, with staggered steel teeth on each band.
        const step = tau / 16;
        const bandDepth = (a) => uy * Math.cos(a) + Math.SQRT1_2 * Math.sin(a);
        const strips = Array.from({ length: 16 }, (_, i) => ({ a: roll + i * step, i })).sort(
            (a, b) => bandDepth(a.a + step / 2) - bandDepth(b.a + step / 2),
        );
        for (const { a, i } of strips) {
            const b = a + step;
            const tint = bandDepth(a + step / 2);
            const shell = tint > 0.55 ? '#ffb740' : tint > 0.25 ? '#ea853a' : '#92452d';
            renderer.fill([cyl(a, -85), cyl(b, -85), cyl(b, 85), cyl(a, 85)], shell);
            stroke(cyl(a, -85), cyl(a, 85), i % 4 === 0 ? ink : '#b05d3d', 1.6);
            for (const k of [-2, -1, 0, 1, 2]) {
                const y = k * 34;
                if ((i + 2 * k) % 4 === 0) {
                    renderer.fill([cyl(a, y - 12), cyl(b, y - 12, r), cyl(b, y + 12, r), cyl(a, y + 12)], steel);
                    stroke(cyl(b, y - 12, r), cyl(b, y + 12, r), ice, 4);
                }
                stroke(cyl(a, y - 17), cyl(b, y - 17), inkBlue, 4);
            }
        }
        const cap = near * 86;
        for (const [radius, color] of [
            [32, ink],
            [29, chrome],
            [24, inkBlue],
            [17, team],
        ]) {
            renderer.fill(
                Array.from({ length: 20 }, (_, i) => cyl((tau * i) / 20, cap, radius)),
                color,
            );
        }
        bracket(near);
        pin(point(160, near * 90, 39), 11);
    }
    function bar() {
        const spin = tool.angle ?? Math.PI / 2;
        const blade = (a, u, v) => [165 + Math.cos(a) * u - Math.sin(a) * v, Math.sin(a) * u + Math.cos(a) * v];
        const z = 57;
        if (uy >= 0 === front) {
            socket(0, 24);
            strut(point(106, 0, 25), point(165, 0, 37), 24, inkBlue);
            pin(point(165, 0, 37), 14, team);
        }
        for (const a of [spin, spin + Math.PI]) {
            if (165 * uy + 64 * (Math.cos(a) * uy + Math.sin(a) * vy) >= 0 !== front) continue;
            const q = (u, v) => blade(a, u, v);
            if (t && !renderer.reducedMotion) {
                for (let n = 1; n <= 5; n++) {
                    const p1 = point(...blade(a - n * 0.12, 112, 0), z);
                    const p2 = point(...blade(a - (n - 1) * 0.12, 112, 0), z);
                    stroke(p1, p2, n < 3 ? '#ffc780' : '#fdaf5277', 8 - n);
                }
            }
            plate([q(0, -14), q(95, -12), q(115, -16), q(115, 13), q(0, 14)], z - 22, z, '#694789');
            face([q(7, -8), q(90, -7), q(90, 7), q(7, 8)], z + 1, '#d8b0e9');
            for (const k of [34, 51, 68])
                stroke(point(...q(k, -7), z + 2), point(...q(k + 6, 7), z + 2), inkBlue, 5);
            plate([q(90, -15), q(115, -18), q(115, 13), q(90, 13)], z - 24, z + 4, brass);
            stroke(point(...q(115, -17), z + 5), point(...q(115, 13), z + 5), cream, 4);
            rivet(...q(101, -1), z + 6);
        }
        if (uy >= 0 === front) {
            const hub = point(165, 0, z + 5);
            disc(hub, 23, ink);
            disc(hub, 20, chrome);
            disc(hub, 15, team);
            disc(hub, 8, inkBlue);
            stroke(point(...blade(spin, -6, 0), z + 6), point(...blade(spin, 6, 0), z + 6), lamp, 4);
        }
    }
    function arm() {
        socket(0, 23);
        const { shoulder, joint, end } = tool.pose ?? fistPose(player, 0, null);
        const projectJoint = (j) => point(j.x, j.y, j.z);
        const base = projectJoint(shoulder),
            elbow = projectJoint(joint),
            tip = projectJoint(end);
        const between = (a, b, m) => ({ x: lerp(a.x, b.x, m), y: lerp(a.y, b.y, m) });
        const limb = (a, b, color) => {
            strut(a, b, 17, steel);
            strut(a, between(a, b, 0.58), 26, color);
            stroke(between(a, b, 0.16), between(a, b, 0.44), lamp, 4);
            pin(between(a, b, 0.58), 6);
        };
        strut(point(95, 0, 25), base, 25);
        limb(base, elbow, '#3170ad');
        limb(elbow, tip, '#9272ce');
        pin(base, 14, team);
        pin(elbow, 17);
        // A closed steel gauntlet. The four knuckle plates face down throughout
        // the swing, independently of the angle of the forearm.
        const block = (u, v, w, h, bottom, top, hue) => {
            const x = end.x + u,
                y = end.y + v;
            plate(
                [
                    [x - w + 3, y - h],
                    [x + w - 3, y - h],
                    [x + w, y - h + 3],
                    [x + w, y + h - 3],
                    [x + w - 3, y + h],
                    [x - w + 3, y + h],
                    [x - w, y + h - 3],
                    [x - w, y - h + 3],
                ],
                end.z + bottom,
                end.z + top,
                hue,
            );
        };
        block(0, 0, 24, 32, -44, -13, inkBlue);
        for (let i = 0; i < 4; i++) {
            const y = (i - 1.5) * 15 * near;
            block(12, y, 18, 7, -52, -22, '#d57b26');
            block(17, y, 14, 6.8, -36, -14, '#ffc354');
            stroke(
                point(end.x + 24, end.y + y - 4, end.z - 14),
                point(end.x + 24, end.y + y + 4, end.z - 14),
                cream,
                2,
            );
        }
        block(-11, 0, 14, 30, -40, -11, '#e79832');
        block(-5, near * 31, 17, 10, -45, -22, brass);
        block(-3, 0, 18, 21, -14, 1, '#304a75');
        block(-3, 0, 16, 18, -7, 3, team);
        pin(tip, 9, chrome);
        if (t > FIST_HIT - 0.14 && t < FIST_HIT && !renderer.reducedMotion) {
            for (const side of [-1, 1]) {
                const a = point(end.x, end.y + side * 29, end.z);
                stroke(a, { x: a.x, y: a.y - 32 }, cream, 2);
            }
        }
    }
    if (kind === 'bar') bar();
    else if (kind === 'arm' && t > 0) arm();
    else if (uy >= 0 === front) {
        if (kind === 'wire') wire();
        else if (kind === 'drum') drum();
        else if (kind === 'arm') arm();
    }
    return true;
}
