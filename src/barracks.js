// Coordinates are offsets from the first block, which remains the group's anchor.
const shape = (...points) =>
    Object.freeze(points.map(([col, row]) => Object.freeze({ col, row })));

export const BARRACKS_SHAPES = Object.freeze({
    barracks: shape([0, 0]),
    range: shape([0, 0], [1, 0]),
    piercerHall: shape([0, 0], [1, 0], [2, 0]),
    shieldHall: shape([0, 0], [1, 0], [0, 1]),
    chargerHall: shape([0, 0], [1, 0], [2, 0], [3, 0]),
    repairHall: shape([0, 0], [1, 0], [0, 1], [1, 1]),
    artilleryHall: shape([0, 0], [1, 0], [2, 0], [1, 1]),
    electricHall: shape([0, 0], [1, 0], [1, 1], [2, 1]),
    bomberHall: shape([0, 0], [0, 1], [0, 2], [1, 2]),
});

// Index all rotations and reflections once. Only the lookup key is normalized,
// so a reversed build order never changes the pivot or the occupied cells.
export const MAX_BARRACKS_CELLS = Math.max(
    ...Object.values(BARRACKS_SHAPES).map((cells) => cells.length),
);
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

const variants = new Map();
for (const [type, canonical] of Object.entries(BARRACKS_SHAPES)) {
    let cells = canonical;
    for (let turn = 0; turn < 4; turn++) {
        variants.set(shapeKey(cells), type);
        variants.set(shapeKey(cells.map(({ col, row }) => ({ col: -col, row }))), type);
        cells = cells.map(({ col, row }) => ({ col: -row, row: col }));
    }
}

export function barracksType(cells) {
    if (!Array.isArray(cells) || !cells.length || cells.length > MAX_BARRACKS_CELLS) return null;
    for (const cell of cells) {
        if (!Number.isSafeInteger(cell?.col) || !Number.isSafeInteger(cell?.row)) return null;
    }
    return variants.get(shapeKey(cells)) ?? null;
}

// Called for an empty, valid cell. Only the currently open group participates.
export function nextBarracks(buildings, col, row) {
    const group = buildings.find((building) => building.open);
    if (group) {
        const x = col - group.col;
        const y = row - group.row;
        // Most grid previews are far away. Only classify an edge-adjacent placement.
        if (group.cells.some((cell) => Math.abs(cell.col - x) + Math.abs(cell.row - y) === 1)) {
            const cells = [...group.cells, { col: x, row: y }];
            const type = barracksType(cells);
            if (type) {
                return { buildingId: group.id, type, cells, open: cells.length < MAX_BARRACKS_CELLS };
            }
        }
    }
    return { buildingId: null, type: 'barracks', cells: [{ col: 0, row: 0 }], open: true };
}

export function occupiesCell(building, col, row) {
    const x = col - building.col;
    const y = row - building.row;
    if (building.cells) return building.cells.some((cell) => cell.col === x && cell.row === y);
    return x >= 0 && y >= 0 && x < building.w && y < building.h;
}
