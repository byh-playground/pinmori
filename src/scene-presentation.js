import { UniformGrid } from '@gamekit/spatial';
import { DUEL, visibleInDuel } from '@game/duel-rules';

// Keep the authority's exact circular sight rule, using the positions in one
// presentation frame. Hidden actors retain their interpolation tracks.
export class DuelFrameVisibility {
    constructor() {
        this.grid = new UniformGrid({
            width: DUEL.width, height: DUEL.height, cellSize: DUEL.unitSight, outside: 'clamp',
        });
        this.viewer = { id: 0, base: null };
        this.observers = [];
        this.nearby = [];
        this.candidates = [];
    }

    begin(id, base, units) {
        this.viewer.id = id;
        this.viewer.base = base;
        this.observers.length = 0;
        this.nearby.length = 0;
        this.candidates.length = 0;
        this.grid.clear();
        for (const unit of units) {
            if (unit.villageId !== id || unit.hp <= 0) continue;
            const index = this.observers.length;
            this.observers.push(unit);
            this.grid.insert(index, unit.x, unit.y);
        }
    }

    sees(point) {
        if (!this.viewer.base) return false;
        if (point.villageId === this.viewer.id || visibleInDuel(point, this.viewer, [])) return true;
        this.grid.queryCircle(point.x, point.y, DUEL.unitSight, this.nearby);
        this.candidates.length = 0;
        for (const index of this.nearby) this.candidates.push(this.observers[index]);
        return visibleInDuel(point, this.viewer, this.candidates);
    }
}

export function retainVisible(items, sees) {
    let count = 0;
    for (const item of items) if (sees(item)) items[count++] = item;
    items.length = count;
}

// Density can reduce ornament cost, never an actor's identity, anchor, scale
// or depth pass. Hysteresis avoids toggling quality at every viewport crossing.
export function denseDetail(previous, visibleCount, viewportArea, zoom) {
    const threshold = Math.max(36, viewportArea / (7200 * zoom * zoom));
    return previous ? visibleCount >= threshold * 0.75 : visibleCount >= threshold;
}

const LAYER_TIE = { scenery: 0, base: 1, village: 1, challenge: 2, loot: 3, unit: 4 };
export function compareWorldEntries(a, b) {
    return a.p.depth - b.p.depth ||
        LAYER_TIE[a.kind] - LAYER_TIE[b.kind] ||
        (a.item?.id ?? 0) - (b.item?.id ?? 0);
}

// The label budget is independent of geometry LOD. Prefer an incumbent by
// 20% of squared distance so two nearby labels cannot continually swap slots.
export function selectNearestMarkers(candidates, limit, selected) {
    candidates.sort((a, b) =>
        a.distanceSquared * (selected.has(a.id) ? 0.8 : 1) -
        b.distanceSquared * (selected.has(b.id) ? 0.8 : 1) || a.id - b.id,
    );
    candidates.length = Math.min(limit, candidates.length);
    selected.clear();
    for (const marker of candidates) selected.add(marker.id);
    return candidates;
}
