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
    acceptsExpeditionCommand,
    EXPEDITION_MANAGEMENT_COMMANDS,
} from './multiplayer-protocol.js';

export function createLocalExpedition(
    init,
    { onWorld, onApplied, onStatus, onError, onJumpLanded },
) {
    const world = init.save
        ? restoreGame(init.save)
        : createGame({ mode: 'campaign' });
    if (world.mode !== 'campaign') throw Error('Campaign data only');
    let hidden = Boolean(init.hidden);
    let closed = false;
    let active = false;
    let paused = false;
    const pending = [];
    const session = {
        profile: {
            tickRate: CONFIG.tickRate,
            maxCatchupSteps: Math.ceil(
                CONFIG.timing.maxCatchupMs / CONFIG.timing.simulationStepMs,
            ),
        },
        pace: 1,
        poll() {},
        releaseInput() {},
        advance() {
            const base = world.base;
            const airborne = Boolean(base.jump);
            const lastRecovery = base.jumpReadyMs ?? 0;
            const before = world.tick;
            stepGame(world, pending.splice(0));
            if (
                airborne &&
                !base.jump &&
                base === world.base &&
                (base.jumpReadyMs ?? 0) > lastRecovery
            )
                onJumpLanded(world.tick);
            if (world.tick !== before || world.events.length) onApplied();
            return { status: 'advanced' };
        },
    };
    const driver = createLoop({
        session,
        requestFrame: (callback) =>
            setTimeout(() => callback(performance.now()), 1000 / 60),
        cancelFrame: (id) => clearTimeout(id),
        canAdvance: () =>
            active && !hidden && !paused && world.status === 'playing',
        getInput: () => ({}),
        render() {},
        onError,
    });

    function flushManagement() {
        for (const command of pending.splice(0))
            if (EXPEDITION_MANAGEMENT_COMMANDS.has(command.type))
                applyCommand(world, command);
        if (world.events.length) onApplied();
    }

    return {
        local: true,
        get world() {
            return world;
        },
        get player() {
            return world;
        },
        get connected() {
            return !closed;
        },
        get transitioning() {
            return false;
        },
        get confirmedBacklog() {
            return 0;
        },
        start() {
            onWorld();
            onStatus('playing');
            driver.start();
        },
        setHidden(value) {
            hidden = Boolean(value);
            driver.resetTiming();
        },
        setLocalControl({ playing, paused: nextPaused, speed }) {
            if (closed || !Number.isFinite(speed) || speed < 0.5 || speed > 4)
                return;
            const next = Boolean(nextPaused);
            if (!paused && next) flushManagement();
            const nextPace = 1 / speed;
            if (
                active !== Boolean(playing) ||
                paused !== next ||
                session.pace !== nextPace
            )
                driver.resetTiming();
            active = Boolean(playing);
            paused = next;
            session.pace = nextPace;
        },
        command(command) {
            if (closed || !acceptsExpeditionCommand(command)) return false;
            if (command.type === 'rebuild' && world.status === 'defeat') {
                applyCommand(world, command);
                onApplied();
                return true;
            }
            if (command.type === 'village-jump-cancel') {
                for (let i = pending.length - 1; i >= 0; i--)
                    if (pending[i].type === 'village-jump-aim')
                        pending.splice(i, 1);
                if (world.base.jumpAim) {
                    applyCommand(world, command);
                    onApplied();
                }
                return true;
            }
            if (!active || hidden) return false;
            if (paused) {
                if (!EXPEDITION_MANAGEMENT_COMMANDS.has(command.type))
                    return false;
                applyCommand(world, command);
                onApplied();
                return true;
            }
            if (
                ['repair', 'expand-village', 'moveFacility'].includes(
                    command.type,
                ) &&
                pending.some((next) => next.type === command.type)
            )
                return false;
            if (
                command.type === 'demolish' &&
                pending.some(
                    (next) =>
                        next.type === command.type &&
                        next.buildingId === command.buildingId,
                )
            )
                return false;
            if (
                command.type === 'village-jump-aim' &&
                pending.at(-1)?.type === command.type
            ) {
                pending[pending.length - 1] = command;
                return true;
            }
            if (pending.length >= 128) return false;
            pending.push(command);
            return true;
        },
        snapshot() {
            return snapshotGame(world);
        },
        close() {
            if (closed) return;
            closed = true;
            pending.length = 0;
            driver.stop();
        },
    };
}
