import { FIST_HIT, FIST_SIZE, FistPose, solveTwoBone } from './fist.js';
// Local +X points out of the deck. Angles are radians and durations are seconds.
// w and h are half-extents of the aiming area. A swept bar uses a narrower
// rotating contact box inside its displayed radius.
export const SPECIALS = {
    wire: { x: 335, w: 225, h: 27, duration: 1.35, hit: 0.1, interval: 1.75 },
    drum: { x: 160, w: 38, h: 90, duration: 1.2, interval: 1.7 },
    bar: { x: 165, r: 115, duration: 1.35, interval: 1.95 },
    arm: { x: 250, w: 150, h: 138, duration: 0.96, hit: FIST_HIT, interval: 1.25 },
};

const BAR_TURNS = 3;
const BAR_START = Math.PI / 2;
const ARM_REACH = 400;
const FIRE_RANGE = 350;
export const GUNNERS = [-1, 1];

export class SpecialWeapons {
    #seat;
    #geometry;
    constructor(seat, geometry) {
        this.#seat = seat;
        this.#geometry = geometry;
    }
    static distance(a, b) {
        return Math.hypot(a.x - b.x, a.y - b.y);
    }

    clear() {
        const state = this.#seat;
        const t = state.player.tool;
        if (t && SPECIALS[t.kind]) {
            t.anchor = null;
            t.started = null;
            t.phase = 0;
            t.ready = false;
            t.targets = [];
        }
    }

    shape(b) {
        return b.w ? this.#geometry.box(b) : b;
    }

    candidates(spec, head) {
        const state = this.#seat;
        const { player: p, bodies } = state;
        const kind = p.tool.kind;
        const area = spec.r ? { x: head.x, y: head.y, r: spec.r } : head;
        const result = [];
        for (const b of bodies) {
            if (!b.hp || b.carried || p.z > b.z + this.#geometry.height(b) || b.z > p.z + 40) continue;
            const hit = this.#geometry.contact(area, this.shape(b));
            if (!hit) continue;
            if (kind === 'arm' && SpecialWeapons.distance(p, b) > ARM_REACH + b.r) continue;
            result.push({ b, hit, gap: SpecialWeapons.distance(p, b) - b.r });
        }
        result.sort((a, b) => a.gap - b.gap || a.b.id - b.b.id);
        if (['wire', 'arm'].includes(kind) && result.length > 1) result.length = 1;
        return result;
    }

    strike(b, kind, amount, nx, ny, at = b) {
        const state = this.#seat;
        state.chain(state.player, b);
        state.event(kind, b, Math.min(1, amount / 100), nx, ny, at.x, at.y);
        state.damage(b, amount, nx, ny);
    }

    tow(targets, head, dt) {
        const state = this.#seat;
        const p = state.player,
            t = p.tool;
        if (!t.struck && t.phase >= SPECIALS.wire.hit) {
            t.struck = true;
            const pick = targets[0];
            if (!pick) return;
            t.link = pick.b.id;
            t.volley = 0;
            t.nextShot = state.time + 0.12;
            this.strike(pick.b, 'grip', 10, head.c, head.s, pick.hit);
        }
        if (t.link == null) return;
        const b = state.bodies.find((item) => item.id === t.link);
        if (!b?.hp || b.carried || SpecialWeapons.distance(p, b) > 700 || b.z > 40 || p.z > 40) {
            t.link = t.anchor = null;
            return;
        }
        const fairlead = this.#geometry.box(p, 110);
        const d = SpecialWeapons.distance(fairlead, b);
        const x = (b.x - fairlead.x) / (d || 1),
            y = (b.y - fairlead.y) / (d || 1);
        t.anchor = { x: b.x, y: b.y, z: b.z + this.#geometry.height(b) / 2 };
        // Only the marked target takes the two gunners' alternating shots.
        // Range is checked again for every shot, including when the target escapes.
        if (
            (b.kind === 'unit' || (b.w && b.inv)) &&
            SpecialWeapons.distance(p, b) - b.r <= FIRE_RANGE &&
            state.time >= t.nextShot &&
            t.volley < 6
        ) {
            t.shooter = GUNNERS[t.volley % GUNNERS.length];
            t.volley++;
            t.shotAt = state.time;
            t.nextShot = state.time + 0.17;
            this.strike(b, 'volley', 18, x, y, t.anchor);
            if (!b.hp) {
                t.link = t.anchor = null;
                return;
            }
        }
        // A slack cable exerts no force. A wall has zero inverse mass and
        // therefore pulls the village to it. A loose crate moves the other way.
        // Leave a short firing lane between a reeled-in soldier and the spool.
        const slack = d - (b.r + (b.kind === 'unit' ? 88 : 15));
        if (slack <= 0) return;
        const separating = (b.vx - p.vx) * x + (b.vy - p.vy) * y;
        const tension = this.#geometry.clamp(slack * 104 + separating * 18, 0, 19500);
        // A controlled village is an anchor. The winch can move its owner,
        // never write velocity, recoil or a steering lock to another pilot.
        const inverse = b.tool ? 0 : b.inv;
        const reelSpeed = Math.min(640, slack * (b.kind === 'unit' ? 2.2 : 6));
        const impulse = Math.min(tension * dt, Math.max(0, (separating + reelSpeed) / (p.inv + inverse)));
        p.vx += x * impulse * p.inv;
        p.vy += y * impulse * p.inv;
        if (inverse) {
            b.vx -= x * impulse * inverse;
            b.vy -= y * impulse * inverse;
        }
    }

    drum(targets, head) {
        const state = this.#seat;
        const { player: p, time } = state;
        const t = p.tool;
        for (const { b, hit } of targets) {
            if ((t.hits[b.id] ?? 0) > time) continue;
            t.hits[b.id] = time + SPECIALS.drum.duration / 6;
            const force = 125 * Math.sqrt(b.inv);
            b.vx += head.c * force;
            b.vy += head.s * force;
            b.vz = Math.max(b.vz, 220 * Math.sqrt(b.inv));
            b.recoilMs = Math.max(b.recoilMs ?? 0, 125);
            this.strike(b, 'cut', 25, head.c, head.s, hit);
        }
    }

    sweep(targets, head) {
        const state = this.#seat;
        const { player: p, time } = state;
        const t = p.tool;
        t.angle = BAR_START + Math.PI * 2 * BAR_TURNS * t.phase;
        const blade = this.#geometry.box({ ...head, heading: p.heading + t.angle }, 0, SPECIALS.bar.r, 14);
        for (const { b } of targets) {
            if ((t.hits[b.id] ?? 0) > time) continue;
            const hit = this.#geometry.contact(blade, this.shape(b));
            if (!hit) continue;
            const along = (hit.x - head.x) * blade.c + (hit.y - head.y) * blade.s;
            const sign = along >= 0 ? 1 : -1;
            const nx = -sign * blade.s,
                ny = sign * blade.c;
            const leverage = this.#geometry.clamp(Math.abs(along) / blade.w, 0, 1);
            const kick = (280 + 620 * leverage) * Math.sqrt(b.inv);
            b.vx += kick * nx;
            b.vy += kick * ny;
            b.spin += this.#geometry.clamp(
                ((hit.x - b.x) * ny - (hit.y - b.y) * nx) * kick * b.inertiaInv * b.mass,
                -3,
                3,
            );
            p.spin -= leverage * 0.48;
            t.hits[b.id] = time + SPECIALS.bar.duration / (BAR_TURNS * 2);
            this.strike(b, 'hit', 30 + leverage * 63, nx, ny, hit);
        }
    }

    punch(head) {
        const state = this.#seat;
        const { player: p, bodies } = state;
        const t = p.tool;
        const pose = FistPose.solve(p, t.phase, t.aim, solveTwoBone);
        t.pose = pose;
        if (t.struck || t.phase < SPECIALS.arm.hit) return;
        t.struck = true;
        const anchor = pose.impact;
        state.event('punch', p, 0.8, head.c, head.s, anchor.x, anchor.y);
        const b = bodies.find((item) => item.id === t.lock);
        if (
            !b?.hp ||
            b.carried ||
            anchor.z > b.z + this.#geometry.height(b) ||
            anchor.z + FIST_SIZE < b.z ||
            !this.#geometry.contact({ ...anchor, r: FIST_SIZE }, this.shape(b))
        )
            return;
        const gap = SpecialWeapons.distance(p, b) || 1;
        const nx = (b.x - p.x) / gap,
            ny = (b.y - p.y) / gap;
        const impulse = 240 * Math.sqrt(b.inv);
        b.vx += nx * impulse;
        b.vy += ny * impulse;
        p.vx -= head.c * 65;
        p.vy -= head.s * 65;
        this.strike(b, 'hit', 120, nx, ny, anchor);
    }

    update(input, dt) {
        const state = this.#seat;
        const { player: p, time } = state;
        const t = p.tool;
        const spec = SPECIALS[t.kind];
        const head = this.#geometry.box(p, spec.x, spec.w, spec.h);
        const targets = this.candidates(spec, head);
        t.targets = targets.map(({ b }) => b.id);
        t.cooldown = Math.max(0, t.cooldown - dt);
        t.ready = !t.cooldown && t.started == null && !!targets.length;
        if (input.fire && !t.cooldown && t.started == null) {
            t.started = time;
            t.cooldown = spec.interval;
            t.ready = false;
            t.struck = false;
            t.hits = {};
            if (t.kind === 'arm') {
                const target = targets[0]?.b;
                t.lock = target?.id;
                t.aim = target
                    ? { x: target.x, y: target.y, z: target.z + this.#geometry.height(target) - 2 }
                    : {
                          x: p.x + head.c * ARM_REACH,
                          y: p.y + head.s * ARM_REACH,
                          z: 0,
                      };
            }
            state.event('arm', p, 0.5, head.c, head.s);
        }
        if (t.started == null) {
            if (t.kind === 'bar') t.angle = BAR_START;
            return;
        }
        t.phase = Math.min(1, (time - t.started) / spec.duration);
        if (t.phase >= 1) {
            t.started = null;
            t.phase = 0;
            t.link = t.anchor = null;
            t.pose = null;
            if (t.kind === 'bar') t.angle = BAR_START;
            return;
        }
        switch (t.kind) {
            case 'wire':
                this.tow(targets, head, dt);
                break;
            case 'drum':
                this.drum(targets, head);
                break;
            case 'bar':
                this.sweep(targets, head);
                break;
            case 'arm':
                this.punch(head);
                break;
        }
    }
}
