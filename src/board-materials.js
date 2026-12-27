// A repeat spans four fog cells. All material channels share one circuit mask.
// R: exposed metal, G: relief, B: emission. Mask coordinates are board-local.
export const TILE_RESOLUTION = 576;
export const CELLS_PER_REPEAT = 4;

class CircuitMask {
    #ctx;
    constructor() {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = TILE_RESOLUTION;
        this.#ctx = canvas.getContext('2d', { willReadFrequently: true });
        const n = canvas.width,
            ctx = this.#ctx;
        ctx.fillStyle = '#004000';
        ctx.fillRect(0, 0, n, n);
        ctx.lineJoin = ctx.lineCap = 'round';
    }
    #trace(path, width, color) {
        const ctx = this.#ctx;
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        for (const [x, y] of path) ctx.lineTo(x, y);
        ctx.stroke();
    }
    #disc(x, y, r, color) {
        const ctx = this.#ctx;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }
    #via(x, y, r, active = false) {
        this.#disc(x, y, r + 2, '#001900');
        this.#disc(x, y, r, active ? '#ffeaca' : '#ffbd19');
        this.#disc(x, y, r * 0.52, '#001500');
        if (active) this.#disc(x, y, r * 0.4, '#ffedff');
    }
    #plated(path, width, exposed) {
        this.#trace(path, width + 3, '#003300');
        this.#trace(path, width, exposed ? '#92732a' : '#0b4e00');
        if (width >= 4) this.#trace(path, width / 3, exposed ? '#d79353' : '#155900');
    }
    #tracks(motif) {
        const n = TILE_RESOLUTION;
        // Etched ground planes, thin resist-covered tracks and through-hole arrays.
        for (let i = 0; i < 6; i++) {
            const x = 18 + i * 8;
            this.#trace(
                [
                    [x, -3],
                    [x, 60],
                    [x + 36, 96],
                    [x + 36, 195 - i * 8],
                    [x + 100, 259 - i * 8],
                    [x + 100, 325],
                    [x, 425],
                    [x, n + 3],
                ],
                3,
                '#005300',
            );
            this.#trace(
                [
                    [n - x, -3],
                    [n - x, 120],
                    [n - x - 94, 214],
                    [n - x - 94, 355],
                    [n - x, 449],
                    [n - x, n + 3],
                ],
                2,
                '#004d00',
            );
        }
        const lanes = motif === 'bus' ? 5 : 3;
        for (let i = 0; i < lanes; i++) {
            const d = i * 10;
            this.#plated(
                [
                    [-4, 135 + d],
                    [116 - d / 2, 135 + d],
                    [195 - d / 2, 56 + d],
                    [355 + d / 2, 56 + d],
                    [434 + d / 2, 135 + d],
                    [n + 4, 135 + d],
                ],
                i === 1 ? 6 : 3,
                true,
            );
        }
        for (let i = 0; i < 4; i++) {
            const d = i * 8;
            this.#plated(
                [
                    [-4, 380 + d],
                    [165, 380 + d],
                    [250, 465 + d],
                    [373, 465 + d],
                    [458, 380 + d],
                    [n + 4, 380 + d],
                ],
                3,
                i === 0,
            );
        }
        for (let i = 0; i < 3; i++) {
            const d = i * 12;
            const path = [
                [166 + d, 203],
                [225 + d, 262],
                [225 + d, 332],
                [289 + d, 396],
            ];
            this.#plated(path, 3, i === 0);
            this.#via(...path[0], 5);
            this.#via(...path.at(-1), 5, i === 0);
        }
    }
    #pins(motif) {
        const ctx = this.#ctx;
        for (const [x, y, turns] of [
            [92, 302, 1],
            [355, 245, 0],
            [470, 478, 1],
            [205, 523, 0],
        ]) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate((turns * Math.PI) / 2);
            const count = motif === 'pins' ? 6 : 4;
            for (let i = 0; i < count; i++) {
                const u = i * 11 - 22;
                this.#trace(
                    [
                        [u, -16],
                        [u, 18],
                        [u + 24, 42],
                    ],
                    2,
                    '#386e00',
                );
                this.#via(u, -16, 3.5);
                this.#via(u + 24, 42, 3.5);
            }
            ctx.restore();
        }
        for (const [x, y] of [
            [270, 145],
            [396, 330],
            [98, 475],
            [518, 245],
        ]) {
            this.#via(x, y, 6, x === 396);
            this.#trace(
                [
                    [x + 12, y],
                    [x + 28, y],
                    [x + 48, y - 20],
                ],
                2,
                '#81800c',
            );
            this.#via(x + 48, y - 20, 4);
        }
    }
    draw(motif) {
        const ctx = this.#ctx,
            n = TILE_RESOLUTION;
        this.#tracks(motif);
        this.#pins(motif);
        return ctx.getImageData(0, 0, n, n).data;
    }
}

export class BoardMaterials {
    static #plane() {
        return {
            width: TILE_RESOLUTION,
            height: TILE_RESOLUTION,
            data: new Uint8ClampedArray(TILE_RESOLUTION ** 2 * 4),
        };
    }

    static textures({ mask, metal, motif }) {
        const n = TILE_RESOLUTION;
        const circuit = new CircuitMask().draw(motif);
        const albedo = BoardMaterials.#plane(),
            normal = BoardMaterials.#plane(),
            ormh = BoardMaterials.#plane(),
            emissive = BoardMaterials.#plane();
        const elevation = (x, y) => circuit[4 * (((y + n) % n) * n + ((x + n) % n)) + 1];
        let seed = 171;
        for (let y = 0; y < n; y++)
            for (let x = 0; x < n; x++) {
                const i = (y * n + x) * 4;
                seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
                const grain = seed / 4294967296 - 0.5;
                const height = circuit[i + 1];
                const plating = circuit[i] / 255;
                const trace = Math.max(-1, Math.min(1, (height - 64) / 42));
                // Periodic central differences keep the normal continuous across repeats.
                const dx = (elevation(x - 1, y) - elevation(x + 1, y)) / 275;
                const dy = (elevation(x, y + 1) - elevation(x, y - 1)) / 275;
                const inv = 127 / Math.hypot(dx, dy, 1);
                normal.data[i] = 128 + dx * inv + grain * 4;
                normal.data[i + 1] = 128 + dy * inv + grain * 4;
                normal.data[i + 2] = 128 + inv;
                normal.data[i + 3] = 255;
                for (let c = 0; c < 3; c++) {
                    albedo.data[i + c] = mask[c] * (1 + trace * 0.24) * (1 - plating) + metal[c] * plating + grain * 8;
                    emissive.data[i + c] = circuit[i + 2] * (c === 0 ? 1 : c === 1 ? 0.72 : 0.29);
                }
                albedo.data[i + 3] = emissive.data[i + 3] = 255;
                ormh.data[i] = Math.min(255, 254 + Math.min(trace, 0) * 156);
                ormh.data[i + 1] = 177 - 79 * plating + grain * 12;
                ormh.data[i + 2] = 8 + plating * 164;
                ormh.data[i + 3] = height;
            }
        return { albedo, normal, ormh, emissive };
    }
}
