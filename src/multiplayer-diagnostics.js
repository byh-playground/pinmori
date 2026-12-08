// Local monotonic timings; never record command payloads, URLs, or resume keys.
export const NET_DIAGNOSTICS_INTERVAL_MS = 5000;
const LIMIT = 48;
export function createMultiplayerDiagnostics(now = () => performance.now()) {
    const inputs = [], probes = [];
    let epoch = null, sealedThrough = null, appliedThrough = null, batchAt = null;
    let received = 0, applied = 0, pendingProbe = null, nonce = 0, probeTimeouts = 0;
    let currentMove = null, latestMove = null;
    const status = [];
    const join = [];
    const elapsed = time => Math.max(0, Math.round(now() - time));
    const push = (list, item, limit = LIMIT) => {
        list.push(item);
        if (list.length > limit) list.shift();
    };
    function find(sequence) {
        return inputs.findLast(input => input.epoch === epoch && input.sequence === sequence);
    }
    function finishMove(outcome) {
        if (!currentMove) return;
        latestMove = { sequence: currentMove.sequence, outcome };
        const input = find(currentMove.sequence);
        if (input) input.moveOutcome = outcome;
        currentMove = null;
    }
    return {
        status(value) { push(status, { value, at: Math.round(now()) }, 16); },
        join(value, detail = {}) { push(join, { value, at: Math.round(now()), ...detail }, 24); },
        epoch(value, tick) {
            finishMove('region-change');
            epoch = value;
            sealedThrough = appliedThrough = tick;
            batchAt = null;
            received = applied = 0;
            latestMove = null;
        },
        send(sequence, type, tick, sent) {
            push(inputs, { epoch, sequence, type, sentTick: tick, sentAt: now(), sent });
        },
        blocked(reason, tick) { push(inputs, { epoch, type: 'move', sent: false, reason, sentTick: tick }); },
        receive(packet, localId) {
            sealedThrough = packet.toTick;
            batchAt = now();
            for (const c of packet.commands) {
                if (c.playerId !== localId) continue;
                received++;
                const input = find(c.sequence);
                if (input) {
                    input.confirmedTick = c.tick;
                    input.confirmedMs = elapsed(input.sentAt);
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
                }
            }
        },
        resetProbe() { pendingProbe = null; },
        probe() {
            if (pendingProbe) probeTimeouts++;
            pendingProbe = { nonce: ++nonce, at: now() };
            const rttMs = probes.at(-1) ?? null;
            return { type: 'net-ping', nonce, stats: {
                epoch, sealedThrough, appliedThrough, received, applied, rttMs, probeTimeouts,
                lastBatchAgeMs: batchAt === null ? null : elapsed(batchAt), move: latestMove,
            } };
        },
        pong(value) {
            if (pendingProbe?.nonce !== value) return;
            push(probes, elapsed(pendingProbe.at), 24);
            pendingProbe = null;
        },
        snapshot() {
            const ordered = [...probes].sort((a,b) => a - b);
            const quantile = p => ordered.length ? ordered[Math.ceil(ordered.length * p) - 1] : null;
            return { epoch, sealedThrough, appliedThrough, received, applied,
                rtt: { latestMs: probes.at(-1) ?? null, p50Ms: quantile(.5), p95Ms: quantile(.95),
                    samples: probes.length, timeouts: probeTimeouts },
                lastBatchAgeMs: batchAt === null ? null : elapsed(batchAt),
                recentInputs: inputs.map(({ sentAt, ...input }) => ({ ...input })),
                statuses: status.map(row => ({ ...row })),
                join: join.map(row => ({ ...row })),
            };
        },
    };
}
