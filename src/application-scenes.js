// Selection of the visible execution model is window-owned. GameKit clients
// retain simulation authority; this never alters a projected or saved model.
export class ApplicationScenes {
    #state;
    #campaign = null;
    #preview;
    #previewSize = 100;

    get state() {
        return this.#state;
    }
    get campaign() {
        return this.#campaign;
    }
    get preview() {
        return this.#preview;
    }
    get previewSize() {
        return this.#previewSize;
    }

    multiplayerMode() { return this.#state?.mode === 'multiplayer'; }
    expeditionMode() { return this.#state?.mode === 'campaign' || this.multiplayerMode(); }
    usesBoardMinimap() { return Boolean(this.#state?.openWorld); }
    minimapBoard(boardOf) { return this.expeditionMode() ? boardOf(this.#state) : this.#state.unlockedBoard; }
    displayedWorld(renderer) { return renderer?.displaySource === this.#state ? renderer.displayState : null; }
    sees(point, visibleOnBoard, boardOf) {
        return this.#state?.openWorld ? visibleOnBoard(this.#state, point) :
            this.#state?.mode !== 'campaign' || boardOf(this.#state, point.x) === boardOf(this.#state);
    }

    preparePreview(size) {
        this.#previewSize = size;
    }
    disposePreview() {
        this.#preview?.scenario.dispose();
    }
    discardPreview() {
        this.disposePreview();
        this.#preview = null;
    }
    installPreview(scenario, playable) {
        this.#preview = { scenario, playable };
    }
    display(state) {
        this.#state = state;
    }
    activateCampaign(state, present) {
        this.#state = state;
        present(state);
        this.#campaign = state;
    }
    receiveCampaign(state) {
        this.#state = this.#campaign = state;
    }
    receiveFrame(model) {
        this.#state = model;
        if (model.mode === 'campaign') this.#campaign = model;
    }
    closeMultiplayer() {
        if (this.#state?.mode === 'multiplayer') this.#state = null;
    }
}

// Host-only suspension and outstanding manual-save completion. No transport
// or game authority is shared across these two window lifecycle events.
export class WindowActivation {
    #showcasePaused = false;
    #pendingSave;
    get showcasePaused() {
        return this.#showcasePaused;
    }
    get pendingSave() {
        return this.#pendingSave;
    }
    pauseShowcase() {
        this.#showcasePaused = true;
    }
    resumeShowcase() {
        if (!this.#showcasePaused) return false;
        this.#showcasePaused = false;
        return true;
    }
    saveRequested(task) {
        this.#pendingSave = task;
    }
}
