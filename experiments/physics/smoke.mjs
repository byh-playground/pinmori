import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome' });
try {
    for (const mobile of [false, true]) {
        const page = await browser.newPage({
            viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
            hasTouch: mobile,
            isMobile: mobile,
        });
        const errors = [];
        page.on('pageerror', (e) => {
            console.error(e);
            errors.push(e.message);
        });
        page.on('response', (r) => {
            if (r.status() >= 400) console.error(r.status(), r.url());
        });
        await page.goto(process.argv[2] || 'http://127.0.0.1:48219/physics/');
        await page.waitForFunction(
            () =>
                document.querySelector('#cover').hidden ||
                document.querySelector('#message').innerText.includes('오류'),
            null,
            { timeout: 25000 },
        );
        assert(await page.locator('#cover').isHidden(), await page.locator('#message').innerText());
        const press = async (selector) => (mobile ? page.tap(selector) : page.click(selector));
        const capture = async (name) => {
            if (process.env.LAB_EVIDENCE)
                await page.screenshot({
                    path: process.env.LAB_EVIDENCE + '/' + name + '-' + (mobile ? 'touch' : 'desktop') + '.png',
                });
        };
        await page.waitForFunction(() => document.getElementById('world').dataset.gear === 'ram');
        await capture('chain');
        await press('#slow');
        assert.equal(await page.locator('#slow').getAttribute('aria-pressed'), 'true');
        await press('#slow');
        if (!mobile) {
            await page.keyboard.down('d');
            await page.waitForFunction(() => Number(document.querySelector('#best').textContent) >= 2);
            await page.keyboard.up('d');
            await press('#reset');
            assert.match(await page.locator('#last').innerText(), /연쇄/);
        }
        await press('[data-part=boost]');
        await press('[data-part=saw]');
        await page.waitForFunction(() => document.getElementById('world').dataset.gear === 'ram boost saw');
        await capture('horizontal');
        if (mobile) await press('[data-part=vertical]');
        else await page.keyboard.press('4');
        await page.waitForFunction(
            () => document.getElementById('world').dataset.gear === 'ram boost saw vertical',
        );
        await capture('gear');
        if (!mobile) await page.keyboard.down('Shift');
        else await page.touchscreen.tap(367, 420);
        await page.waitForFunction(() => Number(document.querySelector('#broken').textContent) > 0, null, {
            timeout: 6500,
        });
        if (!mobile) await page.keyboard.up('Shift');
        await capture('impact');
        await press('#reset');
        await page.waitForFunction(() => document.querySelector('#broken').textContent === '0');
        assert(await page.locator('#last').isVisible());
        assert.equal(await page.locator('[data-part][aria-pressed=true]').count(), 4);
        await press('[data-scene=heavy]');
        await press('#jump');
        await page.waitForFunction(
            () => parseFloat(document.querySelector('#jump').style.getPropertyValue('--cool')) > 0,
        );
        await capture('heavy');
        await press('[data-scene=break]');
        await page.waitForFunction(() => document.querySelector('#best').textContent === '0/9');
        await press('#pause');
        await press('#resume');
        await capture('break');
        await press('[data-scene=chain]');
        for (const [i, kind] of ['flip', 'hammer', 'claw', 'crusher', 'ring'].entries()) {
            if (mobile) await press('button[data-tool=' + kind + ']');
            else await page.keyboard.press(String(i + 5));
            await page.waitForFunction((name) => document.querySelector('canvas').dataset.tool === name, kind);
            assert.equal(await page.locator('[data-part][aria-pressed=true]').count(), 1);
            assert(await page.locator('#fire').isVisible());
            await capture(kind);
            if (kind === 'hammer') {
                if (mobile) await press('#fire');
                else await page.keyboard.press('e');
                await page.waitForFunction(() => Number(document.querySelector('#broken').textContent) > 0);
                await press('#reset');
            }
        }
        await press('button[data-tool=ring]');
        await page.waitForFunction(
            () => document.querySelector('canvas').dataset.gear === 'ram boost saw vertical',
        );
        assert(await page.locator('#fire').isHidden());
        assert.equal(await page.locator('button[data-part], button[data-tool]').count(), 13);
        assert.equal(await page.locator('#rival-weapon option').count(), 12);
        for (const kind of ['arm', 'wire']) {
            await press('#reset');
            await press('button[data-tool=' + kind + ']');
            await page.waitForSelector('#fire.ready');
            await press('#fire');
            await page.waitForFunction(() => Number(document.querySelector('#broken').textContent) > 0, null, {
                timeout: 6500,
            });
            await press('button[data-tool=' + kind + ']');
        }
        await press('[data-scene=duel]');
        for (const [kind, key] of Object.entries({
            wire: 'z',
            drum: 'x',
            bar: 'b',
            arm: 'n',
        })) {
            if (mobile) await press('button[data-tool=' + kind + ']');
            else await page.keyboard.press(key);
            await page.waitForFunction((name) => document.querySelector('canvas').dataset.tool === name, kind, {
                timeout: 4000,
            });
            await capture(kind);
        }
        assert.equal(await page.locator('#my-hp').evaluate((p) => p.value), 500);
        await press('#fire');
        await page.waitForFunction(() => document.querySelector('#my-hp').value < 500, null, { timeout: 15000 });
        await capture('duel');
        await page.selectOption('#rival-weapon', 'drum');
        await page.waitForFunction(() => document.querySelector('#my-hp').value === 500);
        await press('[data-scene=chain]');
        assert(await page.locator('#duel-panel').isHidden());
        assert.deepEqual(errors, []);
        console.log(mobile ? 'touch' : 'desktop', 'PASS');
        await page.close();
    }
} finally {
    await browser.close();
}
