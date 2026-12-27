import { clawMount, horizontal, vertical } from '../../src/machine-mounts.js';
import { SPECIALS, SpecialWeapons } from './specials.js';
import { LabGeometry } from './physics-geometry.js';

export const STEP = 1 / 120;
export const AXIS = Math.PI / 4;
const BOOST_SPEED = 810;
const DRIVE_SPEED = 330;
export const GRAVITY = 2000;
const JUMP_SPEED = 650;
export const COOLDOWN_MS = 1250;
const MIN_IMPACT = 75;
const SAW_INTERVAL_MS = 75;
// A full-speed central lift defeats a light soldier on landing. A glancing
// tap or a heavier shield unit survives the first fall.
export const FALL_DAMAGE_PER_SPEED = 0.095;
const CHAIN_MS = 1100;
// One powered mount can be combined with the rear booster. Durations use
// simulation seconds. The renderer consumes the same phase as contact tests.
export const TOOLS = {
    ...SPECIALS,
    flip: { duration: 0.64, hit: 0.25, interval: 0.85, x: 175, w: 70, h: 75 },
    hammer: { duration: 0.76, hit: 0.4, interval: 1, x: 245, r: 77 },
    claw: { duration: 0.72, hit: 0.54, interval: 1.05, ...clawMount },
    crusher: { duration: 0.86, hit: 0.55, interval: 1.05, x: 170, w: 62, h: 55 },
    ring: { duration: 1.55, interval: 2.35, x: 0, r: 175 },
};

export class LabPhysicsSeat {
    #specials;

    constructor(data) {
        Object.assign(this, data);
        this.#specials = new SpecialWeapons(this, LabGeometry);
    }

    static idleTool(kind) {
        return { kind, phase: 0, held: null, ready: false, cooldown: 0, targets: [] };
    }

    clearSpecial() {
        this.#specials.clear();
    }

    setParts(parts = {}) {
        const state = this;
        if (Object.hasOwn(parts, 'tool') && state.player.tool.kind !== parts.tool) {
            const previous = state.player.tool;
            if (state.duel && previous.kind) {
                state.reloads ??= {};
                state.reloads[previous.kind] = state.time + previous.cooldown;
            }
            if (Object.hasOwn(SPECIALS, state.player.tool.kind)) this.#specials.clear();
            else if (previous.kind === 'crusher') this.releaseGrip();
            state.player.tool = LabPhysicsSeat.idleTool(parts.tool);
            state.player.tool.cooldown = Math.max(0, (state.reloads?.[parts.tool] ?? 0) - state.time);
        }
        for (const key of Object.keys(state.parts)) {
            if (typeof parts[key] === 'boolean') state.parts[key] = parts[key];
        }
        if (state.player.tool.kind) state.parts.ram = state.parts.saw = state.parts.vertical = false;
        if (!state.parts.boost) state.player.boosting = false;
    }

    event(kind, body, power, nx, ny, x = body.x, y = body.y) {
        const state = this;
        state.events.push({
            kind,
            x,
            y,
            power: LabGeometry.clamp(power, 0, 1),
            nx,
            ny,
            id: body.id,
            target: body.kind,
            chain: state.stats.chain,
        });
    }

    damage(body, amount, nx, ny) {
        const state = this;
        body.hitMs = 95;
        if ((body === state.player && !state.duel) || body.hp <= 0) return;
        body.hp = Math.max(0, body.hp - amount);
        if (!body.hp) {
            state.stats.broken++;
            if (body.kind === 'crate') state.stats.crates++;
            this.event('break', body, 0.8, nx, ny);
        }
    }

    // A repeated wedged pair cannot credit a momentum chain twice.
    chain(source, receiver) {
        const state = this;
        const now = state.time * 1000;
        const path = source === state.player ? [] : now < source.expiresMs ? source.trail : null;
        if (!path || receiver === state.player || path.includes(receiver.id)) return;
        const next = [...path, receiver.id];
        if (!(now < receiver.expiresMs && receiver.trail.length >= next.length)) {
            receiver.trail = next;
            receiver.expiresMs = now + CHAIN_MS;
        }
        state.stats.chain = Math.max(state.stats.chain, next.length);
        state.stats.best = Math.max(state.stats.best, next.length);
        state.chainUntilMs = now + CHAIN_MS;
    }

    solve(a, b, hit, part) {
        const state = this;
        const { nx, ny, x, y, depth } = hit;
        const at = (x - a.x) * ny - (y - a.y) * nx;
        const bt = (x - b.x) * ny - (y - b.y) * nx;
        const av = a.vx * nx + a.vy * ny + at * a.spin;
        const bv = b.vx * nx + b.vy * ny + bt * b.spin;
        const inv = a.inv + b.inv;
        a.x -= (nx * depth * a.inv) / inv;
        a.y -= (ny * depth * a.inv) / inv;
        b.x += (nx * depth * b.inv) / inv;
        b.y += (ny * depth * b.inv) / inv;

        const saw = part === 'saw';
        const ram = part === 'ram' && nx * Math.cos(a.heading) + ny * Math.sin(a.heading) > 0.5;
        if (saw && !b.cutMs) {
            b.cutMs = SAW_INTERVAL_MS;
            // The two leading edges turn outwards and shear the front row apart.
            const lateral = -(b.x - a.x) * Math.sin(a.heading) + (b.y - a.y) * Math.cos(a.heading);
            const kick = (Math.abs(lateral) < 1 ? (b.id % 2 ? 1 : -1) : Math.sign(lateral)) * 240 * b.inv;
            b.vx -= Math.sin(a.heading) * kick;
            b.vy += Math.cos(a.heading) * kick;
            this.chain(a, b);
            this.event('cut', b, 0.55, nx, ny, x, y);
            this.damage(b, 34, nx, ny);
        }
        const closing = av - bv;
        if (closing <= 0) return;
        const restitution = saw ? 0.04 : ram ? 0.93 : a === state.player ? 0.38 : 0.76;
        const impact = closing * 0.09;
        const hard = b.kind === 'wall' || b.kind === 'heavy' || !!b.tool;
        // A panel that gives way before the ram stops cannot return a full
        // elastic impulse. Each broken segment still costs momentum.
        const shatters = ram && b.kind === 'wall' && impact * 2 >= b.hp;
        const impulse =
            ((shatters ? 0.1 : 1 + restitution) * closing) / (inv + at * at * a.inertiaInv + bt * bt * b.inertiaInv);
        a.vx -= impulse * a.inv * nx;
        a.vy -= impulse * a.inv * ny;
        a.spin -= at * impulse * a.inertiaInv;
        b.vx += impulse * b.inv * nx;
        b.vy += impulse * b.inv * ny;
        b.spin += bt * impulse * b.inertiaInv;

        if (closing < MIN_IMPACT) return;
        if (av >= -bv) this.chain(a, b);
        else this.chain(b, a);
        if (a === state.player && b.inv < a.inv && !shatters) a.recoilMs = 160;
        const power = closing / BOOST_SPEED;
        this.event('hit', b, power, nx, ny, x, y);
        // Light bodies can cross the lane and transfer momentum before breaking.
        if (!saw) {
            const received = b.kind === 'unit' ? Math.min(impact, b.maxHp * 0.85) : impact;
            this.damage(b, received * (ram && hard ? 2 : 1), nx, ny);
            this.damage(a, ram ? impact * 0.15 : impact, -nx, -ny);
        }
    }

    liftContact(a, b, target) {
        // Cross-section of the vertical wheel at the height occupied by the target.
        const center = a.z + vertical.z;
        const dz = center - LabGeometry.clamp(center, b.z, b.z + LabGeometry.height(b));
        if (Math.abs(dz) >= vertical.r) return;
        const reach = Math.sqrt(vertical.r ** 2 - dz ** 2);
        const wheel = LabGeometry.box(a, vertical.x, reach, vertical.halfWidth);
        const hit = LabGeometry.contact(wheel, target);
        if (!hit) return;
        const forward = hit.nx * wheel.c + hit.ny * wheel.s;
        if (forward < 0.25 || b.liftMs > 0 || b.z > 0) {
            this.solve(a, b, hit, 'hull');
            return;
        }
        if (!b.inv) {
            // A fixed wall absorbs the teeth without becoming a projectile.
            if (!b.cutMs) {
                b.cutMs = SAW_INTERVAL_MS * 2;
                this.damage(b, 20, hit.nx, hit.ny);
                this.event('cut', b, 0.6, hit.nx, hit.ny, hit.x, hit.y);
            }
            if (b.hp) this.solve(a, b, hit, 'hull');
            return;
        }
        const run = LabGeometry.clamp((a.vx - b.vx) * wheel.c + (a.vy - b.vy) * wheel.s, 0, BOOST_SPEED);
        const impulse = (640 + run * 0.3) / Math.sqrt(b.mass);
        b.vz = impulse;
        b.liftMs = 850;
        const launch = (230 + run * 0.85) / Math.sqrt(b.mass);
        b.vx += wheel.c * launch;
        b.vy += wheel.s * launch;
        a.vx -= wheel.c * launch * a.inv;
        a.vy -= wheel.s * launch * a.inv;
        this.chain(a, b);
        this.event('lift', b, impulse / 800, wheel.c, wheel.s, hit.x, hit.y);
        this.damage(b, 18, hit.nx, hit.ny);
    }

    collide(a, b, mountsOnly = false) {
        const state = this;
        if (!a.hp || !b.hp || (!a.inv && !b.inv)) return;
        if (a.carried || b.carried) return;
        const player = a === state.player;
        if (a.z > b.z + LabGeometry.height(b)) return;
        if (Math.hypot(b.x - a.x, b.y - a.y) > (player ? vertical.x + vertical.r : a.r) + b.r) return;
        const target = b.w ? LabGeometry.box(b) : b;
        if (player && state.parts.vertical && !b.vz) {
            this.liftContact(a, b, target);
            if (!b.hp || b.vz > 0) return;
        }
        if (b.z > a.z + LabGeometry.height(a)) return;
        if (player && state.parts.saw && b.hp) {
            const mount = horizontal(state.parts);
            const { x, y, c, s } = LabGeometry.box(a, mount.x);
            for (const side of [-mount.offset, mount.offset]) {
                const hit = LabGeometry.contact(
                    { x: x - s * side, y: y + c * side, r: mount.r },
                    b.w ? LabGeometry.box(b) : b,
                );
                if (hit) this.solve(a, b, hit, 'saw');
                if (!b.hp) return;
            }
        }
        if (player && state.parts.ram) {
            const hit = LabGeometry.contact(LabGeometry.box(a, 132.5, 19.5, 65), b.w ? LabGeometry.box(b) : b);
            if (hit) this.solve(a, b, hit, 'ram');
        }
        if (!b.hp || mountsOnly) return;
        const hull = LabGeometry.contact(a.w ? LabGeometry.box(a) : a, b.w ? LabGeometry.box(b) : b);
        if (hull) this.solve(a, b, hull, 'hull');
    }

    land() {
        const state = this;
        const p = state.player;
        this.event('land', p, 1, 0, 0);
        for (const b of state.bodies) {
            const dx = b.x - p.x,
                dy = b.y - p.y;
            const d = Math.hypot(dx, dy);
            const strength = LabGeometry.clamp((260 - d) / 180, 0, 1);
            if (!strength || b.z > 0 || b.carried) continue;
            const nx = d ? dx / d : Math.cos(p.heading);
            const ny = d ? dy / d : Math.sin(p.heading);
            b.vx += nx * 820 * strength * b.inv;
            b.vy += ny * 820 * strength * b.inv;
            this.chain(p, b);
            this.damage(b, (b.kind === 'wall' ? 145 : 72) * strength, nx, ny);
        }
    }

    releaseGrip() {
        const state = this;
        const { player: p, bodies } = state;
        const t = p.tool;
        const b = bodies.find((item) => item.id === t.held);
        t.held = null;
        if (!b || !b.carried) return;
        b.carried = false;
        b.vx = p.vx;
        b.vy = p.vy;
    }

    carry(b) {
        const state = this;
        const { player: p } = state;
        const hand = LabGeometry.box(p, TOOLS[p.tool.kind].x);
        b.x = hand.x;
        b.y = hand.y;
        b.z = p.z + 18;
        b.vx = b.vy = b.vz = 0;
        b.carried = true;
        p.tool.held = b.id;
        // A wall at the edge of the board must not let a carried object escape.
        if (b.x < b.r || b.y < b.r || b.x > 1750 - b.r || b.y > 1500 - b.r) {
            this.releaseGrip();
            this.keepInside(b);
        }
    }

    // Plates sweep loose targets toward the midline; rigid bodies are never held.
    pinch(head, targets) {
        const state = this;
        const { player: p } = state;
        const t = p.tool,
            spec = TOOLS.claw;
        const phase = t.phase;
        const travel = phase <= spec.hit ? (phase - 0.09) / (spec.hit - 0.09) : (1 - phase) / 0.32;
        const u = LabGeometry.clamp(travel, 0, 1);
        const closure = u * u * (3 - 2 * u);
        t.jawGap = spec.h - (spec.h - spec.closed) * closure;
        if (t.struck || u === 0) return;
        const impact = phase >= spec.hit;
        if (impact) t.struck = true;
        const jaws = { ...head, h: t.jawGap };
        for (const { b } of targets) {
            if (impact) {
                const hit = LabGeometry.contact(jaws, b.w ? LabGeometry.box(b) : b);
                if (!hit) continue;
                this.chain(p, b);
                this.event('crush', b, 0.78, hit.nx, hit.ny, hit.x, hit.y);
                this.damage(b, 95, hit.nx, hit.ny);
                continue;
            }
            if (b.w || !b.inv) continue;
            const lateral = (b.y - head.y) * head.c - (b.x - head.x) * head.s;
            if (Math.abs(lateral) + b.r < t.jawGap) continue;
            const side = Math.sign(lateral);
            const inward = (b.vx * head.s - b.vy * head.c) * side;
            const remaining = Math.max(STEP, (spec.hit - phase) * spec.duration);
            const impulse = LabGeometry.clamp(Math.abs(lateral) / remaining - inward, 0, 540) * side;
            b.vx += head.s * impulse;
            b.vy -= head.c * impulse;
        }
    }

    updateTool(input, dt) {
        const state = this;
        const { player: p, bodies, time } = state;
        const t = p.tool;
        if (p.carried || !p.hp) return;
        if (Object.hasOwn(SPECIALS, t.kind)) return this.#specials.update(input, dt);
        const spec = TOOLS[t.kind];
        if (!spec) return;
        const head = LabGeometry.box(p, spec.x, spec.w, spec.h);
        const area = spec.r ? { x: head.x, y: head.y, r: spec.r } : head;
        const targets = [];
        for (const b of bodies) {
            if (!b.hp || b.carried || p.z > LabGeometry.height(b) || b.z > p.z + 40) continue;
            if (t.kind === 'flip' && !b.inv) continue;
            // Rigid decks cannot be swept into the middle from an outer tooth.
            // Show them as ready only if the closed jaws would reach them.
            const reach = t.kind === 'claw' && b.w ? { ...head, h: spec.closed } : area;
            const hit = LabGeometry.contact(reach, b.w ? LabGeometry.box(b) : b);
            if (hit) targets.push({ b, hit, distance: Math.hypot(b.x - head.x, b.y - head.y) });
        }
        targets.sort((a, b) => a.distance - b.distance);
        if (t.kind === 'crusher') targets.length = Math.min(targets.length, 1);
        t.targets = targets.map((item) => item.b.id);
        t.cooldown = Math.max(0, t.cooldown - dt);
        if (t.held !== null) {
            const b = bodies.find((item) => item.id === t.held);
            if (!b?.hp) t.held = null;
            else if (b.carried) this.carry(b);
        }
        t.ready = !t.cooldown && (t.held !== null || targets.length > 0);
        if (input.fire && !t.cooldown) {
            t.started = time;
            t.struck = false;
            t.cooldown = spec.interval;
            t.ready = false;
            if (t.kind === 'ring') t.swept = [];
            if (t.kind === 'crusher' && targets[0]) {
                const b = targets[0].b;
                if (b.w) t.held = b.id;
                else this.carry(b);
            }
            this.event('arm', p, 0.5, head.c, head.s);
        }
        if (t.started == null) return;
        t.phase = (time - t.started) / spec.duration;
        if (t.phase >= 1) {
            t.phase = 0;
            t.started = null;
            if (t.kind === 'claw') t.jawGap = spec.h;
            return;
        }
        if (t.kind === 'claw') return this.pinch(head, targets);
        if (t.kind === 'ring') {
            for (const { b, hit } of targets) {
                if (t.swept.includes(b.id)) continue;
                t.swept.push(b.id);
                const { nx, ny } = hit;
                const force = 600 * Math.sqrt(b.inv);
                b.vx += (nx - ny * 0.95) * force;
                b.vy += (ny + nx * 0.95) * force;
                b.spin += b.inv ? force / 100 : 0;
                this.chain(p, b);
                this.event('cut', b, 0.85, nx, ny, hit.x, hit.y);
                this.damage(b, 56, nx, ny);
            }
            return;
        }
        if (t.phase < spec.hit || t.struck) return;
        t.struck = true;
        if (t.kind === 'hammer') this.event('slam', p, 1, head.c, head.s, head.x, head.y);
        if (t.kind === 'crusher') {
            // Rigid targets can escape before the jaws close. Light ones are held.
            const prey = bodies.find(
                (item) => item.id === t.held && item.hp && (item.carried || t.targets.includes(item.id)),
            );
            this.releaseGrip();
            if (prey) {
                this.chain(p, prey);
                this.event('crush', prey, 1, head.c, head.s);
                this.damage(prey, 185, head.c, head.s);
            }
            return;
        }
        for (const { b, hit } of targets) {
            const { nx, ny } = hit;
            if (t.kind === 'hammer') {
                this.chain(p, b);
                const force = 440 * Math.sqrt(b.inv);
                b.vx += nx * force;
                b.vy += ny * force;
                b.spin += (nx * head.s - ny * head.c) * force * 0.03;
                this.damage(b, 100, nx, ny);
            } else if (t.kind === 'flip') {
                this.chain(p, b);
                const scale = 1 / Math.sqrt(b.mass);
                b.vz = 930 * scale;
                b.vx = -head.c * 620 * scale;
                b.vy = -head.s * 620 * scale;
                b.flipStart = time;
                b.flight = (2 * b.vz) / GRAVITY;
                this.event('lift', b, 1, -head.c, -head.s);
            }
        }
    }

    drive(input, dt) {
        const state = this;
        const p = state.player;
        if (p.carried) return;
        let dx = input.x || 0,
            dy = input.y || 0;
        const boosting = state.parts.boost && !!input.boost;
        if (boosting && !p.boosting) this.event('boost', p, 1, Math.cos(p.heading), Math.sin(p.heading));
        p.boosting = boosting;
        if (boosting && !dx && !dy) {
            dx = Math.cos(p.heading);
            dy = Math.sin(p.heading);
        }
        const direction = Math.atan2(dy, dx);
        const throttle = Math.min(1, Math.hypot(dx, dy));
        const turn = direction - p.heading;
        const limit = dt * (boosting ? 4.5 : 7);
        if (throttle) p.heading += LabGeometry.clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -limit, limit);
        p.recoilMs = Math.max(0, (p.recoilMs ?? 0) - dt * 1000);
        const target = throttle * (boosting ? BOOST_SPEED : DRIVE_SPEED);
        const ax = Math.cos(direction) * target - p.vx,
            ay = Math.sin(direction) * target - p.vy;
        const acceleration = !throttle ? 1350 : boosting ? 1900 : 850;
        const control = p.recoilMs ? 0.08 : p.z > 0 ? 0.22 : 1;
        const amount = Math.min(1, (acceleration * dt * control) / (Math.hypot(ax, ay) || 1));
        p.vx += ax * amount;
        p.vy += ay * amount;

        p.jumpCooldown = Math.max(0, p.jumpCooldown - dt);
        if (input.jump && !p.jumpCooldown && !p.z) {
            p.jumping = true;
            p.jumpCooldown = COOLDOWN_MS / 1000;
            p.vz = JUMP_SPEED;
            if (throttle) {
                const launch = Math.max(LabGeometry.speed(p), DRIVE_SPEED * throttle);
                p.vx = launch * Math.cos(direction);
                p.vy = launch * Math.sin(direction);
            }
            this.event('jump', p, 0.65, 0, 0);
        }
        state.stats.peak = Math.max(state.stats.peak, LabGeometry.speed(p));
    }

    keepInside(body) {
        if (!body.inv) return;
        for (const [axis, velocity, distance] of [
            ['x', 'vx', 1750],
            ['y', 'vy', 1500],
        ]) {
            const radius = body.w
                ? LabGeometry.extent(LabGeometry.box(body), Number(axis === 'x'), Number(axis === 'y'))
                : body.r;
            const position = LabGeometry.clamp(body[axis], radius, distance - radius);
            if ((body[axis] - position) * body[velocity] > 0) body[velocity] *= -0.52;
            body[axis] = position;
        }
    }
}
