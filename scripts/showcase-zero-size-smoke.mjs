// Regression: the community hall prepares the showcase demo while its panel
// is hidden, so the demo iframe can boot at 0x0. It must not die with
// "zoom must be positive", must report ready via the dataset flag, and must
// reframe to the panel size once revealed. Checked on mobile and desktop.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveGame } from './lib/serve-game.mjs';
import { chromium } from 'playwright';

// Like the other browser smokes, PINMORI_GAMEKIT_DIR can point at a local
// checkout of the pinned GameKit release instead of the CDN.
const root = fileURLToPath(new URL('../', import.meta.url));
const sdk = process.env.PINMORI_GAMEKIT_DIR ? resolve(process.env.PINMORI_GAMEKIT_DIR) : null;
const base = await readFile(resolve(root, 'index.html'), 'utf8');
const { imports } = JSON.parse(base.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
const gameKitPrefix = new URL('.', imports['@gamekit/input']).href;

const CASES = [
    {
        name: 'mobile',
        viewport: { width: 412, height: 915 },
        isMobile: true,
        reveal: { width: 412, height: 640 },
    },
    {
        name: 'desktop',
        viewport: { width: 1280, height: 800 },
        isMobile: false,
        reveal: { width: 800, height: 500 },
    },
];

async function snapshot(page) {
    return page.evaluate(() => {
        const win = document.querySelector('#demo').contentWindow;
        const doc = win.document;
        if (!doc?.documentElement) return null;
        let diag = null;
        try {
            diag = win.__pinVillage?.diagnostics() ?? null;
        } catch {
            diag = null;
        }
        return {
            innerWidth: win.innerWidth,
            innerHeight: win.innerHeight,
            fatalHidden: doc.querySelector('#fatal')?.hidden,
            fatalText: doc.querySelector('#fatal-message')?.textContent?.trim() ?? null,
            datasetReady: doc.documentElement.dataset.pinmoriShowcaseReady ?? null,
            tick: diag?.tick ?? null,
            zoom: diag?.camera?.zoom ?? null,
        };
    });
}

async function waitFor(page, predicate, label) {
    const deadline = Date.now() + 60_000;
    let last = null;
    while (Date.now() < deadline) {
        last = await snapshot(page);
        if (last && predicate(last)) return last;
        if (last?.fatalHidden === false)
            throw new Error(`${label}: fatal shown at ${last.innerWidth}x${last.innerHeight}: ${last.fatalText}`);
        await page.waitForTimeout(500);
    }
    throw new Error(`${label}: timed out, last=${JSON.stringify(last)}`);
}

async function checkCase(browser, origin, { name, viewport, isMobile, reveal }) {
    const context = await browser.newContext({
        viewport,
        isMobile,
        hasTouch: isMobile,
        serviceWorkers: 'block',
    });
    try {
        if (sdk) {
            await context.route(gameKitPrefix + '**', async (route) => {
                const name = new URL(route.request().url()).pathname.split('/').pop();
                try {
                    await route.fulfill({
                        body: await readFile(resolve(sdk, name)),
                        contentType: 'text/javascript',
                        headers: { 'access-control-allow-origin': '*' },
                    });
                } catch {
                    await route.abort();
                }
            });
        }
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        // Host page stands in for the hall panel: demo prepared hidden at 0x0.
        await page.route('**/showcase-host.html', (route) =>
            route.fulfill({
                contentType: 'text/html',
                body: `<!doctype html><body style="margin:0">
                    <iframe id="demo" src="/?showcaseDemo=1"
                        style="width:0;height:0;border:0;visibility:hidden;display:block"></iframe>
                </body>`,
            }),
        );
        await page.goto(`${origin}/showcase-host.html`, { waitUntil: 'domcontentloaded' });

        const atZero = await waitFor(
            page,
            (s) => s.innerWidth === 0 && s.datasetReady === '1',
            `${name} zero-size boot`,
        );
        assert.equal(atZero.fatalHidden, true, `${name}: fatal hidden at 0x0`);
        assert.ok(atZero.zoom > 0, `${name}: positive fallback zoom at 0x0, got ${atZero.zoom}`);

        await page.evaluate(({ width, height }) => {
            const frame = document.querySelector('#demo');
            frame.style.width = `${width}px`;
            frame.style.height = `${height}px`;
            frame.style.visibility = 'visible';
        }, reveal);
        const expectedZoom = Math.min(0.82, reveal.width / 800, reveal.height / 500);
        const revealed = await waitFor(
            page,
            (s) => s.tick > 1 && Math.abs((s.zoom ?? 0) - expectedZoom) < 0.001,
            `${name} reveal`,
        );
        assert.equal(revealed.fatalHidden, true, `${name}: fatal hidden after reveal`);
        assert.deepEqual(errors, [], `${name}: uncaught browser errors`);
        console.log(
            `${name} ${viewport.width}x${viewport.height}: 0x0 boot ready (zoom ${atZero.zoom}), ` +
                `revealed ${reveal.width}x${reveal.height} zoom ${revealed.zoom} tick ${revealed.tick} passed`,
        );
    } finally {
        await context.close();
    }
}

let server;
let browser;
try {
    server = serveGame();
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({
        executablePath: process.env.PINMORI_CHROMIUM_PATH,
        args: ['--enable-unsafe-swiftshader'],
    });
    for (const testCase of CASES) await checkCase(browser, origin, testCase);
} finally {
    await browser?.close();
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
}
