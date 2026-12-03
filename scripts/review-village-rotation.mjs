// Explicit QA only; no game build or changes to production runtime.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import assert from 'node:assert/strict';

const ROOT = resolve('.');
const OUTPUT = resolve('qa-rotation-results');
const PIN = 'c864b689c0e9ee89470e842fff14b8660694ab21';
const SDK = resolve('.qa-gamekit');
const BACKEND = process.env.QA_BACKEND || 'swiftshader';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webp': 'image/webp' };
await mkdir(OUTPUT, { recursive: true });
const server = createServer(async (request, response) => {
    try {
        const path = resolve(ROOT, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
        if (!path.startsWith(ROOT + sep)) throw Error('outside root');
        const bytes = await readFile(path);
        response.writeHead(200, { 'Content-Type': MIME[extname(path)] || 'application/octet-stream' });
        response.end(bytes);
    } catch {
        if (!response.headersSent) response.writeHead(404);
        response.end();
    }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
let browser;
const errors = [];
try {
    browser = await chromium.launch({
        headless: true,
        args: BACKEND === 'hardware' ? ['--enable-gpu', '--use-gl=angle'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage({ viewport: { width: 1240, height: 960 }, deviceScaleFactor: 1 });
    page.on('pageerror', e => { errors.push(e.stack || e.message); console.log('PAGEERROR', e.message); });
    page.on('requestfailed', req => { console.log('REQUEST_FAILED', req.url(), req.failure()?.errorText); });
    page.on('console', msg => { if (msg.type() === 'error') console.log('BROWSER_ERROR', msg.text()); });
    // Preserve exact pinned CDN import URLs; fulfill their bytes from the immutable checkout.
    const prefix = 'https://cdn.jsdelivr.net/gh/byh-playground/bloom-gamekit@' + PIN + '/';
    await page.route(prefix + '**', async route => {
        const relative = new URL(route.request().url()).pathname.split('@' + PIN + '/')[1];
        const path = resolve(SDK, relative || '');
        assert(path.startsWith(SDK + sep));
        await route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', headers: { 'Access-Control-Allow-Origin': '*' }, path });
    });
    // Count genuine WebGL API calls rather than trusting only the SDK counters.
    await page.addInitScript(() => {
        window.__qaWebGLDraws = 0;
        for (const key of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
            const prototype = WebGL2RenderingContext.prototype;
            const original = prototype[key];
            if (typeof original !== 'function') continue;
            Object.defineProperty(prototype, key, {
                configurable: true, writable: true,
                value: function (...args) { window.__qaWebGLDraws++; return original.apply(this, args); },
            });
        }
    });
    await page.goto('http://127.0.0.1:' + server.address().port + '/experiments/village-rotation.html', { waitUntil: 'load', timeout: 60000 });
    try {
        await page.waitForFunction(() => !document.querySelector('#measure').disabled, null, { timeout: 60000 });
    } catch (error) {
        console.log('BOOT_RESULT', await page.locator('#result').innerText());
        throw error;
    }
    const info = await page.evaluate(() => {
        const gl = document.querySelector('#view').getContext('webgl2');
        if (!gl) throw Error('WebGL2 unavailable');
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        return {
            version: gl.getParameter(gl.VERSION),
            renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
            vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
            maxArrayTextureLayers: gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS),
        };
    });
    console.log('WEBGL_BACKEND', JSON.stringify(info));
    if (BACKEND === 'hardware') assert(!/swiftshader|llvmpipe|software|softpipe/i.test(info.renderer), 'Hardware mode resolved to software GPU');
    const captures = [];
    const samples = [];
    for (const count of [3, 30, 120, 360]) {
        for (const candidate of [false, true]) {
            for (const angle of (candidate ? [0,45,90,135,180,225,270,315] : [0])) {
                const sample = await page.evaluate(({count, candidate, angle}) => {
                    const canvas = document.querySelector('#view');
                    const gl = canvas.getContext('webgl2');
                    document.querySelector('#count').value = String(count);
                    document.querySelector('#candidate').checked = candidate;
                    document.querySelector('#heading').value = String(angle);
                    const before = window.__qaWebGLDraws;
                    document.querySelector('#heading').dispatchEvent(new Event('input'));
                    const result = JSON.parse(document.querySelector('#result').textContent);
                    const directDraws = window.__qaWebGLDraws - before;
                    const glError = gl.getError();
                    let image = null, uniqueColors = 0;
                    if (count === 3) {
                        const crop = document.createElement('canvas');
                        crop.width = 320; crop.height = 240;
                        const ctx = crop.getContext('2d');
                        // One village occupies the first cell of the two-column 1200x720 layout.
                        const centerX = canvas.width / 4;
                        const centerY = canvas.height * .60;
                        const left = centerX - 260;
                        const top = centerY - 250;
                        ctx.drawImage(canvas, left, top, 520, 390, 0, 0, 320, 240);
                        // Verify the foreground does not touch the crop boundary.
                        const full = document.createElement('canvas');
                        full.width = canvas.width; full.height = canvas.height;
                        const fullCtx = full.getContext('2d');
                        fullCtx.drawImage(canvas,0,0);
                        const data = fullCtx.getImageData(0,0,full.width,full.height).data;
                        const bg = data.slice(0,3);
                        let minX=full.width, minY=full.height, maxX=-1, maxY=-1;
                        for(let y=0;y<full.height;y++) for(let x=0;x<full.width;x++){
                            const i=(y*full.width+x)*4;
                            if(Math.abs(data[i]-bg[0])+Math.abs(data[i+1]-bg[1])+Math.abs(data[i+2]-bg[2])<12)continue;
                            minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
                        }
                        if(minX<left||minY<top||maxX>=left+520||maxY>=top+390) throw Error('Foreground clipped by review crop: '+[minX,minY,maxX,maxY]);
                        const pixels = ctx.getImageData(0,0,320,240).data;
                        const colors = new Set();
                        for (let i=0;i<pixels.length;i+=32) colors.add((pixels[i]<<16)|(pixels[i+1]<<8)|pixels[i+2]);
                        uniqueColors = colors.size;
                        image = crop.toDataURL('image/png');
                    }
                    return { count, candidate, angle, result, directDraws, glError, uniqueColors, image };
                }, {count,candidate,angle});
                assert.equal(sample.glError, 0, 'WebGL error');
                assert.equal(sample.directDraws, sample.result.frame.drawCalls, 'SDK vs actual WebGL API count');
                assert.equal(sample.result.frame.textureUploads, 0, 'frame texture upload');
                assert(sample.directDraws <= (count === 360 && candidate ? 2 : 1), 'unexpected batch split');
                if (sample.image) {
                    assert(sample.uniqueColors > 12, 'empty or invalid screenshot');
                    const name = (candidate ? 'faces-' : 'baseline-') + angle + '.png';
                    await writeFile(resolve(OUTPUT, name), Buffer.from(sample.image.split(',')[1], 'base64'));
                    captures.push({ label: candidate ? 'faces ' + angle + '°' : 'baseline 0°', image: sample.image });
                }
                delete sample.image;
                samples.push(sample);
            }
        }
    }
    // Artifact and small log contact sheet: actual WebGL canvas pixels, not an SVG reproduction.
    const jpeg = await page.evaluate(async captures => {
        const sheet=document.createElement('canvas'); sheet.width=960; sheet.height=765;
        const ctx=sheet.getContext('2d'); ctx.fillStyle='#172e30'; ctx.fillRect(0,0,960,765);
        for(let i=0;i<captures.length;i++){
            const img=new Image();img.src=captures[i].image;await img.decode();
            const x=i%3*320,y=Math.floor(i/3)*255;
            ctx.drawImage(img,x,y+15);
            ctx.fillStyle='#ffffff';ctx.font='12px sans-serif';ctx.fillText(captures[i].label,x+6,y+12);
        }
        return sheet.toDataURL('image/jpeg',.80).split(',')[1];
    }, captures);
    await writeFile(resolve(OUTPUT,'contact-sheet.jpg'), Buffer.from(jpeg,'base64'));
    for(let i=0;i<jpeg.length;i+=3000) console.log('QA_IMAGE_CHUNK', i/3000, jpeg.slice(i,i+3000));
    await page.locator('#measure').click();
    await page.waitForFunction(() => window.__pinmoriFaceProbe?.report?.length === 4, null, { timeout: 100000 });
    const report = await page.evaluate(() => window.__pinmoriFaceProbe);
    const summary = report.report.map(({count, baseline, rotated, noTextureUploads, stableResources})=>({
        count, baselineDraws: baseline.drawCalls.max, rotatedDraws: rotated.drawCalls.max,
        baselineVertices: baseline.vertices.max, rotatedVertices: rotated.vertices.max,
        baselineUploadedBytes: baseline.uploadedBytes.max, rotatedUploadedBytes: rotated.uploadedBytes.max,
        baselineCpuSubmitMedianMs: baseline.cpuSubmitMs.median, rotatedCpuSubmitMedianMs: rotated.cpuSubmitMs.median,
        noTextureUploads, stableResources,
    }));
    for(const row of summary) {
        assert(row.noTextureUploads && row.stableResources, 'runtime resource churn');
        assert(row.rotatedDraws <= (row.count === 360 ? 2 : 1), 'draw call regression');
    }
    assert.equal(report.gpuBytesBefore,report.gpuBytesAfter,'atlas GPU allocation increased');
    assert.equal(errors.length,0,errors.join('\n'));
    await writeFile(resolve(OUTPUT,'report.json'), JSON.stringify({info,backend:BACKEND,commit:process.env.GITHUB_SHA,samples,report},null,2));
    console.log('QA_RESULT', JSON.stringify({info,backend:BACKEND,commit:process.env.GITHUB_SHA,apiSamples:samples.length,atlas:samples[0].result.faceAtlas,summary,errors}));
} catch(error) {
    console.error('QA_FAILURE',error.stack || error);
    process.exitCode=1;
} finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
}
