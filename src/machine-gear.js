import { project, PITCH_SIN, PITCH_COS } from '@game/art';
import { VillageFrame } from '@game/village-footprint';
import { horizontal, vertical, rotorRate } from './machine-mounts.js';
import { ToolMachineArt } from './machine-tool-art.js';
import { SpecialMachineArt } from './machine-special-art.js';

// World-space solids submitted to the same painter and atlas as Pinmori's IC.
// The upper deck sits at z=37. The plugs meet the sidewall just below it.
const ink = '#14223c',
    brass = '#eda545',
    cream = '#fff4bd',
    chrome = '#deedf4';
const tau = 2 * Math.PI;
const palette = Object.freeze({ ink, brass, cream, chrome });

// One draw frame owns its deck projection and machine painter port.
export class GearDrawFrame {
    #renderer;
    #player;
    #parts;
    #time;
    #origin;
    #ux;
    #uy;
    #vx;
    #vy;
    #radius;
    #pair;

    get renderer() {
        return this.#renderer;
    }
    get player() {
        return this.#player;
    }
    get time() {
        return this.#time;
    }
    get uy() {
        return this.#uy;
    }
    get vy() {
        return this.#vy;
    }
    get palette() {
        return palette;
    }

    constructor(renderer, player, parts, time) {
        this.#renderer = renderer;
        this.#player = player;
        this.#parts = parts;
        this.#time = time;
        this.#origin = this.#at(0, 0);
        const right = this.#at(1, 0),
            down = this.#at(0, 1);
        this.#ux = right.x - this.#origin.x;
        this.#uy = right.y - this.#origin.y;
        this.#vx = down.x - this.#origin.x;
        this.#vy = down.y - this.#origin.y;
        this.#radius = player.ringScale ?? 1;
        this.#pair = horizontal(parts);
    }

    #at(u, v) {
        const p = VillageFrame.toWorld(this.#player, u, v);
        return project(p.x, p.y, this.#player.z ?? 0);
    }

    point(u, v, z) {
        return {
            x: this.#origin.x + (this.#ux * u + this.#vx * v) * this.#radius,
            y: this.#origin.y + (this.#uy * u + this.#vy * v) * this.#radius - z * PITCH_COS,
        };
    }

    face(vertices, z, color) {
        return this.#renderer.fill(
            vertices.map(([x, y]) => this.point(x, y, z)),
            color,
        );
    }

    stroke(a, b, color, width) {
        this.#renderer.line(a.x, a.y, b.x, b.y, color, width);
    }

    plate(vertices, base, top, color, edge = chrome) {
        const points = vertices.map(([x, y]) => this.point(x, y, top));
        const drop = (top - base) * PITCH_COS;
        for (let i = 0; i < points.length; i++) {
            const a = points[i],
                b = points[(i + 1) % points.length];
            if (b.x >= a.x) continue;
            this.#renderer.painter.quad(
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
            this.#renderer.line(a.x, a.y + drop, b.x, b.y + drop, ink, 1.8);
        }
        this.#renderer.fill(points, color);
        for (let i = 0; i < points.length; i++) {
            const a = points[i],
                b = points[(i + 1) % points.length];
            this.stroke(a, b, b.x > a.x ? edge : ink, 1.6);
        }
    }

    disc(center, radius, color) {
        this.#renderer.solidDisc(center.x, center.y, radius, color, radius * PITCH_SIN);
    }

    rivet(x, y, z) {
        const p = this.point(x, y, z);
        this.disc(p, 3, ink);
        this.disc({ x: p.x, y: p.y - 1 }, 2, cream);
    }

    #ram() {
        // A folded brass plough with a continuous hardened cutting edge.
        this.plate(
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
            const p = (x, y, z) => this.point(x, sign * y, z);
            const a = p(152, 0, 29),
                b = p(129, 65, 29),
                c = p(111, 52, 37),
                d = p(125, 0, 41);
            this.#renderer.fill([a, b, c, d], sign < 0 ? '#fdca5d' : '#d78635');
            this.#renderer.fill([p(142, 7, 33), p(125, 52, 32), p(115, 48, 36), p(127, 7, 40)], '#31446a');
            for (let n = 0; n < 3; n++) {
                const y = 14 + n * 12,
                    x = 141 - y * 0.37;
                this.stroke(p(x, y, 34), p(x - 9, y + 4, 38), brass, 4);
            }
            this.stroke(a, b, ink, 5);
            this.stroke(a, b, chrome, 3);
            this.stroke(a, b, cream, 1);
            this.stroke(c, d, cream, 2);
            this.rivet(114, 51 * sign, 37);
        }
        this.face(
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
        this.face(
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
        this.stroke(this.point(126, 0, 43), this.point(136, 0, 43), cream, 3);
    }

    #saw(sign) {
        const { x, z, r } = this.#pair;
        const y = sign * this.#pair.offset;
        const hub = this.point(x, y, z);
        this.plate(
            [
                [103, y - 13],
                [x, y - 16],
                [x + 12, y],
                [x, y + 16],
                [103, y + 13],
            ],
            17,
            25,
            '#677790',
        );
        this.stroke(this.point(105, y, 26), hub, ink, 12);
        this.stroke(this.point(105, y, 27), hub, brass, 6);
        this.rivet(111, y, 28);
        const phase = sign * this.#time * (this.#renderer.reducedMotion ? 1 : rotorRate.saw);
        const blade = (a, radius) => this.point(x + radius * Math.cos(a), y + radius * Math.sin(a), z);
        this.disc(this.point(x, y, z - 5), 32, ink);
        this.disc(hub, 31, '#a2bad0');
        for (let i = 0; i < 12; i++) {
            const a = phase + (i * tau) / 12;
            const root = blade(a, 27),
                tip = blade(a + sign * 0.37, r),
                end = blade(a + sign * 0.43, 27);
            const edge = blade(a + sign * 0.16, 35);
            const bright = tip.y < hub.y || tip.x < hub.x;
            this.#renderer.fill([root, edge, tip, end], bright ? '#d9edff' : '#8598b6');
            this.stroke(edge, tip, '#ffffff', 1.7);
            this.stroke(tip, end, ink, 1.6);
            this.stroke(blade(a, 26), blade(a, 20), '#4a5773', 2);
        }
        this.disc(hub, 19, ink);
        this.disc(hub, 15, brass);
        this.disc(hub, 11, '#5e7597');
        this.disc(this.point(x, y, z + 4), 9, '#c1dce7');
        this.disc(this.point(x, y, z + 5), 5, '#28507d');
        this.stroke(blade(phase, 6), blade(phase + Math.PI, 6), ink, 2);
        for (let i = 0; i < 3; i++) {
            const p = blade(phase + (i * tau) / 3, 16);
            this.#renderer.solidDisc(p.x, p.y, 1.8, cream);
        }
    }

    #upright() {
        const { x, z, r, halfWidth } = vertical;
        const near = this.#vy >= 0 ? 1 : -1;
        // A disk in the local XZ plane. At the nose (angle zero) the teeth
        // travel upward. The rim remains visible when viewed along the lane.
        const wheel = (angle, radius, side) =>
            this.point(x + Math.cos(angle) * radius, side, z + Math.sin(angle) * radius);
        const axle = (side) => this.point(x, side, z);
        const phase = this.#time * (this.#renderer.reducedMotion ? 0.8 : rotorRate.vertical);
        const pitch = tau / 10;
        const fork = (sign) => {
            const side = sign * (halfWidth + 2);
            const root = this.point(103, sign * 24, 29);
            const bend = this.point(127, side, z);
            const center = axle(side);
            for (const [width, color] of [
                [15, ink],
                [11, '#49699a'],
                [5, '#a7bfce'],
            ]) {
                this.stroke(root, bend, color, width);
                this.stroke(bend, center, color, width);
            }
            this.stroke(this.point(108, sign * 24, 34), this.point(118, side, z - 6), brass, 4);
            this.#renderer.solidDisc(bend.x, bend.y, 4, ink);
            this.#renderer.solidDisc(bend.x, bend.y, 2.5, cream);
        };
        fork(-near);
        const faceY = near * halfWidth;
        const edge = [];
        for (let i = 0; i < 10; ++i) {
            const a = phase + pitch * i;
            edge.push([a, r - 10], [a + 0.3, r], [a + 0.39, r], [a + 0.46, r - 10]);
        }
        const rim = edge.map(([a, radius]) => wheel(a, radius, faceY));
        const far = edge.map(([a, radius]) => wheel(a, radius, -faceY));
        this.#uprightEdges(edge, rim, far);
        this.#uprightFace({ rim, axle, wheel, faceY, phase, r });
        fork(near);
        const cap = axle(near * (halfWidth + 4));
        this.#renderer.solidDisc(cap.x, cap.y, 8, ink);
        this.#renderer.solidDisc(cap.x, cap.y, 5, brass);
        this.#renderer.solidDisc(cap.x - 1, cap.y - 1, 2.7, cream);
    }

    #uprightEdges(edge, rim, far) {
        // Render extruded edges back to front. An extruded outline still
        // shows the distinct tooth motion in the narrow, edge-on view.
        const faces = [];
        for (let i = 0; i < edge.length; i++) {
            const j = (i + 1) % edge.length;
            const [a, ra] = edge[i],
                [b, rb] = edge[j];
            const dx = rb * Math.cos(b) - ra * Math.cos(a);
            const dz = rb * Math.sin(b) - ra * Math.sin(a);
            if (dz * this.#uy - dx * PITCH_COS <= 0) continue;
            const height = Math.sin(a) * ra;
            faces.push({ i, j, depth: Math.cos(a) * ra * this.#uy + height * PITCH_COS });
        }
        faces.sort((a, b) => a.depth - b.depth);
        for (const { i, j } of faces) {
            const tip = i % 4 === 1;
            const color = tip ? '#fff4b2' : i % 4 === 3 ? '#344665' : '#839db7';
            this.#renderer.fill([far[i], far[j], rim[j], rim[i]], color);
            this.stroke(far[i], far[j], ink, 1.8);
            this.stroke(far[i], rim[i], tip ? chrome : ink, 1.5);
            if (tip) this.stroke(far[j], rim[j], brass, 2);
        }
    }

    #uprightFace({ rim, axle, wheel, faceY, phase, r }) {
        if (Math.abs(this.#vy) > 0.025) {
            const center = axle(faceY);
            for (let i = 0; i < rim.length; i++) {
                const j = (i + 1) % rim.length;
                this.#renderer.fill([center, rim[i], rim[j]], rim[i].y < center.y ? '#f4f7fd' : '#a2bbd0');
                this.stroke(rim[i], rim[j], i % 4 === 1 ? cream : ink, 1.6);
            }
            const circle = (radius, color) => {
                const ring = [];
                for (let i = 0; i < 24; i++) ring.push(wheel((i * tau) / 24, radius, faceY));
                this.#renderer.fill(ring, color);
            };
            circle(r - 13, ink);
            circle(r - 16, '#e56b37');
            circle(r - 21, '#713c42');
            for (let i = 0; i < 5; i++) {
                const a = phase + (tau * i) / 5;
                this.#renderer.fill(
                    [
                        wheel(a, 11, faceY),
                        wheel(a + 0.39, 25, faceY),
                        wheel(a + 0.82, 25, faceY),
                        wheel(a + 0.85, 11, faceY),
                    ],
                    '#ffbd63',
                );
                this.stroke(wheel(a + 0.42, 20, faceY), wheel(a + 0.54, 30, faceY), cream, 2);
            }
            circle(15, ink);
            circle(12, '#8292b3');
        }
    }

    #booster(sign, near) {
        const y = sign * 39;
        const exhaust = () => {
            const active = this.#player.boosting;
            const flicker = this.#renderer.reducedMotion ? 0 : Math.sin(52 * this.#time + sign) * 0.12;
            const length = active ? 94 * (1 + flicker) : 9;
            const p = this.point(-150, y, 27);
            const tip = this.point(-150 - length, y, 27);
            const angle = Math.atan2(p.y - tip.y, p.x - tip.x);
            this.#renderer.fxGlow('mintGlow', p.x, p.y, active ? 41 : 17, active ? 0.93 : 0.5);
            this.#renderer.fxStreak(p.x, p.y, angle, length, active ? 11 : 4, '#35afff', '#baffff', 'mintGlow');
            if (active) this.#renderer.fxStreak(p.x, p.y, angle, length * 0.56, 6, '#acffff', '#ffffff', 'mintGlow');
        };
        if (!near) exhaust();
        this.plate(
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
            this.stroke(this.point(x, y - 11, 38), this.point(x, y + 11, 38), x === -149 ? '#6af6f7' : '#8ea5bc', 2.8);
        }
        this.plate(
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
        this.face(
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
            this.stroke(
                this.point(x, y - 5, 45),
                this.point(x, y + 5, 45),
                this.#player.boosting ? '#c6ffff' : '#55c3ea',
                4,
            );
        }
        for (const side of [-1, 1]) {
            this.stroke(this.point(-128, y + side * 14, 44), this.point(-110, y + side * 14, 44), brass, 3);
        }
        if (near) exhaust();
    }

    #drawBoosts(front) {
        if (this.#parts.boost) {
            for (const side of [-1, 1]) {
                const near = -130 * this.#uy + side * 39 * this.#vy >= 0;
                if (near === front) this.#booster(side, near);
            }
        }
    }

    #drawMountedTool(pass, front) {
        // An overhead punch can cross the other deck. Submit it after both hulls.
        const overhead = this.#player.tool?.kind === 'arm' && this.#player.tool.phase > 0;
        if (this.#player.tool?.kind && overhead === (pass === 'over')) {
            if (SpecialMachineArt.supports(this.#player.tool.kind))
                new SpecialMachineArt(this, overhead || front).draw();
            else new ToolMachineArt(this, front).draw();
        }
    }

    draw(pass) {
        const front = pass === 'front';
        this.#drawBoosts(front);
        const attachments = [];
        if (this.#parts.ram) attachments.push({ depth: 130 * this.#uy, draw: () => this.#ram() });
        if (this.#parts.saw)
            for (const side of [-1, 1]) {
                attachments.push({
                    depth: this.#pair.x * this.#uy + side * this.#pair.offset * this.#vy,
                    draw: () => this.#saw(side),
                });
            }
        if (this.#parts.vertical) attachments.push({ depth: vertical.x * this.#uy, draw: () => this.#upright() });
        attachments.sort((a, b) => a.depth - b.depth);
        for (const { depth, draw } of attachments) if (depth >= 0 === front) draw();
        this.#drawMountedTool(pass, front);
    }
}
