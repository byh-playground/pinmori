import { hasOutput } from './player-events.js';
import { CampaignBoards } from './board-runtime.js';

// Forecast and live worlds share no queue or presentation samples. A silent
// branch consumes the same entity sequence without allocating a visible effect.
export class EffectLifetimes {
    #sessions = new WeakMap();
    #port;
    constructor(port) { this.#port = port; }
    for(state) {
        let session = this.#sessions.get(state);
        if (!session) { session = new WorldEffects(state, this.#port); this.#sessions.set(state, session); }
        return session;
    }
}
class WorldEffects {
    #state;
    #port;
    constructor(state, port) { this.#state = state; this.#port = port; }
    emit(type, x, y, details = {}) {
        const state = this.#state;
        // Effects share the entity sequence. A quiet branch must consume the same
        // ID even when it does not allocate a visual record.
        const id = this.#port.nextId(state);
        if (!hasOutput(state)) return;
        state.effects.push({
            id,
            ...this.#port.tags(state, x, y),
            ...(CampaignBoards.isOpen(state) && { boardId: CampaignBoards.processingBoard(state) }),
            type,
            x,
            y,
            z: 0,
            ageMs: 0,
            durationMs: 400,
            ...(state.world && {
                villageId: state.id,
                factionId: state.factionId,
                side: state.factionId === 0 ? 0 : 1,
            }),
            ...details,
        });
    }
    advance(dtMs) {
        const state = this.#state;
        if (!state.effects.length) return;
        for (const fx of state.effects) {
            const ageMs = fx.ageMs;
            fx.ageMs += dtMs;
            if (fx.ageMs >= fx.durationMs && ageMs < fx.durationMs) {
                this.#port.timelines.record(
                    state,
                    'effect',
                    { ...fx, ageMs: fx.durationMs },
                    { ...fx, ageMs },
                    state.elapsedMs - dtMs,
                    state.elapsedMs - dtMs + fx.durationMs - ageMs,
                );
            }
        }
        state.effects = state.effects.filter((fx) => fx.ageMs < fx.durationMs);
    }
}
