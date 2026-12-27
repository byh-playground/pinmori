// A drag identifies a footprint. Only the player's subsequent choice identifies the building.
const lines = [
    Object.freeze([]),
    Object.freeze(['barracks', 'socket']),
    Object.freeze(['range', 'orbit']),
    Object.freeze(['piercerHall', 'shieldHall', 'generator', 'capacitorTurret']),
    Object.freeze(['chargerHall', 'missileTurret']),
];
const square = Object.freeze(['repairHall', 'electricHall', 'radar', 'coilTurret']);
const medium = Object.freeze(['artilleryHall', 'engine']);
const large = Object.freeze(['bomberHall', 'magnet']);

export class GridRectangle {
    static between(a, b) {
        return {
            col: Math.min(a.col, b.col),
            row: Math.min(a.row, b.row),
            w: Math.abs(a.col - b.col) + 1,
            h: Math.abs(a.row - b.row) + 1,
        };
    }
    static cells(w, h) {
        if (!FacilityRecipe.types(w, h).length) return [];
        return Array.from({ length: w * h }, (_, i) => ({ col: i % w, row: Math.floor(i / w) }));
    }
}

export class FacilityRecipe {
    static #ordinary(w, h) {
        if (!Number.isInteger(w) || !Number.isInteger(h)) return lines[0];
        if (w === 2 && h === 2) return square;
        if (Math.min(w, h) === 2 && Math.max(w, h) === 3) return medium;
        if (Math.min(w, h) === 2 && Math.max(w, h) === 4) return large;
        if (Math.min(w, h) !== 1) return lines[0];
        return lines[Math.max(w, h)] ?? lines[0];
    }
    // New placements always anchor at the top left, independent of drag direction.
    static fits(type, cells) {
        if (!Array.isArray(cells) || !cells.length || cells.length > 24) return false;
        const last = cells[cells.length - 1];
        if (!Number.isInteger(last?.col) || !Number.isInteger(last?.row)) return false;
        const w = last.col + 1;
        const h = last.row + 1;
        if (cells.length !== w * h || !FacilityRecipe.types(w, h).includes(type)) return false;
        for (let i = 0; i < cells.length; i++) {
            if (cells[i]?.col !== i % w || cells[i].row !== Math.floor(i / w)) return false;
        }
        return true;
    }
    static #machines(w, h) {
        return (
            machinePlans.find(([short, long]) => short * 2 === Math.min(w, h) && long * 2 === Math.max(w, h))?.[2] ?? []
        );
    }
    static types(w, h) {
        if (!Number.isInteger(w) || !Number.isInteger(h)) return [];
        return [...FacilityRecipe.#ordinary(w, h), ...FacilityRecipe.#machines(w, h)];
    }
}

export const machinePlans = [
    [1, 1, ['ram', 'boost']],
    [1, 2, ['saw', 'vertical', 'flip']],
    [1, 3, ['wire', 'bar', 'drum']],
    [2, 2, ['hammer', 'claw', 'crusher']],
    [2, 3, ['arm', 'ring']],
];

export const rectangleSizes = [
    [1, 1],
    [1, 2],
    [1, 3],
    [1, 4],
    [2, 2],
    [2, 3],
    ...machinePlans.slice(1).map(([w, h]) => [2 * w, 2 * h]),
];
