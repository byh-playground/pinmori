import { CONFIG, getBuildPreview } from '@game/sim';

// Prefer extending an existing group. A geometrically valid outline alone is
// insufficient: a neighbouring, smaller group may claim one of its cells.
export function buildPatternPlan({ base, buildings }, block, target, size, previous = []) {
    const nextId = buildings.reduce((max, group) => Math.max(max, group.id), 0) + 1;
    // Plan the shape even when saving up. The actual next tap checks live funds.
    const resources = { parts: Infinity, energy: Infinity };
    const order = ({ col, row }) => {
        const index = previous.findIndex(c => c.col === col && c.row === row);
        return index < 0 ? previous.length : index;
    };
    function visit(list, col, row, id = null) {
        const check = getBuildPreview({ base, buildings: list, resources }, block, col, row);
        if (!check.ok || (id !== null && check.chain.buildingId !== id)) return null;
        const { buildingId, cells, type } = check.chain;
        const cell = { col, row };
        if (type === target) return [cell];
        if (cells.length >= size) return null;
        const old = list.find(b => b.id === buildingId);
        const group = { ...(old ?? { col, row, id: nextId }), type, cells,
            invested: CONFIG.buildings[type].cost };
        const draft = list.filter(b => b !== old).concat(group);
        const neighbors = [];
        for (const offset of cells) {
            for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
                neighbors.push({ col: group.col + offset.col + dx, row: group.row + offset.row + dy });
            }
        }
        for (const next of neighbors.sort((a, b) => order(a) - order(b))) {
            const rest = visit(draft, next.col, next.row, group.id);
            if (rest) return [cell, ...rest];
        }
        return null;
    }
    const starts = [];
    for (let row = base.rows - 1; row >= 0; row--) {
        for (let col = 0; col < base.cols; col++) {
            const check = getBuildPreview({ base, buildings, resources }, block, col, row);
            if (check.ok && check.chain.cells.length <= size)
                starts.push({ col, row, count: check.chain.cells.length });
        }
    }
    for (const start of starts.sort((a, b) => order(a) - order(b) || b.count - a.count)) {
        const path = visit(buildings, start.col, start.row);
        if (path) return { path };
    }
    return null;
}
