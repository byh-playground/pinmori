import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve, extname } from 'node:path';
import assert from 'node:assert/strict';
import { startMultiplayerRelay } from '../server/multiplayer-relay.mjs';
import { buildExpeditionAssets, gameKitPin } from './lib/expedition-build.mjs';

const root = resolve(import.meta.dirname, '..');
const sdk = resolve(
    process.env.PINMORI_GAMEKIT_DIR || resolve(root, '.qa-gamekit'),
);
await buildExpeditionAssets(sdk);
const relay = await startMultiplayerRelay({
    port: 0,
    sdkDir: sdk,
    seed: 271828,
});
const endpoint =
    'ws://127.0.0.1:' + relay.server.address().port + '/multiplayer';
const types = {
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.html': 'text/html',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.json': 'application/json',
    '.webmanifest': 'application/manifest+json',
};
const cdn =
    'https://cdn.jsdelivr.net/gh/byh-playground/bloom-gamekit@' +
    gameKitPin +
    '/';
let serverOffline = false;
const server = createServer(async (request, response) => {
    if (serverOffline) {
        request.socket.destroy();
        return;
    }
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (!pathname.startsWith('/pinmori/')) return response.writeHead(404).end();
    const name = pathname.slice('/pinmori/'.length) || 'index.html';
    if (!/^[a-z0-9/._-]+$/iu.test(name) || name.split('/').includes('..'))
        return response.writeHead(404).end();
    const sdkAsset = /^sdk\/[a-z0-9-]+[.]js$/u.test(name);
    if (
        !sdkAsset &&
        !['index.html', 'sw.js', 'manifest.webmanifest'].includes(name) &&
        !/^(src|pwa|assets)\//u.test(name)
    )
        return response.writeHead(404).end();
    try {
        let bytes = await readFile(
            sdkAsset ? resolve(sdk, name.slice(4)) : resolve(root, name),
        );
        // Mirror exactly pinned CDN bytes locally for repeatable offline startup.
        // The original page, generated service worker, app and release hashes are unchanged.
        if (name === 'index.html')
            bytes = bytes
                .toString()
                .replaceAll(cdn, './sdk/')
                .replace(/<link[^>]*fonts.googleapis.com[^>]*\/>/gu, '');
        response.writeHead(200, {
            'Content-Type': types[extname(name)] ?? 'application/octet-stream',
            'Cache-Control': 'no-cache',
        });
        response.end(bytes);
    } catch {
        response.writeHead(404).end();
    }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port;
const url =
    origin + '/pinmori/?save=memory&relay=' + encodeURIComponent(endpoint);
const launch = () => chromium.launch({
    executablePath: process.env.PINMORI_CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
});
const browser = await launch();
try {
    if (!process.argv.includes('--cold-solo')) {
        const context = await browser.newContext({
            serviceWorkers: 'allow',
            viewport: { width: 1280, height: 800 },
        });
        const page = await context.newPage();
        const navs = [];
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('response', (response) => {
            const request = response.request();
            if (
                request.isNavigationRequest() &&
                request.frame() === page.mainFrame()
            )
                navs.push(response.url());
        });
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(
            () => navigator.serviceWorker.controller && self.crossOriginIsolated,
            null,
            { timeout: 40000 },
        );
        await page.waitForFunction(() => window.__pinVillageReady, null, {
            timeout: 40000,
        });
        await page.locator('#multiplayer-button').click();
        await page.waitForFunction(
            () => {
                const current = window.__pinVillage?.diagnostics();
                return current?.mode === 'multiplayer' && current.tick >= 3;
            },
            null,
            { timeout: 30000 },
        );
        assert.equal(
            await page.evaluate(
                () =>
                    window.__pinVillage.diagnostics().multiplayerSimulationAdapter,
            ),
            'shared',
        );
        assert.equal(navs.length, 2, 'Only one title reload is allowed');
        await page.locator('#settings-button').click();
        const onlineTick = await page.evaluate(() => window.__pinVillage.diagnostics().tick);
        await page.waitForFunction((tick) => window.__pinVillage.diagnostics().tick >= tick + 5, onlineTick);
        await page.locator('#menu-button').click();
        await page.waitForFunction(
            () => window.__pinVillage?.diagnostics().mode !== 'multiplayer',
        );
        await page.locator('#start-button').click();
        const waitForTick = (tick) => page.waitForFunction((min) => {
            const game = window.__pinVillage.diagnostics();
            return game.mode === 'campaign' && game.tick >= min;
        }, tick);
        const soloTick = () => page.evaluate(() => window.__pinVillage.diagnostics().tick);
        const assertFrozen = async () => {
            // Allow already published worker frames to drain before sampling.
            await page.waitForTimeout(450);
            const tick = await soloTick();
            await page.waitForTimeout(1000);
            assert.equal(await soloTick(), tick);
            return tick;
        };
        await waitForTick(5);
        await page.locator('#settings-button').click();
        const beforeResume = await assertFrozen();
        await page.locator('#close-settings').click();
        await waitForTick(beforeResume + 5);
        await page.locator('#pause-button').click();
        await page.locator('#settings-button').click();
        const beforeClose = await assertFrozen();
        await page.locator('#close-settings').click();
        assert.equal(await assertFrozen(), beforeClose);
        await page.locator('#pause-button').click();
        await waitForTick(beforeClose + 5);
        console.log('Solo Settings freeze and resume; manual pause preserved; online Settings keeps ticking');
        await page.locator('#settings-button').click();
        await page.locator('#menu-button').click();
        await page.locator('#start-button').waitFor();
        await context.setOffline(true);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.__pinVillageReady, null, {
            timeout: 30000,
        });
        assert.equal(await page.locator('#fatal').isVisible(), false);
        assert.equal(await page.locator('#start-button').isVisible(), true);
        assert.equal(
            navs.length,
            3,
            'The warm offline start must not re-trigger isolation reload',
        );
        assert.deepEqual(errors, []);

        await context.close();
        console.log('Pinmori controlled PWA SAB and warm offline title PASS');
    } else {
        // Independently launched Chromium and HTTP origin: no prior match has
        // used these assets, and no previous offline test mutated Chromium state.
        const fresh = await browser.newContext({ serviceWorkers: 'allow' });
        const freshPage = await fresh.newPage();
        const freshErrors = [];
        freshPage.on('pageerror', (error) => freshErrors.push(error.message));
        const offlineUrl = origin + '/pinmori/';
        await freshPage.goto(offlineUrl);
        await freshPage.waitForFunction(() =>
            Boolean(navigator.serviceWorker.controller && crossOriginIsolated && window.__pinVillageReady),
            null, { timeout: 40000 });
        let cached = false;
        const deadline = Date.now() + 15000;
        while (!cached && Date.now() < deadline) {
            cached = await freshPage.evaluate(async () => {
                const { workerUrl, runtimeModuleUrl } = await import('/pinmori/pwa/expedition/index.js');
                const store = await caches.open('bloom-pwa:/pinmori/:runtime');
                return Boolean(await store.match(location.href, { ignoreSearch: true }) &&
                    await store.match(workerUrl) && await store.match(runtimeModuleUrl));
            });
            if (!cached) await new Promise(resolve => setTimeout(resolve, 100));
        }
        assert.equal(cached, true, 'The current cached shell, worker and runtime must exist before cutting transport');
        // Cut the deployed origin at the server instead of changing CDP offline
        // state, which also changes Chromium's navigation interception semantics.
        serverOffline = true;
        await freshPage.reload({ waitUntil: 'domcontentloaded' });
        await freshPage.locator('#start-button').click();
        await freshPage.waitForFunction(
            () => {
                const state = window.__pinVillage?.diagnostics();
                return state?.mode === 'campaign' && state.tick >= 5;
            },
            null,
            { timeout: 35000 },
        );
        assert.equal(
            await freshPage.evaluate(
                () => window.__pinVillage.diagnostics().expeditionSimulationAdapter,
            ),
            'shared',
        );
        await freshPage.locator('#pause-button').click();
        await freshPage.locator('#pause-indicator').waitFor();
        await freshPage.waitForTimeout(300);
        const pausedAt = await freshPage.evaluate(() => window.__pinVillage.diagnostics().tick);
        await freshPage.waitForTimeout(300);
        assert.equal(await freshPage.evaluate(() => window.__pinVillage.diagnostics().tick), pausedAt);
        await freshPage.locator('#settings-button').click();
        await freshPage.locator('#save-button').click();
        await freshPage.waitForFunction(() =>
            window.__pinVillage.performance().storage.manualSaveCommits === 1);
        await freshPage.locator('#menu-button').click();
        await freshPage.locator('#home').waitFor();
        await freshPage.reload({ waitUntil: 'domcontentloaded' });
        await freshPage.waitForFunction(() => window.__pinVillageReady);
        assert.equal(await freshPage.locator('#save-notice').isVisible(), false,
            await freshPage.locator('#save-notice').textContent());
        await freshPage.locator('#continue-button').click();
        await freshPage.waitForFunction(start => {
            const state = window.__pinVillage?.diagnostics();
            return state?.mode === 'campaign' && state.tick >= start &&
                state.expeditionSimulationAdapter === 'shared';
        }, pausedAt, { timeout: 30000 });
        assert.deepEqual(freshErrors, []);
        await fresh.close();
        console.log(
            'Pinmori controlled PWA SAB first-ever solo campaign, pause, persistent save and continue with unavailable origin PASS',
        );
    }
} finally {
    await browser.close();
    await new Promise((done) => server.close(done));
    await relay.close();
}
