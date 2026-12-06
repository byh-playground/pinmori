import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const ROOT = resolve('.');
const SDK = resolve('.qa-gamekit');
const PIN = '407e540364a838e6fb3e90c243124756b2443b51';
const OUTPUT = resolve('qa-village-region-results');
const MIME = { '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.webp':'image/webp','.webmanifest':'application/manifest+json' };
await mkdir(OUTPUT,{recursive:true});
const server=createServer(async(request,response)=>{
    try{
        const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
        const path=resolve(ROOT,pathname==='/'?'index.html':'.'+pathname);
        if(!path.startsWith(ROOT+sep)) throw Error('outside root');
        response.writeHead(200,{'Content-Type':MIME[extname(path)]||'application/octet-stream'});
        response.end(await readFile(path));
    }catch{if(!response.headersSent)response.writeHead(404);response.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/?save=memory';
let browser;
const results=[];
try{
    browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    const viewports = [{width:1680,height:949},{width:390,height:844},{width:740,height:360}];
    for(const viewport of viewports.filter(v=>!process.env.QA_VIEWPORT || process.env.QA_VIEWPORT === v.width+'x'+v.height)){
        const key=viewport.width+'x'+viewport.height;
        const context=await browser.newContext({viewport,serviceWorkers:'block',hasTouch:viewport.width<800,deviceScaleFactor:1});
        const page=await context.newPage();
        const errors=[];
        page.on('pageerror',e=>{errors.push(e.stack||e.message);console.log('PAGEERROR',e.message)});
        const prefix='https://cdn.jsdelivr.net/gh/byh-playground/bloom-gamekit@'+PIN+'/';
        await page.route(prefix+'**',async route=>{
            const name=new URL(route.request().url()).pathname.split('@'+PIN+'/')[1];
            const path=resolve(SDK,name||'');
            assert(path.startsWith(SDK+sep));
            await route.fulfill({status:200,contentType:'text/javascript; charset=utf-8',headers:{'Access-Control-Allow-Origin':'*'},path});
        });
        const main=await readFile(resolve(ROOT,'src/main.js'),'utf8');
        await page.route('**/src/main.js',route=>route.fulfill({
            status:200,contentType:'text/javascript; charset=utf-8',
            body:main+'\nwindow.__qaLoadCampaign = snapshot => { beginCampaign(restoreGame(snapshot)); settings.guideOff=true; navigate("play"); };',
        }));
        await page.goto(url,{waitUntil:'domcontentloaded',timeout:45000});
        await page.waitForFunction(()=>window.__pinVillage?.diagnostics().tick>=35||document.querySelector('#fatal')?.hidden===false,null,{timeout:45000});
        assert.equal(await page.locator('#fatal').isVisible(),false,'title startup');
        await page.locator('#start-button').click();
        await page.waitForFunction(()=>window.__pinVillage?.diagnostics().mode==='campaign'&&window.__pinVillage?.diagnostics().tick>=15,null,{timeout:30000});
        console.log(key,'startup passed');
        const prepared=await page.evaluate(async(extended)=>{
            const sim=await import('/src/sim.js');
            const board=await import('/src/board-runtime.js');
            const check=(condition,msg)=>{if(!condition)throw Error(msg)};
            const state=sim.createGame({mode:'campaign',seed:271828});
            state.resources.parts=100000;
            state.productionPaused=true;
            const capBefore=sim.getView(state).cap, hp=state.base.maxHp;
            sim.applyCommand(state,{type:'research',id:'expansion'});
            check(state.research.expansion&&state.base.stage===1&&sim.getVillageLevel(state.base)===1,'research changes grid');
            check(sim.getView(state).cap>capBefore&&state.base.maxHp===hp+1000,'research effects lost');
            const cap=sim.getView(state).cap, health=state.base.maxHp;
            const owned=state.buildings.map(b=>({id:b.id,level:b.level,invested:JSON.stringify(b.invested),w:b.w,h:b.h}));
            for(const [level,cols,rows,price] of [[1,8,5,100],[2,10,6,250]]){
                const plan=sim.getVillageExpansion(state);
                check(plan.ok&&plan.level===level&&plan.cost.parts===price,'expansion unavailable '+JSON.stringify(plan));
                const before=state.resources.parts;
                sim.applyCommand(state,{type:'expand-village',level});
                check(state.base.cols===cols&&state.base.rows===rows&&state.resources.parts===before-price,'grid or debit');
                sim.applyCommand(state,{type:'expand-village',level});
                check(state.base.cols===cols&&state.resources.parts===before-price,'stale command spent');
            }
            check(state.base.stage===1&&sim.getView(state).cap===cap&&state.base.maxHp===health,'grid altered tech');
            for(const old of owned){
                const now=state.buildings.find(b=>b.id===old.id);
                check(now&&now.level===old.level&&now.w===old.w&&now.h===old.h&&JSON.stringify(now.invested)===old.invested,'existing facility changed');
            }
            const fill=()=>{
                for(let row=0;row<state.base.rows;row++)for(let col=0;col<state.base.cols;col++){
                    if(!sim.getBuildPreview(state,'rapidTurret',col,row).ok)continue;
                    sim.applyCommand(state,{type:'build',buildingType:'rapidTurret',col,row});
                    const b=state.buildings.at(-1);b.progress=1;b.buildRemaining=0;
                }
            };
            fill();
            const oldGrid=sim.getVillageExpansion(state);
            check(oldGrid.used===60&&oldGrid.level===3&&oldGrid.cost.parts===450,'full 60 cell fixture');
            const first=state.buildings.find(b=>b.type==='rapidTurret');
            sim.applyCommand(state,{type:'upgrade-facilities',buildingId:first.id,targets:[{id:first.id,level:1}]});
            const preserved=JSON.stringify(first.invested);
            state.resources.parts=449;
            sim.applyCommand(state,{type:'expand-village',level:3});
            check(sim.getVillageLevel(state.base)===3&&state.resources.parts===449,'unaffordable expansion');
            state.resources.parts=50000;
            const fixture=sim.snapshotGame(state);
            const restored=sim.restoreGame(fixture);
            check(sim.getVillageLevel(restored.base)===3&&restored.buildings.find(b=>b.id===first.id).level===2,'old size/level restore');
            const target=sim.getRegionalStronghold(restored);
            check(target&&!target.cleared&&target.name===sim.getRegionStrongholdName(0),'initial target');
            const names=Array.from({length:6},(_,i)=>sim.getRegionStrongholdName(i));
            check(names.every(Boolean)&&new Set(names).size===6,'six unique target names');
            if(!extended)return {fixture,target,names};
            // Exercise more than 60 actual occupied cells, preserved levels and enlarged save.
            sim.applyCommand(state,{type:'expand-village',level:3});
            check(sim.getVillageLevel(state.base)===4&&state.base.cols===12&&state.base.rows===7,'Lv4 grid');
            check(state.buildings.find(b=>b.id===first.id).level===2&&JSON.stringify(state.buildings.find(b=>b.id===first.id).invested)===preserved,'facility investment');
            fill();
            check(state.buildings.length>60&&sim.getVillageExpansion(state).used===84,'expanded occupancy');
            const large=sim.restoreGame(sim.snapshotGame(state));
            check(large.buildings.length===state.buildings.length&&sim.getVillageLevel(large.base)===4,'large save roundtrip');
            const before={x:large.base.x,y:large.base.y};
            large.base.x=1;large.base.y=1;
            check(sim.getVillageExpansion(large).code==='space','blocked expansion');
            const blockedParts=large.resources.parts;
            sim.applyCommand(large,{type:'expand-village',level:4});
            check(sim.getVillageLevel(large.base)===4&&large.resources.parts===blockedParts,'blocked purchase');
            Object.assign(large.base,before);
            sim.applyCommand(large,{type:'expand-village',level:4});
            check(sim.getVillageLevel(large.base)===5&&large.base.cols===14&&large.base.rows===8,'Lv5 expansion');
            sim.applyCommand(large,{type:'move',x:before.x+250,y:before.y});
            for(let n=0;n<15;n++)sim.stepGame(large,[]);
            check(Math.hypot(large.base.x-before.x,large.base.y-before.y)>1,'larger deck did not move');
            // Isolate portal entry position, then use the real portal command and simulation ticks.
            const portal=sim.getWorldPortals(large).find(p=>p.to===1);
            check(portal,'memory portal missing');
            const dx=portal.x-large.base.x,dy=portal.y-large.base.y;
            for(const u of large.units)if(u.villageId===0){u.x+=dx;u.y+=dy;u.homeX=u.x;u.homeY=u.y;u.targetId=null;u.nodeId=null;}
            Object.assign(large.base,{x:portal.x,y:portal.y,target:null,route:null,moving:false});
            large.order={type:'follow',x:portal.x,y:portal.y,targetId:null};
            sim.applyCommand(large,{type:'portal',to:1});
            for(let n=0;n<100&&sim.getCampaignBoard(large)!==1;n++)sim.stepGame(large,[]);
            check(sim.getCampaignBoard(large)===1&&sim.getVillageLevel(large.base)===5,'expanded portal travel');
            const memory=sim.getRegionalStronghold(large);
            check(memory.name===names[1]&&!memory.cleared,'memory target');
            // Test the real death/clear transition, using a position and HP fixture.
            Object.assign(large.base,{x:memory.x-500,y:memory.y,target:null,route:null,moving:false});
            large.order={type:'follow',x:large.base.x,y:large.base.y,targetId:null};
            board.activateNeighborhood(large);
            const enemy=large.villages.find(v=>v.id===memory.id);
            check(enemy,'target not active');
            enemy.base.hp=0;
            sim.stepGame(large,[]);
            check(large.clearedRegions.includes(1)&&sim.getRegionalStronghold(large).cleared,'stronghold defeat');
            const memoryResearch=sim.canResearch(large,'megacity');
            return {fixture,target,names,extended:{largeFacilities:state.buildings.length,moved:true,portal:sim.getCampaignBoard(large),cleared:true,researchGate:memoryResearch.code}};
        },viewport.width===1680);
        console.log(key,'SIM',JSON.stringify({target:prepared.target,names:prepared.names,extended:prepared.extended}));
        await page.evaluate(fixture=>window.__qaLoadCampaign(fixture),prepared.fixture);
        await page.waitForFunction(()=>window.__pinVillage?.snapshot()?.openWorld?.boards?.[0]?.villages?.find(v=>v.id===0)?.base.cols===10);
        await page.locator('#growth-button').click();
        await page.locator('[data-tab="build"]').click();
        await page.locator('#village-expansion').waitFor({state:'visible'});
        const pause=page.locator('#sheet-pause');
        if(await pause.isVisible())await pause.click();else if(await page.locator('#pause-button').isVisible())await page.locator('#pause-button').click();
        assert.match(await page.locator('#village-grid-level').innerText(),/Lv\.3/);
        assert.match(await page.locator('#village-grid-usage').innerText(),/60\/60/);
        assert.match(await page.locator('#village-expand-cost').innerText(),/450/);
        const button=page.locator('#village-expand');
        const rect=await button.boundingBox();
        assert(rect&&rect.y>=0&&rect.y+rect.height<=viewport.height+1,'expand button offscreen');
        await page.screenshot({path:OUTPUT+'/'+key+'-full.png'});
        await button.click();
        await page.waitForFunction(()=>document.querySelector('#village-grid-level').textContent.includes('Lv.4'));
        assert.match(await page.locator('#village-grid-usage').innerText(),/60\/84/);
        // Lv4 → Lv5 is 700 parts.
        assert.match(await page.locator('#village-expand-cost').innerText(),/700/);
        await page.screenshot({path:OUTPUT+'/'+key+'-expanded.png'});
        await page.locator('#facility-mode-upgrade').click();
        assert.equal(await page.locator('#village-expansion').isVisible(),false);
        assert.equal(await page.locator('#facility-group-purchase').isVisible(),true);
        await page.locator('#close-growth').click();
        const compass=page.locator('#stronghold-direction');
        await compass.waitFor({state:'visible'});
        const hitRegions = await page.evaluate(() => ['focus-button','map-direction','stronghold-direction','minimap-toggle'].map(id=>{
            const el=document.getElementById(id), box=el.getBoundingClientRect();
            const hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
            return {id,visible:box.width>=44&&box.height>=44,clickable:el===hit||el.contains(hit),rect:{x:box.x,y:box.y,width:box.width,height:box.height}};
        }));
        console.log(key,'HUD hit regions',JSON.stringify(hitRegions));
        assert(hitRegions.every(r=>r.visible&&r.clickable),'HUD buttons overlap or are too small');
        const marker=page.locator('#minimap [data-map-stronghold]');
        await page.waitForFunction(()=>document.querySelector('#minimap [data-map-stronghold]')?.getAttribute('visibility')==='visible');
        assert.equal(await marker.getAttribute('data-offscreen'),'true');
        await page.screenshot({path:OUTPUT+'/'+key+'-compact-map.png'});
        await compass.click({timeout:10000});
        await page.locator('#map-stronghold').waitFor({state:'visible'});
        assert.match(await page.locator('#map-stronghold-name').innerText(),/새싹 관문 마을/);
        await page.waitForFunction(()=>document.querySelector('#minimap [data-map-stronghold]')?.getAttribute('data-offscreen')==='false');
        await page.screenshot({path:OUTPUT+'/'+key+'-goal-map.png'});
        const closeHit = await page.evaluate(() => {
            const el = document.getElementById('map-close');
            const box = el.getBoundingClientRect();
            const hit = document.elementFromPoint(box.x + box.width/2, box.y + box.height/2);
            return {clickable: el === hit || el.contains(hit), x: box.x, y: box.y, width: box.width, height: box.height};
        });
        console.log(key, 'MAP CLOSE HIT', JSON.stringify(closeHit));
        assert(closeHit.clickable && closeHit.width >= 44 && closeHit.height >= 44, 'Map close target is covered');
        await page.locator('#map-close').click({timeout: 10000});
        assert(await compass.isVisible(), 'Compass did not return after closing map');
        if(viewport.width===1680){
            await page.locator('#growth-button').click();
            await page.locator('[data-tab="tech"]').click();
            await page.locator('#tech-root .tt-node[data-id="megacity"]').click();
            await page.locator('#tech-stronghold-guide').waitFor({state:'visible'});
            assert.match(await page.locator('#tech-gates').innerText(),/메모리 관문 마을 코어 파괴/);
            await page.screenshot({path:OUTPUT+'/'+key+'-research-gate.png'});
            await page.locator('#tech-stronghold-guide').click();
            await page.locator('#map-scout-goal').waitFor({state:'visible'});
            assert.match(await page.locator('#map-scout-goal').innerText(),/메모리 정원/);
            await page.screenshot({path:OUTPUT+'/'+key+'-research-route.png'});
        }
        assert.deepEqual(errors,[],'browser errors');
        results.push({viewport:key,grid:'10x6 → 12x7',cost:450,target:prepared.target.name,extended:prepared.extended});
        console.log(key,'PASS',JSON.stringify(results.at(-1)));
        await context.close();
    }
    await writeFile(OUTPUT+'/result.json',JSON.stringify({status:'PASS',seed:271828,gamekit:PIN,results},null,2));
}catch(error){await writeFile(OUTPUT+'/result.json',JSON.stringify({status:'FAIL',error:String(error.stack||error),results},null,2));throw error;}
finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
