import { project } from './art.js';
import { GiantStrikeGeometry } from './giant-strike.js';

// Paint only working surfaces. The center of a ball swing and a descending
// tool's shaft are not contacts; both deliberately remain empty.
export class GiantToolTell {
    #renderer;
    constructor(renderer) { this.#renderer = renderer; }

    draw(unit, action, pattern) {
        const elapsed = action.durationMs - action.remainingMs;
        const start = pattern.warningMs;
        if (elapsed > start + pattern.activeMs) return;
        const current = Math.min(1, elapsed / start);
        const end = GiantStrikeGeometry.sample(unit, action, start + pattern.activeMs);
        const color = current < 1 ? '#ffb75e' : '#fff5be';
        const w = 2.5 / this.#renderer.camera.zoom;
        const ctx = this.#renderer.ctx;
        const alpha = ctx.globalAlpha;
        ctx.globalAlpha = .78 + .22 * current;
        this.#sweep(unit, action, pattern, end, color, w);
        for (const part of end) this.#cap(part, color, w);
        ctx.globalAlpha = alpha;
    }
    #sweep(unit, action, pattern, end, color, w) {
        const start = pattern.warningMs;
        let prior = GiantStrikeGeometry.sample(unit, action, start);
        const n = pattern.id === 'wreck' ? 20 : 1;
        for (let j = 1; j <= n; j++) {
            const next = j === n ? end : GiantStrikeGeometry.sample(unit, action, start + j * pattern.activeMs / n);
            for (let i = 0; i < end.length; i++) this.#edge(prior[i], next[i], color, w);
            prior = next;
        }
    }
    #edge(a, b, color, w) {
        const r = this.#renderer;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 1) return;
        for (const side of [-1, 1]) {
            const x = side * (b.y - a.y) * b.radius / len, y = -side * (b.x - a.x) * b.radius / len;
            if (b.ax != null) {
                const p = GiantToolTell.endpoint(a, side), q = GiantToolTell.endpoint(b, side);
                r.line(p.x, p.y, q.x, q.y, color, w);
            } else {
                const p = project(a.x + x, a.y + y), q = project(b.x + x, b.y + y);
                r.line(p.x, p.y, q.x, q.y, '#552524', w * 2);
                r.line(p.x, p.y, q.x, q.y, color, w);
            }
        }
    }
    static endpoint(part, side) { return side > 0 ? project(part.ax, part.ay) : project(part.bx, part.by); }
    #cap(part, color, w) {
        const r = this.#renderer;
        if (part.ax != null) {
            const a = project(part.ax, part.ay), b = project(part.bx, part.by);
            r.line(a.x, a.y, b.x, b.y, color, w);
            r.ring(part.ax, part.ay, part.radius, color, w);
            r.ring(part.bx, part.by, part.radius, color, w);
        } else {
            r.ring(part.x, part.y, part.radius, '#663029', w * 2.2);
            r.ring(part.x, part.y, part.radius, color, w);
        }
    }
}
