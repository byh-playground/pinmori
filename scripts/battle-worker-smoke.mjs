import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { allowInstrumentedMain, serveGame } from './lib/serve-game.mjs';

// A worker has its own module graph. Verify a clean page import, then compare
// two consecutive requests in the same worker against the local simulation.
const server = serveGame();
let browser;
try {
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    browser = await chromium.launch({ executablePath: process.env.PINMORI_CHROMIUM_PATH });
    const page = await browser.newPage({ serviceWorkers: 'block' });
    // Keep the real import map, but don't let the title preload the engine.
    await page.route(/\/src\/main\.js(?:\?|$)/, route => route.fulfill({
        contentType: 'text/javascript',
        body: "globalThis.sdkAnchor = import.meta.resolve('@gamekit/deterministic');",
    }));
    await page.route((url) => url.pathname === '/', async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, body: allowInstrumentedMain(await response.text()) });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'domcontentloaded' });
    const results = await page.evaluate(async () => {
        const { ForecastBattle } = await import('./src/battle-forecast.js');
        const url = new URL('./src/battle-worker.js', location.href);
        url.searchParams.set('sdk', globalThis.sdkAnchor);
        const worker = new Worker(url, { type: 'module' });
        const request = (id, scenario) => new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(Error('Battle worker timed out')), 30000);
            worker.onerror = event => {
                clearTimeout(timeout);
                reject(Error(event.message || 'Battle worker failed to load'));
            };
            worker.onmessage = ({ data }) => {
                clearTimeout(timeout);
                if (data.id !== id || data.error) reject(Error(data.error || 'Mismatched battle request'));
                else resolve(data.result);
            };
            worker.postMessage({ id, scenario });
        });
        const deck = (count) => ({
            cols: 6, rows: 4,
            buildings: [
                { type: 'core', col: 2, row: 1 },
                { type: 'barracks', col: 5, row: 1, cells: [{ col: 0, row: 0 }], count },
            ],
        });
        const comparisons = [];
        try {
            for (const id of [1, 2]) {
                const scenario = { a: deck(id === 1 ? 10 : 4), b: deck(10), distance: 750 };
                const before = JSON.stringify(scenario);
                const remote = await request(id, scenario);
                const local = new ForecastBattle(scenario).run();
                if (before !== JSON.stringify(scenario)) throw Error('Battle modified its input');
                comparisons.push({ remote, local });
            }
        } finally {
            worker.terminate();
        }
        return comparisons;
    });
    for (const { remote, local } of results) {
        assert.ok(local);
        assert.deepEqual(remote, local);
    }
    console.log('Battle worker import and sequential simulation parity: PASS', browser.version());
} finally {
    await browser?.close();
    if (server.listening) await new Promise(resolve => server.close(resolve));
}
