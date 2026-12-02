import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
await mkdir('_verify/captures',{recursive:true});
const server=createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://localhost').pathname;
  const path=pathname==='/old/'?'_verify/baseline/index.html':pathname==='/new/'?'index.html':pathname.slice(1);
  res.setHeader('Content-Type',path.endsWith('.html')?'text/html':'text/javascript');
  res.end(await readFile(path));
 }catch(e){res.statusCode=404;res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const prefix='https://cdn.jsdelivr.net/gh/byh-playground/bloom-gamekit@3538dc46a909c4d785464423041b72c9b797246c/';
 for(const mode of ['old','new']){
  const page=await browser.newPage({viewport:{width:800,height:600},deviceScaleFactor:1});
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message)});
  page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text().slice(0,300));});
  await page.route(prefix+'**',async route=>{
   try{const path=resolve('_verify/gamekit',new URL(route.request().url()).pathname.split('@3538dc46a909c4d785464423041b72c9b797246c/')[1]);
     await route.fulfill({status:200,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(path)});
   }catch(e){errors.push(String(e));await route.abort();}
  });
  await page.goto('http://127.0.0.1:'+server.address().port+'/'+mode+'/?debug=1&scene=battle&seed=271828&units=100&tick=25',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__bloomDebug?.ready||window.__bloomDebug?.error||!document.getElementById('fatal').hidden,undefined,{timeout:70000});
  assert.equal(await page.locator('#fatal').isVisible(),false,await page.locator('#fatal-message').textContent());
  assert.equal(await page.evaluate(()=>window.__bloomDebug?.error),null);
  await page.waitForFunction(()=>!!window.__pinVillage,undefined,{timeout:10000});
  for(const target of [25,35,50]){
    const snapshot=await page.evaluate((tick)=>{const d=window.__bloomDebug;if(tick>d.tick)d.step(tick-d.tick);const s=window.__pinVillage.snapshot();return {tick:s.tick,alive:s.units.length,impacts:s.units.filter(u=>u.impact).length,hitStops:s.units.filter(u=>u.hitStopMs>0).length,stats:s.villages[0].stats,renderer:d.state().renderer};},target);
    assert.equal(snapshot.tick,target);
    console.log('BROWSER',mode,JSON.stringify(snapshot));
    await page.screenshot({path:'_verify/captures/'+mode+'-'+target+'.png'});
    if(target===35){
      const jpeg=await page.screenshot({type:'jpeg',quality:38,clip:{x:75,y:100,width:650,height:410}});
      const b64=jpeg.toString('base64');
      for(let i=0;i<b64.length;i+=2000)console.log('CAPTURE_'+mode+'_'+(i/2000)+' '+b64.slice(i,i+2000));
    }
  }
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('PASS: actual WebGL debug scene before/after seed 271828, 100 units per side, viewport 800x600, ticks 25/35/50');
}finally{await browser.close();server.close();}
