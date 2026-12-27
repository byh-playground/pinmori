import { EcologyGrid } from '@game/world-ecology';
import { CampaignNeighborhood } from '@game/board-runtime';

// Use the same neighborhood as the authority, but with interpolated actor
// positions. Discovery history never depends on camera motion.
export class CampaignFrameVisibility {
    constructor() {
        this.chunks = new Set();
        this.base = null;
    }

    begin(id, base, units) {
        this.id = id;
        this.base = base;
        this.chunks = CampaignNeighborhood.playerNeighborhood(base, units, id);
    }

    sees(point) {
        if (!this.base) return false;
        if (point.villageId === this.id) return true;
        return EcologyGrid.contains(point) && this.chunks.has(EcologyGrid.chunk(point.x, point.y));
    }
}
const LAYER_TIE = { scenery: 0, base: 1, village: 1, loot: 2, unit: 3, orb: 4 };
export class SceneEntries {
    static retain(items, sees) {
        let count = 0;
        for (const item of items) if (sees(item)) items[count++] = item;
        items.length = count;
    }
    static compare(a, b) {
        return a.p.depth - b.p.depth || LAYER_TIE[a.kind] - LAYER_TIE[b.kind] || (a.item?.id ?? 0) - (b.item?.id ?? 0);
    }
}

// The label budget is independent of geometry LOD. Prefer an incumbent by
// 20% of squared distance so two nearby labels cannot continually swap slots.
export class NearestMarkerSelection {
    #selected = new Set();
    clear() {
        this.#selected.clear();
    }
    select(candidates, limit) {
        const selected = this.#selected;
        candidates.sort(
            (a, b) =>
                a.distanceSquared * (selected.has(a.id) ? 0.8 : 1) -
                    b.distanceSquared * (selected.has(b.id) ? 0.8 : 1) || a.id - b.id,
        );
        candidates.length = Math.min(limit, candidates.length);
        selected.clear();
        for (const marker of candidates) selected.add(marker.id);
        return candidates;
    }
}
