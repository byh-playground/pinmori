import { forkGame, stepGame } from './sim.js';
import { suppressOutput } from './simulation-output.js';

// Fork a trusted local world at a tick boundary. Only inputs and the stopping
// rule belong to a scenario. All gameplay, including NPC decisions, stays in
// stepGame. Callbacks receive the branch, never the live world.
export class ForecastBranch {
    #state;
    constructor(source) {
        this.#state = forkGame(source);
        suppressOutput(this.#state);
    }
    get state() {
        return this.#state;
    }

    step(commands = []) {
        return stepGame(this.#state, commands);
    }

    // Bound speculative work in simulation ticks, independently of frame time.
    // A caller can schedule successive slices without cloning the branch again.
    advance(ticks, { commands, until } = {}) {
        if (!Number.isSafeInteger(ticks) || ticks < 0)
            throw new RangeError('Expected a non-negative integer tick limit');
        let i = 0;
        while (i < ticks && this.#state.status === 'playing' && !until?.(this.#state, i)) {
            this.step(commands?.(this.#state, i));
            i++;
        }
        return i;
    }
}
