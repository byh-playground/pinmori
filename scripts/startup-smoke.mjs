import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const mime = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.webmanifest': 'application/manifest+json',
    '.webp': 'image/webp',
};

function serveGame() {
    return createServer(async (request, response) => {
        try {
            const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
            const entry = resolve(root, path === '/' ? 'index.html' : '.' + path);
            const name = relative(root, entry);
            const gameFile = name === 'index.html' || name === 'manifest.webmanifest' ||
                ['src', 'assets', 'pwa'].some((directory) => name.startsWith(directory + sep));
            if (isAbsolute(name) || !gameFile) {
                response.writeHead(404).end();
                return;
            }
            const bytes = await readFile(entry);
            response.writeHead(200, { 'Content-Type': mime[extname(entry)] ?? 'application/octet-stream' });
            response.end(bytes);
        } catch {
            response.writeHead(404).end();
        }
    });
}

async function waitForStage(page, mode, minimumTick) {
    await page.waitForFunction(({ mode, minimumTick }) => {
        const state = window.__pinVillage?.diagnostics();
        return document.querySelector('#fatal')?.hidden === false ||
            (state?.mode === mode && state.tick >= minimumTick);
    }, { mode, minimumTick }, { timeout: 45_000 });

    const fatal = page.locator('#fatal');
    if (await fatal.isVisible()) {
        throw new Error(`${mode}: ${await page.locator('#fatal-message').textContent()}`);
    }
}

async function checkViewport(browser, url, viewport, mobile) {
    const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
    try {
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        const response = await page.goto(url.href, { waitUntil: 'domcontentloaded' });
        assert(response?.ok(), `Failed to open ${url.href}`);

        // The normal title battle has to render through its first special attacks.
        // Merely waiting for the ready flag misses failures in later animation frames.
        await waitForStage(page, 'showcase', 35);
        await page.locator('#start-button').click();
        await waitForStage(page, 'campaign', 15);
        assert.deepEqual(errors, [], 'Uncaught browser errors');
        console.log(`${viewport.width}×${viewport.height}: title battle and new campaign passed`);
    } finally {
        await context.close();
    }
}

const args = process.argv.slice(2);
if (args[0] === '--url') args.shift();
if (args.length > 1) throw new Error('Usage: node scripts/startup-smoke.mjs [url]');
let server;
let browser;
try {
    let target = args[0];
    if (!target) {
        server = serveGame();
        await new Promise((resolve, reject) => {
            server.once('error', reject);
            server.listen(0, '127.0.0.1', resolve);
        });
        target = `http://127.0.0.1:${server.address().port}/`;
    }
    const url = new URL(target);
    assert(['http:', 'https:'].includes(url.protocol), 'Expected an HTTP(S) URL');
    url.search = '?save=memory';
    url.hash = '';
    browser = await chromium.launch({
        executablePath: process.env.PINMORI_CHROMIUM_PATH,
        args: ['--enable-unsafe-swiftshader'],
    });
    await checkViewport(browser, url, { width: 390, height: 844 }, true);
    await checkViewport(browser, url, { width: 1280, height: 800 }, false);
} finally {
    await browser?.close();
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
}
