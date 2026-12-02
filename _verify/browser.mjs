import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const server = createServer(async (req, res) => {
    try {
        const path = req.url === '/' ? 'index.html' : req.url.slice(1);
        res.setHeader('Content-Type', path.endsWith('.html') ? 'text/html' : 'text/javascript');
        res.end(await readFile(path));
    } catch { res.statusCode = 404; res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const prefix = 'https://cdn.jsdelivr.net/gh/byh-playground/bloom-gamekit@3538dc46a909c4d785464423041b72c9b797246c/';
    await page.route(prefix + '**', async route => {
        try {
            const path = resolve('_verify/gamekit', new URL(route.request().url()).pathname.split('@3538dc46a909c4d785464423041b72c9b797246c/')[1]);
            await route.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: await readFile(path) });
        } catch (e) { await route.abort(); errors.push(String(e)); }
    });
    await page.goto('http://127.0.0.1:' + server.address().port, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__pinVillageReady === true && !!window.__pinVillage, { timeout: 90000 });
    await page.locator('#start-button').click();
    await page.waitForFunction(() => window.__pinVillage.snapshot().mode === 'campaign');
    await page.locator('#world-progress').click();
    await page.locator('#world-portals').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#portal-list button').count(), 1);
    assert.equal(await page.locator('#portal-list button').isDisabled(), true);
    assert.equal(await page.locator('#portal-list button b').textContent(), '메모리 정원');
    assert.deepEqual(errors, []);
    console.log('PASS: headless software WebGL boot, mobile campaign start and locked portal panel using pinned GameKit');
} finally { await browser.close(); server.close(); }
