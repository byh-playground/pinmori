// Presentation-only construction stroke. Every actual command still goes through
// the existing authority and the same placement rule used for a single cell.
//
// One stroke builds one combination only: the first accepted cell fixes the
// group (an existing adjacent group, or the new group it starts), and later
// cells join the preview only when they extend that same group into a valid
// pattern. Cells outside the combination never enter the preview, so a long
// drag cannot paint past the shape into the next building. Dragging back
// along the stroke shrinks the preview; returning to the first cell and
// releasing builds that single cell. There is no cancel gesture: a mistaken
// building is removed with demolition instead.
export class BuildStroke {
    #previous = null;
    #origin = null;
    #path = [];
    accepted = [];
    cost = 0;
    // Building type the previewed combination becomes on release, so the
    // pattern table can highlight that row while the shape is dragged.
    resultType = null;
    replacesSquad = false;
    dragged = false;

    constructor(pointerId, buildingType, dragSlop) {
        this.pointerId = pointerId;
        this.buildingType = buildingType;
        this.dragSlop = dragSlop;
    }

    samplePointer({ x, y, originalEvent }, cellAt) {
        for (const point of originalEvent?.getCoalescedEvents?.() ?? []) {
            if (Number.isFinite(point.clientX) && Number.isFinite(point.clientY))
                this.#sample(point.clientX, point.clientY, cellAt);
        }
        this.#sample(x, y, cellAt);
    }

    #sample(x, y, cellAt) {
        this.#origin ??= { x, y };
        if (Math.hypot(x - this.#origin.x, y - this.#origin.y) > this.dragSlop)
            this.dragged = true;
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
            const at = this.#path.findIndex(
                (entry) => entry.col === cell.col && entry.row === cell.row,
            );
            // Re-entering a cell already on the stroke walks the preview back
            // to that cell instead of painting over it again.
            if (at >= 0) this.#path.length = at + 1;
            else this.#path.push({ col: cell.col, row: cell.row });
        }
    }

    update({ base, buildings, resources }, inspect) {
        const draft = { base, resources: { ...resources }, buildings: buildings.slice() };
        let nextId = draft.buildings.reduce((max, building) => Math.max(max, building.id), 0) + 1;
        this.accepted = [];
        this.cost = 0;
        this.resultType = null;
        this.replacesSquad = false;
        // The first accepted cell fixes which single group this stroke may
        // extend. A later cell that would start or join a different group is
        // outside the combination and stays out of the preview.
        let groupId = null;
        for (const cell of this.#path) {
            const check = inspect(draft, this.buildingType, cell.col, cell.row);
            if (!check.ok) continue;
            const { chain, cost, w, h } = check;
            if (groupId === null) groupId = chain.buildingId ?? nextId;
            else if (chain.buildingId !== groupId) continue;
            const index = draft.buildings.findIndex(({ id }) => id === chain.buildingId);
            const old = draft.buildings[index];
            if (check.replacesSquad && buildings.some(({ id, progress }) => id === chain.buildingId && progress >= 1))
                this.replacesSquad = true;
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
            this.resultType = chain.type;
            this.accepted.push(cell);
        }
    }
}
