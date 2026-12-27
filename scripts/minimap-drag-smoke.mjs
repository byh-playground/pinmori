// Minimap control regression: the closed minimap must drag-pan and tap-jump
// the camera (desktop mouse and real touch), the open map must drag too, and
// closing the map must not leave the gate card squeezed in the minimap wrap.
// Run: npm run smoke:minimap   (PINMORI_CAPTURE_DIR=<dir> also saves captures)
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { serveGame } from './lib/serve-game.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sdk = resolve(process.env.PINMORI_GAMEKIT_DIR ?? resolve(root, '.qa-gamekit'));
const captureDir = process.env.PINMORI_CAPTURE_DIR ? resolve(process.env.PINMORI_CAPTURE_DIR) : null;
if (captureDir) await mkdir(captureDir, { recursive: true });
const server = serveGame(root);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({
    executablePath: process.env.PINMORI_CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
});

async function makePage(mobile) {
    const context = await browser.newContext({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
        // Software rendering at full scale starves the simulation loop.
        deviceScaleFactor: mobile ? 0.75 : 0.5,
        isMobile: mobile,
        hasTouch: mobile,
        serviceWorkers: 'block',
        locale: 'ko-KR',
    });
    await context.route('https://fonts.googleapis.com/**', (route) => route.abort());
    const html = await readFile(resolve(root, 'index.html'), 'utf8');
    const { imports } = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
    const gameKitPrefix = new URL('.', imports['@gamekit/input']).href;
    await context.route(gameKitPrefix + '**', async (route) => {
        const name = new URL(route.request().url()).pathname.split('/').pop();
        try {
            const body = await readFile(resolve(sdk, name));
            await route.fulfill({
                status: 200, contentType: 'text/javascript; charset=utf-8', body,
                headers: { 'access-control-allow-origin': '*' },
            });
        } catch { await route.abort(); }
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    return { context, page, errors };
}

const camera = (page) => page.evaluate(() => window.__pinVillage.diagnostics().camera);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

async function waitMode(page, mode, tick = 10) {
    await page.waitForFunction(
        ({ mode, tick }) => window.__pinVillage?.diagnostics().mode === mode &&
            window.__pinVillage.diagnostics().tick >= tick,
        { mode, tick }, { timeout: 30000 });
}

async function drag(page, mobile, from, to) {
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    if (!mobile) {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(mid.x, mid.y, { steps: 4 });
        await page.waitForTimeout(120);
        const midCamera = await camera(page);
        await page.mouse.move(to.x, to.y, { steps: 4 });
        await page.waitForTimeout(120);
        const endCamera = await camera(page);
        await page.mouse.up();
        return { midCamera, endCamera };
    }
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', {
        type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [],
    });
    await touch('touchStart', from);
    await touch('touchMove', mid);
    await page.waitForTimeout(120);
    const midCamera = await camera(page);
    await touch('touchMove', to);
    await page.waitForTimeout(120);
    const endCamera = await camera(page);
    await touch('touchEnd', null);
    return { midCamera, endCamera };
}

try {
    for (const mobile of [false, true]) {
        const name = mobile ? 'mobile' : 'desktop';
        const { context, page, errors } = await makePage(mobile);
        await page.goto(origin + '/?save=memory', { waitUntil: 'domcontentloaded' });
        await waitMode(page, 'showcase', 15);
        const start = await page.locator('#start-button').boundingBox();
        if (mobile) await page.touchscreen.tap(start.x + start.width / 2, start.y + start.height / 2);
        else await page.locator('#start-button').click();
        await waitMode(page, 'campaign', 8);
        await page.waitForTimeout(900);
        if (captureDir) await page.screenshot({ path: resolve(captureDir, name + '-field.png') });

        // Closed minimap: press-drag pans the camera live.
        const box = await page.locator('#minimap').boundingBox();
        assert.ok(box && box.width > 40, name + ' closed minimap visible');
        const before = await camera(page);
        const from = { x: box.x + box.width * 0.35, y: box.y + box.height * 0.4 };
        const to = { x: box.x + box.width * 0.8, y: box.y + box.height * 0.75 };
        const { midCamera, endCamera } = await drag(page, mobile, from, to);
        console.log(name, 'closed-minimap drag camera', before, '-> mid', midCamera, '-> end', endCamera);
        assert.ok(dist(before, midCamera) > 100, name + ' camera follows during drag, not only on release');
        assert.ok(dist(midCamera, endCamera) > 100, name + ' camera keeps following to drag end');
        assert.equal(await page.evaluate(() => document.body.classList.contains('map-open')), false,
            name + ' minimap drag must not open the big map');

        // Closed minimap: tap jumps the camera.
        await page.waitForTimeout(300);
        const tapBefore = await camera(page);
        const tap = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.25 };
        if (mobile) await page.touchscreen.tap(tap.x, tap.y);
        else await page.mouse.click(tap.x, tap.y);
        await page.waitForTimeout(300);
        const tapAfter = await camera(page);
        console.log(name, 'closed-minimap tap camera', tapBefore, '->', tapAfter);
        assert.ok(dist(tapBefore, tapAfter) > 100, name + ' minimap tap jumps camera');

        // Open map: gate card layout + drag.
        const toggle = await page.locator('#minimap-toggle').boundingBox();
        if (mobile) await page.touchscreen.tap(toggle.x + toggle.width / 2, toggle.y + toggle.height / 2);
        else await page.locator('#minimap-toggle').click();
        await page.waitForTimeout(900);
        const gate = await page.evaluate(() => {
            const row = document.querySelector('.gate-row').getBoundingClientRect();
            const nameEl = document.querySelector('#map-stronghold-name').getBoundingClientRect();
            const adv = document.querySelector('#map-advance').getBoundingClientRect();
            return { rowW: row.width, nameW: nameEl.width, nameH: nameEl.height, advW: adv.width, advH: adv.height,
                text: document.querySelector('#map-stronghold-name').textContent };
        });
        console.log(name, 'gate card', gate);
        assert.ok(gate.rowW > 200, name + ' gate row has real width');
        assert.ok(gate.nameH < 44, name + ' gate name is not stacked vertically');
        assert.ok(gate.advW < 130 && gate.advH < 90, name + ' advance button is normal size');
        if (captureDir) await page.screenshot({ path: resolve(captureDir, name + '-map-open.png') });

        const bigBox = await page.locator('#minimap').boundingBox();
        const bigBefore = await camera(page);
        const big = await drag(page, mobile,
            { x: bigBox.x + bigBox.width * 0.4, y: bigBox.y + bigBox.height * 0.45 },
            { x: bigBox.x + bigBox.width * 0.65, y: bigBox.y + bigBox.height * 0.6 });
        console.log(name, 'open-map drag camera', bigBefore, '->', big.endCamera);
        assert.ok(dist(bigBefore, big.endCamera) > 100, name + ' open map drag pans camera');

        // Close: no gate card leaking onto the field screen.
        const close = await page.locator('#map-close').boundingBox();
        if (mobile) await page.touchscreen.tap(close.x + close.width / 2, close.y + close.height / 2);
        else await page.locator('#map-close').click();
        await page.waitForTimeout(600);
        const leaked = await page.evaluate(() => {
            const details = document.querySelector('#map-details');
            const card = document.querySelector('#map-stronghold');
            return { detailsDisplay: getComputedStyle(details).display,
                cardVisible: card.getBoundingClientRect().height > 0 && getComputedStyle(card).display !== 'none' &&
                    details.getBoundingClientRect().height > 0 };
        });
        console.log(name, 'after close', leaked);
        assert.equal(leaked.detailsDisplay, 'none', name + ' map details hidden when closed');
        assert.equal(leaked.cardVisible, false, name + ' gate card not on field screen');
        if (captureDir) await page.screenshot({ path: resolve(captureDir, name + '-field-after-close.png') });

        // Construction panel opens cleanly (visual check via capture).
        await page.locator('#growth-button').click();
        await page.waitForTimeout(700);
        assert.equal(await page.locator('#growth-panel').isVisible(), true, name + ' build panel opens');
        if (captureDir) await page.screenshot({ path: resolve(captureDir, name + '-build.png') });
        await page.locator('#close-growth').click();
        await page.waitForTimeout(400);

        // Field controls still work after map drags.
        await page.locator('#cmd-attack').click();
        await page.waitForTimeout(400);
        assert.deepEqual(errors, [], name + ' pageerrors: ' + errors.join('; '));
        await context.close();
        console.log(name, 'OK');
    }
    console.log('minimap-drag-smoke passed');
} finally {
    await browser.close();
    server.close();
}
