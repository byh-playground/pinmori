// Local +X points out of the deck. Angles are radians and durations are seconds.
// w and h are half-extents of the aiming area. A swept bar uses a narrower
// rotating contact box inside its displayed radius.
export const SPECIALS = {
    wire: { x: 335, w: 225, h: 27, duration: 1.35, hit: 0.1, interval: 1.75 },
    drum: { x: 160, w: 38, h: 90, duration: 1.2, interval: 1.7 },
    lifter: { x: 185, w: 80, h: 70, duration: 0.76, hit: 0.25, interval: 0.52 },
    armor: { x: 125, w: 16, h: 85, duration: 1.25, interval: 1.95 },
    bar: { x: 165, r: 115, duration: 1.35, interval: 1.95 },
    arm: { x: 250, w: 150, h: 138, duration: 0.92, hit: 0.43, interval: 1.25 },
};

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const driven = (b) => b.kind === 'player' || b.kind === 'rival';
const BAR_TURNS = 3;
const BAR_START = Math.PI / 2;
const ARM_REACH = 400;
const FORK_LIFT = 88;

function release(state) {
    const { player: p, bodies } = state;
    const t = p.tool;
    const b = bodies.find((item) => item.id === t.held);
    t.held = null;
    if (!b || b.liftedBy !== p.id) return;
    delete b.liftedBy;
    b.carried = false;
    b.vx = p.vx;
    b.vy = p.vy;
    b.vz = 0;
}

export function clearSpecial(state) {
    const t = state.player.tool;
    if (t?.kind === 'lifter') release(state);
    if (t && SPECIALS[t.kind]) {
        t.anchor = null;
        t.started = null;
        t.phase = 0;
        t.lift = 0;
        t.held = null;
        t.ready = false;
        t.targets = [];
    }
}

// Only return damage to a living attacker in front of the shield. Landing
// damage has no incoming direction. Direct subtraction cannot recurse if
// both villages activate their armor at the same time.
export function reflect(state, victim, amount, nx, ny) {
    const attacker = state.player;
    const t = victim.tool;
    if (
        t?.kind !== 'armor' ||
        t.started == null ||
        victim.carried ||
        victim.hp <= 0 ||
        !state.duel ||
        attacker === victim ||
        !attacker.hp ||
        !(amount > 0) ||
        (!nx && !ny)
    )
        return false;
    const d = distance(attacker, victim);
    if (!d) return false;
    const x = (attacker.x - victim.x) / d;
    const y = (attacker.y - victim.y) / d;
    if (x * Math.cos(victim.heading) + y * Math.sin(victim.heading) < 0.5) return false;
    const closing = Math.max(0, -attacker.vx * x - attacker.vy * y);
    const force = closing + Math.min(530, 170 + amount * 3);
    attacker.vx += x * force;
    attacker.vy += y * force;
    attacker.recoilMs = Math.max(attacker.recoilMs ?? 0, 165);
    attacker.hp = Math.max(0, attacker.hp - amount);
    attacker.hitMs = 95;
    t.flash = 0.16;
    return true;
}

function shape(b, api) {
    return b.w ? api.box(b) : b;
}

function candidates(state, spec, head, api) {
    const { player: p, bodies } = state;
    const kind = p.tool.kind;
    const area = spec.r ? { x: head.x, y: head.y, r: spec.r } : head;
    const result = [];
    for (const b of bodies) {
        if (!b.hp || b.carried || p.z > b.z + api.height(b) || b.z > p.z + 40) continue;
        if (kind === 'lifter' && (!b.inv || b.tool?.held != null)) continue;
        const hit = api.contact(area, shape(b, api));
        if (!hit) continue;
        if (kind === 'arm' && distance(p, b) > ARM_REACH + b.r) continue;
        result.push({ b, hit, gap: distance(p, b) - b.r });
    }
    result.sort((a, b) => a.gap - b.gap || a.b.id - b.b.id);
    if (['wire', 'lifter', 'arm'].includes(kind) && result.length > 1) result.length = 1;
    return result;
}

function strike(state, api, b, kind, amount, nx, ny, at = b) {
    api.chain(state, state.player, b);
    api.event(state, kind, b, Math.min(1, amount / 100), nx, ny, at.x, at.y);
    api.damage(state, b, amount, nx, ny);
}

function tow(state, api, targets, head, dt) {
    const p = state.player,
        t = p.tool;
    if (!t.struck && t.phase >= SPECIALS.wire.hit) {
        t.struck = true;
        const pick = targets[0];
        if (!pick) return;
        t.link = pick.b.id;
        strike(state, api, pick.b, 'grip', 24, head.c, head.s, pick.hit);
    }
    if (t.link == null) return;
    const b = state.bodies.find((item) => item.id === t.link);
    if (!b?.hp || b.carried || distance(p, b) > 760) {
        t.link = t.anchor = null;
        return;
    }
    const fairlead = api.box(p, 110);
    const d = distance(fairlead, b);
    const x = (b.x - fairlead.x) / (d || 1),
        y = (b.y - fairlead.y) / (d || 1);
    t.anchor = { x: b.x, y: b.y, z: b.z + api.height(b) / 2 };
    // A slack cable exerts no force. A wall has zero inverse mass and
    // therefore pulls the village to it. A loose crate moves the other way.
    const slack = d - (b.r + 15);
    if (slack <= 0) return;
    const separating = (b.vx - p.vx) * x + (b.vy - p.vy) * y;
    const tension = clamp(slack * 104 + separating * 18, 0, 19500);
    const impulse = Math.min(tension * dt, Math.max(0, (separating + 640) / (p.inv + b.inv)));
    p.vx += x * impulse * p.inv;
    p.vy += y * impulse * p.inv;
    b.vx -= x * impulse * b.inv;
    b.vy -= y * impulse * b.inv;
    if (b.inv && impulse > 0) b.recoilMs = Math.max(b.recoilMs ?? 0, 55);
}

function hoist(state, api, head, targets, input) {
    const { player: p, time } = state;
    const t = p.tool,
        spec = SPECIALS.lifter;
    if (!t.struck && t.phase >= spec.hit) {
        t.struck = true;
        const b = targets[0]?.b;
        if (!b || p.carried || b.carried || b.tool?.held != null) return;
        t.held = b.id;
        t.lowerAt = time + (driven(b) ? 1.05 : 2);
        b.carried = true;
        b.liftedBy = p.id;
        b.vx = b.vy = b.vz = b.spin = 0;
        api.event(state, 'grip', b, 0.5, head.c, head.s);
    }
    if (t.held == null) return;
    const b = state.bodies.find((item) => item.id === t.held);
    if (!b?.hp || b.liftedBy !== p.id || !p.hp || p.carried) {
        clearSpecial(state);
        return;
    }
    if (t.lowering == null && ((input.fire && !t.cooldown) || time >= t.lowerAt)) t.lowering = time;
    const lowering = t.lowering != null;
    t.lift = lowering ? Math.max(0, 1 - (time - t.lowering) / 0.31) : clamp((t.phase - spec.hit) / 0.4, 0, 1);
    t.ready = !lowering && !t.cooldown;
    const fork = api.box(p, b.w ? p.w + b.w + 6 : spec.x);
    b.x = fork.x;
    b.y = fork.y;
    b.z = p.z + t.lift * FORK_LIFT;
    api.keepInside(b);
    if (lowering && t.lift === 0) {
        release(state);
        t.cooldown = 0.75;
        t.started = null;
        t.phase = 0;
        t.ready = false;
        b.recoilMs = 260;
        b.vx += head.c * 225;
        b.vy += head.s * 225;
        strike(state, api, b, 'drop', 95, head.c, head.s);
    }
}

function drum(state, api, targets, head) {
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
        strike(state, api, b, 'cut', 25, head.c, head.s, hit);
    }
}

function sweep(state, api, targets, head) {
    const { player: p, time } = state;
    const t = p.tool;
    t.angle = BAR_START + Math.PI * 2 * BAR_TURNS * t.phase;
    const blade = api.box({ ...head, heading: p.heading + t.angle }, 0, SPECIALS.bar.r, 14);
    for (const { b } of targets) {
        if ((t.hits[b.id] ?? 0) > time) continue;
        const hit = api.contact(blade, shape(b, api));
        if (!hit) continue;
        const along = (hit.x - head.x) * blade.c + (hit.y - head.y) * blade.s;
        const sign = along >= 0 ? 1 : -1;
        const nx = -sign * blade.s,
            ny = sign * blade.c;
        const leverage = clamp(Math.abs(along) / blade.w, 0, 1);
        const kick = (280 + 620 * leverage) * Math.sqrt(b.inv);
        b.vx += kick * nx;
        b.vy += kick * ny;
        b.spin += clamp(((hit.x - b.x) * ny - (hit.y - b.y) * nx) * kick * b.inertiaInv * b.mass, -3, 3);
        p.spin -= leverage * 0.48;
        t.hits[b.id] = time + SPECIALS.bar.duration / (BAR_TURNS * 2);
        strike(state, api, b, 'hit', 30 + leverage * 63, nx, ny, hit);
    }
}

// Lock the strike when the button is pressed. A target can dodge during the
// wind-up. Reach is measured again from the moving shoulder at impact.
function punch(state, api, head) {
    const { player: p, bodies } = state;
    const t = p.tool;
    const shoulder = api.box(p, 95);
    const d = distance(t.aim, shoulder);
    const scale = Math.min(1, (ARM_REACH - 95) / (d || 1));
    const anchor = {
        x: shoulder.x + (t.aim.x - shoulder.x) * scale,
        y: shoulder.y + (t.aim.y - shoulder.y) * scale,
        z: t.aim.z,
    };
    t.anchor = anchor;
    if (t.struck || t.phase < SPECIALS.arm.hit) return;
    t.struck = true;
    const b = bodies.find((item) => item.id === t.lock);
    if (!b?.hp || b.carried || Math.abs(p.z - b.z) > 40 || !api.contact({ ...anchor, r: 33 }, shape(b, api)))
        return;
    const gap = distance(p, b) || 1;
    const nx = (b.x - p.x) / gap,
        ny = (b.y - p.y) / gap;
    const impulse = 670 * Math.sqrt(b.inv);
    b.vx += nx * impulse;
    b.vy += ny * impulse;
    p.vx -= head.c * 65;
    p.vy -= head.s * 65;
    strike(state, api, b, 'hit', 120, nx, ny, anchor);
}

function shield(state, api, targets, head) {
    const t = state.player.tool;
    for (const { b, hit } of targets) {
        if (t.hits[b.id]) continue;
        t.hits[b.id] = true;
        const incoming = Math.max(0, -b.vx * head.c - b.vy * head.s);
        const push = (440 + incoming) * Math.sqrt(b.inv);
        b.vx += head.c * push;
        b.vy += head.s * push;
        if (incoming > 0) t.flash = 0.16;
        strike(state, api, b, 'hit', 25 + Math.min(80, incoming * 0.15), head.c, head.s, hit);
    }
}

export function updateSpecial(state, input, dt, api) {
    const { player: p, time } = state;
    const t = p.tool;
    const spec = SPECIALS[t.kind];
    const head = api.box(p, spec.x, spec.w, spec.h);
    const targets = candidates(state, spec, head, api);
    t.targets = targets.map(({ b }) => b.id);
    t.cooldown = Math.max(0, t.cooldown - dt);
    t.flash = Math.max(0, (t.flash ?? 0) - dt);
    t.ready = !t.cooldown && (t.held != null || (t.started == null && !!targets.length));
    if (input.fire && !t.cooldown && t.started == null) {
        t.started = time;
        t.cooldown = spec.interval;
        t.ready = false;
        t.struck = false;
        t.lowering = null;
        t.hits = {};
        if (t.kind === 'arm') {
            const target = targets[0]?.b;
            t.lock = target?.id;
            t.aim = target
                ? { x: target.x, y: target.y, z: target.z + api.height(target) / 2 }
                : {
                      x: p.x + head.c * ARM_REACH,
                      y: p.y + head.s * ARM_REACH,
                      z: 0,
                  };
        }
        api.event(state, 'arm', p, 0.5, head.c, head.s);
    }
    if (t.started == null) {
        if (t.kind === 'bar') t.angle = BAR_START;
        return;
    }
    t.phase = Math.min(1, (time - t.started) / spec.duration);
    if (t.phase >= 1 && t.held == null) {
        t.started = null;
        t.phase = 0;
        t.link = t.anchor = null;
        if (t.kind === 'bar') t.angle = BAR_START;
        return;
    }
    switch (t.kind) {
        case 'wire':
            tow(state, api, targets, head, dt);
            break;
        case 'drum':
            drum(state, api, targets, head);
            break;
        case 'lifter':
            hoist(state, api, head, targets, input);
            break;
        case 'armor':
            shield(state, api, targets, head);
            break;
        case 'bar':
            sweep(state, api, targets, head);
            break;
        case 'arm':
            punch(state, api, head);
            break;
    }
}
