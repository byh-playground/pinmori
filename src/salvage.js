// Resource lifecycle is shared by the simulation, render scene and map/UI.
export function hasSalvage(node) {
    return !node.delivered && node.parts > 0;
}

export function presentSalvage(node) {
    return !node.delivered && (node.parts > 0 || node.deposit !== undefined);
}
