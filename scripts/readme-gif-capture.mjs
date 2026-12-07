import { chromium } from 'playwright';
import { mkdir, writeFile, rename } from 'node:fs/promises';

const game = process.argv[2];
const routes = {
    pinmori: 'https://byh-playground.github.io/pinmori/',
    'bloom-numori': 'https://byh-playground.github.io/bloom-numori/',
    'rally-frontier': 'https://byh-playground.github.io/rally-frontier/',
    'bloom-takraw': 'https://byh-playground.github.io/bloom-takraw/#/showcase',
};
if (!routes[game]) throw Error('unknown game');
const viewport = { width: 1120, height: 630 };
const errors = [];
const logs = [];
const browser = await chromium.launch({headless:true,args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']});
const context = await browser.newContext({viewport,deviceScaleFactor:1,locale:'ko-KR',serviceWorkers:'block'});
const page=await context.newPage();
page.on('pageerror',e=>errors.push(String(e)));
page.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
await mkdir('frames',{recursive:true});
const wait = ms=>new Promise(r=>setTimeout(r,ms));
let box=null;
let count=0;
try {
    const response=await page.goto(routes[game],{waitUntil:'domcontentloaded',timeout:60000});
    if(!response?.ok())throw Error('HTTP '+response?.status());
    if(game==='pinmori'){
        await page.locator('#start-button').waitFor({state:'visible',timeout:90000});
        await page.waitForTimeout(2500);
        // Real title battle, as used by the startup smoke check.
    } else if(game==='bloom-numori'){
        await page.locator('#titleShowcaseCard').waitFor({state:'visible',timeout:90000});
        await page.waitForFunction(()=>globalThis.Numori?.titleShowcase?.backend!=null,null,{timeout:90000});
    } else if(game==='rally-frontier'){
        await page.locator('#titleBattle canvas').first().waitFor({state:'visible',timeout:90000});
        await page.waitForTimeout(1800);
        // Capture just the live title battle, including both game canvas layers.
        box=await page.locator('#titleBattle').boundingBox();
        if(!box||box.width<200||box.height<100)throw Error('title battle box invalid');
        box={x:Math.max(0,Math.round(box.x)),y:Math.max(0,Math.round(box.y)),width:Math.min(Math.round(box.width),viewport.width-Math.max(0,Math.round(box.x))),height:Math.min(Math.round(box.height),viewport.height-Math.max(0,Math.round(box.y)))};
    } else {
        // The showcase route mounts the real isolated match in an iframe.
        await page.waitForFunction(()=>Array.from(document.querySelectorAll('iframe')).some(f=>f.contentWindow?.__takraw?.ready),null,{timeout:90000});
    }
    await page.mouse.move(1,1);
    const duration=game==='bloom-numori'?16:game==='bloom-takraw'?16:11;
    const started=Date.now();
    // Record real screenshots at the available render cadence. The concat list preserves
    // actual wall-clock delays rather than pretending a software renderer is real-time.
    const frames=[];
    while(Date.now()-started<duration*1000 || count<25){
        const frame='frames/'+String(count).padStart(4,'0')+'.png';
        const at=Date.now()-started;
        await page.screenshot({path:frame,...(box?{clip:box}:{}),timeout:30000});
        frames.push({frame,at});
        count++;
        if(count>duration*12)break;
        await wait(Math.max(0,100-(Date.now()-started-at)));
    }
    if(frames.length<12)throw Error('too few frames');
    await page.screenshot({path:'last-frame.png',...(box?{clip:box}:{}),timeout:30000});
    const {copyFile}=await import('node:fs/promises');
    await copyFile(frames[0].frame,'first-frame.png');
    const lines=[];
    for(let i=0;i<frames.length;i++){
        lines.push("file '"+frames[i].frame+"'");
        lines.push('duration '+((i+1<frames.length?frames[i+1].at-frames[i].at:100)/1000).toFixed(3));
    }
    lines.push("file '"+frames.at(-1).frame+"'");
    await writeFile('frames.txt',lines.join('\n')+'\n');
    const {execFileSync}=await import('node:child_process');
    execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','concat','-safe','0','-i','frames.txt','-vf','fps=12,scale=trunc(iw/2)*2:trunc(ih/2)*2','-c:v','libvpx-vp9','-crf','25','-b:v','0','capture.webm'],{stdio:'inherit'});
    await writeFile('capture-report.json',JSON.stringify({game,url:page.url(),frames:count,viewport,box,errors,consoleErrors:logs.slice(0,30)},null,2));
    if(errors.length)console.log('Page errors:',errors);
    console.log(game,'captured',count,'real frames');
} catch(e) {
    await page.screenshot({path:'last-frame.png',timeout:10000}).catch(()=>{});
    await writeFile('capture-report.json',JSON.stringify({game,url:page.url(),frames:count,errors,consoleErrors:logs,error:String(e)},null,2));
    throw e;
} finally {
    await browser.close();
}
