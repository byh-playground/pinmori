// First-expedition guide regression: a new player must be able to build the
// guide squad, return to the field, and hold-to-jump into the hunt step
// without a page error (0.74.23 shipped a ReferenceError at exactly the
// return-to-field moment). Desktop mouse and real mobile touch.
// Run: npm run smoke:guide   (PINMORI_CAPTURE_DIR=<dir> also saves captures)
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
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
        deviceScaleFactor: mobile ? 0.75 : 0.5,
        isMobile: mobile,
        hasTouch: mobile,
        serviceWorkers: 'block',
        locale: 'ko-KR',
    });
    await context.route('https://fonts.googleapis.com/**', (route) => route.abort());
    const html = await readFile(resolve(root, 'index.html'), 'utf8');
    const { imports } = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
    const prefix = new URL('.', imports['@gamekit/input']).href;
    await context.route(prefix + '**', async (route) => {
        const name = new URL(route.request().url()).pathname.split('/').pop();
        try {
            const body = await readFile(resolve(sdk, name));
            await route.fulfill({
                status: 200,
                contentType: 'text/javascript; charset=utf-8',
                body,
                headers: { 'access-control-allow-origin': '*' },
            });
        } catch {
            await route.abort();
        }
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    return { context, page, errors };
}
const guide = (page) =>
    page.evaluate(() => ({
        hidden: document.querySelector('#guide').hidden,
        title: document.querySelector('#guide-title').textContent,
        action: document.querySelector('#guide-action').textContent,
        actionHidden: document.querySelector('#guide-action').hidden,
        count: document.querySelector('#guide-count').textContent,
    }));
async function tap(page, mobile, x, y) {
    if (mobile) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
}
async function tapLocator(page, mobile, selector) {
    const box = await page.locator(selector).boundingBox();
    assert(box, 'no box for ' + selector);
    await tap(page, mobile, box.x + box.width / 2, box.y + box.height / 2);
}
async function drag(page, mobile, from, to, steps = 8) {
    if (!mobile) {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps });
        await page.waitForTimeout(150);
        await page.mouse.up();
        return;
    }
    const cdp = await page.context().newCDPSession(page);
    const pts = [];
    for (let i = 0; i <= steps; i++)
        pts.push({ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, id: 1 });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pts[0]] });
    for (const p of pts.slice(1)) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
        await page.waitForTimeout(40);
    }
    await page.waitForTimeout(150);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
const shot = (page, name) =>
    captureDir ? page.screenshot({ path: resolve(captureDir, name + '.png') }).catch(() => {}) : Promise.resolve();

async function run(mobile, name) {
    const { context, page, errors } = await makePage(mobile);
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
        () => window.__pinVillage?.diagnostics().mode === 'showcase' && window.__pinVillage.diagnostics().tick >= 15,
        null,
        { timeout: 40000 },
    );
    await page.waitForTimeout(600);
    await tapLocator(page, mobile, '#start-button');
    await page.waitForFunction(
        () => window.__pinVillage?.diagnostics().mode === 'campaign' && window.__pinVillage.diagnostics().tick >= 8,
        null,
        { timeout: 40000 },
    );
    await page.waitForTimeout(1200);
    assert.equal((await guide(page)).count, '1/5', name + ' guide starts at squad step');
    if (mobile) {
        for (const [width, height] of [[320, 568], [360, 640], [430, 932], [390, 844]]) {
            await page.setViewportSize({ width, height });
            const issues = await page.evaluate(() => {
                const bounds = (selector) => document.querySelector(selector).getBoundingClientRect();
                const errors = [];
                if (bounds('.guide-pill').height > 46) errors.push('tutorial occupies another row');
                if (bounds('#pause-button').top !== bounds('#growth-button').top) errors.push('split controls');
                for (const id of ['guide-action', 'guide-skip', 'focus-button', 'minimap-toggle', 'challenge-open',
                    'cmd-attack', 'cmd-move', 'cmd-recall', 'growth-button', 'speed-button', 'pause-button']) {
                    const button = document.getElementById(id);
                    const { x, y, width, height } = button.getBoundingClientRect();
                    if (width < 44 || height < 44 || !button.contains(document.elementFromPoint(x + width / 2, y + height / 2)))
                        errors.push(id);
                }
                return errors;
            });
            assert.deepEqual(issues, [], 'portrait controls at ' + width);
        }
    }
    await shot(page, name + '-guide-1-squad');

    // Step 1: build the guide squad.
    await tapLocator(page, mobile, '#guide-action');
    await page.waitForTimeout(900);
    const pair = await page.evaluate(() => window.__pinVillage.diagnostics().freeBuildPair);
    await drag(page, mobile, pair[0], pair[1]);
    await page.waitForTimeout(900);
    const cand = await page.evaluate(() => {
        const b = document.querySelector('button.suggested');
        if (!b) return null;
        const r = b.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    assert(cand, name + ' suggested build candidate appears');
    await tap(page, mobile, cand.x, cand.y);
    await page.waitForTimeout(1200);
    assert.equal((await guide(page)).count, '2/5', name + ' guide advances to jump step');

    // Step 2: return to the field — the 0.74.23 crash point.
    const g = await guide(page);
    if (!g.actionHidden && g.action) await tapLocator(page, mobile, '#guide-action');
    else await tapLocator(page, mobile, '#close-growth');
    await page.waitForTimeout(2500);
    assert.deepEqual(errors, [], name + ' no pageerror on return to field');
    await shot(page, name + '-guide-2-returned');

    // Hold on the jump cue to aim, release to jump; guide must reach hunt.
    const vp = page.viewportSize();
    const x = vp.width * 0.53;
    const y = vp.height * 0.35;
    if (!mobile) {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.waitForTimeout(1800);
        await page.mouse.up();
    } else {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
        await page.waitForTimeout(1800);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await page.waitForFunction(() => document.querySelector('#guide-count').textContent.startsWith('3/'), null, {
        timeout: 60000,
    });
    assert.deepEqual(errors, [], name + ' no pageerror through jump');
    await shot(page, name + '-guide-3-hunt');
    console.log(name, 'guide 1/5 -> 3/5 PASS');
    await context.close();
}

try {
    await run(false, 'desktop');
    await run(true, 'mobile');
} finally {
    await browser.close();
    server.close();
}
console.log('guide flow smoke PASS');
