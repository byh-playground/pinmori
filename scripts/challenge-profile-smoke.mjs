import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { serveGame } from './lib/serve-game.mjs';

// Never open a shared database, the public game, or an existing browser profile.
const server = serveGame();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port + '/';
const browser = await chromium.launch({
    executablePath: process.env.PINMORI_CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({ serviceWorkers: 'block', locale: 'ko-KR' });
const errors = [];
const page = await context.newPage();
page.on('pageerror', (error) => errors.push(error.message));
page.setDefaultTimeout(30000);

async function play(search = '') {
    await page.goto('about:blank');
    await page.goto(origin + search);
    await page.waitForFunction(() => window.__pinVillage || !document.querySelector('#fatal').hidden);
    assert.equal(
        await page.locator('#fatal').isVisible(),
        false,
        await page.locator('#fatal-message').textContent(),
    );
    if (!search.includes('debug=build')) await page.locator('#start-button').click();
    await page.waitForFunction(() => {
        const d = window.__pinVillage.diagnostics();
        return d.mode === 'campaign' && d.tick >= 3;
    });
    return page.evaluate(() => window.__pinVillage.snapshot());
}

async function stored(key) {
    const req = indexedDB.open('pin-village-01');
    const db = await new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
    try {
        const tx = db.transaction('records');
        const item = tx.objectStore('records').get(key);
        return await new Promise((resolve, reject) => {
            tx.oncomplete = () => resolve(item.result);
            tx.onabort = () => reject(tx.error);
        });
    } finally {
        db.close();
    }
}

function tech(world) {
    return world.openWorld.boards[world.openWorld.currentBoardId].villages.find((v) => v.id === 0).stats
        .challenges;
}

async function waitForUnlock(id) {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
        const record = await page.evaluate(stored, 'challenge-profile');
        if (record?.unlocked.includes(id)) return;
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw Error('Expected profile to contain ' + id);
}

async function importRecord(save) {
    await page.locator('#settings-button').click();
    await page.locator('#import-file').setInputFiles({
        name: 'test.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ game: 'pin-village', version: 1, campaign: save })),
    });
    await page.locator('#confirm-yes').click();
    await waitForUnlock(tech(save).unlocked[0]);
}

try {
    const clean = await play();
    assert.deepEqual(tech(clean).unlocked, []);
    const first = structuredClone(clean);
    tech(first).unlocked.push('ram');
    tech(first).progress.ram = 3;
    tech(first).progress.flip = 3;
    await importRecord(first);
    assert.equal(
        await page.evaluate(stored, 'player'),
        undefined,
        'Earning a challenge must not save the expedition',
    );

    const again = await play();
    assert.deepEqual(tech(again).unlocked, ['ram']);
    assert.deepEqual(await page.evaluate(stored, 'challenge-profile'), { unlocked: ['ram'] });
    assert(!tech(again).progress.flip, 'Incomplete attempts belong only to the expedition');

    const other = structuredClone(clean);
    tech(other).unlocked.push('boost');
    tech(other).progress.boost = 1;
    await importRecord(other);
    const outbound = page.waitForEvent('download');
    await page.locator('#export-button').click();
    const archive = JSON.parse(await readFile(await (await outbound).path(), 'utf8'));
    assert.deepEqual(tech(archive.campaign).unlocked.sort(), ['boost', 'ram']);
    assert.equal(await page.evaluate(stored, 'player'), undefined, 'Export must not save progress');

    const memory = await play('?save=memory');
    assert.deepEqual(tech(memory).unlocked, []);
    const debug = await play('?debug=build');
    assert.equal(tech(debug).unlocked.length, 26);
    const ordinary = await play();
    assert.deepEqual(tech(ordinary).unlocked.sort(), ['boost', 'ram']);
    assert.equal(await page.evaluate(stored, 'player'), undefined);
    // Two writers that read the same original state must not drop each
    // other's discoveries. Use independent IndexedDB connections.
    const merged = await page.evaluate(async () => {
        const { createChallengeProfile } = await import('./src/challenge-profile.js');
        const { indexedDbAdapter } = await import('@gamekit/save');
        const connect = () => indexedDbAdapter({ database: 'pin-village-01', store: 'records' });
        const stores = [connect(), connect()];
        const profiles = stores.map((store) =>
            createChallengeProfile(store, (error) => {
                throw error;
            }),
        );
        await Promise.all(profiles.map((p) => p.read()));
        const view = (mode, type) => ({
            mode,
            stats: { challenges: { unlocked: [type], progress: { saw: 1 }, memory: { ignored: true } } },
        });
        profiles[0].observe(view('campaign', 'orbit'));
        profiles[1].observe(view('campaign', 'flip'));
        profiles[1].observe(view('showcase', 'shieldHall'));
        profiles[0].observe(view('multiplayer', 'magnet'));
        profiles[0].observe({ ...view('campaign', 'ring'), id: 2 });
        profiles[0].observe({ ...view('campaign', 'hammer'), multiplayer: { players: [{}] } });
        profiles[0].observe(view('campaign', 'not-a-challenge'));
        await Promise.all(profiles.map((p) => p.flush()));
        const result = await profiles[1].read();
        stores.forEach((store) => store.close());
        return result;
    });
    assert.deepEqual(merged.unlocked.sort(), ['boost', 'flip', 'orbit', 'ram']);
    assert.deepEqual(Object.keys(merged), ['unlocked']);
    assert.deepEqual(Object.keys(await page.evaluate(stored, 'challenge-profile')), ['unlocked']);
    assert.deepEqual(errors, []);
    console.log(
        'Solo unlock import, reload, union, export, progress isolation, debug and memory isolation, atomic multi-tab union PASS',
    );
} finally {
    await browser.close();
    server.close();
}
