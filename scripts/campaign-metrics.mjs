import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { allowInstrumentedMain, serveGame } from './lib/serve-game.mjs';

const scenes = ['start', 'portal', 'max', 'maxMove'];
const seed = 271828;

// Run inside the local game module via Playwright only. The normal loop and
// FrameMetrics own all measured frames. Accelerate construction before sampling.
function prepareScene({ scene, seed }) {
    // The title launch starts a worker. Its next snapshot would otherwise
    // replace the local benchmark scene before the first measured frame.
    campaignClient?.close();
    campaignClient = null;
    settings.guideOff = true;
    beginCampaign(createGame({ mode: 'campaign', seed }));
    const base = state.base;
    if (scene === 'portal') {
        const portal = getWorldPortals(state).find((p) => p.to === 1);
        for (const unit of state.units.filter((u) => u.villageId === 0)) {
            unit.x += portal.x - base.x;
            unit.y += portal.y - base.y;
        }
        Object.assign(base, { x: portal.x, y: portal.y });
        stepGame(state, [{ type: 'portal', to: portal.to }]);
        handleEvents(state);
        if (getCampaignBoard(state) !== portal.to) throw Error('Portal transfer failed');
    }
    if (scene === 'max' || scene === 'maxMove') {
        state.resources.parts = 180000;
        const targetBuildings = 121;
        for (let level = 1; level < 18; level++) {
            stepGame(state, [{ type: 'expand-village', level }]);
            if (base.cols !== 6 + level * 2) throw Error('Expansion failed at level ' + level);
        }
        // Alternate isolated orbit pairs and complete four-cell salvos.
        // Construct through normal block commands, never by buying a derived facility.
        const commands = [];
        let groups = state.buildings.length;
        for (let row = 0; row < base.rows && groups < targetBuildings; row += 2) {
            const width = row % 4 === 0 ? 2 : 4;
            for (let col = 0; col + width <= base.cols && groups < targetBuildings; col += width === 2 ? 3 : 4) {
                const tiles = Array.from({length: width}, (_, i) => col + i);
                if (!tiles.every(x => benchmarkBuildPreview(state, 'socket', x, row).ok)) continue;
                for (const x of tiles) commands.push({type: 'build', buildingType: 'socket', col: x, row});
                groups++;
            }
        }
        for (let i = 0; i < commands.length; i += 8) stepGame(state, commands.slice(i, i + 8));
        for (let i = 0; i < 55; i++) stepGame(state, []);
        if (state.buildings.length !== targetBuildings) throw Error('Unexpected building count ' + state.buildings.length);
    }
    if (scene === 'maxMove') {
        stepGame(state, [{ type: 'move', x: base.x + 1100, y: base.y + 500 }]);
        renderer.zoomBy(0.1);
    }
    renderer.invalidatePresentation();
    renderer.capture(state, performance.now(), true);
    loop.resetTiming();
    return { tick: state.tick, buildings: state.buildings.length, zoom: renderer.camera.zoom };
}

function summarize({ report, frames }) {
    const draws = frames.filter((frame) => frame.counts.renderedFrames);
    assert(!report.paused && draws.length > 1 && report.rates.ticks > 0, 'No active sample');
    const intervals = draws.slice(1).map((frame, i) => frame.timestampMs - draws[i].timestampMs);
    intervals.sort((a, b) => a - b);
    const percentile = (p) => intervals[Math.ceil(intervals.length * p) - 1];
    return {
        version: report.version,
        sdk: report.sdk,
        viewport: report.viewport,
        board: report.campaignBoard,
        endTick: report.tick,
        windowMs: report.timing.windowMs,
        rates: report.rates,
        submissionIntervalP95Ms: percentile(0.95),
        submissionIntervalP99Ms: percentile(0.99),
        over33_5Ms: intervals.filter((v) => v > 33.5).length,
        intervals: intervals.length,
        drawCpuP95Ms: draws.map((f) => f.stagesMs.draw).sort((a, b) => a - b)[
            Math.ceil(draws.length * 0.95) - 1
        ],
        counters: report.rendering.counters,
        droppedMs: frames.reduce((n, f) => n + f.counts.droppedMs, 0),
    };
}

async function measure(browser, url, mobile) {
    const page = await browser.newPage({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
        deviceScaleFactor: mobile ? 2 : 1,
        isMobile: mobile,
        hasTouch: mobile,
        locale: 'ko-KR',
        serviceWorkers: 'block',
    });
    try {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.route((request) => request.origin === url.origin && request.pathname === '/src/main.js', async (route) => {
            const response = await route.fetch();
            const bridge = `
                import { getBuildPreview as benchmarkBuildPreview } from '@game/sim';
                window.benchmark = {
                    prepare: ${prepareScene.toString()},
                    reset() { frameMetrics.clear(); return [state.base.x, state.base.y]; },
                    read() { return { report: performanceReport(),
                        frames: frameMetrics.snapshot({limit:frameMetrics.capacity}).frames,
                        position: [state.base.x,state.base.y] }; }
                };`;
            await route.fulfill({ response, body: (await response.text()) + '\n' + bridge });
        });
        await page.route((url) => url.pathname === '/', async (route) => {
            const response = await route.fetch();
            await route.fulfill({ response, body: allowInstrumentedMain(await response.text()) });
        });
        await page.goto(url.href, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.__pinVillage && window.benchmark);
        await page.locator('#start-button').click();
        await page.waitForFunction(() => window.__pinVillage.diagnostics().mode === 'campaign');
        const graphics = await page.evaluate(() => {
            const gl = document.querySelector('#world').getContext('webgl2');
            const info = gl.getExtension('WEBGL_debug_renderer_info');
            return {
                renderer: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
                width: gl.drawingBufferWidth,
                height: gl.drawingBufferHeight,
            };
        });
        for (const scene of scenes) {
            const setup = await page.evaluate((args) => window.benchmark.prepare(args), {
                scene,
                seed,
            });
            await page.waitForTimeout(1400);
            const [x, y] = await page.evaluate(() => window.benchmark.reset());
            await page.waitForTimeout(4800);
            const sample = await page.evaluate(() => window.benchmark.read());
            const travel = Math.hypot(sample.position[0] - x, sample.position[1] - y);
            if (scene === 'maxMove') assert(travel > 0, 'Village did not move');
            assert.deepEqual(errors, []);
            console.log(
                JSON.stringify({
                    scene,
                    seed,
                    setup,
                    travel,
                    browser: browser.version(),
                    graphics,
                    ...summarize(sample),
                }),
            );
        }
    } finally {
        await page.close();
    }
}

const root = process.argv[2];
const server = serveGame(root && resolve(root));
let browser;
try {
    await new Promise((ok, fail) => {
        server.once('error', fail);
        server.listen(0, '127.0.0.1', ok);
    });
    const url = new URL('http://127.0.0.1:' + server.address().port + '/?save=memory');
    browser = await chromium.launch(
        process.env.PINMORI_CHROMIUM_PATH
            ? { executablePath: process.env.PINMORI_CHROMIUM_PATH }
            : { channel: 'chrome' },
    );
    await measure(browser, url, false);
    await measure(browser, url, true);
} finally {
    await browser?.close();
    server.close();
}
