import { project, PITCH_SIN, PITCH_COS } from '@game/art';
import { localToWorld } from '@game/village-footprint';

// World-space solids submitted to the same painter and atlas as Pinmori's IC.
// The upper deck sits at z=37. The plugs meet the sidewall just below it.
const ink = '#14223c',
    brass = '#eda545',
    cream = '#fff4bd',
    chrome = '#deedf4';
const tau = 2 * Math.PI;

export function drawGear(renderer, player, parts, time, pass) {
    const at = (u, v) => {
        const p = localToWorld(player, u, v);
        return project(p.x, p.y, player.z ?? 0);
    };
    const origin = at(0, 0),
        right = at(1, 0),
        down = at(0, 1);
    const ux = right.x - origin.x,
        uy = right.y - origin.y;
    const vx = down.x - origin.x,
        vy = down.y - origin.y;
    const point = (u, v, z) => ({
        x: origin.x + ux * u + vx * v,
        y: origin.y + uy * u + vy * v - z * PITCH_COS,
    });
    const face = (vertices, z, color) =>
        renderer.fill(
            vertices.map(([x, y]) => point(x, y, z)),
            color,
        );
    function stroke(a, b, color, width) {
        renderer.line(a.x, a.y, b.x, b.y, color, width);
    }
    function plate(vertices, base, top, color, edge = chrome) {
        const points = vertices.map(([x, y]) => point(x, y, top));
        const drop = (top - base) * PITCH_COS;
        for (let i = 0; i < points.length; i++) {
            const a = points[i],
                b = points[(i + 1) % points.length];
            if (b.x >= a.x) continue;
            renderer.painter.quad(
                a.x,
                a.y,
                b.x,
                b.y,
                b.x,
                b.y + drop,
                a.x,
                a.y + drop,
                b.y > a.y ? '#2e405e' : '#617998',
            );
            renderer.line(a.x, a.y + drop, b.x, b.y + drop, ink, 1.8);
        }
        renderer.fill(points, color);
        for (let i = 0; i < points.length; i++) {
            const a = points[i],
                b = points[(i + 1) % points.length];
            stroke(a, b, b.x > a.x ? edge : ink, 1.6);
        }
    }
    function disc(center, radius, color) {
        renderer.painter.ellipse(center.x, center.y, radius, radius * PITCH_SIN, color, 24);
    }
    function rivet(x, y, z) {
        const p = point(x, y, z);
        disc(p, 3, ink);
        disc({ x: p.x, y: p.y - 1 }, 2, cream);
    }
    function ram() {
        // A folded brass plough with a continuous hardened cutting edge.
        plate(
            [
                [105, -52],
                [129, -65],
                [152, 0],
                [129, 65],
                [105, 52],
            ],
            9,
            28,
            '#475976',
        );
        for (const sign of [-1, 1]) {
            const p = (x, y, z) => point(x, sign * y, z);
            const a = p(152, 0, 29),
                b = p(129, 65, 29),
                c = p(111, 52, 37),
                d = p(125, 0, 41);
            renderer.fill([a, b, c, d], sign < 0 ? '#fdca5d' : '#d78635');
            renderer.fill([p(142, 7, 33), p(125, 52, 32), p(115, 48, 36), p(127, 7, 40)], '#31446a');
            for (let n = 0; n < 3; n++) {
                const y = 14 + n * 12,
                    x = 141 - y * 0.37;
                stroke(p(x, y, 34), p(x - 9, y + 4, 38), brass, 4);
            }
            stroke(a, b, ink, 5);
            stroke(a, b, chrome, 3);
            stroke(a, b, cream, 1);
            stroke(c, d, cream, 2);
            rivet(114, 51 * sign, 37);
        }
        face(
            [
                [120, -9],
                [134, -9],
                [149, 0],
                [134, 9],
                [120, 9],
            ],
            41,
            ink,
        );
        face(
            [
                [124, -5],
                [133, -5],
                [143, 0],
                [133, 5],
                [124, 5],
            ],
            42,
            '#f89d28',
        );
        stroke(point(126, 0, 43), point(136, 0, 43), cream, 3);
    }
    function saw(sign) {
        const x = 25,
            y = sign * 94,
            z = 31;
        const hub = point(x, y, z);
        plate(
            [
                [8, y - 18],
                [42, y - 18],
                [42, y + 18],
                [8, y + 18],
            ],
            17,
            25,
            '#677790',
        );
        const phase = sign * time * (renderer.reducedMotion ? 1 : 7);
        const blade = (a, r) => point(x + r * Math.cos(a), y + r * Math.sin(a), z);
        disc(point(x, y, z - 5), 32, ink);
        disc(hub, 31, '#a2bad0');
        for (let i = 0; i < 12; i++) {
            const a = phase + (i * tau) / 12;
            const root = blade(a, 27),
                tip = blade(a + sign * 0.37, 39),
                end = blade(a + sign * 0.43, 27);
            const edge = blade(a + sign * 0.16, 35);
            const bright = tip.y < hub.y || tip.x < hub.x;
            renderer.fill([root, edge, tip, end], bright ? '#d9edff' : '#8598b6');
            stroke(edge, tip, '#ffffff', 1.7);
            stroke(tip, end, ink, 1.6);
            stroke(blade(a, 26), blade(a, 20), '#4a5773', 2);
        }
        disc(hub, 19, ink);
        disc(hub, 15, brass);
        disc(hub, 11, '#5e7597');
        disc(point(x, y, z + 4), 9, '#c1dce7');
        disc(point(x, y, z + 5), 5, '#28507d');
        stroke(blade(phase, 6), blade(phase + Math.PI, 6), ink, 2);
        for (let i = 0; i < 3; i++) {
            const p = blade(phase + (i * tau) / 3, 16);
            renderer.painter.circle(p.x, p.y, 1.8, cream);
        }
    }
    function booster(sign, near) {
        const y = sign * 39;
        const exhaust = () => {
            const active = player.boosting;
            const flicker = renderer.reducedMotion ? 0 : Math.sin(52 * time + sign) * 0.12;
            const length = active ? 94 * (1 + flicker) : 9;
            const p = point(-150, y, 27);
            const tip = point(-150 - length, y, 27);
            const angle = Math.atan2(p.y - tip.y, p.x - tip.x);
            renderer.fxGlow('mintGlow', p.x, p.y, active ? 41 : 17, active ? 0.93 : 0.5);
            renderer.fxStreak(p.x, p.y, angle, length, active ? 11 : 4, '#35afff', '#baffff', 'mintGlow');
            if (active) renderer.fxStreak(p.x, p.y, angle, length * 0.56, 6, '#acffff', '#ffffff', 'mintGlow');
        };
        if (!near) exhaust();
        plate(
            [
                [-151, y - 13],
                [-127, y - 10],
                [-127, y + 10],
                [-151, y + 13],
            ],
            13,
            37,
            '#354465',
        );
        for (const x of [-149, -143, -137]) {
            stroke(point(x, y - 11, 38), point(x, y + 11, 38), x === -149 ? '#6af6f7' : '#8ea5bc', 2.8);
        }
        plate(
            [
                [-136, y - 13],
                [-129, y - 18],
                [-106, y - 18],
                [-102, y - 10],
                [-102, y + 10],
                [-106, y + 18],
                [-129, y + 18],
                [-136, y + 13],
            ],
            14,
            43,
            '#4d78c6',
        );
        face(
            [
                [-133, y - 8],
                [-106, y - 8],
                [-106, y + 8],
                [-133, y + 8],
            ],
            44,
            ink,
        );
        for (const x of [-128, -120, -112]) {
            stroke(point(x, y - 5, 45), point(x, y + 5, 45), player.boosting ? '#c6ffff' : '#55c3ea', 4);
        }
        for (const side of [-1, 1]) {
            stroke(point(-128, y + side * 14, 44), point(-110, y + side * 14, 44), brass, 3);
        }
        if (near) exhaust();
    }

    const front = pass === 'front';
    if (parts.boost) {
        for (const side of [-1, 1]) {
            const near = -130 * uy + side * 39 * vy >= 0;
            if (near === front) booster(side, near);
        }
    }
    if (parts.ram && uy >= 0 === front) ram();
    if (parts.saw) {
        for (const side of [-1, 1]) {
            if (25 * uy + side * 94 * vy >= 0 === front) saw(side);
        }
    }
}
