import { solveTwoBone } from '@gamekit/kinematics';
import { project } from './art.js';
import { strikeParts as cells } from './giant-parts.js';
import { GiantStrikeGeometry } from './giant-strike.js';

// Material maps are lit at the articulated part's facing. The pose centre
// comes from the simulation, never from an animation frame or attack cue.
export class GiantToolRig {
    #id;
    constructor(id) {
        this.#id = id;
    }
    static #pt(p) {
        return project(p.x, p.y, p.z);
    }
    static #length(a, b) {
        return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    }
    static #dx(a, b) {
        return b.x - a.x;
    }
    static #dy(a, b) {
        return b.y - a.y;
    }
    static #angle(a, b) {
        return Math.atan2(GiantToolRig.#dy(a, b), GiantToolRig.#dx(a, b));
    }
    static #gap(a, b) {
        return Math.hypot(GiantToolRig.#dx(a, b), GiantToolRig.#dy(a, b));
    }

    static #extend(leg, part, scale, span, up) {
        const root = leg.root;
        const pole = { x: -leg.side, y: -leg.side, z: up };
        const reach = GiantToolRig.#length(root, part);
        // Telescoping pistons provide the extra stroke at long reach. Keep
        // clearance at the elbow so the two links never snap through a line.
        const bone = Math.max(span * scale, reach * 0.514);
        const { joint } = solveTwoBone(root, part, pole, bone);
        return { ...leg, joint, end: part, contact: part };
    }

    static fitPinStrike(links, input) {
        if (!input.action || !input.unit) return links;
        const parts = GiantStrikeGeometry.sample(input.unit, input.action);
        if (!parts.length) return links;
        return links.map((link) => {
            const legs = link.legs.map((leg, i) => {
                if (!(i % 2)) return leg;
                const part = parts[link.part * 2 + (leg.side > 0 ? 1 : 0)];
                if (!part) return leg;
                const size = input.scale * link.taper;
                const pole = { x: -Math.sin(link.dir) * leg.side, y: Math.cos(link.dir) * leg.side, z: 1 };
                const bone = Math.max(6.3 * size, GiantToolRig.#length(leg.root, part) * 0.515);
                const { joint } = solveTwoBone(leg.root, part, pole, bone);
                return { ...leg, joint, end: part, contact: part };
            });
            return { ...link, legs };
        });
    }

    prepare(input, bearing, rig, lighting) {
        const id = this.#id;
        if (!cells[id] || !input.unit) return rig;
        const attacking = input.action && GiantStrikeGeometry.sample(input.unit, input.action);
        const inMotion = !!attacking?.length;
        if (id === 10) {
            if (inMotion) {
                const legs = rig.legs.map((leg) => {
                    if (!leg.hand) return leg;
                    const contact = attacking.find((part) => part.side === leg.side);
                    return contact ? GiantToolRig.#extend(leg, contact, input.scale, 19, 0.53) : leg;
                });
                return { ...rig, legs };
            }
            return rig;
        }
        const parts = inMotion ? attacking : GiantStrikeGeometry.rest(input.unit, id, bearing);
        const centre = GiantToolRig.#pt(input);
        const steel = lighting.queue('17:5', false);
        const pivot = lighting.queue('17:6', false);
        const shell = id === 19 ? lighting.queue('19:2', false) : null;
        const items = parts.map((part) => {
            const pos = GiantToolRig.#pt(part);
            const forward = GiantToolRig.#dx(centre, pos);
            const mirror = forward < 0 && id !== 11;
            const sprite = lighting.queue(id + ':' + cells[id], mirror);
            let a, b;
            if (part.ax != null) {
                a = project(part.ax, part.ay, part.z);
                b = project(part.bx, part.by, part.z);
            }
            if (!a && (id === 1 || id === 15)) {
                const half = 23 * input.scale - part.radius;
                const u = -Math.sin(bearing) * half,
                    v = Math.cos(bearing) * half;
                a = project(part.x - u, part.y - v, part.z);
                b = project(part.x + u, part.y + v, part.z);
            }
            return { part, pos, sprite, mirror, a, b };
        });
        return { ...rig, tools: { items, steel, pivot, shell, active: inMotion } };
    }

    static #shaft(r, sprite, a, b, width) {
        const len = GiantToolRig.#gap(a, b);
        if (len < 0.02) return;
        r.sprite(
            sprite,
            (a.x + b.x) / 2,
            (a.y + b.y) / 2,
            width / sprite.w,
            (len + width * 0.28) / sprite.h,
            false,
            GiantToolRig.#angle(a, b) - Math.PI / 2,
        );
    }
    static #pin(r, sprite, p, width) {
        r.sprite(sprite, p.x, p.y, width / sprite.w);
    }
    static #blade(r, item, rot, w, h) {
        const { pos, sprite, mirror } = item;
        r.sprite(sprite, pos.x, pos.y, w / sprite.w, h / sprite.h, false, rot - (mirror ? Math.PI : 0));
    }
    static #basePoint(pose, x, y) {
        const { sx, sy, magnitude: s, flip, squash = 1, tilt = 0 } = pose;
        const u = x * (flip ? 1 : -1) * s * squash,
            v = (y * s) / squash;
        return { x: sx + u * Math.cos(tilt) - v * Math.sin(tilt), y: sy + u * Math.sin(tilt) + v * Math.cos(tilt) };
    }
    static #bridge(r, tools, a, b, w) {
        GiantToolRig.#shaft(r, tools.steel, a, b, w);
        GiantToolRig.#pin(r, tools.pivot, a, w * 1.4);
    }

    static #cable(r, tools, hook, ball, s) {
        const distance = GiantToolRig.#gap(hook, ball);
        const count = Math.max(4, Math.min(28, Math.ceil(distance / (2.8 * s))));
        const sag = Math.max(0, 5 * s - distance * 0.028);
        let last = hook;
        for (let i = 1; i <= count; i++) {
            const t = i / count;
            const p = {
                x: hook.x + GiantToolRig.#dx(hook, ball) * t,
                y: hook.y + GiantToolRig.#dy(hook, ball) * t + 4 * t * (1 - t) * sag,
            };
            GiantToolRig.#shaft(r, tools.steel, last, p, (i % 2 ? 1.8 : 1.08) * s);
            last = p;
        }
    }

    // Ground projection of the working face determines both its apparent
    // length and its yaw. Metal rails extend from the chassis to the bearings.
    static #ram(r, pose, item) {
        const { rig, magnitude: s } = pose;
        const { a, b, pos, part } = item;
        const barrel = rig.id === 15;
        const d = GiantToolRig.#gap(a, b) || 1;
        const ux = GiantToolRig.#dx(a, b) / d,
            uy = GiantToolRig.#dy(a, b) / d;
        for (const sign of [-1, 1]) {
            const p = GiantToolRig.#basePoint(pose, -5 + sign * 8, -12);
            const polarity = sign * (pose.flip ? 1 : -1) * (ux < 0 ? -1 : 1);
            const q = { x: pos.x + polarity * ux * d * 0.37, y: pos.y + polarity * uy * d * 0.37 };
            GiantToolRig.#bridge(r, rig.tools, p, q, 3.3 * s);
        }
        let rot = Math.atan2(-ux, uy);
        if (
            Math.cos(rot) * GiantToolRig.#dx(GiantToolRig.#basePoint(pose, 0, -10), pos) +
                Math.sin(rot) * GiantToolRig.#dy(GiantToolRig.#basePoint(pose, 0, -10), pos) <
            0
        )
            rot += Math.PI;
        GiantToolRig.#blade(r, item, rot, Math.max(s * (barrel ? 18 : 13), 2 * part.radius), d + part.radius * 2);
    }

    static #claw(r, pose, item) {
        const { rig, magnitude: s } = pose;
        const { part, pos } = item;
        const side = -part.side;
        const shoulder = GiantToolRig.#basePoint(pose, (pose.flip ? 1 : -1) * side * 16, -24);
        const towards = GiantToolRig.#angle(shoulder, pos);
        const rot = rig.tools.active ? towards : Math.atan2(3, -side * 8);
        const tip = { x: pos.x - Math.cos(rot) * part.radius * 0.5, y: pos.y - Math.sin(rot) * part.radius * 0.5 };
        const joint = solveTwoBone(
            { ...shoulder, z: 0 },
            { ...tip, z: 0 },
            { x: side, y: -0.65, z: 0 },
            Math.max(9 * s, GiantToolRig.#gap(shoulder, tip) * 0.53),
        ).joint;
        GiantToolRig.#shaft(r, rig.joints.upper, shoulder, joint, 4.5 * s);
        GiantToolRig.#shaft(r, rig.joints.upper, joint, tip, 4 * s);
        GiantToolRig.#pin(r, rig.joints.pivot, joint, 5.2 * s);
        GiantToolRig.#blade(r, item, rot, 2 * part.radius, 1.7 * part.radius);
    }

    static #wing(r, pose, item) {
        const { pos, part } = item;
        const { rig, magnitude: s } = pose;
        const origin = GiantToolRig.#basePoint(pose, -3, -18);
        const size = 2 * part.radius;
        if (GiantToolRig.#gap(origin, pos) > part.radius) GiantToolRig.#shaft(r, rig.tools.steel, origin, pos, s * 3.2);
        GiantToolRig.#blade(r, item, GiantToolRig.#angle(origin, pos), size, size * 0.94);
    }

    static #drill(r, pose, item) {
        const mount = GiantToolRig.#basePoint(pose, -9, -25);
        const { pos, part } = item;
        const { rig, magnitude: s } = pose;
        GiantToolRig.#bridge(r, rig.tools, mount, pos, 4 * s);
        GiantToolRig.#blade(r, item, GiantToolRig.#angle(mount, pos), part.radius * 2, part.radius);
    }

    static #tail(r, pose, item) {
        const { rig, magnitude: s } = pose;
        const root = GiantToolRig.#basePoint(pose, 15, -17);
        const { pos, part } = item;
        const rise = Math.max(20 * s, GiantToolRig.#gap(root, pos) * 0.26);
        const count = Math.max(6, Math.min(20, Math.round(GiantToolRig.#gap(root, pos) / (7 * s)) + 3));
        let prev = root;
        for (let i = 1; i <= count; i++) {
            const t = i / count,
                u = 1 - t;
            const p = {
                x:
                    root.x +
                    GiantToolRig.#dx(root, pos) * (3 - 2 * t) * t * t +
                    (pose.flip ? 1 : -1) * 17 * s * t * u * u,
                y: root.y + GiantToolRig.#dy(root, pos) * t - 4 * t * u * rise,
            };
            const length = GiantToolRig.#gap(prev, p);
            const width = s * (7 - 2 * t);
            const a = GiantToolRig.#angle(prev, p);
            const sprite = rig.tools.shell;
            r.sprite(
                sprite,
                (prev.x + p.x) / 2,
                (prev.y + p.y) / 2,
                (length + width * 0.3) / sprite.w,
                width / sprite.h,
                false,
                a,
            );
            if (i === count) GiantToolRig.#blade(r, item, a, part.radius * 2, part.radius);
            prev = p;
        }
    }

    static draw(r, pose, front) {
        const { rig: m, magnitude: s } = pose;
        if (!m.tools) return;
        for (const item of m.tools.items) {
            const { pos, part, sprite } = item;
            // Wings go behind the cockpit. Crossing parts sort by actual depth.
            const foreground = m.id !== 9 && (pos.depth >= m.depth || m.tools.active || m.id === 11 || m.id === 19);
            if (front !== foreground) continue;
            switch (m.id) {
                case 1:
                case 15:
                    GiantToolRig.#ram(r, pose, item);
                    break;
                case 6:
                    GiantToolRig.#claw(r, pose, item);
                    break;
                case 9:
                    GiantToolRig.#wing(r, pose, item);
                    break;
                case 11: {
                    const hook = GiantToolRig.#basePoint(pose, 14, -39);
                    GiantToolRig.#cable(r, m.tools, hook, pos, s);
                    GiantToolRig.#pin(r, sprite, pos, part.radius * 2);
                    break;
                }
                case 17:
                    GiantToolRig.#drill(r, pose, item);
                    break;
                case 19:
                    GiantToolRig.#tail(r, pose, item);
                    break;
            }
        }
    }
}
