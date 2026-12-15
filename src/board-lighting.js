import { Pbr2DRenderer, PostProcess2D } from '@gamekit/rendering';
import { project } from '@game/art';
import { BOARD_ART } from '@game/world-scenery';
import { boardTextures, CELLS_PER_REPEAT, TILE_RESOLUTION } from './board-materials.js';

// PBR and bloom operate in linear light. Terrain silhouettes, actors, action
// indicators and the HUD remain in display space after the resolve.
const FLASHES = {
    'special-impact': [1, 0.34, 0.09],
    'turret-impact': [1, 0.55, 0.13],
    'orbit-hit': [0.21, 0.76, 1],
    'turret-arc': [0.46, 0.48, 1],
    'shield-block': [0.17, 0.72, 1],
    'repair-beam': [0.17, 1, 0.64],
    evolve: [0.45, 1, 0.38],
    transform: [0.35, 0.9, 1],
    pulse: [1, 0.65, 0.26],
    kill: [1, 0.45, 0.12],
};
const MAX_FLASHES = 2;

export class BoardLighting {
    constructor(device) {
        this.device = device;
        const side = (TILE_RESOLUTION + 4) * 2;
        this.renderer = new Pbr2DRenderer(device, {
            atlas: { width: side, height: side, layers: 3 },
            maxLights: 4 + MAX_FLASHES,
            maxInstances: 2048,
            materialCapacity: BOARD_ART.length,
        });
        this.materials = BOARD_ART.map((theme) =>
            this.renderer.createMaterial({
                textures: boardTextures(theme),
                factors: { emissiveIntensity: 2.8 },
            }),
        );
        this.tiles = [];
        this.projection = new Float32Array(9);
        this.key = {
            type: 'point',
            position: [0, 0, 490],
            radius: 1250,
            color: [1, 0.83, 0.59],
            intensity: 2.15,
        };
        this.lamp = {
            type: 'point',
            position: [0, 0, 84],
            radius: 250,
            color: [1, 0.48, 0.09],
            intensity: 4.5,
        };
        this.reflected = { color: [0, 0, 0, 1], opacity: 0 };
        this.flashes = Array.from({ length: MAX_FLASHES }, () => ({
            type: 'point',
            position: [0, 0, 60],
            radius: 0,
            intensity: 0,
        }));
        this.lights = [
            {
                type: 'directional',
                direction: [-0.64, -0.69, 0.83],
                color: [1, 0.88, 0.72],
                intensity: 1.4,
            },
            {
                type: 'directional',
                direction: [0.9, 0.5, 0.6],
                color: [0.37, 0.67, 1],
                intensity: 0.86,
            },
            this.key,
            this.lamp,
        ];
    }

    resize(width, height) {
        if (this.device.state !== 'ready') return;
        const hdr = this.device.halfFloatRenderTargetsSupported;
        if (
            this.post?.target.width === width &&
            this.post.target.height === height &&
            this.post.hdr === hdr &&
            this.device.isRenderTargetAvailable(this.post.target) &&
            (!hdr || (this.device.isRenderTargetAvailable(this.post.bloomA) &&
                this.device.isRenderTargetAvailable(this.post.bloomB)))
        )
            return;
        this.post?.dispose();
        this.post = new PostProcess2D(this.device, {
            width,
            height,
            hdr,
            bloomScale: hdr ? 0.25 : 0,
        });
    }

    tile(boardId, x, y, step) {
        const span = TILE_RESOLUTION / CELLS_PER_REPEAT;
        const a = project(x, y),
            u = project(step, 0),
            v = project(0, step);
        return {
            material: this.materials[boardId],
            frame: [
                ((x / step) % CELLS_PER_REPEAT) * span,
                ((y / step) % CELLS_PER_REPEAT) * span,
                span,
                span,
            ],
            matrix: [u.x, u.y, v.x, v.y, a.x, a.y],
            opacity: 1,
            emissiveIntensity: 1,
        };
    }

    submit(surface, light, zoom) {
        // Pull back signal brightness as thin tracks fall below pixel scale.
        surface.opacity = light * light;
        surface.emissiveIntensity = light * Math.min(1, zoom ** 3);
        this.tiles.push(surface);
    }

    // Only presentation effects that survived fog culling may cast light.
    // Keep a fixed lighting budget even in a crowded chain reaction.
    lightEffects(view, effects) {
        const { camera, width, height } = view;
        this.lights.length = 4;
        let n = 0;
        for (let i = effects.length - 1; i >= 0 && n < MAX_FLASHES; i--) {
            const fx = effects[i],
                color = FLASHES[fx.type];
            if (!color) continue;
            const fade = 1 - fx.ageMs / fx.durationMs;
            if (!(fade > 0)) continue;
            const beam = fx.type === 'repair-beam' || fx.type === 'turret-arc';
            const p = project(beam ? fx.tx : fx.x, beam ? fx.ty : fx.y);
            const radius = Math.max(110, Math.min(300, (fx.radius || 0) * 1.8));
            if (
                Math.abs(p.x - camera.x) > width / (2 * camera.zoom) + radius ||
                Math.abs(p.y - camera.y) > height / (2 * camera.zoom) + radius
            )
                continue;
            const light = this.flashes[n++];
            light.radius = radius;
            light.color = color;
            light.intensity = fade * fade * 5;
            light.position[0] = p.x;
            light.position[1] = p.y;
            this.lights.push(light);
        }
    }

    reflectionAt(point, height) {
        const result = this.reflected;
        result.opacity = 0;
        for (let i = 4; i < this.lights.length; i++) {
            const { position, radius, intensity, color } = this.lights[i];
            const dx = point.x - position[0], dy = point.y - position[1], dz = height - position[2];
            const falloff = 1 - (dx*dx + dy*dy + dz*dz) / (radius*radius);
            if (falloff <= 0) continue;
            const opacity = intensity * falloff * falloff * 0.05;
            if (opacity <= result.opacity) continue;
            result.opacity = opacity;
            result.color[0] = color[0];
            result.color[1] = color[1];
            result.color[2] = color[2];
        }
        return result.opacity ? result : null;
    }

    draw(view, base, effects) {
        this.lightEffects(view, effects);
        const { device, post, projection, tiles } = this;
        const { x, y, zoom } = view.camera;
        const sx = (2 * zoom) / view.width,
            sy = (-2 * zoom) / view.height;
        projection[0] = sx;
        projection[4] = sy;
        projection[6] = -x * sx;
        projection[7] = -y * sy;
        projection[8] = 1;
        const p = project(base.x, base.y);
        this.key.position[0] = x - 230;
        this.key.position[1] = y - 190;
        this.lamp.position[0] = p.x + 35;
        this.lamp.position[1] = p.y + 42;
        device.bindRenderTarget(post.target);
        try {
            device.clear({ color: [0.008, 0.018, 0.024, 1] });
            this.renderer.draw(tiles, {
                target: post.target,
                projection,
                ambient: [0.16, 0.23, 0.35],
                lights: this.lights,
            });
        } finally {
            device.unbindRenderTarget(post.target);
            tiles.length = 0;
        }
        post.resolve({
            toneMapping: 'filmic',
            exposure: 0.86,
            bloomIntensity: post.hdr ? 0.55 : 0,
            bloomThreshold: 0.72,
            bloomKnee: 0.32,
        });
    }
}
