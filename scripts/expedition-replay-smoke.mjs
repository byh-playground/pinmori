// Two real local simulation hosts, a local relay and a private in-memory batch.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';
import { startMultiplayerRelay } from '../server/multiplayer-relay.mjs';

const root = resolve(import.meta.dirname, '..');
const sdkDir = resolve(root, '.qa-gamekit');
const directory = await mkdtemp(resolve(tmpdir(), 'pin-replay-'));
execFileSync(process.execPath, ['scripts/replay-build.mjs', '--test', directory], { cwd: root });
const manifest = JSON.parse(await readFile(resolve(directory, 'manifest.json')));
const [version, build] = Object.entries(manifest.builds)[0];
const player = await readFile(resolve(directory, build.sources[0].file), 'utf8');
const html = await readFile(resolve(root, 'index.html'), 'utf8');
const { imports } = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
for (const key of Object.keys(imports))
    if (key.startsWith('@gamekit/')) imports[key] = '/sdk/' + key.slice(9) + '.js';
const page = '<script type="importmap">' + JSON.stringify({ imports }) + '</script>';
const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    try {
        if (path === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(page);
        if (!/^\/(src|pwa|sdk)\/[\w/-]+\.js$/.test(path)) return res.writeHead(404).end();
        const file = path.startsWith('/sdk/') ? resolve(sdkDir, path.slice(5)) : resolve(root, path.slice(1));
        const bytes = await readFile(file);
        res.writeHead(200, { 'content-type': 'text/javascript' }).end(bytes);
    } catch {
        res.destroy();
    }
});
const relay = await startMultiplayerRelay({ port: 0, sdkDir, tickMs: 100, seed: 271828 });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = 'http://127.0.0.1:' + server.address().port + '/';
const endpoint = 'ws://127.0.0.1:' + relay.server.address().port + '/multiplayer';
async function play({ record, code }) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
        const worker = new Worker(url);
        const timer = setTimeout(() => stop(Error('Player timed out')), 30000);
        const types = [];
        function stop(error, answer) {
            clearTimeout(timer);
            worker.terminate();
            URL.revokeObjectURL(url);
            error ? reject(error) : resolve(answer);
        }
        worker.onerror = (e) => stop(Error(e.message));
        worker.onmessage = ({ data }) => {
            types.push(data.type);
            if (data.type === 'error') stop(null, { types, error: data.code });
            if (data.type === 'frame') {
                const width = data.bitmap.width;
                data.bitmap.close();
                if (types.filter((t) => t === 'frame').length === 1)
                    worker.postMessage({ type: 'seek', protocol: 1, seconds: 0.35 });
                else stop(null, { types, width });
            }
        };
        worker.postMessage({ protocol: 1, type: 'open', record });
    });
}
let browser;
try {
    browser = await chromium.launch({ executablePath: process.env.PINMORI_CHROMIUM_PATH });
    const tab = await browser.newPage();
    tab.on('pageerror', (err) => console.error(err.message));
    tab.on('console', (msg) => {
        if (msg.type() === 'warning') console.warn(msg.text());
    });
    await tab.goto(url);
    const sample = await tab.evaluate(
        async ({ endpoint, version, longRun }) => {
            const { openExpeditionClient } = await import('/src/expedition-client.js');
            const { expeditionMetrics, startExpeditionMetrics } = await import('/src/expedition-metrics.js');
            const { createMetrics, MemoryAdapter } = await import('@gamekit/metrics');
            const { decodeGameReplay } = await import('/sdk/replay.js');
            if (startExpeditionMetrics({ version, isolated: true }) !== null) throw Error('Unisolated test');
            const clients = [],
                errors = [],
                pending = [],
                raw = [];
            const start = () => {
                const adapter = new MemoryAdapter();
                const receive = expeditionMetrics(createMetrics({ game: 'pinmori', version, adapter }));
                const client = openExpeditionClient({
                    url: endpoint,
                    onWorld() {},
                    onEffects() {},
                    onStatus() {},
                    onError(e) {
                        errors.push(e.message);
                    },
                    onReplay(e) {
                        if (e.type === 'region-replay') raw.push(e.replay);
                        const done = receive(e);
                        if (e.type === 'expedition-ended') pending.push(done);
                    },
                });
                clients.push({ client, adapter });
                return client;
            };
            const until = async (fn) => {
                const deadline = Date.now() + 30000;
                do {
                    for (const { client } of clients) client.read(() => {});
                    if (errors.length) throw Error(errors.join('; '));
                    if (fn()) return;
                    await new Promise((r) => setTimeout(r, 15));
                } while (Date.now() < deadline);
                throw Error(
                    'expedition timeout ' +
                        JSON.stringify(clients.map(({ client }) => [client.connected, client.player?.tick])),
                );
            };
            const a = start();
            await until(() => a.player?.tick >= 3);
            const b = start();
            await until(
                () => b.player?.tick >= 6 && a.player.multiplayer.players.length === 2 && !b.transitioning,
            );
            const tick = b.player.tick;
            b.command({ type: 'buildRect', buildingType: 'orbit', col: 0, row: 0, w: 2, h: 1 });
            b.command({ type: 'move', x: b.player.base.x + 175, y: b.player.base.y, ignored: 'never-upload' });
            await until(() => a.player.tick > tick + (longRun ? 155 : 6));
            b.close();
            await until(() => a.player.multiplayer.players.length === 1);
            a.close();
            await until(() => pending.length === 2);
            await Promise.all(pending);
            const batches = clients.flatMap((c) => c.adapter.batches);
            if (JSON.stringify(batches).includes('never-upload') || JSON.stringify(raw).includes('never-upload'))
                throw Error('extra properties');
            const all = batches.flatMap((batch) => batch.matches);
            const item = all[0];
            if (!item) throw Error('missing game record');
            const record = { mode: item.mode, build: version, replay: item.replay, id: item.matchId };
            const decoded = await decodeGameReplay(item.replay);
            return { record, count: all.length, decoded, batch: batches.find((b) => b.matches.length) };
        },
        { endpoint, version, longRun: process.env.PINMORI_LONG_REPLAY === '1' },
    );
    assert.equal(sample.count, 1);
    assert.ok(sample.record.id.length <= 64);
    const checkpoint = JSON.parse(sample.decoded.initial);
    assert.equal(checkpoint.state.multiplayer.region.id, 'region');
    assert.ok(checkpoint.state.multiplayer.players.every((p) => /^seat-\d+$/.test(p.id)));
    assert.doesNotMatch(
        JSON.stringify(sample.decoded),
        /nickname|resumeKey|partyTicket|displayId|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/i,
    );
    assert.equal(sample.decoded.reason, 'exit');
    assert.ok(sample.decoded.changes.some((c) => c.join));
    assert.ok(sample.decoded.changes.some((c) => c.leave));
    assert.ok(sample.decoded.changes.some((c) => c.commands?.some((cmd) => cmd.type === 'move')));
    assert.ok(sample.decoded.changes.some((c) => c.commands?.some((cmd) => cmd.buildingType === 'orbit')));
    const expected = ['timeline', 'ready', 'frame', 'frame'];
    assert.deepEqual(await tab.evaluate(play, { record: sample.record, code: player }), {
        types: expected,
        width: 1200,
    });
    sample.decoded.hash ^= 1;
    const corrupted = { ...sample.record, replay: sample.decoded };
    assert.deepEqual(await tab.evaluate(play, { record: corrupted, code: player }), {
        types: ['timeline', 'error'],
        error: 'hash',
    });
    console.log(
        'Local WebSocket group, single recorder, compressed replay, seek and hash refusal:',
        browser.version(),
        sample.decoded.ticks,
    );
    if (process.env.PINMORI_REPLAY_CHROME) {
        const other = await chromium.launch({ executablePath: process.env.PINMORI_REPLAY_CHROME });
        try {
            const target = await other.newPage();
            await target.goto(url);
            assert.deepEqual(await target.evaluate(play, { record: sample.record, code: player }), {
                types: expected,
                width: 1200,
            });
            console.log('Independent engine replay:', other.version());
        } finally {
            await other.close();
        }
    }
    if (process.env.PINMORI_REPLAY_SAMPLE === '1') {
        await writeFile(resolve(tmpdir(), 'pin-cross-check.json'), JSON.stringify(sample.batch));
        console.log('Synthetic replay player', directory, build.sources[0].file);
    }
} finally {
    await browser?.close();
    await relay.close();
    server.close();
}
