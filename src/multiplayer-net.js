import { RegionReplayRecorder, ReplayEnvelope } from './expedition-replay.js';
import {
    REGION_COMMAND_FRAME,
    REGION_SEAL_FRAME,
    createRegionCommandInbox,
    createRegionInputClient,
    RegionInputContinuityError,
    createSingleRegionRecovery,
    getRegionCatchUpProgress,
} from '@gamekit/multiplayer';
import {
    createMultiplayerWorld,
    createColdMultiplayerRegion,
    multiplayerPlayer,
    joinMultiplayer,
    leaveMultiplayer,
    snapshotMultiplayer,
    serializeMultiplayerCheckpoint,
    restoreMultiplayer,
    stepGame,
    configureMultiplayerRegion,
    composeMultiplayerRegions,
    recoverAbandonedMultiplayerRegions,
    multiplayerRegionReport,
} from '@game/sim';
import {
    ExpeditionProtocol,
    MULTIPLAYER_CAPACITY,
    SNAPSHOT_MARKER,
    COMMAND_LIMIT,
    REGION_REPORT_INTERVAL,
    MULTIPLAYER_RECOVERY_ATTEMPT_MS,
    LIVE_JOIN_TAIL_BYTES,
    LIVE_JOIN_TAIL_PACKETS,
} from './multiplayer-protocol.js';
import { MultiplayerPeerProfiles, MultiplayerPacketBus } from './multiplayer-peers.js';
import { RegionCheckpointCodec } from './multiplayer-checkpoint.js';

import { MultiplayerDiagnostics } from './multiplayer-diagnostics.js';
import { pinmoriMultiplayer } from './multiplayer-controller.js';

const encoder = new TextEncoder(),
    decoder = new TextDecoder();
export class MultiplayerSession {
    #partySeat;
    #controller;
    #WebSocketClass;
    #onStatus;
    #onWorld;
    #onError;
    #onQaCommand;
    #recording;
    #profiles;
    #endpoint;
    #socket;
    #resumeKey;
    #relayChannel;
    #recovering;
    #hidden;
    #protocol;
    #tickMs;
    #diagnosticSettings;
    #diagnostics;
    #probeTimer;
    #localId;
    #world;
    #replica;
    #input;
    #staged;
    #transition;
    #sequence;
    #boundary;
    #boundarySent;
    #prepareId;
    #closed;
    #failure;
    #lastReport;
    #observer;
    #capture;
    #tabVisibility;
    #returning;
    #stale;
    #activations;
    #departures;
    #streamInbox;
    #streamEnabled;
    #wireReceiveAt;
    #latestSealReceivedAt;
    #checkpoints;
    #transport;
    #recovery;

    constructor({
        url,
        partySeat,
        profile,
        controller = pinmoriMultiplayer,
        WebSocketClass = globalThis.WebSocket,
        initiallyHidden = false,
        onStatus = () => {},
        onWorld = () => {},
        onError = () => {},
        onQaCommand = () => {},
        onReplay = null,
    }) {
        this.#partySeat = partySeat;
        this.#controller = controller;
        this.#WebSocketClass = WebSocketClass;
        this.#onStatus = onStatus;
        this.#onWorld = onWorld;
        this.#onError = onError;
        this.#onQaCommand = onQaCommand;
        this.#recording = onReplay ? new RegionReplayRecorder(onReplay) : null;
        this.#profiles = new MultiplayerPeerProfiles(profile);
        this.#endpoint = new URL(url);
        if (
            this.#partySeat !== undefined &&
            (!ExpeditionProtocol.privateExpedition(this.#partySeat?.channel) ||
                typeof this.#partySeat.ticket !== 'string' ||
                !this.#partySeat.ticket)
        ) {
            throw new Error('Invalid private expedition seat');
        }
        if (this.#partySeat) this.#endpoint.search = '';
        if (!['ws:', 'wss:'].includes(this.#endpoint.protocol)) throw new Error('WebSocket server required');
        this.#socket = null;
        this.#resumeKey = null;
        this.#relayChannel = null;
        this.#recovering = false;
        this.#hidden = Boolean(initiallyHidden);
        const { protocol, tickMs, diagnostics: diagnosticSettings } = this.#controller.settings;
        this.#protocol = protocol;
        this.#tickMs = tickMs;
        this.#diagnosticSettings = diagnosticSettings;
        this.#diagnostics = new MultiplayerDiagnostics(undefined, {
            tickMs: this.#tickMs,
            serverFreshMs: this.#diagnosticSettings.serverFreshMs,
        });
        this.#probeTimer = null;
        this.#sequence = 0;
        this.#boundary = null;
        this.#boundarySent = false;
        this.#prepareId = null;
        this.#closed = false;
        this.#failure = null;
        this.#lastReport = -Infinity;
        this.#observer = null;
        this.#capture = null;
        this.#tabVisibility = false;
        this.#returning = null;
        this.#stale = false;
        this.#activations = new Map();
        this.#departures = new Map();
        this.#streamInbox = null;
        this.#streamEnabled = false;
        this.#wireReceiveAt = null;
        this.#latestSealReceivedAt = null;
        this.#checkpoints = new Map();
        this.#transport = new MultiplayerPacketBus((data) => this.#send(data));
        this.#recovery = createSingleRegionRecovery({
            timeoutMs: MULTIPLAYER_RECOVERY_ATTEMPT_MS,
            onTimeout: () => this.#fail(new Error('Multiplayer recovery timed out')),
        });
        this.#openLink();
        this.#status('connecting');
    }

    #status(value) {
        this.#diagnostics.status(value);
        this.#onStatus.call(undefined, value);
    }

    #stopProbes() {
        clearInterval(this.#probeTimer);
        this.#probeTimer = null;
        this.#diagnostics.resetProbe();
    }

    #startProbes() {
        this.#stopProbes();
        const sendProbe = () => {
            if (this.#socket?.readyState === 1 && !this.#hidden) this.#control(this.#diagnostics.probe());
        };
        sendProbe();
        this.#probeTimer = setInterval(sendProbe, this.#diagnosticSettings.probeMs);
    }

    #enableStream() {
        if (this.#streamEnabled) this.#control({ type: 'command-stream-ready', epoch: this.#replica.group.epoch });
    }

    #send(data) {
        if (this.#closed || this.#socket?.readyState !== 1) return false;
        this.#socket.send(data);
        return true;
    }

    #control(m) {
        return this.#send(JSON.stringify(m));
    }

    #fail(error) {
        if (this.#closed || this.#failure) return;
        this.#failure = error instanceof Error ? error : new Error(String(error));
        this.#status('failed');
        this.#onError.call(undefined, this.#failure);
        this.close();
    }

    #discardLink() {
        this.#stopProbes();
        const current = this.#socket;
        this.#socket = null;
        try {
            current?.close();
        } catch {}
    }

    #startRecovery() {
        if (this.#closed || !this.#recovering || !this.#resumeKey || this.#hidden) return;
        const key = this.#resumeKey;
        this.#resumeKey = null;
        if (!this.#recovery.begin()) return this.#fail(new Error('Multiplayer recovery already used'));
        try {
            this.#openLink(key);
        } catch (error) {
            this.#fail(error);
        }
    }

    setHidden(value) {
        if (this.#closed || Boolean(value) === this.#hidden) return;
        if (value) this.#recording?.finish(this.#world, 'hidden');
        this.#hidden = Boolean(value);
        this.#diagnostics.visibilityChanged();
        if (this.#hidden) {
            if (this.#tabVisibility) this.#control({ type: 'tab-visibility', hidden: true });
        } else if (this.#world && this.#replica && !this.#observer && !this.#recovering) {
            if (!this.#returning) this.#returning = { waiting: this.#tabVisibility };
            if (this.#tabVisibility)
                this.#control({ type: 'tab-visibility', hidden: false, tick: this.#world.tick, stale: this.#stale });
        }
        this.#startRecovery();
    }

    #recoverOrFail(error, recoverable) {
        if (this.#closed || this.#failure) return;
        if (recoverable && this.#world && this.#resumeKey && !this.#recovering) {
            this.#recording?.finish(this.#world, 'recovery');
            this.#recovering = true;
            this.#returning = null;
            this.#stale = false;
            this.#input?.close();
            this.#input = null;
            this.#transport.clear();
            this.#replica = null;
            this.#staged = null;
            this.#transition = null;
            this.#boundary = null;
            this.#prepareId = null;
            this.#checkpoints.clear();
            this.#discardLink();
            this.#status('recovering');
            this.#startRecovery();
            return;
        }
        this.#fail(error);
    }

    #report(force = false) {
        if (!this.#world || !this.#replica || this.#closed || this.#observer) return;
        if (!force && this.#world.tick - this.#lastReport < REGION_REPORT_INTERVAL) return;
        const data = multiplayerRegionReport(this.#world);
        this.#control({
            type: 'region-report',
            epoch: this.#replica.group.epoch,
            tick: this.#world.tick,
            report: data,
        });
        this.#lastReport = this.#world.tick;
    }

    #checkBoundary() {
        if (this.#boundary !== null && this.#replica?.tick === this.#boundary && !this.#boundarySent) {
            this.#report(true);
            this.#boundarySent = true;
            this.#control({ type: 'boundary', transitionId: this.#prepareId, tick: this.#boundary });
        }
    }

    #stage() {
        const p = this.#transition;
        if (!p || this.#staged || p.sources.some((source) => !this.#checkpoints.has(source.epoch))) return;
        let next;
        if (p.sources.length) {
            next = composeMultiplayerRegions(p.sources.map((source) => this.#checkpoints.get(source.epoch)));
            if (next.tick !== p.tick) throw new Error('Region boundary tick mismatch');
            for (const id of p.leaveIds) if (multiplayerPlayer(next, id)) leaveMultiplayer(next, id);
            if (p.resetZones.length)
                next = recoverAbandonedMultiplayerRegions(next, p.resetZones, p.resetEpoch, p.initializedBoards);
        } else if (p.coldEntry) {
            const playerId = p.joinIds[0];
            next = createColdMultiplayerRegion({
                seed: p.seed,
                playerId,
                faction: p.factions[playerId],
                epoch: p.group.epoch,
                tick: p.tick,
                clearedBoards: p.clearedBoards,
            });
        } else next = createMultiplayerWorld({ seed: p.seed, playerId: p.joinIds[0] });
        for (const id of p.joinIds) if (!multiplayerPlayer(next, id)) joinMultiplayer(next, id, p.factions[id]);
        this.#staged = configureMultiplayerRegion(next, p.group, p.zones, p.initializedBoards);
        const actual = this.#staged.multiplayer.players
            .map((x) => x.id)
            .sort()
            .join(',');
        if (actual !== [...p.group.players].sort().join(',')) throw new Error('Region roster mismatch');
        this.#control({ type: 'staged', transitionId: p.transitionId, epoch: p.group.epoch });
    }

    #stepReplica({ tick, commands }) {
        if (this.#world.tick !== tick) throw new Error('Simulation tick mismatch');
        const measured = !this.#hidden && !this.#observer && !this.#world.multiplayer.held;
        const started = measured ? performance.now() : null;
        const join = this.#activations.get(tick);
        const leaving = this.#departures.get(tick);
        const inputCommands = [],
            localSequences = [];
        let move = null;
        const before = multiplayerPlayer(this.#world, this.#localId)?.base;
        for (const command of commands) {
            let data;
            try {
                data = JSON.parse(decoder.decode(command.payload));
            } catch {
                continue;
            }
            if (!ExpeditionProtocol.acceptsExpeditionCommand(data)) continue;
            const action = ReplayEnvelope.command(data, command.playerId);
            if (!action) continue;
            if (command.playerId === this.#localId) {
                localSequences.push(command.sequence);
                if (data?.type === 'move') move = command;
            }
            inputCommands.push(action);
        }
        const previous = move && before ? { x: before.x, y: before.y } : null;
        if (!this.#hidden && !this.#observer && !this.#returning && !this.#recovering)
            this.#recording?.before(this.#world, this.#localId, join, leaving, inputCommands);
        if (join) {
            this.#activations.delete(tick);
            joinMultiplayer(this.#world, join.playerId, join.faction, { live: true });
            this.#lastReport = -Infinity;
        }
        if (leaving) {
            this.#departures.delete(tick);
            for (const id of leaving) {
                leaveMultiplayer(this.#world, id);
                this.#profiles.leave(id);
            }
            this.#lastReport = -Infinity;
        }
        stepGame(this.#world, inputCommands);
        this.#recording?.after(this.#world);
        const held = this.#world.multiplayer.held === true;
        if (started !== null && !held) this.#diagnostics.simulation(performance.now() - started);
        for (const id of localSequences) this.#diagnostics.applied(id, tick, held);
        this.#diagnostics.apply(tick, move, multiplayerPlayer(this.#world, this.#localId), previous, held);
    }

    #installReplica(group, admissions = [], observing = false, allowPartialFirstBatch = observing) {
        this.#streamInbox = null;
        this.#latestSealReceivedAt = null;
        this.#diagnostics.epoch(group.epoch, this.#world.tick);
        this.#replica = this.#controller.createReplica({
            group,
            tick: this.#world.tick,
            admissions,
            allowPartialFirstBatch,
            step: (frame) => this.#stepReplica(frame),
        });
        const receiveBatch = this.#replica.receive.bind(this.#replica);
        this.#replica.receive = (sender, packet) => {
            const accepted = receiveBatch(sender, packet);
            if (accepted) {
                this.#streamInbox?.discardThrough(packet.toTick);
                this.#latestSealReceivedAt =
                    this.#observer || this.#returning || this.#hidden ? null : this.#wireReceiveAt;
                this.#diagnostics.receive(packet, this.#localId, !this.#hidden, this.#wireReceiveAt ?? undefined);
                for (const c of packet.commands) this.#onQaCommand.call(undefined, 'confirmed', c);
            }
            return accepted;
        };
        if (this.#streamEnabled)
            this.#streamInbox = createRegionCommandInbox({
                replica: this.#replica,
                onCommand: (c) => {
                    this.#diagnostics.commandResponse(
                        c,
                        this.#localId,
                        !this.#hidden,
                        this.#wireReceiveAt ?? undefined,
                    );
                    this.#onQaCommand.call(undefined, 'early', c);
                },
            });
        this.#input = createRegionInputClient({
            replica: this.#replica,
            localPlayerId: this.#localId,
            transport: this.#transport,
            observer: observing,
            onError: (error) => {
                if (this.#observer) {
                    if (!this.#observer.scheduled) this.#retryObserver();
                    else this.#fail(error);
                } else if (
                    error instanceof RegionInputContinuityError &&
                    this.#tabVisibility &&
                    (this.#hidden || this.#returning)
                )
                    this.#stale = true;
                else this.#recoverOrFail(error, error instanceof RegionInputContinuityError);
            },
        });
    }

    #releaseObserver() {
        if (
            !this.#observer?.granted ||
            !this.#world ||
            !this.#replica ||
            !multiplayerPlayer(this.#world, this.#localId)
        )
            return;
        if (this.#replica.tick < this.#observer.granted.tick) return;
        this.#observer = null;
        this.#lastReport = -Infinity;
        this.#onWorld.call(undefined, this);
        this.#status('playing');
        this.#diagnostics.join('playable', { tick: this.#world.tick });
        this.#report(true);
        this.#enableStream();
    }

    #reportObserver() {
        const p = this.#observer;
        if (
            !p ||
            !this.#replica ||
            p.scheduled ||
            p.retry ||
            p.lastReady === this.#replica.tick ||
            this.#replica.sealedThrough - this.#replica.tick > 1
        )
            return;
        if (p.lastReady === undefined) this.#diagnostics.join('caught-up', { tick: this.#replica.tick });
        p.lastReady = this.#replica.tick;
        this.#control({ type: 'observe-ready', id: p.id, epoch: p.epoch, tick: this.#replica.tick });
    }

    #clearObserver() {
        if (!this.#observer) return;
        this.#input?.close();
        this.#input = null;
        this.#transport.clear();
        this.#replica = null;
        this.#world = null;
        this.#observer = null;
        this.#activations.clear();
        this.#departures.clear();
    }

    #retryObserver() {
        if (!this.#observer || this.#observer.retry) return;
        this.#observer.retry = true;
        this.#diagnostics.join('retry');
        this.#control({ type: 'observe-retry', id: this.#observer.id });
    }

    async #sendCaptureIfReady() {
        const request = this.#capture;
        if (
            !request ||
            request.started ||
            this.#closed ||
            !this.#world ||
            this.#observer ||
            this.#transition ||
            this.#replica?.group.epoch !== request.epoch ||
            this.#world.tick < request.minTick
        )
            return;
        request.started = true;
        const tick = this.#world.tick;
        try {
            const start = performance.now();
            const snapshot = serializeMultiplayerCheckpoint(this.#world);
            const serialized = performance.now();
            const frame = await RegionCheckpointCodec.encode(snapshot, request.id, request.epoch);
            this.#diagnostics.join('donor-capture', {
                tick,
                bytes: frame.length,
                serializeMs: Math.round(serialized - start),
                encodeMs: Math.round(performance.now() - serialized),
            });
            if (this.#closed || this.#capture !== request || this.#replica?.group.epoch !== request.epoch) return;
            this.#control({ type: 'observe-captured', id: request.id, epoch: request.epoch, tick });
            this.#send(frame);
        } catch {
            // The observer retries with another donor; never terminate the playing donor.
            if (!this.#closed && this.#capture === request)
                this.#control({ type: 'observe-capture-failed', id: request.id, epoch: request.epoch });
        } finally {
            if (this.#capture === request) this.#capture = null;
        }
    }

    async #receiveObservedSnapshot(bytes, p) {
        if (p.decoding || this.#replica) return;
        p.decoding = true;
        this.#diagnostics.join('snapshot-received', { bytes: bytes.length, tick: p.meta.tick });
        try {
            const result = await RegionCheckpointCodec.decode(bytes);
            if (this.#closed || this.#observer !== p || p.retry) return;
            if (
                result.sourceEpoch !== p.epoch ||
                result.snapshot.state.tick !== p.meta.tick ||
                result.snapshot.state.multiplayer.region?.epoch !== p.epoch
            )
                throw new Error('Invalid observer checkpoint');
            this.#world = restoreMultiplayer(result.snapshot);
            const actual = this.#world.multiplayer.players.map((x) => x.id).sort();
            const members = [...p.meta.members].sort();
            if (JSON.stringify(actual) !== JSON.stringify(members) || actual.includes(this.#localId))
                throw new Error('Invalid observer roster');
            this.#installReplica(p.meta.group, p.meta.admissions, true);
            this.#diagnostics.join('snapshot-restored', { tick: this.#world.tick });
            for (const batch of p.queue) this.#transport.deliver(batch);
            p.queue.length = 0;
            p.bytes = 0;
            this.#reportObserver();
        } catch {
            this.#retryObserver();
        }
    }

    #lockReturnRange() {
        if (!this.#returning || this.#returning.waiting || !this.#replica || this.#returning.range) return;
        // Use the first known sealed range; incoming live batches must not
        // enlarge the denominator and move the displayed progress backwards.
        if (this.#replica.sealedThrough > this.#replica.tick + 1) {
            this.#returning.range = { startTick: this.#replica.tick, targetTick: this.#replica.sealedThrough };
        }
    }

    #tabReturnProgress() {
        if (this.#recovering) return { phase: 'reconnecting', percent: null };
        if (!this.#returning) return null;
        if (this.#returning.waiting)
            return { phase: this.#returning.id === undefined ? 'checking' : 'checkpoint', percent: null };
        const progress =
            this.#replica &&
            this.#returning.range &&
            getRegionCatchUpProgress({
                ...this.#returning.range,
                appliedTick: this.#replica.tick,
            });
        if (!progress || progress.fraction >= 1) return { phase: 'finalizing', percent: null };
        return { phase: 'applying', percent: Math.floor(progress.fraction * 100) };
    }

    #finishTabReturn() {
        if (
            !this.#returning ||
            this.#returning.waiting ||
            this.#hidden ||
            !this.#replica ||
            this.#replica.sealedThrough - this.#replica.tick > 1
        )
            return;
        if (this.#returning.id !== undefined) this.#control({ type: 'tab-resume-applied', id: this.#returning.id });
        this.#returning = null;
        this.#stale = false;
        this.#lastReport = -Infinity;
        this.#onWorld.call(undefined, this);
        this.#status('playing');
        this.#report(true);
        this.#enableStream();
    }

    async #restoreTabSnapshot(bytes, p) {
        const result = await RegionCheckpointCodec.decode(bytes);
        if (this.#closed || this.#returning !== p) return;
        if (
            result.sourceEpoch !== p.epoch ||
            result.snapshot.state.tick !== p.meta.tick ||
            result.snapshot.state.multiplayer.region?.epoch !== p.epoch
        )
            throw new Error('Invalid tab checkpoint');
        const next = restoreMultiplayer(result.snapshot);
        const roster = next.multiplayer.players.map((x) => x.id).sort();
        if (JSON.stringify(roster) !== JSON.stringify([...p.meta.members].sort()) || !roster.includes(this.#localId))
            throw new Error('Invalid tab checkpoint roster');
        this.#world = next;
        this.#activations.clear();
        this.#departures.clear();
        this.#input?.close();
        this.#transport.clear();
        this.#stale = false;
        this.#installReplica(p.meta.group, p.meta.admissions, false, true);
        this.#diagnostics.join('tab-snapshot-restored', { tick: this.#world.tick });
        for (const batch of p.queue) this.#transport.deliver(batch);
        p.queue.length = 0;
        p.bytes = 0;
        p.restored = true;
        p.waiting = !p.ready;
        if (this.#stale) throw new Error('Invalid tab checkpoint tail');
    }

    async #receiveControl(message) {
        switch (message.type) {
            case 'welcome':
                if (this.#partySeat && message.channel !== this.#partySeat.channel)
                    throw new Error('Unexpected private expedition channel');
                this.#streamEnabled = message.commandStream === 1;
                this.#tabVisibility = message.tabVisibility === 1;
                if (this.#tabVisibility && this.#hidden) this.#control({ type: 'tab-visibility', hidden: true });
                if (
                    this.#recovering &&
                    (message.resumed !== true ||
                        message.id !== this.#localId ||
                        (this.#relayChannel && message.channel !== this.#relayChannel))
                )
                    throw new Error('Recovery returned a different village');
                this.#localId = message.id;
                if (message.netDiagnostics === 1) this.#startProbes();
                if (!this.#recovering) {
                    this.#resumeKey = message.resumeKey ?? null;
                    this.#relayChannel = message.channel ?? null;
                    this.#status('waiting');
                }
                break;
            case 'net-pong':
                this.#diagnostics.pong(message.nonce, message.region);
                break;
            case 'observe-start':
                this.#clearObserver();
                this.#observer = { id: message.id, epoch: message.epoch, queue: [], bytes: 0 };
                this.#status('observing');
                this.#diagnostics.join('observing', { epoch: message.epoch });
                break;
            case 'observe-capture':
                this.#capture = { ...message, started: false };
                void this.#sendCaptureIfReady();
                break;
            case 'tab-resume-start':
                this.#returning = { ...message, waiting: true, queue: [], bytes: 0 };
                this.#status('synchronizing');
                break;
            case 'tab-resume-keep':
                if (!this.#returning || (message.id !== undefined && message.id !== this.#returning.id)) break;
                if (this.#returning.meta) {
                    this.#returning.ready = true;
                    this.#returning.waiting = !this.#returning.restored;
                    break;
                }
                if (this.#stale) {
                    this.#recoverOrFail(new RegionInputContinuityError('Tab replica has no current checkpoint'), true);
                    break;
                }
                this.#returning = { waiting: false };
                break;
            case 'tab-resume-ready':
                if (this.#returning?.id === message.id) {
                    this.#returning.ready = true;
                    this.#returning.waiting = !this.#returning.restored;
                }
                break;
            case 'observe-snapshot':
                if (this.#returning?.id === message.id && this.#returning.epoch === message.epoch) {
                    this.#returning.meta = message;
                    break;
                }
                if (this.#observer?.id === message.id && this.#observer.epoch === message.epoch)
                    this.#observer.meta = message;
                break;
            case 'observe-reset':
                if (this.#observer?.id === message.id) {
                    this.#clearObserver();
                    this.#status('waiting');
                }
                break;
            case 'observe-scheduled':
                if (this.#observer?.id === message.id) {
                    this.#observer.scheduled = true;
                    this.#status('joining');
                    this.#diagnostics.join('scheduled', { tick: message.tick });
                }
                break;
            case 'activate-at':
                if (this.#replica?.group.epoch === message.epoch && message.tick >= this.#replica.tick)
                    this.#activations.set(message.tick, message);
                break;
            case 'depart-at':
                if (this.#replica?.group.epoch === message.epoch && message.tick >= this.#replica.tick)
                    this.#departures.set(message.tick, message.players);
                break;
            case 'member-ready':
                if (this.#replica?.group.epoch !== message.epoch) break;
                this.#profiles.update(message.profiles);
                this.#replica.authorizePlayerAt(message.playerId, message.tick);
                if (this.#observer && message.playerId === this.#localId) {
                    this.#observer.granted = message;
                    this.#releaseObserver();
                }
                break;
            case 'prepare':
                if (!this.#replica) throw new Error('Prepare before admission');
                this.#prepareId = message.transitionId;
                this.#boundary = message.tick;
                this.#boundarySent = false;
                this.#replica.stopAt(this.#boundary);
                this.#status('synchronizing');
                this.#checkBoundary();
                break;
            case 'stage':
                this.#clearObserver();
                this.#capture = null;
                this.#transition = message;
                this.#staged = null;
                this.#checkpoints.clear();
                this.#status('synchronizing');
                if (
                    this.#replica &&
                    this.#world &&
                    message.sources.some((source) => source.epoch === this.#replica.group.epoch)
                ) {
                    if (this.#world.tick !== message.tick) throw new Error('Local checkpoint boundary mismatch');
                    this.#checkpoints.set(this.#replica.group.epoch, snapshotMultiplayer(this.#world));
                }
                this.#stage();
                break;
            case 'snapshot-request': {
                if (
                    !this.#world ||
                    this.#world.tick !== message.tick ||
                    this.#replica.group.epoch !== message.sourceEpoch ||
                    this.#transition?.transitionId !== message.transitionId
                )
                    throw new Error('Invalid checkpoint request');
                const current = this.#transition;
                const frame = await RegionCheckpointCodec.encode(
                    this.#checkpoints.get(message.sourceEpoch),
                    message.transitionId,
                    message.sourceEpoch,
                );
                if (!this.#closed && this.#transition === current) this.#send(frame);
                break;
            }
            case 'commit':
                if (
                    !this.#staged ||
                    this.#transition?.transitionId !== message.transitionId ||
                    this.#transition.group.epoch !== message.epoch
                )
                    throw new Error('Commit without staged world');
                this.#recording?.finish(this.#world, 'transition');
                this.#input?.close();
                this.#returning = null;
                this.#stale = false;
                this.#world = this.#staged;
                this.#staged = null;
                this.#boundary = null;
                this.#boundarySent = false;
                this.#prepareId = null;
                this.#sequence = 0;
                this.#activations.clear();
                this.#departures.clear();
                this.#profiles.update(message.profiles);
                this.#installReplica(this.#transition.group);
                this.#transition = null;
                this.#checkpoints.clear();
                this.#lastReport = -Infinity;
                this.#recovery.finish();
                this.#recovering = false;
                this.#onWorld.call(undefined, this);
                this.#status('playing');
                this.#report(true);
                this.#enableStream();
                break;
            case 'abort':
                if (
                    this.#transition?.transitionId !== message.transitionId &&
                    this.#prepareId !== message.transitionId &&
                    !!this.#world
                )
                    break;
                this.#staged = null;
                this.#transition = null;
                this.#checkpoints.clear();
                this.#boundary = null;
                this.#boundarySent = false;
                this.#prepareId = null;
                this.#replica?.resume();
                this.#status(this.#world ? 'playing' : 'waiting');
                break;
            case 'error':
                this.#fail(new Error(message.message || 'Multiplayer unavailable'));
                break;
            default:
                throw new Error('Unknown multiplayer control');
        }
    }

    async #receive(data) {
        if (this.#closed) return;
        if (typeof data === 'string') {
            await this.#receiveControl(JSON.parse(data));
            return;
        }
        const bytes = new Uint8Array(data);
        if (this.#returning?.meta && !this.#returning.restored) {
            const p = this.#returning;
            if (
                bytes[0] === SNAPSHOT_MARKER &&
                new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(1) === p.id
            ) {
                await this.#restoreTabSnapshot(bytes, p);
                return;
            }
            p.bytes += bytes.length;
            if (p.bytes > LIVE_JOIN_TAIL_BYTES || p.queue.length >= LIVE_JOIN_TAIL_PACKETS)
                throw new Error('Tab checkpoint tail exceeded');
            p.queue.push(bytes);
            return;
        }
        if (this.#stale && bytes[0] !== SNAPSHOT_MARKER) return;
        if (bytes[0] === REGION_COMMAND_FRAME || bytes[0] === REGION_SEAL_FRAME) {
            if (!this.#streamInbox || this.#observer) throw new Error('Command stream before playable');
            this.#wireReceiveAt = performance.now();
            try {
                this.#streamInbox.receive(bytes);
            } catch (error) {
                if (
                    error instanceof RegionInputContinuityError &&
                    this.#tabVisibility &&
                    (this.#hidden || this.#returning)
                )
                    this.#stale = true;
                else throw error;
            } finally {
                this.#wireReceiveAt = null;
            }
            return;
        }
        if (bytes[0] === SNAPSHOT_MARKER) {
            const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            if (this.#observer?.meta && header.getUint32(1) === this.#observer.id) {
                await this.#receiveObservedSnapshot(bytes, this.#observer);
                return;
            }
            const current = this.#transition;
            if (!current) return;
            if (header.getUint32(1) !== current.transitionId) return;
            const result = await RegionCheckpointCodec.decode(bytes);
            if (this.#closed || this.#transition !== current) return;
            if (
                !current.sources.some((s) => s.epoch === result.sourceEpoch) ||
                this.#checkpoints.has(result.sourceEpoch)
            )
                throw new Error('Unexpected region source');
            const r = result.snapshot?.state?.multiplayer?.region;
            if (r?.epoch !== result.sourceEpoch || result.snapshot.state.tick !== current.tick)
                throw new Error('Invalid region source boundary');
            this.#checkpoints.set(result.sourceEpoch, result.snapshot);
            this.#stage();
        } else if (this.#observer && !this.#replica) {
            if (!this.#observer.meta || this.#observer.retry) return;
            this.#observer.bytes += bytes.length;
            if (this.#observer.bytes > LIVE_JOIN_TAIL_BYTES || this.#observer.queue.length >= LIVE_JOIN_TAIL_PACKETS) {
                this.#retryObserver();
                return;
            }
            this.#observer.queue.push(bytes);
        } else if (!this.#observer?.retry) {
            this.#wireReceiveAt = performance.now();
            try {
                this.#transport.deliver(bytes);
            } finally {
                this.#wireReceiveAt = null;
            }
        }
    }

    #openLink(key = null) {
        const destination = new URL(this.#endpoint);
        if (key && this.#relayChannel) destination.searchParams.set('channel', this.#relayChannel);
        else if (this.#partySeat) destination.searchParams.set('partyChannel', this.#partySeat.channel);
        else if (!key) destination.searchParams.set('channels', '1');
        const link = new this.#WebSocketClass(destination.href);
        this.#socket = link;
        link.binaryType = 'arraybuffer';
        link.addEventListener('open', () => {
            if (this.#socket === link)
                this.#control({
                    type: 'hello',
                    version: this.#protocol,
                    recovery: 1,
                    netDiagnostics: 1,
                    commandStream: 1,
                    tabVisibility: 1,
                    ...(this.#profiles.own && { profile: this.#profiles.own }),
                    ...(key ? { resume: key } : this.#partySeat && { partyTicket: this.#partySeat.ticket }),
                });
        });
        link.addEventListener('message', (event) => {
            if (this.#socket === link)
                void this.#receive(event.data).catch((error) => {
                    if (this.#socket === link) this.#fail(error);
                });
        });
        link.addEventListener('error', () => {
            if (this.#socket === link) this.#recoverOrFail(new Error('Multiplayer connection failed'), true);
        });
        link.addEventListener('close', () => {
            if (this.#socket === link) this.#recoverOrFail(new Error('Multiplayer connection closed'), true);
        });
    }

    profileForPlayer(id) {
        return this.#profiles.label(id, this.#localId);
    }

    get player() {
        return this.#world && multiplayerPlayer(this.#world, this.#localId);
    }

    get world() {
        return this.#world;
    }

    get id() {
        return this.#localId;
    }

    get channel() {
        return this.#relayChannel;
    }

    get group() {
        if (!this.#replica) return null;
        return { ...this.#replica.group, players: this.#world.multiplayer.players.map((p) => p.id).sort() };
    }

    get connected() {
        return !this.#closed && !this.#recovering && !this.#observer && !!this.#replica;
    }

    get observing() {
        return !!this.#observer;
    }

    get recovering() {
        return this.#recovering;
    }

    get returning() {
        return !!this.#returning;
    }

    get returnProgress() {
        return this.#tabReturnProgress();
    }

    get confirmedBacklog() {
        return this.#closed || !this.#replica ? 0 : Math.max(0, this.#replica.sealedThrough - this.#replica.tick);
    }

    get canAdvance() {
        return this.confirmedBacklog > 0;
    }

    get lastTickReceivedAt() {
        return this.#latestSealReceivedAt;
    }

    get epoch() {
        return this.#replica?.group.epoch ?? null;
    }

    get transitioning() {
        return (
            !!this.#observer ||
            !!this.#returning ||
            this.#recovering ||
            this.#boundary !== null ||
            !!this.#transition ||
            this.#world?.multiplayer.held === true
        );
    }

    get error() {
        return this.#failure;
    }

    badgeMetrics() {
        return this.#diagnostics.badge();
    }

    diagnostics() {
        return { peerId: this.#localId ?? null, channel: this.#relayChannel, ...this.#diagnostics.snapshot() };
    }

    noteMoveBlocked(reason) {
        this.#diagnostics.blocked(reason, this.#world?.tick ?? null);
    }

    advance(maxSteps = 1) {
        if (!this.#replica || this.#closed || (this.#returning?.waiting && this.#boundary === null) || this.#stale)
            return 0;
        try {
            this.#lockReturnRange();
            const n = this.#replica.advance(this.#replica.sealedThrough, maxSteps);
            if (this.#observer) {
                this.#releaseObserver();
                this.#reportObserver();
            } else if (n) this.#report(this.#world.multiplayer.held === true);
            this.#checkBoundary();
            if (this.#capture && !this.#capture.started) void this.#sendCaptureIfReady();
            this.#finishTabReturn();
            return n;
        } catch (error) {
            if (this.#observer && !this.#observer.scheduled) this.#retryObserver();
            else this.#fail(error);
            return 0;
        }
    }

    command(command) {
        if (!ExpeditionProtocol.acceptsExpeditionCommand(command)) return false;
        if (!this.#input || this.#closed || this.transitioning) {
            if (command.type === 'move') this.noteMoveBlocked('not-ready');
            return false;
        }
        const bytes = encoder.encode(JSON.stringify(command));
        if (bytes.length > COMMAND_LIMIT) return false;
        const id = ++this.#sequence;
        const sent = this.#input.submit(id, bytes);
        this.#diagnostics.send(id, command.type, this.#world.tick, sent);
        return sent;
    }

    close() {
        if (this.#closed) return;
        this.#recording?.finish(this.#world, this.#failure ? 'error' : 'exit');
        this.#control({ type: 'leave' });
        this.#closed = true;
        this.#recovery.finish();
        this.#input?.close();
        this.#transport.clear();
        this.#discardLink();
    }
}
