// Operator tool for isolated local multiplayer rooms. No game or Worker code is patched.
import { fork } from 'node:child_process';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { startMultiplayerRelay } from '../server/multiplayer-relay.mjs';
import { MULTIPLAYER_CAPACITY } from '../src/multiplayer-protocol.js';

const usage = [
    'npm run ai:multiplayer -- --count 7 --rooms 1 --seconds 300 --scenario patrol',
    'Controls: status | join <room> [count] | leave <room> <bot-id> | move <room> <bot-id|all> <x> <y> | stop',
    'Local loopback only. One seat per room is reserved for a human.',
].join('\n');
if (process.argv.includes('--help')) { console.log(usage); process.exit(0); }
const values = new Map();
const flags = new Set(['--count', '--rooms', '--seconds', '--seed', '--scenario']);
for (let i = 2; i < process.argv.length; i += 2) {
    const key = process.argv[i], value = process.argv[i + 1];
    if (!flags.has(key) || value === undefined || values.has(key)) throw new Error('Invalid option: ' + key + '\n' + usage);
    values.set(key, value);
}
function integer(value, name, min, max) {
    if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max) {
        throw new Error(name + ' must be an integer between ' + min + ' and ' + max);
    }
    return Number(value);
}
const cap = Math.min(7, MULTIPLAYER_CAPACITY - 1);
const count = integer(values.get('--count') ?? 7, 'count', 0, cap);
const roomCount = integer(values.get('--rooms') ?? 1, 'rooms', 1, 2);
const seconds = integer(values.get('--seconds') ?? 300, 'seconds', 5, 3600);
const seed = integer(values.get('--seed') ?? 271828, 'seed', 0, 0xffffffff);
const scenario = values.get('--scenario') ?? 'patrol';
if (!['patrol', 'wide'].includes(scenario)) throw new Error('scenario must be patrol or wide');

const sdk = resolve(process.env.PINMORI_GAMEKIT_DIR ?? resolve(import.meta.dirname, '../.qa-gamekit'));
await access(resolve(sdk, 'region-sync.js')).catch(() => { throw new Error('Prepare the pinned GameKit checkout in .qa-gamekit (see docs/multiplayer-deployment.md).'); });
const rooms = [];
let stopped = false, timer, reader, nextRequest = 0;
const output = (event, fields = {}) => console.log(JSON.stringify({ event, ...fields }));

function report() {
    output('status', { rooms: rooms.map((r) => ({
        room: r.id, tick: r.relay.metrics.tick, players: r.relay.metrics.players, groups: r.relay.metrics.groups,
        ai: [...r.peers.values()].map((p) => ({ id: p.id, ...p.status })),
    })) });
}

async function closePeer(peer) {
    if (peer.child.exitCode !== null || peer.child.signalCode !== null) return;
    const done = new Promise((resolveExit) => peer.child.once('exit', resolveExit));
    if (peer.child.connected) peer.child.send({ type: 'stop' });
    await Promise.race([done, delay(2200)]);
    if (peer.child.exitCode === null && peer.child.signalCode === null) peer.child.kill();
}

async function stop(code = 0) {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    reader?.close();
    report();
    await Promise.all(rooms.flatMap((r) => [...r.peers.values()].map(closePeer)));
    await Promise.allSettled(rooms.map((r) => r.relay.close()));
    output('stopped');
    process.exitCode = code;
}

async function join(room, n) {
    if (room.peers.size + n > cap || room.relay.metrics.players + n > MULTIPLAYER_CAPACITY) throw new Error('Not enough seats in room ' + room.id);
    for (let i = 0; i < n; i++) {
        if (stopped) break;
        const id = room.nextBot++;
        const child = fork(resolve(import.meta.dirname, 'lib/multiplayer-ai-peer.mjs'), [String(room.port), String(id), scenario, sdk], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
        const peer = { id, child, status: { connected: false } };
        room.peers.set(id, peer);
        try {
            await new Promise((resolveJoin, rejectJoin) => {
                const deadline = setTimeout(() => rejectJoin(new Error('AI join timed out')), 24000);
                child.on('message', (msg) => {
                    if (msg.type === 'status') peer.status = msg.status;
                    if (msg.type === 'ready') {
                        clearTimeout(deadline);
                        peer.status.connected = true;
                        resolveJoin();
                    }
                    if (msg.type === 'manual') output('input', { room: room.id, bot: id, request: msg.request, acceptedLocally: msg.acceptedLocally });
                    if (msg.type === 'manual-applied') output('input-applied', { room: room.id, bot: id, request: msg.request, tick: msg.tick, result: msg.result });
                    if (msg.type === 'manual-unverified') output('input-unverified', { room: room.id, bot: id, request: msg.request });
                    if (msg.type === 'error') {
                        clearTimeout(deadline);
                        output('peer-error', { room: room.id, bot: id, message: msg.message });
                        rejectJoin(new Error(msg.message));
                    }
                });
                child.once('error', (error) => { clearTimeout(deadline); rejectJoin(error); });
                child.once('exit', (code) => {
                    clearTimeout(deadline);
                    room.peers.delete(id);
                    rejectJoin(new Error('AI exited before joining: ' + code));
                });
            });
            if (!stopped) {
                child.send({ type: 'start' });
                output('joined', { room: room.id, bot: id });
            }
        } catch (error) {
            await closePeer(peer);
            throw error;
        }
    }
}

async function command(line) {
    const [op, roomId, arg, x, y, ...extra] = line.trim().split(/\s+/);
    if (!op || extra.length) return;
    if (op === 'status' && !roomId) return report();
    if (op === 'stop' && !roomId) return stop();
    const room = rooms.find((r) => String(r.id) === roomId);
    if (!room) throw new Error('Unknown room; ' + usage.split('\n')[1]);
    if (op === 'join' && !x) return join(room, integer(arg ?? 1, 'count', 1, cap));
    if (op === 'leave' && !x && room.peers.has(Number(arg))) {
        await closePeer(room.peers.get(Number(arg)));
        output('leave-requested', { room: room.id, bot: Number(arg) });
        return;
    }
    if (op === 'move' && [x,y].every((v) => v !== undefined && /^-?\d+(\.\d+)?$/.test(v) && Number.isFinite(Number(v)) && Math.abs(Number(v)) <= 1000000)) {
        const selected = arg === 'all' ? [...room.peers.values()] : [room.peers.get(Number(arg))].filter(Boolean);
        if (!selected.length) throw new Error('No matching AI');
        const request = ++nextRequest;
        for (const p of selected) if (p.child.connected) p.child.send({ type: 'move', request, x: Number(x), y: Number(y) });
        return;
    }
    throw new Error(usage.split('\n')[1]);
}

process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
try {
    for (let i = 0; i < roomCount; i++) {
        if (stopped) break;
        const relay = await startMultiplayerRelay({ port: 0, hostname: '127.0.0.1', sdkDir: sdk, seed: (seed + i) >>> 0 });
        if (stopped) { await relay.close(); break; }
        const port = relay.server.address().port;
        rooms.push({ id: i + 1, port, relay, nextBot: 1, peers: new Map() });
        output('room', { room: i + 1, play: 'http://127.0.0.1:' + port + '/?save=memory&relay=' + encodeURIComponent('ws://127.0.0.1:' + port + '/multiplayer') });
    }
    for (const room of rooms) await join(room, count);
    if (!stopped) {
        report();
        timer = setTimeout(() => void stop(), seconds * 1000);
        reader = createInterface({ input: process.stdin });
        let pending = Promise.resolve();
        reader.on('line', (line) => {
            if (line.trim() === 'stop') { void stop(); return; }
            pending = pending.then(() => { if (!stopped) return command(line); }).catch((error) => output('operator-error', { message: error.message }));
        });
    }
} catch (error) {
    if (!stopped) { output('error', { message: error.message }); await stop(1); }
}
