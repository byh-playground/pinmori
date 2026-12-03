// Minimap presentation space; the renderer's projection is the only orientation source.
export function createMinimapSpace(projection, scale, bounds) {
    const point = (x, y) => {
        const p = projection.projectInto(x, y, 0, {});
        return { x: p.x / scale, y: p.y / scale };
    };
    const world = (x, y) => projection.groundInto(x * scale, y * scale, {});
    const origin = point(0, 0);
    const axisX = point(scale, 0);
    const axisY = point(0, scale);
    const matrix = [
        axisX.x - origin.x, axisX.y - origin.y,
        axisY.x - origin.x, axisY.y - origin.y, origin.x, origin.y,
    ];
    const projectedBounds = (x, y, w, h) => {
        const corners = [point(x, y), point(x + w, y), point(x + w, y + h), point(x, y + h)];
        const left = Math.min(...corners.map((p) => p.x));
        const top = Math.min(...corners.map((p) => p.y));
        return {
            x: left, y: top,
            width: Math.max(...corners.map((p) => p.x)) - left,
            height: Math.max(...corners.map((p) => p.y)) - top,
        };
    };
    const full = projectedBounds(bounds.x, bounds.y, bounds.w, bounds.h);
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    const compact = (center, span) => {
        const size = projectedBounds(0, 0, span, span);
        const width = Math.min(full.width, size.width);
        const height = Math.min(full.height, size.height);
        const p = point(center.x, center.y);
        return {
            x: clamp(p.x - width / 2, full.x, full.x + full.width - width),
            y: clamp(p.y - height / 2, full.y, full.y + full.height - height),
            width, height,
        };
    };
    const contains = (p) =>
        p.x >= bounds.x - 1e-6 && p.x <= bounds.x + bounds.w + 1e-6 &&
        p.y >= bounds.y - 1e-6 && p.y <= bounds.y + bounds.h + 1e-6;
    const cameraPoints = (viewport) =>
        [[0, 0], [viewport.width, 0], [viewport.width, viewport.height], [0, viewport.height]]
            .map(([x, y]) => {
                const p = viewport.screenToPlaneInto(x, y, {});
                return { x: p.x / scale, y: p.y / scale };
            });
    return { point, world, matrix, full, compact, contains, cameraPoints };
}

export const minimapViewBox = ({ x, y, width, height }) =>
    [x, y, width, height].map((value) => value.toFixed(4)).join(' ');
