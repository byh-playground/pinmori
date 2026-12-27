// Standalone Worker authority: +local X follows the copper lane towards screen right.
import { DuelRound } from './duel.js';
import { SPECIALS } from './specials.js';
import { LabPhysicsSeat, AXIS, FALL_DAMAGE_PER_SPEED, GRAVITY, STEP, TOOLS } from './physics-seat.js';
export { COOLDOWN_MS, STEP, TOOLS } from './physics-seat.js';

const shapes = {
    player: { w: 113, h: 79, mass: 9, hp: 1 },
    heavy: { w: 145.21, h: 91.53, mass: 36, hp: 520 },
    wall: { w: 35, h: 35, mass: 0, hp: 88 },
    crate: { r: 22, mass: 1.4, hp: 36 },
    unit: { r: 17, mass: 1, hp: 85 },
};

class LabLayout {
    static actor(id, kind, x, y, type) {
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
            r: r ?? Math.hypot(w, h),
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

    static create(scenario = 'chain', weapon = 'hammer') {
        const player = LabLayout.actor(0, 'player', 540, 390);
        Object.assign(player, { boosting: false, jumpCooldown: 0, tool: LabPhysicsSeat.idleTool(null) });
        const bodies = [];
        const put = (kind, u, v, type) =>
            bodies.push(
                LabLayout.actor(
                    bodies.length + 1,
                    kind,
                    900 + (u - v) * Math.SQRT1_2,
                    750 + (u + v) * Math.SQRT1_2,
                    type,
                ),
            );
        let duel = null;
        if (scenario === 'duel') {
            const rival = LabLayout.actor(1, 'player', 1260, 1110);
            player.hp = player.maxHp = 500;
            Object.assign(rival, {
                kind: 'rival',
                hp: 500,
                maxHp: 500,
                heading: AXIS - Math.PI,
                boosting: false,
                jumpCooldown: 0,
                tool: LabPhysicsSeat.idleTool(Object.hasOwn(TOOLS, weapon) ? weapon : null),
            });
            bodies.push(rival);
            duel = new DuelRound(rival, weapon);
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
}

export class PhysicsLab extends LabPhysicsSeat {
    constructor(scenario = 'chain', weapon = 'hammer') {
        super(LabLayout.create(scenario, weapon));
    }

    queueInput(input, tool) {
        if (input.jump) this.jumpQueued = true;
        if (input.fire) this.fireQueued = tool;
    }
    stepQueued(input, tool) {
        this.step(
            {
                ...input,
                jump: this.jumpQueued,
                fire: !!this.fireQueued && this.fireQueued === tool,
            },
            STEP,
        );
        this.clearQueuedInput();
    }
    clearQueuedInput() {
        this.jumpQueued = false;
        this.fireQueued = null;
    }
    clearEvents() {
        this.events.length = 0;
    }

    step(input = {}, dt = STEP) {
        const state = this;
        const { player, bodies, stats, duel } = state;
        if (duel?.result) return state;
        state.time += dt;
        let other, enemyInput;
        if (duel) {
            if (!duel.advance(input, dt)) return state;
            other = new LabPhysicsSeat({
                ...state,
                player: duel.rival,
                bodies: [player],
                parts: duel.parts,
                stats: duel.stats,
            });
            enemyInput = duel.rivalInput(player, TOOLS);
            other.drive(enemyInput, dt);
        }
        if (state.time * 1000 > state.chainUntilMs) stats.chain = 0;
        this.drive(input, dt);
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
                    this.land();
                } else {
                    this.event('drop', b, impact / 850, 0, 0);
                    this.damage(b, impact * FALL_DAMAGE_PER_SPEED, 0, 0);
                }
            }
        }
        this.updateTool(input, dt);
        if (other) other.updateTool(enemyInput, dt);
        for (let pass = 0; pass < 2; pass++) {
            if (other) other.collide(duel.rival, player, true);
            for (let i = 0; i < all.length; i++) {
                for (let j = i + 1; j < all.length; j++) this.collide(all[i], all[j]);
                if (!all[i].carried) this.keepInside(all[i]);
            }
        }
        if (duel) {
            duel.finish(player);
            if (duel.result) {
                if (Object.hasOwn(SPECIALS, player.tool.kind)) this.clearSpecial();
                if (Object.hasOwn(SPECIALS, duel.rival.tool.kind)) other.clearSpecial();
            }
        } else state.bodies = bodies.filter((b) => b.hp > 0);
        return state;
    }
}
