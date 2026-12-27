import { Pbr2DRenderer } from '@gamekit/rendering';

// Each visible animation frame and facing is lit once. Resolve it back to the
// shared sprite atlas so scenery, decks and health bars keep their depth order.
const VERTEX = `#version 300 es
in vec2 corner;
in vec4 rect;
in vec2 sampleShift;
flat out vec2 shift;
uniform vec2 origin;
uniform vec2 atlas;
void main(){
    shift = sampleShift;
    vec2 pixel = origin + rect.xy + corner * rect.zw;
    gl_Position = vec4(pixel * 2.0 / atlas - 1.0, 0.0, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D lit;
flat in vec2 shift;
uniform vec2 origin;
out vec4 color;
void main(){
    ivec2 p = ivec2(gl_FragCoord.xy - origin + shift);
    vec4 sampleColor = texelFetch(lit,p,0);
    if (sampleColor.a < .001) { color=vec4(0.0); return; }
    vec3 rgb = sampleColor.rgb / sampleColor.a;
    // Cross-shaped highlight filter, clipped to the opaque surface. This
    // retains face ink and avoids letting adjacent sprites bleed through.
    vec3 nearColor=(texelFetchOffset(lit,p,0,ivec2(1,0)).rgb +
                    texelFetchOffset(lit,p,0,ivec2(-1,0)).rgb +
                    texelFetchOffset(lit,p,0,ivec2(0,1)).rgb +
                    texelFetchOffset(lit,p,0,ivec2(0,-1)).rgb)*0.25;
    rgb += 0.14*max(nearColor-.85,0.0);
    rgb = max(vec3(0.0),rgb+0.12*(rgb-nearColor)*sampleColor.a);
    // Preserve the midtones of the painted team colors; roll off hot metal.
    vec3 extra = max(rgb - .72, 0.0);
    rgb = min(rgb, vec3(.72)) + extra/(1.0 + extra/.28);
    rgb = mix(rgb*12.92,1.055*pow(rgb,vec3(1.0/2.4))-.055,step(vec3(.0031308),rgb));
    color = vec4(rgb*sampleColor.a,sampleColor.a);
}`;
const QUAD = Float32Array.of(0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1);

// Discard transparent padding, retaining a one-pixel guard for bilinear sampling.
class UnitAtlasLayout {
    static crop(sprite, { width, data }, density) {
        const [x, y, w, h] = sprite.source;
        let l = x + w,
            t = y + h,
            r = x,
            b = y;
        for (let v = y; v < y + h; v++)
            for (let u = x; u < x + w; u++) {
                if (!data[(v * width + u) * 4 + 3]) continue;
                l = Math.min(l, u);
                t = Math.min(t, v);
                r = Math.max(r, u);
                b = Math.max(b, v);
            }
        const frame = [l - 1, t - 1, r - l + 3, b - t + 3];
        return {
            frame,
            left: sprite.left + (l - 1 - x) / density,
            top: sprite.top + (t - 1 - y) / density,
            w: frame[2] / density,
            h: frame[3] / density,
        };
    }

    // Store only occupied frame bounds, not the large transparent rig boxes.
    static pack(textures, frames) {
        const { width } = textures.albedo;
        let x = 0,
            y = 0,
            row = 0;
        const boxes = [];
        for (const pose of frames) {
            const [u, v, w, h] = pose.frame;
            if (x + w > width) {
                y += row;
                x = 0;
                row = 0;
            }
            boxes.push({ x, y, u, v, w, h });
            pose.frame = [x, y, w, h];
            row = Math.max(row, h);
            x += w;
        }
        const height = y + row;
        const packed = {};
        for (const [name, map] of Object.entries(textures)) {
            const data = new Uint8ClampedArray(width * height * 4);
            for (const b of boxes)
                for (let j = 0; j < b.h; j++) {
                    const start = 4 * ((b.v + j) * width + b.u);
                    data.set(map.data.subarray(start, start + b.w * 4), 4 * ((b.y + j) * width + b.x));
                }
            packed[name] = { width, height, data };
        }
        return packed;
    }
}

export class UnitLighting {
    constructor(device, textures, sprites, density, { normalStrength = 1.55, width = textures.albedo.width, tile = 0 } = {}) {
        this.device = device;

        const frames = Object.entries(sprites).map(([key, sprite]) => ({
            key,
            tip: sprite.tip,
            ...UnitAtlasLayout.crop(sprite, textures.albedo, density),
        }));
        frames.sort((a, b) => b.frame[3] - a.frame[3]);
        const packed = UnitAtlasLayout.pack(textures, frames);
        const { width: mapWidth, height } = packed.albedo;
        // Giant poses occupy a large atlas but only a handful are usually
        // visible. Resolve batches into permanent sprite positions so cached
        // UVs never move, even if a frame needs more than one batch.
        this.tile = tile;
        const capacity = this.capacity = tile ? 32 : frames.length * 2;
        this.pbr = new Pbr2DRenderer(device, {
            atlas: { width: mapWidth + 2, height: height + 2, layers: 2 },
            maxLights: 3,
            maxInstances: capacity,
            materialCapacity: 1,
        });
        const material = this.pbr.createMaterial({
            textures: packed,
            factors: { normalStrength, emissiveIntensity: 1.55 },
        });
        this.poses = new Map();
        this.serial = 0;
        let x = 0,
            y = 0,
            rowHeight = 0;
        for (const { key, frame, left, top, w, h, tip } of frames) {
            const [, , fw, fh] = frame;
            const pair = [];
            for (const flip of [false, true]) {
                if (x + fw > width) {
                    y += rowHeight;
                    x = 0;
                    rowHeight = 0;
                }
                const source = [x, y, fw, fh];
                const sprite = { left: flip ? -left - w : left, top, w, h, source, tip };
                const matrix = flip ? [-fw, 0, 0, fh, x + fw, y] : [fw, 0, 0, fh, x, y];
                const instance = { material, frame, matrix };
                pair.push({ sprite, instance, serial: -1 });
                x += fw;
                rowHeight = Math.max(rowHeight, fh);
            }
            this.poses.set(key, pair);
        }
        const rows = y + rowHeight;
        const region = device.textureAtlas.allocate(width, rows);
        const tw = tile ? 8 * tile : width;
        const th = tile ? 4 * tile : rows;
        for (const pair of this.poses.values())
            for (const entry of pair) entry.sprite.region = region;
        this.layer = device.createTextureLayerTarget(region.atlas.texture, region.layer);
        this.drawOptions = {
            projection: [2 / tw, 0, 0, 0, 2 / th, 0, -1, -1, 1],
            ambient: [0.28, 0.33, 0.43],
            lights: [
                {
                    type: 'directional',
                    direction: [-0.64, -0.69, 0.83],
                    color: [1, 0.88, 0.72],
                    intensity: 2.7,
                },
                {
                    type: 'directional',
                    direction: [0.9, 0.5, 0.6],
                    color: [0.37, 0.67, 1],
                    intensity: 0.9,
                },
                {
                    type: 'directional',
                    direction: [0.24, -0.95, 0.24],
                    color: [1, 0.92, 0.67],
                    intensity: 1.45,
                },
            ],
        };
        this.instances = [];
        this.rects = new Float32Array(capacity * 6);
        this.resolve = {
            pipeline: device.createPipeline({
                vertex: VERTEX,
                fragment: FRAGMENT,
                stride: 8,
                instanceStride: 24,
                attributes: [
                    { name: 'corner', size: 2, offset: 0 },
                    { name: 'rect', size: 4, offset: 0, source: 'instance' },
                    { name: 'sampleShift', size: 2, offset: 16, source: 'instance' },
                ],
                uniforms: { origin: '2f', atlas: '2f', lit: '1i' },
            }),
            buffer: device.createVertexBuffer({ capacityBytes: QUAD.byteLength }),
            instanceBuffer: device.createVertexBuffer({ capacityBytes: this.rects.byteLength }),
            count: 6,
            instances: 0,
            blend: false,
            textures: [],
            uniforms: {
                origin: [region.x, region.y],
                atlas: [region.atlas.width, region.atlas.height],
                lit: 0,
            },
        };
        this.prepareTarget(tw, th);
        device.uploadVertices(this.resolve.buffer, QUAD);
    }

    prepareTarget(width, height) {
        const { device } = this;
        this.hdr = device.halfFloatRenderTargetsSupported;
        this.target = device.createRenderTarget(width, height, {
            format: this.hdr ? 'rgba16f' : 'rgba',
        });
        this.drawOptions.target = this.target;
        this.resolve.textures[0] = this.target;
    }

    restore() {
        const { device, target } = this;
        // A restored context can expose different renderable formats.
        if (this.hdr !== device.halfFloatRenderTargetsSupported ||
            !device.isRenderTargetAvailable(target)) {
            device.deleteRenderTarget(target);
            this.prepareTarget(target.width, target.height);
        }
        device.uploadVertices(this.resolve.buffer, QUAD);
    }

    queue(key, flip) {
        const pose = this.poses.get(key)[Number(flip)];
        if (pose.serial !== this.serial) {
            if (this.instances.length * 6 === this.rects.length) {
                const larger = new Float32Array(this.rects.length * 2);
                larger.set(this.rects);
                this.rects = larger;
            }
            const i = this.instances.length;
            const source = pose.sprite.source;
            this.rects.set(source, i * 6);
            if (this.tile) {
                const col = (i % 8) * this.tile;
                const row = Math.floor((i % this.capacity) / 8) * this.tile;
                pose.instance.matrix[4] = col + (flip ? source[2] : 0);
                pose.instance.matrix[5] = row;
                this.rects[i * 6 + 4] = col - source[0];
                this.rects[i * 6 + 5] = row - source[1];
            }
            this.instances.push(pose.instance);
            pose.serial = this.serial;
        }
        return pose.sprite;
    }

    draw(timeMs, reducedMotion) {
        const { instances, capacity } = this;
        if (!instances.length) return;
        // The soft rim follows the same presentation clock as the animations.
        this.drawOptions.lights[2].direction[0] = reducedMotion
            ? 0.24
            : 0.24 + 0.26 * Math.sin(timeMs / 1500);
        if (instances.length <= capacity) this.drawBatch(instances, 0);
        else for (let i = 0; i < instances.length; i += capacity)
            this.drawBatch(instances.slice(i, i + capacity), i);
        instances.length = 0;
        this.serial++;
    }

    drawBatch(instances, start) {
        const { device, target, layer, resolve } = this;
        device.bindRenderTarget(target);
        try {
            device.clear({ color: [0, 0, 0, 0] });
            this.pbr.draw(instances, this.drawOptions);
        } finally {
            device.unbindRenderTarget(target);
        }
        device.bindRenderTarget(layer);
        try {
            resolve.instances = instances.length;
            device.uploadVertices(
                resolve.instanceBuffer,
                this.rects.subarray(start * 6, (start + instances.length) * 6),
            );
            device.draw(resolve);
        } finally {
            device.unbindRenderTarget(layer);
        }
    }
}
