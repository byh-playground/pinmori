import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serveGame } from './lib/serve-game.mjs';

// Run only on a throwaway local origin in a fresh browser context. The game
// creates its own IndexedDB store and the fixture changes just the player key.
async function playerRecord(write) {
    const open = indexedDB.open('pin-village-01');
    const db = await new Promise((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
    });
    try {
        const tx = db.transaction('records', write ? 'readwrite' : 'readonly');
        const store = tx.objectStore('records');
        const request = write ? store.put(write, 'player') : store.get('player');
        return await new Promise((resolve, reject) => {
            tx.oncomplete = () => resolve(request.result);
            tx.onabort = () => reject(tx.error);
        });
    } finally {
        db.close();
    }
}

const server = serveGame();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
    browser = await chromium.launch({
        executablePath: process.env.PINMORI_CHROMIUM_PATH,
        args: ['--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage({ locale: 'ko-KR', serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const origin = 'http://127.0.0.1:' + server.address().port + '/';
    const overlay = page.locator('#confirm-overlay');
    async function title() {
        await page.goto(origin);
        await page.waitForFunction(() => window.__pinVillage || !document.querySelector('#fatal').hidden ||
            !document.querySelector('#confirm-overlay').hidden);
        assert.equal(await page.locator('#fatal').isVisible(), false, await page.locator('#fatal-message').textContent());
    }
    async function play() {
        await page.locator('#start-button').click();
        await page.waitForFunction(() => {
            const state = window.__pinVillage.diagnostics();
            return state.mode === 'campaign' && state.tick >= 3;
        });
    }

    await title();
    await play();
    const campaign = await page.evaluate(() => window.__pinVillage.snapshot());
    assert.ok(campaign.schema > 24);
    campaign.schema = 24;
    const record = {
        schema: 1,
        revision: 7,
        savedAt: 1700000000000,
        campaign,
        firstExpeditionGuideComplete: true,
        settings: { language: 'ko', muted: true, volume: 17, musicVolume: 29, guideOff: false, reducedMotion: true },
    };
    await page.evaluate(playerRecord, record);
    // Navigating from #/play to the same document without its hash would
    // only change the route, bypassing the boot-time save check.
    await page.goto('about:blank');
    await title();
    await overlay.waitFor({state:'visible'});
    assert.equal(await page.locator('#continue-button').isVisible(), false);
    await page.locator('#confirm-no').click();
    await overlay.waitFor({state:'hidden'});
    assert.deepEqual(await page.evaluate(playerRecord), record, 'Declining must leave the entire record untouched');

    await page.reload();
    await overlay.waitFor({state:'visible'});
    await page.locator('#confirm-yes').click();
    await overlay.waitFor({state:'hidden'});
    await page.locator('#save-notice').waitFor({state:'hidden'});
    const remaining = await page.evaluate(playerRecord);
    assert.deepEqual(remaining, {
        schema: record.schema,
        revision: record.revision + 1,
        campaign: null,
        settings: record.settings,
    });

    await page.reload();
    await page.waitForFunction(() => window.__pinVillage?.diagnostics().tick >= 3);
    assert.equal(await overlay.isVisible(), false);
    assert.equal(await page.locator('#continue-button').isVisible(), false);
    await play();
    assert.deepEqual(await page.evaluate(playerRecord), remaining, 'Starting a new campaign must not autosave');
    assert.deepEqual(errors, []);
    console.log('Schema 24 IndexedDB: decline preserves record, confirm clears expedition only, reload and new game PASS');
} finally {
    await browser?.close();
    server.close();
}
