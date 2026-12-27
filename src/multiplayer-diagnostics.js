import { MULTIPLAYER_TICK_MS } from './multiplayer-protocol.js';
import { TickTimingWindow, INPUT_APPLY_P99_BUDGET_MS } from './multiplayer-tick-metrics.js';

// Local monotonic timings; never record command payloads, URLs, or resume keys.
const LIMIT = 48;
export class MultiplayerDiagnostics {
    #now;
    #tickMs;
    #serverFreshMs;
    #inputs = [];
    #probes = [];
    #stepTiming = new TickTimingWindow();
    #arrivalTiming = new TickTimingWindow();
    #confirmTiming = new TickTimingWindow();
    #applyTiming = new TickTimingWindow();
    #applyAfterReceiveTiming = new TickTimingWindow();
    #responseTiming = new TickTimingWindow();
    #streamResponses = 0;
    #sealedResponses = 0;
    #playing = false;
    #previousArrival = null;
    #epoch = null;
    #sealedThrough = null;
    #appliedThrough = null;
    #batchAt = null;
    #received = 0;
    #applied = 0;
    #pendingProbe = null;
    #nonce = 0;
    #probeTimeouts = 0;
    #server = null;
    #lastPongAt = null;
    #currentMove = null;
    #latestMove = null;
    #status = [];
    #join = [];

    constructor(now = () => performance.now(), {tickMs=MULTIPLAYER_TICK_MS,serverFreshMs=6500}={}) {
        this.#now = now;
        this.#tickMs = tickMs;
        this.#serverFreshMs = serverFreshMs;
    }

    #elapsed(time) { return Math.max(0, Math.round(this.#now() - time)); }

    #push(list, item, limit = LIMIT) {
        list.push(item);
        if (list.length > limit) list.shift();
    }

    #tickTiming() { return {
        simulation: this.#stepTiming.snapshot(this.#tickMs),
        batchArrival: this.#arrivalTiming.snapshot(),
    }; }

    #inputTiming() { return {
        sendToAuthoritativeResponse: this.#responseTiming.snapshot(),
        authoritativeResponseSources: {stream:this.#streamResponses,sealedBatch:this.#sealedResponses},
        sendToConfirmedBatch: this.#confirmTiming.snapshot(),
        sendToSimulation: this.#applyTiming.snapshot(INPUT_APPLY_P99_BUDGET_MS),
        confirmedBatchToSimulation: this.#applyAfterReceiveTiming.snapshot(),
    }; }

    #find(sequence) {
        return this.#inputs.findLast(input => input.epoch === this.#epoch && input.sequence === sequence);
    }

    #recordResponse(command, source, visible, at) {
        const input=this.#find(command.sequence);
        if(!input?.sent||input.authoritativeResponseMs!==undefined)return;
        input.authoritativeResponseMs=Math.max(0,Math.round(at-input.sentAt));
        input.authoritativeResponseTick=command.tick;
        input.authoritativeResponseSource=source;
        if(visible&&this.#playing){
            this.#responseTiming.record(Math.max(0,at-input.sentAt));
            if(source==='stream')this.#streamResponses++;
            else this.#sealedResponses++;
        }
    }

    #finishMove(outcome) {
        if (!this.#currentMove) return;
        this.#latestMove = { sequence: this.#currentMove.sequence, outcome };
        const input = this.#find(this.#currentMove.sequence);
        if (input) input.moveOutcome = outcome;
        this.#currentMove = null;
    }

    status(value) {
        this.#playing = value === 'playing';
        this.#previousArrival = null;
        this.#push(this.#status, { value, at: Math.round(this.#now()) }, 16);
    }

    visibilityChanged() { this.#previousArrival = null; }

    simulation(ms) { if (this.#playing) this.#stepTiming.record(ms); }

    join(value, detail = {}) { this.#push(this.#join, { value, at: Math.round(this.#now()), ...detail }, 24); }

    epoch(value, tick) {
        this.#finishMove('region-change');
        this.#previousArrival = null;
        this.#epoch = value;
        this.#sealedThrough = this.#appliedThrough = tick;
        this.#batchAt = null;
        this.#server = null;
        this.#received = this.#applied = 0;
        this.#latestMove = null;
    }

    send(sequence, type, tick, sent) {
        this.#push(this.#inputs, { epoch: this.#epoch, sequence, type, sentTick: tick, sentAt: this.#now(), sent });
    }

    blocked(reason, tick) { this.#push(this.#inputs, { epoch: this.#epoch, type: 'move', sent: false, reason, sentTick: tick }); }

    commandResponse(command, localId, visible=true, at=this.#now()) {
        if(command.playerId===localId)this.#recordResponse(command,'stream',visible,at);
    }

    receive(packet, localId, visible = true, at=this.#now()) {
        this.#sealedThrough = packet.toTick;
        this.#batchAt = at;
        if (visible && this.#playing) {
            if (this.#previousArrival !== null) this.#arrivalTiming.record(this.#batchAt - this.#previousArrival);
            this.#previousArrival = this.#batchAt;
        } else this.#previousArrival = null;
        for (const c of packet.commands) {
            if (c.playerId !== localId) continue;
            this.#received++;
            this.#recordResponse(c,'sealed-batch',visible,this.#batchAt);
            const input = this.#find(c.sequence);
            if (input) {
                input.confirmedTick = c.tick;
                input.confirmedMs = this.#elapsed(input.sentAt);
                if (visible && this.#playing) this.#confirmTiming.record(this.#batchAt - input.sentAt);
            }
        }
    }

    apply(tick, move, player, previous, held) {
        this.#appliedThrough = tick + 1;
        if (move) {
            this.#finishMove('superseded');
            this.#currentMove = { sequence: move.sequence, x: previous?.x, y: previous?.y, tick };
        }
        if (!this.#currentMove) return;
        if (held) return this.#finishMove('region-held');
        const base = player?.base;
        if (!base || base.hp <= 0) return this.#finishMove('village-inactive');
        if (player.events?.some(e => e.villageId === player.id && e.diagnosticTick === tick && e.code === 'move-target-blocked'))
            return this.#finishMove('target-blocked');
        if (player.events?.some(e => e.villageId === player.id && e.diagnosticTick === tick + 1 && e.code === 'move-route-blocked'))
            return this.#finishMove('route-blocked');
        if (Math.hypot(base.x - this.#currentMove.x, base.y - this.#currentMove.y) >= 1)
            return this.#finishMove('moved');
        if (!base.target) return this.#finishMove('no-target');
        if (tick - this.#currentMove.tick >= 30) this.#finishMove('no-progress');
    }

    applied(sequence, tick, held) {
        if(!held)this.#applied++;
        const input = this.#find(sequence);
        if (input) {
            if(held)input.deferredTick=tick;
            else {
                input.appliedTick = tick;
                input.appliedMs = this.#elapsed(input.sentAt);
                if (this.#playing && Number.isFinite(input.confirmedMs)) {
                    this.#applyTiming.record(input.appliedMs);
                    this.#applyAfterReceiveTiming.record(input.appliedMs - input.confirmedMs);
                }
            }
        }
    }

    resetProbe() { this.#pendingProbe = null; this.#server = null; this.#lastPongAt = null; }

    probe() {
        if (this.#pendingProbe) this.#probeTimeouts++;
        this.#pendingProbe = { nonce: ++this.#nonce, at: this.#now() };
        const rttMs = this.#probes.at(-1) ?? null;
        return { type: 'net-ping', nonce: this.#nonce, stats: {
            epoch: this.#epoch, sealedThrough: this.#sealedThrough, appliedThrough: this.#appliedThrough, received: this.#received, applied: this.#applied, rttMs, probeTimeouts: this.#probeTimeouts,
            lastBatchAgeMs: this.#batchAt === null ? null : this.#elapsed(this.#batchAt),
            tickTiming: this.#tickTiming(), inputTiming: this.#inputTiming(), move: this.#latestMove,
        } };
    }

    pong(value, region) {
        if (this.#pendingProbe?.nonce !== value) return;
        this.#push(this.#probes, this.#elapsed(this.#pendingProbe.at), 24);
        this.#lastPongAt = this.#now();
        this.#pendingProbe = null;
        if (region?.epoch === this.#epoch && Number.isSafeInteger(region.confirmedTick) && region.confirmedTick >= 0) {
            this.#server = { ...region, at: this.#lastPongAt };
        }
    }

    badge() {
        const at = this.#now();
        return {
            epoch: this.#epoch, receivedTick:this.#sealedThrough, appliedTick:this.#appliedThrough, server: this.#server,
            rttMs:this.#lastPongAt !== null && at-this.#lastPongAt <= this.#serverFreshMs ? this.#probes.at(-1) : null,
            arrivalAgeMs:this.#batchAt===null?null:at-this.#batchAt,
            arrivalP99Ms:this.#arrivalTiming.snapshot().p99Ms,
            simulationP99Ms:this.#stepTiming.snapshot().p99Ms,
            responseP99Ms:this.#responseTiming.snapshot().p99Ms,
            inputApplyP99Ms:this.#applyTiming.snapshot().p99Ms,
        };
    }

    snapshot() {
        const ordered = [...this.#probes].sort((a,b) => a - b);
        const quantile = p => ordered.length ? ordered[Math.ceil(ordered.length * p) - 1] : null;
        return { epoch: this.#epoch, sealedThrough: this.#sealedThrough, appliedThrough: this.#appliedThrough, received: this.#received, applied: this.#applied,
            rtt: { latestMs: this.#probes.at(-1) ?? null, p50Ms: quantile(.5), p95Ms: quantile(.95),
                samples: this.#probes.length, timeouts: this.#probeTimeouts },
            lastBatchAgeMs: this.#batchAt === null ? null : this.#elapsed(this.#batchAt),
            tickTiming: this.#tickTiming(),
            inputTiming: this.#inputTiming(),
            recentInputs: this.#inputs.map(({ sentAt, ...input }) => ({ ...input })),
            statuses: this.#status.map(row => ({ ...row })),
            join: this.#join.map(row => ({ ...row })),
        };
    }
}
