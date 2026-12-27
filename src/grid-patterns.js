export function touchesCell(group, col, row) {
    const x = col - group.col;
    const y = row - group.row;
    return group.cells.some(cell => Math.abs(cell.col - x) + Math.abs(cell.row - y) === 1);
}

export function occupiesCell(building, col, row) {
    const x = col - building.col;
    const y = row - building.row;
    if (building.cells) return building.cells.some((cell) => cell.col === x && cell.row === y);
    return x >= 0 && y >= 0 && x < building.w && y < building.h;
}
