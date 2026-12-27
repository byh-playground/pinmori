import { chromium } from 'playwright';
import { mkdir, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { serveGame } from './lib/serve-game.mjs';
await mkdir('.cache', { recursive: true });
const server = serveGame();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = process.argv[2] || 'http://127.0.0.1:' + server.address().port + '/';
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
try {
    const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        serviceWorkers: 'block',
        acceptDownloads: true,
        locale: 'ko-KR',
    });
    page.setDefaultTimeout(15000);
    // Keep the SDK's pinned bytes, including the browser's SRI validation,
    // without making this smoke depend on CDN availability.
    if (!process.argv[2]) {
        const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
        const map = JSON.parse(index.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
        const prefix = new URL('.', map.imports['@gamekit/input']).href;
        await page.route(prefix + '**', async route => {
            const file = new URL(route.request().url()).pathname.split('/').pop();
            await route.fulfill({
                body: await readFile(new URL('../.qa-gamekit/' + file, import.meta.url)),
                contentType: 'text/javascript',
                headers: { 'Access-Control-Allow-Origin': '*' },
            });
        });
    }
    const errors = [];
    page.on('pageerror', (e) => {
        console.log(e.message);
        errors.push(e.message);
    });
    const click = (key) => page.click('[data-act=' + key + ']');
    const debug = () => page.click('#debug-open');
    const stats = () => page.evaluate(() => window.__pinVillage.diagnostics());
    await page.goto(origin + '?debug=build');
    await page.waitForSelector('#growth-panel');
    await debug();
    console.log('open', await page.innerText('#debug-current'));
    await page.screenshot({ path: '.cache/pin-debug.png' });
    const initial = await stats();
    assert.match(await page.innerText('#debug-current'), /10×6.*100,0/);
    await click('keep');
    await page.waitForSelector('[data-act=restore]:enabled');
    await page.fill('[name=parts]', '234567');
    await click('fund');
    await page.waitForSelector('dialog[open]', { state: 'hidden' });
    await debug();
    console.log('fund', await page.innerText('#debug-current'));
    assert.match(await page.innerText('#debug-current'), /234,/);
    await click('restore');
    await debug();
    console.log('restore', await page.innerText('#debug-current'));
    assert.match(await page.innerText('#debug-current'), /100,/);
    const save = page.waitForEvent('download');
    await click('export');
    const path = await (await save).path();
    const png = page.waitForEvent('download');
    await click('png');
    const image = await png;
    assert.match(image.suggestedFilename(), /\.png$/);
    await image.saveAs('.cache/debug-field.png');
    await page.selectOption('select[name=level]', '1');
    await page.fill('[name=parts]', '150');
    await click('restart');
    await debug();
    console.log('new', await page.innerText('#debug-current'));
    assert.match(await page.innerText('#debug-current'), /6×4/);
    await page.setInputFiles('#debug-workbench input[type=file]', path);
    await page.waitForSelector('dialog[open]', { state: 'hidden' });
    await debug();
    console.log('file', await page.innerText('#debug-current'));
    assert.match(await page.innerText('#debug-current'), /10×6/);
    await click('close');
    await page.keyboard.press('F2');
    await page.waitForSelector('#debug-workbench dialog');
    await page.keyboard.press('Escape');
    await page.reload();
    await page.waitForSelector('#growth-panel');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(origin + '?debug=build&level=5&parts=654321&seed=42');
    await page.waitForSelector('#growth-panel');
    await debug();
    assert.match(await page.innerText('#debug-current'), /14×8.*654,/);
    await page.goto(origin + '?save=memory');
    await page.waitForSelector('#start-button');
    assert.equal(await page.locator('#debug-workbench').count(), 0);
    assert.deepEqual(errors, []);
    console.log('debug pass', initial.mode);
} finally {
    await browser.close();
    server.close();
}
