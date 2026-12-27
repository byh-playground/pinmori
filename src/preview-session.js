// The window only advances a showcase/local preview; active expeditions belong to their worker.
export class PreviewCommands {
    #queue = [];
    #management;
    constructor(management) { this.#management = management; }
    has(type) { return this.#queue.some(item => item.type === type); }
    submit(command) {
        const { type } = command;
        if (['repair', 'expand-village', 'moveFacility'].includes(type) && this.has(type)) return;
        if (type === 'demolish' && this.#queue.some(item => item.type === type && item.buildingId === command.buildingId)) return;
        if (type === 'village-jump-aim' && this.#queue.at(-1)?.type === type) {
            this.#queue[this.#queue.length - 1] = command;
            return;
        }
        this.#queue.push(command);
    }
    drain() { return this.#queue.splice(0); }
    reset() { this.#queue.length = 0; }
    releaseWorld() { this.#queue = this.#queue.filter(command => this.#management.has(command.type)); }
    cancelAim() { this.#queue = this.#queue.filter(command => command.type !== 'village-jump-aim'); }
}

export class PreviewSession {
    #pace = 1;
    #ports;
    #stepMs;
    constructor(config, ports) {
        this.#stepMs = config.timing.simulationStepMs;
        this.profile = { tickRate: config.tickRate, maxCatchupSteps: Math.ceil(config.timing.maxCatchupMs / this.#stepMs) };
        this.#ports = ports;
    }
    get pace() { return this.#pace; }
    get speed() { return 1 / this.#pace; }
    toggleSpeed() { this.setSpeed(this.speed === 1 ? 2 : 1); }
    setSpeed(speed) { this.#pace = 1 / speed; }
    poll() {}
    releaseInput() { this.#ports.releaseWorldInput(); }
    advance() {
        const p = this.#ports;
        const state = p.state();
        if (state?.expeditionDisplay) throw Error('Window loop may not advance active expedition');
        const started = p.now();
        const previousTick = state?.tick;
        const preview = state?.mode === 'showcase' && p.preview();
        if (preview) preview.scenario.step();
        else if (state) {
            const base = state.base;
            const airborne = Boolean(base.jump);
            const lastRecovery = base.jumpReadyMs ?? 0;
            p.stepGame(state, p.commands.drain(), this.#stepMs, state.openWorld ? p.profile : null);
            if (airborne && !base.jump && state.base === base && (base.jumpReadyMs ?? 0) > lastRecovery)
                p.landed(state);
            p.handleEvents(state);
        }
        p.metrics.stage('simulation', p.now() - started);
        if (p.state()?.tick !== previousTick) p.metrics.count('ticks');
        return { status: 'advanced' };
    }
}
