import { MULTIPLAYER_TICK_MS } from './multiplayer-protocol.js';
import { createTickTimingWindow, INPUT_APPLY_P99_BUDGET_MS } from './multiplayer-tick-metrics.js';

// Local monotonic timings; never record command payloads, URLs, or resume keys.
export const NET_DIAGNOSTICS_INTERVAL_MS = 5000;
const LIMIT = 48;
export function createMultiplayerDiagnostics(now = () => performance.now()) {
    const inputs = [], probes = [];
    const stepTiming = createTickTimingWindow(), arrivalTiming = createTickTimingWindow();
    const confirmTiming = createTickTimingWindow(), applyTiming = createTickTimingWindow();
    const applyAfterReceiveTiming = createTickTimingWindow();
    const responseTiming = createTickTimingWindow();
    let streamResponses = 0, sealedResponses = 0;
    let playing = false, previousArrival = null;
    let epoch = null, sealedThrough = null, appliedThrough = null, batchAt = null;
    let received = 0, applied = 0, pendingProbe = null, nonce = 0, probeTimeouts = 0;
    let server = null, lastPongAt = null;
    let currentMove = null, latestMove = null;
    const status = [];
    const join = [];
    const elapsed = time => Math.max(0, Math.round(now() - time));
    const push = (list, item, limit = LIMIT) => {
        list.push(item);
        if (list.length > limit) list.shift();
    };
    const tickTiming = () => ({
        simulation: stepTiming.snapshot(MULTIPLAYER_TICK_MS),
        batchArrival: arrivalTiming.snapshot(),
    });
    const inputTiming = () => ({
        sendToAuthoritativeResponse: responseTiming.snapshot(),
        authoritativeResponseSources: {stream:streamResponses,sealedBatch:sealedResponses},
        sendToConfirmedBatch: confirmTiming.snapshot(),
        sendToSimulation: applyTiming.snapshot(INPUT_APPLY_P99_BUDGET_MS),
        confirmedBatchToSimulation: applyAfterReceiveTiming.snapshot(),
    });
    function find(sequence) {
        return inputs.findLast(input => input.epoch === epoch && input.sequence === sequence);
    }
    function recordResponse(command,source,visible,at) {
        const input=find(command.sequence);
        if(!input?.sent||input.authoritativeResponseMs!==undefined)return;
        input.authoritativeResponseMs=Math.max(0,Math.round(at-input.sentAt));
        input.authoritativeResponseTick=command.tick;
        input.authoritativeResponseSource=source;
        if(visible&&playing){
            responseTiming.record(Math.max(0,at-input.sentAt));
            if(source==='stream')streamResponses++;
            else sealedResponses++;
        }
    }
    function finishMove(outcome) {
        if (!currentMove) return;
        latestMove = { sequence: currentMove.sequence, outcome };
        const input = find(currentMove.sequence);
        if (input) input.moveOutcome = outcome;
        currentMove = null;
    }
    return {
        status(value) {
            playing = value === 'playing';
            previousArrival = null;
            push(status, { value, at: Math.round(now()) }, 16);
        },
        visibilityChanged() { previousArrival = null; },
        simulation(ms) { if (playing) stepTiming.record(ms); },
        join(value, detail = {}) { push(join, { value, at: Math.round(now()), ...detail }, 24); },
        epoch(value, tick) {
            finishMove('region-change');
            previousArrival = null;
            epoch = value;
            sealedThrough = appliedThrough = tick;
            batchAt = null;
            server = null;
            received = applied = 0;
            latestMove = null;
        },
        send(sequence, type, tick, sent) {
            push(inputs, { epoch, sequence, type, sentTick: tick, sentAt: now(), sent });
        },
        blocked(reason, tick) { push(inputs, { epoch, type: 'move', sent: false, reason, sentTick: tick }); },
        commandResponse(command,localId,visible=true,at=now()){
            if(command.playerId===localId)recordResponse(command,'stream',visible,at);
        },
        receive(packet, localId, visible = true, at=now()) {
            sealedThrough = packet.toTick;
            batchAt = at;
            if (visible && playing) {
                if (previousArrival !== null) arrivalTiming.record(batchAt - previousArrival);
                previousArrival = batchAt;
            } else previousArrival = null;
            for (const c of packet.commands) {
                if (c.playerId !== localId) continue;
                received++;
                recordResponse(c,'sealed-batch',visible,batchAt);
                const input = find(c.sequence);
                if (input) {
                    input.confirmedTick = c.tick;
                    input.confirmedMs = elapsed(input.sentAt);
                    if (visible && playing) confirmTiming.record(batchAt - input.sentAt);
                }
            }
        },
        apply(tick, move, player, previous, held) {
            appliedThrough = tick + 1;
            if (move) {
                finishMove('superseded');
                currentMove = { sequence: move.sequence, x: previous?.x, y: previous?.y, tick };
            }
            if (!currentMove) return;
            if (held) return finishMove('region-held');
            const base = player?.base;
            if (!base || base.hp <= 0) return finishMove('village-inactive');
            if (player.events?.some(e => e.villageId === player.id && e.diagnosticTick === tick && e.code === 'move-target-blocked'))
                return finishMove('target-blocked');
            if (player.events?.some(e => e.villageId === player.id && e.diagnosticTick === tick + 1 && e.code === 'move-route-blocked'))
                return finishMove('route-blocked');
            if (Math.hypot(base.x - currentMove.x, base.y - currentMove.y) >= 1)
                return finishMove('moved');
            if (!base.target) return finishMove('no-target');
            if (tick - currentMove.tick >= 30) finishMove('no-progress');
        },
        applied(sequence, tick, held) {
            if(!held)applied++;
            const input = find(sequence);
            if (input) {
                if(held)input.deferredTick=tick;
                else {
                    input.appliedTick = tick;
                    input.appliedMs = elapsed(input.sentAt);
                    if (playing && Number.isFinite(input.confirmedMs)) {
                        applyTiming.record(input.appliedMs);
                        applyAfterReceiveTiming.record(input.appliedMs - input.confirmedMs);
                    }
                }
            }
        },
        resetProbe() { pendingProbe = null; server = null; lastPongAt = null; },
        probe() {
            if (pendingProbe) probeTimeouts++;
            pendingProbe = { nonce: ++nonce, at: now() };
            const rttMs = probes.at(-1) ?? null;
            return { type: 'net-ping', nonce, stats: {
                epoch, sealedThrough, appliedThrough, received, applied, rttMs, probeTimeouts,
                lastBatchAgeMs: batchAt === null ? null : elapsed(batchAt),
                tickTiming: tickTiming(), inputTiming: inputTiming(), move: latestMove,
            } };
        },
        pong(value, region) {
            if (pendingProbe?.nonce !== value) return;
            push(probes, elapsed(pendingProbe.at), 24);
            lastPongAt = now();
            pendingProbe = null;
            if (region?.epoch === epoch && Number.isSafeInteger(region.confirmedTick) && region.confirmedTick >= 0) {
                server = { ...region, at: lastPongAt };
            }
        },
        badge() {
            const at = now();
            return {
                epoch, receivedTick:sealedThrough, appliedTick:appliedThrough, server,
                rttMs:lastPongAt !== null && at-lastPongAt <= NET_DIAGNOSTICS_INTERVAL_MS+1500 ? probes.at(-1) : null,
                arrivalAgeMs:batchAt===null?null:at-batchAt,
                arrivalP99Ms:arrivalTiming.snapshot().p99Ms,
                simulationP99Ms:stepTiming.snapshot().p99Ms,
                responseP99Ms:responseTiming.snapshot().p99Ms,
                inputApplyP99Ms:applyTiming.snapshot().p99Ms,
            };
        },
        snapshot() {
            const ordered = [...probes].sort((a,b) => a - b);
            const quantile = p => ordered.length ? ordered[Math.ceil(ordered.length * p) - 1] : null;
            return { epoch, sealedThrough, appliedThrough, received, applied,
                rtt: { latestMs: probes.at(-1) ?? null, p50Ms: quantile(.5), p95Ms: quantile(.95),
                    samples: probes.length, timeouts: probeTimeouts },
                lastBatchAgeMs: batchAt === null ? null : elapsed(batchAt),
                tickTiming: tickTiming(),
                inputTiming: inputTiming(),
                recentInputs: inputs.map(({ sentAt, ...input }) => ({ ...input })),
                statuses: status.map(row => ({ ...row })),
                join: join.map(row => ({ ...row })),
            };
        },
    };
}
