// Manual pan clears the spectated village. A confirmed destruction keeps the
// final impact framed until the authored IC collapse finishes.
export class BattleView {
    #point = null;
    #holdMs;
    #distance;
    constructor(holdMs, distance) { this.#holdMs = holdMs; this.#distance = distance; }
    get tracking() { return this.#point !== null; }
    watch(point) { this.#point = { id: point.id, x: point.x, y: point.y }; }
    clear() { this.#point = null; }
    present(state, target, renderer, sees) {
        if (!this.#point) return;
        if (target?.id === this.#point.id) {
            this.#point.x = target.x;
            this.#point.y = target.y;
        } else if (sees(this.#point) && !state.villages.some(v => v.id === this.#point.id && v.base.hp > 0)) {
            // Hold the last visible impact in frame while the IC powers down.
            this.#point.releaseMs ??= state.elapsedMs + this.#holdMs;
            if (state.elapsedMs < this.#point.releaseMs) renderer.focus(this.#point.x, this.#point.y);
            else this.clear();
            return;
        }
        const margin = Math.min(renderer.viewport.width, renderer.viewport.height) /
            (4 * renderer.camera.zoom);
        // Frame the approach and the encounter, never a single unit whose death changes ownership.
        const dx = state.base.x - this.#point.x, dy = state.base.y - this.#point.y;
        const ratio = Math.min(0.5, margin / Math.max(1, this.#distance(dx, dy)));
        renderer.focus(this.#point.x + dx * ratio, this.#point.y + dy * ratio);
    }
}
