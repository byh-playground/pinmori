import { createLab, setParts, stepLab, STEP } from './physics.js';

let state,
    last = 0,
    remainder = 0,
    epoch;
self.onmessage = ({ data }) => {
    if (data.type === 'reset') {
        epoch = data.epoch;
        state = createLab(data.scene, data.weapon);
        remainder = last = 0;
    }
    if (!state || epoch !== data.epoch) return;
    if (state.duel?.result) return;
    setParts(state, data.parts);
    if (data.type === 'frame') {
        const dt = last ? Math.max(0, Math.min(0.08, (data.now - last) / 1000)) : STEP;
        last = data.now;
        remainder += dt * (data.slow ? 0.25 : 1);
        if (data.input.jump) state.jumpQueued = true;
        if (data.input.fire) state.fireQueued = data.parts.tool;
        while (remainder >= STEP) {
            stepLab(
                state,
                {
                    ...data.input,
                    jump: state.jumpQueued,
                    fire: !!state.fireQueued && state.fireQueued === data.parts.tool,
                },
                STEP,
            );
            state.jumpQueued = false;
            state.fireQueued = null;
            remainder -= STEP;
        }
    } else if (data.type === 'pause') {
        last = 0;
        state.jumpQueued = false;
        state.fireQueued = null;
    }
    self.postMessage({ state, epoch });
    state.events.length = 0;
};
