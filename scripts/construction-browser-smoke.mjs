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
            occupied: (c,r)=>!!getBuildingAtCell(state,c,r),
            startsSquad: (c,r)=>{const p=getBuildPreview(state,'barracks',c,r);return p.ok&&p.chain.buildingId==null;},
            status: ()=>({parts:state.resources.parts, dimensions:[state.base.cols,state.base.rows]}),
            account: async (cell) => {
                const save = await campaignClient.snapshot();
                const board = save.openWorld.boards[save.openWorld.currentBoardId];
                const village = board.villages.find(({ id }) => id === 0);
                const selected = cell && getBuildingAtCell(village, cell.col, cell.row);
                return {
                    parts: village.resources.parts,
                    collected: village.stats.partsCollected,
                    invested: selected?.invested.parts,
                };
            },
            loadConstructionBudget: ()=>{
                const fixture=createGame({mode:'campaign',seed:271828});
                fixture.resources.parts=1000;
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
                        applyCommand(fixture,{type:'build',buildingType:'socket',col,row});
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
        // The ordinary route above verifies the real start; this independent
        // fixture isolates total-price quoting from first-run income pacing.
        await p.evaluate(() => pinPlayTest.loadConstructionBudget());
        await p.waitForFunction(() => pinPlayTest.status().parts >= 1000);
        await p.locator('#growth-button').click();
        const target = p.locator('#facility-mode-build');
        if (await target.isVisible()) await target.click();
        // Unified construction: the unit table stays up while placing, the
        // toggle swaps to the building table (and placement target), and back.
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
        await p.waitForFunction(() => window.__pinVillage.diagnostics().freeBuildCell);
        function coordinates() {
            const result = new Map();
            const { dimensions } = pinPlayTest.status();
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
                .map((v) => ({ ...v, x: v.x / v.n, y: v.y / v.n, dimensions,
                    startsSquad: pinPlayTest.startsSquad(v.col, v.row) }));
        }
        const options = await p.evaluate(coordinates);
        const pairs = options.filter((a) => a.startsSquad).flatMap((a) =>
            options.filter((b) => b.startsSquad && b.row === a.row && b.col === a.col + 1).map((b) => [a, b]),
        );
        const path = mobile
            ? pairs[0]
            : pairs
                  .map(([a, b]) => [
                      a,
                      b,
                      options.find((c) => c.startsSquad && c.col === b.col && c.row === b.row + 1),
                  ])
                  .find(([, , c]) => c);
        assert.ok(path, mobile ? 'visible pair' : 'visible L stroke');
        const [a, b, c] = path;
        const expectedInvestment = mobile ? 125 : 200;
        const resultType = mobile ? 'range' : 'shieldHall';
        const resultCapacity = mobile ? 10 : 5;
        assert.match(
            await p.locator(`#pattern-list [data-pattern="${resultType}"]`).getAttribute('aria-label'),
            new RegExp(`총 부품 ${expectedInvestment} · ${resultCapacity}기`),
        );
        const initialAccount = await p.evaluate(() => pinPlayTest.account());
        if (mobile) {
            const session = await context.newCDPSession(p);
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
            await p.evaluate(() => {
                document.addEventListener(
                    'pointerdown',
                    ({ pointerId }) => {
                        window.constructionPointer = pointerId;
                    },
                    { once: true, capture: true },
                );
            });
            await p.mouse.move(a.x, a.y);
            await p.mouse.down();
            // The OS coalesces the corner into the endpoint event. The route must
            // still pass through b, not cut diagonally across the three-cell L.
            await p.evaluate(
                ([b, c]) => {
                    const event = new PointerEvent('pointermove', {
                        bubbles: true,
                        pointerId: window.constructionPointer,
                        pointerType: 'mouse',
                        buttons: 1,
                        clientX: c.x,
                        clientY: c.y,
                    });
                    Object.defineProperty(event, 'getCoalescedEvents', {
                        value: () => [
                            { clientX: b.x, clientY: b.y },
                            { clientX: c.x, clientY: c.y },
                        ],
                    });
                    document.getElementById('world').dispatchEvent(event);
                },
                [b, c],
            );
            await p.mouse.move(c.x, c.y, { steps: 1 });
            await p.waitForFunction(() =>
                document.querySelector('#pattern-list .highlighted')?.dataset.pattern === 'shieldHall',
            );
            // The pattern row this shape becomes is highlighted live, and
            // the release hint names it before the player lets go.
            assert.equal(
                await p.evaluate(
                    () =>
                        document.querySelector('#pattern-list .highlighted')?.dataset
                            .pattern,
                ),
                'shieldHall',
            );
            assert.match(
                await p.locator('#build-reason').textContent(),
                /새 .+ 부대 · 부품 200/,
            );
            // Dragging back along the stroke shrinks the preview instead of
            // keeping every crossed cell; returning to the first cell would
            // leave a single-cell build. There is no cancel gesture.
            await p.mouse.move(b.x, b.y, { steps: 3 });
            await p.waitForFunction(() =>
                document.querySelector('#pattern-list .highlighted')?.dataset.pattern === 'range',
            );
            // Shrinking the shape moves the highlight to the new result.
            assert.equal(
                await p.evaluate(
                    () =>
                        document.querySelector('#pattern-list .highlighted')?.dataset
                            .pattern,
                ),
                'range',
            );
            await p.mouse.move(c.x, c.y, { steps: 3 });
            await p.waitForFunction(() =>
                document.querySelector('#pattern-list .highlighted')?.dataset.pattern === 'shieldHall',
            );
            assert.equal(
                await p.evaluate(({ col, row }) => pinPlayTest.occupied(col, row), a),
                false,
            );
            await p.mouse.up();
        }
        await p.waitForFunction(
            (cells) => cells.every(({ col, row }) => pinPlayTest.occupied(col, row)),
            path,
        );
        const builtAccount = await p.evaluate((cell) => pinPlayTest.account(cell), a);
        assert.equal(builtAccount.invested, expectedInvestment);
        assert.equal(
            initialAccount.parts - builtAccount.parts + builtAccount.collected - initialAccount.collected,
            expectedInvestment,
        );
        assert.deepEqual(errors, []);
        if (!mobile) {
            // A stroke with enough parts for one of two valid cells must keep the
            // first crossed cell and may not spend below zero.
            const exactPrice = await p.evaluate(
                () => window.__pinVillage.config.buildings.barracks.cost.parts,
            );
            await p.locator('#close-growth').click();
            await p.evaluate(() => pinPlayTest.loadLowBudget());
            await p.waitForFunction((price) => pinPlayTest.status().parts === price, exactPrice);
            await p.locator('#growth-button').click();
            await p.waitForFunction(() => window.__pinVillage.diagnostics().freeBuildCell);
            const empty = await p.evaluate(coordinates);
            const ordered = empty.filter((a) => a.startsSquad).flatMap((a) =>
                empty.filter((b) => b.row === a.row && b.col === a.col + 1).map((b) => [a, b]),
            )[0];
            assert.ok(ordered, 'visible low-budget pair');
            const [first, last] = ordered;
            const before = await p.evaluate(() => pinPlayTest.account());
            await p.mouse.move(first.x, first.y);
            await p.mouse.down();
            await p.mouse.move(last.x, last.y, { steps: 4 });
            await p.waitForFunction(() =>
                document.querySelector('#pattern-list .highlighted')?.dataset.pattern === 'barracks',
            );
            await p.mouse.up();
            await p.waitForFunction(({ col, row }) => pinPlayTest.occupied(col, row), first);
            assert.equal(
                await p.evaluate(({ col, row }) => pinPlayTest.occupied(col, row), last),
                false,
            );
            // Ask the worker for one authoritative snapshot rather than
            // pairing facilities and bank totals from different observations.
            const after = await p.evaluate((cell) => pinPlayTest.account(cell), first);
            assert.equal(after.invested, exactPrice);
            assert.equal(
                before.parts - after.parts + after.collected - before.collected,
                exactPrice,
            );
            console.log('Budget-limited drag preserves crossing order without overspending');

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
                    ? 'touch cancel, preview and release'
                    : 'coalesced L path, drag revisit, preview and release',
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
