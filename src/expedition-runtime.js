import { getCampaignBoard } from '@game/sim';
import { boardDefinition } from '@game/board-runtime';
import { connectMultiplayer } from './multiplayer-net.js';
import { createLocalExpedition } from './expedition-local-provider.js';
import { pinmoriMultiplayer } from './multiplayer-controller.js';
import { writeExpeditionPoses } from './expedition-poses.js';
import {
    readExpeditionBoardMetrics,
    readExpeditionObservation,
    readExpeditionView,
} from './expedition-observations.js';

const PUMP_MS = 1000 / 60;

export function createSimulationRuntime(
    io,
    { endpoint, partySeat, profile, save, soloUnlocks, recordReplay, hidden: initiallyHidden = false },
) {
    let hidden = Boolean(initiallyHidden);
    let closed = false;
    let world = null;
    let playable = false;
    let revision = 0;
    let lastTick = -1;
    let viewTick = -1;
    let lastSourceRevision = -1;
    let board = null;
    let timer;
    let connectionAt = 0;
    let boardMetricsAt = -Infinity;
    let boardMetrics = [];
    const callbacks = {
        onStatus(status) {
            io.emit({ type: 'status', status });
        },
        onError: fail,
        onWorld() {
            playable = true;
            world = net.world;
            revision += 1;
            lastTick = -1;
            lastSourceRevision = -1;
            board = getCampaignBoard(net.player);
            // Replay from another replica is not a new player action.
            net.player.events.length = 0;
            emitScene('playable', net.player);
            publish();
        },
        onApplied: applyEvents,
    };
    const net = endpoint
        ? connectMultiplayer({
              url: endpoint,
              partySeat,
              profile,
              initiallyHidden: hidden,
              onReplay: recordReplay ? event => io.emit(event) : null,
              ...callbacks,
          })
        : createLocalExpedition({ hidden, save, soloUnlocks }, callbacks);
    net.start?.();

    function fail(error) {
        io.emit({ type: 'error', name: error.name, message: error.message });
        close();
    }

    // Status, effects and the latest sample are separate lanes. A scene event
    // has enough camera and terrain metadata to be actionable on its own.
    function emitScene(type, player) {
        const { x, y, compactGrid } = player.base;
        const {
            map,
            start,
            starts,
            portals,
            strongholds,
            deposits,
            jumpTarget,
            guardedSites,
            station,
            villages,
            habitats,
        } = boardDefinition(player);
        viewTick = player.tick;
        io.emitFrameBoundary({
            type,
            revision,
            tick: player.tick,
            board,
            seed: player.seed,
            generationVersion: player.openWorld.generationVersion,
            villageId: player.id ?? 0,
            mode: player.mode,
            focus: { x, y, compactGrid },
            design: {
                map,
                start,
                starts,
                portals,
                strongholds,
                deposits,
                jumpTarget,
                guardedSites,
                station,
                // Static sites: the guide reads the opening village site and
                // habitat homes from the display model, so the design must
                // carry them like deposits and portals.
                villages: villages.map(({ id, zoneId, home, rank, tier, opening }) =>
                    ({ id, zoneId, home, rank, tier, ...(opening && { opening: true }) })),
                habitats: habitats.map(({ id, zoneId, giant, level, home }) =>
                    ({ id, zoneId, giant, level, home })),
            },
            view: readView(player),
        });
    }
    function readView(player) {
        const view = readExpeditionView(player);
        if (view.multiplayer)
            view.multiplayer.players = view.multiplayer.players.map((p) => ({
                ...p,
                profile: net.profileForPlayer(p.id),
            }));
        return view;
    }
    function reportConnection() {
        const time = performance.now();
        if (time - connectionAt < 200) return;
        connectionAt = time;
        if (net.player && time - boardMetricsAt >= 1000) {
            boardMetricsAt = time;
            boardMetrics = readExpeditionBoardMetrics(net.player);
        }
        io.emit({
            type: 'connection',
            id: net.id,
            group: net.group,
            connected: net.connected,
            transitioning: net.transitioning,
            confirmedBacklog: net.confirmedBacklog,
            returning: net.returning,
            returnProgress: net.returnProgress,
            badges: net.badgeMetrics?.(),
            boardMetrics,
            diagnostics: net.diagnostics?.(),
        });
    }
    function beginSceneIfNeeded(player) {
        const next = getCampaignBoard(player);
        const rebuilt = player.events.some(
            (event) =>
                (net.local || event.villageId === player.id) &&
                event.type === 'rebuild',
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
        const reset = lastTick < 0 || (net.local && lastTick === player.tick);
        const sourceRevision = player.revision;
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
            lastSourceRevision = sourceRevision;
        }
    }

    function applyEvents() {
        if (closed || net.world !== world) return;
        const player = net.player;
        beginSceneIfNeeded(player);
        if (
            player.tick >= viewTick + 2 ||
            player.events.length ||
            (net.local && player.tick === lastTick)
        ) {
            viewTick = player.tick;
            io.emit({
                type: 'view',
                revision,
                tick: player.tick,
                view: readView(player),
            });
        }
        const events = player.events
            .splice(0)
            .filter((event) => net.local || event.villageId === player.id);
        if (events.some(event => event.type === 'jump-landed'))
            io.emit({ type: 'landed', revision, tick: player.tick });
        const presentation = events.filter(event => event.type !== 'jump-landed');
        if (presentation.length)
            io.emit({ type: 'effects', revision, tick: player.tick, events: presentation });
        if (net.local) publish();
    }
    function applyFrames() {
        if (closed || hidden) return;
        if (net.local) {
            reportConnection();
            if (net.player.revision !== lastSourceRevision) publish();
            return;
        }
        try {
            reportConnection();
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
                onApplied: applyEvents,
            });
            // A delayed consumer must not block simulation. Retry publication when
            // a transfer slot returns even if there was no later confirmed tick.
            if (!closed && net.player?.tick !== lastTick) publish();
        } catch (error) {
            fail(error);
        }
    }
    function command(message) {
        if (closed) return;
        switch (message.type) {
            case 'end-expedition':
                close();
                io.emit({ type: 'expedition-ended' });
                break;
            case 'input':
                net.command(message.command);
                break;
            case 'control':
                net.setLocalControl?.(message);
                break;
            case 'save':
                if (net.local && Number.isSafeInteger(message.requestId)) {
                    io.emit({
                        type: 'save',
                        requestId: message.requestId,
                        save: net.snapshot(),
                    });
                }
                break;
            case 'visibility':
                hidden = Boolean(message.hidden);
                net.setHidden(hidden);
                break;
            case 'observe': {
                const player = net.player;
                if (
                    hidden ||
                    !playable ||
                    !player ||
                    net.world !== world ||
                    net.transitioning ||
                    message.revision !== revision ||
                    !Number.isSafeInteger(message.requestId)
                )
                    break;
                io.emit({
                    type: 'observation',
                    revision,
                    tick: player.tick,
                    requestId: message.requestId,
                    kind: message.kind,
                    value: readExpeditionObservation(player, message),
                });
                break;
            }
            case 'move-blocked':
                net.noteMoveBlocked?.(message.reason);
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
