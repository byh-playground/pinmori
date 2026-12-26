import { worldToLocal } from '@game/village-footprint';

const tau = 2 * Math.PI;
const inkBlue = '#314360',
    steel = '#7795b5',
    ice = '#dceefe';
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
};
const tools = new Set(['wire', 'drum', 'lifter', 'armor', 'bar', 'arm']);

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
    const lamp = ready || t > 0 || tool.held != null ? glow : '#5b718d';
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
        const roll = tau * 6 * t;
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
    function lifter() {
        const rise = (tool.lift ?? 0) * 88;
        strut(point(118, -71, 30), point(118, 71, 30), 13, inkBlue);
        for (const sign of [-near, near]) {
            const y = sign * 54,
                top = 9 + rise;
            socket(y);
            strut(point(132, y, 9), point(132, y, 106), 14, inkBlue);
            strut(point(132, y, 14), point(132, y, top + 8), 8, brass, cream);
            strut(point(111, y, 35), point(132, y, top + 11), 10);
            plate(
                [
                    [123, y - 15],
                    [151, y - 15],
                    [151, y + 15],
                    [123, y + 15],
                ],
                top - 6,
                top + 13,
                '#3684aa',
            );
            plate(
                [
                    [142, y - 12],
                    [250, y - 12],
                    [265, y - 7],
                    [265, y + 7],
                    [250, y + 12],
                    [142, y + 12],
                ],
                top - 8,
                top,
                chrome,
            );
            stroke(point(157, y, top + 1), point(246, y, top + 1), steel, 6);
            stroke(point(164, y, top + 2), point(223, y, top + 2), inkBlue, 2);
            for (const x of [156, 233, 243])
                stroke(point(x, y - 9, top + 1), point(x + 5, y + 9, top + 1), brass, 4);
            pin(point(132, y, top + 14), 8, team);
        }
        strut(point(132, -63, 105), point(132, 63, 105), 11, inkBlue);
        for (const y of [-41, -16, 9, 34]) stroke(point(132, y, 106), point(132, y + 11, 106), lamp, 5);
    }

    function armor() {
        const colors =
            tool.flash > 0 ? [cream, '#fffdf9'] : rival ? ['#e45677', '#ffb9ad'] : ['#32aecc', '#8bfbff'];
        for (const sign of [-1, 1]) {
            socket(53 * sign);
            strut(point(108, 54 * sign, 25), point(126, 66 * sign, 61), 11);
        }
        const p = (y, z, dx = 0) => point(139 - Math.abs(y) * 0.23 + dx, y, z);
        // A broad mirrored shield. On guard each segment has a continuous
        // luminous rim. Only a confirmed return triggers the white flash.
        for (const i of [-3, -2, -1, 0, 1, 2].sort((a, b) => (a - b) * near)) {
            const y = i * 28,
                y2 = y + 28;
            const top = (k) => 78 - Math.abs(k) * 0.19;
            const corners = [p(y, 6), p(y2, 6), p(y2, top(y2)), p(y, top(y))];
            const side = near === 1 ? y2 : y;
            renderer.fill([p(side, 6), p(side, 6, -15), p(side, top(side), -15), p(side, top(side))], inkBlue);
            renderer.fill(corners, inkBlue);
            renderer.fill(
                [p(y + 2, 10), p(y2 - 2, 10), p(y2 - 2, top(y2) - 5), p(y + 2, top(y) - 5)],
                t ? colors[0] : steel,
            );
            renderer.fill([p(y + 3, 17), p(y2 - 3, 34), p(y2 - 3, 47), p(y + 3, 30)], t ? colors[1] : chrome);
            renderer.fill(
                [p(y, top(y)), p(y2, top(y2)), p(y2, top(y2), -15), p(y, top(y), -15)],
                t ? colors[1] : steel,
            );
            stroke(p(y, top(y)), p(y2, top(y2)), t ? colors[1] : chrome, 3);
            stroke(p(y, top(y), -15), p(y2, top(y2), -15), ink, 2);
            stroke(p(y + 4, top(y) - 2, -8), p(y2 - 4, top(y2) - 2, -8), t ? cream : team, 4);
            stroke(p(y, 6), p(y, top(y)), inkBlue, 2);
        }
        // A solid profile and forward studs give the shield depth edge-on.
        const center = point(137, 0, 44);
        pin(center, 14, t ? colors[1] : team);
        if (t) {
            const glowStrength = tool.flash > 0 ? 1 : 0.42;
            for (const y of [-81, -40, 0, 40, 81]) {
                const a = p(y, 78 - Math.abs(y) * 0.19);
                renderer.fxGlow(rival ? 'dangerGlow' : 'mintGlow', a.x, a.y, 30, glowStrength);
            }
        }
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
        const thrust = ease((t - 0.11) / 0.32) - ease((t - 0.52) / 0.33);
        const target = anchor ? local(anchor) : [400, 0, 10];
        const x = lerp(192, target[0], thrust),
            y = target[1] * thrust,
            z = lerp(57, target[2], thrust);
        const base = point(95, 0, 60);
        const tip = point(x, y, z);
        // Two equally long segments. Bend up, with a small lateral bias if
        // the target is too close for the elbow to stay in profile.
        const planar = Math.hypot(x - 95, y);
        const reach = Math.hypot(planar, z - 60);
        const rise = Math.sqrt(Math.max(0, 158 ** 2 - (reach / 2) ** 2));
        const tilt = Math.atan2(z - 60, planar);
        const elbow = point(
            (95 + x) * 0.5 - ((x - 95) / Math.max(1, planar)) * Math.sin(tilt) * rise,
            y * 0.5 - (y / Math.max(1, planar)) * Math.sin(tilt) * rise,
            (60 + z) * 0.5 + Math.cos(tilt) * rise,
        );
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
        pin(tip, 11, inkBlue);
        const angle = Math.atan2(tip.y - elbow.y, tip.x - elbow.x);
        const offset = (a, d) => ({ x: tip.x + Math.cos(angle + a) * d, y: tip.y + Math.sin(angle + a) * d });
        for (const a of [-0.9, 0, 0.9]) {
            renderer.fill([offset(a - 0.58, 11), offset(a, 30), offset(a + 0.58, 11)], brass);
            stroke(offset(a - 0.58, 11), offset(a, 30), cream, 3);
            stroke(offset(a, 30), offset(a + 0.58, 11), ink, 2);
        }
        if (thrust > 0.98) renderer.fxGlow('glow', tip.x, tip.y, 46, 0.87);
    }
    if (kind === 'bar') bar();
    else if (uy >= 0 === front) {
        if (kind === 'wire') wire();
        else if (kind === 'drum') drum();
        else if (kind === 'lifter') lifter();
        else if (kind === 'armor') armor();
        else if (kind === 'arm') arm();
    }
    return true;
}
