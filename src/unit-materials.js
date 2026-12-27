import { UnitPose } from '@game/unit-rig';

// Bake a second, aligned pass with the same animated joints as the color sheet.
// R is relief, G is metal coverage, B is the emission mask. The two teams share
// the same geometry, but each gets its own reflected and emitted colors.
export class UnitMaterials {
    static #materialPart(key, image) {
        const [type, name] = key.split('/');
        const { width, height } = image;
        const mask = document.createElement('canvas');
        mask.width = width;
        mask.height = height;
        const ctx = mask.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, width, height);
        const data = pixels.data;
        const head = name === 'head';
        const gear = name === 'gear' || name === 'shell';
        const pack = name === 'pack';
        const lamp = name === 'lamp';
        const powered = type === 'electric' || type === 'repair' || type === 'piercer';
        const elevation = head ? 170 : lamp ? 200 : gear ? 130 : name === 'armF' ? 115 : 75;
        for (let y = 0; y < height; y++) {
            const v = ((y + 0.5) * 2) / height - 1;
            for (let x = 0; x < width; x++) {
                const i = (y * width + x) * 4;
                if (!data[i + 3]) continue;
                const r = data[i],
                    g = data[i + 1],
                    b = data[i + 2];
                const blue = b > r + 40 && b > g + 20;
                const gold = r > 190 && g > 115 && b < 115;
                const lens = lamp && r > 175 && g < 125;
                const ivory = r > 198 && g > 175 && b > 137 && r >= b;
                const u = ((x + 0.5) * 2) / width - 1;
                // Broad curved normals on helmets, flatter enamel and machined faces elsewhere.
                const bevel = Math.max(0, 1 - (u * u + v * v) * 0.56);
                data[i] = elevation + bevel * (head || lamp ? 71 : 44) + (blue || gold ? 11 : 0);
                data[i + 1] = lens || ivory ? 0 : gold ? 100 : blue ? 18 : gear ? 144 : pack ? 67 : 12;
                data[i + 2] = lens
                    ? 195
                    : gold && powered
                      ? 118
                      : gold && head
                        ? 65
                        : blue
                          ? 37
                          : head && ivory && v < 0
                            ? 80
                            : 0;
            }
        }
        ctx.putImageData(pixels, 0, 0);
        return mask;
    }

    static #poseMask(width, half, placed, part, scale) {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = half;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const parts = new Map();
        const sample = (key) => {
            if (!parts.has(key)) parts.set(key, UnitMaterials.#materialPart(key, part(key)));
            return parts.get(key);
        };
        for (const { x, y, w, h, cell, type, motion, ms } of placed) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(x, y, w, h);
            ctx.clip();
            ctx.translate(x - cell[0] * scale, y - cell[1] * scale);
            ctx.scale(scale, scale);
            new UnitPose(ctx, type, sample).draw(motion, ms);
            ctx.restore();
        }
        return ctx.getImageData(0, 0, width, half).data;
    }

    static bake(canvas, placed, half, part, scale) {
        const { width, height } = canvas;
        const albedo = canvas.getContext('2d').getImageData(0, 0, width, height);
        const mask = UnitMaterials.#poseMask(width, half, placed, part, scale);
        const plane = () => ({ width, height, data: new Uint8ClampedArray(albedo.data.length) });
        const normal = plane(),
            ormh = plane(),
            emissive = plane();
        const rgba = albedo.data;
        // Bilinear edge samples also see transparent texels. Leave the gutters
        // neutral so they cannot bend normals or create bright metallic fringes.
        const neutral = (plane, channels) => {
            const pixel = new Uint32Array(Uint8Array.from(channels).buffer)[0];
            new Uint32Array(plane.data.buffer).fill(pixel);
        };
        neutral(normal, [128, 128, 255, 255]);
        neutral(ormh, [255, 160, 0, 0]);
        neutral(emissive, [0, 0, 0, 255]);
        const relief = new Uint8ClampedArray(width * half);
        for (let p = 0; p < relief.length; p++) {
            const i = p * 4;
            relief[p] =
                ((mask[i] * 0.88 + (rgba[i] + rgba[i + 1] + rgba[i + 2]) * 0.04) * mask[i + 3]) / 255;
        }
        // Frames already have a transparent gutter. Compute gradients in the final
        // pose, including turns of held equipment, before the renderer mirrors it.
        for (let p = 0; p < relief.length; p++) {
            const i = p * 4;
            if (!mask[i + 3]) continue;
            const left = relief[p - 1],
                right = relief[p + 1];
            const above = relief[p - width],
                below = relief[p + width];
            const nx = (left - right) / 195;
            const ny = (below - above) / 195;
            const inv = 127 / Math.sqrt(nx * nx + ny * ny + 1);
            const recess = Math.max(0, (left + right + above + below) / 4 - relief[p]);
            const metal = mask[i + 1];
            const emission = mask[i + 2] / 255;
            for (let j = i; j < rgba.length; j += mask.length) {
                const ink = rgba[j] < 95 && rgba[j + 1] < 80 && rgba[j + 2] < 75;
                normal.data[j] = 128 + nx * inv;
                normal.data[j + 1] = 128 + ny * inv;
                normal.data[j + 2] = 128 + inv;
                ormh.data[j] = 255 - Math.min(98, recess * 2.4);
                ormh.data[j + 1] = ink ? 246 : 125 - metal * 0.25 - emission * 34;
                ormh.data[j + 2] = ink ? 0 : metal;
                ormh.data[j + 3] = relief[p];
                emissive.data[j] = rgba[j] * emission;
                emissive.data[j + 1] = rgba[j + 1] * emission;
                emissive.data[j + 2] = rgba[j + 2] * emission;
            }
        }
        return { albedo, normal, ormh, emissive };
    }
}
