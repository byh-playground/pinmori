// Coordinates are in the moving deck's local X (forward), Y (axle), Z (height).
// The worker owns timing and grip. No animation continues after a paused frame.
import { clawMount } from './machine-mounts.js';
const tau = Math.PI * 2;
const steel = '#617592',
    light = '#9db6d2',
    dark = '#324769';

export class ToolMachineArt {
    #gear;
    #front;
    #tool;
    #phase;
    #close;
    #hot;
    #lamp;
    #gap;

    static smooth(t) {
        t = Math.min(1, Math.max(0, t));
        return t * t * (3 - 2 * t);
    }

    constructor(gear, front) {
        this.#gear = gear;
        this.#front = front;
        this.#tool = gear.player.tool;
        this.#phase = this.#tool.phase;
        this.#close = gear.vy >= 0 ? 1 : -1;
        this.#hot = this.#tool.ready || this.#phase > 0 || this.#tool.held != null;
        this.#lamp = this.#hot ? '#a5ffed' : '#58718c';
        this.#gap = this.#tool.jawGap ?? clawMount.h;
    }

    #rail(a, b, width, metal = steel, shine = this.#gear.palette.chrome) {
        this.#gear.stroke(a, b, this.#gear.palette.ink, width + 4);
        this.#gear.stroke(a, b, metal, width);
        this.#gear.stroke({ x: a.x, y: a.y - width * 0.22 }, { x: b.x, y: b.y - width * 0.22 }, shine, width * 0.26);
    }

    #bearing(p, r, color = this.#gear.palette.brass) {
        this.#gear.renderer.solidDisc(p.x, p.y, r + 2, this.#gear.palette.ink);
        this.#gear.renderer.solidDisc(p.x, p.y, r, color);
        this.#gear.renderer.solidDisc(p.x, p.y, r * 0.62, dark);
        this.#gear.renderer.solidDisc(p.x - 1, p.y - 1, r * 0.32, this.#gear.palette.chrome);
    }

    #section(path, half, sideColor, highlights, offset = 0) {
        const contour = (sign) => path.map(([x, z]) => this.#gear.point(x, offset + sign * half, z));
        const f = contour(-this.#close),
            n = contour(this.#close);
        this.#gear.renderer.fill(f, this.#gear.palette.ink);
        const faces = path.map(([x, z], i) => {
            const j = (i + 1) % path.length;
            const [x2, z2] = path[j];
            return { i, j, depth: (x + x2) * this.#gear.uy + (z + z2) * Math.SQRT1_2 };
        });
        for (const { i, j } of faces.sort((a, b) => a.depth - b.depth)) {
            this.#gear.renderer.fill([n[i], f[i], f[j], n[j]], highlights[i] ?? steel);
            this.#gear.stroke(f[i], f[j], this.#gear.palette.ink, 1.8);
            this.#gear.stroke(n[i], f[i], this.#gear.palette.ink, 1.5);
        }
        this.#gear.renderer.fill(n, sideColor);
        for (let i = 0; i < n.length; i++) this.#gear.stroke(n[i], n[(i + 1) % n.length], this.#gear.palette.ink, 1.7);
    }

    #flipper() {
        const lift =
            ToolMachineArt.smooth((this.#phase - 0.055) / 0.195) - ToolMachineArt.smooth((this.#phase - 0.35) / 0.65);
        const angle = -0.185 + 1.94 * lift;
        const c = Math.cos(angle),
            s = Math.sin(angle);
        const profile = (distance, z = 0) => [108 + c * distance - s * z, 30 + s * distance + c * z];
        const p = (x, y, z = 0) => {
            const [u, h] = profile(x, z);
            return this.#gear.point(u, y, h);
        };
        // Two independently visible hydraulic pistons underneath the paddle.
        for (const sign of [-1, 1]) {
            const foot = this.#gear.point(122, sign * 42, 8);
            this.#rail(foot, p(84, sign * 42, -5), 8, steel);
            this.#rail(foot, p(42, sign * 42, -4), 13, this.#gear.palette.brass, this.#gear.palette.cream);
        }
        this.#section([profile(0, -16), profile(136, -3), profile(139, 2), profile(0, 6)], 74, dark, [
            dark,
            this.#gear.palette.chrome,
            '#52bad3',
            steel,
        ]);
        for (const sign of [-1, 1]) {
            const a = sign * 63,
                b = sign * 12;
            this.#gear.renderer.fill([p(9, a, 6), p(118, a, 3), p(129, b, 2), p(9, b, 6)], '#226184');
            for (let i = 0; i < 3; i++) {
                const x = 28 + 31 * i;
                this.#gear.renderer.fill(
                    [p(x, a, 6), p(x + 13, a, 6), p(x + 35, b, 5), p(x + 21, b, 5)],
                    i === 2 ? this.#gear.palette.cream : '#ffb349',
                );
            }
            this.#gear.stroke(p(8, sign * 70, 7), p(138, sign * 70, 2), this.#gear.palette.chrome, 4);
            this.#gear.stroke(p(17, sign * 7, 7), p(130, sign * 7, 3), dark, 2);
        }
        this.#gear.stroke(p(138, -74, 2), p(138, 74, 2), this.#gear.palette.ink, 6);
        this.#gear.stroke(p(138, -74, 3), p(138, 74, 3), this.#gear.palette.cream, 3);
        this.#rail(p(0, -78), p(0, 78), 13);
        this.#bearing(p(0, 78 * this.#close), 9);
        this.#gear.stroke(p(16, 0, 7), p(58, 0, 6), this.#lamp, 4);
    }

    #hammer() {
        const drawBack = ToolMachineArt.smooth(this.#phase / 0.16);
        const slam =
            ToolMachineArt.smooth((this.#phase - 0.16) / 0.24) - ToolMachineArt.smooth((this.#phase - 0.49) / 0.51);
        const angle = 0.83 + 0.28 * drawBack * (1 - ToolMachineArt.smooth((this.#phase - 0.55) / 0.45)) - 1.36 * slam;
        const c = Math.cos(angle),
            s = Math.sin(angle);
        const shoulder = this.#gear.point(105, 0, 73);
        const contact = (u, z) => [105 + u * c - z * s, 73 + u * s + z * c];
        const p = (u, v, z = 0) => {
            const [x, h] = contact(u, z);
            return this.#gear.point(x, v, h);
        };
        this.#gear.plate(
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
        this.#rail(this.#gear.point(95, 0, 35), shoulder, 30, steel);
        this.#rail(this.#gear.point(120, 0, 39), p(78, 0, -5), 9, light);
        this.#rail(this.#gear.point(120, 0, 39), p(43, 0, -8), 16, this.#gear.palette.brass, this.#gear.palette.cream);
        this.#rail(shoulder, p(147, 0), 21, dark, light);
        this.#gear.stroke(p(10, 0), p(134, 0), this.#gear.palette.brass, 7);
        for (const x of [20, 30, 40, 115, 125])
            this.#gear.stroke(p(x, 0, -9), p(x, 0, 9), this.#gear.palette.chrome, 3);
        this.#bearing(shoulder, 15);
        this.#gear.stroke(p(34, 0, 1), p(70, 0, 1), this.#lamp, 3);
        this.#section(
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
            [dark, steel, this.#gear.palette.chrome, '#fbb966', this.#gear.palette.cream, steel],
        );
        this.#section([contact(122, -39), contact(170, -39), contact(170, -24), contact(122, -24)], 40, light, [
            this.#gear.palette.ink,
            light,
            this.#gear.palette.chrome,
            dark,
        ]);
        const v = this.#close * 33;
        this.#gear.stroke(p(130, v, 13), p(161, v, 13), dark, 13);
        for (const x of [133, 144, 155])
            this.#gear.stroke(p(x - 3, v, 7), p(x + 3, v, 19), this.#gear.palette.cream, 4);
        this.#bearing(p(146, v, -7), 8);
    }

    #claw(sign) {
        const grip = (clawMount.h - this.#gap) / (clawMount.h - clawMount.closed);
        const y = sign * (this.#gap + 10),
            z = 24;
        const pivot = this.#gear.point(104, sign * 62, 28);
        const knuckle = this.#gear.point(139, y, z);
        this.#rail(
            this.#gear.point(102, sign * 35, 23),
            knuckle,
            9,
            this.#gear.palette.brass,
            this.#gear.palette.cream,
        );
        this.#rail(pivot, knuckle, 17, dark, light);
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
        this.#gear.plate(sign < 0 ? path.reverse() : path, z - 12, z + 8, '#24b4b4');
        const talon = [
            [tip - 16, y - width],
            [tip, y + width],
            [tip + 11, y - bend],
            [tip - 2, y - bend * 1.6],
            [tip - 7, y - bend * 0.6],
        ];
        this.#gear.plate(sign > 0 ? talon.reverse() : talon, z - 12, z + 9, this.#gear.palette.chrome);
        for (const n of [149, 163, 177, 191, 205]) {
            this.#gear.face(
                [
                    [n, y - width],
                    [n + 7, y - width],
                    [n + 4, y - width - sign * 6],
                ],
                z + 9,
                grip > 0.9 ? '#ffbf47' : this.#gear.palette.cream,
            );
        }
        this.#bearing(pivot, 10);
        this.#bearing(this.#gear.point(139, y, z + 9), 8);
        this.#gear.stroke(this.#gear.point(156, y, z + 10), this.#gear.point(214, y, z + 10), this.#lamp, 3);
    }

    #crusher() {
        const bite =
            ToolMachineArt.smooth((this.#phase - 0.15) / 0.4) - ToolMachineArt.smooth((this.#phase - 0.67) / 0.33);
        const angle =
            0.59 +
            0.16 *
                ToolMachineArt.smooth(this.#phase / 0.18) *
                (1 - ToolMachineArt.smooth((this.#phase - 0.65) / 0.35)) -
            0.93 * bite;
        const c = Math.cos(angle),
            s = Math.sin(angle);
        const jaw = (d, z) => [112 + d * c - z * s, 53 + d * s + z * c];
        const p = (d, y, z) => {
            const [x, h] = jaw(d, z);
            return this.#gear.point(x, y, h);
        };
        this.#section(
            [
                [103, 8],
                [216, 5],
                [212, 15],
                [103, 28],
            ],
            54,
            steel,
            [dark, this.#gear.palette.chrome, light, dark],
        );
        for (const sign of [-1, 1]) {
            const y = sign * 46;
            for (const x of [138, 168, 198])
                this.#section(
                    [
                        [x, 18],
                        [x + 16, 16],
                        [x + 10, 30],
                    ],
                    6,
                    this.#gear.palette.chrome,
                    [dark, light, this.#gear.palette.cream],
                    y,
                );
            this.#rail(this.#gear.point(101, y, 23), this.#gear.point(112, y, 53), 17, steel);
        }
        for (const sign of [-1, 1]) {
            for (const x of [26, 54, 82]) {
                this.#section(
                    [jaw(x, -4), jaw(x + 12, -26), jaw(x + 22, -4)],
                    6,
                    this.#gear.palette.chrome,
                    [light, this.#gear.palette.cream, dark],
                    sign * 33,
                );
            }
        }
        this.#section([jaw(-7, -3), jaw(108, -3), jaw(97, 17), jaw(38, 30), jaw(-7, 19)], 49, '#cc4861', [
            dark,
            '#db5551',
            '#ff8673',
            '#f55a59',
            steel,
        ]);
        for (const sign of [-1, 1]) {
            this.#gear.stroke(p(29, sign * 41, 30), p(86, sign * 41, 18), this.#gear.palette.cream, 2);
            for (const x of [41, 53, 65])
                this.#gear.stroke(p(x, sign * 35, 28), p(x + 4, sign * 15, 26), this.#gear.palette.ink, 4);
        }
        this.#bearing(p(0, this.#close * 50, 2), 13);
        this.#gear.stroke(p(18, this.#close * 50, 18), p(39, this.#close * 50, 12), this.#gear.palette.ink, 9);
        this.#gear.stroke(
            p(18, this.#close * 50, 18),
            p(39, this.#close * 50, 12),
            this.#hot ? this.#gear.palette.cream : '#ffd571',
            5,
        );
    }

    #ringSegment(polar, { i, a, b, mid, spinning }) {
        if (Math.cos(mid) * this.#gear.uy + Math.sin(mid) * this.#gear.vy >= 0 !== this.#front) return;
        const panel = (r, z, R, Z, color) =>
            this.#gear.renderer.fill([polar(a, r, z), polar(b, r, z), polar(b, R, Z), polar(a, R, Z)], color);
        if (!this.#front) panel(132, 8, 132, 39, dark);
        panel(144, 7, 151, 31, i % 2 ? dark : steel);
        panel(151, 31, 147, 39, i % 2 ? light : this.#gear.palette.chrome);
        panel(147, 39, 132, 39, i % 2 ? '#534195' : '#8262cd');
        this.#gear.stroke(polar(a, 132, 39), polar(b, 132, 39), this.#gear.palette.ink, 2);
        this.#gear.stroke(polar(a, 146, 39), polar(b, 146, 39), spinning ? '#7ffff8' : this.#gear.palette.chrome, 2);
        if (i % 2 === 0) {
            this.#gear.stroke(polar(a, 150, 19), polar(b, 150, 19), spinning ? this.#gear.palette.cream : '#e4a342', 3);
            return;
        }
        const tongue = [
            [a, 146],
            [mid, 175],
            [b, 168],
            [b, 146],
        ].map(([rad, r]) => [Math.cos(rad) * r, Math.sin(rad) * r]);
        this.#gear.plate(tongue, 14, 34, i % 6 === 1 ? '#ecad4c' : light);
        this.#gear.stroke(polar(mid, 175, 34), polar(b, 168, 34), this.#gear.palette.cream, 3);
        this.#gear.rivet(141 * Math.cos(mid), 141 * Math.sin(mid), 40);
    }

    #ring() {
        const spinning = this.#tool.rotorAngle != null || (this.#phase > 0 && this.#phase < 1);
        const angle =
            this.#tool.rotorAngle ?? (spinning ? tau * (this.#gear.renderer.reducedMotion ? 1 : 3) * this.#phase : 0);
        const polar = (a, r, z) => this.#gear.point(Math.cos(a) * r, Math.sin(a) * r, z);
        // The bearing stays bolted to the chassis while the shell turns.
        for (let i = 0; i < 4; i++) {
            const a = (i * tau) / 4;
            if (Math.cos(a) * this.#gear.uy + Math.sin(a) * this.#gear.vy >= 0 !== this.#front) continue;
            const root = polar(a, i % 2 ? 79 : 113, 23);
            this.#rail(root, polar(a, 141, 23), 11, dark, light);
            this.#bearing(root, 5);
        }
        // Split the rotor into near and far halves around the deck. Both use
        // the same phase so a tooth passing the split keeps its velocity.
        for (let i = 0; i < 24; i++) {
            const a = angle + (i * tau) / 24,
                b = a + tau / 24;
            const mid = (a + b) / 2;
            this.#ringSegment(polar, { i, a, b, mid, spinning });
        }
    }

    draw() {
        if (this.#tool.kind === 'ring') return this.#ring();
        if (this.#tool.kind === 'claw') {
            for (const sign of [-this.#close, this.#close])
                if (clawMount.x * this.#gear.uy + sign * (this.#gap + 10) * this.#gear.vy >= 0 === this.#front)
                    this.#claw(sign);
            return;
        }
        if (this.#gear.uy >= 0 !== this.#front) return;
        if (this.#tool.kind === 'flip') this.#flipper();
        if (this.#tool.kind === 'hammer') this.#hammer();
        if (this.#tool.kind === 'crusher') this.#crusher();
    }
}
