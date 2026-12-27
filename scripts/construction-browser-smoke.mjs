import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { serveGame, allowInstrumentedMain } from './lib/serve-game.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sdk = resolve(process.env.PINMORI_GAMEKIT_DIR ?? resolve(root, '.qa-gamekit'));
// Exercise desktop mouse and real browser touch dispatch against the actual
// UI and runtime. The instrumentation only reads cells and installs a fixture.
const base = await readFile(resolve(root, 'index.html'), 'utf8');
const { imports } = JSON.parse(base.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
const gameKitPrefix = new URL('.', imports['@gamekit/input']).href;
const server = serveGame(root);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({
    executablePath: process.env.PINMORI_CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
});
try {
    for (const mobile of process.env.PINMORI_DESKTOP_ONLY ? [false] : [false, true]) {
        const viewport = mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 };
        const context = await browser.newContext({
            viewport,
            isMobile: mobile,
            hasTouch: mobile,
            serviceWorkers: 'block',
            locale: 'ko-KR',
        });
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
        await context.route(origin + '/?save=memory', (route) =>
            route.fulfill({
                body: allowInstrumentedMain(base),
                contentType: 'text/html',
            }),
        );
        const source = await readFile(resolve(root, 'src/main.js'), 'utf8');
        await context.route(origin + '/src/main.js?*', (route) =>
            route.fulfill({
                contentType: 'text/javascript',
                body:
                    source +
                    `
        window.pinPlayTest = {
            cell: (x,y)=>renderer.screenToBuildCell(x,y,state),
            center: ({col,row})=>{
                const {left,right,top,bottom}=renderer.buildRectBounds(state,{col,row,w:1,h:1});
                return {x:(left+right)/2,y:(top+bottom)/2};
            },
            occupied: (c,r)=>!!getBuildingAtCell(state,c,r),
            canBuild: (c,r)=>getRectPreview(state,'barracks',c,r,1,1).ok,
            quote: ({type,col,row,w,h})=>getRectPreview(state,type,col,row,w,h),
            status: ()=>({parts:state.resources.parts}),
            account: async (cell) => {
                const save = await campaignClient.snapshot();
                const board = save.openWorld.boards[save.openWorld.currentBoardId];
                const village = board.villages.find(({ id }) => id === 0);
                const selected = cell && getBuildingAtCell(village, cell.col, cell.row);
                return {
                    parts: village.resources.parts,
                    collected: village.stats.partsCollected,
                    invested: selected?.invested.parts,
                    type: selected?.type,
                };
            },
            loadConstructionBudget: ()=>{
                const fixture=createGame({mode:'campaign',seed:271828});
                fixture.resources.parts=1000;
                // Simulate a returning player who has unlocked a ram.
                // All other challenge-locked recipes must still open a hint.
                fixture.stats.challenges.unlocked=['ram'];
                fixture.stats.challenges.progress.flip=3;
                launchCampaign(snapshotGame(fixture));
            },
            loadLowBudget: ()=>{
                const fixture=createGame({mode:'campaign',seed:271828});
                fixture.resources.parts=CONFIG.buildings.barracks.cost.parts;
                launchCampaign(snapshotGame(fixture));
            },
            loadFullDeck: ()=>{
                const fixture=createGame({mode:'campaign',seed:271828});
                fixture.resources.parts=5000;
                for(let row=0;row<fixture.base.rows;row++)for(let col=0;col<fixture.base.cols;col++){
                    if(!getBuildingAtCell(fixture,col,row))
                        applyCommand(fixture,{type:'buildRect',buildingType:'socket',col,row,w:1,h:1});
                }
                launchCampaign(snapshotGame(fixture));
            },
        };
    `,
            }),
        );
        const p = await context.newPage();
        const errors = [];
        p.on('pageerror', (e) => errors.push(e.message));
        await p.goto(origin + '/?save=memory');
        await p.waitForFunction(
            () => window.__pinVillage || !document.querySelector('#fatal').hidden,
        );
        assert.equal(
            await p.locator('#fatal').isVisible(),
            false,
            await p.locator('#fatal-message').textContent(),
        );
        await p.locator('#start-button').click();
        await p.waitForFunction(
            () =>
                window.__pinVillage.diagnostics().mode === 'campaign' &&
                window.__pinVillage.diagnostics().tick >= 15,
        );
        // Fresh profile. Tracking a goal must not complete it or spend parts.
        const activate = selector => mobile ? p.locator(selector).tap() : p.locator(selector).click();
        await activate('#challenge-open');
        await p.locator('#challenge-dialog').waitFor({ state: 'visible' });
        assert.equal(await p.locator('#challenge-list [data-challenge]').count(), 26);
        await activate('[data-challenge-tab="machine"]');
        assert.equal(await p.locator('#challenge-list [data-challenge]').count(), 13);
        assert.equal(await p.locator('[data-challenge="ram"]').getAttribute('data-status'), 'locked');
        await activate('[data-challenge="ram"]');
        assert.equal(await p.locator('#challenge-detail').getAttribute('data-status'), 'locked');
        assert.match(await p.locator('#challenge-detail').innerText(), /0\s*\/\s*3/);
        await activate('[data-track="ram"]');
        await p.locator('#challenge-track').waitFor({ state: 'visible' });
        await activate('#challenge-track');
        await activate('[data-track="ram"]');
        await p.locator('#challenge-track').waitFor({ state: 'hidden' });
        const opening = await p.evaluate(() => pinPlayTest.account());
        assert.equal(opening.parts - opening.collected, 150);
        // The ordinary route above verifies the real start; this independent
        // fixture isolates total-price quoting from first-run income pacing.
        await p.evaluate(() => pinPlayTest.loadConstructionBudget());
        await p.waitForFunction(() => pinPlayTest.status().parts >= 1000);
        await activate('#challenge-open');
        await activate('[data-challenge-tab="machine"]');
        assert.equal(await p.locator('[data-challenge][data-status="done"]').count(), 1);
        assert.equal(await p.locator('[data-challenge="ram"]').getAttribute('data-status'), 'done');
        assert.equal(await p.locator('[data-challenge="flip"]').getAttribute('data-status'), 'progress');
        await activate('#challenge-close');
        await p.locator('#growth-button').click();
        const target = p.locator('#facility-mode-build');
        if (await target.isVisible()) await target.click();
        // Only choices in the active table can appear in the local picker.
        await p.waitForFunction(
            () =>
                document.querySelector('#pattern-list').dataset.block === 'barracks' &&
                document.querySelector('#block-patterns').checkVisibility(),
        );
        await p.locator('#facility-mode-utility').click();
        await p.waitForFunction(
            () =>
                document.querySelector('#pattern-list').dataset.block === 'socket' &&
                document.querySelector('#growth-panel').dataset.facilityMode === 'place' &&
                document.querySelector('#block-patterns').checkVisibility(),
        );
        await p.locator('#facility-mode-build').click();
        await p.waitForFunction(
            () => document.querySelector('#pattern-list').dataset.block === 'barracks',
        );
        await p.locator('#facility-mode-machine').click();
        await p.waitForFunction(() => document.querySelector('#pattern-list').dataset.block === 'machine');
        assert.equal(await p.locator('#pattern-list [data-pattern]').count(), 13);
        await p.locator('#facility-mode-build').click();
        await p.waitForFunction(() => window.__pinVillage.diagnostics().freeBuildCell);
        function coordinates() {
            const result = new Map();
            for (let y = 80; y < innerHeight - 65; y += 4)
                for (let x = 10; x < innerWidth - 10; x += 4) {
                    if (document.elementFromPoint(x, y)?.id !== 'world') continue;
                    const c = pinPlayTest.cell(x, y);
                    if (!c.inBounds || pinPlayTest.occupied(c.col, c.row)) continue;
                    const key = c.col + ',' + c.row;
                    const row = result.get(key) ?? { col: c.col, row: c.row, x: 0, y: 0, n: 0 };
                    row.x += x;
                    row.y += y;
                    row.n++;
                    result.set(key, row);
                }
            return [...result.values()]
                .filter((v) => v.n > 8)
                .map((v) => ({ ...v, x: v.x / v.n, y: v.y / v.n,
                    canBuild: pinPlayTest.canBuild(v.col, v.row) }));
        }
        const options = await p.evaluate(coordinates);
        const pairs = options.filter((a) => a.canBuild).flatMap((a) =>
            options.filter((b) => b.canBuild && b.row === a.row && b.col === a.col + 1).map((b) => [a, b]),
        );
        const path = mobile ? pairs[0] : pairs.map(([a, b]) => [
            a, b,
            options.find((c) => c.col === b.col && c.row === b.row + 1),
            options.find((d) => d.col === a.col && d.row === a.row + 1),
        ]).find(([, , c, d]) => c && d);
        assert.ok(path, mobile ? 'visible pair' : 'visible 2×2 rectangle');
        const [a, b, c] = path;
        const resultType = mobile ? 'range' : 'ram';
        const quote = await p.evaluate(recipe => pinPlayTest.quote(recipe), {
            type: resultType, col: a.col, row: a.row, w: 2, h: mobile ? 1 : 2,
        });
        assert.equal(quote.ok, true, quote.reason);
        const expectedInvestment = quote.cost.parts;
        assert.ok(expectedInvestment > 0);
        const choose = type => p.locator('#rect-picker [data-place-type="' + type + '"]');
        const picker = p.locator('#rect-picker');
        const menuTypes = () => picker.locator('[data-place-type]').evaluateAll(
            buttons => buttons.map(button => button.dataset.placeType).sort(),
        );
        async function checkPicker(tab, block, cells, expected) {
            if (await picker.isVisible()) await p.keyboard.press('Escape');
            await picker.waitFor({ state: 'hidden' });
            await p.locator('#facility-mode-' + tab).click();
            await p.waitForFunction(active => document.querySelector('#pattern-list').dataset.block === active, block);
            // A tab can resize the panel and reframe the village on the next frame.
            const [first, last] = await p.evaluate(async cells => {
                await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
                return cells.map(pinPlayTest.center);
            }, cells);
            await p.mouse.move(first.x, first.y);
            await p.mouse.down();
            await p.mouse.move(last.x, last.y, { steps: 4 });
            await p.mouse.up();
            await picker.waitFor({ state: 'visible' });
            assert.deepEqual(await menuTypes(), expected, block + ' ' + JSON.stringify(cells));
        }
        const initialAccount = await p.evaluate(() => pinPlayTest.account());
        const session = mobile ? await context.newCDPSession(p) : null;
        if (mobile) {
            // A second finger must cancel a paint even once the first finger crossed a cell.
            const touch = (x, y, id) => ({ x, y, id });
            await session.send('Input.dispatchTouchEvent', {
                type: 'touchStart',
                touchPoints: [touch(a.x, a.y, 1)],
            });
            await session.send('Input.dispatchTouchEvent', {
                type: 'touchMove',
                touchPoints: [touch(b.x, b.y, 1)],
            });
            await session.send('Input.dispatchTouchEvent', {
                type: 'touchStart',
                touchPoints: [touch(b.x, b.y, 1), touch(b.x - 30, b.y, 2)],
            });
            await session.send('Input.dispatchTouchEvent', {
                type: 'touchEnd',
                touchPoints: [touch(b.x, b.y, 1)],
            });
            await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            assert.equal(
                await p.evaluate(({ col, row }) => pinPlayTest.occupied(col, row), a),
                false,
            );
            assert.equal(await picker.isVisible(), false);
            const send = (type, points) =>
                session.send('Input.dispatchTouchEvent', { type, touchPoints: points });
            await send('touchStart', [{ x: a.x, y: a.y }]);
            await send('touchMove', [{ x: b.x, y: b.y }]);
            await p.waitForFunction(() =>
                document.querySelector('#pattern-list .highlighted')?.dataset.pattern === 'range',
            );
            assert.equal(
                await p.evaluate(({ col, row }) => pinPlayTest.occupied(col, row), a),
                false,
            );
            await send('touchEnd', []);
        } else {
            await p.mouse.move(a.x, a.y);
            await p.mouse.down();
            await p.mouse.move(b.x, b.y, { steps: 3 });
            await p.mouse.move(c.x, c.y, { steps: 3 });
            await p.waitForSelector('#pattern-list [data-pattern="repairHall"].highlighted');
            await p.mouse.move(b.x, b.y, { steps: 3 });
            await p.waitForSelector('#pattern-list [data-pattern="range"].highlighted');
            await p.mouse.move(c.x, c.y, { steps: 3 });
            await p.mouse.up();
            await choose('repairHall').waitFor({ state: 'visible' });
            assert.deepEqual(await menuTypes(), ['electricHall', 'repairHall']);
            assert.equal(await choose('repairHall').getAttribute('data-locked'), 'true');
            await choose('repairHall').click();
            await p.locator('#challenge-dialog').waitFor({state:'visible'});
            await p.locator('#challenge-close').click();
            await p.locator('#challenge-dialog').waitFor({state:'hidden'});
            await checkPicker('utility', 'socket', [a, c], ['coilTurret', 'radar']);
            assert.equal(await choose('coilTurret').getAttribute('data-locked'), 'true');
            assert.notEqual(await choose('radar').getAttribute('data-locked'), 'true');
            const left = height => [{col:0,row:0},{col:1,row:height-1}];
            await checkPicker('utility', 'socket', left(3), ['engine']);
            await checkPicker('build', 'barracks', left(3), ['artilleryHall']);
            await checkPicker('build', 'barracks', left(4), ['bomberHall']);
            await checkPicker('utility', 'socket', left(4), ['magnet']);
            await checkPicker('machine', 'machine', left(4), ['flip', 'saw', 'vertical']);
            await checkPicker('machine', 'machine', [a,c], ['boost', 'ram']);
            assert.equal(await choose('boost').getAttribute('data-locked'), 'true');
            assert.notEqual(await choose('ram').getAttribute('data-locked'), 'true');
        }
        await choose(resultType).waitFor({ state: 'visible' });
        assert.deepEqual(await menuTypes(), mobile ? ['range'] : ['boost', 'ram']);
        assert.equal(await p.evaluate((cells) =>
            cells.some(({col, row}) => pinPlayTest.occupied(col, row)), path), false);
        const pending = await p.evaluate(() => pinPlayTest.account());
        assert.equal(initialAccount.parts - pending.parts + pending.collected - initialAccount.collected, 0);
        if (mobile) {
            // Use the same touch device for drag and selection, after the menu is painted.
            await p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
            const box = await choose(resultType).boundingBox();
            assert.ok(await choose(resultType).isEnabled());
            await session.send('Input.dispatchTouchEvent', {
                type: 'touchStart',
                touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
            });
            await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await session.detach();
        } else await choose(resultType).click();
        await picker.waitFor({ state: 'hidden' });
        await p.waitForFunction(
            (cells) => cells.every(({ col, row }) => pinPlayTest.occupied(col, row)),
            path,
        );
        const builtAccount = await p.evaluate((cell) => pinPlayTest.account(cell), a);
        assert.equal(builtAccount.type, resultType);
        assert.equal(builtAccount.invested, expectedInvestment);
        assert.equal(
            initialAccount.parts - builtAccount.parts + builtAccount.collected - initialAccount.collected,
            expectedInvestment,
        );
        assert.deepEqual(errors, []);
        if (!mobile) {
            // With enough parts for a single cell, a pair cannot spend even one part.
            const exactPrice = await p.evaluate(
                () => window.__pinVillage.config.buildings.barracks.cost.parts,
            );
            await p.locator('#close-growth').click();
            await p.evaluate(() => pinPlayTest.loadLowBudget());
            await p.waitForFunction((price) => pinPlayTest.status().parts === price, exactPrice);
            await p.locator('#growth-button').click();
            await p.locator('#facility-mode-build').click();
            await p.waitForFunction(() => window.__pinVillage.diagnostics().freeBuildCell);
            const empty = await p.evaluate(coordinates);
            const ordered = empty.filter((a) => a.canBuild).flatMap((a) =>
                empty.filter((b) => b.row === a.row && b.col === a.col + 1).map((b) => [a, b]),
            )[0];
            assert.ok(ordered, 'visible low-budget pair');
            const [first, last] = ordered;
            const before = await p.evaluate(() => pinPlayTest.account());
            await p.mouse.move(first.x, first.y);
            await p.mouse.down();
            await p.mouse.move(last.x, last.y, { steps: 4 });
            await p.mouse.up();
            await choose('range').waitFor({ state: 'visible' });
            assert.equal(await choose('range').isDisabled(), true);
            assert.deepEqual(await menuTypes(), ['range']);
            await p.keyboard.press('Escape');
            await picker.waitFor({ state: 'hidden' });
            for (const cell of ordered)
                assert.equal(await p.evaluate(({ col, row }) => pinPlayTest.occupied(col, row), cell), false);
            const after = await p.evaluate(() => pinPlayTest.account());
            assert.equal(before.parts - after.parts + after.collected - before.collected, 0);
            console.log('Unaffordable rectangle and cancel spend nothing');

            // Seed a full valid board through authoritative socket build commands,
            // then let actual tracked UI actions remove and replace a facility.
            await p.locator('#close-growth').click();
            await p.evaluate(() => pinPlayTest.loadFullDeck());
            await p
                .getByRole('button', { name: /철거할 시설 보기/ })
                .waitFor({ state: 'visible', timeout: 30000 });
            await p.locator('#guide-action').click();
            await p.locator('#demolish-building').click();
            assert.equal(await p.locator('#confirm-yes').isVisible(), false,
                'demolition dispatches immediately without a confirmation popup');
            await p.waitForFunction(
                () => document.querySelector('#growth-panel').dataset.facilityMode === 'place',
            );
            // The next frame may be relaying out the panel. Use the cell from
            // the frame that actually passed the visibility check.
            const available = await p.waitForFunction(() => window.__pinVillage.diagnostics().freeBuildCell);
            const cell = await available.jsonValue();
            await available.dispose();
            const picked = await p.evaluate(({ x, y }) => pinPlayTest.cell(x, y), cell);
            await p.mouse.click(cell.x, cell.y);
            await choose('barracks').click();
            await p.waitForFunction(({ col, row }) => pinPlayTest.occupied(col, row), picked);
            console.log(
                'Full deck guide → inspect → demolish → original barracks placement → replacement PASS',
            );
        }
        assert.deepEqual(errors, []);
        console.log(
            JSON.stringify({
                mobile,
                viewport,
                cells: path.map(({ col, row }) => [col, row]),
                passed: mobile
                    ? 'touch cancel, preview, menu and tap'
                    : 'rectangle corners, drag revisit, menu and machine placement',
            }),
        );
        if (process.env.PINMORI_CAPTURE_DIR)
            await p.screenshot({
                path: resolve(
                    process.env.PINMORI_CAPTURE_DIR,
                    mobile ? 'pin-build-mobile.png' : 'pin-build-desktop.png',
                ),
            });
        await context.close();
    }
} finally {
    await browser.close();
    server.close();
}
