// Minimap control regression: the closed minimap is a local view that must
// drag-pan and tap-jump the camera (desktop mouse and real touch); the open
// circuit map opens zoomed in on the player (not a whole-board overview)
// and drag-pans the map view itself to far habitats without dragging the
// field camera; closing the map must not leave the gate card squeezed in
// the minimap wrap.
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
        const closedView = await page.evaluate(() => {
            const v = document.querySelector('#minimap').viewBox.baseVal;
            return { width: v.width, height: v.height };
        });
        console.log(name, 'closed minimap viewBox', closedView);
        assert.ok(closedView.width < 120, name + ' closed minimap stays a local view');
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

        // Open map: zoomed local view around the player, NOT the whole board.
        const mapView = () => page.evaluate(() => {
            const map = document.querySelector('#minimap');
            const v = map.viewBox.baseVal;
            const rect = map.getBoundingClientRect();
            const matrix = map.getScreenCTM();
            const bosses = [];
            for (const sel of ['[data-scan-bosses]', '[data-scan-bosses-dormant]']) {
                const d = map.querySelector(sel).getAttribute('d') ?? '';
                for (const m of d.matchAll(/M([\d.-]+) ([\d.-]+)l([\d.-]+) ([\d.-]+)h/g)) {
                    const apex = { x: Number(m[1]), y: Number(m[2]) };
                    const center = { x: apex.x, y: apex.y + Number(m[4]) * 0.55 };
                    const screen = new DOMPoint(center.x, center.y).matrixTransform(matrix);
                    bosses.push({ ...center, screenX: screen.x, screenY: screen.y });
                }
            }
            return {
                x: v.x, y: v.y, width: v.width, height: v.height,
                centerX: v.x + v.width / 2, centerY: v.y + v.height / 2,
                rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
                bosses,
                gate: map.querySelector('[data-map-stronghold]').getAttribute('visibility'),
            };
        });
        const openView = await mapView();
        console.log(name, 'open-map view', openView);
        assert.ok(openView.width < 120, name + ' open map opens zoomed in, not whole-board');
        assert.equal(openView.bosses.length, 4, name + ' four habitat markers exist on the open map');
        assert.equal(openView.gate, 'visible', name + ' gate landmark on the open map');

        // Drag-pan the map view toward the farthest habitat until its marker
        // is on screen. The field camera must not be dragged along.
        const panCameraBefore = await camera(page);
        const target0 = openView.bosses.reduce((a, b) =>
            Math.hypot(b.x - openView.centerX, b.y - openView.centerY) >
            Math.hypot(a.x - openView.centerX, a.y - openView.centerY) ? b : a);
        const targetIndex = openView.bosses.indexOf(target0);
        let view = openView;
        let pans = 0;
        const inside = (v, b) => b.screenX > v.rect.x + 16 && b.screenX < v.rect.x + v.rect.width - 16 &&
            b.screenY > v.rect.y + 16 && b.screenY < v.rect.y + v.rect.height - 16;
        while (!inside(view, view.bosses[targetIndex]) && pans < 12) {
            const b = view.bosses[targetIndex];
            const cx = view.rect.x + view.rect.width / 2, cy = view.rect.y + view.rect.height / 2;
            const len = Math.hypot(b.screenX - cx, b.screenY - cy) || 1;
            const dx = (b.screenX - cx) / len, dy = (b.screenY - cy) / len;
            const reach = Math.min(view.rect.width, view.rect.height) * 0.36;
            const from = { x: cx + dx * reach * 0.4, y: cy + dy * reach * 0.4 };
            const to = { x: cx - dx * reach, y: cy - dy * reach };
            await drag(page, mobile, from, to);
            pans++;
            await page.waitForTimeout(150);
            view = await mapView();
        }
        const panCameraAfter = await camera(page);
        const centerMoved = Math.hypot(view.centerX - openView.centerX, view.centerY - openView.centerY);
        console.log(name, 'open-map pan', { pans, centerMoved, target: view.bosses[targetIndex],
            cameraBefore: panCameraBefore, cameraAfter: panCameraAfter });
        assert.ok(inside(view, view.bosses[targetIndex]),
            name + ' far habitat marker panned into view after ' + pans + ' drags');
        assert.ok(centerMoved > 40, name + ' map view center panned far, moved ' + centerMoved.toFixed(1));
        assert.ok(dist(panCameraBefore, panCameraAfter) < 100,
            name + ' panning the map does not drag the field camera');
        if (captureDir) await page.screenshot({ path: resolve(captureDir, name + '-map-panned.png') });

        // Tap the panned-to habitat marker: contact preview selects it.
        const bossTap = view.bosses[targetIndex];
        if (mobile) await page.touchscreen.tap(bossTap.screenX, bossTap.screenY);
        else await page.mouse.click(bossTap.screenX, bossTap.screenY);
        await page.waitForTimeout(400);
        const selected = await page.evaluate(() =>
            document.querySelector('#contact-list button[aria-pressed="true"]')?.textContent ?? null);
        console.log(name, 'habitat marker tap selected', selected);
        assert.ok(selected, name + ' tapping the habitat marker selects its contact');

        // A captured pointer must preserve the pressed SVG marker on click,
        // while dragging from that same marker must only pan the map.
        const gateMarker = page.locator('#minimap [data-map-stronghold]');
        const gateCenter = async () => {
            const bounds = await gateMarker.boundingBox();
            return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
        };
        const startGate = await gateCenter();
        await drag(page, mobile, startGate, {
            x: view.rect.x + view.rect.width / 2,
            y: view.rect.y + view.rect.height / 2,
        });
        assert.equal(await gateMarker.getAttribute('data-tracked'), 'false', name + ' marker drag does not track gate');
        const endGate = await gateCenter();
        if (mobile) await page.touchscreen.tap(endGate.x, endGate.y);
        else await page.mouse.click(endGate.x, endGate.y);
        await page.locator('#minimap [data-map-stronghold][data-tracked="true"]').waitFor({ timeout: 5000 });
        console.log(name, 'gate marker drag and tap passed');

        // My-location returns the map view to the player.
        await page.locator('#map-home').scrollIntoViewIfNeeded();
        const home = await page.locator('#map-home').boundingBox();
        console.log(name, 'map-home box', home, 'hit', await page.evaluate(({x,y}) =>
            document.elementFromPoint(x, y)?.id || document.elementFromPoint(x, y)?.className,
            { x: home.x + home.width / 2, y: home.y + home.height / 2 }));
        if (mobile) await page.touchscreen.tap(home.x + home.width / 2, home.y + home.height / 2);
        else await page.locator('#map-home').click();
        await page.waitForTimeout(400);
        const homeView = await mapView();
        const homeGap = Math.hypot(homeView.centerX - openView.centerX, homeView.centerY - openView.centerY);
        console.log(name, 'map-home view gap', homeGap);
        assert.ok(homeGap < 6, name + ' my-location returns map view to the player');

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
