import { project, PITCH_SIN, YAW_COS, YAW_SIN } from './art.js';
import { unitBodyScale } from './campaign-encounters.js';

const TAU = 2 * Math.PI;
const yaw = Math.atan2(YAW_SIN, YAW_COS);
const colors = {
    spring: '#ffd053',
    magnet: '#58dfff',
    strobe: '#b1ff64',
    gust: '#b4f7ff',
    coil: '#ffae4d',
    salvo: '#ff7357',
    sting: '#ffcd4d',
};

export class GiantFieldArt {
    #renderer;
    constructor(renderer) {
        this.#renderer = renderer;
    }
    // The whole slice is active on the release tick. A travelling glint inside
    // this boundary is only a motion cue and never delays the visible hit.
    static #footprint(r, point, area, opacity, impact) {
        const { ctx } = r;
        const { shape, radius, width, angle, halfAngle, id } = area;
        ctx.save();
        ctx.translate(point.x, point.y);
        ctx.scale(1, PITCH_SIN);
        ctx.rotate(angle - yaw);
        ctx.beginPath();
        if (shape === 'line') {
            ctx.moveTo(0, -width);
            ctx.lineTo(radius, -width);
            ctx.arc(radius, 0, width, -Math.PI / 2, Math.PI / 2);
            ctx.lineTo(0, width);
            ctx.arc(0, 0, width, Math.PI / 2, Math.PI * 1.5);
        } else if (shape === 'fan') {
            ctx.moveTo(0, 0);
            ctx.arc(0, 0, radius, -halfAngle, halfAngle);
        } else {
            ctx.arc(0, 0, radius, 0, TAU);
        }
        ctx.closePath();
        ctx.globalAlpha = opacity * (impact ? 0.31 : 0.075);
        ctx.fillStyle = colors[id];
        ctx.fill();
        if (impact) {
            ctx.globalAlpha = opacity;
            ctx.strokeStyle = colors[id];
            ctx.lineWidth = 4 / r.camera.zoom;
            ctx.stroke();
            ctx.strokeStyle = '#fff9d8';
            ctx.lineWidth = 1.5 / r.camera.zoom;
            ctx.stroke();
        }
        ctx.restore();
    }

    static #polar(area, angle, ratio) {
        const d = area.radius * ratio;
        return project(area.x + Math.cos(angle) * d, area.y + Math.sin(angle) * d);
    }

    // Arrowheads converge along a spiral for the coil and straight radii
    // for the magnet. Their direction is readable even with motion reduced.
    static #attract(r, area, phase) {
        const twist = area.id === 'coil' ? 1.4 : 0;
        for (let i = 0; i < 8; i++) {
            const t = r.reducedMotion ? 0.45 : (phase + (i % 2) * 0.5) % 1;
            const a = (i * TAU) / 8 + t * twist;
            const d = 0.85 - 0.55 * t;
            const tip = GiantFieldArt.#polar(area, a, d);
            const tail = GiantFieldArt.#polar(area, a - 0.21 * twist, d + 0.1);
            const angle = Math.atan2(tip.y - tail.y, tip.x - tail.x);
            const u = Math.cos(angle),
                v = Math.sin(angle);
            const k = 7 / r.camera.zoom;
            r.line(tail.x, tail.y, tip.x, tip.y, colors[area.id], 2.4 / r.camera.zoom);
            r.painter.tri(
                tip.x + u * k,
                tip.y + v * k,
                tip.x - (u + v) * k * 0.68,
                tip.y - (v - u) * k * 0.68,
                tip.x - (u - v) * k * 0.68,
                tip.y - (v + u) * k * 0.68,
                '#fffbc7',
            );
        }
    }

    static #launch(r, unit, area, progress) {
        // Start at the elevated rocket rack. The flight lands on the locked
        // ground mark exactly when the countdown expires, including at 2×.
        const t = Math.max(0, (progress - 0.22) / 0.78);
        const height = (unit.z || 0) + 38 * unitBodyScale(unit.level ?? 1, true);
        const path = (f) =>
            project(
                unit.x + (area.x - unit.x) * f,
                unit.y + (area.y - unit.y) * f,
                height * (1 - f) + 420 * f * (1 - f),
            );
        const nose = path(t);
        const tail = path(Math.max(0, t - 0.05));
        if (!t) {
            if (!r.reducedMotion) r.fxGlow('dangerGlow', nose.x, nose.y, 25, progress * 3);
            return;
        }
        const angle = Math.atan2(nose.y - tail.y, nose.x - tail.x);
        const x = Math.cos(angle),
            y = Math.sin(angle);
        const rearX = nose.x - x * 21,
            rearY = nose.y - y * 21;
        if (!r.reducedMotion) r.fxStreak(rearX, rearY, angle, 35, 5, '#ff8032', '#fff49d', 'glow');
        r.line(rearX, rearY, nose.x, nose.y, '#3a2540', 12);
        r.line(rearX, rearY, nose.x, nose.y, '#fff3dc', 8);
        r.painter.tri(
            nose.x + x * 7,
            nose.y + y * 7,
            nose.x - x * 5 + y * 6,
            nose.y - y * 5 - x * 6,
            nose.x - x * 5 - y * 6,
            nose.y - y * 5 + x * 6,
            '#ff533e',
        );
    }

    tell(unit, area, progress) {
        const r = this.#renderer;
        const point = project(area.x, area.y);
        const { ctx } = r;
        ctx.save();
        GiantFieldArt.#footprint(r, point, area, progress, false);
        if (area.shape === 'burst') r.drawBossBurstWarning(point, area.radius, progress);
        else r.drawBossArea(point, area, progress, false);
        if (area.id === 'salvo') GiantFieldArt.#launch(r, unit, area, progress);
        if (area.id === 'coil' || area.id === 'magnet') {
            ctx.globalAlpha = 0.75;
            GiantFieldArt.#attract(r, area, progress);
        }
        ctx.restore();
    }

    strike(effect, progress, point, pattern) {
        const r = this.#renderer;
        const { ctx } = r;
        const { x, y, radius, dir = 0, patternId: id } = effect;
        const area = { ...pattern, id, x, y, radius, angle: dir };
        const phase = r.reducedMotion ? 0 : progress;
        const width = 1 / r.camera.zoom;
        ctx.save();
        GiantFieldArt.#footprint(r, point, area, 1 - progress, true);
        ctx.globalAlpha = 1 - progress;
        if (id === 'magnet' || id === 'coil') {
            GiantFieldArt.#attract(r, area, phase);
            r.ring(x, y, radius * (0.86 - 0.7 * phase), colors[id], 4 * width);
        } else if (id === 'gust') {
            for (let i = -3; i <= 3; i++) {
                const angle = dir + i * area.halfAngle * 0.29;
                const a = GiantFieldArt.#polar(area, angle, 0.1 + phase * 0.64);
                const b = GiantFieldArt.#polar(area, angle, 1);
                r.line(a.x, a.y, b.x, b.y, '#39ceff', 5 * width);
                r.line(a.x, a.y, b.x, b.y, '#efffff', 1.7 * width);
            }
        } else if (id === 'sting') {
            const end = GiantFieldArt.#polar(area, dir, 1);
            r.line(point.x, point.y, end.x, end.y, '#ff7125', 12 * width);
            r.line(point.x, point.y, end.x, end.y, '#fffdb0', 5 * width);
            r.fxFlash('glow', end.x, end.y, 22 * width, '#ffffe1');
        } else if (id === 'strobe') {
            for (let i = 0; i < 8; i++) {
                let from = point;
                for (let j = 1; j <= 5; j++) {
                    const offset = j === 5 ? 0 : Math.sin(j * 4.3 + i + phase * 4) * 0.14;
                    const to = GiantFieldArt.#polar(area, (i * TAU) / 8 + offset, j / 5);
                    r.line(from.x, from.y, to.x, to.y, '#54d970', 5 * width);
                    r.line(from.x, from.y, to.x, to.y, '#fdffd9', 1.8 * width);
                    from = to;
                }
            }
        } else {
            const tint = colors[id];
            r.ring(x, y, radius * (0.54 + 0.42 * phase), tint, 6 * width);
            r.fxFlash(id === 'salvo' ? 'dangerGlow' : 'glow', point.x, point.y, radius * 0.57, '#fffbd4');
            for (let i = 0; i < 10; i++) {
                const a = GiantFieldArt.#polar(area, (i * TAU) / 10, 0.26 + 0.56 * phase);
                const b = GiantFieldArt.#polar(area, (i * TAU) / 10, 0.95);
                r.line(a.x, a.y, b.x, b.y, tint, 2.5 * width);
            }
        }
        ctx.restore();
    }
}
