import { CONFIG, createGame, stepGame, serializeDuel, restoreDuel, duelPlayer } from '@game/sim';
import { tickTime } from '@gamekit/deterministic';
import { createSession, profiles } from '@gamekit/rollback';
import { PresentationEventQueue } from '@gamekit/presentation-events';
import { createNostrRoom } from '@gamekit/transport';
import { afterNextPaint } from './duel-preparation.js';

const time = tickTime({ tickRate: CONFIG.tickRate });
export const DUEL_NETWORK_VERSION = 'pinmori-duel27';
export const DUEL_CONNECTION = Object.freeze({
    hostWaitMs: 3600000,
    guestFindMs: 30000,
    peerAttemptMs: 15000,
    signalRetryMs: 1000,
    reconnectMs: 30000,
    syncTimeoutMs: 15000,
    statusIntervalMs: 250,
    relays: ['wss://nos.lol', 'wss://relay.damus.io', 'wss://relay.snort.social', 'wss://relay.primal.net'],
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:3478' }],
});
const timing = Object.freeze({
    inputDelayMs: 100,
    maxInputDelayMs: 400,
    rollbackWindowMs: 600,
    historyMs: 3200,
    checksumMs: 1000,
    reconnectMs: DUEL_CONNECTION.reconnectMs,
    interruptMs: 1000,
});
const profile = {
    ...profiles.rts,
    tickRate: CONFIG.tickRate,
    inputScheduling: 'network',
    baseInputDelayTicks: time.ceilTicks(timing.inputDelayMs),
    minInputDelayTicks: 0,
    maxInputDelayTicks: time.ceilTicks(timing.maxInputDelayMs),
    rollbackWindowTicks: time.ceilTicks(timing.rollbackWindowMs),
    stateHistorySize: time.ceilTicks(timing.historyMs),
    checksumInterval: time.ceilTicks(timing.checksumMs),
    maxCatchupSteps: time.ceilTicks(CONFIG.timing.maxCatchupMs),
    peerInterruptMs: timing.interruptMs,
    peerTimeoutMs: timing.reconnectMs,
};
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const encode = (value) => encoder.encode(JSON.stringify(value));
const decode = (bytes) => JSON.parse(decoder.decode(bytes));
const commandTypes = new Set([
    'move', 'attack', 'recall', 'ratios', 'production', 'build',
    'demolish', 'upgrade-facilities', 'expand-village', 'research', 'repair', 'merge',
]);

export function createDuelSession({ seed, sessionId, localPlayerId, transport, clock, onEvent }) {
    let world = createGame({ mode: 'duel', seed });
    const index = localPlayerId === 'a' ? 0 : 1;
    const confirmedResearch = [];
    const recoveringResearch = [];
    const researchFeedback = new PresentationEventQueue({
        adapters: { research: { start: ({ payload }) => { confirmedResearch.push(payload); } } },
    });
    const adapter = {
        saveInto(out) {
            out.write(encoder.encode(serializeDuel(world)));
        },
        load(bytes) {
            world = restoreDuel(decoder.decode(bytes));
            recoveringResearch.length = 0;
        },
        validateSnapshot(bytes, context) {
            try {
                const value = restoreDuel(decoder.decode(bytes));
                return value.seed === seed && value.tick === context.tick;
            } catch {
                return false;
            }
        },
        step({ tick, inputs, recovering, replaying }) {
            if (world.tick !== tick) throw new Error('대전 시뮬레이션 틱 불일치');
            const commands = [];
            for (const frame of inputs) {
                const playerIndex = frame.playerId === 'a' ? 0 : 1;
                for (const item of frame.commands) {
                    let command;
                    try { command = decode(item.payload); } catch { continue; }
                    if (!command || !commandTypes.has(command.type)) continue;
                    if (command.type === 'merge'
                        && typeof command.unitType !== 'string') continue;
                    commands.push({ ...command, playerIndex });
                }
            }
            stepGame(world, commands);
            if (replaying || !commands.some((command) => command.type === 'research' && command.playerIndex === index)) return;
            const villageId = duelPlayer(world, index).id;
            for (const event of world.events) {
                if (event.type !== 'research' || event.villageId !== villageId || event.tick !== tick) continue;
                const feedback = {
                    tick, sequence: event.level, entityId: event.researchId, generation: 0,
                    kind: 'research', payload: event, durationMs: 0,
                };
                if (recovering) recoveringResearch.push(feedback);
                else if (tick > researchFeedback.confirmedTick) researchFeedback.emit(feedback);
            }
        },
    };
    const session = createSession({
        players: ['a', 'b'], localPlayerId, authorityPlayerId: 'a',
        sessionId, simulationVersion: DUEL_NETWORK_VERSION,
        seed, inputSize: 1, profile, adapter, clock,
        onEvent(event) {
            const firstUnconfirmed = researchFeedback.confirmedTick + 1;
            if (event.type === 'rollback') {
                researchFeedback.beginRollback(Math.max(event.from, firstUnconfirmed));
            } else if (event.type === 'reconciled') {
                researchFeedback.endRollback();
            } else if (event.type === 'recovered') {
                const from = Math.max(event.from, firstUnconfirmed);
                researchFeedback.beginRollback(from);
                for (const feedback of recoveringResearch) {
                    if (feedback.tick >= from) researchFeedback.emit(feedback);
                }
                researchFeedback.endRollback();
                recoveringResearch.length = 0;
            }
            onEvent?.(event);
        },
    });
    session.attachTransport(localPlayerId === 'a' ? 'b' : 'a', transport);
    return {
        session, index,
        get world() { return world; },
        get player() { return duelPlayer(world, index); },
        get confirmedResult() {
            return world.status === 'finished' && session.confirmedTick >= world.duel.finishedTick - 1
                ? world.duel.result : null;
        },
        command(command) {
            if (world.status !== 'playing' || !commandTypes.has(command?.type)) return;
            return session.queueCommand(encode(command));
        },
        drainConfirmedResearch(present) {
            if (session.failure || session.resimulating) return;
            const through = Math.min(session.confirmedTick, session.tick - 1);
            if (through >= 0) researchFeedback.confirmThrough(through);
            if (confirmedResearch.length) confirmedResearch.splice(0).forEach(present);
        },
        close() {
            session.close();
            researchFeedback.dispose();
        },
    };
}

// Only the application lobby lives here. GameKit owns signaling, ICE, data
// channels, retransmission and rollback. Status is available before room creation resolves.
export function duelConnectionError(error) {
    const code = String(error?.code ?? error?.reason ?? 'connection-error');
    const detail = String(error?.message ?? (typeof error === 'string' ? error : '')).slice(0, 400);
    let message;
    if (code === 'version-mismatch')
        message = '게임 버전이 달라 연결할 수 없어요. 두 기기 모두 새로고침해 주세요.';
    else if (code === 'room-in-use') message = '이미 사용 중인 방 코드예요. 새 방을 만들어 주세요.';
    else if (code === 'timeout') message = '방을 찾지 못했거나 연결 시간이 초과됐어요. 코드와 방장 접속 상태를 확인해 주세요.';
    else if (code === 'reconnect-timeout') message = '30초 안에 연결을 복구하지 못했어요.';
    else if (code === 'sync-timeout' || code === 'handshake-mismatch') message = '상대와 게임 상태 동기화에 실패했어요. 두 기기를 새로고침하고 다시 연결해 주세요.';
    else if (['connect-timeout', 'rtc-failed', 'negotiation-error'].includes(code)) message = '상대를 찾았지만 직접 연결하지 못했어요. 다른 네트워크에서 다시 시도해 주세요.';
    else if (/WebCrypto|secure context|secure randomness/i.test(detail))
        message = '보안 연결이 필요해요. 최신 Chrome 또는 Edge에서 HTTPS 주소로 열어 주세요.';
    else if (/Nostr relay|Nostr WebSocket error|signaling|relay/i.test(detail))
        message = '방 검색 서버에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.';
    else if (/WebRTC|RTCPeerConnection|WebSocket support|secure context|crypto/i.test(detail))
        message = '이 브라우저에서 온라인 연결을 사용할 수 없어요. 최신 Chrome 또는 Edge에서 HTTPS로 열어 주세요.';
    else message = '대전 연결 중 오류가 발생했어요. 다시 시도해 주세요.';
    return { code, detail, message };
}

export async function openDuelRoom({ role, code, signal, onStatus, onRound, onExit, onDiagnostic }) {
    const startedAt = performance.now();
    const diagnostics = [];
    const relayStates = new Map();
    let room = null;
    let round = 0;
    let active = null;
    let preparing = false;
    let currentStart = null;
    let ready = false;
    let remoteReady = false;
    let closed = false;
    let ended = false;
    let interruptedAt = null;
    let syncAt = null;
    let phase = 'signaling';
    let failure = null;
    let lastIssue = null;
    let displayedCode = role === 'join' ? code : null;
    let lastPoll = -Infinity;
    let deadline = null;
    const record = (event) => {
        const entry = {
            atMs: Math.round(performance.now() - startedAt),
            type: String(event.type ?? 'event'),
        };
        for (const key of ['state', 'status', 'reason', 'code', 'relay', 'kind', 'local', 'remote', 'message'])
            if (event[key] != null) entry[key] = String(event[key]).slice(0, 400);
        if (event.error?.message && !entry.message) entry.message = String(event.error.message).slice(0, 400);
        diagnostics.push(entry);
        if (diagnostics.length > 64) diagnostics.shift();
        onDiagnostic?.(entry);
    };
    const notify = () => {
        if (closed || signal?.aborted) return;
        const now = performance.now();
        onStatus?.({
            code: displayedCode, role, phase,
            state: room?.state ?? 'connecting', ready, remoteReady, round,
            relayReady: [...relayStates.values()].filter((v) => v === 'connected').length,
            relayTotal: DUEL_CONNECTION.relays.length,
            elapsedMs: Math.round(now - startedAt),
            remainingMs: deadline == null ? null : Math.max(0, deadline - now),
            reconnectMs: interruptedAt === null ? null : Math.max(0, timing.reconnectMs - (now - interruptedAt)),
            rtcState: room?.peerConnection?.connectionState ?? null,
            iceState: room?.peerConnection?.iceConnectionState ?? null,
            failure, lastIssue,
        });
    };
    const exit = (error, peerLeft = false) => {
        if (closed || ended || signal?.aborted) return;
        ended = true;
        failure = peerLeft ? { code: 'peer-left', message: '상대가 방에서 나갔어요.', detail: '' }
            : duelConnectionError(error);
        phase = 'failed';
        record({ type: 'exit', code: failure.code, message: failure.detail });
        notify();
        onExit?.(failure.message, peerLeft, failure);
    };
    const send = (message) => room?.app.send(encode(message)) !== false && !!room;

    // Capture early relay events via the factory callback, not just room.subscribe().
    // The latter cannot see events emitted before createNostrRoom resolves.
    function handleTransportEvent(event) {
        if (closed || ended || signal?.aborted) return;
        // 'published' means an event was accepted, not a relay state transition.
        // Do not fill the diagnostic ring with routine heartbeat publications.
        if (event.type === 'signaler' && event.status === 'published') return;
        record(event);
        if (event.type === 'signaler') {
            if (event.relay && ['connecting', 'connected', 'error', 'closed'].includes(event.status))
                relayStates.set(event.relay, event.status);
            if (event.status === 'closed' && !event.relay) relayStates.clear();
            if (event.status === 'error') lastIssue = { code: 'relay-error', detail: event.message ?? '' };
        } else if (event.type === 'room') {
            // A host code is public only after the SDK's collision check has completed.
            if (role === 'join') displayedCode = event.room ?? displayedCode;
        } else if (event.type === 'signaling-ready') {
            displayedCode = event.room ?? displayedCode;
            if (interruptedAt !== null || active) phase = 'reconnecting';
            else {
                phase = role === 'host' ? 'waiting' : 'finding';
                deadline ??= role === 'join' ? performance.now() + DUEL_CONNECTION.guestFindMs : null;
            }
        } else if (event.type === 'version-mismatch') {
            lastIssue = { code: 'version-mismatch', detail: 'local ' + event.local + ' / remote ' + event.remote };
        } else if (event.type === 'attempt-failed' || event.type === 'error') {
            lastIssue = { code: event.reason ?? event.code ?? 'connection-error', detail: event.message ?? event.error?.message ?? '' };
            if (event.type === 'attempt-failed' && room?.generation === 0 && role === 'host') {
                // A failed first guest may reload and receive a new identity. Only
                // before the first match, release the old pairing so it can rejoin.
                queueMicrotask(() => {
                    if (!closed && !ended && !active && room?.state === 'connecting')
                        room.reconnect({ reason: 'retry-first-peer', newPeer: true });
                });
            }
        } else if (event.type === 'state') {
            if (event.state === 'interrupted') {
                if (interruptedAt === null) interruptedAt = performance.now();
                phase = 'reconnecting';
            } else if (event.state === 'open') {
                interruptedAt = null;
                lastIssue = null;
                deadline = null;
                phase = active && active.confirmedResult === null ? 'syncing' : 'lobby';
                if (active && active.confirmedResult === null) syncAt = performance.now();
                send({ type: 'ready', round, ready });
                if (role === 'host' && currentStart) send(currentStart);
                startIfReady();
            } else if (event.state === 'failed') {
                const reason = event.reason ?? room?.failure?.reason ?? 'timeout';
                const cause = reason === 'timeout' && ['connect-timeout', 'rtc-failed', 'negotiation-error'].includes(lastIssue?.code) ? lastIssue.code : reason;
                exit({ code: cause, message: lastIssue?.detail || room?.failure?.message || reason });
            }
        }
        notify();
    }

    async function install(seed, number) {
        if (closed || ended || preparing || signal?.aborted || number !== round + 1) return;
        try {
            active?.close();
            round = number;
            ready = false;
            remoteReady = false;
            phase = 'syncing';
            syncAt = null;
            preparing = true;
            notify();
            await afterNextPaint();
            if (closed || ended || signal?.aborted) return;
            active = createDuelSession({
                seed, sessionId: room.sessionId + ':' + round, localPlayerId: room.localPlayerId,
                transport: room.transport, onEvent: (event) => {
                    if (event.type === 'peer-interrupted' && interruptedAt === null) {
                        interruptedAt = performance.now();
                        phase = 'reconnecting';
                        // GameKit heartbeat may detect loss before RTC does.
                        queueMicrotask(() => {
                            if (!closed && !ended && interruptedAt !== null && room.state === 'open')
                                room.reconnect({ reason: 'peer-heartbeat' });
                        });
                    }
                    if (event.type === 'peer-resumed' && room.state === 'open') interruptedAt = null;
                    if (['peer-ready', 'peer-resumed', 'reconciled', 'recovered', 'peer-interrupted', 'peer-timeout', 'version-mismatch', 'handshake-mismatch'].includes(event.type))
                        record(event);
                    notify();
                },
            });
            syncAt = performance.now();
            preparing = false;
            onRound?.(active);
            notify();
        } catch (error) {
            preparing = false;
            exit({ code: 'round-init', message: error?.message ?? String(error) });
        }
    }

    function startIfReady() {
        if (closed || ended || preparing || role !== 'host' || room?.state !== 'open' || !ready || !remoteReady) return;
        if (active && active.confirmedResult === null) return;
        let seed;
        try { seed = crypto.getRandomValues(new Uint32Array(1))[0]; }
        catch (error) { exit(error); return; }
        const start = { type: 'start', seed, round: round + 1 };
        if (!send(start)) return;
        currentStart = start;
        install(seed, start.round);
    }

    notify();
    try {
        room = await createNostrRoom({
            role, ...(code && { room: code }), namespace: 'bloom-pinmori-duel',
            version: DUEL_NETWORK_VERSION,
            relays: DUEL_CONNECTION.relays, rtcConfig: { iceServers: DUEL_CONNECTION.iceServers },
            timeoutMs: role === 'host' ? DUEL_CONNECTION.hostWaitMs : DUEL_CONNECTION.guestFindMs,
            peerTimeoutMs: DUEL_CONNECTION.peerAttemptMs, retryMs: DUEL_CONNECTION.signalRetryMs,
            reconnectTimeoutMs: timing.reconnectMs, signal, onStatus: handleTransportEvent,
        });
    } catch (error) {
        if (!signal?.aborted) {
            record({ type: 'creation-failed', code: error?.code, message: error?.message });
            failure = duelConnectionError(error);
            phase = 'failed';
            notify();
        }
        throw error;
    }
    if (signal?.aborted || ended) {
        room.close();
        throw new Error('room aborted');
    }
    displayedCode = room.room;
    if (room.state === 'open') {
        phase = 'lobby';
        deadline = null;
    } else if (phase === 'signaling') {
        phase = role === 'host' ? 'waiting' : 'finding';
        deadline = role === 'join' ? performance.now() + DUEL_CONNECTION.guestFindMs : null;
    }
    const unsubscribeApp = room.app.subscribe((bytes) => {
        if (closed || ended || signal?.aborted) return;
        let message;
        try { message = decode(bytes); } catch { return; }
        if (!message || typeof message !== 'object') return;
        if (message.type === 'ready' && message.round === round) {
            remoteReady = message.ready === true;
            notify();
            startIfReady();
        } else if (message.type === 'ready' && role === 'host' && currentStart
            && message.round === round - 1 && message.ready === true) {
            send(currentStart);
        } else if (message.type === 'start' && role === 'join' && ready
            && Number.isInteger(message.seed) && message.seed >= 0 && message.seed <= 0xffffffff
            && message.round === round + 1 && (!active || active.confirmedResult !== null)) {
            install(message.seed, message.round);
        } else if (message.type === 'leave' && message.round === round) {
            exit(null, true);
        }
    });
    room.opened.then(notify, (error) => {
        if (!closed && !ended && !signal?.aborted) exit(error);
    });
    notify();

    return {
        room,
        get active() { return active; },
        get interruptedAt() { return interruptedAt; },
        get phase() { return phase; },
        diagnostics: () => ({ version: DUEL_NETWORK_VERSION, role, room: displayedCode, phase, events: diagnostics.slice() }),
        setReady(value) {
            if (closed || ended || preparing || room.state !== 'open' || (active && active.confirmedResult === null)) return false;
            const next = Boolean(value);
            if (!send({ type: 'ready', round, ready: next })) return false;
            ready = next;
            notify();
            startIfReady();
            return true;
        },
        resetPeer() {
            if (closed || ended || preparing || active || role !== 'host') return false;
            ready = remoteReady = false;
            interruptedAt = null;
            phase = 'waiting';
            lastIssue = null;
            const ok = room.reconnect({ reason: 'retry-lobby-peer', newPeer: true });
            notify();
            return ok;
        },
        poll() {
            if (closed || ended || preparing) return;
            const now = performance.now();
            if (now - lastPoll < DUEL_CONNECTION.statusIntervalMs) return;
            lastPoll = now;
            if (interruptedAt !== null && now - interruptedAt >= timing.reconnectMs) {
                exit({ code: 'reconnect-timeout' });
                return;
            }
            if (room.state === 'connecting') {
                phase = room.peerConnection ? 'negotiating' : role === 'host' ? 'waiting' : 'finding';
            } else if (room.state === 'open' && active && active.confirmedResult === null) {
                if (active.session.failure) {
                    exit({ code: active.session.failure.type, message: 'GameKit sync failure' });
                    return;
                }
                if (active.session.status === 'running') {
                    phase = 'playing';
                    syncAt = null;
                } else if (phase !== 'reconnecting') {
                    phase = 'syncing';
                    syncAt ??= now;
                    if (now - syncAt >= DUEL_CONNECTION.syncTimeoutMs) {
                        exit({ code: 'sync-timeout' });
                        return;
                    }
                }
            } else if (room.state === 'open') phase = 'lobby';
            notify();
        },
        close() {
            if (closed) return;
            closed = true;
            if (room.state === 'open') send({ type: 'leave', round });
            unsubscribeApp();
            active?.close();
            room.close();
        },
    };
}
