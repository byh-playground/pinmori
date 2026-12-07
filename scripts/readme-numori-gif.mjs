import {chromium} from 'playwright';
import {mkdir,writeFile,copyFile} from 'node:fs/promises';
const errors=[];
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const context=await browser.newContext({viewport:{width:960,height:540},deviceScaleFactor:1,locale:'ko-KR',serviceWorkers:'block'});
const page=await context.newPage();
page.on('pageerror',e=>errors.push(String(e)));
await mkdir('frames',{recursive:true});
const chapters=new Set();
let frames=0;
try{
  const r=await page.goto('https://byh-playground.github.io/bloom-numori/',{waitUntil:'domcontentloaded',timeout:60000});
  if(!r?.ok())throw Error('HTTP '+r?.status());
  await page.locator('#titleShowcaseCard').waitFor({state:'visible',timeout:60000});
  await page.waitForTimeout(1200);
  // Production mode has no debug state. The visible chapter text and actual scene establish readiness.
  await page.mouse.move(1,1);
  const start=Date.now();
  while(frames<72 && (Date.now()-start<18000 || frames<30)){
    chapters.add(await page.locator('.title-demo-title').textContent());
    await page.screenshot({path:'frames/'+String(frames).padStart(4,'0')+'.jpg',type:'jpeg',quality:87,timeout:20000});
    frames++;
    await page.waitForTimeout(120);
  }
  await copyFile('frames/0000.jpg','first-frame.jpg');
  await copyFile('frames/'+String(frames-1).padStart(4,'0')+'.jpg','last-frame.jpg');
  await writeFile('capture-report.json',JSON.stringify({url:page.url(),frames,chapters:[...chapters],errors},null,2));
  if(chapters.size<2)throw Error('No chapter progression detected');
  console.log('Actual title showcase captured:',frames,[...chapters]);
}catch(e){
  await page.screenshot({path:'last-frame.jpg',type:'jpeg',quality:87}).catch(()=>{});
  await writeFile('capture-report.json',JSON.stringify({url:page.url(),frames,chapters:[...chapters],errors,error:String(e)},null,2));
  throw e;
}finally{await browser.close()}
