import { buildExpeditionAssets } from './lib/expedition-build.mjs';
import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { startMultiplayerRelay } from '../server/multiplayer-relay.mjs';

const sdk = process.env.PINMORI_GAMEKIT_DIR;
assert.ok(
    sdk,
    'Set PINMORI_GAMEKIT_DIR to the verified GameKit dist directory',
);
const { poses } = await buildExpeditionAssets(resolve(sdk), {
    includePoseReader: true,
});
const assets = new Map([['/fixture-poses.js', poses]]);
const packaged = resolve(import.meta.dirname, '../pwa/expedition');
for (const name of await readdir(packaged))
    assets.set(
        '/pwa/expedition/' + name,
        await readFile(resolve(packaged, name)),
    );
const relay = await startMultiplayerRelay({
    port: 0,
    seed: 271828,
    sdkDir: sdk,
});
const endpoint =
    'ws://127.0.0.1:' + relay.server.address().port + '/multiplayer';
const server = createServer((req, res) => {
    const asset = assets.get(req.url);
    res.setHeader(
        'Cross-Origin-Embedder-Policy',
        req.url === '/plain' ? 'unsafe-none' : 'require-corp',
    );
    res.setHeader(
        'Cross-Origin-Opener-Policy',
        req.url === '/plain' ? 'unsafe-none' : 'same-origin',
    );
    res.setHeader('Content-Type', asset ? 'text/javascript' : 'text/html');
    res.end(
        asset ?? '<!doctype html><title>Pinmori Expedition Worker E2E</title>',
    );
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({
    executablePath: process.env.PINMORI_CHROMIUM_PATH,
});
const contexts = [];
try {
    const pages = [];
    for (const mode of ['shared', 'transfer', 'inline']) {
        const context = await browser.newContext();
        contexts.push(context);
        if (mode === 'inline')
            await context.addInitScript(() => {
                delete window.Worker;
            });
        const page = await context.newPage();
        await page.goto(origin + (mode === 'shared' ? '/isolated' : '/plain'));
        const observed = await page.evaluate(async (endpoint) => {
            const { createSimulationHost, workerUrl, runtimeModuleUrl } =
                await import('/pwa/expedition/index.js');
            const { EXPEDITION_POSE_BYTES, ExpeditionPoseCodec } =
                await import('/fixture-poses.js');
            const statuses = [];
            window.events = statuses;
            const host = await createSimulationHost({
                workerUrl,
                frameBytes: EXPEDITION_POSE_BYTES,
                runtimeModuleUrl,
                init: { endpoint },
                onEvent: (e) => statuses.push(e),
                onError: (e) =>
                    statuses.push({ type: 'error', message: e.message }),
            });
            window.host = host;
            window.readCurrent = () => {
                host.readFrame((bytes) => {
                    const frame = ExpeditionPoseCodec.read(bytes);
                    window.last = {
                        tick: frame.sequence,
                        count: frame.entities.length,
                        villages: frame.entities.filter((e) =>
                            e.id.startsWith('village:'),
                        ).length,
                        range: frame.entities.some(
                            (e) => e.source?.type === 'range',
                        ),
                    };
                });
                if (statuses.some((e) => e.type === 'error'))
                    throw new Error(JSON.stringify(statuses));
                return window.last;
            };
            return host.mode;
        }, endpoint);
        assert.equal(observed, mode);
        await page.waitForFunction(
            () => window.readCurrent()?.tick >= 3,
            null,
            { timeout: 30000 },
        );
        pages.push(page);
        console.log(
            'Pinmori actual game runtime',
            mode,
            await page.evaluate(() => ({
                frame: window.last,
                statuses: window.events
                    .filter((e) => e.type === 'status')
                    .map((e) => e.status),
            })),
        );
    }
    for (const page of pages)
        await page.waitForFunction(
            () => window.events.findLast((e) => e.type === 'view')?.view.multiplayer.players.length === 3,
            null,
            { timeout: 30000 },
        );
    for (const page of pages) {
        const preview = await page.evaluate(async () => {
            const scene = window.events.findLast((e) => e.type === 'playable');
            window.host.send({
                type: 'observe',
                kind: 'buildRect',
                buildingType: 'range',
                w: 1,
                h: 2,
                col: 4,
                row: 1,
                requestId: 1,
                revision: scene.revision,
            });
            const end = performance.now() + 5000;
            while (performance.now() < end) {
                const response = window.events.find(
                    (e) => e.type === 'observation' && e.requestId === 1,
                );
                if (response) return response;
                await new Promise((r) => setTimeout(r, 20));
            }
            throw Error('Authoritative building preview not received');
        });
        assert.equal(preview.value.ok, true);
        assert.equal(preview.value.cost.parts, 125);
        assert.ok(Number.isSafeInteger(preview.tick));
    }
    assert.equal(
        await pages[1].evaluate(() =>
            window.host.send({
                type: 'input',
                command: {
                    type: 'buildRect',
                    buildingType: 'range',
                    w: 1,
                    h: 2,
                    col: 4,
                    row: 1,
                },
            }),
        ),
        true,
    );
    for (const page of pages)
        await page.waitForFunction(() => window.readCurrent()?.range, null, {
            timeout: 30000,
        });
    await pages[1].waitForFunction(
        () =>
            window.events.some(
                (e) =>
                    e.type === 'effects' &&
                    e.events.some(
                        (x) =>
                            x.type === 'build' &&
                            x.buildingType === 'range' &&
                            x.complete === false,
                    ),
            ),
        null,
        { timeout: 10000 },
    );
    const localEffects = await Promise.all(
        pages.map((page) =>
            page.evaluate(() => {
                return window.events
                    .filter((e) => e.type === 'effects')
                    .flatMap((e) => e.events)
                    .filter(
                        (e) =>
                            e.type === 'build' &&
                            e.buildingType === 'range' &&
                            e.complete === false,
                    ).length;
            }),
        ),
    );
    assert.deepEqual(localEffects, [0, 1, 0]);
    await pages[1].evaluate(() => {
        const { x, y } = window.events.findLast(event => event.type === 'playable').focus;
        window.host.send({ type: 'input', command: { type: 'village-jump-aim', x: x + 100, y } });
        window.host.send({ type: 'input', command: { type: 'village-jump', heldMs: 300 } });
    });
    await pages[1].waitForFunction(() =>
        window.events.some(event => event.type === 'landed'), null, { timeout: 10000 });
    assert.deepEqual(await Promise.all(pages.map(page => page.evaluate(() =>
        window.events.filter(event => event.type === 'landed').length))), [0, 1, 0]);

    await pages[2].evaluate(() => window.host.close());
    await pages[0].waitForFunction(
        () => window.events.findLast((e) => e.type === 'view')?.view.multiplayer.players.length === 2,
        null,
        { timeout: 30000 },
    );
    for (const page of pages.slice(0, 2))
        await page.evaluate(() => window.host.close());
    console.log(
        'Shared / transferable / inline game-runtime, actual admission, late join, owned construction/landing and leave: PASS',
    );
} finally {
    for (const context of contexts) await context.close();
    await browser.close();
    await new Promise((r) => server.close(r));
    await relay.close();
}
