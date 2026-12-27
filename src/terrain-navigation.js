import { PathGrid, PortalGraph } from './simulation-sdk.js';
import { StaticObstacleRoutes } from './static-obstacle-routes.js';

export class TerrainNavigation {
    static #byMap = new WeakMap();
    #map;
    #field;
    #cellSize;
    #largeRadius;
    #shared;
    #graphs = new Map();
    #possibleContact;

    static forMap(map, field, options, staticBoard) {
        if (!staticBoard) return new TerrainNavigation(map, field, options, false);
        let navigation = TerrainNavigation.#byMap.get(map);
        if (!navigation) {
            navigation = new TerrainNavigation(map, field, options, true);
            TerrainNavigation.#byMap.set(map, navigation);
        }
        return navigation;
    }

    constructor(map, field, { cellSize, largeRadius }, shared) {
        this.#map = map;
        this.#field = field;
        this.#cellSize = cellSize;
        this.#largeRadius = largeRadius;
        this.#shared = shared;
        this.staticRoutes = shared ? new StaticObstacleRoutes(map, field) : null;
    }
    // Mark the cells where a point or an adjacent edge could touch a landmark or
    // the map boundary. The square padding covers both axes of a diagonal edge.
    // The extra unit includes GameKit's default point-clearance margin.
    static #contactMask({ width, height, landmarks, terrainWalls = [] }, cellSize, maxRadius) {
        const cols = width / cellSize;
        const rows = height / cellSize;
        const possibleContact = new Uint8Array(cols * rows);
        const border = Math.ceil(maxRadius / cellSize);
        for (let row = 0; row < rows; row++) {
            const start = row * cols;
            if (row < border || row >= rows - border) {
                possibleContact.fill(1, start, start + cols);
            } else {
                possibleContact.fill(1, start, start + border);
                possibleContact.fill(1, start + cols - border, start + cols);
            }
        }
        const pad = maxRadius + cellSize + 1;
        const mark = (x, y, right, bottom) => {
            const minCol = Math.max(0, Math.floor((x - pad) / cellSize));
            const maxCol = Math.min(cols - 1, Math.floor((right + pad) / cellSize));
            const minRow = Math.max(0, Math.floor((y - pad) / cellSize));
            const maxRow = Math.min(rows - 1, Math.floor((bottom + pad) / cellSize));
            for (let row = minRow; row <= maxRow; row++)
                possibleContact.fill(1, row * cols + minCol, row * cols + maxCol + 1);
        };
        for (const { x, y, r } of landmarks) mark(x - r, y - r, x + r, y + r);
        for (const { x, y, w, h } of terrainWalls) mark(x, y, x + w, y + h);
        return possibleContact;
    }

    graphFor(radius) {
        let graph = this.#graphs.get(radius);
        if (graph) return graph;

        if (this.#shared)
            this.#possibleContact ??= TerrainNavigation.#contactMask(this.#map, this.#cellSize, this.#largeRadius);
        const passable = (x, y, cell) => this.#possibleContact?.[cell] === 0 || this.#field.pointClear(x, y, radius);
        const passableEdge = (x, y, tx, ty, from, to) =>
            (this.#possibleContact?.[from] === 0 &&
                this.#possibleContact[to] === 0 &&
                Math.abs(tx - x) <= this.#cellSize &&
                Math.abs(ty - y) <= this.#cellSize) ||
            this.#field.segmentClear(x, y, tx, ty, radius, null, true, 0);
        graph = new PortalGraph(
            new PathGrid({
                width: this.#map.width,
                height: this.#map.height,
                cellSize: this.#cellSize,
                passable,
                passableEdge,
            }),
        );
        this.#graphs.set(radius, graph);
        return graph;
    }
}
