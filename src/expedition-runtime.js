import { getCampaignBoard } from '@game/sim';
import { connectMultiplayer } from './multiplayer-net.js';
import { pinmoriMultiplayer } from './multiplayer-controller.js';
import { writeExpeditionPoses } from './expedition-poses.js';

const PUMP_MS = 1000 / 60;

export function createSimulationRuntime(
    io,
    { endpoint, profile, hidden: initiallyHidden = false },
) {
    let hidden = Boolean(initiallyHidden);
    let closed = false;
    let world = null;
    let playable = false;
    let revision = 0;
    let lastTick = -1;
    let board = null;
    let timer;
    const net = connectMultiplayer({
        url: endpoint,
        profile,
        initiallyHidden: hidden,
        onStatus(status) {
            io.emit({ type: 'status', status });
        },
        onError(error) {
            io.emit({
                type: 'error',
                name: error.name,
                message: error.message,
            });
            close();
        },
        onWorld() {
            playable = true;
            world = net.world;
            revision += 1;
            lastTick = -1;
            board = getCampaignBoard(net.player);
            // Replay ticks on tab restore are not allowed to replay sounds or toasts.
            net.player.events.length = 0;
            emitScene('playable', net.player);
            publish();
        },
    });

    // Status, effects and the latest sample are separate lanes. A scene event
    // has enough camera and terrain metadata to be actionable on its own.
    function emitScene(type, player) {
        const { x, y, compactGrid } = player.base;
        io.emit({
            type,
            revision,
            tick: player.tick,
            board,
            seed: player.seed,
            generationVersion: player.openWorld.generationVersion,
            villageId: player.id,
            focus: { x, y, compactGrid },
        });
    }
    function beginSceneIfNeeded(player) {
        const next = getCampaignBoard(player);
        const rebuilt = player.events.some(
            (event) =>
                event.villageId === player.id && event.type === 'rebuild',
        );
        if (next === board && !rebuilt) return;
        board = next;
        revision += 1;
        lastTick = -1;
        emitScene(rebuilt ? 'rebuild' : 'portal', player);
    }
    function publish() {
        const player = net.player;
        if (!playable || !player || world !== net.world) return;
        const reset = lastTick < 0;
        const received = net.lastTickReceivedAt;
        const sealedAt =
            Number.isFinite(received) &&
            net.connected &&
            !net.transitioning &&
            net.confirmedBacklog === 0
                ? performance.timeOrigin + received
                : null;
        if (
            io.publish((bytes) =>
                writeExpeditionPoses(bytes, {
                    state: player,
                    revision,
                    reset,
                    sealedAt,
                }),
            )
        ) {
            lastTick = player.tick;
        }
    }

    function applyFrames() {
        if (closed || hidden) return;
        try {
            if (net.observing) {
                net.advance(pinmoriMultiplayer.settings.playout.maxSteps);
                return;
            }
            if (net.returning) {
                pinmoriMultiplayer.advanceFrame({
                    now: performance.now(),
                    recovering: true,
                    advance: () => net.returning && net.advance(),
                });
                return;
            }
            pinmoriMultiplayer.advanceFrame({
                now: performance.now(),
                readyTicks: net.confirmedBacklog,
                advance: () => !closed && net.advance(),
                onApplied: () => {
                    if (closed || net.world !== world) return;
                    const player = net.player;
                    beginSceneIfNeeded(player);
                    const events = player.events
                        .splice(0)
                        .filter((event) => event.villageId === player.id);
                    if (events.length)
                        io.emit({
                            type: 'effects',
                            revision,
                            tick: player.tick,
                            events,
                        });
                },
            });
            // A delayed consumer must not block simulation. Retry publication when
            // a transfer slot returns even if there was no later confirmed tick.
            if (!closed && net.player?.tick !== lastTick) publish();
        } catch (error) {
            io.emit({
                type: 'error',
                name: error.name,
                message: error.message,
            });
            close();
        }
    }
    function command(message) {
        if (closed) return;
        switch (message.type) {
            case 'input':
                net.command(message.command);
                break;
            case 'visibility':
                hidden = Boolean(message.hidden);
                net.setHidden(hidden);
                break;
            case 'move-blocked':
                net.noteMoveBlocked(message.reason);
                break;
        }
    }
    function close() {
        if (closed) return;
        closed = true;
        clearInterval(timer);
        net.close();
    }
    timer = setInterval(applyFrames, PUMP_MS);
    return { command, close };
}
