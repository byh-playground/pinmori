import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
// Execute the source presenter with deterministic platform ports only; transport, DOM and GPU are tested elsewhere.
const between=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)));
const code = between('class BattleResultPresenter','function resetDefeatCinematic') + between('const lobbyEntry =','const recordTransfer =');
const traces=[];
for (const language of ['ko','en']) {
 const trace=[], elements=new Map();
 const log=(name)=>(...args)=>trace.push([name,...args.map(v=>typeof v==='function'?'callback':v)]);
 const element=(id)=>{
   if(elements.has(id)) return elements.get(id);
   const v={ hidden:id==='multiplayer-lobby', open:false, focus:log(id+'.focus'),replaceChildren:log(id+'.clear'),removeAttribute:log(id+'.remove'),getAttribute:()=>null };
   v.showModal=()=>{v.open=true;trace.push([id+'.show']);}; v.close=()=>{v.open=false;trace.push([id+'.close']);};
   elements.set(id,v); return v;
 };
 const base={mode:'expedition', status:'defeat', openWorld:true, stats:{kills:15,produced:27,partsCollected:49}, clearedRegions:[1,2], defeatedBy:{rivalry:4}, base:{x:2,y:3}};
 let online=false, report={damage:new Map([['melee',2],['archer',13.4]]), blocked:8.8, healed:5.2, chain:3,lastHit:'archer'};
 let opts, reportText;
 const state={...base};
 const entry={pending:false, availability:{state:{canJoin:true,status:'ready'},start:log('availability.start'),stop:log('availability.stop')},configure(url,availability,redraw){trace.push(['configure',url,availability]);redraw();},admitted:log('admitted')};
 const screen={screen:'main',...Object.fromEntries(['markResultShown','openModal','closeModal','clearResult','closeToPlay','resume','navigate'].map(n=>[n,log('screen.'+n)]))};
 const session={entry, connection:{player:state,returnProgress:null}, close(){trace.push(['session.close']);}, join(o){opts=o;trace.push(['join']);return 'join-result';}};
 const context=vm.createContext({
 $:element, settings:{language}, tr:(ko,en)=>language==='ko'?ko:en,
 battleReports:{read:()=>report},screenSession:screen,multiplayerSession:session,
 minimapPanel:{compactVillageName:()=> 'Rival',strongholdLabel:()=> 'Stronghold',styleName:()=> 'Style',chooseMapPortal:x=>x[0],worldDirection:()=>({distance:13.4})}, notices:{clear:()=>element('toasts').replaceChildren()}, battleSource:(s)=>s,
 appScenes:{state,closeMultiplayer:log('closeScene'),discardPreview:log('discardPreview'),display(s){this.state=s;trace.push(['display',s.status]);}},
 multiplayerMode:()=>online,boardName:x=>x,CONFIG:{version:'test',boards:['A','B'],units:{archer:{range:4},melee:{range:1}}},
 getCampaignBoard:()=>0,ExplorationContacts:{observe:()=>({portals:[{to:1}]})},
 DomValue:{setText:(el,v)=>el.textContent=v},GameIcons:{set:log('icon')},
 resetInput:log('reset'),activeExpeditionClient:()=>({command:log('remoteCommand')}),
 applyCommand(s,c){trace.push(['command',c]);s.status='playing';},handleEvents:log('events'),focusVillage:log('focusVillage'),updateHUD:log('hud'),
 URL:class extends URL {static createObjectURL(b){reportText=b;return 'blob:report';}static revokeObjectURL(x){trace.push(['revoke',x]);}},Blob,setTimeout:(cb,t)=>{trace.push(['timer',t]);cb();},
 location:{hostname:'localhost',origin:'http://localhost:8090'},query:new URLSearchParams(),
 document:{hidden:false,createElement:()=>({click:log('download')}),querySelector:()=>({content:'wss://pin.example/multiplayer?key=a#h'})},
 createMultiplayerAvailability:x=>({protocol:x.protocol,probe:x.probe}),createHttpMultiplayerProbe:({url})=>url.href,pinmoriMultiplayer:{settings:{protocol:'proto'}},
 buildDebug:false,debugMode:false,community:null,
 resetDefeatCinematic:log('resetDefeat'),battleView:{clear:log('battleClear')}, renderer:{invalidatePresentation:log('invalidate'),setWorld:log('world'),focus:log('focus')},
 planning:{resetView:log('planningReset')},session:{setSpeed:log('speed')},fieldCamera:{resume:log('cameraResume')},fieldCommands:{reset:log('fieldReset')},buildConstructionUI:log('construction'),
 loop:{resetTiming:log('resetTiming')},updateCommandBar:log('commandBar'),
 createGuestProfile:log('profile'),openParty:log('openParty'),ExpeditionClient:class {},MULTIPLAYER_PROTOCOL:'proto',ExpeditionMetrics:{start:log('replay')},
 memoryOnly:false,diagnosticsEnabled:false,showcaseDemo:false,fieldGuide:{observes:()=>true,active:{markJumped:log('jumped')}},
 });
 const api=vm.runInContext(code+'\n;({encounterName,showResult,configureMultiplayerEntry,renderMultiplayerEntry,syncMultiplayerEntry,closeMultiplayer,syncMultiplayerReturnOverlay,joinMultiplayerUI})',context);
 const tree=()=>[...elements].map(([k,v])=>[k,Object.fromEntries(Object.entries(v).filter(([,x])=>typeof x!=='function'))]);
 trace.push(['names',... [{identity:{}},{},{style:'a'},{style:'x',stronghold:true}].map(api.encounterName)]);
 api.showResult();trace.push(['result',tree()]);element('result-download').onclick();trace.push(['downloaded',await reportText.text()]);
 element('result-primary').onclick();trace.push(['localRestart',tree()]);
 state.expeditionDisplay=true;online=true;state.status='defeat';api.showResult();trace.push(['onlineResult',tree()]);element('result-primary').onclick();
 online=false;delete state.expeditionDisplay;
 report=null;state.defeatedBy=null;api.showResult();trace.push(['noReport',tree()]);
 api.configureMultiplayerEntry();assert.equal(api.joinMultiplayerUI(),'join-result');trace.push(['admission',opts.environment(),opts.captions(),opts.availabilityLabel('incompatible'),opts.availabilityLabel('checking'),opts.availabilityLabel('unavailable')]);
 opts.status('checking');trace.push(['checking',tree()]);opts.status('unavailable','failure');trace.push(['unavailable',tree()]);
 for(const phase of ['reconnecting','checking','checkpoint','applying','finalizing']){online=true;session.connection.returnProgress={phase,percent:phase==='checking'?null:24};api.syncMultiplayerReturnOverlay();trace.push(['return',tree()]);}
 context.document.hidden=true;api.syncMultiplayerReturnOverlay();context.document.hidden=false;
 online=false;opts.onWorld({player:state});trace.push(['firstWorld',tree()]);online=true;opts.onWorld({player:state});opts.onLanded();opts.onStatus('world ready');
 for(const message of ['No live checkpoint for this village','Multiplayer recovery timed out','No free starting position','Multiplayer catch-up timed out','other']){opts.failure({message});trace.push(['failure',message,tree()]);}
 context.community={party:true,requestReturn:log('partyReturn')};opts.failure();context.community={party:false,fail:log('communityFail')};opts.failure();context.community=null;
 api.closeMultiplayer();trace.push(['final',tree()]);
 traces.push([language,trace]);
}
const encoded=JSON.stringify(traces);
// Recorded independently from the original free-function source at 0cc62b9.
assert.equal(createHash('sha256').update(encoded).digest('hex'), '97ea106f33772cc6ebf1f26a950e8bc3941e39ed13bc33bd05427a604431be5b');
assert.deepEqual(traces.map(v=>v[1].length), [148,148]);
console.log('Battle and admission presentation: 296 identical Korean/English result, download, rebuild, admission, recovery and failure trace entries PASS');
