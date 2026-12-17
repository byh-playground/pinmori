import { buildExpeditionAssets } from './lib/expedition-build.mjs';
import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { startMultiplayerRelay } from '../server/multiplayer-relay.mjs';

const sdk = process.env.PINMORI_GAMEKIT_DIR;
assert.ok(
    sdk,
    'Set PINMORI_GAMEKIT_DIR to the verified GameKit dist directory',
);
const { host, worker, runtime, poses } = await buildExpeditionAssets(
    resolve(sdk),
    { includePoseReader: true },
);
const assets = new Map();
const relay = await startMultiplayerRelay({
    port: 0,
    seed: 271828,
    sdkDir: sdk,
});
const endpoint =
    'ws://127.0.0.1:' + relay.server.address().port + '/multiplayer';
for (const asset of [host, worker, runtime, poses])
    assets.set('/' + asset.name, asset.bytes);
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
        const observed = await page.evaluate(
            async ({
                endpoint,
                hostPath,
                workerPath,
                runtimePath,
                posesPath,
            }) => {
                const { createSimulationHost } = await import(hostPath);
                const { EXPEDITION_POSE_BYTES, readExpeditionPoses } =
                    await import(posesPath);
                const statuses = [];
                window.events = statuses;
                const host = await createSimulationHost({
                    workerUrl: new URL(workerPath, location.href),
                    frameBytes: EXPEDITION_POSE_BYTES,
                    runtimeModuleUrl: new URL(runtimePath, location.href),
                    init: { endpoint },
                    onEvent: (e) => statuses.push(e),
                    onError: (e) =>
                        statuses.push({ type: 'error', message: e.message }),
                });
                window.host = host;
                window.readCurrent = () => {
                    host.readFrame((bytes) => {
                        const frame = readExpeditionPoses(bytes);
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
            },
            {
                endpoint,
                hostPath: '/' + host.name,
                workerPath: '/' + worker.name,
                runtimePath: '/' + runtime.name,
                posesPath: '/' + poses.name,
            },
        );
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
            () => window.readCurrent()?.villages >= 3,
            null,
            { timeout: 30000 },
        );
    assert.equal(
        await pages[1].evaluate(() =>
            window.host.send({
                type: 'input',
                command: {
                    type: 'build',
                    buildingType: 'barracks',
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
                            x.type === 'evolve' &&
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
                            e.type === 'evolve' &&
                            e.buildingType === 'range' &&
                            e.complete === false,
                    ).length;
            }),
        ),
    );
    assert.deepEqual(localEffects, [0, 1, 0]);
    await pages[2].evaluate(() => window.host.close());
    await pages[0].waitForFunction(
        () => window.readCurrent()?.villages === 2,
        null,
        { timeout: 30000 },
    );
    for (const page of pages.slice(0, 2))
        await page.evaluate(() => window.host.close());
    console.log(
        'Shared / transferable / inline game-runtime, actual admission, late join, owned construction effect and leave: PASS',
    );
} finally {
    for (const context of contexts) await context.close();
    await browser.close();
    await new Promise((r) => server.close(r));
    await relay.close();
}
