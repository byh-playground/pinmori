export class FieldPointers {
    #points = new Map();
    #distance = 0;
    #center = null;
    #suppressed = null;
    #hypot;
    #slop;
    #hoverWorld = null;
    #hoveredCell = null;
    constructor(hypot, dragSlop) {
        this.#hypot = hypot;
        this.#slop = dragSlop;
    }
    get hoveredCell() { return this.#hoveredCell; }
    get renderHover() { return this.#hoveredCell || this.#hoverWorld; }
    hover(point) { this.#hoverWorld = point; }
    hoverCell(col, row) { this.#hoveredCell = { col, row }; }
    clearCell() { this.#hoveredCell = null; }
    clearHover() { this.#hoverWorld = this.#hoveredCell = null; }

    get size() {
        return this.#points.size;
    }
    get(id) {
        return this.#points.get(id);
    }
    begin(id, x, y, button) {
        this.#suppressed = null;
        this.#points.set(id, { x, y, startX: x, startY: y, button, dragged: false });
        this.#resetPinch();
    }
    markPinch() {
        for (const point of this.#points.values()) point.pinched = true;
    }
    move(id, x, y) {
        const point = this.#points.get(id);
        if (!point) return;
        point.dx = x - point.x;
        point.dy = y - point.y;
        point.x = x;
        point.y = y;
        if (this.#hypot(x - point.startX, y - point.startY) > this.#slop) point.dragged = true;
        return point;
    }
    projectPinch(renderer) {
        const [a, b] = this.#points.values();
        const distance = this.#hypot(a.x - b.x, a.y - b.y),
            center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (this.#distance > 0) renderer.zoomBy(distance / this.#distance, center.x, center.y);
        if (this.#center) renderer.pan(center.x - this.#center.x, center.y - this.#center.y);
        this.#distance = distance;
        this.#center = center;
    }
    suppress(id) {
        this.#suppressed = id;
    }
    consumeSuppressed(id) {
        if (this.#suppressed !== id) return false;
        this.#suppressed = null;
        return true;
    }
    end(id) {
        this.#points.delete(id);
        this.#resetPinch();
    }
    release() {
        this.#points.clear();
        this.#resetPinch();
    }
    #resetPinch() {
        this.#distance = 0;
        this.#center = null;
    }
}
