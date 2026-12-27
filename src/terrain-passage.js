import { UnitLocomotion } from './unit-locomotion.js';
import { deterministicMath as DMath, UNREACHED } from './simulation-sdk.js';
import { FP } from './expedition-config.js';
import { FieldMetric } from './field-metrics.js';

export const ESCORT = Object.freeze({
    scan: 900, guard: 250, dangerFloor: 10, pathPreview: 20,
});

export const MARCH = Object.freeze({
    deployment: ESCORT.scan,
    speedMultiplier: 2,
    approach: ESCORT.guard,
});

export const NAVIGATION = {
    cellSize: 40,
    smallRadius: 12,
    largeRadius: 110,
    lookahead: 4,
    bridgeClearance: 50,
};



export class TerrainPassage {
    static #owners = new WeakMap();
    #runtime;
    static for(runtime) {
        let owner = TerrainPassage.#owners.get(runtime);
        if (!owner) { owner = new TerrainPassage(runtime); TerrainPassage.#owners.set(runtime, owner); }
        return owner;
    }
    constructor(runtime) { this.#runtime = runtime; }
    nearbyPosition(x, y, radius, reach, accept) {
        const rt = this.#runtime;
        const { field, surface, motion } = rt;
        if (
            !field.nearestOpen(
                x,
                y,
                radius,
                reach,
                (px, py) => accept(surface.round(px), surface.round(py)),
                motion,
            )
        )
            return false;
        motion.x = surface.round(motion.x);
        motion.y = surface.round(motion.y);
        return true;
    }
    positionFromAnchor(anchor, x, y, radius, minDistance) {
        const rt = this.#runtime;
        const { field, surface, motion } = rt;
        const canPlace = (px, py) =>
            (px - anchor.x) ** 2 + (py - anchor.y) ** 2 >= minDistance ** 2 &&
            field.segmentClear(anchor.x, anchor.y, px, py, radius, null, true, 0);
        surface.advance(anchor.x, anchor.y, x, y, radius, null, false, motion);
        return (
            canPlace(motion.x, motion.y) ||
            TerrainPassage.for(rt).nearbyPosition(motion.x, motion.y, radius, minDistance + NAVIGATION.cellSize, canPlace)
        );
    }
    villageApproach(base, x, y) {
        const rt = this.#runtime;
        const { terrain } = rt.villageNavigation.for(base, 'wide');
        if (terrain.pointClear(x, y)) return { x, y };
        terrain.recover(x, y, rt.motion);
        const point = { x: rt.motion.x, y: rt.motion.y };
        if (FieldMetric.DISTANCE(point, { x, y }) > MARCH.approach || !terrain.pointClear(point.x, point.y))
            return null;
        return point;
    }
    visibleConnector(graph, x, y, radius, gridRadius, component = -1) {
        const rt = this.#runtime;
        const { grid } = graph;
        const reach = Math.SQRT2 * (grid.cellSize + Math.max(0, gridRadius - radius));
        const cells = grid.openCellsWithin(x, y, reach, 0, null, rt.connectors);
        let cell = -1;
        let bestDistance = Infinity;
        for (const candidate of cells) {
            const cx = grid.centerX(candidate);
            const cy = grid.centerY(candidate);
            const distance = (cx - x) ** 2 + (cy - y) ** 2;
            if (
                distance < bestDistance &&
                (component < 0 || graph.component(candidate) === component) &&
                rt.field.segmentClear(x, y, cx, cy, radius, null, true, 0)
            ) {
                cell = candidate;
                bestDistance = distance;
            }
        }
        return cell;
    }
    projectBlockedGoal(goal, radius) {
        const rt = this.#runtime;
        const anchor = goal.anchor;
        if (!anchor || !rt.field.pointClear(anchor.x, anchor.y, radius)) return false;
        rt.surface.advance(anchor.x, anchor.y, goal.x, goal.y, radius, null, false, rt.motion);
        return true;
    }
    terrainRoute(unit, gx, gy) {
        const rt = this.#runtime;
        const radius = unit.radius;
        const large = radius > NAVIGATION.smallRadius;
        const gridRadius = large ? NAVIGATION.largeRadius : NAVIGATION.smallRadius;
        const graph = rt.navigation.graphFor(gridRadius);
        const start = TerrainPassage.for(rt).visibleConnector(graph, unit.x, unit.y, radius, gridRadius);
        if (start < 0) return null;
        const component = graph.component(start);
        const end = TerrainPassage.for(rt).visibleConnector(graph, gx, gy, radius, gridRadius, component);
        if (end < 0) return null;

        const flow = graph.goal(end, 0) || graph.setGoal(end, 0, [end]);
        return flow.distance(start) === UNREACHED ? null : { graph, flow, start };
    }
    canReach(unit, goal) {
        const rt = this.#runtime;
        return (
            rt.field.segmentClear(unit.x, unit.y, goal.x, goal.y, unit.radius, null, true, 0) ||
            (rt.navigation.staticRoutes
                ? rt.navigation.staticRoutes.waypoint(unit, goal.x, goal.y)
                : TerrainPassage.for(rt).terrainRoute(unit, goal.x, goal.y)) !== null
        );
    }
    desiredStep(unit, goal, speed, dtMs) {
        const rt = this.#runtime;
        if (!goal || speed <= 0) return { x: unit.x, y: unit.y };
        const radius = unit.radius;
        let gx = goal.x;
        let gy = goal.y;
        if (rt.field.segmentClear(unit.x, unit.y, gx, gy, radius, null, true, 0))
            return UnitLocomotion.for(unit).directStep(gx, gy, speed, dtMs);
        if (!rt.field.pointClear(gx, gy, radius)) {
            if (!TerrainPassage.for(rt).projectBlockedGoal(goal, radius)) return { x: unit.x, y: unit.y };
            ({ x: gx, y: gy } = rt.motion);
            if (rt.field.segmentClear(unit.x, unit.y, gx, gy, radius, null, true, 0))
                return UnitLocomotion.for(unit).directStep(gx, gy, speed, dtMs);
        }

        if (rt.navigation.staticRoutes) {
            const point = rt.navigation.staticRoutes.waypoint(unit, gx, gy);
            return point ? UnitLocomotion.for(unit).directStep(point.x, point.y, speed, dtMs, 1 / FP) : { x: unit.x, y: unit.y };
        }
        const route = TerrainPassage.for(rt).terrainRoute(unit, gx, gy);
        if (!route) return { x: unit.x, y: unit.y };
        const { graph, flow, start } = route;
        const { grid } = graph;
        // Use the visible entry even when it is also the exit or the first step is occluded.
        let chosen = start;
        for (const next of flow.descend(start, NAVIGATION.lookahead, rt.path)) {
            if (
                !rt.field.segmentClear(
                    unit.x,
                    unit.y,
                    grid.centerX(next),
                    grid.centerY(next),
                    radius,
                    null,
                    true,
                    0,
                )
            )
                break;
            chosen = next;
        }
        return UnitLocomotion.for(unit).directStep(grid.centerX(chosen), grid.centerY(chosen), speed, dtMs, 1 / FP);
    }
}
