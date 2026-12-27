// Coordinates are in the moving deck's local X (forward), Y (axle), Z (height).
// The worker owns timing and grip. No animation continues after a paused frame.
import { clawMount } from './machine-mounts.js';
const tau = Math.PI * 2;
const smooth = (t) => {
    t = Math.min(1, Math.max(0, t));
    return t * t * (3 - 2 * t);
};
const steel = '#617592',
    light = '#9db6d2',
    dark = '#324769';

export function drawTool(renderer, tool, time, front, g) {
    const { kind, phase: t, held, ready } = tool;
    const { point, stroke, plate, face, rivet, disc, uy, vy, ink, brass, cream, chrome } = g;
    const close = vy >= 0 ? 1 : -1;
    const hot = ready || t > 0 || held != null;
    const lamp = hot ? '#a5ffed' : '#58718c';
    const rail = (a, b, width, metal = steel, shine = chrome) => {
        stroke(a, b, ink, width + 4);
        stroke(a, b, metal, width);
        stroke({ x: a.x, y: a.y - width * 0.22 }, { x: b.x, y: b.y - width * 0.22 }, shine, width * 0.26);
    };
    const bearing = (p, r, color = brass) => {
        renderer.painter.circle(p.x, p.y, r + 2, ink, 12);
        renderer.painter.circle(p.x, p.y, r, color, 12);
        renderer.painter.circle(p.x, p.y, r * 0.62, dark, 12);
        renderer.painter.circle(p.x - 1, p.y - 1, r * 0.32, chrome, 10);
    };
    // Rotating rectangular section. Depth-sort the longitudinal panels before
    // adding the end cap on the viewer's side of the axle.
    function section(path, half, sideColor, highlights, offset = 0) {
        const contour = (sign) => path.map(([x, z]) => point(x, offset + sign * half, z));
        const f = contour(-close),
            n = contour(close);
        renderer.fill(f, ink);
        const faces = path.map(([x, z], i) => {
            const j = (i + 1) % path.length;
            const [x2, z2] = path[j];
            return { i, j, depth: (x + x2) * uy + (z + z2) * Math.SQRT1_2 };
        });
        for (const { i, j } of faces.sort((a, b) => a.depth - b.depth)) {
            renderer.fill([n[i], f[i], f[j], n[j]], highlights[i] ?? steel);
            stroke(f[i], f[j], ink, 1.8);
            stroke(n[i], f[i], ink, 1.5);
        }
        renderer.fill(n, sideColor);
        for (let i = 0; i < n.length; i++) stroke(n[i], n[(i + 1) % n.length], ink, 1.7);
    }
    function flipper() {
        const lift = smooth((t - 0.055) / 0.195) - smooth((t - 0.35) / 0.65);
        const angle = -0.185 + 1.94 * lift;
        const c = Math.cos(angle),
            s = Math.sin(angle);
        const profile = (distance, z = 0) => [108 + c * distance - s * z, 30 + s * distance + c * z];
        const p = (x, y, z = 0) => {
            const [u, h] = profile(x, z);
            return point(u, y, h);
        };
        // Two independently visible hydraulic pistons underneath the paddle.
        for (const sign of [-1, 1]) {
            const foot = point(122, sign * 42, 8);
            rail(foot, p(84, sign * 42, -5), 8, steel);
            rail(foot, p(42, sign * 42, -4), 13, brass, cream);
        }
        section([profile(0, -16), profile(136, -3), profile(139, 2), profile(0, 6)], 74, dark, [
            dark,
            chrome,
            '#52bad3',
            steel,
        ]);
        for (const sign of [-1, 1]) {
            const a = sign * 63,
                b = sign * 12;
            renderer.fill([p(9, a, 6), p(118, a, 3), p(129, b, 2), p(9, b, 6)], '#226184');
            for (let i = 0; i < 3; i++) {
                const x = 28 + 31 * i;
                renderer.fill(
                    [p(x, a, 6), p(x + 13, a, 6), p(x + 35, b, 5), p(x + 21, b, 5)],
                    i === 2 ? cream : '#ffb349',
                );
            }
            stroke(p(8, sign * 70, 7), p(138, sign * 70, 2), chrome, 4);
            stroke(p(17, sign * 7, 7), p(130, sign * 7, 3), dark, 2);
        }
        stroke(p(138, -74, 2), p(138, 74, 2), ink, 6);
        stroke(p(138, -74, 3), p(138, 74, 3), cream, 3);
        rail(p(0, -78), p(0, 78), 13);
        bearing(p(0, 78 * close), 9);
        stroke(p(16, 0, 7), p(58, 0, 6), lamp, 4);
    }
    function hammer() {
        const drawBack = smooth(t / 0.16);
        const slam = smooth((t - 0.16) / 0.24) - smooth((t - 0.49) / 0.51);
        const angle = 0.83 + 0.28 * drawBack * (1 - smooth((t - 0.55) / 0.45)) - 1.36 * slam;
        const c = Math.cos(angle),
            s = Math.sin(angle);
        const shoulder = point(105, 0, 73);
        const contact = (u, z) => [105 + u * c - z * s, 73 + u * s + z * c];
        const p = (u, v, z = 0) => {
            const [x, h] = contact(u, z);
            return point(x, v, h);
        };
        plate(
            [
                [77, -31],
                [118, -31],
                [130, -17],
                [130, 17],
                [118, 31],
                [77, 31],
            ],
            29,
            48,
            dark,
        );
        rail(point(95, 0, 35), shoulder, 30, steel);
        rail(point(120, 0, 39), p(78, 0, -5), 9, light);
        rail(point(120, 0, 39), p(43, 0, -8), 16, brass, cream);
        rail(shoulder, p(147, 0), 21, dark, light);
        stroke(p(10, 0), p(134, 0), brass, 7);
        for (const x of [20, 30, 40, 115, 125]) stroke(p(x, 0, -9), p(x, 0, 9), chrome, 3);
        bearing(shoulder, 15);
        stroke(p(34, 0, 1), p(70, 0, 1), lamp, 3);
        section(
            [
                contact(128, -31),
                contact(162, -31),
                contact(171, 24),
                contact(158, 37),
                contact(134, 37),
                contact(120, 24),
            ],
            33,
            '#e38447',
            [dark, steel, chrome, '#fbb966', cream, steel],
        );
        section([contact(122, -39), contact(170, -39), contact(170, -24), contact(122, -24)], 40, light, [
            ink,
            light,
            chrome,
            dark,
        ]);
        const v = close * 33;
        stroke(p(130, v, 13), p(161, v, 13), dark, 13);
        for (const x of [133, 144, 155]) stroke(p(x - 3, v, 7), p(x + 3, v, 19), cream, 4);
        bearing(p(146, v, -7), 8);
    }
    const gap = tool.jawGap ?? clawMount.h;
    function claw(sign) {
        const grip = (clawMount.h - gap) / (clawMount.h - clawMount.closed);
        const y = sign * (gap + 10),
            z = 24;
        const pivot = point(104, sign * 62, 28);
        const knuckle = point(139, y, z);
        rail(point(102, sign * 35, 23), knuckle, 9, brass, cream);
        rail(pivot, knuckle, 17, dark, light);
        const tip = clawMount.x + clawMount.w - 11;
        const bend = sign * (16 - 3 * grip);
        const width = sign * 10;
        const path = [
            [121, y - width],
            [tip - 16, y - width],
            [tip + 10, y + width],
            [171, y + width * 1.7],
            [121, y + width],
        ];
        plate(sign < 0 ? path.reverse() : path, z - 12, z + 8, '#24b4b4');
        const talon = [
            [tip - 16, y - width],
            [tip, y + width],
            [tip + 11, y - bend],
            [tip - 2, y - bend * 1.6],
            [tip - 7, y - bend * 0.6],
        ];
        plate(sign > 0 ? talon.reverse() : talon, z - 12, z + 9, chrome);
        for (const n of [149, 163, 177, 191, 205]) {
            face(
                [
                    [n, y - width],
                    [n + 7, y - width],
                    [n + 4, y - width - sign * 6],
                ],
                z + 9,
                grip > 0.9 ? '#ffbf47' : cream,
            );
        }
        bearing(pivot, 10);
        bearing(point(139, y, z + 9), 8);
        stroke(point(156, y, z + 10), point(214, y, z + 10), lamp, 3);
    }
    function crusher() {
        const bite = smooth((t - 0.15) / 0.4) - smooth((t - 0.67) / 0.33);
        const angle = 0.59 + 0.16 * smooth(t / 0.18) * (1 - smooth((t - 0.65) / 0.35)) - 0.93 * bite;
        const c = Math.cos(angle),
            s = Math.sin(angle);
        const jaw = (d, z) => [112 + d * c - z * s, 53 + d * s + z * c];
        const p = (d, y, z) => {
            const [x, h] = jaw(d, z);
            return point(x, y, h);
        };
        section(
            [
                [103, 8],
                [216, 5],
                [212, 15],
                [103, 28],
            ],
            54,
            steel,
            [dark, chrome, light, dark],
        );
        for (const sign of [-1, 1]) {
            const y = sign * 46;
            for (const x of [138, 168, 198])
                section(
                    [
                        [x, 18],
                        [x + 16, 16],
                        [x + 10, 30],
                    ],
                    6,
                    chrome,
                    [dark, light, cream],
                    y,
                );
            rail(point(101, y, 23), point(112, y, 53), 17, steel);
        }
        for (const sign of [-1, 1]) {
            for (const x of [26, 54, 82]) {
                section(
                    [jaw(x, -4), jaw(x + 12, -26), jaw(x + 22, -4)],
                    6,
                    chrome,
                    [light, cream, dark],
                    sign * 33,
                );
            }
        }
        section([jaw(-7, -3), jaw(108, -3), jaw(97, 17), jaw(38, 30), jaw(-7, 19)], 49, '#cc4861', [
            dark,
            '#db5551',
            '#ff8673',
            '#f55a59',
            steel,
        ]);
        for (const sign of [-1, 1]) {
            stroke(p(29, sign * 41, 30), p(86, sign * 41, 18), cream, 2);
            for (const x of [41, 53, 65]) stroke(p(x, sign * 35, 28), p(x + 4, sign * 15, 26), ink, 4);
        }
        bearing(p(0, close * 50, 2), 13);
        stroke(p(18, close * 50, 18), p(39, close * 50, 12), ink, 9);
        stroke(p(18, close * 50, 18), p(39, close * 50, 12), hot ? cream : '#ffd571', 5);
    }
    function ring() {
        const spinning = tool.rotorAngle != null || (t > 0 && t < 1);
        const angle = tool.rotorAngle ?? (spinning ? tau * (renderer.reducedMotion ? 1 : 3) * t : 0);
        const polar = (a, r, z) => point(Math.cos(a) * r, Math.sin(a) * r, z);
        // The bearing stays bolted to the chassis while the shell turns.
        for (let i = 0; i < 4; i++) {
            const a = (i * tau) / 4;
            if (Math.cos(a) * uy + Math.sin(a) * vy >= 0 !== front) continue;
            const root = polar(a, i % 2 ? 79 : 113, 23);
            rail(root, polar(a, 141, 23), 11, dark, light);
            bearing(root, 5);
        }
        // Split the rotor into near and far halves around the deck. Both use
        // the same phase so a tooth passing the split keeps its velocity.
        for (let i = 0; i < 24; i++) {
            const a = angle + (i * tau) / 24,
                b = a + tau / 24;
            const mid = (a + b) / 2;
            if (Math.cos(mid) * uy + Math.sin(mid) * vy >= 0 !== front) continue;
            const panel = (r, z, R, Z, color) =>
                renderer.fill([polar(a, r, z), polar(b, r, z), polar(b, R, Z), polar(a, R, Z)], color);
            if (!front) panel(132, 8, 132, 39, dark);
            panel(144, 7, 151, 31, i % 2 ? dark : steel);
            panel(151, 31, 147, 39, i % 2 ? light : chrome);
            panel(147, 39, 132, 39, i % 2 ? '#534195' : '#8262cd');
            stroke(polar(a, 132, 39), polar(b, 132, 39), ink, 2);
            stroke(polar(a, 146, 39), polar(b, 146, 39), spinning ? '#7ffff8' : chrome, 2);
            if (i % 2 === 0) {
                stroke(polar(a, 150, 19), polar(b, 150, 19), spinning ? cream : '#e4a342', 3);
                continue;
            }
            const tongue = [
                [a, 146],
                [mid, 175],
                [b, 168],
                [b, 146],
            ].map(([rad, r]) => [Math.cos(rad) * r, Math.sin(rad) * r]);
            plate(tongue, 14, 34, i % 6 === 1 ? '#ecad4c' : light);
            stroke(polar(mid, 175, 34), polar(b, 168, 34), cream, 3);
            rivet(141 * Math.cos(mid), 141 * Math.sin(mid), 40);
        }
    }
    if (kind === 'ring') return ring();
    if (kind === 'claw') {
        for (const sign of [-close, close])
            if (clawMount.x * uy + sign * (gap + 10) * vy >= 0 === front) claw(sign);
        return;
    }
    if (uy >= 0 !== front) return;
    if (kind === 'flip') flipper();
    if (kind === 'hammer') hammer();
    if (kind === 'crusher') crusher();
}
