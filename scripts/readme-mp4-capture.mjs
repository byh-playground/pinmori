import {chromium} from 'playwright';
import {mkdir,writeFile,copyFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const game=process.argv[2];
const routes={
  pinmori:'https://byh-playground.github.io/pinmori/',
  'bloom-numori':'https://byh-playground.github.io/bloom-numori/',
  'rally-frontier':'https://byh-playground.github.io/rally-frontier/',
  'bloom-takraw':'https://byh-playground.github.io/bloom-takraw/#/showcase'
};
const total=game==='bloom-numori'||game==='bloom-takraw'?600:480;
const viewport=game==='rally-frontier'?{width:720,height:900}:{width:960,height:540};
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding','--autoplay-policy=no-user-gesture-required']});
const context=await browser.newContext({viewport,deviceScaleFactor:1,locale:'ko-KR',serviceWorkers:'block'});
// Install the browser clock before the authored simulation and renderer initialize.
// This controls RAF, performance.now, Date, interval and timeout in the document and same-origin showcase iframe.
const page=await context.newPage();
const errors=[],consoleErrors=[];
page.on('pageerror',e=>errors.push(String(e)));
page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});
if(game==='bloom-numori'){
 await page.route('**/title-showcase.js*',async route=>{
  const response=await route.fetch();
  const original=await response.text();
  const code=original.replace('now - lastFrame < 32','now - lastFrame < 15');
  if(code===original)throw Error('Capture-only title frame cap not found');
  await route.fulfill({response,body:code});
 });
}
await page.clock.install();
await mkdir('frames',{recursive:true});
let frames=0,changed=0,lastHash='',clip=null,clockStart=null,clockEnd=null;
const hashes=new Set();
try{
 const r=await page.goto(routes[game],{waitUntil:'domcontentloaded',timeout:60000});
 if(!r?.ok())throw Error('HTTP '+r?.status());
 if(game==='pinmori'){
  await page.locator('#start-button').waitFor({state:'visible',timeout:90000});
 }else if(game==='bloom-numori'){
  await page.locator('#titleShowcaseCard').waitFor({state:'visible',timeout:90000});
  await page.locator('#titleScreen.has-live-showcase').waitFor({state:'visible',timeout:90000});
 }else if(game==='rally-frontier'){
  await page.locator('#titleBattle canvas').first().waitFor({state:'visible',timeout:90000});
 }else{
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('iframe')).some(f=>f.contentWindow?.__takraw?.ready),null,{timeout:90000});
 }
 await page.mouse.move(1,1);
 await page.waitForTimeout(350);
 // Pause in the near future to avoid passing a time earlier than the installed clock.
 const now=await page.evaluate(()=>Date.now());
 await page.clock.pauseAt(new Date(now+200));
 if(game==='rally-frontier'){
  const b=await page.locator('#titleBattle').boundingBox();
  if(!b||b.width<180||b.height<100)throw Error('Invalid title battle bounds');
  clip={x:Math.max(0,Math.round(b.x)),y:Math.max(0,Math.round(b.y)),width:Math.min(Math.round(b.width),viewport.width-Math.max(0,Math.round(b.x))),height:Math.min(Math.round(b.height),viewport.height-Math.max(0,Math.round(b.y)))};
 }
 const cdp=await context.newCDPSession(page);
 await cdp.send('Page.enable');
 clockStart=await page.evaluate(()=>performance.now());
 for(let i=0;i<total;i++){
  // Advance each logical 60 Hz frame (integer milliseconds; error <=1 ms).
  await page.clock.runFor(Math.round((i+1)*1000/60)-Math.round(i*1000/60));
  const opts={format:'jpeg',quality:82,fromSurface:true,captureBeyondViewport:false};
  if(clip)opts.clip={...clip,scale:1};
  const cap=await cdp.send('Page.captureScreenshot',opts);
  const jpg=Buffer.from(cap.data,'base64');
  const hash=createHash('sha256').update(jpg).digest('hex');
  hashes.add(hash);
  if(hash!==lastHash)changed++;
  lastHash=hash;
  await writeFile('frames/'+String(i).padStart(5,'0')+'.jpg',jpg);
  frames++;
  if(frames%60===0)console.log(game,frames,'/',total,'changed frames',changed);
 }
 clockEnd=await page.evaluate(()=>performance.now());
 await copyFile('frames/00000.jpg','first-frame.jpg');
 await copyFile('frames/'+String(frames-1).padStart(5,'0')+'.jpg','last-frame.jpg');
 if(changed<total*0.85)throw Error('Insufficient visual change in stepped render: '+changed+'/'+total);
}finally{
 await writeFile('capture-report.json',JSON.stringify({game,url:page.url(),frames,changedFrames:changed,uniqueFrames:hashes.size,requestedFrames:total,virtualElapsedMs:clockEnd===null?null:clockEnd-clockStart,viewport,clip,errors,consoleErrors:consoleErrors.slice(0,20)},null,2));
 await browser.close();
}
