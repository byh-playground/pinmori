// UI-only ownership. GameKit navigation owns browser history, not the
// presented screen, local suspension, or modal/result lifecycle.
export class ScreenSession {
    #screen = 'main';
    #priorRoute = { screen: 'main' };
    #paused = false;
    #modalOpen = false;
    #resultShown = false;
    #navigation;
    #buildItem;

    useNavigation(navigation, buildItem) {
        this.#navigation = navigation;
        this.#buildItem = buildItem;
    }
    get screen() { return this.#screen; }
    get paused() { return this.#paused; }
    get modalOpen() { return this.#modalOpen; }
    get resultShown() { return this.#resultShown; }
    get soloOverlayOpen() {
        return this.#screen === 'settings' || this.#screen === 'help';
    }
    navigate(screen, item) {
        if (screen === 'build') item ??= this.#buildItem();
        this.#navigation.navigate({ screen, item });
    }
    closeToPlay(mode) {
        this.navigate(mode === 'showcase' ? 'showcase' : 'play');
    }
    returnToPriorRoute() {
        this.#navigation.navigate(this.#priorRoute);
    }
    enterRoute(route, prepare) {
        this.#screen = route.screen;
        // Planning and title/connection adapters receive the new screen before
        // committing the previous-route bookmark, as in the original flow.
        prepare();
        if (!this.soloOverlayOpen) this.#priorRoute = route;
    }
    showCaptureScreen(mode) {
        // Debug scenario capture intentionally bypasses browser history.
        this.#screen = mode === 'showcase' ? 'showcase' : 'play';
    }
    isPaused({ online, hidden, status, connection }) {
        if (online)
            return this.#modalOpen || hidden || status !== 'playing' || connection?.transitioning || !connection?.connected;
        return this.#paused || this.#modalOpen || this.soloOverlayOpen || hidden || status !== 'playing';
    }
    togglePause({ online, hidden, status }) {
        if (online || this.#screen === 'main' || this.#modalOpen || hidden || status !== 'playing')
            return false;
        this.#paused = !this.#paused;
        return true;
    }
    resume() { this.#paused = false; }
    restorePause(paused) { this.#paused = paused; }
    openModal() { this.#modalOpen = true; }
    closeModal() { this.#modalOpen = false; }
    markResultShown() { this.#resultShown = true; }
    clearResult() { this.#resultShown = false; }
}
