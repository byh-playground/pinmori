import { VillageTerrain } from './village-terrain.js';
import { PathGrid, RouteFinder, deterministicMath as DMath } from './simulation-sdk.js';
export class HullNavigationAtlas {
    #entries = new Map();
    #map;
    #blockedRects;
    #fixedPoint;
    #cellSize;
    #stageOf;
    constructor(map, blockedRects, fixedPoint, cellSize, stageOf) {
        this.#map = map;
        this.#blockedRects = blockedRects;
        this.#fixedPoint = fixedPoint;
        this.#cellSize = cellSize;
        this.#stageOf = stageOf;
    }
    static axis(base, goal) {
        return Math.abs(goal.x - base.x) >= Math.abs(goal.y - base.y) ? 'x' : 'y';
    }
    peek(key) {
        return this.#entries.get(key);
    }
    create(base, blockers = [], axis = 'x') {
        return new HullPassage(
            this.#map,
            this.#blockedRects,
            this.#fixedPoint,
            this.#cellSize,
            this.#stageOf,
            base,
            blockers,
            axis,
        );
    }
    for(base, axis = 'x') {
        const key = (base.compactGrid ? 'compact:' : '') + this.#stageOf(base) + ':' + axis;
        let nav = this.#entries.get(key);
        if (!nav) nav = this.create(base, [], axis);
        else this.#entries.delete(key);
        this.#entries.set(key, nav);
        // At most three neutral hull sizes plus two player sizes, three axes each.
        while (this.#entries.size > 15) this.#entries.delete(this.#entries.keys().next().value);
        return nav;
    }
}
export class HullPassage {
    #cellSize;
    #stageOf;
    constructor(map, blockedRects, fixedPoint, cellSize, stageOf, base, blockers, axis) {
        const terrain = new VillageTerrain({
            width: map.width,
            height: map.height,
            fixedPoint,
            base,
            blockedRects: [...blockedRects, ...blockers],
            landmarks: map.landmarks,
            axis,
        });
        Object.assign(this, { terrain, map, stage: stageOf(base), axis, grid: null, finder: null });
        this.#stageOf = stageOf;
        this.#cellSize = cellSize;
    }
    prepare() {
        if (this.finder) return;
        const { terrain, map } = this;
        this.grid = new PathGrid({
            width: map.width,
            height: map.height,
            cellSize: this.#cellSize,
            passable: (x, y) => terrain.pointClear(x, y),
            passableEdge: (x, y, tx, ty) => terrain.segmentClear(x, y, tx, ty),
        });
        this.finder = new RouteFinder(this.grid);
    }
    #connector(point) {
        const { grid, terrain } = this;
        const cells = grid.openCellsWithin(point.x, point.y, Math.SQRT2 * this.#cellSize, 0);
        let best = -1,
            distance = Infinity;
        for (const cell of cells) {
            const x = grid.centerX(cell),
                y = grid.centerY(cell);
            const d = DMath.hypot(point.x - x, point.y - y);
            if (d < distance && terrain.segmentClear(point.x, point.y, x, y)) {
                best = cell;
                distance = d;
            }
        }
        return best;
    }
    route(base, goal) {
        this.prepare();
        const start = this.#connector(base),
            end = this.#connector(goal);
        const cells = start < 0 || end < 0 ? null : this.finder.find(start, [end]);
        if (!cells) return null;
        const clear = (x, y, tx, ty) => this.terrain.segmentClear(x, y, tx, ty);
        return { cells: this.finder.waypoints(cells, clear), index: 0, stage: this.#stageOf(base), axis: this.axis };
    }
}
