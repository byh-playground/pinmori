import { MinimapSpace } from './minimap-projection.js';
import { SalvageSite } from './salvage.js';

export class MinimapView {
    visible = false; board = null; language = null; resources = null; enemyGroup = null;
    village = null; camera = null; space = null; source = null; selectedTo = null; portalKey = null;
    #resources = new WeakMap();
    #labelPositions = new WeakMap();
    labelPosition(point) { return this.#labelPositions.get(point) ?? this.space.point(point.x, point.y); }
    placeLabel(point, origin, size, box, used) {
        let pos = origin;
        if (box) {
            const clear = (x, y) => x > box.x + 14*size && x < box.x + box.width - 14*size &&
                y > box.y + 11*size && y < box.y + box.height - 10*size &&
                used.every(p => Math.abs(p.x - x) >= 27*size || Math.abs(p.y - y) >= 21*size);
            if (!clear(pos.x, pos.y)) {
                // Find the smallest readable offset. Stable ID order prevents
                // the two icons swapping places when recommendation order changes.
                search: for (let r = 6; r <= 60; r += 6) for (let k = 0; k < 12; k++) {
                    const angle = k * Math.PI / 6;
                    const x = origin.x + r * size * Math.cos(angle);
                    const y = origin.y + r * size * Math.sin(angle);
                    if (clear(x, y)) { pos = { x, y }; break search; }
                }
            }
            used.push(pos);
        }
        this.#labelPositions.set(point, pos);
        return pos;
    }
    #pointer = null; #dragStart = null; #dragged = false;
    // Open-map pan center in world coordinates; null means centered on the
    // player. Panning moves only the map view, never the field camera.
    #pan = null; #panStart = null;

    get pointer() { return this.#pointer; }
    get panCenter() { return this.#pan; }
    get panStart() { return this.#panStart; }
    get dragStart() { return this.#dragStart; }
    movePan(center) { this.#pan = center; }
    resetPan() { this.#pan = null; }
    beginDrag(id, x, y, panCenter = null) {
        this.#pointer = id; this.#dragStart = {x,y}; this.#dragged = false;
        this.#panStart = panCenter;
    }
    dragTo(id, x, y) {
        if (this.#pointer !== id) return false;
        if (!this.#dragged && Math.hypot(x - this.#dragStart.x, y - this.#dragStart.y) <= 4) return false;
        this.#dragged = true;
        return true;
    }
    endDrag(id) {
        if (this.#pointer !== id) return false;
        this.#pointer = this.#dragStart = this.#panStart = null;
        return true;
    }
    consumeDrag() { const value = this.#dragged; this.#dragged = false; return value; }
    beginCampaign(resumed) { this.firstScan = resumed ? null : {startedMs: null}; }
    resize(visible) { this.visible = visible; }
    choosePortal(to) { this.selectedTo = to; }
    showTerrain(key) { this.discoveryKey = key; }
    showPortalList(key) { this.portalKey = key; }
    showPortalMarkers(key) { this.markerKey = key; }
    visitPortals(state, board) {
        if (this.portalSource === state && this.portalBoard === board) return;
        this.portalSource = state; this.portalBoard = board; this.selectedTo = null; this.portalKey = null;
    }
    project(projection, scale, bounds) {
        this.scale = scale;
        this.space = new MinimapSpace(projection, scale, {x:bounds.x, y:bounds.y ?? 0, w:bounds.w, h:bounds.h});
        this.markerScale = Math.max(1, Math.max(this.space.full.width, this.space.full.height) / (Math.max(bounds.w, bounds.h) / scale));
        this.markerKey = null;
        return this.space;
    }
    resourcesFor(state) { return this.#resources.get(state); }
    discoverResources(state, shown, radius) {
        if (!shown?.base || state.openWorld) return;
        const previous = this.#resources.get(state);
        const known = new Set();
        // Preserve exploration across boards; keep delayed removals until their displayed end.
        for (const node of state.nodes)
            if (previous?.has(node.id) && SalvageSite.visible(node)) known.add(node.id);
        for (const node of shown.nodes) {
            if (!SalvageSite.visible(node)) continue;
            if (previous?.has(node.id) ||
                (shown.base.x - node.x) ** 2 + (shown.base.y - node.y) ** 2 <= radius ** 2)
                known.add(node.id);
        }
        this.#resources.set(state, known);
    }
    frame(snapshot, expanded, scanRadius, world) {
        this.snapshot = snapshot;
        const [xx, , xy] = this.space.matrix;
        const projectedDiameter = 2 * scanRadius * Math.hypot(xx, xy);
        this.span = snapshot?.reading
            ? projectedDiameter / ((Math.abs(xx) + Math.abs(xy)) * 0.82)
            : world.activeRadius * 3;
        this.dotScale = this.markerScale * (snapshot
            ? this.span / (expanded ? world.boardSize : world.activeRadius * 4)
            : 1);

    }
    observeFirstScan(facility, reading, stale, elapsedMs, intervalMs) {
        const first = this.firstScan;
        if (first) {
            if (first.startedMs == null && facility && reading && !stale) {
                first.startedMs = elapsedMs;
                first.boardId = reading.boardId;
                first.x = reading.x;
                first.y = reading.y;
            }
            if (first.startedMs != null && (!facility || !reading || first.boardId !== reading.boardId ||
                elapsedMs - first.startedMs >= intervalMs / 2)) {
                this.firstScan = null;
            }
        }

    }
    attach(map, state, board, worldMap, language) {
        this.#pan = null;
        this.source = state;
        this.board = board;
        this.map = worldMap;
        this.unlock = state.unlockedBoard;
        this.mode = state.mode;
        this.discovered = map.querySelector('[data-map-discovered]');
        this.discoveryKey = null;
        this.language = language;
        this.enemyGroup = map.querySelector('[data-map-enemies]');
        this.resources = map.querySelector('[data-map-resources]');
        this.village = map.querySelector('[data-map-village]');
        this.camera = map.querySelector('[data-map-camera]');
        this.stronghold = map.querySelector('[data-map-stronghold]');
        this.radar = new RadarPanel(map);
    }
}

export class RadarPanel {
    #forecasts = new Map();
    #notes;
    #baseline;
    contacts = [];
    constructor(map) {
        this.layer = map.querySelector('[data-radar]');
        this.range = map.querySelector('[data-scan-range]');
        this.wave = map.querySelector('[data-scan-wave]');
        this.selected = map.querySelector('[data-scan-selected]');
        this.villages = map.querySelector('[data-field-villages]');
    }
    get forecastCount() { return this.#forecasts.size; }
    forecast(point) { return this.#forecasts.get(point); }
    rememberForecast(point, result) { this.#forecasts.set(point, result); }
    clearForecasts() { this.#forecasts.clear(); }
    baselineFor(id) { return this.#baseline?.get(id); }
    observeSignals(reading, expanded) { this.reading = reading; this.expanded = expanded; }
    observeScouts(snapshot, facility, resetForecast) {
        if (this.facility !== facility) {
            resetForecast();
            this.facility = facility;
            this.#notes = new Map();
            this.#baseline = new Map();
        } else if (!this.expanded) this.#baseline = new Map(this.#notes);
        if (!snapshot?.reading || (this.expanded && snapshot.reading === this.reading)) return;
        for (const point of snapshot.villages) {
            if (!this.#baseline.has(point.id)) this.#baseline.set(point.id, point);
            this.#notes.set(point.id, point);
        }
    }
    setNews(news) { this.latestNews = news; }
    choose(key) { this.selectedKey = key; }
    toggleContact(key) { this.selectedKey = this.selectedKey === key ? null : key; }
    collapse() { this.showAll = false; }
    toggleList() { this.showAll = !this.showAll; }
    setObjective(objective) { this.objective = objective; }
    list(contacts) { this.contacts = contacts; }
    hide() { this.contacts = []; this.objective = null; this.showAll = false; this.selectedKey = null; }
}
