// Paint exact collision outlines into the same projected/fogged floor batch.
const STYLE = {
    cut: ['#355364', '#b6e2c2', -40],
    ledge: ['#53776d', '#b5d6ad', 20],
    chip: ['#4b596c', '#b7bfa9', 32],
    memory: ['#416170', '#9bd6da', 32],
    socket: ['#715e3e', '#f4d18d', 44],
    capacitor: ['#545c79', '#b8cbff', 46],
    fin: ['#494e67', '#beafdc', 34],
    coil: ['#60505f', '#e1b68b', 30],
    bridge: ['#c69162', '#ffe0a1', 0],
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
// Flatten each bevel onto the board *after* projecting its height. This lets
// the same fog cell clip the rim, walls and floor without gaps at tile seams.
function terrainFaces(item, projection) {
    const { x, y, r, terrainKind } = item;
    const [color, trim, height] = STYLE[terrainKind];
    const faces = [];
    function bounds(points) {
        const xs = points.map(([u]) => u);
        const ys = points.map(([, v]) => v);
        return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
    function face(points, paint) {
        faces.push({ box: bounds(points), points, color: paint });
    }
    function ring(inset, z) {
        const plane = projection.projectInto(0, 0, z, {});
        const offset = projection.groundInto(plane.x, plane.y, {});
        const u = x + offset.x, v = y + offset.y;
        if (r) return Array.from({ length: CIRCLE_POINTS }, (_, i) => {
            const angle = i * Math.PI * 2 / CIRCLE_POINTS;
            return [u + Math.cos(angle) * (r - inset), v + Math.sin(angle) * (r - inset)];
        });
        const right = u + item.w - inset, bottom = v + item.h - inset;
        return [[u + inset, v + inset], [right, v + inset], [right, bottom], [u + inset, bottom]];
    }
    let outer = ring(0, 0);
    const box = bounds(outer);
    function band(inset, z, light, shade = light) {
        const inner = ring(inset, z);
        for (let i = 0; i < outer.length; i++) {
            const j = (i + 1) % outer.length;
            const [a, b] = outer[i], [c, d] = outer[j];
            face([outer[i], outer[j], inner[j], inner[i]], c - a > d - b ? light : shade);
        }
        outer = inner;
    }
    if (height < 0) {
        const depth = -height;
        // Exposed laminate, copper layer, sloping inner wall and foot shadow.
        const lip = depth / 5;
        const foot = lip * 2 + depth * 1.5;
        band(lip, 0, trim);
        band(lip * 2, height / 8, '#efbd78', '#c58a52');
        band(foot, height, '#78989b', '#507483');
        band(foot + lip, height, '#253e50');
    } else if (height > 0) {
        band(height, height, '#344251', '#202f40');
        band(height + 8, height, trim);
    } else {
        // Bridge ends open along X. Only the sides bordering the cuts have rails.
        const rail = 12;
        for (const v of [y, y + item.h - rail]) {
            face([[x, v], [x + item.w, v], [x + item.w, v + rail], [x, v + rail]], trim);
        }
        outer = [[x, y + rail], [x + item.w, y + rail],
            [x + item.w, y + item.h - rail], [x, y + item.h - rail]];
    }
    face(outer, color);
    return { box, faces };
}

export function makeTerrainPresentation(map, projection) {
    return [
        ...(map.terrainBridges ?? []),
        ...(map.terrainWalls ?? []),
        ...map.landmarks.filter((item) => item.terrainKind),
    ].map((item) => terrainFaces(item, projection));
}

export function terrainTile(parts, x, y, step, projectPolygon) {
    const visible = [];
    const outside = ([left, top, right, bottom]) =>
        right <= x || bottom <= y || left >= x + step || top >= y + step;
    for (const part of parts) {
        if (outside(part.box)) continue;
        for (const { box, points, color } of part.faces) {
            if (outside(box)) continue;
            const polygon = clip(points, x, y, step);
            if (polygon.length >= 3) visible.push({ color, face: projectPolygon(polygon) });
        }
    }
    return visible;
}
