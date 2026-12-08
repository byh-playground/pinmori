import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

if (!process.send) throw new Error('Run this peer through scripts/multiplayer-ai.mjs');
const [port, slotValue, scenario, sdk] = process.argv.slice(2);
const slot = Number(slotValue);
const root = resolve(import.meta.dirname, '../..');

registerHooks({
    resolve(spec, context, next) {
        if (spec.startsWith('@game/')) return { url: pathToFileURL(resolve(root, 'src', spec.slice(6) + '.js')).href, shortCircuit: true };
        if (spec.startsWith('@gamekit/')) return { url: pathToFileURL(resolve(sdk, spec.slice(9) + '.js')).href, shortCircuit: true };
        return next(spec, context);
    },
});

const { connectMultiplayer } = await import('../../src/multiplayer-net.js');
const send = (row) => { if (process.connected) process.send(row); };
const client = connectMultiplayer({
    url: 'ws://127.0.0.1:' + Number(port) + '/multiplayer',
    onError: (error) => { send({ type: 'error', message: error.message }); stop(1); },
});

let ready = false, running = false, stopping = false;
let anchor = null, last = null, board = null, travel = 0, turn = 0;
let next = 0, overrideUntil = 0, commands = 0, rejected = 0;
let nextReport = 0;
const manual = new Map();

function issue(command) {
    if (client.command(command)) { commands++; return true; }
    rejected++; return false;
}

function choose(player) {
    if (player.status === 'defeat' || player.base.hp <= 0) return { type: 'rebuild' };
    if (player.productionPaused) return { type: 'production', paused: false };
    turn++;
    // Vary direction by client while reading its real in-game position.
    const radius = (scenario === 'wide' ? 1050 : 580) * (turn % 2 ? 1 : 0.73);
    const angle = slot * 2.39996323 + turn * 1.17;
    return { type: 'move', x: anchor.x + radius * Math.cos(angle), y: anchor.y + radius * Math.sin(angle) };
}

function report() {
    const net = client.diagnostics();
    for (const [request, pending] of manual) {
        const row = net.recentInputs.find((x) => x.epoch === pending.epoch && x.sequence === pending.sequence);
        if (row?.appliedTick !== undefined) {
            send({ type: 'manual-applied', request, tick: row.appliedTick, result: row.moveOutcome ?? null });
            manual.delete(request);
        } else if (performance.now() >= pending.expires) {
            send({ type: 'manual-unverified', request });
            manual.delete(request);
        }
    }
    send({ type: 'status', status: {
        connected: client.connected, transitioning: client.transitioning,
        tick: client.world?.tick ?? null, board: client.player?.boardId ?? null, travel: Math.round(travel),
        commands, rejected, responseP99Ms: net.inputTiming.sendToAuthoritativeResponse?.p99Ms ?? null,
        applyP99Ms: net.inputTiming.sendToSimulation?.p99Ms ?? null,
    } });
}

const timer = setInterval(() => {
    client.advance(4);
    if (!ready && client.connected) {
        ready = true;
        send({ type: 'ready' });
    }
    if (!running) return;
    const now = performance.now();
    if (now >= nextReport) { report(); nextReport = now + 700; }
    const player = client.player;
    if (!client.connected || !player) return;
    if (board !== player.boardId || !anchor) {
        board = player.boardId;
        anchor = { x: player.base.x, y: player.base.y };
        last = null;
    }
    if (last) travel += Math.hypot(player.base.x - last.x, player.base.y - last.y);
    last = { x: player.base.x, y: player.base.y };
    if (client.transitioning || now < next || now < overrideUntil) return;
    issue(choose(player));
    next = now + 1500 + (slot * 151 + turn * 113) % 850;
}, 15);

function stop(code = 0) {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    client.close();
    setTimeout(() => process.exit(code), 120);
}
process.on('message', (msg) => {
    if (msg.type === 'start') { running = true; next = performance.now() + 90 + slot * 150; }
    if (msg.type === 'stop') stop();
    if (msg.type === 'move') {
        const ok = issue({ type: 'move', x: msg.x, y: msg.y });
        if (ok) {
            const now = performance.now();
            overrideUntil = now + 6000;
            const row = client.diagnostics().recentInputs.at(-1);
            if (row?.sent && row.sequence !== undefined) {
                manual.set(msg.request, { epoch: row.epoch, sequence: row.sequence, expires: now + 12000 });
            }
        }
        send({ type: 'manual', request: msg.request, acceptedLocally: ok });
    }
});
process.on('disconnect', () => stop());
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
