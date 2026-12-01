import { CONFIG, createGame, stepGame, snapshotDuel, restoreDuel, duelPlayer } from '@game/sim';
import { tickTime } from '@gamekit/deterministic';
import { createSession, profiles } from '@gamekit/rollback';
import { createNostrRoom } from '@gamekit/transport';

const time = tickTime({ tickRate: CONFIG.tickRate });
const timing = Object.freeze({
    inputDelayMs: 100,
    maxInputDelayMs: 400,
    rollbackWindowMs: 600,
    historyMs: 3200,
    checksumMs: 1000,
    reconnectMs: 30000,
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
    'demolish', 'upgrade-generator', 'research', 'repair', 'merge', 'merge-hold', 'merge-release',
]);

export function createDuelSession({ seed, sessionId, localPlayerId, transport, clock, onEvent }) {
    let world = createGame({ mode: 'duel', seed });
    const adapter = {
        saveInto(out) {
            out.write(encode(snapshotDuel(world)));
        },
        load(bytes) {
            world = restoreDuel(decode(bytes));
        },
        validateSnapshot(bytes, context) {
            try {
                const value = decode(bytes);
                return value.seed === seed && value.tick === context.tick
                    && restoreDuel(value).tick === context.tick;
            } catch {
                return false;
            }
        },
        step({ tick, inputs }) {
            if (world.tick !== tick) throw new Error('대전 시뮬레이션 틱 불일치');
            const commands = [];
            for (const frame of inputs) {
                const playerIndex = frame.playerId === 'a' ? 0 : 1;
                for (const item of frame.commands) {
                    let command;
                    try { command = decode(item.payload); } catch { continue; }
                    if (!command || !commandTypes.has(command.type)) continue;
                    if (['merge', 'merge-hold'].includes(command.type)
                        && typeof command.unitType !== 'string') continue;
                    commands.push({ ...command, playerIndex });
                }
            }
            stepGame(world, commands);
        },
    };
    const session = createSession({
        players: ['a', 'b'], localPlayerId, authorityPlayerId: 'a',
        sessionId, simulationVersion: CONFIG.version + '-duel1',
        seed, inputSize: 1, profile, adapter, clock, onEvent,
    });
    session.attachTransport(localPlayerId === 'a' ? 'b' : 'a', transport);
    const index = localPlayerId === 'a' ? 0 : 1;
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
        close() { session.close(); },
    };
}

// Fixed two-peer room: the shared SDK owns connection, retransmission and rollback.
// This class owns lobby consent and round identity, not game rules.
export async function openDuelRoom({ role, code, signal, onStatus, onRound, onExit }) {
    const room = await createNostrRoom({
        role, ...(code && { room: code }), namespace: 'bloom-pinmori-duel',
        version: CONFIG.version + '-duel1', reconnectTimeoutMs: timing.reconnectMs, signal,
    });
    let round = 0;
    let active = null;
    let currentStart = null;
    let ready = false;
    let remoteReady = false;
    let closed = false;
    let interruptedAt = null;
    const send = (message) => room.app.send(encode(message));
    const notify = () => onStatus?.({
        code: room.room, state: room.state, ready, remoteReady,
        round, reconnectMs: interruptedAt === null ? null : Math.max(0, timing.reconnectMs - (performance.now() - interruptedAt)),
    });
    function install(seed, number) {
        if (number !== round + 1) return;
        active?.close();
        round = number;
        ready = false;
        remoteReady = false;
        active = createDuelSession({
            seed, sessionId: room.sessionId + ':' + round, localPlayerId: room.localPlayerId,
            transport: room.transport, onEvent: (event) => {
                if (event.type === 'peer-interrupted' && interruptedAt === null)
                    interruptedAt = performance.now();
                if (event.type === 'peer-resumed') interruptedAt = null;
                notify();
            },
        });
        onRound?.(active);
        notify();
    }
    function startIfReady() {
        if (role !== 'host' || room.state !== 'open' || !ready || !remoteReady) return;
        if (active && active.confirmedResult === null) return;
        const seed = crypto.getRandomValues(new Uint32Array(1))[0];
        const start = { type: 'start', seed, round: round + 1 };
        if (send(start) === false) return;
        // The reliable channel can still lose an accepted message if the connection
        // is replaced before delivery. Retain the last round identity for reconnection.
        currentStart = start;
        install(seed, start.round);
    }
    const unsubscribeApp = room.app.subscribe((bytes) => {
        let message;
        try { message = decode(bytes); } catch { return; }
        if (!message || typeof message !== 'object') return;
        if (message.type === 'ready' && message.round === round) {
            remoteReady = message.ready === true;
            notify();
            startIfReady();
        } else if (message.type === 'ready' && role === 'host' && currentStart
            && message.round === round - 1 && message.ready === true) {
            // The guest has not installed the current round yet.
            send(currentStart);
        } else if (message.type === 'start' && role === 'join' && ready
            && Number.isInteger(message.seed) && message.seed >= 0 && message.seed <= 0xffffffff
            && message.round === round + 1 && (!active || active.confirmedResult !== null)) {
            install(message.seed, message.round);
        } else if (message.type === 'leave' && message.round === round) {
            onExit?.('상대가 대전에서 나갔습니다.', true);
        }
    });
    const unsubscribeRoom = room.subscribe((event) => {
        if (event.type !== 'state') return;
        if (event.state === 'interrupted' && interruptedAt === null) interruptedAt = performance.now();
        if (event.state === 'open') {
            interruptedAt = null;
            send({ type: 'ready', round, ready });
            if (role === 'host' && currentStart) send(currentStart);
            startIfReady();
        }
        notify();
        if (event.state === 'failed') onExit?.('연결을 복구하지 못했습니다.', false);
    });
    room.opened.then(notify, (error) => { if (!closed) onExit?.(error.message, false); });
    notify();
    return {
        room,
        get active() { return active; },
        get interruptedAt() { return interruptedAt; },
        setReady(value) {
            if (room.state !== 'open' || (active && active.confirmedResult === null)) return;
            ready = Boolean(value);
            send({ type: 'ready', round, ready });
            notify();
            startIfReady();
        },
        poll() {
            if (interruptedAt !== null) {
                notify();
                if (performance.now() - interruptedAt >= timing.reconnectMs)
                    onExit?.('재연결 제한 시간이 지났습니다.', false);
            }
        },
        close() {
            if (closed) return;
            closed = true;
            if (room.state === 'open') send({ type: 'leave', round });
            unsubscribeApp();
            unsubscribeRoom();
            active?.close();
            room.close();
        },
    };
}
