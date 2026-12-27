import { VillageFrame } from '@game/village-footprint';
import { FistPose, FIST_HIT } from './machine-fist.js';

const tau = 2 * Math.PI;
const inkBlue = '#314360',
    steel = '#7795b5',
    ice = '#dceefe';
const tools = new Set(['wire', 'drum', 'bar', 'arm']);

// All contact points are in the deck frame. Reproject anchors from the
// simulation on every pose so a tether stays attached during a turn or jump.
export class SpecialMachineArt {
    #gear;
    #front;
    #tool;
    #phase;
    #anchor;
    #near;
    #team;
    #lamp;

    static supports(kind) {
        return tools.has(kind);
    }

    static lerp(a, b, t) {
        return a + (b - a) * t;
    }

    constructor(gear, front) {
        this.#gear = gear;
        this.#front = front;
        const player = gear.player;
        const tool = (this.#tool = player.tool);
        this.#phase = tool.phase;
        this.#anchor = tool.anchor;
        this.#near = gear.vy >= 0 ? 1 : -1;
        const rival = player.kind === 'rival' || player.factionId > 0;
        this.#team = rival ? '#ef586f' : '#29c7b6';
        const glow = rival ? '#ffb69a' : '#92fff3';
        this.#lamp = tool.ready || this.#phase > 0 ? glow : '#5b718d';
    }

    #pin(p, r, color = this.#gear.palette.brass) {
        this.#gear.renderer.solidDisc(p.x, p.y, r + 2, this.#gear.palette.ink);
        this.#gear.renderer.solidDisc(p.x, p.y, r, color);
        this.#gear.renderer.solidDisc(p.x, p.y, r * 0.63, inkBlue);
        this.#gear.renderer.solidDisc(p.x - 1, p.y - 1, r * 0.32, this.#gear.palette.chrome);
    }

    #strut(a, b, w, color = steel, trim = ice) {
        this.#gear.stroke(a, b, this.#gear.palette.ink, w + 4);
        this.#gear.stroke(a, b, color, w);
        this.#gear.stroke({ x: a.x, y: a.y - w * 0.23 }, { x: b.x, y: b.y - w * 0.23 }, trim, w * 0.24);
    }

    #socket(y, w = 17) {
        this.#gear.plate(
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
        this.#gear.face(
            [
                [101, y - w + 2],
                [110, y - w + 2],
                [110, y + w - 2],
                [101, y + w - 2],
            ],
            42,
            this.#team,
        );
        this.#gear.rivet(117, y, 43);
    }

    #local(target) {
        const xy = VillageFrame.toLocal(this.#gear.player, target.x, target.y);
        return [xy.x, xy.y, (target.z ?? 0) - (this.#gear.player.z ?? 0)];
    }

    #wireTether(base, end) {
        if (this.#anchor) {
            this.#gear.stroke(base, end, this.#gear.palette.ink, 7);
            this.#gear.stroke(base, end, steel, 4.5);
            this.#gear.stroke({ x: base.x, y: base.y - 1 }, { x: end.x, y: end.y - 1 }, ice, 1.7);
            const links = Math.ceil(Math.hypot(base.x - end.x, base.y - end.y) / 28);
            for (let i = 0; i < links; i++) {
                const u = (i + 1 - (this.#gear.renderer.reducedMotion ? 0 : (this.#gear.time * 6) % 1)) / links;
                this.#gear.renderer.solidDisc(
                    SpecialMachineArt.lerp(base.x, end.x, u),
                    SpecialMachineArt.lerp(base.y, end.y, u),
                    2.7,
                    this.#gear.palette.brass,
                );
            }
        }
    }

    #wire() {
        const base = this.#gear.point(133, 0, 37);
        const tip = this.#anchor ? this.#local(this.#anchor) : [190, 0, 34];
        const end = this.#gear.point(...tip);
        this.#wireTether(base, end);
        for (const sign of [-this.#near, this.#near]) {
            this.#socket(sign * 30, 14);
            this.#strut(this.#gear.point(118, sign * 29, 31), this.#gear.point(164, sign * 22, 33), 11);
        }
        // Orange copper winding, two raised flanges and the ratchet.
        this.#gear.disc(this.#gear.point(137, 0, 28), 31, this.#gear.palette.ink);
        for (let i = 0; i < 5; i++) {
            this.#gear.disc(this.#gear.point(137, 0, 31 + i * 5), 25, '#893e2c');
            this.#gear.disc(this.#gear.point(137, 0, 33 + i * 5), 24, '#ed8541');
        }
        const hub = this.#gear.point(137, 0, 58);
        this.#gear.disc(hub, 30, this.#gear.palette.ink);
        this.#gear.disc(hub, 27, this.#gear.palette.chrome);
        this.#gear.disc(hub, 23, inkBlue);
        for (let i = 0; i < 6; i++) {
            const a = (tau * i) / 6 - (this.#anchor && !this.#gear.renderer.reducedMotion ? this.#gear.time * 8 : 0);
            const at = (r) => this.#gear.point(137 + Math.cos(a) * r, Math.sin(a) * r, 59);
            this.#gear.stroke(at(11), at(20), i % 2 ? this.#gear.palette.brass : this.#lamp, 4);
        }
        this.#gear.disc(hub, 9, this.#gear.palette.ink);
        this.#gear.disc(hub, 6, this.#team);
        const dir = Math.atan2(tip[1], tip[0] - 133),
            c = Math.cos(dir),
            s = Math.sin(dir);
        const barb = (u, v) => this.#gear.point(tip[0] + c * u - s * v, tip[1] + s * u + c * v, tip[2]);
        for (const side of [-1, 1]) {
            const fin = [barb(-16, 0), barb(-25, side * 18), barb(5, 0)];
            this.#gear.renderer.fill(fin, this.#gear.palette.chrome);
            this.#gear.stroke(fin[1], fin[2], this.#gear.palette.ink, 2);
            this.#gear.stroke(fin[1], barb(-23, side * 6), this.#gear.palette.brass, 4);
        }
        this.#pin(end, 6, this.#team);
    }

    #drum() {
        const r = 38;
        const roll = this.#tool.rotorAngle ?? tau * 6 * this.#phase;
        const cyl = (a, y, radius = 30) => this.#gear.point(160 + radius * Math.cos(a), y, 39 + radius * Math.sin(a));
        const bracket = (sign) => {
            const y = sign * 88;
            this.#socket(y * 0.78, 11);
            this.#strut(this.#gear.point(107, y * 0.78, 30), this.#gear.point(160, y, 39), 16, inkBlue);
        };
        bracket(-this.#near);
        // A continuous transverse barrel, with staggered steel teeth on each band.
        const step = tau / 16;
        const bandDepth = (a) => this.#gear.uy * Math.cos(a) + Math.SQRT1_2 * Math.sin(a);
        const strips = Array.from({ length: 16 }, (_, i) => ({ a: roll + i * step, i })).sort(
            (a, b) => bandDepth(a.a + step / 2) - bandDepth(b.a + step / 2),
        );
        for (const { a, i } of strips) {
            const b = a + step;
            const tint = bandDepth(a + step / 2);
            const shell = tint > 0.55 ? '#ffb740' : tint > 0.25 ? '#ea853a' : '#92452d';
            this.#gear.renderer.fill([cyl(a, -85), cyl(b, -85), cyl(b, 85), cyl(a, 85)], shell);
            this.#gear.stroke(cyl(a, -85), cyl(a, 85), i % 4 === 0 ? this.#gear.palette.ink : '#b05d3d', 1.6);
            for (const k of [-2, -1, 0, 1, 2]) {
                const y = k * 34;
                if ((i + 2 * k) % 4 === 0) {
                    this.#gear.renderer.fill(
                        [cyl(a, y - 12), cyl(b, y - 12, r), cyl(b, y + 12, r), cyl(a, y + 12)],
                        steel,
                    );
                    this.#gear.stroke(cyl(b, y - 12, r), cyl(b, y + 12, r), ice, 4);
                }
                this.#gear.stroke(cyl(a, y - 17), cyl(b, y - 17), inkBlue, 4);
            }
        }
        const cap = this.#near * 86;
        for (const [radius, color] of [
            [32, this.#gear.palette.ink],
            [29, this.#gear.palette.chrome],
            [24, inkBlue],
            [17, this.#team],
        ]) {
            this.#gear.renderer.fill(
                Array.from({ length: 20 }, (_, i) => cyl((tau * i) / 20, cap, radius)),
                color,
            );
        }
        bracket(this.#near);
        this.#pin(this.#gear.point(160, this.#near * 90, 39), 11);
    }

    #barBlade(a, blade, z) {
        if (165 * this.#gear.uy + 64 * (Math.cos(a) * this.#gear.uy + Math.sin(a) * this.#gear.vy) >= 0 !== this.#front)
            return;
        const q = (u, v) => blade(a, u, v);
        if (this.#phase && !this.#gear.renderer.reducedMotion) {
            for (let n = 1; n <= 5; n++) {
                const p1 = this.#gear.point(...blade(a - n * 0.12, 112, 0), z);
                const p2 = this.#gear.point(...blade(a - (n - 1) * 0.12, 112, 0), z);
                this.#gear.stroke(p1, p2, n < 3 ? '#ffc780' : '#fdaf5277', 8 - n);
            }
        }
        this.#gear.plate([q(0, -14), q(95, -12), q(115, -16), q(115, 13), q(0, 14)], z - 22, z, '#694789');
        this.#gear.face([q(7, -8), q(90, -7), q(90, 7), q(7, 8)], z + 1, '#d8b0e9');
        for (const k of [34, 51, 68])
            this.#gear.stroke(
                this.#gear.point(...q(k, -7), z + 2),
                this.#gear.point(...q(k + 6, 7), z + 2),
                inkBlue,
                5,
            );
        this.#gear.plate([q(90, -15), q(115, -18), q(115, 13), q(90, 13)], z - 24, z + 4, this.#gear.palette.brass);
        this.#gear.stroke(
            this.#gear.point(...q(115, -17), z + 5),
            this.#gear.point(...q(115, 13), z + 5),
            this.#gear.palette.cream,
            4,
        );
        this.#gear.rivet(...q(101, -1), z + 6);
    }

    #bar() {
        const spin = this.#tool.angle ?? Math.PI / 2;
        const blade = (a, u, v) => [165 + Math.cos(a) * u - Math.sin(a) * v, Math.sin(a) * u + Math.cos(a) * v];
        const z = 57;
        if (this.#gear.uy >= 0 === this.#front) {
            this.#socket(0, 24);
            this.#strut(this.#gear.point(106, 0, 25), this.#gear.point(165, 0, 37), 24, inkBlue);
            this.#pin(this.#gear.point(165, 0, 37), 14, this.#team);
        }
        for (const a of [spin, spin + Math.PI]) {
            this.#barBlade(a, blade, z);
        }
        if (this.#gear.uy >= 0 === this.#front) {
            const hub = this.#gear.point(165, 0, z + 5);
            this.#gear.disc(hub, 23, this.#gear.palette.ink);
            this.#gear.disc(hub, 20, this.#gear.palette.chrome);
            this.#gear.disc(hub, 15, this.#team);
            this.#gear.disc(hub, 8, inkBlue);
            this.#gear.stroke(
                this.#gear.point(...blade(spin, -6, 0), z + 6),
                this.#gear.point(...blade(spin, 6, 0), z + 6),
                this.#lamp,
                4,
            );
        }
    }

    #arm() {
        this.#socket(0, 23);
        const { shoulder, joint, end } = this.#tool.pose ?? FistPose.solve(this.#gear.player, 0, null);
        const projectJoint = (j) => this.#gear.point(j.x, j.y, j.z);
        const base = projectJoint(shoulder),
            elbow = projectJoint(joint),
            tip = projectJoint(end);
        const between = (a, b, m) => ({
            x: SpecialMachineArt.lerp(a.x, b.x, m),
            y: SpecialMachineArt.lerp(a.y, b.y, m),
        });
        const limb = (a, b, color) => {
            this.#strut(a, b, 17, steel);
            this.#strut(a, between(a, b, 0.58), 26, color);
            this.#gear.stroke(between(a, b, 0.16), between(a, b, 0.44), this.#lamp, 4);
            this.#pin(between(a, b, 0.58), 6);
        };
        this.#strut(this.#gear.point(95, 0, 25), base, 25);
        limb(base, elbow, '#3170ad');
        limb(elbow, tip, '#9272ce');
        this.#pin(base, 14, this.#team);
        this.#pin(elbow, 17);
        // A closed steel gauntlet. The four knuckle plates face down throughout
        // the swing, independently of the angle of the forearm.
        const block = (u, v, w, h, bottom, top, hue) => {
            const x = end.x + u,
                y = end.y + v;
            this.#gear.plate(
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
            const y = (i - 1.5) * 15 * this.#near;
            block(12, y, 18, 7, -52, -22, '#d57b26');
            block(17, y, 14, 6.8, -36, -14, '#ffc354');
            this.#gear.stroke(
                this.#gear.point(end.x + 24, end.y + y - 4, end.z - 14),
                this.#gear.point(end.x + 24, end.y + y + 4, end.z - 14),
                this.#gear.palette.cream,
                2,
            );
        }
        block(-11, 0, 14, 30, -40, -11, '#e79832');
        block(-5, this.#near * 31, 17, 10, -45, -22, this.#gear.palette.brass);
        block(-3, 0, 18, 21, -14, 1, '#304a75');
        block(-3, 0, 16, 18, -7, 3, this.#team);
        this.#pin(tip, 9, this.#gear.palette.chrome);
        if (this.#phase > FIST_HIT - 0.14 && this.#phase < FIST_HIT && !this.#gear.renderer.reducedMotion) {
            for (const side of [-1, 1]) {
                const a = this.#gear.point(end.x, end.y + side * 29, end.z);
                this.#gear.stroke(a, { x: a.x, y: a.y - 32 }, this.#gear.palette.cream, 2);
            }
        }
    }

    draw() {
        if (this.#tool.kind === 'bar') this.#bar();
        else if (this.#tool.kind === 'arm' && this.#phase > 0) this.#arm();
        else if (this.#gear.uy >= 0 === this.#front) {
            if (this.#tool.kind === 'wire') this.#wire();
            else if (this.#tool.kind === 'drum') this.#drum();
            else if (this.#tool.kind === 'arm') this.#arm();
        }
    }
}
