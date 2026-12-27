import { ExpeditionGuide, GUIDE_STEPS } from './guide.js';

// A Worker can deliver a fresh display snapshot for the same campaign. The
// tutorial belongs to that campaign, not to the transient projected object.
export class FieldGuideSession {
    #byView = new WeakMap();
    #view = null;
    #active = new ExpeditionGuide();
    #route = null;
    #action = null;
    #inspected = null;

    get active() { return this.#active; }
    get inspected() { return this.#inspected; }
    get hasAction() { return !!this.#action; }
    get growthFacility() { return this.#route === 'radar' ? 'socket' : 'barracks'; }

    observes(view) { return this.#view === view; }
    observe(view, completed = false) {
        if (!view || this.observes(view)) return;
        this.#view = view;
        if (!this.#byView.has(view)) this.#byView.set(view, new ExpeditionGuide(completed));
        this.#active = this.#byView.get(view);
    }
    inheritView(previous, view) {
        if (this.observes(previous)) this.#byView.set(view, this.#active);
    }
    completed(view) { return this.#byView.get(view)?.step === GUIDE_STEPS.length; }
    inspect(site) { this.#inspected = site; }
    leaveInspection() { this.#inspected = null; }
    offerAction(action) { this.#action = action; }
    activate() { return this.#action?.(); }
    routeGrowth(route) { this.#route = route; }
}

// Recall is an immediate order, never a persistent field-tap mode.
export class FieldCommandSelection {
    #selected = 'attack';
    get selected() { return this.#selected; }
    select(command) { this.#selected = command; }
    reset() { this.#selected = 'attack'; }
}
