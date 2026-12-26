import { createLab, setParts, stepLab, STEP } from './physics.js';

let state,
    last = 0,
    remainder = 0,
    epoch;
self.onmessage = ({ data }) => {
    if (data.type === 'reset') {
        epoch = data.epoch;
        state = createLab(data.scene);
        remainder = last = 0;
    }
    if (!state || epoch !== data.epoch) return;
    setParts(state, data.parts);
    if (data.type === 'frame') {
        const dt = last ? Math.max(0, Math.min(0.08, (data.now - last) / 1000)) : STEP;
        last = data.now;
        remainder += dt * (data.slow ? 0.25 : 1);
        if (data.input.jump) state.jumpQueued = true;
        while (remainder >= STEP) {
            stepLab(state, { ...data.input, jump: state.jumpQueued }, STEP);
            state.jumpQueued = false;
            remainder -= STEP;
        }
    } else if (data.type === 'pause') {
        last = 0;
        state.jumpQueued = false;
    }
    self.postMessage({ state, epoch });
    state.events.length = 0;
};
