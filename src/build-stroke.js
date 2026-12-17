// Presentation-only construction stroke. Every actual command still goes through
// the existing authority and the same placement rule used for a single cell.
export class BuildStroke {
    #previous = null;
    #crossed = new Map();
    accepted = [];
    cost = 0;

    constructor(pointerId, buildingType) {
        this.pointerId = pointerId;
        this.buildingType = buildingType;
    }

    sample(x, y, cellAt) {
        const previous = this.#previous ?? { x, y };
        this.#previous = { x, y };
        const dx = x - previous.x;
        const dy = y - previous.y;
        // A fast pointer may skip whole cells between events. Subsample the
        // screen segment before projecting onto the same deck used for taps.
        const steps = Math.min(2048, Math.max(1, Math.ceil(Math.hypot(dx, dy) / 3)));
        for (let i = 1; i <= steps; i++) {
            const cell = cellAt(previous.x + (dx * i) / steps, previous.y + (dy * i) / steps);
            if (!cell?.inBounds) continue;
            const key = `${cell.col},${cell.row}`;
            if (!this.#crossed.has(key)) this.#crossed.set(key, { col: cell.col, row: cell.row });
        }
    }

    update({ base, buildings, resources }, inspect) {
        const draft = { base, resources: { ...resources }, buildings: buildings.slice() };
        let nextId = draft.buildings.reduce((max, building) => Math.max(max, building.id), 0) + 1;
        this.accepted = [];
        this.cost = 0;
        for (const cell of this.#crossed.values()) {
            const check = inspect(draft, this.buildingType, cell.col, cell.row);
            if (!check.ok) continue;
            const { chain, cost, w, h } = check;
            const index = draft.buildings.findIndex(({ id }) => id === chain.buildingId);
            const old = draft.buildings[index];
            const building = {
                ...(old ?? { ...cell, w, h, id: nextId++, progress: 0 }),
                type: chain.type,
                cells: chain.cells,
                invested: {
                    parts: (old?.invested.parts ?? 0) + cost.parts,
                    energy: (old?.invested.energy ?? 0) + cost.energy,
                },
            };
            if (old) draft.buildings[index] = building;
            else draft.buildings.push(building);
            draft.resources.parts -= cost.parts;
            draft.resources.energy -= cost.energy;
            this.cost += cost.parts;
            this.accepted.push(cell);
        }
    }
}
