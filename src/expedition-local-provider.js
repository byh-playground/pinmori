import { ChallengeProfile } from './challenge-profile.js';
import {
    CONFIG,
    applyCommand,
    createGame,
    restoreGame,
    snapshotGame,
    stepGame,
} from '@game/sim';
import { createLoop } from '@gamekit/simloop';
import {
    ExpeditionProtocol,
    EXPEDITION_MANAGEMENT_COMMANDS,
} from './multiplayer-protocol.js';

// Owns the solo run, queued commands and fixed-tick driver. Worker consumers
// see the same provider contract as the network implementation.
export class LocalExpedition {
    #world;
    #callbacks;
    #driver;
    #session;
    #hidden;
    #closed = false;
    #active = false;
    #paused = false;
    #pending = [];

    constructor(init, callbacks) {
        this.#callbacks = callbacks;
        this.#world = init.save ? restoreGame(init.save) : createGame({ mode: 'campaign' });
        if (this.#world.mode !== 'campaign') throw Error('Campaign data only');
        const current = this.#world.stats.challenges;
        if (current && init.soloUnlocks) current.unlocked = ChallengeProfile.inheritedUnlocks(current, init.soloUnlocks);
        this.#hidden = Boolean(init.hidden);
        this.#session = new LocalExpeditionClock(this);
        this.#driver = createLoop({
            session: this.#session,
            requestFrame: callback => setTimeout(() => callback(performance.now()), 1000 / 60),
            cancelFrame: id => clearTimeout(id),
            canAdvance: () => this.#active && !this.#hidden && !this.#paused && this.#world.status === 'playing',
            getInput: () => ({}),
            render() {},
            onError: callbacks.onError,
        });
    }

    advance() {
        const before = this.#world.tick;
        stepGame(this.#world, this.#pending.splice(0));
        if (this.#world.tick !== before || this.#world.events.length) this.#callbacks.onApplied();
        return { status: 'advanced' };
    }

    #flushManagement() {
        for (const command of this.#pending.splice(0)) {
            if (EXPEDITION_MANAGEMENT_COMMANDS.has(command.type)) applyCommand(this.#world, command);
        }
        if (this.#world.events.length) this.#callbacks.onApplied();
    }

    get local() { return true; }
    get world() { return this.#world; }
    get player() { return this.#world; }
    get connected() { return !this.#closed; }
    get transitioning() { return false; }
    get confirmedBacklog() { return 0; }

    start() {
        this.#callbacks.onWorld();
        this.#callbacks.onStatus('playing');
        this.#driver.start();
    }

    setHidden(value) {
        this.#hidden = Boolean(value);
        this.#driver.resetTiming();
    }

    setLocalControl({ playing, paused: nextPaused, speed }) {
        if (this.#closed || !Number.isFinite(speed) || speed < 0.5 || speed > 4)
            return;
        const next = Boolean(nextPaused);
        if (!this.#paused && next) this.#flushManagement();
        const nextPace = 1 / speed;
        if (
            this.#active !== Boolean(playing) ||
            this.#paused !== next ||
            this.#session.pace !== nextPace
        )
            this.#driver.resetTiming();
        this.#active = Boolean(playing);
        this.#paused = next;
        this.#session.setPace(nextPace);
    }

    command(command) {
        if (this.#closed || !ExpeditionProtocol.acceptsExpeditionCommand(command)) return false;
        if (command.type === 'rebuild' && this.#world.status === 'defeat') {
            applyCommand(this.#world, command);
            this.#callbacks.onApplied();
            return true;
        }
        if (command.type === 'village-jump-cancel') {
            for (let i = this.#pending.length - 1; i >= 0; i--)
                if (this.#pending[i].type === 'village-jump-aim')
                    this.#pending.splice(i, 1);
            if (this.#world.base.jumpAim) {
                applyCommand(this.#world, command);
                this.#callbacks.onApplied();
            }
            return true;
        }
        if (!this.#active || this.#hidden) return false;
        if (this.#paused) {
            if (!EXPEDITION_MANAGEMENT_COMMANDS.has(command.type))
                return false;
            applyCommand(this.#world, command);
            this.#callbacks.onApplied();
            return true;
        }
        if (
            ['repair', 'expand-village', 'moveFacility'].includes(
                command.type,
            ) &&
            this.#pending.some((next) => next.type === command.type)
        )
            return false;
        if (
            command.type === 'demolish' &&
            this.#pending.some(
                (next) =>
                    next.type === command.type &&
                    next.buildingId === command.buildingId,
            )
        )
            return false;
        if (
            command.type === 'village-jump-aim' &&
            this.#pending.at(-1)?.type === command.type
        ) {
            this.#pending[this.#pending.length - 1] = command;
            return true;
        }
        if (this.#pending.length >= 128) return false;
        this.#pending.push(command);
        return true;
    }

    snapshot() {
        return snapshotGame(this.#world);
    }

    close() {
        if (this.#closed) return;
        this.#closed = true;
        this.#pending.length = 0;
        this.#driver.stop();
    }

}

// GameKit clock contract. No authoritative game state lives in this adapter.
class LocalExpeditionClock {
    #run;
    #pace = 1;
    get pace() { return this.#pace; }
    setPace(value) { this.#pace = value; }
    profile = {
        tickRate: CONFIG.tickRate,
        maxCatchupSteps: Math.ceil(CONFIG.timing.maxCatchupMs / CONFIG.timing.simulationStepMs),
    };
    constructor(run) { this.#run = run; }
    poll() {}
    releaseInput() {}
    advance() { return this.#run.advance(); }
}
