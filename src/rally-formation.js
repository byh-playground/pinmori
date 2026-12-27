// Local slots rotate with the deck. A squad owns the edge facing its facility,
// with a preference for the same row/column even when several squads share it.
export class RallyFormation {
    static #edge(base, building) {
        const x = (2 * building.col + building.w - base.cols) / base.cols;
        const y = (2 * building.row + building.h - base.rows) / base.rows;
        if (Math.abs(x) >= Math.abs(y)) return { side: x >= 0 ? 0 : 2, anchor: y };
        return { side: y >= 0 ? 1 : 3, anchor: x };
    }

    static #place(offsets, soldiers, side, { halfWidth, halfHeight }, clearance, pitch) {
        if (!soldiers.length) return;
        const vertical = side % 2 === 0;
        const direction = side < 2 ? 1 : -1;
        const width = vertical ? halfWidth : halfHeight;
        const height = vertical ? halfHeight : halfWidth;
        // Keep the corners empty so adjoining edges and consecutive rows stay a pitch apart.
        const slots = [];
        for (let depth = 0; slots.length < soldiers.length; depth += pitch) {
            const extent = height + clearance + depth;
            const count = Math.max(1, Math.floor((2 * extent) / pitch) - 1);
            for (let i = 0; i < count; i++) {
                slots.push({ depth, tangent: (i - (count - 1) / 2) * pitch });
            }
        }
        // Allocate one soldier per squad per pass, so adjacent facilities share the front row.
        soldiers.sort((a, b) => a.rank - b.rank || a.anchor - b.anchor || a.id - b.id);
        for (const { id, anchor } of soldiers) {
            const target = anchor * height;
            let best = 0;
            let distance = Infinity;
            for (let i = 0; i < slots.length; i++) {
                const { depth, tangent } = slots[i];
                if (depth * depth > distance) break;
                const score = depth * depth + (tangent - target) ** 2;
                if (score < distance) {
                    best = i;
                    distance = score;
                }
            }
            const { tangent, depth } = slots.splice(best, 1)[0];
            const normal = direction * (width + clearance + depth);
            offsets.set(id, vertical ? { x: normal, y: tangent } : { x: tangent, y: normal });
        }
    }

    static #matches(previous, units, buildings) {
        if (previous.units.length !== units.length || previous.buildings.length !== buildings.length)
            return false;
        for (let i = 0; i < units.length; i++) {
            const a = units[i];
            const b = previous.units[i];
            if (a.id !== b.id || a.formationSlot !== b.formationSlot || a.buildingId !== b.buildingId)
                return false;
        }
        for (let i = 0; i < buildings.length; i++) {
            const a = buildings[i];
            const b = previous.buildings[i];
            if (a.id !== b.id || a.col !== b.col || a.row !== b.row || a.w !== b.w || a.h !== b.h)
                return false;
        }
        return true;
    }

    static layout({ base, buildings }, units, shape, radius, follow, previous) {
        if (
            previous?.radius === radius &&
            previous.width === shape.halfWidth &&
            previous.height === shape.halfHeight &&
            RallyFormation.#matches(previous, units, buildings)
        )
            return previous;

        const edges = new Map(buildings.map((b) => [b.id, RallyFormation.#edge(base, b)]));
        const sides = [[], [], [], []];
        const ranks = new Map();
        const ordered = units.slice().sort((a, b) => a.formationSlot - b.formationSlot || a.id - b.id);
        for (const { id, buildingId, formationSlot } of ordered) {
            // Scripted formations without facilities guard the four sides evenly.
            const edge = edges.get(buildingId);
            const side = edge?.side ?? (formationSlot ?? id) % sides.length;
            const rank = ranks.get(buildingId) ?? 0;
            sides[side].push({ id, rank, anchor: edge?.anchor ?? 0 });
            ranks.set(buildingId, rank + 1);
        }

        const pitch = 2 * radius + follow.bodyGap;
        const clearance = Math.max(follow.hullClearance, radius + follow.bodyGap);
        const offsets = new Map();
        for (const [side, soldiers] of sides.entries()) {
            RallyFormation.#place(offsets, soldiers, side, shape, clearance, pitch);
        }
        return {
            offsets,
            width: shape.halfWidth,
            height: shape.halfHeight,
            radius,
            units: units.map(({ id, formationSlot, buildingId }) => ({ id, formationSlot, buildingId })),
            buildings: buildings.map(({ id, col, row, w, h }) => ({ id, col, row, w, h })),
        };
    }
}
