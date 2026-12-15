// Coordinates are offsets from the first block, which remains the group's anchor.
export const shape = (...points) =>
    Object.freeze(points.map(([col, row]) => Object.freeze({ col, row })));

export function touchesCell(group, col, row) {
    const x = col - group.col;
    const y = row - group.row;
    return group.cells.some(cell => Math.abs(cell.col - x) + Math.abs(cell.row - y) === 1);
}

function shapeKey(cells) {
    let left = Infinity;
    let top = Infinity;
    for (const { col, row } of cells) {
        left = Math.min(left, col);
        top = Math.min(top, row);
    }
    return cells
        .map(({ col, row }) => (col - left) + ',' + (row - top))
        .sort()
        .join('|');
}

// Compile a family of grid patterns once. Rotation and reflection affect only
// lookup keys. The actual cells keep their construction order and anchor.
export function compilePatterns(patterns) {
    const maxCells = Math.max(...Object.values(patterns).map(cells => cells.length));
    const variants = new Map();
    function register(cells, type) {
        const key = shapeKey(cells);
        if (variants.has(key) && variants.get(key) !== type)
            throw new Error('Duplicate grid pattern: ' + type);
        variants.set(key, type);
    }
    for (const [type, canonical] of Object.entries(patterns)) {
        let cells = canonical;
        for (let turn = 0; turn < 4; turn++) {
            register(cells, type);
            register(cells.map(({ col, row }) => ({ col: -col, row })), type);
            cells = cells.map(({ col, row }) => ({ col: -row, row: col }));
        }
    }

    function classify(cells) {
        if (!Array.isArray(cells) || !cells.length || cells.length > maxCells) return null;
        for (const cell of cells) {
            if (!Number.isSafeInteger(cell?.col) || !Number.isSafeInteger(cell?.row)) return null;
        }
        return variants.get(shapeKey(cells)) ?? null;
    }

    const single = shape([0, 0]);
    const initialType = classify(single);
    if (!initialType) throw new Error('Grid patterns require a single-cell starting shape');

    function canExtend(group) {
        return group.cells?.length > 0 && group.cells.length < maxCells &&
            Object.hasOwn(patterns, group.type);
    }

    function nextGroup(buildings, col, row) {
        // Compare original group sizes. The oldest ID wins ties across replicas.
        let best = null;
        let bestSize = Infinity;
        for (const group of buildings) {
            if (!canExtend(group)) continue;
            const size = group.cells.length;
            if (size > bestSize || (size === bestSize && group.id >= best.buildingId)) continue;
            if (!touchesCell(group, col, row)) continue;
            const cells = [...group.cells, { col: col - group.col, row: row - group.row }];
            const type = classify(cells);
            if (!type) continue;
            bestSize = size;
            best = { buildingId: group.id, type, cells };
        }
        return best ?? { buildingId: null, type: initialType, cells: [{ col: 0, row: 0 }] };
    }
    return { canExtend, classify, nextGroup };
}

export function occupiesCell(building, col, row) {
    const x = col - building.col;
    const y = row - building.row;
    if (building.cells) return building.cells.some((cell) => cell.col === x && cell.row === y);
    return x >= 0 && y >= 0 && x < building.w && y < building.h;
}
