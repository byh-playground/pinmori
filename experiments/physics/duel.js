export const ROUND_SECONDS = 75;

// The opponent issues steering and weapon commands like the player. It locks
// the attack heading before striking so a dodge during the tell can work.
export class DuelRound {
    constructor(rival, weapon) {
        const parts = { ram: weapon === 'ram', boost: true, saw: weapon === 'saw', vertical: weapon === 'vertical' };
        Object.assign(this, {
            rival,
            weapon,
            parts,
            clock: 0,
            started: false,
            result: null,
            next: 0,
            aim: null,
            go: 0,
            recover: 0,
            side: 1,
            stats: { chain: 0, best: 0, broken: 0, peak: 0, crates: 0, turn: 0 },
        });
    }

    advance(input, dt) {
        if (!this.started && !(input.x || input.y || input.fire || input.boost || input.jump)) return false;
        this.started = true;
        this.clock += dt;
        return true;
    }

    rivalInput(player, tools) {
        const d = this;
        const enemy = d.rival;
        const dx = player.x - enemy.x,
            dy = player.y - enemy.y;
        const range = Math.hypot(dx, dy) || 1;
        const nx = dx / range,
            ny = dy / range;
        const now = d.clock;
        const spec = tools[enemy.tool.kind];
        const aimed = Math.cos(enemy.heading) * nx + Math.sin(enemy.heading) * ny > 0.89;
        const reach = spec ? spec.x + (spec.r ?? spec.w) + 85 : 475;
        const sprint = !spec;
        const trigger = sprint ? 490 : Math.max(250, reach);
        const throttle = (x, y, scale = 1) => ({ x: x * scale, y: y * scale });
        if (enemy.carried || enemy.recoilMs > 0 || enemy.z > 0) {
            d.aim = null;
            d.go = 0;
            d.recover = 0;
            d.next = now + 0.22;
            return {};
        }
        if (d.aim) {
            if (now < d.aim.at) return throttle(d.aim.x, d.aim.y, 0.045);
            const dir = d.aim;
            d.aim = null;
            d.go = now + (sprint ? 0.64 : 0.31);
            d.attack = dir;
            d.recover = now + (spec ? Math.max(0.8, spec.duration) : 0.91);
            d.next = now + Math.max(spec?.interval ?? 0, 1.28) + 0.28;
            d.side = -d.side;
            return { x: dir.x, y: dir.y, fire: true, boost: sprint };
        }
        if (now < d.go) return { ...throttle(d.attack.x, d.attack.y, sprint ? 1 : 0.65), boost: sprint };
        if (now < d.recover) return {};
        if (now >= d.next && !enemy.tool.cooldown && range <= trigger && aimed && player.z < 55) {
            d.aim = { x: nx, y: ny, at: now + 0.42 };
            return {};
        }
        // Break contact to rebuild speed and circle before the next pass.
        if (now < d.next && range < trigger + 55)
            return throttle(-nx - ny * d.side * 0.5, -ny + nx * d.side * 0.5, 0.72);
        return throttle(nx, ny, range > trigger + 100 ? 0.88 : 0.52);
    }

    finish(player) {
        const d = this;
        const enemy = d.rival;
        if (player.hp > 0 && enemy.hp > 0 && d.clock < ROUND_SECONDS) return;
        d.result = player.hp === enemy.hp ? 'draw' : player.hp > enemy.hp ? 'win' : 'lose';
        d.aim = null;
    }
}
