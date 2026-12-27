import { TICK_TIMING_WINDOW_SAMPLES } from '../src/multiplayer-tick-metrics.js';

// Sampled session diagnostics. No payloads, coordinates, credentials, or network addresses.
const WINDOW_MS = 10000;
const MAX_PEERS = 16;
const outcomes = new Set([
    'moved',
    'target-blocked',
    'route-blocked',
    'village-inactive',
    'no-target',
    'no-progress',
    'superseded',
    'region-change',
    'region-held',
]);

export class RelayDiagnostics {
    #peers = new Map();
    #started = null;
    #now;
    #write;
    constructor(now, write) {
        this.#now = now;
        this.#write = write;
    }
    #row(id) {
        if (!this.#write) return null;
        let result = this.#peers.get(id);
        if (!result) {
            if (this.#peers.size >= MAX_PEERS) return null;
            result = {
                peerId: id,
                packets: 0,
                bytes: 0,
                accepted: 0,
                rejected: 0,
                sealed: 0,
                sentBatches: 0,
                sendErrors: 0,
                lastSend: null,
                recent: [],
                client: null,
            };
            this.#peers.set(id, result);
        }
        this.#started ??= (0, this.#now)();
        return result;
    }
    #sample(r, event) {
        if (r.recent.length === 12) r.recent.shift();
        r.recent.push({ ...event, atMs: (0, this.#now)() - this.#started });
    }
    packet(id, bytes) {
        const r = this.#row(id);
        if (r) {
            r.packets++;
            r.bytes += bytes;
        }
    }
    input(id, epoch, sequence, tick) {
        const r = this.#row(id);
        if (!r) return;
        const accepted = Number.isSafeInteger(tick);
        r[accepted ? 'accepted' : 'rejected']++;
        this.#sample(r, { stage: accepted ? 'accepted' : 'rejected', epoch, sequence, tick: accepted ? tick : null });
    }
    sealed(group, packet) {
        for (const c of packet.commands) {
            const r = this.#row(c.playerId);
            if (!r) continue;
            r.sealed++;
            this.#sample(r, { stage: 'sealed', epoch: group.epoch, sequence: c.sequence, tick: c.tick });
        }
    }
    send(id, ok) {
        const r = this.#row(id);
        if (r) {
            r[ok ? 'sentBatches' : 'sendErrors']++;
            if (ok) r.lastSend = (0, this.#now)();
        }
    }
    client(id, stats) {
        const r = this.#row(id);
        if (!r || !stats || typeof stats !== 'object') return;
        r.client = {
            epoch: RelayDiagnosticSample.integer(stats.epoch),
            sealedThrough: RelayDiagnosticSample.integer(stats.sealedThrough),
            appliedThrough: RelayDiagnosticSample.integer(stats.appliedThrough),
            received: RelayDiagnosticSample.integer(stats.received),
            applied: RelayDiagnosticSample.integer(stats.applied),
            rttMs: RelayDiagnosticSample.integer(stats.rttMs, 60000),
            probeTimeouts: RelayDiagnosticSample.integer(stats.probeTimeouts),
            lastBatchAgeMs: RelayDiagnosticSample.integer(stats.lastBatchAgeMs, 600000),
            inputTiming: {
                sendToAuthoritativeResponse: RelayDiagnosticSample.timing(
                    stats.inputTiming?.sendToAuthoritativeResponse,
                ),
                authoritativeResponseSources: {
                    stream: RelayDiagnosticSample.integer(stats.inputTiming?.authoritativeResponseSources?.stream),
                    sealedBatch: RelayDiagnosticSample.integer(
                        stats.inputTiming?.authoritativeResponseSources?.sealedBatch,
                    ),
                },
                sendToConfirmedBatch: RelayDiagnosticSample.timing(stats.inputTiming?.sendToConfirmedBatch),
                sendToSimulation: RelayDiagnosticSample.timing(stats.inputTiming?.sendToSimulation),
                confirmedBatchToSimulation: RelayDiagnosticSample.timing(stats.inputTiming?.confirmedBatchToSimulation),
            },
            tickTiming: {
                simulation: RelayDiagnosticSample.timing(stats.tickTiming?.simulation),
                batchArrival: RelayDiagnosticSample.timing(stats.tickTiming?.batchArrival),
            },
            move:
                outcomes.has(stats.move?.outcome) && RelayDiagnosticSample.integer(stats.move.sequence) !== null
                    ? { sequence: stats.move.sequence, outcome: stats.move.outcome }
                    : null,
        };
    }
    flush(clock, groups, transition, force = false) {
        if (this.#started === null || (!force && (0, this.#now)() - this.#started < WINDOW_MS)) return;
        const sampleAt = (0, this.#now)();
        const record = {
            event: 'pinmori-net-window',
            windowMs: sampleAt - this.#started,
            tick: clock,
            transition: transition
                ? {
                      phase: transition.phase,
                      tick: transition.tick,
                      ready: transition.ready.size,
                      staged: transition.staged.size,
                      participants: transition.participants.size,
                  }
                : null,
            groups: [...groups].map((g) => ({
                epoch: g.group.epoch,
                players: g.group.players.length,
                nextTick: g.host.nextTick,
                reportTick: g.reportTick,
                publishGap: g.publishTiming.snapshot(),
            })),
            peers: [...this.#peers.values()].map(({ lastSend, ...p }) => ({
                ...p,
                lastSendAgeMs: lastSend === null ? null : sampleAt - lastSend,
            })),
        };
        this.#peers.clear();
        this.#started = null;
        // Diagnostics must never reset or delay the relay on a logger failure.
        try {
            (0, this.#write)(record);
        } catch {}
    }
}

class RelayDiagnosticSample {
    static integer(x, max = Number.MAX_SAFE_INTEGER) {
        return Number.isSafeInteger(x) && x >= 0 && x <= max ? x : null;
    }
    static duration(ms) {
        return Number.isFinite(ms) && ms >= 0 && ms <= 600000 ? ms : null;
    }
    static timing(row) {
        return row && typeof row === 'object'
            ? {
                  samples: RelayDiagnosticSample.integer(row.samples, TICK_TIMING_WINDOW_SAMPLES),
                  p50Ms: RelayDiagnosticSample.duration(row.p50Ms),
                  p95Ms: RelayDiagnosticSample.duration(row.p95Ms),
                  p99Ms: RelayDiagnosticSample.duration(row.p99Ms),
                  maxMs: RelayDiagnosticSample.duration(row.maxMs),
                  ...(Object.hasOwn(row, 'overBudget') && {
                      overBudget: RelayDiagnosticSample.integer(row.overBudget, TICK_TIMING_WINDOW_SAMPLES),
                  }),
              }
            : null;
    }
}
