import { playerEvents } from './player-events.js';
import { ExpeditionConnectionPublisher } from './expedition-connection.js';
import { getCampaignBoard } from '@game/sim';
import { CampaignBoards } from '@game/board-runtime';
import { MultiplayerSession } from './multiplayer-net.js';
import { LocalExpedition } from './expedition-local-provider.js';
import { pinmoriMultiplayer } from './multiplayer-controller.js';
import { ExpeditionPoseCodec } from './expedition-poses.js';
import { ExpeditionObservation } from './expedition-observations.js';

const PUMP_MS = 1000 / 60;

// GameKit's inline, transferable and SAB loaders resolve this named factory.
export function createSimulationRuntime(io, options) {
    return new ExpeditionRuntime(io, options);
}

export class ExpeditionRuntime {
    #io;
    #hidden;
    #closed;
    #world;
    #playable;
    #revision;
    #lastTick;
    #viewTick;
    #lastSourceRevision;
    #board;
    #timer;
    #connection;
    #net;
    constructor(
        io,
        { endpoint, partySeat, profile, save, soloUnlocks, recordReplay, hidden: initiallyHidden = false },
    ) {
        this.#io = io;
        this.#hidden = Boolean(initiallyHidden);
        this.#closed = false;
        this.#world = null;
        this.#playable = false;
        this.#revision = 0;
        this.#lastTick = -1;
        this.#viewTick = -1;
        this.#lastSourceRevision = -1;
        this.#board = null;
        const callbacks = {
            onStatus: (status) => {
                this.#io.emit({ type: 'status', status });
            },
            onError: this.#fail,
            onWorld: () => {
                this.#playable = true;
                this.#world = this.#net.world;
                this.#revision += 1;
                this.#lastTick = -1;
                this.#lastSourceRevision = -1;
                this.#board = getCampaignBoard(this.#net.player);
                // Replay from another replica is not a new player action.
                playerEvents.clear(this.#net.player);
                this.#emitScene('playable', this.#net.player);
                this.#publish();
            },
            onApplied: this.#applyEvents,
        };
        this.#net = endpoint
            ? new MultiplayerSession({
                  url: endpoint,
                  partySeat,
                  profile,
                  initiallyHidden: this.#hidden,
                  onReplay: recordReplay ? (event) => this.#io.emit(event) : null,
                  ...callbacks,
              })
            : new LocalExpedition({ hidden: this.#hidden, save, soloUnlocks }, callbacks);
        this.#connection = new ExpeditionConnectionPublisher(io, this.#net);
        this.#net.start?.();
        this.#timer = setInterval(this.#applyFrames, PUMP_MS);
    }
    #fail = (error) => {
        this.#io.emit({ type: 'error', name: error.name, message: error.message });
        this.close();
    };
    #emitScene(type, player) {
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
        } = CampaignBoards.definition(player);
        this.#viewTick = player.tick;
        this.#io.emitFrameBoundary({
            type,
            revision: this.#revision,
            tick: player.tick,
            board: this.#board,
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
                villages: villages.map(({ id, zoneId, home, rank, tier, opening }) => ({
                    id,
                    zoneId,
                    home,
                    rank,
                    tier,
                    ...(opening && { opening: true }),
                })),
                habitats: habitats.map(({ id, zoneId, giant, level, home }) => ({ id, zoneId, giant, level, home })),
            },
            view: this.#readView(player),
        });
    }
    #readView(player) {
        const view = ExpeditionObservation.view(player);
        if (view.multiplayer)
            view.multiplayer.players = view.multiplayer.players.map((p) => ({
                ...p,
                profile: this.#net.profileForPlayer(p.id),
            }));
        return view;
    }
    #beginSceneIfNeeded(player) {
        const next = getCampaignBoard(player);
        const rebuilt = player.events.some(
            (event) => (this.#net.local || event.villageId === player.id) && event.type === 'rebuild',
        );
        if (next === this.#board && !rebuilt) return;
        this.#board = next;
        this.#revision += 1;
        this.#lastTick = -1;
        this.#emitScene(rebuilt ? 'rebuild' : 'portal', player);
    }
    #publish() {
        const player = this.#net.player;
        if (!this.#playable || !player || this.#world !== this.#net.world) return;
        const reset = this.#lastTick < 0 || (this.#net.local && this.#lastTick === player.tick);
        const sourceRevision = player.revision;
        const received = this.#net.lastTickReceivedAt;
        const sealedAt =
            Number.isFinite(received) &&
            this.#net.connected &&
            !this.#net.transitioning &&
            this.#net.confirmedBacklog === 0
                ? performance.timeOrigin + received
                : null;
        if (
            this.#io.publish((bytes) =>
                ExpeditionPoseCodec.write(bytes, {
                    state: player,
                    revision: this.#revision,
                    reset,
                    sealedAt,
                }),
            )
        ) {
            this.#lastTick = player.tick;
            this.#lastSourceRevision = sourceRevision;
        }
    }
    #applyEvents = () => {
        if (this.#closed || this.#net.world !== this.#world) return;
        const player = this.#net.player;
        this.#beginSceneIfNeeded(player);
        if (
            player.tick >= this.#viewTick + 2 ||
            player.events.length ||
            (this.#net.local && player.tick === this.#lastTick)
        ) {
            this.#viewTick = player.tick;
            this.#io.emit({
                type: 'view',
                revision: this.#revision,
                tick: player.tick,
                view: this.#readView(player),
            });
        }
        const events = playerEvents.drain(player).filter((event) => this.#net.local || event.villageId === player.id);
        if (events.some((event) => event.type === 'jump-landed'))
            this.#io.emit({ type: 'landed', revision: this.#revision, tick: player.tick });
        const presentation = events.filter((event) => event.type !== 'jump-landed');
        if (presentation.length)
            this.#io.emit({ type: 'effects', revision: this.#revision, tick: player.tick, events: presentation });
        if (this.#net.local) this.#publish();
    };
    #applyFrames = () => {
        if (this.#closed || this.#hidden) return;
        if (this.#net.local) {
            this.#connection.report();
            if (this.#net.player.revision !== this.#lastSourceRevision) this.#publish();
            return;
        }
        try {
            this.#connection.report();
            if (this.#net.observing) {
                this.#net.advance(pinmoriMultiplayer.settings.playout.maxSteps);
                return;
            }
            if (this.#net.returning) {
                pinmoriMultiplayer.advanceFrame({
                    now: performance.now(),
                    recovering: true,
                    advance: () => this.#net.returning && this.#net.advance(),
                });
                return;
            }
            pinmoriMultiplayer.advanceFrame({
                now: performance.now(),
                readyTicks: this.#net.confirmedBacklog,
                advance: () => !this.#closed && this.#net.advance(),
                onApplied: this.#applyEvents,
            });
            // A delayed consumer must not block simulation. Retry publication when
            // a transfer slot returns even if there was no later confirmed tick.
            if (!this.#closed && this.#net.player?.tick !== this.#lastTick) this.#publish();
        } catch (error) {
            this.#fail(error);
        }
    };
    command = (message) => {
        if (this.#closed) return;
        switch (message.type) {
            case 'end-expedition':
                this.close();
                this.#io.emit({ type: 'expedition-ended' });
                break;
            case 'input':
                this.#net.command(message.command);
                break;
            case 'control':
                this.#net.setLocalControl?.(message);
                break;
            case 'save':
                if (this.#net.local && Number.isSafeInteger(message.requestId)) {
                    this.#io.emit({
                        type: 'save',
                        requestId: message.requestId,
                        save: this.#net.snapshot(),
                    });
                }
                break;
            case 'visibility':
                this.#hidden = Boolean(message.hidden);
                this.#net.setHidden(this.#hidden);
                break;
            case 'observe': {
                const player = this.#net.player;
                if (
                    this.#hidden ||
                    !this.#playable ||
                    !player ||
                    this.#net.world !== this.#world ||
                    this.#net.transitioning ||
                    message.revision !== this.#revision ||
                    !Number.isSafeInteger(message.requestId)
                )
                    break;
                this.#io.emit({
                    type: 'observation',
                    revision: this.#revision,
                    tick: player.tick,
                    requestId: message.requestId,
                    kind: message.kind,
                    value: ExpeditionObservation.observe(player, message),
                });
                break;
            }
            case 'move-blocked':
                this.#net.noteMoveBlocked?.(message.reason);
                break;
        }
    };
    close = () => {
        if (this.#closed) return;
        this.#closed = true;
        clearInterval(this.#timer);
        this.#net.close();
    };
}
