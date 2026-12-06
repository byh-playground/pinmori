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
            body:main+'\nwindow.__qaLoadCampaign = snapshot => { beginCampaign(restoreGame(snapshot)); navigate("play"); };'+
                '\nwindow.__qaCellPoint = (col,row) => { const frame=renderer.deckPickFrame; const drawn=frame.source===state; const base=drawn?frame:state.base; const p=getBuildingPosition(base,{col,row,w:1,h:1}); const view=drawn?renderer.deckPickView:renderer.viewport; const point=view.worldToScreenInto(p.x,p.y,drawn?frame.deckZ:renderer.getDeckHeight(state)+0.2,{}); return {...point, hit:renderer.screenToBuildCell(point.x,point.y,state), onWorld:document.elementFromPoint(point.x,point.y)===document.getElementById("world")}; };',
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
                        for(const b of group)
                            sim.applyCommand(state,{type:'upgrade-facilities',buildingId:b.id,targets:[{id:b.id,level:from}]});
                    offset+=counts[level-1];
                }
                const groups=sim.getFacilityUpgradeGroups(state,'rapidTurret').groups;
                if (JSON.stringify(groups.map(g=>g.count))!==JSON.stringify(counts)) throw Error('fixture levels');
                state.resources.parts=parts;
                const plan=sim.getFacilityUpgradePlan(state,{buildingType:'rapidTurret',level:1});
                if(plan.requiredCost.parts!==400 || plan.eligibleCount!==4 || plan.count!==(parts<400?0:4)) throw Error('atomic plan');
                const original=JSON.stringify(state.buildings.map(b=>[b.id,b.level]));
                const balance=state.resources.parts;
                const ids=built.slice(0,4).map(b=>({id:b.id,level:1}));
                sim.applyCommand(state,{type:'upgrade-facilities',buildingType:'rapidTurret',level:1,targets:ids.slice(0,1)});
                if(JSON.stringify(state.buildings.map(b=>[b.id,b.level]))!==original || state.resources.parts!==balance) throw Error('partial command accepted');
                if(parts<400) {
                    sim.applyCommand(state,{type:'upgrade-facilities',buildingType:'rapidTurret',level:1,targets:ids});
                    if(JSON.stringify(state.buildings.map(b=>[b.id,b.level]))!==original || state.resources.parts!==balance) throw Error('unaffordable batch accepted');
                }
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
            await page.locator('#facility-mode-build').waitFor({state:'visible'});
            assert.equal(await page.locator('.facility-mode button').count(),3,'three sibling actions');
            assert.equal(await page.locator('#facility-inspect').count(),0,'nested manage entry');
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
        assert.equal(await page.locator('.facility-upgrade-actions button').count(),1,'single batch action');
        assert.equal(await page.locator('#facility-all-purchase').count(),0);
        assert.match(await page.locator('#facility-group-cost').innerText(),/400/);
        const buy=page.locator('#facility-group-purchase');
        const first=await buy.boundingBox();
        const panel=await page.locator('#growth-panel').boundingBox();
        assert(first&&panel&&first.y+first.height<=viewport.height+1,'initial purchase offscreen');
        if(viewport.width===1680) assert(panel.height<400,'desktop panel unnecessarily tall');
        console.log(key,'COMPACT',JSON.stringify(panel),JSON.stringify(first));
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
        // Verify the actual sibling mode transition and direct world selection on desktop.
        if(viewport.width===1680) {
            await page.locator('#facility-mode-manage').click();
            await page.locator('#build-placement').waitFor({state:'visible'});
            assert(await page.locator('#facility-mode-build').isVisible());
            assert(await page.locator('#facility-mode-upgrade').isVisible());
            assert.equal(await page.locator('#facility-mode-manage').getAttribute('aria-pressed'),'true');
            assert.equal(await page.locator('#facility-purchase').isVisible(),false,'manage must not preselect');
            assert.equal(await page.locator('#building-options').isVisible(),false);
            await page.screenshot({path:OUTPUT+'/'+key+'-manage-empty.png'});
            const facility=await page.evaluate(()=>window.__pinVillage.snapshot().openWorld.boards[0].villages.find(v=>v.id===0).buildings.find(b=>b.type==='rapidTurret'));
            await page.waitForFunction(({col,row})=>{const p=window.__qaCellPoint(col,row);return p.onWorld&&p.hit.inBounds&&p.hit.col===col&&p.hit.row===row;},facility,{timeout:10000});
            const point=await page.evaluate(({col,row})=>window.__qaCellPoint(col,row),facility);
            await page.mouse.click(point.x,point.y);
            await page.locator('#facility-purchase').waitFor({state:'visible'});
            assert.match(await page.locator('#build-selection').innerText(),/Lv.7/);
            await page.screenshot({path:OUTPUT+'/'+key+'-manage-selected.png'});
            await page.locator('#facility-purchase').click();
            await page.waitForFunction(id=>window.__pinVillage.snapshot().openWorld.boards[0].villages.find(v=>v.id===0).buildings.find(b=>b.id===id)?.level===8,facility.id);
            await page.locator('#facility-manage-selection').click();
            assert.equal(await page.locator('#facility-purchase').isVisible(),false);
            await page.locator('#facility-mode-upgrade').click();
            await page.locator('#building-options button[data-building="rapidTurret"]').click();
            await check([[7,19],[8,1]],7);
            await page.locator('#facility-mode-build').click();
            await page.locator('#facility-place').waitFor({state:'visible'});
            assert.equal(await page.locator('#facility-upgrade-panel').isVisible(),false);
            await page.locator('#facility-place').click();
            await page.locator('#build-placement').waitFor({state:'visible'});
            assert.match(page.url(),/stage=place/);
            assert.equal(await page.locator('#facility-mode-build').getAttribute('aria-pressed'),'true');
            const free=await page.evaluate(async()=>{const sim=await import('/src/sim.js');const snapshot=window.__pinVillage.snapshot();const state=sim.restoreGame(snapshot);for(let row=0;row<state.base.rows;row++)for(let col=0;col<state.base.cols;col++)if(sim.getBuildPreview(state,'rapidTurret',col,row).ok)return {col,row};return null;});
            assert(free,'empty build cell');
            await page.waitForFunction(({col,row})=>{const p=window.__qaCellPoint(col,row);return p.onWorld&&p.hit.inBounds&&p.hit.col===col&&p.hit.row===row;},free,{timeout:10000});
            const fp=await page.evaluate(({col,row})=>window.__qaCellPoint(col,row),free);
            await page.mouse.click(fp.x,fp.y);
            await page.waitForFunction(({col,row})=>window.__pinVillage.snapshot().openWorld.boards[0].villages.find(v=>v.id===0).buildings.some(b=>b.col===col&&b.row===row&&b.type==='rapidTurret'),free);
            await page.locator('#facility-mode-build').click();
            await page.locator('#facility-place').waitFor({state:'visible'});
            await page.screenshot({path:OUTPUT+'/'+key+'-build.png'});
            results.push({viewport:key,stage:'sibling mode navigation / direct facility select and individual upgrade / actual placement'});
        }
        // Insufficient budget: cost visible, zero upgrades and unchanged parts.
        if(viewport.width===390) {
            await loadFixture(150);
            await check([[1,4],[2,3],[3,5],[4,2],[5,6]],1);
            assert.match(await page.locator('#facility-group-action').innerText(),/4개/);
            assert.match(await page.locator('#facility-group-cost').innerText(),/400/);
            assert.equal(await buy.isDisabled(),true);
            const before=await page.locator('#parts').innerText();
            await page.screenshot({path:OUTPUT+'/'+key+'-short.png'});
            await page.evaluate(()=>document.getElementById('facility-group-purchase').click());
            await check([[1,4],[2,3],[3,5],[4,2],[5,6]],1);
            assert.equal(await page.locator('#parts').innerText(),before);
            results.push({viewport:key,stage:'atomic insufficient parts and cost',groups:await groups(),price:await page.locator('#facility-group-cost').innerText()});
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
