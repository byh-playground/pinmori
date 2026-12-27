// Minimap presentation space; the renderer's projection is the sole orientation source.
export class MinimapSpace {
    #projection; #scale; #bounds;
    constructor(projection, scale, bounds) {
        this.#projection = projection; this.#scale = scale; this.#bounds = bounds;
        const origin = this.point(0, 0), axisX = this.point(scale, 0), axisY = this.point(0, scale);
        this.matrix = [axisX.x - origin.x, axisX.y - origin.y, axisY.x - origin.x, axisY.y - origin.y, origin.x, origin.y];
        this.full = this.#projectedBounds(bounds.x, bounds.y, bounds.w, bounds.h);
    }
    point(x, y) {
        const p = this.#projection.projectInto(x, y, 0, {});
        return { x: p.x / this.#scale, y: p.y / this.#scale };
    }
    world(x, y) { return this.#projection.groundInto(x * this.#scale, y * this.#scale, {}); }
    static #clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
    static viewBox({ x, y, width, height }) { return [x, y, width, height].map(value => value.toFixed(4)).join(' '); }
    contains(p) {
        const bounds = this.#bounds;
        return p.x >= bounds.x - 1e-6 && p.x <= bounds.x + bounds.w + 1e-6 &&
            p.y >= bounds.y - 1e-6 && p.y <= bounds.y + bounds.h + 1e-6;
    }
    #projectedBounds(x, y, w, h) {
        const corners = [this.point(x, y), this.point(x + w, y), this.point(x + w, y + h), this.point(x, y + h)];
        const left = Math.min(...corners.map((p) => p.x));
        const top = Math.min(...corners.map((p) => p.y));
        return {
            x: left, y: top,
            width: Math.max(...corners.map((p) => p.x)) - left,
            height: Math.max(...corners.map((p) => p.y)) - top,
        };
    }
    compact(center, span) {
        const { full } = this;
        const size = this.#projectedBounds(0, 0, span, span);
        const width = Math.min(full.width, size.width);
        const height = Math.min(full.height, size.height);
        const p = this.point(center.x, center.y);
        return {
            x: MinimapSpace.#clamp(p.x - width / 2, full.x, full.x + full.width - width),
            y: MinimapSpace.#clamp(p.y - height / 2, full.y, full.y + full.height - height),
            width, height,
        };
    }
    cameraPoints(viewport) {
        const scale = this.#scale;
        return [[0, 0], [viewport.width, 0], [viewport.width, viewport.height], [0, viewport.height]]
            .map(([x, y]) => {
                const p = viewport.screenToPlaneInto(x, y, {});
                return { x: p.x / scale, y: p.y / scale };
            });
    }
}
