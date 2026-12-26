// Standalone worker simulation. +local X follows the copper lane towards screen right.
import { clawMount, horizontal, vertical } from '../../src/machine-mounts.js';
import { SPECIALS, updateSpecial, clearSpecial } from './specials.js';
import { createDuel, otherSeat, rivalInput, finishRound } from './duel.js';
export const STEP = 1 / 120;
const AXIS = Math.PI / 4;
const BOOST_SPEED = 810;
const DRIVE_SPEED = 330;
const GRAVITY = 2000;
const JUMP_SPEED = 650;
export const COOLDOWN_MS = 1250;
const MIN_IMPACT = 75;
const SAW_INTERVAL_MS = 75;
// A full-speed central lift defeats a light soldier on landing. A glancing
// tap or a heavier shield unit survives the first fall.
const FALL_DAMAGE_PER_SPEED = 0.095;
const CHAIN_MS = 1100;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const length = Math.hypot;
const speed = (body) => length(body.vx, body.vy);
const shapes = {
    player: { w: 113, h: 79, mass: 9, hp: 1 },
    heavy: { w: 145.21, h: 91.53, mass: 36, hp: 520 },
    wall: { w: 35, h: 35, mass: 0, hp: 88 },
    crate: { r: 22, mass: 1.4, hp: 36 },
    unit: { r: 17, mass: 1, hp: 85 },
};

function actor(id, kind, x, y, type) {
    const { w, h, r, hp, mass } = shapes[kind];
    const m = type === 'shield' ? 2 : mass;
    const maxHp = type === 'shield' ? 130 : hp;
    return {
        id,
        kind,
        type,
        x,
        y,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        r: r ?? length(w, h),
        w,
        h,
        mass: m,
        inv: m ? 1 / m : 0,
        spin: 0,
        inertiaInv: m && w ? 3 / (m * (w * w + h * h)) : 0,
        heading: kind === 'heavy' ? AXIS - Math.PI : AXIS,
        hp: maxHp,
        maxHp,
        cutMs: 0,
        hitMs: 0,
    };
}

export function createLab(scenario = 'chain', weapon = 'hammer') {
    const player = actor(0, 'player', 540, 390);
    Object.assign(player, { boosting: false, jumpCooldown: 0, tool: idleTool(null) });
    const bodies = [];
    const put = (kind, u, v, type) =>
        bodies.push(
            actor(bodies.length + 1, kind, 900 + (u - v) * Math.SQRT1_2, 750 + (u + v) * Math.SQRT1_2, type),
        );
    let duel = null;
    if (scenario === 'duel') {
        const rival = actor(1, 'player', 1260, 1110);
        player.hp = player.maxHp = 500;
        Object.assign(rival, {
            kind: 'rival',
            hp: 500,
            maxHp: 500,
            heading: AXIS - Math.PI,
            boosting: false,
            jumpCooldown: 0,
            tool: idleTool(Object.hasOwn(TOOLS, weapon) ? weapon : null),
        });
        bodies.push(rival);
        duel = createDuel(rival, weapon);
    } else if (scenario === 'heavy') {
        put('heavy', 90, 0);
        // Resolve the central bearing before the shoulders on a square hit.
        put('wall', 325, 0);
        for (const side of [-1, 1]) {
            for (const offset of [-1, 0, 1]) put('unit', 130 + 55 * offset, 212 * side, 'shield');
            put('wall', 325, 70 * side);
            put('crate', 418, 75 * side);
        }
    } else if (scenario === 'break') {
        for (const u of [-135, 235]) {
            for (const n of [0, -1, 1, -2, 2, -3, 3]) put('wall', u, n * 72);
            for (const side of [-1, 1]) put('unit', u + 85, 170 * side, 'shield');
        }
        for (const u of [0, 70, 370]) {
            for (const v of [-58, 0, 58]) put('crate', u, v);
        }
    } else {
        for (let i = 0; i < 5; i++) put('unit', -210 + i * 87, 0, 'melee');
        for (const side of [-1, 1]) {
            for (let i = 0; i < 4; i++) put('unit', -185 + i * 112, side * 103, i === 3 ? 'shield' : 'ranged');
        }
        for (const n of [0, -1, 1, -2, 2]) {
            put('wall', 258, n * 72);
            put('crate', 385, n * 63);
        }
    }
    return {
        scenario,
        duel,
        player,
        bodies,
        time: 0,
        events: [],
        parts: { ram: true, boost: false, saw: false, vertical: false },
        stats: { chain: 0, best: 0, broken: 0, peak: 0, turn: 0, crates: 0 },
        chainUntilMs: 0,
    };
}

export function setParts(state, parts = {}) {
    if (Object.hasOwn(parts, 'tool') && state.player.tool.kind !== parts.tool) {
        const previous = state.player.tool;
        if (state.duel && previous.kind) {
            state.reloads ??= {};
            state.reloads[previous.kind] = state.time + previous.cooldown;
        }
        if (Object.hasOwn(SPECIALS, state.player.tool.kind)) clearSpecial(state);
        else if (previous.kind === 'crusher') releaseGrip(state);
        state.player.tool = idleTool(parts.tool);
        state.player.tool.cooldown = Math.max(0, (state.reloads?.[parts.tool] ?? 0) - state.time);
    }
    for (const key of Object.keys(state.parts)) {
        if (typeof parts[key] === 'boolean') state.parts[key] = parts[key];
    }
    if (state.player.tool.kind) state.parts.ram = state.parts.saw = state.parts.vertical = false;
    if (!state.parts.boost) state.player.boosting = false;
}

function event(state, kind, body, power, nx, ny, x = body.x, y = body.y) {
    state.events.push({
        kind,
        x,
        y,
        power: clamp(power, 0, 1),
        nx,
        ny,
        id: body.id,
        target: body.kind,
        chain: state.stats.chain,
    });
}

function damage(state, body, amount, nx, ny) {
    body.hitMs = 95;
    if ((body === state.player && !state.duel) || body.hp <= 0) return;
    body.hp = Math.max(0, body.hp - amount);
    if (!body.hp) {
        state.stats.broken++;
        if (body.kind === 'crate') state.stats.crates++;
        event(state, 'break', body, 0.8, nx, ny);
    }
}

// Credit a chain only when a previously struck object transfers its momentum
// to a different body; repeatedly wedging a pair into a wall cannot extend it.
function chain(state, source, receiver) {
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

function box(body, u = 0, w = body.w, h = body.h) {
    const c = Math.cos(body.heading),
        s = Math.sin(body.heading);
    return { x: body.x + c * u, y: body.y + s * u, w, h, c, s };
}
function extent(b, x, y) {
    return b.w * Math.abs(x * b.c + y * b.s) + b.h * Math.abs(y * b.c - x * b.s);
}

// Normals point from the first shape to the second. Return a world-space
// contact point for the off-centre angular impulse as well as penetration.
function boxes(a, b) {
    const dx = b.x - a.x,
        dy = b.y - a.y;
    let depth = Infinity,
        nx,
        ny;
    for (const [x, y] of [
        [a.c, a.s],
        [-a.s, a.c],
        [b.c, b.s],
        [-b.s, b.c],
    ]) {
        const dot = dx * x + dy * y;
        const d = extent(a, x, y) + extent(b, x, y) - Math.abs(dot);
        if (d <= 0) return null;
        if (d < depth) {
            depth = d;
            nx = dot < 0 ? -x : x;
            ny = dot < 0 ? -y : y;
        }
    }
    const along = extent(a, nx, ny) - depth / 2;
    const t = dy * nx - dx * ny;
    const ea = extent(a, -ny, nx),
        eb = extent(b, -ny, nx);
    const cross = (Math.max(-ea, t - eb) + Math.min(ea, t + eb)) / 2;
    return { nx, ny, depth, x: a.x + nx * along - ny * cross, y: a.y + ny * along + nx * cross };
}

function boxCircle(a, b) {
    const dx = b.x - a.x,
        dy = b.y - a.y;
    const u = dx * a.c + dy * a.s,
        v = dy * a.c - dx * a.s;
    let x = u - clamp(u, -a.w, a.w),
        y = v - clamp(v, -a.h, a.h);
    const d = length(x, y);
    if (d >= b.r) return null;
    let depth = b.r - d;
    if (d > 0) {
        x /= d;
        y /= d;
    } else if (a.w - Math.abs(u) < a.h - Math.abs(v)) {
        x = u < 0 ? -1 : 1;
        depth += a.w - Math.abs(u);
    } else {
        y = v < 0 ? -1 : 1;
        depth += a.h - Math.abs(v);
    }
    const nx = x * a.c - y * a.s,
        ny = x * a.s + y * a.c;
    return { nx, ny, depth, x: b.x - nx * b.r, y: b.y - ny * b.r };
}

function contact(a, b) {
    if (a.w) return b.w ? boxes(a, b) : boxCircle(a, b);
    if (b.w) {
        const hit = boxCircle(b, a);
        if (hit) {
            hit.nx *= -1;
            hit.ny *= -1;
        }
        return hit;
    }
    const d = length(b.x - a.x, b.y - a.y);
    if (d >= a.r + b.r) return null;
    const nx = d ? (b.x - a.x) / d : 1,
        ny = d ? (b.y - a.y) / d : 0;
    return { nx, ny, depth: a.r + b.r - d, x: a.x + nx * a.r, y: a.y + ny * a.r };
}
function solve(state, a, b, hit, part) {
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
        chain(state, a, b);
        event(state, 'cut', b, 0.55, nx, ny, x, y);
        damage(state, b, 34, nx, ny);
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
    if (av >= -bv) chain(state, a, b);
    else chain(state, b, a);
    if (a === state.player && b.inv < a.inv && !shatters) a.recoilMs = 160;
    const power = closing / BOOST_SPEED;
    event(state, 'hit', b, power, nx, ny, x, y);
    // Light bodies can cross the lane and transfer momentum before breaking.
    if (!saw) {
        const received = b.kind === 'unit' ? Math.min(impact, b.maxHp * 0.85) : impact;
        damage(state, b, received * (ram && hard ? 2 : 1), nx, ny);
        damage(state, a, ram ? impact * 0.15 : impact, -nx, -ny);
    }
}

const height = (b) => (b.kind === 'heavy' ? 62 : b.kind === 'wall' ? 36 : b.tool ? 40 : 26);

function liftContact(state, a, b, target) {
    // Cross-section of the vertical wheel at the height occupied by the target.
    const center = a.z + vertical.z;
    const dz = center - clamp(center, b.z, b.z + height(b));
    if (Math.abs(dz) >= vertical.r) return;
    const reach = Math.sqrt(vertical.r ** 2 - dz ** 2);
    const wheel = box(a, vertical.x, reach, vertical.halfWidth);
    const hit = contact(wheel, target);
    if (!hit) return;
    const forward = hit.nx * wheel.c + hit.ny * wheel.s;
    if (forward < 0.25 || b.liftMs > 0 || b.z > 0) {
        solve(state, a, b, hit, 'hull');
        return;
    }
    if (!b.inv) {
        // A fixed wall absorbs the teeth without becoming a projectile.
        if (!b.cutMs) {
            b.cutMs = SAW_INTERVAL_MS * 2;
            damage(state, b, 20, hit.nx, hit.ny);
            event(state, 'cut', b, 0.6, hit.nx, hit.ny, hit.x, hit.y);
        }
        if (b.hp) solve(state, a, b, hit, 'hull');
        return;
    }
    const run = clamp((a.vx - b.vx) * wheel.c + (a.vy - b.vy) * wheel.s, 0, BOOST_SPEED);
    const impulse = (640 + run * 0.3) / Math.sqrt(b.mass);
    b.vz = impulse;
    b.liftMs = 850;
    const launch = (230 + run * 0.85) / Math.sqrt(b.mass);
    b.vx += wheel.c * launch;
    b.vy += wheel.s * launch;
    a.vx -= wheel.c * launch * a.inv;
    a.vy -= wheel.s * launch * a.inv;
    chain(state, a, b);
    event(state, 'lift', b, impulse / 800, wheel.c, wheel.s, hit.x, hit.y);
    damage(state, b, 18, hit.nx, hit.ny);
}

function collide(state, a, b, mountsOnly = false) {
    if (!a.hp || !b.hp || (!a.inv && !b.inv)) return;
    if (a.carried || b.carried) return;
    const player = a === state.player;
    if (a.z > b.z + height(b)) return;
    if (length(b.x - a.x, b.y - a.y) > (player ? vertical.x + vertical.r : a.r) + b.r) return;
    const target = b.w ? box(b) : b;
    if (player && state.parts.vertical && !b.vz) {
        liftContact(state, a, b, target);
        if (!b.hp || b.vz > 0) return;
    }
    if (b.z > a.z + height(a)) return;
    if (player && state.parts.saw && b.hp) {
        const mount = horizontal(state.parts);
        const { x, y, c, s } = box(a, mount.x);
        for (const side of [-mount.offset, mount.offset]) {
            const hit = contact({ x: x - s * side, y: y + c * side, r: mount.r }, b.w ? box(b) : b);
            if (hit) solve(state, a, b, hit, 'saw');
            if (!b.hp) return;
        }
    }
    if (player && state.parts.ram) {
        const hit = contact(box(a, 132.5, 19.5, 65), b.w ? box(b) : b);
        if (hit) solve(state, a, b, hit, 'ram');
    }
    if (!b.hp || mountsOnly) return;
    const hull = contact(a.w ? box(a) : a, b.w ? box(b) : b);
    if (hull) solve(state, a, b, hull, 'hull');
}

function land(state) {
    const p = state.player;
    event(state, 'land', p, 1, 0, 0);
    for (const b of state.bodies) {
        const dx = b.x - p.x,
            dy = b.y - p.y;
        const d = length(dx, dy);
        const strength = clamp((260 - d) / 180, 0, 1);
        if (!strength || b.z > 0 || b.carried) continue;
        const nx = d ? dx / d : Math.cos(p.heading);
        const ny = d ? dy / d : Math.sin(p.heading);
        b.vx += nx * 820 * strength * b.inv;
        b.vy += ny * 820 * strength * b.inv;
        chain(state, p, b);
        damage(state, b, (b.kind === 'wall' ? 145 : 72) * strength, nx, ny);
    }
}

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

function idleTool(kind) {
    return { kind, phase: 0, held: null, ready: false, cooldown: 0, targets: [] };
}

function releaseGrip(state) {
    const { player: p, bodies } = state;
    const t = p.tool;
    const b = bodies.find((item) => item.id === t.held);
    t.held = null;
    if (!b || !b.carried) return;
    b.carried = false;
    b.vx = p.vx;
    b.vy = p.vy;
}

function carry(state, b) {
    const { player: p } = state;
    const hand = box(p, TOOLS[p.tool.kind].x);
    b.x = hand.x;
    b.y = hand.y;
    b.z = p.z + 18;
    b.vx = b.vy = b.vz = 0;
    b.carried = true;
    p.tool.held = b.id;
    // A wall at the edge of the board must not let a carried object escape.
    if (b.x < b.r || b.y < b.r || b.x > 1750 - b.r || b.y > 1500 - b.r) {
        releaseGrip(state);
        keepInside(b);
    }
}

// The plates sweep loose targets toward the midline. Villages and fixed
// obstacles must still overlap the closing jaws at impact, and are never held.
function pinch(state, head, targets) {
    const { player: p } = state;
    const t = p.tool,
        spec = TOOLS.claw;
    const phase = t.phase;
    const travel = phase <= spec.hit ? (phase - 0.09) / (spec.hit - 0.09) : (1 - phase) / 0.32;
    const u = clamp(travel, 0, 1);
    const closure = u * u * (3 - 2 * u);
    t.jawGap = spec.h - (spec.h - spec.closed) * closure;
    if (t.struck || u === 0) return;
    const impact = phase >= spec.hit;
    if (impact) t.struck = true;
    const jaws = { ...head, h: t.jawGap };
    for (const { b } of targets) {
        if (impact) {
            const hit = contact(jaws, b.w ? box(b) : b);
            if (!hit) continue;
            chain(state, p, b);
            event(state, 'crush', b, 0.78, hit.nx, hit.ny, hit.x, hit.y);
            damage(state, b, 95, hit.nx, hit.ny);
            continue;
        }
        if (b.w || !b.inv) continue;
        const lateral = (b.y - head.y) * head.c - (b.x - head.x) * head.s;
        if (Math.abs(lateral) + b.r < t.jawGap) continue;
        const side = Math.sign(lateral);
        const inward = (b.vx * head.s - b.vy * head.c) * side;
        const remaining = Math.max(STEP, (spec.hit - phase) * spec.duration);
        const impulse = clamp(Math.abs(lateral) / remaining - inward, 0, 540) * side;
        b.vx += head.s * impulse;
        b.vy -= head.c * impulse;
    }
}

const specialAPI = { box, contact, chain, damage, event, height, keepInside };
function updateTool(state, input, dt) {
    const { player: p, bodies, time } = state;
    const t = p.tool;
    if (p.carried || !p.hp) return;
    if (Object.hasOwn(SPECIALS, t.kind)) return updateSpecial(state, input, dt, specialAPI);
    const spec = TOOLS[t.kind];
    if (!spec) return;
    const head = box(p, spec.x, spec.w, spec.h);
    const area = spec.r ? { x: head.x, y: head.y, r: spec.r } : head;
    const targets = [];
    for (const b of bodies) {
        if (!b.hp || b.carried || p.z > height(b) || b.z > p.z + 40) continue;
        if (t.kind === 'flip' && !b.inv) continue;
        // Rigid decks cannot be swept into the middle from an outer tooth.
        // Show them as ready only if the closed jaws would reach them.
        const reach = t.kind === 'claw' && b.w ? { ...head, h: spec.closed } : area;
        const hit = contact(reach, b.w ? box(b) : b);
        if (hit) targets.push({ b, hit, distance: length(b.x - head.x, b.y - head.y) });
    }
    targets.sort((a, b) => a.distance - b.distance);
    if (t.kind === 'crusher') targets.length = Math.min(targets.length, 1);
    t.targets = targets.map((item) => item.b.id);
    t.cooldown = Math.max(0, t.cooldown - dt);
    if (t.held !== null) {
        const b = bodies.find((item) => item.id === t.held);
        if (!b?.hp) t.held = null;
        else if (b.carried) carry(state, b);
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
            else carry(state, b);
        }
        event(state, 'arm', p, 0.5, head.c, head.s);
    }
    if (t.started == null) return;
    t.phase = (time - t.started) / spec.duration;
    if (t.phase >= 1) {
        t.phase = 0;
        t.started = null;
        if (t.kind === 'claw') t.jawGap = spec.h;
        return;
    }
    if (t.kind === 'claw') return pinch(state, head, targets);
    if (t.kind === 'ring') {
        for (const { b, hit } of targets) {
            if (t.swept.includes(b.id)) continue;
            t.swept.push(b.id);
            const { nx, ny } = hit;
            const force = 600 * Math.sqrt(b.inv);
            b.vx += (nx - ny * 0.95) * force;
            b.vy += (ny + nx * 0.95) * force;
            b.spin += b.inv ? force / 100 : 0;
            chain(state, p, b);
            event(state, 'cut', b, 0.85, nx, ny, hit.x, hit.y);
            damage(state, b, 56, nx, ny);
        }
        return;
    }
    if (t.phase < spec.hit || t.struck) return;
    t.struck = true;
    if (t.kind === 'hammer') event(state, 'slam', p, 1, head.c, head.s, head.x, head.y);
    if (t.kind === 'crusher') {
        // Rigid targets can escape before the jaws close. Light ones are held.
        const prey = bodies.find(
            (item) => item.id === t.held && item.hp && (item.carried || t.targets.includes(item.id)),
        );
        releaseGrip(state);
        if (prey) {
            chain(state, p, prey);
            event(state, 'crush', prey, 1, head.c, head.s);
            damage(state, prey, 185, head.c, head.s);
        }
        return;
    }
    for (const { b, hit } of targets) {
        const { nx, ny } = hit;
        if (t.kind === 'hammer') {
            chain(state, p, b);
            const force = 440 * Math.sqrt(b.inv);
            b.vx += nx * force;
            b.vy += ny * force;
            b.spin += (nx * head.s - ny * head.c) * force * 0.03;
            damage(state, b, 100, nx, ny);
        } else if (t.kind === 'flip') {
            chain(state, p, b);
            const scale = 1 / Math.sqrt(b.mass);
            b.vz = 930 * scale;
            b.vx = -head.c * 620 * scale;
            b.vy = -head.s * 620 * scale;
            b.flipStart = time;
            b.flight = (2 * b.vz) / GRAVITY;
            event(state, 'lift', b, 1, -head.c, -head.s);
        }
    }
}

function drive(state, input, dt) {
    const p = state.player;
    if (p.carried) return;
    let dx = input.x || 0,
        dy = input.y || 0;
    const boosting = state.parts.boost && !!input.boost;
    if (boosting && !p.boosting) event(state, 'boost', p, 1, Math.cos(p.heading), Math.sin(p.heading));
    p.boosting = boosting;
    if (boosting && !dx && !dy) {
        dx = Math.cos(p.heading);
        dy = Math.sin(p.heading);
    }
    const direction = Math.atan2(dy, dx);
    const throttle = Math.min(1, length(dx, dy));
    const turn = direction - p.heading;
    const limit = dt * (boosting ? 4.5 : 7);
    if (throttle) p.heading += clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -limit, limit);
    p.recoilMs = Math.max(0, (p.recoilMs ?? 0) - dt * 1000);
    const target = throttle * (boosting ? BOOST_SPEED : DRIVE_SPEED);
    const ax = Math.cos(direction) * target - p.vx,
        ay = Math.sin(direction) * target - p.vy;
    const acceleration = !throttle ? 1350 : boosting ? 1900 : 850;
    const control = p.recoilMs ? 0.08 : p.z > 0 ? 0.22 : 1;
    const amount = Math.min(1, (acceleration * dt * control) / (length(ax, ay) || 1));
    p.vx += ax * amount;
    p.vy += ay * amount;

    p.jumpCooldown = Math.max(0, p.jumpCooldown - dt);
    if (input.jump && !p.jumpCooldown && !p.z) {
        p.jumping = true;
        p.jumpCooldown = COOLDOWN_MS / 1000;
        p.vz = JUMP_SPEED;
        if (throttle) {
            const launch = Math.max(speed(p), DRIVE_SPEED * throttle);
            p.vx = launch * Math.cos(direction);
            p.vy = launch * Math.sin(direction);
        }
        event(state, 'jump', p, 0.65, 0, 0);
    }
    state.stats.peak = Math.max(state.stats.peak, speed(p));
}

function keepInside(body) {
    if (!body.inv) return;
    for (const [axis, velocity, distance] of [
        ['x', 'vx', 1750],
        ['y', 'vy', 1500],
    ]) {
        const radius = body.w ? extent(box(body), Number(axis === 'x'), Number(axis === 'y')) : body.r;
        const position = clamp(body[axis], radius, distance - radius);
        if ((body[axis] - position) * body[velocity] > 0) body[velocity] *= -0.52;
        body[axis] = position;
    }
}

export function stepLab(state, input = {}, dt = STEP) {
    const { player, bodies, stats, duel } = state;
    if (duel?.result) return state;
    state.time += dt;
    let other, enemyInput;
    if (duel) {
        if (!duel.started && !(input.x || input.y || input.fire || input.boost || input.jump)) return state;
        duel.started = true;
        duel.clock += dt;
        other = otherSeat(state);
        enemyInput = rivalInput(state, TOOLS);
        drive(other, enemyInput, dt);
    }
    if (state.time * 1000 > state.chainUntilMs) stats.chain = 0;
    drive(state, input, dt);
    const all = [player, ...bodies];
    for (const b of all) {
        b.hitMs = Math.max(0, b.hitMs - dt * 1000);
        b.cutMs = Math.max(0, b.cutMs - dt * 1000);
        b.liftMs = Math.max(0, (b.liftMs ?? 0) - dt * 1000);
        if (!b.inv || b.carried) continue;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.heading += b.spin * dt;
        if (b.kind === 'heavy') {
            const angle = b.heading - (AXIS - Math.PI);
            stats.turn = Math.max(
                stats.turn,
                (Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) * 180) / Math.PI,
            );
        }
        b.spin *= Math.exp(-dt * (b.tool ? 7 : 3));
        if (!b.tool) {
            const drag = Math.exp(-dt * (b.z > 0 ? 0.15 : b.kind === 'heavy' ? 1.35 : 1.95));
            b.vx *= drag;
            b.vy *= drag;
        }
    }
    for (const b of all) {
        if (b.carried || (!b.z && !b.vz)) continue;
        b.z += b.vz * dt - GRAVITY * dt * dt * 0.5;
        b.vz -= GRAVITY * dt;
        if (b.z <= 0) {
            const impact = -b.vz;
            b.z = b.vz = 0;
            b.flipStart = null;
            if (b === player && b.jumping) {
                b.jumping = false;
                land(state);
            } else {
                event(state, 'drop', b, impact / 850, 0, 0);
                damage(state, b, impact * FALL_DAMAGE_PER_SPEED, 0, 0);
            }
        }
    }
    updateTool(state, input, dt);
    if (other) updateTool(other, enemyInput, dt);
    for (let pass = 0; pass < 2; pass++) {
        if (other) collide(other, duel.rival, player, true);
        for (let i = 0; i < all.length; i++) {
            for (let j = i + 1; j < all.length; j++) collide(state, all[i], all[j]);
            if (!all[i].carried) keepInside(all[i]);
        }
    }
    if (duel) {
        finishRound(state);
        if (duel.result) {
            if (Object.hasOwn(SPECIALS, player.tool.kind)) clearSpecial(state);
            if (Object.hasOwn(SPECIALS, duel.rival.tool.kind)) clearSpecial(other);
        }
    } else state.bodies = bodies.filter((b) => b.hp > 0);
    return state;
}
