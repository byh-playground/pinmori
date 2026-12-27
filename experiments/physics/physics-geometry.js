export class LabGeometry {
    static clamp(x, a, b) {
        return Math.max(a, Math.min(b, x));
    }
    static speed(body) {
        return Math.hypot(body.vx, body.vy);
    }
    static height(b) {
        return b.kind === 'heavy' ? 62 : b.kind === 'wall' ? 36 : b.tool ? 40 : 26;
    }

    static box(body, u = 0, w = body.w, h = body.h) {
        const c = Math.cos(body.heading),
            s = Math.sin(body.heading);
        return { x: body.x + c * u, y: body.y + s * u, w, h, c, s };
    }

    static extent(b, x, y) {
        return b.w * Math.abs(x * b.c + y * b.s) + b.h * Math.abs(y * b.c - x * b.s);
    }

    // Separating axes, world-space contact point and off-centre impulse normal.
    static boxes(a, b) {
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
            const d = LabGeometry.extent(a, x, y) + LabGeometry.extent(b, x, y) - Math.abs(dot);
            if (d <= 0) return null;
            if (d < depth) {
                depth = d;
                nx = dot < 0 ? -x : x;
                ny = dot < 0 ? -y : y;
            }
        }
        const along = LabGeometry.extent(a, nx, ny) - depth / 2;
        const t = dy * nx - dx * ny;
        const ea = LabGeometry.extent(a, -ny, nx),
            eb = LabGeometry.extent(b, -ny, nx);
        const cross = (Math.max(-ea, t - eb) + Math.min(ea, t + eb)) / 2;
        return { nx, ny, depth, x: a.x + nx * along - ny * cross, y: a.y + ny * along + nx * cross };
    }

    static boxCircle(a, b) {
        const dx = b.x - a.x,
            dy = b.y - a.y;
        const u = dx * a.c + dy * a.s,
            v = dy * a.c - dx * a.s;
        let x = u - LabGeometry.clamp(u, -a.w, a.w),
            y = v - LabGeometry.clamp(v, -a.h, a.h);
        const d = Math.hypot(x, y);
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

    static contact(a, b) {
        if (a.w) return b.w ? LabGeometry.boxes(a, b) : LabGeometry.boxCircle(a, b);
        if (b.w) {
            const hit = LabGeometry.boxCircle(b, a);
            if (hit) {
                hit.nx *= -1;
                hit.ny *= -1;
            }
            return hit;
        }
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        if (d >= a.r + b.r) return null;
        const nx = d ? (b.x - a.x) / d : 1,
            ny = d ? (b.y - a.y) / d : 0;
        return { nx, ny, depth: a.r + b.r - d, x: a.x + nx * a.r, y: a.y + ny * a.r };
    }
}
