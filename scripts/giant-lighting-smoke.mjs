import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { serveGame } from './lib/serve-game.mjs';

const html = await readFile('index.html', 'utf8');
const map = html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1];
const prefix = new URL('.', JSON.parse(map).imports['@gamekit/rendering']).href;
const sdk = process.env.PINMORI_GAMEKIT_DIR ?? '.qa-gamekit';
const server = serveGame();
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: process.env.PINMORI_CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'] });
try {
    const p = await browser.newPage();
    const origin = 'http://127.0.0.1:' + server.address().port;
    await p.route(prefix + '**', async route => {
        const file = new URL(route.request().url()).pathname.split('/').pop();
        await route.fulfill({body:await readFile(resolve(sdk,file)),contentType:'text/javascript',
            headers:{'access-control-allow-origin':'*'}});
    });
    await p.route(origin + '/', route => route.fulfill({
        contentType:'text/html', body:'<script type="importmap">'+map+'</script><canvas></canvas>',
    }));
    await p.goto(origin + '/');
    const report = await p.evaluate(async () => {
        const { WebGLDevice } = await import('@gamekit/rendering');
        const { createArt, ART_ATLAS } = await import('@game/art');
        const device = new WebGLDevice(document.querySelector('canvas'), {
            textureAtlas: ART_ATLAS, retainImagePixels: true,
        });
        const { giantLighting: light } = await createArt(device);
        const gl = device.gl;
        const poses = [...light.poses.keys()];
        const sample = (key, flip, direction, all = false) => {
            device.beginFrame({width:300,height:150});
            light.drawOptions.lights[0].direction[0] = direction;
            if (all) for(const name of poses) for(const face of [false,true]) light.queue(name,face);
            const frame = light.queue(key,flip);
            light.draw(0,true);
            const [x,y,w,h] = frame.source;
            const pixels = new Uint8Array(w*h*4);
            device.bindRenderTarget(light.layer);
            gl.readPixels(frame.region.x+x,frame.region.y+y,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
            device.unbindRenderTarget(light.layer);
            device.endFrame();
            return pixels;
        };
        const left = sample('12:0',false,-.9,true);
        const alone = sample('12:0',false,-.9);
        const right = sample('12:0',false,.9);
        let opaque=0, relit=0, maskChanged=0;
        for(let i=0;i<left.length;i+=4){
            if(left[i+3]!==right[i+3]) maskChanged++;
            if(left[i+3]<240) continue;
            opaque++;
            if(Math.abs(left[i]-right[i])+Math.abs(left[i+1]-right[i+1])+Math.abs(left[i+2]-right[i+2])>15) relit++;
        }
        return { poses:poses.length, opaque, relit, maskChanged,
            sameBatch:left.every((value,i)=>value===alone[i]), error:gl.getError() };
    });
    console.log(report);
    assert.equal(report.poses,160);
    assert.equal(report.error,0);
    assert(report.sameBatch);
    assert.equal(report.maskChanged,0);
    assert(report.opaque>1000 && report.relit>report.opaque*.2);
} finally {
    await browser.close();
    server.close();
}
