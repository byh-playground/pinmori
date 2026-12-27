// Shared world facility face renderer. No gameplay state or separate GPU pipeline.
export class FacilityProjection {
    static axes(heading, project) {
        const c = Math.cos(heading);
        const s = Math.sin(heading);
        const u = project(c, s);
        const v = project(-s, c);
        const z = project(0, 0, 1);
        return { ux: u.x, uy: u.y, vx: v.x, vy: v.y, zy: z.y, du: u.depth, dv: v.depth };
    }
    static sides(axes) {
        const epsilon = 1e-10;
        return [axes.du < -epsilon, axes.dv > epsilon, axes.du > epsilon, axes.dv < -epsilon];
    }
}

// The artist's two wall colors are the skylight and sunlight endpoints.
// Bake their ramp once per palette instead of parsing CSS during a turn.
const WALL_STEPS = 48;
class FacilityWallPalette {
    static #ramps = new Map();
    static ramp(shade, sun) {
        const key = shade + sun;
        if (FacilityWallPalette.#ramps.has(key)) return FacilityWallPalette.#ramps.get(key);
        const start = parseInt(shade.slice(1), 16);
        const end = parseInt(sun.slice(1), 16);
        const ramp = Array.from({ length: WALL_STEPS + 1 }, (_, i) => {
            const t = i / WALL_STEPS;
            const rgb = [16, 8, 0].map((shift) => {
                const a = (start >> shift) & 255,
                    b = (end >> shift) & 255;
                return Math.round(a + (b - a) * t)
                    .toString(16)
                    .padStart(2, '0');
            });
            return '#' + rgb.join('');
        });
        FacilityWallPalette.#ramps.set(key, ramp);
        return ramp;
    }
}
export class FacilityModelCapture {
    #commands = [];
    static capture(build) {
        const capture = new FacilityModelCapture();
        build(capture);
        return capture.#commands;
    }
    #push(command) {
        this.#commands.push(command);
        return '';
    }
    #surface(kind, x, y, z, markup, extra = {}) {
        return this.#push({ kind, x, y, z, markup, ...extra });
    }
    // Facility art composes and destructures primitive callbacks; the bound fields below
    // are the intentional boundary, not a second copy of the command list.
    box3 = (x, y, z, w, d, h, top, front, side) =>
        this.#push({ kind: 'box', x, y, z, w, d, h, top, walls: FacilityWallPalette.ramp(side, front) });
    topSurface = (x, y, z, markup) => this.#surface('roof', x, y, z, markup);
    wallSurface = (axis, x, y, z, markup, mirror = false) => {
        const normal = axis === 'x' ? Math.sign(y) : Math.sign(x);
        this.#surface('wall', x, y, z, markup, { axis, normal });
        if (mirror)
            this.#surface('wall', axis === 'x' ? x : -x, axis === 'x' ? -y : y, z, markup, { axis, normal: -normal });
        return '';
    };
    atWorld = (x, y, z, markup, scale = 1) => this.#surface('billboard', x, y, z, markup, { scale });
    line3 = (points, color, width = 1) => this.#push({ kind: 'line', points, color, width });
    group = (x, y, draw) => {
        const parent = this.#commands;
        this.#commands = [];
        try {
            draw();
            const items = this.#commands;
            this.#commands = parent;
            return this.#push({ kind: 'group', x, y, items });
        } finally {
            this.#commands = parent;
        }
    };
}
export class FacilityFaceAtlas {
    static #collect(commands, textures) {
        for (const command of commands) {
            if (command.items) FacilityFaceAtlas.#collect(command.items, textures);
            if (command.markup && !textures.has(command.markup)) textures.set(command.markup, {});
        }
    }

    // Existing SVG fragments are baked once, not during a turn. Single region in the existing
    // texture array; never create a separate texture, material, shader or render target per facility.
    static async prepare(device, models, defs, loadSvg) {
        const textures = new Map();
        for (const commands of Object.values(models)) FacilityFaceAtlas.#collect(commands, textures);
        const ns = 'http://www.w3.org/2000/svg';
        const measurement = document.createElementNS(ns, 'svg');
        measurement.setAttribute('width', '1');
        measurement.setAttribute('height', '1');
        measurement.style.cssText = 'position:absolute;left:-10000px;top:0;opacity:0;pointer-events:none';
        const definition = document.createElementNS(ns, 'defs');
        definition.innerHTML = defs;
        measurement.append(definition);
        document.body.append(measurement);
        const density = 2;
        const width = 768;
        let x = 2,
            y = 2,
            rowHeight = 0;
        const groups = [];
        try {
            for (const [markup, texture] of textures) {
                const group = document.createElementNS(ns, 'g');
                group.innerHTML = markup;
                measurement.append(group);
                const bounds = group.getBBox();
                group.remove();
                const left = Math.floor(bounds.x - 3);
                const top = Math.floor(bounds.y - 3);
                const w = Math.ceil(bounds.x + bounds.width + 3) - left;
                const h = Math.ceil(bounds.y + bounds.height + 3) - top;
                if (w * density + 4 > width || !w || !h) throw new Error('Invalid face artwork bounds');
                if (x + w * density + 2 > width) {
                    x = 2;
                    y += rowHeight + 4;
                    rowHeight = 0;
                }
                Object.assign(texture, { left, top, w, h, source: [x, y, w * density, h * density] });
                groups.push(
                    '<g transform="translate(' +
                        x +
                        ' ' +
                        y +
                        ') scale(' +
                        density +
                        ') translate(' +
                        -left +
                        ' ' +
                        -top +
                        ')">' +
                        markup +
                        '</g>',
                );
                x += w * density + 4;
                rowHeight = Math.max(rowHeight, h * density);
            }
        } finally {
            measurement.remove();
        }
        const height = y + rowHeight + 2;
        const svg =
            '<svg xmlns="' +
            ns +
            '" width="' +
            width +
            '" height="' +
            height +
            '" viewBox="0 0 ' +
            width +
            ' ' +
            height +
            '"><defs>' +
            defs +
            '</defs>' +
            groups.join('') +
            '</svg>';
        const region = await loadSvg(device, width, height, svg);
        for (const texture of textures.values()) {
            const [sx, sy, sw, sh] = texture.source;
            texture.uvRects = new Float32Array([
                (region.x + sx) / region.atlas.width,
                (region.y + sy) / region.atlas.height,
                sw / region.atlas.width,
                sh / region.atlas.height,
            ]);
            texture.localRects = new Float32Array([texture.left, texture.top, texture.w, texture.h]);
        }
        return { region, textures, models, width, height };
    }
}
export class FacilityFacePainter {
    #ctx;
    #art;
    #project;
    #fillFace;
    #fan = [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0],
    ];
    #point = [0, 0];
    #groupOrders = new WeakMap();
    #matrix = [1, 0, 0, 1, 0, 0];
    #quads;
    #ax;
    #ox;
    #oy;
    #flags;
    #previousHeading;
    #modelScale;
    #xShade;
    #yShade;
    constructor(ctx, art, project, fillFace) {
        this.#ctx = ctx;
        this.#art = art;
        this.#project = project;
        this.#fillFace = fillFace;
        this.#quads = {
            layer: art.region.layer,
            filter: art.region.filter,
            matrix: this.#matrix,
            uvRects: null,
            localRects: null,
            alpha: 1,
        };
    }
    static #shadeIndex(screenX, depth) {
        return Math.round(WALL_STEPS * Math.max(0, Math.min(1, 0.5 - 0.65 * screenX - 0.1 * depth)));
    }
    #at(x, y, z, out) {
        out[0] = this.#ox + this.#ax.ux * x + this.#ax.vx * y;
        out[1] = this.#oy + this.#ax.uy * x + this.#ax.vy * y + this.#ax.zy * z;
    }
    #quad(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, color) {
        this.#at(x0, y0, z0, this.#fan[0]);
        this.#at(x1, y1, z1, this.#fan[1]);
        this.#at(x3, y3, z3, this.#fan[3]);
        const fillFace = this.#fillFace;
        if (fillFace?.(this.#fan[0], this.#fan[1], this.#fan[3], color)) return;
        this.#at(x2, y2, z2, this.#fan[2]);
        this.#ctx.fillTriangleFan(this.#fan, color);
    }
    #box(b) {
        const x0 = b.x - b.w / 2,
            x1 = b.x + b.w / 2;
        const y0 = b.y - b.d / 2,
            y1 = b.y + b.d / 2;
        const z0 = b.z,
            z1 = b.z + b.h;
        if (this.#flags[0]) this.#quad(x0, y0, z0, x0, y1, z0, x0, y1, z1, x0, y0, z1, b.walls[this.#xShade]);
        if (this.#flags[1]) this.#quad(x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1, b.walls[this.#yShade]);
        if (this.#flags[2]) this.#quad(x1, y1, z0, x1, y0, z0, x1, y0, z1, x1, y1, z1, b.walls[this.#xShade]);
        if (this.#flags[3]) this.#quad(x1, y0, z0, x0, y0, z0, x0, y0, z1, x1, y0, z1, b.walls[this.#yShade]);
        this.#quad(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, b.top);
    }
    #texture(command) {
        const { kind, axis, normal } = command;
        if (kind === 'wall' && !(axis === 'x' ? this.#ax.dv * normal > 1e-10 : this.#ax.du * normal > 1e-10)) return;
        const sprite = this.#art.textures.get(command.markup);
        this.#at(command.x, command.y, command.z, this.#point);
        if (kind === 'roof') {
            this.#matrix[0] = this.#ax.ux;
            this.#matrix[1] = this.#ax.uy;
            this.#matrix[2] = this.#ax.vx;
            this.#matrix[3] = this.#ax.vy;
        } else if (kind === 'wall') {
            this.#matrix[0] = axis === 'x' ? this.#ax.ux : this.#ax.vx;
            this.#matrix[1] = axis === 'x' ? this.#ax.uy : this.#ax.vy;
            this.#matrix[2] = 0;
            this.#matrix[3] = -this.#ax.zy;
        } else {
            this.#matrix[0] = this.#matrix[3] = command.scale * this.#modelScale;
            this.#matrix[1] = this.#matrix[2] = 0;
        }
        this.#matrix[4] = this.#point[0];
        this.#matrix[5] = this.#point[1];
        this.#quads.uvRects = sprite.uvRects;
        this.#quads.localRects = sprite.localRects;
        this.#quads.alpha = this.#ctx.globalAlpha;
        this.#ctx.drawQuads(this.#quads);
    }
    #line(command) {
        this.#ctx.strokeStyle = command.color;
        this.#ctx.lineWidth = command.width * this.#modelScale;
        this.#ctx.beginPath();
        for (let i = 0; i < command.points.length; i++) {
            const p = command.points[i];
            this.#at(p[0], p[1], p[2], this.#point);
            if (i === 0) this.#ctx.moveTo(this.#point[0], this.#point[1]);
            else this.#ctx.lineTo(this.#point[0], this.#point[1]);
        }
        this.#ctx.stroke();
    }
    #draw(command) {
        if (command.kind === 'box') this.#box(command);
        else if (command.kind === 'line') this.#line(command);
        else if (command.kind === 'group') this.#drawList(command.items);
        else this.#texture(command);
    }
    #drawList(commands) {
        for (let i = 0; i < commands.length; i++) {
            const first = commands[i];
            if (first.kind !== 'group') {
                this.#draw(first);
                continue;
            }
            let end = i + 1;
            while (commands[end]?.kind === 'group') end++;
            let cache = this.#groupOrders.get(first);
            if (!cache) {
                cache = { heading: NaN, items: commands.slice(i, end) };
                this.#groupOrders.set(first, cache);
            }
            if (cache.heading !== this.#previousHeading) {
                cache.items.sort((a, b) => (a.x - b.x) * this.#ax.du + (a.y - b.y) * this.#ax.dv);
                cache.heading = this.#previousHeading;
            }
            for (const item of cache.items) this.#draw(item);
            i = end - 1;
        }
    }
    paint(type, screenX, screenY, heading, scale = 1) {
        this.#ox = screenX;
        this.#oy = screenY;
        if (heading !== this.#previousHeading || scale !== this.#modelScale) {
            // Models and their texture coordinates are authored on the initial deck.
            // Scale the projected basis together so faces and local offsets stay aligned.
            this.#ax = FacilityProjection.axes(heading, this.#project);
            this.#flags = FacilityProjection.sides(this.#ax);
            this.#xShade = FacilityFacePainter.#shadeIndex(
                this.#flags[0] ? -this.#ax.ux : this.#ax.ux,
                Math.abs(this.#ax.du),
            );
            this.#yShade = FacilityFacePainter.#shadeIndex(
                this.#flags[3] ? -this.#ax.vx : this.#ax.vx,
                Math.abs(this.#ax.dv),
            );
            this.#ax.ux *= scale;
            this.#ax.uy *= scale;
            this.#ax.vx *= scale;
            this.#ax.vy *= scale;
            this.#ax.zy *= scale;
            this.#modelScale = scale;
            this.#previousHeading = heading;
        }
        const commands = this.#art.models[type];
        if (!commands) throw new Error('Unknown facility face model: ' + type);
        this.#drawList(commands);
    }
}
