// Stable local slots on expanding rectangular rings outside the village hull.
// Slot spacing uses the largest resident collision radius, not sprite size.
function gcd(a, b) {
    while (b) [a, b] = [b, a % b];
    return a;
}
function perimeter(halfWidth, halfHeight, pitch) {
    const cols = Math.max(1, Math.floor(2 * halfWidth / pitch));
    const rows = Math.max(1, Math.floor(2 * halfHeight / pitch));
    const dx = 2 * halfWidth / cols;
    const dy = 2 * halfHeight / rows;
    const points = [];
    for (let i = 0; i <= cols; i++) points.push({ x: -halfWidth + i * dx, y: -halfHeight });
    for (let i = 1; i <= rows; i++) points.push({ x: halfWidth, y: -halfHeight + i * dy });
    for (let i = 1; i <= cols; i++) points.push({ x: halfWidth - i * dx, y: halfHeight });
    for (let i = 1; i < rows; i++) points.push({ x: -halfWidth, y: halfHeight - i * dy });
    return points;
}
export function buildRallySlots(halfWidth, halfHeight, radius, gap, clearance, count) {
    const pitch = radius * 2 + gap;
    const offsets = [];
    for (let margin = Math.max(clearance, radius + gap); offsets.length < count; margin += pitch) {
        const ring = perimeter(halfWidth + margin, halfHeight + margin, pitch);
        // A coprime stride distributes even a partially occupied ring around all sides.
        let stride = Math.max(1, Math.round(ring.length * ((3 - Math.sqrt(5)) / 2)));
        while (gcd(stride, ring.length) !== 1) stride++;
        for (let i = 0; i < ring.length; i++) offsets.push(ring[(i * stride) % ring.length]);
    }
    return offsets;
}
