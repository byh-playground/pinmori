// Shared world facility face renderer. No gameplay state or separate GPU pipeline.
export function projectedAxes(heading, project) {
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    const u = project(c, s);
    const v = project(-s, c);
    const z = project(0, 0, 1);
    return { ux: u.x, uy: u.y, vx: v.x, vy: v.y, zy: z.y, du: u.depth, dv: v.depth };
}
export function visibleSides(axes) {
    const epsilon = 1e-10;
    return [
        axes.du < -epsilon,
        axes.dv > epsilon,
        axes.du > epsilon,
        axes.dv < -epsilon,
    ];
}

// The artist's two wall colors are the skylight and sunlight endpoints.
// Bake their ramp once per palette instead of parsing CSS during a turn.
const WALL_STEPS = 48;
const wallRamps = new Map();
function wallRamp(shade, sun) {
    const key = shade + sun;
    if (wallRamps.has(key)) return wallRamps.get(key);
    const start = parseInt(shade.slice(1), 16);
    const end = parseInt(sun.slice(1), 16);
    const ramp = Array.from({ length: WALL_STEPS + 1 }, (_, i) => {
        const t = i / WALL_STEPS;
        const rgb = [16, 8, 0].map((shift) => {
            const a = (start >> shift) & 255, b = (end >> shift) & 255;
            return Math.round(a + (b - a) * t).toString(16).padStart(2, '0');
        });
        return '#' + rgb.join('');
    });
    wallRamps.set(key, ramp);
    return ramp;
}

export function captureFacility(build) {
    let commands = [];
    const push = (command) => { commands.push(command); return ''; };
    const surface = (kind, x, y, z, markup, extra = {}) =>
        push({ kind, x, y, z, markup, ...extra });
    const capture = {
        box3: (x, y, z, w, d, h, top, front, side) =>
            push({ kind: 'box', x, y, z, w, d, h, top, walls: wallRamp(side, front) }),
        topSurface: (x, y, z, markup) => surface('roof', x, y, z, markup),
        wallSurface: (axis, x, y, z, markup, mirror = false) => {
            const normal = axis === 'x' ? Math.sign(y) : Math.sign(x);
            surface('wall', x, y, z, markup, { axis, normal });
            if (mirror) surface('wall', axis === 'x' ? x : -x, axis === 'x' ? -y : y, z, markup, { axis, normal: -normal });
            return '';
        },
        atWorld: (x, y, z, markup, scale = 1) => surface('billboard', x, y, z, markup, { scale }),
        line3: (points, color, width = 1) => push({ kind: 'line', points, color, width }),
        group: (x, y, draw) => {
            const parent = commands;
            commands = [];
            try {
                draw();
                const items = commands;
                commands = parent;
                return push({ kind: 'group', x, y, items });
            } finally { commands = parent; }
        },
    };
    build(capture);
    return commands;
}

function collectTextures(commands, textures) {
    for (const command of commands) {
        if (command.items) collectTextures(command.items, textures);
        if (command.markup && !textures.has(command.markup)) textures.set(command.markup, {});
    }
}

// Existing SVG fragments are baked once, not during a turn. Single region in the existing
// texture array; never create a separate texture, material, shader or render target per facility.
export async function prepareFaceAtlas(device, models, defs, loadSvg) {
    const textures = new Map();
    for (const commands of Object.values(models)) collectTextures(commands, textures);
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
    let x = 2, y = 2, rowHeight = 0;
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
                x = 2; y += rowHeight + 4; rowHeight = 0;
            }
            Object.assign(texture, { left, top, w, h, source: [x, y, w * density, h * density] });
            groups.push('<g transform="translate(' + x + ' ' + y + ') scale(' + density + ') translate(' + (-left) + ' ' + (-top) + ')">' + markup + '</g>');
            x += w * density + 4;
            rowHeight = Math.max(rowHeight, h * density);
        }
    } finally { measurement.remove(); }
    const height = y + rowHeight + 2;
    const svg = '<svg xmlns="' + ns + '" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '"><defs>' + defs + '</defs>' + groups.join('') + '</svg>';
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

export function createFacePainter(ctx, art, project, fillFace) {
    const fan = [[0, 0], [0, 0], [0, 0], [0, 0]];
    const point = [0, 0];
    const groupOrders = new WeakMap();
    // Affine matrices are copied into
    // the existing vector vertex stream by GameKit; no per-face state stack.
    const matrix = [1, 0, 0, 1, 0, 0];
    const quads = {
        layer: art.region.layer,
        filter: art.region.filter,
        matrix,
        uvRects: null,
        localRects: null,
        alpha: 1,
    };
    let ax, ox, oy, flags, previousHeading, modelScale;
    let xShade, yShade;
    // World-fixed light from screen left. The visible signed normal follows
    // the deck heading, independently of the camera zoom and grid density.
    const shadeIndex = (screenX, depth) => Math.round(
        WALL_STEPS * Math.max(0, Math.min(1, 0.5 - 0.65 * screenX - 0.1 * depth)),
    );
    function at(x, y, z, out) {
        out[0] = ox + ax.ux * x + ax.vx * y;
        out[1] = oy + ax.uy * x + ax.vy * y + ax.zy * z;
    }
    function quad(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, color) {
        at(x0, y0, z0, fan[0]); at(x1, y1, z1, fan[1]);
        at(x3, y3, z3, fan[3]);
        if (fillFace?.(fan[0], fan[1], fan[3], color)) return;
        at(x2, y2, z2, fan[2]);
        ctx.fillTriangleFan(fan, color);
    }
    function box(b) {
        const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
        const y0 = b.y - b.d / 2, y1 = b.y + b.d / 2;
        const z0 = b.z, z1 = b.z + b.h;
        if (flags[0]) quad(x0,y0,z0,x0,y1,z0,x0,y1,z1,x0,y0,z1,b.walls[xShade]);
        if (flags[1]) quad(x0,y1,z0,x1,y1,z0,x1,y1,z1,x0,y1,z1,b.walls[yShade]);
        if (flags[2]) quad(x1,y1,z0,x1,y0,z0,x1,y0,z1,x1,y1,z1,b.walls[xShade]);
        if (flags[3]) quad(x1,y0,z0,x0,y0,z0,x0,y0,z1,x1,y0,z1,b.walls[yShade]);
        quad(x0,y0,z1,x1,y0,z1,x1,y1,z1,x0,y1,z1,b.top);
    }
    function texture(command) {
        const { kind, axis, normal } = command;
        if (kind === 'wall' && !(axis === 'x' ? ax.dv * normal > 1e-10 : ax.du * normal > 1e-10)) return;
        const sprite = art.textures.get(command.markup);
        at(command.x, command.y, command.z, point);
        if (kind === 'roof') {
            matrix[0] = ax.ux; matrix[1] = ax.uy;
            matrix[2] = ax.vx; matrix[3] = ax.vy;
        } else if (kind === 'wall') {
            matrix[0] = axis === 'x' ? ax.ux : ax.vx;
            matrix[1] = axis === 'x' ? ax.uy : ax.vy;
            matrix[2] = 0; matrix[3] = -ax.zy;
        } else {
            matrix[0] = matrix[3] = command.scale * modelScale;
            matrix[1] = matrix[2] = 0;
        }
        matrix[4] = point[0]; matrix[5] = point[1];
        quads.uvRects = sprite.uvRects;
        quads.localRects = sprite.localRects;
        quads.alpha = ctx.globalAlpha;
        ctx.drawQuads(quads);
    }
    function line(command) {
        ctx.strokeStyle = command.color;
        ctx.lineWidth = command.width * modelScale;
        ctx.beginPath();
        for (let i = 0; i < command.points.length; i++) {
            const p = command.points[i];
            at(p[0],p[1],p[2],point);
            if (i === 0) ctx.moveTo(point[0],point[1]); else ctx.lineTo(point[0],point[1]);
        }
        ctx.stroke();
    }
    function draw(command) {
        if (command.kind === 'box') box(command);
        else if (command.kind === 'line') line(command);
        else if (command.kind === 'group') drawList(command.items);
        else texture(command);
    }
    function drawList(commands) {
        for (let i = 0; i < commands.length; i++) {
            const first = commands[i];
            if (first.kind !== 'group') { draw(first); continue; }
            let end=i+1;
            while(commands[end]?.kind==='group')end++;
            let cache=groupOrders.get(first);
            if(!cache){cache={heading:NaN,items:commands.slice(i,end)};groupOrders.set(first,cache);}
            if(cache.heading!==previousHeading){
                cache.items.sort((a,b)=>(a.x-b.x)*ax.du+(a.y-b.y)*ax.dv);
                cache.heading=previousHeading;
            }
            for(const item of cache.items)draw(item);
            i=end-1;
        }
    }
    return (type, screenX, screenY, heading, scale = 1) => {
        ox = screenX; oy = screenY;
        if (heading !== previousHeading || scale !== modelScale) {
            // Models and their texture coordinates are authored on the initial deck.
            // Scale the projected basis together so faces and local offsets stay aligned.
            ax = projectedAxes(heading, project);
            flags = visibleSides(ax);
            xShade = shadeIndex(flags[0] ? -ax.ux : ax.ux, Math.abs(ax.du));
            yShade = shadeIndex(flags[3] ? -ax.vx : ax.vx, Math.abs(ax.dv));
            ax.ux *= scale;
            ax.uy *= scale;
            ax.vx *= scale;
            ax.vy *= scale;
            ax.zy *= scale;
            modelScale = scale;
            previousHeading = heading;
        }
        const commands = art.models[type];
        if (!commands) throw new Error('Unknown facility face model: '+type);
        drawList(commands);
    };
}
