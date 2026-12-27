// Paint exact collision outlines into the same projected/fogged floor batch.
const STYLE = {
    cut: ['#243b50', '#c0efbb', -40],
    ledge: ['#39776a', '#aee6ae', 20],
    chip: ['#36435e', '#c3ccda', 32],
    memory: ['#254961', '#76cfde', 32],
    socket: ['#334059', '#ffe292', 44],
    capacitor: ['#788cae', '#e7f1ff', 46],
    fin: ['#414b6d', '#b0bfdc', 34],
    coil: ['#7a494b', '#fcbf7a', 30],
    bridge: ['#d9954e', '#ffe39a', 0],
};
const CIRCLE_POINTS = 48;
class TerrainGeometry {
    static clipEdge(points, axis, limit, sign) {
        if (!points.length) return points;
        const out = [];
        let a = points.at(-1);
        for (const b of points) {
            const aIn = sign * (a[axis] - limit) >= 0,
                bIn = sign * (b[axis] - limit) >= 0;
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

    static clip(points, x, y, step) {
        return TerrainGeometry.clipEdge(
            TerrainGeometry.clipEdge(
                TerrainGeometry.clipEdge(TerrainGeometry.clipEdge(points, 0, x, 1), 0, x + step, -1),
                1,
                y,
                1,
            ),
            1,
            y + step,
            -1,
        );
    }
    // All lighting and surface geometry is prepared once when the board changes.
    // A fixed key light falls from screen upper left across the projected edges.
    static mixColor(dark, light, amount) {
        const a = parseInt(dark.slice(1), 16),
            b = parseInt(light.slice(1), 16);
        let result = 0;
        for (const shift of [16, 8, 0]) {
            const lo = (a >> shift) & 255,
                hi = (b >> shift) & 255;
            result |= Math.round(lo + (hi - lo) * amount) << shift;
        }
        return '#' + result.toString(16).padStart(6, '0');
    }

    // Cut the reflection into non-overlapping strips. Shearing into the brush axis
    // works for both a round aluminium lid and a rectangular moulded surface.
    static brushedFace(points, base, strength, face) {
        const slant = 0.25;
        const plane = points.map(([x, y]) => [x + slant * y, y]);
        const us = plane.map(([u]) => u);
        const start = Math.min(...us),
            width = Math.max(...us) - start;
        const lobes = [0.08, 0.25, 0.62, 1, 0.68, 0.4, 0.23, 0.1, 0, 0];
        const cycles = Math.max(1, Math.round(width / 2000));
        const count = lobes.length * cycles;
        const colors = lobes.map((v) => TerrainGeometry.mixColor(base, '#fff6e6', v * strength));
        for (let i = 0; i < count; i++) {
            const a = start + (width * i) / count;
            const b = start + (width * (i + 1)) / count;
            const band = TerrainGeometry.clipEdge(TerrainGeometry.clipEdge(plane, 0, a, 1), 0, b, -1);
            face(
                band.map(([u, y]) => [u - slant * y, y]),
                colors[i % colors.length],
            );
        }
    }

    // Work in the projected top face, before fog clipping. Repetition is anchored
    // to the whole component so a cell boundary never starts a new pin or groove.
    static surfaceDetails(kind, box, rect) {
        if (kind === 'bridge') TerrainGeometry.#bridgeDetails(box, rect);
        else if (kind === 'memory' || kind === 'chip') TerrainGeometry.#pinDetails(box, rect);
        else if (kind === 'socket') TerrainGeometry.#socketDetails(box, rect);
        else if (kind === 'fin' || kind === 'coil') TerrainGeometry.#finDetails(kind, box, rect);
    }
    static #bridgeDetails([left, top, right, bottom], rect) {
        const pitch = 160;
        const pad = pitch / 4;
        const count = Math.round((right - left) / pitch);
        const width = (right - left) / count;
        for (let i = 0; i < count; i++) {
            const x = left + width * i;
            if (i > 0) {
                rect(x - 4, top, x, bottom, '#93543b');
                rect(x, top, x + 4, bottom, '#ffe4a4');
            }
            // Stagger the panel joints so no seam spans the crossing.
            const start = top + pad + (i % 2) * pitch * 2;
            for (let y = start; y + pad < bottom; y += pitch * 4) {
                rect(x + 4, y, x + width - 4, y + 4, '#a9663e');
                for (const u of [x + 20, x + width - 32]) {
                    rect(u, y + 16, u + 12, y + 28, '#824d3d');
                    rect(u + 2, y + 17, u + 10, y + 24, '#ffdc8d');
                }
            }
        }
    }

    static #pinDetails([left, top, right, bottom], rect) {
        const pitch = 160;
        const pin = Math.min(pitch, (right - left) / 3, (bottom - top) / 3);
        const gap = pin / 4;
        for (let y = top + gap; y + gap < bottom; y += pin) {
            for (const x of [left + gap, right - gap - pin]) {
                rect(x, y, x + pin, y + pin * 0.2, '#182942');
                rect(x, y, x + pin, y + pin * 0.13, '#e8ac52');
                rect(x, y, x + pin, y + pin * 0.05, '#fff4bd');
                rect(x + pin * 0.25, y, x + pin * 0.4, y + pin * 0.13, '#ffdf81');
            }
        }
    }

    static #socketDetails([left, top, right, bottom], rect) {
        const pitch = 160;
        const pad = pitch / 4;
        for (const y of [top + pad, bottom - pad * 2]) {
            for (let x = left + pad; x + pad < right; x += pitch) {
                rect(x, y, x + pad, y + pad, '#ab6026');
                rect(x + 2, y + 2, x + pad - 2, y + pad - 8, '#ffca53');
                rect(x + 2, y + 2, x + pad - 2, y + 10, '#fff2c4');
            }
        }
    }

    static #finDetails(kind, [left, top, right, bottom], rect) {
        const pitch = 160;
        const pad = pitch / 4;
        const copper = kind === 'coil';
        const highlight = copper ? '#ffd68a' : '#b8c8e5';
        const bevel = copper ? '#cb7440' : '#697da7';
        for (let y = top + pad; y + pad < bottom; y += pitch / 2) {
            rect(left + pad, y, right - pad, y + 16, '#1a233b');
            rect(left + pad, y + 16, right - pad, y + 20, highlight);
            rect(left + pad, y + 20, right - pad, y + 32, bevel);
        }
    }
}

// Flatten each bevel onto the board *after* projecting its height. This lets
// the same fog cell clip the rim, walls and floor without gaps at tile seams.
// Each authored component has one temporary face/edge builder.
class TerrainFaceBuilder {
    #item;
    #projection;
    #height;
    #faces = [];
    #outer;
    constructor(item, projection) {
        this.#item = item;
        this.#projection = projection;
        this.#height = STYLE[item.terrainKind][2];
    }
    static bounds(points) {
        const xs = points.map(([u]) => u);
        const ys = points.map(([, v]) => v);
        return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
    #face(points, paint) {
        this.#faces.push({ box: TerrainFaceBuilder.bounds(points), points, color: paint });
    }
    #rect(l, t, right, bottom, paint) {
        this.#face(
            [
                [l, t],
                [right, t],
                [right, bottom],
                [l, bottom],
            ],
            paint,
        );
    }
    #ring(inset, z) {
        const { x, y, r } = this.#item;
        const item = this.#item,
            projection = this.#projection;
        const plane = projection.projectInto(0, 0, z, {});
        const offset = projection.groundInto(plane.x, plane.y, {});
        const u = x + offset.x,
            v = y + offset.y;
        if (r)
            return Array.from({ length: CIRCLE_POINTS }, (_, i) => {
                const angle = (i * Math.PI * 2) / CIRCLE_POINTS;
                return [u + Math.cos(angle) * (r - inset), v + Math.sin(angle) * (r - inset)];
            });
        const right = u + item.w - inset,
            bottom = v + item.h - inset;
        return [
            [u + inset, v + inset],
            [right, v + inset],
            [right, bottom],
            [u + inset, bottom],
        ];
    }
    #band(inset, z, light, shade = light) {
        const inner = this.#ring(inset, z);
        for (let i = 0; i < this.#outer.length; i++) {
            const j = (i + 1) % this.#outer.length;
            const [a, b] = this.#outer[i],
                [c, d] = this.#outer[j];
            const dx = c - a,
                dy = d - b;
            const key = (dx - dy * 0.55) / (Math.hypot(dx, dy) * Math.hypot(1, 0.55));
            const amount = (1 + (this.#height < 0 ? -key : key)) / 2;
            this.#face(
                [this.#outer[i], this.#outer[j], inner[j], inner[i]],
                TerrainGeometry.mixColor(shade, light, amount),
            );
        }
        this.#outer = inner;
    }
    #baseShape(item, height, trim, color, face) {
        const { x, y, r } = item;
        if (height < 0) {
            const depth = -height;
            // Exposed laminate, copper layer, sloping inner wall and foot shadow.
            const lip = depth / 5;
            const foot = lip * 2 + depth * 1.5;
            this.#band(lip, 0, trim, '#5faa94');
            this.#band(lip * 2, height / 8, '#ffdf88', '#aa5b34');
            this.#band(foot - lip * 3, height / 2, '#7dabb4', '#365670');
            this.#band(foot - lip * 2, height * 0.625, '#4b818c', '#263953');
            this.#band(foot, height, '#67939b', '#365670');
            this.#band(foot + lip, height, '#10253c');
            this.#band(foot + lip * 3, height, '#1b3247');
        } else if (height > 0) {
            const shoulder = height + 6;
            this.#band(4, 0, '#263753', '#112037');
            this.#band(shoulder, height, r ? '#438fe2' : '#62728e', '#15203b');
            this.#band(shoulder + 6, height, trim, '#536784');
            this.#band(shoulder + 9, height, '#fffadc', trim);
            this.#band(shoulder + 15, height, color, '#1d314b');
        } else {
            // Bridge ends open along X. Only the sides bordering the cuts have rails.
            const rail = 12;
            for (const v of [y, y + item.h - rail]) {
                face(
                    [
                        [x, v],
                        [x + item.w, v],
                        [x + item.w, v + rail],
                        [x, v + rail],
                    ],
                    trim,
                );
            }
            this.#outer = [
                [x, y + rail],
                [x + item.w, y + rail],
                [x + item.w, y + item.h - rail],
                [x, y + item.h - rail],
            ];
        }
    }
    build() {
        const item = this.#item;
        const { r, terrainKind } = item;
        const [color, trim, height] = STYLE[terrainKind];
        this.#outer = this.#ring(0, 0);
        const box = TerrainFaceBuilder.bounds(this.#outer);
        const face = this.#face.bind(this),
            rect = this.#rect.bind(this);
        this.#baseShape(item, height, trim, color, face);
        if (r) {
            // The rolled rim and vent stay inside the circular collision footprint.
            const rim = 12;
            const inset = Math.max(r * 0.125, height + 21 + rim);
            this.#band(inset, height, '#407cca', '#18315d');
            this.#band(inset + rim, height, trim, '#95b2d3');
            TerrainGeometry.brushedFace(this.#outer, color, 0.45, face);
            const [l, t, right, bottom] = TerrainFaceBuilder.bounds(this.#outer);
            const center = (l + right) / 2;
            const pad = Math.min(80, (bottom - t) / 8);
            rect(center - rim, t + pad, center + rim, bottom - pad, '#334b71');
            rect(center + rim / 2, t + pad, center + rim, bottom - pad, '#e3edfc');
        } else if (terrainKind === 'socket') {
            const bezel = 240;
            const topBounds = TerrainFaceBuilder.bounds(this.#outer);
            this.#band(bezel, height, color, '#242e44');
            this.#band(bezel + 12, height, '#ffedaa', '#db9344');
            this.#band(bezel + 32, height, '#273249', '#101f38');
            TerrainGeometry.brushedFace(this.#outer, '#536282', 0.2, face);
            TerrainGeometry.surfaceDetails(terrainKind, topBounds, rect);
        } else {
            if (height < 0) face(this.#outer, color);
            else TerrainGeometry.brushedFace(this.#outer, color, height ? 0.12 : 0.24, face);
            TerrainGeometry.surfaceDetails(terrainKind, TerrainFaceBuilder.bounds(this.#outer), rect);
        }
        return { box, faces: this.#faces };
    }
}

export class TerrainPresentation {
    #parts;
    constructor(map, projection) {
        this.#parts = [
            ...(map.terrainBridges ?? []),
            ...(map.terrainWalls ?? []),
            ...map.landmarks.filter((item) => item.terrainKind),
        ].map((item) => new TerrainFaceBuilder(item, projection).build());
    }

    tile(x, y, step, projectPolygon) {
        const visible = [];
        const outside = ([left, top, right, bottom]) =>
            right <= x || bottom <= y || left >= x + step || top >= y + step;
        for (const part of this.#parts) {
            if (outside(part.box)) continue;
            for (const { box, points, color } of part.faces) {
                if (outside(box)) continue;
                const polygon = TerrainGeometry.clip(points, x, y, step);
                if (polygon.length >= 3) visible.push({ color, face: projectPolygon(polygon) });
            }
        }
        return visible;
    }
}
