import { PhysicsLab, STEP } from './physics.js';

class PhysicsWorker {
    state;
    last = 0;
    remainder = 0;
    epoch;

    receive({ data }) {
        if (data.type === 'reset') {
            this.epoch = data.epoch;
            this.state = new PhysicsLab(data.scene, data.weapon);
            this.remainder = this.last = 0;
        }
        if (!this.state || this.epoch !== data.epoch) return;
        if (this.state.duel?.result) return;
        this.state.setParts(data.parts);
        if (data.type === 'frame') {
            const dt = this.last ? Math.max(0, Math.min(0.08, (data.now - this.last) / 1000)) : STEP;
            this.last = data.now;
            this.remainder += dt * (data.slow ? 0.25 : 1);
            this.state.queueInput(data.input, data.parts.tool);
            while (this.remainder >= STEP) {
                this.state.stepQueued(data.input, data.parts.tool);
                this.remainder -= STEP;
            }
        } else if (data.type === 'pause') {
            this.last = 0;
            this.state.clearQueuedInput();
        }
        self.postMessage({ state: this.state, epoch: this.epoch });
        this.state.clearEvents();
    }
}

const worker = new PhysicsWorker();
self.onmessage = worker.receive.bind(worker);
