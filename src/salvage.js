// Resource lifecycle is shared by the simulation, render scene and map/UI.
export function hasSalvage(node) {
    return !node.delivered && node.parts > 0;
}

export function presentSalvage(node) {
    return !node.delivered && (node.parts > 0 || node.deposit !== undefined);
}

// A storage optimisation must not relocate a reward to another board, consume
// a reserved load, or turn an ordinary pile into a fixed deposit/challenge cache.
export function findSalvageMerge(nodes, x, y, radius, sameBoard) {
    let best = null;
    let bestDistance = radius * radius;
    for (const node of nodes) {
        if (!hasSalvage(node) || node.force !== 1 || node.carriers.length ||
            node.deposit !== undefined || node.challengeSite !== undefined) continue;
        const distance = (node.x - x) ** 2 + (node.y - y) ** 2;
        if (distance > bestDistance || !sameBoard(node)) continue;
        if (!best || distance < bestDistance || node.id < best.id) {
            best = node;
            bestDistance = distance;
        }
    }
    return best;
}
