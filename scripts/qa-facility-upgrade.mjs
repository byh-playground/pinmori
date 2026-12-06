import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const ROOT = resolve('.');
const SDK = resolve('.qa-gamekit');
const PIN = '407e540364a838e6fb3e90c243124756b2443b51';
const OUTPUT = resolve('qa-facility-results');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };
await mkdir(OUTPUT, { recursive: true });
const server = createServer(async (request, response) => {
    try {
        const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
        const path = resolve(ROOT, pathname === '/' ? 'index.html' : '.' + pathname);
        if (!path.startsWith(ROOT + sep)) throw Error('outside root');
        response.writeHead(200, { 'Content-Type': MIME[extname(path)] || 'application/octet-stream' });
        response.end(await readFile(path));
    } catch {
        if (!response.headersSent) response.writeHead(404);
        response.end();
    }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = 'http://127.0.0.1:' + server.address().port + '/?save=memory';
let browser;
const results = [];
try {
    browser = await chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    for (const viewport of [{width:1680,height:949},{width:390,height:844},{width:740,height:360}]) {
        const key = viewport.width + 'x' + viewport.height;
        const context = await browser.newContext({ viewport, serviceWorkers:'block', hasTouch: viewport.width < 800, deviceScaleFactor: 1 });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => { errors.push(error.stack || error.message); console.log('PAGEERROR',error.message); });
        const prefix = 'https://cdn.jsdelivr.net/gh/byh-playground/bloom-gamekit@' + PIN + '/';
        await page.route(prefix + '**', async route => {
            const relative = new URL(route.request().url()).pathname.split('@' + PIN + '/')[1];
            const path = resolve(SDK, relative || '');
            assert(path.startsWith(SDK + sep));
            await route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', headers: { 'Access-Control-Allow-Origin': '*' }, path });
        });
        // Temporary QA-only fixture hook. No change to the candidate runtime or actual UI commands.
        const main = await readFile(resolve(ROOT,'src/main.js'),'utf8');
        await page.route('**/src/main.js', route => route.fulfill({
            status:200,contentType:'text/javascript; charset=utf-8',
            body:main+'\nwindow.__qaLoadCampaign = snapshot => { beginCampaign(restoreGame(snapshot)); navigate("play"); };',
        }));
        await page.goto(url,{waitUntil:'domcontentloaded',timeout:45000});
        await page.waitForFunction(() => window.__pinVillage?.diagnostics().tick >= 35 || document.querySelector('#fatal')?.hidden === false, null, {timeout:45000});
        assert.equal(await page.locator('#fatal').isVisible(), false, 'title startup');
        await page.locator('#start-button').click();
        await page.waitForFunction(() => window.__pinVillage?.diagnostics().mode === 'campaign' && window.__pinVillage?.diagnostics().tick >= 15, null, {timeout:30000});
        // Seed a representative endgame facility mix using the actual game API, then import via the normal save input.
        async function loadFixture(parts) {
            const json = await page.evaluate(async (parts) => {
                const sim = await import('/src/sim.js');
                const state = sim.createGame({mode:'campaign',seed:271828});
                state.resources.parts = 100000;
                state.productionPaused = true;
                sim.applyCommand(state, {type:'research',id:'expansion'});
                const built = [];
                for(let row=0;row<state.base.rows && built.length<20;row++) {
                    for(let col=0;col<state.base.cols && built.length<20;col++) {
                        if (!sim.getBuildPreview(state,'rapidTurret',col,row).ok) continue;
                        sim.applyCommand(state,{type:'build',buildingType:'rapidTurret',col,row});
                        const building = state.buildings.at(-1);
                        // Set only the construction fixture at its completed boundary.
                        building.progress=1; building.buildRemaining=0;
                        built.push(building);
                    }
                }
                if (built.length!==20) throw Error('fixture grid');
                const counts=[4,3,5,2,6];
                let offset=0;
                for(let level=1;level<=counts.length;level++) {
                    const group=built.slice(offset,offset+counts[level-1]);
                    for(let from=1;from<level;from++)
                        sim.applyCommand(state,{type:'upgrade-facilities',targets:group.map(b=>({id:b.id,level:from}))});
                    offset+=counts[level-1];
                }
                const groups=sim.getFacilityUpgradeGroups(state,'rapidTurret').groups;
                if (JSON.stringify(groups.map(g=>g.count))!==JSON.stringify(counts)) throw Error('fixture levels');
                state.resources.parts=parts;
                const snapshot=sim.snapshotGame(state);
                const restored=sim.restoreGame(snapshot);
                if(JSON.stringify(sim.getFacilityUpgradeGroups(restored,'rapidTurret').groups)!==JSON.stringify(groups)) throw Error('save roundtrip');
                return JSON.stringify({game:'pin-village',version:1,campaign:snapshot});
            },parts);
            console.log('fixture bytes', Buffer.byteLength(json));
            // restoreGame roundtrip was verified above; do not conflate file picker limits with upgrade UX.
            await page.evaluate(json => window.__qaLoadCampaign(JSON.parse(json).campaign),json);
            await page.waitForFunction(() => window.__pinVillage?.snapshot()?.openWorld?.boards?.[0]?.villages?.find(v=>v.id===0)?.buildings?.filter(b=>b.type==='rapidTurret').length===20);
            await page.locator('#growth-button').click();
            await page.locator('[data-tab="build"]').click();
            await page.locator('#facility-mode-upgrade').click();
            await page.locator('#facility-upgrade-panel').waitFor({state:'visible'});
            await page.locator('#building-options button[data-building="rapidTurret"]').click();
            await page.locator('#facility-upgrade-panel').waitFor({state:'visible'});
            assert.match(page.url(), /mode=upgrade/);
            // Pause while managing to isolate actual resource consumption from field collection.
            const pause=page.locator('#sheet-pause');
            if(await pause.isVisible()) await pause.click();
            else if(await page.locator('#pause-button').isVisible()) await page.locator('#pause-button').click();
        }
        const groups = () => page.evaluate(() => [...document.querySelectorAll('#facility-level-bar button')].map(b=>({level:Number(b.dataset.level),count:Number(b.querySelector('span').textContent.replace(/\D/g,'')),selected:b.getAttribute('aria-pressed')==='true'})));
        const check = async (expected, selected) => {
            await page.waitForFunction(({expected,selected}) => {
                const groups=[...document.querySelectorAll('#facility-level-bar button')];
                const actual=groups.map(b=>[Number(b.dataset.level),Number(b.querySelector('span').textContent.replace(/\D/g,''))]);
                return JSON.stringify(actual)===JSON.stringify(expected) && Number(groups.find(b=>b.getAttribute('aria-pressed')==='true')?.dataset.level)===selected;
            },{expected,selected},{timeout:10000});
        };
        console.log(key,'fixture load');
        await loadFixture(100000);
        console.log(key,'fixture ready');
        await check([[1,4],[2,3],[3,5],[4,2],[5,6]],1);
        console.log(key,'initial histogram ready');
        const track = page.locator('#facility-level-bar');
        assert(await track.isVisible(), 'mixed track hidden');
        const geometry = await track.evaluate(el => {
            const boxes=[...el.querySelectorAll('button')].map(b=>b.getBoundingClientRect());
            const style=getComputedStyle(el);
            return {gap:style.columnGap,radius:style.borderRadius,adjacent:boxes.slice(1).every((b,i)=>Math.abs(b.x-boxes[i].right)<1),sameRow:boxes.every(b=>b.y===boxes[0].y),hasRange:!!el.querySelector('input[type=range]'),widths:boxes.map(b=>b.width)};
        });
        assert.equal(geometry.gap,'0px');
        assert.equal(geometry.radius,'999px');
        assert(geometry.adjacent && geometry.sameRow && !geometry.hasRange, 'not a continuous click-only track');
        console.log(key,'TRACK',JSON.stringify(geometry));
        const buy=page.locator('#facility-group-purchase');
        const first=await buy.boundingBox();
        await page.screenshot({path:OUTPUT+'/'+key+'-before.png'});
        await buy.click();
        await check([[2,7],[3,5],[4,2],[5,6]],2);
        await buy.click();
        await check([[3,12],[4,2],[5,6]],3);
        const after=await buy.boundingBox();
        assert(first&&after&&Math.abs(first.y-after.y)<=1,'purchase button Y changed');
        assert(after.y>=0 && after.y+after.height<=viewport.height,'purchase button outside viewport');
        await page.screenshot({path:OUTPUT+'/'+key+'-after.png'});
        await page.locator('#facility-level-bar button[data-level="5"]').click();
        await check([[3,12],[4,2],[5,6]],5);
        await buy.click();
        await check([[3,12],[4,2],[6,6]],3);
        assert.deepEqual(errors,[], 'browser errors');
        results.push({viewport:key,stage:'mixed groups / direct selection / continuous track',first,after,geometry,groups:await groups()});
        // Merge all existing levels until a single level group remains. No fixture route or artificial click.
        await buy.click();
        await check([[4,14],[6,6]],4);
        await buy.click();
        await check([[5,14],[6,6]],5);
        await buy.click();
        await check([[6,20]],6);
        assert(await track.isVisible(), 'single level track hidden');
        const single = await track.evaluate(el=>({width:el.clientWidth,buttonWidth:el.querySelector('button').getBoundingClientRect().width,text:el.innerText,selected:el.querySelector('button').getAttribute('aria-pressed')}));
        assert(Math.abs(single.width-single.buttonWidth)<2 && single.selected==='true','single group must fill track');
        await page.screenshot({path:OUTPUT+'/'+key+'-single.png'});
        await buy.click();
        await check([[7,20]],7);
        assert(await track.isVisible(), 'selector disappeared after uniform upgrade');
        const singleAfter=await buy.boundingBox();
        assert(Math.abs(singleAfter.y-first.y)<=1, 'uniform purchase button moved');
        results.push({viewport:key,stage:'single level always visible / uniform upgrade',single,singleAfter,groups:await groups()});
        console.log(key,'SINGLE',JSON.stringify(single),JSON.stringify(await groups()));
        // At mobile size verify insufficient resources and remaining-lowest selection.
        if(viewport.width===390) {
            await loadFixture(150);
            await check([[1,4],[2,3],[3,5],[4,2],[5,6]],1);
            assert.match(await page.locator('#facility-group-action').innerText(),/1/);
            await buy.click();
            await check([[1,3],[2,4],[3,5],[4,2],[5,6]],1);
            assert.equal(await buy.isDisabled(),true);
            await page.screenshot({path:OUTPUT+'/'+key+'-partial.png'});
            results.push({viewport:key,stage:'partial and insufficient parts',groups:await groups()});
        }
        console.log(key,'PASS',JSON.stringify(results.at(-1)));
        await context.close();
    }
    await writeFile(OUTPUT+'/result.json',JSON.stringify({status:'PASS',seed:271828,gamekit:PIN,results},null,2));
} catch(error) {
    await writeFile(OUTPUT+'/result.json',JSON.stringify({status:'FAIL',error:String(error.stack||error),results},null,2));
    throw error;
} finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
}
