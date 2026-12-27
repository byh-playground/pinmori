import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { startMultiplayerRelay } from '../server/multiplayer-relay.mjs';

const root=resolve(import.meta.dirname,'..');
const sdk=process.env.PINMORI_GAMEKIT_DIR||resolve(root,'.qa-gamekit');
const relay=await startMultiplayerRelay({port:0,sdkDir:sdk,seed:271828});
const address='127.0.0.1:'+relay.server.address().port;
const { imports } = JSON.parse((await readFile(resolve(root, 'index.html'), 'utf8'))
    .match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
const gameKitPrefix = new URL('.', imports['@gamekit/transport']).href;
const endpoint=process.env.PINMORI_RELAY_URL||'ws://'+address+'/multiplayer';
const url='http://'+address+'/?save=memory&relay='+encodeURIComponent(endpoint);
const browser=await chromium.launch({executablePath:process.env.PINMORI_CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']});
const contexts=[],errors=[];
async function open(viewport,mobile){
    const context=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
    contexts.push(context);
    await context.route(gameKitPrefix + '**',async route=>{
        const name=new URL(route.request().url()).pathname.split('/').pop();
        try{await route.fulfill({body:await readFile(resolve(sdk,name)),contentType:'text/javascript',headers:{'access-control-allow-origin':'*'}});}
        catch{await route.abort();}
    });
    await context.addInitScript(({mobile})=>{
        const key='bloom-guest-profile:v1:pinmori';
        if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(mobile
            ?{displayId:'B9K2M9',nickname:'날쌘 여우',initialNickname:'포근한 수달'}
            :{displayId:'A7K2M9',nickname:'말랑한 수달',initialNickname:'조용한 오리'}));
    },{mobile});
    const page=await context.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>(window.__pinVillageReady&&window.__pinVillage)||document.querySelector('#fatal')?.hidden===false,null,{timeout:45000});
    assert.equal(await page.locator('#fatal').isVisible(),false,await page.locator('#fatal-message').textContent());
    return page;
}
async function wait(page,predicate,arg){
    await page.waitForFunction(predicate,arg,{timeout:45000});
    assert.equal(await page.locator('#fatal').isVisible(),false,await page.locator('#fatal-message').textContent());
}
try {
    const a=await open({width:1280,height:800},false);
    await a.locator('#multiplayer-button').click();
    await wait(a,()=>{const d=window.__pinVillage?.diagnostics();return d?.mode==='multiplayer'&&d.tick>=3&&d.multiplayerPlayers===1;});
    const b=await open({width:390,height:844},true);
    await b.locator('#multiplayer-button').click();
    for(const p of [a,b])await wait(p,()=>{const d=window.__pinVillage?.diagnostics();return d?.mode==='multiplayer'&&d.multiplayerPlayers===2&&!d.multiplayerTransitioning;});
    for(const [page,nickname] of [[a,'말랑한 수달'],[b,'날쌘 여우']]){
        await page.locator('.world-label.player-tag.is-self').waitFor({state:'visible'});
        assert.equal(await page.locator('.world-label.player-tag.is-self bdi').textContent(),nickname);
        assert.equal(await page.locator('.world-label.player-tag.is-self b').textContent(),'#K2M9');
        const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('bloom-guest-profile:v1:pinmori')));
        assert.equal(saved.displayId,'K2M9');assert.equal(saved.nickname,nickname);
    }
    if(process.env.PINMORI_TAG_QA_SCREENSHOT)await b.screenshot({path:process.env.PINMORI_TAG_QA_SCREENSHOT});
    for (const page of [a, b]) {
        assert.equal(await page.evaluate(() => window.__pinVillage.diagnostics().multiplayerSimulationAdapter), 'transfer');
    }
    // Each participant starts with the complete challenge catalogue and
    // without unlocks from that browser's single-player campaign.
    for (const page of [a,b]) {
        await page.locator('#challenge-open').click();
        await page.locator('#challenge-dialog').waitFor({ state: 'visible' });
        assert.equal(await page.locator('#challenge-list [data-challenge]').count(),26);
        assert.equal(await page.locator('#challenge-list .achieved').count(),0);
        for (const type of ['ram','hammer','arm']) {
            const card = page.locator('[data-challenge="' + type + '"]');
            assert.equal(await card.count(),1);
            assert.doesNotMatch(await card.innerText(),/원정 전용|Expedition only/);
        }
        await page.locator('#challenge-close').click();
    }
    async function fieldCommand(type) {
        await a.locator('[data-command="' + type + '"]').click();
        const point = await a.evaluate(() => {
            const field = document.querySelector('#world');
            const rect = field.getBoundingClientRect();
            const choices = [[0.69, 0.45], [0.69, 0.61], [0.37, 0.41]];
            return choices.map(([u, v]) => ({x:rect.left+rect.width*u,y:rect.top+rect.height*v}))
                .find(({x,y}) => document.elementFromPoint(x,y) === field);
        });
        assert.ok(point, 'Battlefield tap must hit the real field canvas');
        await a.mouse.click(point.x, point.y);
        await wait(a, kind => window.__pinVillage.diagnostics().multiplayerNetwork?.recentInputs.some(
            input => input.type === kind && Number.isSafeInteger(input.appliedTick)
        ), type);
    }
    await fieldCommand('move');
    await fieldCommand('attack');
    await wait(a, () => {
        const report = window.__pinVillage.performance();
        return report.multiplayerSimulationAdapter === 'transfer' &&
            report.rates.simulationMsPerTick === null &&
            report.boards.some(board => Number.isSafeInteger(board.activeUnits) && Number.isSafeInteger(board.sleepingUnits));
    });

    assert.equal(await a.locator('#multiplayer-hud').isVisible(),true);
    assert.equal(await b.locator('#pause-button').isVisible(),false);
    async function openPlacement(page) {
        await page.locator('#growth-button').click();
        // The common FTUE opens placement directly. An already completed guide
        // still reaches it through the general facilities screen.
        if ((await page.locator('#growth-panel').getAttribute('data-facility-mode')) !== 'place')
            await page.locator('#facility-place').click();
    }
    async function placeOpening(page, other, expected) {
        await openPlacement(page);
        const unit = expected === 'range';
        await page.locator(unit ? '#facility-mode-build' : '#facility-mode-utility').click();
        await wait(page, block => document.querySelector('#pattern-list').dataset.block === block,
            unit ? 'barracks' : 'socket');
        const touch = page === b ? await page.context().newCDPSession(page) : null;
        const points = await page.waitForFunction(() => window.__pinVillage.diagnostics().freeBuildPair, null, {timeout:45000});
        const [start, end] = await points.jsonValue();
        await points.dispose();
        if (touch) {
            const send = (type, touchPoints) => touch.send('Input.dispatchTouchEvent', {type, touchPoints});
            await send('touchStart', [start]);
            await send('touchMove', [end]);
            await send('touchEnd', []);
        } else {
            await page.mouse.move(start.x, start.y);
            await page.mouse.down();
            await page.mouse.move(end.x, end.y, {steps:3});
            await page.mouse.up();
        }
        const option = type => page.locator('#rect-picker [data-place-type="' + type + '"]');
        if (!unit) {
            await option('orbit').waitFor({state:'visible'});
            assert.equal(await option('orbit').getAttribute('data-locked'), 'true');
            await page.keyboard.press('Escape');
            await page.locator('#rect-picker').waitFor({state:'hidden'});
            await page.mouse.click(start.x,start.y);
        }
        await option(expected).waitFor({state:'visible'});
        assert.notEqual(await option(expected).getAttribute('data-locked'), 'true');
        assert.equal(await page.locator('#rect-picker [data-place-type]').count(),1);
        assert.equal(await page.evaluate(type => window.__pinVillage.diagnostics().facilities.includes(type),expected),false);
        if (touch) {
            await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
            const box = await option(expected).boundingBox();
            const coords = {x:box.x+box.width/2, y:box.y+box.height/2};
            assert.ok(await option(expected).isEnabled());
            // Capture actual touch targets and current geometry, not rendered screenshots
            // or synthetic clicks. If placement fails, this differentiates a moving
            // panel from a real input defect on a stable button.
            await page.evaluate(({expected,coords}) => {
                const name = e => e ? [e.tagName,e.id,e.closest?.('[data-place-type]')?.dataset.placeType] : null;
                const btn = document.querySelector('#rect-picker [data-place-type="'+expected+'"]');
                window.pickerTouchProbe = [];
                const sample = e => {
                    const p=e?.changedTouches?.[0]??coords, r=btn.getBoundingClientRect();
                    window.pickerTouchProbe.push({event:e?.type??'before',time:e?.timeStamp??performance.now(),id:p.identifier??null,coords:[p.clientX??p.x,p.clientY??p.y],
                        target:name(e?.target),hit:name(document.elementFromPoint(coords.x,coords.y)),buttonRect:[r.x,r.y,r.width,r.height],
                        active:document.contains(btn),locked:btn.dataset.locked});
                };
                sample();
                for(const k of ['touchstart','touchend','touchcancel','click'])window.addEventListener(k,sample,{capture:true,once:true});
            },{expected,coords});
            await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[coords]});
            await page.evaluate(() => new Promise(done => requestAnimationFrame(done)));
            await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
            console.log('actual mobile picker tap',JSON.stringify(await page.evaluate(()=>window.pickerTouchProbe)));
            await touch.detach();
        } else await option(expected).click();
        await page.locator('#rect-picker').waitFor({state:'hidden'});
        await wait(page,type=>window.__pinVillage.diagnostics().facilities.includes(type),expected);
        assert.equal(await other.evaluate(type=>window.__pinVillage.diagnostics().facilities.includes(type),expected),false);
    }
    // Touch builds a ranged squad. Mouse discovers the locked orbit and builds a diode.
    await placeOpening(b,a,'range');
    await placeOpening(a,b,'socket');
    assert.equal(await b.evaluate(()=>window.__pinVillage.diagnostics().facilities.includes('range')),true);
    const before=await a.evaluate(()=>window.__pinVillage.diagnostics().tick);
    if(await b.locator('#result-overlay').isVisible())await b.locator('#result-menu').click();
    else {await b.locator('#settings-button').click();await b.locator('#menu-button').click();}
    await wait(a,t=>{const d=window.__pinVillage.diagnostics();return d.multiplayerPlayers===1&&d.tick>t;},before);
    assert.equal(await b.locator('#home').isVisible(),true);
    await b.locator('#start-button').click();
    await wait(b,()=>{const d=window.__pinVillage.diagnostics();return d.mode==='campaign'&&d.tick>=15;});
    assert.equal(await b.locator('.world-label.player-tag:visible').count(),0);
    assert.deepEqual(errors,[]);
    console.log('Browser transferable-worker multiplayer, input apply, independent rectangle purchases, leave and campaign: PASS',relay.metrics);
}finally{
    for(const context of contexts)await context.close();
    await browser.close();
    await relay.close();
}
