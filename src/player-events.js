// Presentation suppression and event delivery are process-local, never saved world rules.
class PlayerEventStreams {
    #silent = new WeakSet();
    drain(view) { return view.events.splice(0); }
    clear(view) { view.events.length = 0; }
    supports(state) { return !this.#silent.has(state.world ?? state); }
    suppress(branch) { this.#silent.add(branch); }
    emit(v, type, text, details) {
        if (!this.supports(v) || !v.events) return;
        v.events.push({type, text, ...(v.multiplayer && {villageId: v.id ?? v.base.villageId}), ...details});
        if (v.events.length > 100) v.events.splice(0, v.events.length - 100);
    }
}
export const playerEvents = new PlayerEventStreams();
// Stable callable adapter used by the renderer, simulation SDK and forecast port.
export const hasOutput = playerEvents.supports.bind(playerEvents);
export const suppressOutput = playerEvents.suppress.bind(playerEvents);
