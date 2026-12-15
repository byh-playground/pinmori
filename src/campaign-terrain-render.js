// Paint exact collision outlines into the same projected/fogged floor batch.
const STYLE = {
    cut: ['#182b37', '#7b98a3', -26],
    ledge: ['#53776d', '#b5d6ad', 20],
    chip: ['#4b596c', '#b7bfa9', 32],
    memory: ['#416170', '#9bd6da', 32],
    socket: ['#715e3e', '#f4d18d', 44],
    capacitor: ['#545c79', '#b8cbff', 46],
    fin: ['#494e67', '#beafdc', 34],
    coil: ['#60505f', '#e1b68b', 30],
    bridge: ['#936641', '#e3b37b', 0],
};
const CIRCLE_POINTS = 48;
function clipEdge(points, axis, limit, sign) {
    if (!points.length) return points;
    const out = [];
    let a = points.at(-1);
    for (const b of points) {
        const aIn = sign * (a[axis] - limit) >= 0, bIn = sign * (b[axis] - limit) >= 0;
        if (aIn !== bIn) {
            const f = (limit - a[axis]) / (b[axis] - a[axis]);
            const p = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
            p[axis] = limit;
            out.push(p);
        }
        if (bIn) out.push(b);
        a = b;
    }
    return out;
}

function clip(points, x, y, step) {
    return clipEdge(clipEdge(clipEdge(clipEdge(points, 0, x, 1), 0, x + step, -1), 1, y, 1), 1, y + step, -1);
}
function part(item) {
    const { x, y, r, terrainKind } = item;
    const box = r ? [x - r, y - r, x + r, y + r] : [x, y, x + item.w, y + item.h];
    const [l, t, right, bottom] = box;
    const outline = r ? Array.from({ length: CIRCLE_POINTS }, (_, i) => {
        const angle = i * Math.PI * 2 / CIRCLE_POINTS;
        return [x + Math.cos(angle) * r, y + Math.sin(angle) * r];
    }) : [[l, t], [right, t], [right, bottom], [l, bottom]];
    return { box, outline, style: STYLE[terrainKind], id: terrainKind };
}
export function makeTerrainPresentation(map) {
    return [
        ...(map.terrainBridges ?? []),
        ...(map.terrainWalls ?? []),
        ...map.landmarks.filter((item) => item.terrainKind),
    ].map(part);
}

const projectFan = (points, project) => project(points).map(({ x, y }) => [x, y]);

function outlineOnTile(part, x, y, step, project) {
    const { outline, style, id } = part;
    const [, trim, height] = style;
    const result = [];
    for (let i = 0; i < outline.length; i++) {
        const a = outline[i], b = outline[(i + 1) % outline.length];
        if (Math.max(a[0], b[0]) < x || Math.min(a[0], b[0]) >= x + step ||
            Math.max(a[1], b[1]) < y || Math.min(a[1], b[1]) >= y + step) continue;
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const f = [0, 1];
        for (const [axis, delta, min] of [[0, dx, x], [1, dy, y]]) {
            if (Math.abs(delta) < 1e-6) continue;
            const ends = [(min - a[axis]) / delta, (min + step - a[axis]) / delta].sort((m, n) => m - n);
            f[0] = Math.max(f[0], ends[0]);
            f[1] = Math.min(f[1], ends[1]);
        }
        if (f[1] <= f[0]) continue;
        const p = f.map((time) => [a[0] + dx * time, a[1] + dy * time]);
        const line = project(p.map(([u, v]) => [u, v, Math.max(0, height)]));
        const face = height > 0 && (dx < 0 || dy > 0)
            ? projectFan([[...p[0], 0], [...p[1], 0], [...p[1], height], [...p[0], height]], project) : null;
        result.push({ line, face, trim, thickness: id === 'bridge' ? 3 : 4 });
    }
    return result;
}

export function terrainTile(parts, x, y, step, project) {
    const visible = [];
    for (const part of parts) {
        const [left, top, right, bottom] = part.box;
        if (right <= x || bottom <= y || left >= x + step || top >= y + step) continue;
        const points = clip(part.outline, x, y, step);
        if (points.length < 3) continue;
        const [color, , height] = part.style;
        visible.push({
            color,
            face: projectFan(points.map(([a, b]) => [a, b, Math.max(0, height)]), project),
            edges: outlineOnTile(part, x, y, step, project),
        });
    }
    return visible;
}
