import { deterministicMath as DMath } from './simulation-sdk.js';
// Static open boards route around the actual obstacle boundaries. A tiny
// visibility graph avoids a cold full-board grid/portal rebuild in a sim tick.
const CLEARANCE = 3;
const CIRCLE_POINTS = 12;
const DESTINATION_CACHE_SIZE = 24;
const STEP_EPSILON = 0.02;

class ObstacleGraph {
    static #distance(a, b) { return DMath.hypot(a.x - b.x, a.y - b.y); }
    constructor(map, field, radius) {
        this.field = field;
        this.radius = radius;
        this.points = [];
        const pad = radius + CLEARANCE;
        for (const { x, y, w, h } of map.terrainWalls ?? [])
            for (const [dx, dy] of [[-pad, -pad], [w + pad, -pad], [w + pad, h + pad], [-pad, h + pad]])
                this.add(x + dx, y + dy);
        for (const { x, y, r } of map.landmarks) {
            // Circumscribed polygon: its edges, not just vertices, clear the circle.
            const reach = (r + pad) / DMath.cos(Math.PI / CIRCLE_POINTS);
            for (let i = 0; i < CIRCLE_POINTS; i++) {
                const angle = i * 2 * Math.PI / CIRCLE_POINTS;
                this.add(x + DMath.cos(angle) * reach, y + DMath.sin(angle) * reach);
            }
        }
        this.edges = this.points.map(() => []);
        for (let i = 0; i < this.points.length; i++) {
            const a = this.points[i];
            for (let j = i + 1; j < this.points.length; j++) {
                const b = this.points[j];
                if (!this.clear(a, b, radius)) continue;
                const length = ObstacleGraph.#distance(a, b);
                this.edges[i].push([j, length]);
                this.edges[j].push([i, length]);
            }
        }
        this.cache = new Map();
    }

    add(x, y) {
        if (this.field.pointClear(x, y, this.radius)) this.points.push({ x, y });
    }

    clear(a, b, radius) {
        return this.field.segmentClear(a.x, a.y, b.x, b.y, radius, null, true, 0);
    }

    distances(goal, radius) {
        const key = `${goal.x}:${goal.y}:${radius}`;
        const cached = this.cache.get(key);
        if (cached) return cached;
        const points = this.points;
        const best = new Float64Array(points.length);
        const visited = new Uint8Array(points.length);
        for (let i = 0; i < points.length; i++)
            best[i] = this.clear(points[i], goal, radius) ? ObstacleGraph.#distance(points[i], goal) : Infinity;
        for (;;) {
            let next = -1, length = Infinity;
            for (let i = 0; i < points.length; i++)
                if (!visited[i] && best[i] < length) { next = i; length = best[i]; }
            if (next < 0) break;
            visited[next] = 1;
            for (const [to, cost] of this.edges[next])
                if (length + cost < best[to]) best[to] = length + cost;
        }
        if (this.cache.size >= DESTINATION_CACHE_SIZE) this.cache.delete(this.cache.keys().next().value);
        this.cache.set(key, best);
        return best;
    }

    waypoint(from, x, y) {
        const radius = from.radius;
        const best = this.distances({ x, y }, radius);
        let chosen = null, score = Infinity;
        for (let i = 0; i < this.points.length; i++) {
            const point = this.points[i];
            const firstLeg = ObstacleGraph.#distance(from, point);
            const candidate = firstLeg + best[i];
            if (firstLeg < STEP_EPSILON || candidate >= score || !this.clear(from, point, radius)) continue;
            chosen = point;
            score = candidate;
        }
        return chosen;
    }
}

export class StaticObstacleRoutes {
    constructor(map, field) {
        this.map = map;
        this.field = field;
        this.graphs = new Map();
    }

    waypoint(from, x, y) {
        // Use the actual body size rounded only to the next integer. This
        // leaves narrow gaps available to medium troops without a 110u proxy.
        const radius = Math.ceil(from.radius);
        let graph = this.graphs.get(radius);
        if (!graph) {
            graph = new ObstacleGraph(this.map, this.field, radius);
            this.graphs.set(radius, graph);
            if (this.graphs.size > 8) this.graphs.delete(this.graphs.keys().next().value);
        }
        return graph.waypoint(from, x, y);
    }
}
