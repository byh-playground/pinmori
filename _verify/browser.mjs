import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const server = createServer(async (req, res) => {
    try {
        const pathname = new URL(req.url, 'http://localhost').pathname;
        const path = pathname === '/' ? 'index.html' : pathname.slice(1);
        res.setHeader('Content-Type', path.endsWith('.html') ? 'text/html' : 'text/javascript');
        res.end(await readFile(path));
    } catch { res.statusCode = 404; res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error('PAGEERROR:', e.message); });
    page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE:', m.text()); });
    page.on('requestfailed', r => console.log('REQUEST_FAILED:', r.url().slice(0, 160), r.failure()?.errorText));
    const prefix = 'https://cdn.jsdelivr.net/gh/byh-playground/bloom-gamekit@3538dc46a909c4d785464423041b72c9b797246c/';
    await page.route(prefix + '**', async route => {
        try {
            const path = resolve('_verify/gamekit', new URL(route.request().url()).pathname.split('@3538dc46a909c4d785464423041b72c9b797246c/')[1]);
            await route.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: await readFile(path) });
        } catch (e) { await route.abort(); errors.push(String(e)); }
    });
    await page.goto('http://127.0.0.1:' + server.address().port + '/?save=memory', { waitUntil: 'domcontentloaded' });
    try {
        await page.waitForFunction(() => (window.__pinVillageReady === true && !!window.__pinVillage) || !document.getElementById('fatal').hidden, undefined, { timeout: 90000 });
    } catch (error) {
        console.log('BOOT_DIAGNOSTIC', await page.evaluate(() => ({ ready: window.__pinVillageReady, fatal: document.getElementById('fatal-message')?.textContent, boot: document.getElementById('boot-label')?.textContent })));
        throw error;
    }
    assert.equal(await page.locator('#fatal').isVisible(), false, await page.locator('#fatal-message').textContent());
    await page.locator('#start-button').click();
    await page.waitForFunction(() => window.__pinVillage.snapshot().mode === 'campaign');
    await page.locator('#growth-button').click();
    await page.locator('[data-tab="expedition"]').click();
    await page.locator('#world-portals').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#portal-list button').count(), 1);
    assert.equal(await page.locator('#portal-list button').isDisabled(), true);
    assert.equal(await page.locator('#portal-list button b').textContent(), '메모리 정원');
    assert.deepEqual(errors, []);
    console.log('PASS: headless software WebGL boot, mobile campaign start and locked portal panel using pinned GameKit');
    const save = await page.evaluate(async () => {
        const { createGame, snapshotGame, getWorldPortals } = await import('@game/sim');
        const state = createGame();
        state.unlockedBoard = 5;
        state.productionPaused = true;
        const portal = getWorldPortals(state)[0];
        const dx = portal.x - state.base.x, dy = portal.y - state.base.y;
        state.base.x = portal.x; state.base.y = portal.y;
        for (const unit of state.units) if (unit.villageId === 0) { unit.x += dx; unit.y += dy; }
        state.order = { type: 'follow', x: portal.x, y: portal.y, targetId: null };
        return JSON.stringify({ game: 'pin-village', version: 1, campaign: snapshotGame(state) });
    });
    await page.locator('#close-growth').click();
    await page.locator('#settings-button').click();
    await page.locator('#import-file').setInputFiles({ name: 'portal-fixture.json', mimeType: 'application/json', buffer: Buffer.from(save) });
    await page.locator('#confirm-yes').click();
    await page.waitForFunction(() => window.__pinVillage.snapshot().unlockedBoard === 5);
    await page.locator('#growth-button').click();
    await page.locator('[data-tab="expedition"]').click();
    await page.locator('#portal-list button').first().click();
    await page.waitForFunction(() => window.__pinVillage.snapshot().villages[0].base.x > 2100, undefined, { timeout: 30000 });
    await page.locator('#growth-button').click();
    await page.locator('[data-tab="expedition"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#portal-list button').length === 3);
    assert.equal(await page.locator('#portal-list button').count(), 3);
    assert.deepEqual(errors, []);
    console.log('PASS: imported open-world save, mobile portal button transfer and destination panel refresh');
} finally { await browser.close(); server.close(); }
