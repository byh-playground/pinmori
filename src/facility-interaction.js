import { GridRectangle } from './rect-build.js';

// Gesture state is owned by the construction sheet, not by the simulated board.
export class BuildFootprintGesture {
    #drag = null;
    #footprint = null;
    #release = null;

    get drag() { return this.#drag; }
    get footprint() { return this.#footprint; }
    get release() { return this.#release; }

    begin(pointerId, first) { this.#drag = { pointerId, first }; }

    sample(end, onWorld, typesFor, previewFor, machine) {
        if (!end.inBounds || !onWorld) {
            this.#footprint = null;
            return;
        }
        const { col, row, w, h } = GridRectangle.between(this.#drag.first, end);
        const types = typesFor(w, h);
        const valid = types.length > 0 &&
            !['bounds', 'occupied', 'inactive'].includes(previewFor(types[0], col, row, w, h).code);
        this.#footprint = { col, row, w, h, valid, machine: machine && types.length > 0 };
    }

    finish(x, y) {
        this.#drag = null;
        this.#release = { x, y };
    }

    cancel() { this.#drag = this.#footprint = this.#release = null; }
}

export class FacilityPlanningSession {
    #mode = null;
    #type = 'barracks';
    #id = null;
    #returnView = null;
    #guidedDemolition = null;
    gesture = new BuildFootprintGesture();

    get mode() { return this.#mode; }
    get type() { return this.#type; }
    get id() { return this.#id; }
    get returnView() { return this.#returnView; }
    get active() { return this.#mode !== null; }
    get placing() { return this.#mode === 'place' || this.#mode === 'move'; }

    enterRoute(screen, stage, item) {
        this.#mode = screen !== 'build' ? null : ['place', 'manage', 'move'].includes(stage) ? stage : 'place';
        if (screen === 'build') this.#type = item;
        if (this.#mode !== 'manage') this.#guidedDemolition = null;
    }

    guideDemolition(buildingId, type) { this.#guidedDemolition = { buildingId, type }; }
    consumeGuidedDemolition(buildingId) {
        if (this.#mode !== 'manage' || this.#id !== buildingId || this.#guidedDemolition?.buildingId !== buildingId)
            return null;
        const { type } = this.#guidedDemolition;
        this.#guidedDemolition = null;
        return type;
    }

    clearInspection() { this.#id = null; }
    inspect(buildings, id) { this.#id = buildings.find(building => building.id === id)?.id ?? null; }
    rememberFrame(camera, follow) { this.#returnView = { ...camera, follow }; }
    forgetFrame() { this.#returnView = null; }
    resetView() { this.forgetFrame(); this.clearInspection(); }
}
