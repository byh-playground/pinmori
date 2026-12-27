import { deterministicMath as DMath } from './simulation-sdk.js';
import { pointSegmentDistance } from './simulation-sdk.js';
import { hullDistance, hullExterior, hullSegmentDistance } from './village-footprint.js';

const direction = (angle) => ({ x: DMath.cos(angle), y: DMath.sin(angle) });

export function createBossStrikeShape(area) {
    if (area?.shape === 'line') {
        return {
            ...area,
            axis: direction(area.angle),
            heightRadius: area.width,
            broadRadius: area.radius + area.width,
        };
    }
    if (area?.shape === 'fan') {
        return {
            ...area,
            axis: direction(area.angle),
            sides: [direction(area.angle - area.halfAngle), direction(area.angle + area.halfAngle)],
            edgeCos: DMath.cos(area.halfAngle),
            heightRadius: area.radius,
            broadRadius: area.radius,
        };
    }
    return null;
}

function distanceToAxis(target, origin, axis, length) {
    const tx = origin.x + axis.x * length;
    const ty = origin.y + axis.y * length;
    return target.isCore
        ? hullSegmentDistance(target, origin.x, origin.y, tx, ty)
        : pointSegmentDistance(target.x, target.y, origin.x, origin.y, tx, ty);
}

export function bossStrikeTouches(shape, target, sliceRadius) {
    const bodyRadius = target.isCore ? 0 : target.radius;
    if (shape.shape === 'line') {
        return distanceToAxis(target, shape, shape.axis, shape.radius) <= sliceRadius + bodyRadius;
    }

    if (target.isCore && hullDistance(target, shape) <= 0) return true;
    const point = target.isCore ? hullExterior(target, shape) : target;
    const dx = point.x - shape.x;
    const dy = point.y - shape.y;
    const distance = DMath.hypot(dx, dy);
    if (dx * shape.axis.x + dy * shape.axis.y >= distance * shape.edgeCos &&
        distance <= sliceRadius + bodyRadius) return true;

    // An actor can touch either radial edge with its collider while its center is outside the fan.
    return shape.sides.some((axis) => distanceToAxis(target, shape, axis, sliceRadius) <= bodyRadius);
}
