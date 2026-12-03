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

// Same production modules, loaded through the fixed import map. The fixture angle
// captures exercise real drawBase; command scenarios below exercise actual stepGame.
const integration = await page.evaluate(async () => {
 const sim=await import('@game/sim');
 const geo=await import('@game/village-footprint');
 const {GameRenderer}=await import('@game/renderer');
 const check=(condition,message)=>{if(!condition)throw Error(message)};
 const near=(a,b,epsilon=1e-5)=>Math.abs(a-b)<=epsilon;
 const headingError=(a,b)=>Math.abs(geo.headingDelta(a,b));
 const log={geometry:{},commands:[],duel:{},portal:{},render:[]};
 const b={x:500,y:500,cols:6,rows:4,stage:0,heading:Math.PI/2};
 const p=geo.localToWorld(b,60,12),q=geo.worldToLocal(b,p.x,p.y);
 check(near(p.x,488)&&near(p.y,560)&&near(q.x,60)&&near(q.y,12),'90-degree transform round trip');
 check(near(geo.hullDistance(b,{x:600,y:500}),21),'rotated hull distance');
 const t=sim.getBuildingPosition(b,{col:5,row:2,w:1,h:1});
 check(near(t.x,483)&&near(t.y,585),'rotated turret mount');
 check(near(geo.hullFarthestDistance(b,b),Math.hypot(113,79)),'rotated corner extent');
 const terra=geo.createVillageTerrain({width:1000,height:1000,base:b,fixedPoint:100,blockedRects:[{x:0,y:0,w:1000,h:400},{x:0,y:600,w:1000,h:400}],landmarks:[]});
 const horizontal={...b,heading:0}, vertical={...b,heading:Math.PI/2};
 check(terra.poseClear(horizontal)&&!terra.poseClear(vertical),'narrow corridor exact orientation');
 check(terra.sweepClear(horizontal,{x:600,y:500,heading:0}),'horizontal corridor movement');
 check(!terra.sweepClear(horizontal,{x:500,y:500,heading:Math.PI/2}),'rotation into corridor wall blocked');
 const out={}; const unit={x:500,y:590};
 geo.hullUnitMotion(horizontal,{x:500,y:500,heading:Math.PI/2},unit,unit,8,out);
 check(geo.hullDistance(vertical,out)>=8-.001,'turn pushes stationary unit out');
 check(!geo.hullMotionClear(horizontal,{x:900,y:500,heading:0},{...horizontal,x:800}), 'swept village collision');
 check(geo.hullSeparation(vertical,{...horizontal,x:650})!==null,'OBB overlap');
 log.geometry={roundtrip:p,rotatedMount:t,unitOut:out};
 const state=sim.createGame({mode:'campaign',seed:271828,armySize:20});
 const map=sim.getWorldMap(state);
 const start={x:state.base.x,y:state.base.y};
 const move=(world,target,ticks)=>{sim.stepGame(world,[{type:'move',...target}]);for(let i=1;i<ticks;i++)sim.stepGame(world,[]);};
 // The start area is reserved for player movement; choose a reproducible clear cardinal
 // segment by inspecting the actual map, not by changing the game or the expectation.
 const nav=geo.createVillageTerrain({width:map.width,height:map.height,blockedRects:[],landmarks:map.landmarks,base:state.base,fixedPoint:100});
 const dirs=[Math.PI/2,-Math.PI/2,Math.PI,0];
 const first=dirs.find(a=>nav.sweepClear(state.base,{x:start.x+Math.cos(a)*180,y:start.y+Math.sin(a)*180,heading:a})&&Math.abs(a)>1);
 check(first!==undefined,'no clear initial turn scenario');
 const target={x:start.x+Math.cos(first)*180,y:start.y+Math.sin(first)*180};
 move(state,target,36);
 const after={x:state.base.x,y:state.base.y,heading:state.base.heading,target:state.base.target};
 check(Math.hypot(after.x-target.x,after.y-target.y)<20,'actual command did not reach target '+JSON.stringify({start,target,after}));
 check(headingError(after.heading,first)<.02,'actual command did not turn '+JSON.stringify(after));
 check(nav.poseClear(state.base),'actual move terrain overlap');
 const hold=state.base.heading;for(let i=0;i<6;i++)sim.stepGame(state,[]);
 check(headingError(state.base.heading,hold)<.02,'stopped heading drift');
 log.commands.push({start,target,after,hold,tick:state.tick});
 const saved=sim.snapshotGame(state), restored=sim.restoreGame(saved);
 check(headingError(restored.base.heading,state.base.heading)<1e-6,'campaign save heading');
 const old=JSON.parse(JSON.stringify(saved));for(const record of old.openWorld.boards)if(record){
 for(const v of record.villages) {delete v.base.heading;delete v.base.turnBlockedMs;}
 for(const entry of record.ecology.dormantVillages){delete entry.village.base.heading;delete entry.village.base.turnBlockedMs;}
 }
 const migrated=sim.restoreGame(old);check(migrated.base.heading===0,'legacy save heading default');
 log.commands.push({savedHeading:restored.base.heading,legacyHeading:migrated.base.heading});
 // Short reverse command: actual travel is shorter than the turn radius in one second.
 const reverse=geo.normalizeHeading(first+Math.PI);
 const shortStart={x:state.base.x,y:state.base.y};
 const shortTarget={x:shortStart.x+Math.cos(reverse)*24,y:shortStart.y+Math.sin(reverse)*24};
 move(state,shortTarget,24);
 check(Math.hypot(state.base.x-shortTarget.x,state.base.y-shortTarget.y)<7,'short move target');
 check(headingError(state.base.heading,reverse)<.02,'short 180-degree reverse failed '+JSON.stringify(state.base));
 check(state.base.target===null,'short reverse did not settle');
 log.commands.push({shortStart,shortTarget,shortEnd:{x:state.base.x,y:state.base.y,heading:state.base.heading},tick:state.tick});
 // Portal transfer retains the rotated orientation, using a fixture near the reserved entry.
 const portal=sim.getWorldPortals(state).find(p=>!p.locked);
 if(portal){
  const dx=portal.x-state.base.x,dy=portal.y-state.base.y;
  state.base.x=portal.x;state.base.y=portal.y;state.base.heading=Math.PI/2;state.base.target=null;state.base.route=null;
  for(const u of state.units)if(u.villageId===0){u.x+=dx;u.y+=dy;u.homeX=u.x;u.homeY=u.y;u.nodeId=null;u.targetId=null;}
  const from=sim.getCampaignBoard(state);
  sim.stepGame(state,[{type:'portal',to:portal.to}]);
  for(let i=0;i<20&&sim.getCampaignBoard(state)===from;i++)sim.stepGame(state,[]);
  check(sim.getCampaignBoard(state)===portal.to,'portal did not transfer');
  check(headingError(state.base.heading,Math.PI/2)<.02,'portal changed orientation');
  log.portal={from,to:sim.getCampaignBoard(state),heading:state.base.heading};
 }
 const duel=sim.createGame({mode:'duel',seed:271828});
 const player=sim.duelPlayer(duel,0);
 const dmap=sim.getWorldMap(duel);
 const dt=geo.createVillageTerrain({width:dmap.width,height:dmap.height,blockedRects:[],landmarks:dmap.landmarks,base:player.base,fixedPoint:100});
 const a=[Math.PI/2,-Math.PI/2,Math.PI].find(a=>dt.sweepClear(player.base,{x:player.base.x+Math.cos(a)*120,y:player.base.y+Math.sin(a)*120,heading:a}));
 check(a!==undefined,'duel no safe turn');
 const command={type:'move',playerIndex:0,x:player.base.x+Math.cos(a)*120,y:player.base.y+Math.sin(a)*120};
 sim.stepGame(duel,[command]);for(let i=0;i<14;i++)sim.stepGame(duel,[]);
 check(headingError(player.base.heading,a)<.02,'duel move heading');
 const copy=sim.restoreDuel(sim.snapshotDuel(duel));
 const canonical=v=>JSON.stringify(v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
 for(let i=0;i<10;i++){sim.stepGame(duel,[]);sim.stepGame(copy,[]);}
 check(canonical(sim.snapshotDuel(duel))===canonical(sim.snapshotDuel(copy)),'duel rollback divergence');
 log.duel={heading:player.base.heading,tick:duel.tick};
 // Real production renderer with all facility models at 8 known angles, no SVG recreation.
 const demo=sim.createGame({mode:'showcase',seed:271828,armySize:100});
 const mounts=[['core',0,0],['factory',2,0],['generator',4,0],['housing',5,0],['lab',6,0],['repair',8,0],['rapidTurret',9,0],['capacitorTurret',2,1],['coilTurret',6,1],['pulseTurret',8,2]];
 demo.buildings=mounts.map(([type,col,row])=>{const spec=sim.CONFIG.buildings[type];return {id:++demo.nextId,type,col,row,w:spec.w,h:spec.h,progress:1,buildRemaining:0,invested:{parts:0,energy:0},...(spec.levels?{level:1}:{}),...(spec.weapon?{weapon:{dir:0,fireAcc:0}}:{})};});
 const canvas=document.createElement('canvas');canvas.style.cssText='width:1200px;height:780px;display:block;position:fixed;left:0;top:0';document.body.replaceChildren(canvas);
 const renderer=new GameRenderer(canvas);await renderer.ready;
 check(Object.keys(renderer.art.facilityFaces.models).length===12,'all 12 facility states missing');
 check(renderer.device.stats.gpuTextureBytes===61341696,'atlas budget changed '+renderer.device.stats.gpuTextureBytes);
 const images=[];
 for(const angle of [0,45,90,135,180,225,270,315]){
  demo.base.heading=geo.normalizeHeading(angle*Math.PI/180);demo.revision++;renderer.capture(demo,demo.elapsedMs,true);renderer.focus(demo.base.x,demo.base.y,true);
  const before=window.__qaWebGLDraws;
  renderer.draw(demo,{paused:true,frameNowMs:demo.elapsedMs,follow:false,planning:false});
  const stats={...renderer.stats};
  check(stats.drawCalls===window.__qaWebGLDraws-before,'actual production draw count mismatch');
  check(stats.textureUploads===0,'production render texture upload');
  check(headingError(renderer.displayState.base.heading,demo.base.heading)<.001,'presentation angle');
  const shown=renderer.displayState, z=renderer.getDeckHeight(shown)+.2;
  let picks=0;
  for(let row=0;row<demo.base.rows;row++)for(let col=0;col<demo.base.cols;col++){
   const world=sim.getBuildingPosition(shown.base,{col,row,w:1,h:1});
   const screen=renderer.worldToScreen(world.x,world.y,z);
   const picked=renderer.screenToBuildCell(screen.x,screen.y,demo);
   check(picked.col===col&&picked.row===row&&picked.inBounds,'rotated build cell mismatch '+JSON.stringify({angle,col,row,picked}));
   picks++;
  }
  const gl=canvas.getContext('webgl2');check(gl.getError()===0,'production GL error');
  const crop=document.createElement('canvas');crop.width=450;crop.height=300;const c=crop.getContext('2d');c.drawImage(canvas,canvas.width/2-300,canvas.height/2-250,600,400,0,0,450,300);
  images.push({label:angle+'°',data:crop.toDataURL('image/jpeg',.8)});
  log.render.push({angle,picks,drawCalls:stats.drawCalls,vertices:stats.vertices,uploadedBytes:stats.uploadedBytes,visibleUnits:stats.visibleUnits,textureUploads:stats.textureUploads});
 }
 // Observe a real turret discharge at a rotated mount, not just the transform.
 demo.base.heading=Math.PI/2;demo.base.target=null;demo.base.dir=Math.PI/2;
 const rapid=demo.buildings.find(b=>b.type==='rapidTurret');
 let shot=null;
 for(let i=0;i<30&&!shot;i++){
   sim.stepGame(demo,i===0?[{type:'recall'}]:[]);
   shot=demo.effects.find(e=>e.type==='turret-fire'&&e.buildingId===rapid.id);
   if(shot){
     const mount=sim.getBuildingPosition(demo.base,rapid);
     check(near(shot.x,mount.x,.02)&&near(shot.y,mount.y,.02),'turret flash does not match rotated mount');
     log.turret={tick:demo.tick,heading:demo.base.heading,mount,origin:{x:shot.x,y:shot.y}};
   }
 }
 check(shot,'no actual rapid turret fire observed');
 const sheet=document.createElement('canvas');sheet.width=900;sheet.height=1260;const ctx=sheet.getContext('2d');ctx.fillStyle='#12292b';ctx.fillRect(0,0,sheet.width,sheet.height);
 for(let i=0;i<images.length;i++){const img=new Image();img.src=images[i].data;await img.decode();const x=i%2*450,y=Math.floor(i/2)*315;ctx.drawImage(img,x,y+15);ctx.fillStyle='white';ctx.font='12px sans-serif';ctx.fillText(images[i].label,x+5,y+12);}
 return {log,image:sheet.toDataURL('image/jpeg',.8).split(',')[1]};
});
await writeFile(resolve(OUTPUT,'production-rotation.jpg'), Buffer.from(integration.image,'base64'));
for(let i=0;i<integration.image.length;i+=3000) console.log('INTEGRATION_IMAGE_CHUNK',i/3000,integration.image.slice(i,i+3000));
console.log('INTEGRATION_RESULT',JSON.stringify(integration.log));
await writeFile(resolve(OUTPUT,'integration.json'),JSON.stringify(integration.log,null,2));
assert.equal(errors.length,0,errors.join('\n'));
await page.setViewportSize({width:412,height:915});
await page.goto('http://127.0.0.1:'+server.address().port+'/index.html?debug=1&scene=battle&seed=271828&tick=1&units=100',{waitUntil:'domcontentloaded',timeout:60000});
await page.waitForFunction(()=>window.__pinVillageReady&&window.__pinVillage?.diagnostics||window.__bloomDebug?.error,null,{timeout:60000});
const boot=await page.evaluate(()=>({ready:window.__pinVillageReady,debugError:window.__bloomDebug?.error??null,diag:window.__pinVillage?.diagnostics?.()??null}));
assert(boot.ready&&!boot.debugError,'mobile entry boot failed: '+JSON.stringify(boot));
await page.screenshot({path:resolve(OUTPUT,'mobile-entry.png')});
console.log('MOBILE_BOOT',JSON.stringify({ready:boot.ready,debugError:boot.debugError,diag:boot.diag}));
assert.equal(errors.length,0,errors.join('\n'));

} catch(error) {
    console.error('QA_FAILURE',error.stack || error);
    process.exitCode=1;
} finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
}
