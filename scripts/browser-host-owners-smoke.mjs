import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import './lib/game-imports.mjs';
const { CampaignRecordTransfer }=await import('../src/campaign-record-transfer.js');
const { DiagnosticStateView }=await import('../src/diagnostic-state-view.js');
const {MinimapPanel}=await import('../src/minimap-panel.js');
const {MinimapView}=await import('../src/minimap-view.js');
const {CONFIG,createGame,snapshotGame,getView}=await import('@game/sim');
async function trace(candidate) {
 const els=new Map(),calls=[],timers=[];const el=id=>{if(!els.has(id))els.set(id,{id,hidden:false,style:{},click:()=>calls.push(['click',id])});return els.get(id)};
 const doc={createElement:tag=>({tag,style:{},click(){calls.push(['download',this.download,this.href])}}),getElementById:id=>els.get(id),body:{append(node){els.set(node.id,node);calls.push(['append',node.tag,node.id])}}};
 const state=createGame({mode:'campaign',seed:271828}),campaign=snapshotGame(state),record={campaign,firstExpeditionGuideComplete:true};
 let accept=false,saveSource=null;const stats={drawCalls:11,visibleUnits:3};
 const host={element:id=>el(id),appScenes:{state,get campaign(){return saveSource}},slot:{campaign:null},renderer:{stats},source:()=>saveSource,
 toast:(...args)=>calls.push(['toast',...args]),tr:(a,b)=>b,campaignSaveRecord:async()=>record,outdatedCampaignMessage:()=>'old',
 confirmAction:async(...args)=>{calls.push(['confirmation',...args]);return accept},launchCampaign:(s,guide)=>calls.push(['launch',s.seed,guide])};
 const original={doc:globalThis.document,url:URL.createObjectURL,revoke:URL.revokeObjectURL,timeout:globalThis.setTimeout}; const blobs=[];
 try{
 globalThis.document=doc;URL.createObjectURL=blob=>{blobs.push(blob);return 'blob:trace'};URL.revokeObjectURL=key=>calls.push(['revoke',key]);globalThis.setTimeout=fn=>{timers.push(fn);return 1};
 new CampaignRecordTransfer(doc,host).bind();
 await el('export-button').onclick();saveSource=campaign;await el('export-button').onclick();for(const t of timers)t();for(const blob of blobs){
   // Compare to the complete source record, not to a fixed digest tied to mutable giant stats.
   assert.equal(await blob.text(),JSON.stringify({game:'pin-village',version:1,...record}));
   calls.push(['export','all save JSON bytes equal']);
 }
 el('import-button').onclick();const imp=el('import-file');for(const f of [null,{size:65*1024*1024,text:async()=>''},{size:12,text:async()=>'{bad'},{size:10,text:async()=>JSON.stringify({game:'wrong',version:1})},{size:100,text:async()=>JSON.stringify({game:'pin-village',version:1,...record})},{size:100,text:async()=>JSON.stringify({game:'pin-village',version:1,...record})}]){imp.files=f?[f]:[];imp.value='file';await imp.onchange();calls.push(['input',imp.value]);if(f?.size===100)accept=true;}
 const view=getView(state);
 const diagnostic=new DiagnosticStateView(doc);diagnostic.update(CONFIG.version,state,view,stats);diagnostic.update(CONFIG.version,state,view,stats)
 const label=els.get('diagnostic-state').textContent;
 assert.ok(label.includes(CONFIG.version));calls.push(['diagnostic',label.replace(CONFIG.version,'PRODUCT_VERSION'),els.get('diagnostic-state').style.cssText]);
 return calls;
 }finally{globalThis.document=original.doc;URL.createObjectURL=original.url;URL.revokeObjectURL=original.revoke;globalThis.setTimeout=original.timeout}
}
function gestures(candidate){
 const calls=[]; const state=createGame({mode:'campaign',seed:271828});
 const view=new MinimapView();view.source=state;view.board=0;view.space={world:(x,y)=>({x,y}),contains:p=>p.x>=0&&p.y>=0&&p.x<=100&&p.y<=100};
 const svg={getScreenCTM:()=>({inverse:()=>({})}),viewBox:{baseVal:{x:0,y:0,width:100,height:100}},setPointerCapture:id=>calls.push(['capture',id])};
 const host={element:()=>svg,screenSession:{screen:'play'},minimap:view,appScenes:{state},state,renderer:{focus:(...args)=>calls.push(['focus',...args])},minimapBoardId:()=>0,fieldCamera:{manual:()=>calls.push('manual')},manualCamera:()=>calls.push('manual'),updateMinimapPose:(s,b)=>calls.push(['pose',s===state,b]),displayedWorld:()=>state,previewStronghold:()=>calls.push('gate'),previewMapPortal:id=>calls.push(['portal',id]),selectMapContact:()=>false,usesBoardMinimap:()=>true};
 const oldDoc=globalThis.document;globalThis.document={body:{classList:{contains:()=>false}}};const original=globalThis.DOMPoint;globalThis.DOMPoint=class{constructor(x,y){this.x=x;this.y=y}matrixTransform(){return this}};
 try{
 {const panel=new MinimapPanel(view,{},host);panel.updateMinimapPose=host.updateMinimapPose;panel.previewStronghold=host.previewStronghold;panel.previewMapPortal=host.previewMapPortal;panel.selectMapContact=host.selectMapContact;panel.bindInput()}
 const event=(x,y,id=1)=>({clientX:x,clientY:y,pointerId:id,button:0,target:{closest:()=>null},preventDefault:()=>calls.push('prevented')});
 svg.onclick(event(30,35));svg.onclick(event(110,20));svg.onpointerdown(event(20,20));svg.onpointermove(event(21,21));svg.onpointermove(event(80,80,2));svg.onpointermove(event(50,50));svg.onpointerup(event(50,50));svg.onclick(event(50,50));svg.onclick(event(60,60));host.screenSession.screen='build';svg.onpointerdown(event(20,20));svg.onclick(event(30,35));return calls;
 }finally{globalThis.DOMPoint=original;globalThis.document=oldDoc}
}
// #263 changes only expanded drag: closed gestures keep historical parity.
function expandedPan() {
 const state=createGame({mode:'campaign',seed:271828}), view=new MinimapView(), calls=[];
 view.source=state;view.board=0;view.space={point:(x,y)=>({x,y}),world:(x,y)=>({x,y}),contains:p=>p.x>=0&&p.y>=0};
 const svg={getScreenCTM:()=>({inverse:()=>({})}),viewBox:{baseVal:{x:0,y:0,width:100,height:100}},getBoundingClientRect:()=>({width:200,height:200}),setPointerCapture:id=>calls.push(['capture',id])};
 const shown={base:{x:500,y:600}};
 const host={state,element:()=>svg,screenSession:{screen:'play'},renderer:{focus:(...args)=>calls.push(['focus',...args])},minimapBoardId:()=>0,manualCamera:()=>calls.push('manual'),displayedWorld:()=>shown,usesBoardMinimap:()=>true,focusVillage:()=>calls.push('home')};
 const doc=globalThis.document,dp=globalThis.DOMPoint;
 globalThis.document={body:{classList:{contains:()=>true}}}; globalThis.DOMPoint=class{constructor(x,y){this.x=x;this.y=y}matrixTransform(){return this}};
 try {
 const panel=new MinimapPanel(view,{},host);panel.updateMinimapPose=()=>calls.push(['pose',view.panCenter]);panel.updateMinimap=()=>calls.push('refresh');panel.selectMapContact=()=>false;panel.bindInput();
 const event=(x,y,id=1)=>({clientX:x,clientY:y,pointerId:id,button:0,target:{closest:()=>null},preventDefault:()=>{}});
 svg.onpointerdown(event(50,50));svg.onpointermove(event(51,51));assert.equal(view.panCenter,null);
 svg.onpointermove(event(70,80));assert.deepEqual(view.panCenter,{x:490,y:585});assert(!calls.some(c=>c==='manual'||c[0]==='focus'));
 svg.onpointerup(event(70,80));svg.onclick(event(70,80));assert(!calls.some(c=>c[0]==='focus'));
 svg.onclick(event(30,40));assert.deepEqual(view.panCenter,{x:30,y:40});assert(calls.some(c=>Array.isArray(c)&&c[0]==='focus'&&c[1]===30&&c[2]===40));
 panel.home();assert.equal(view.panCenter,null);assert.deepEqual(calls.slice(-2),['home','refresh']);
 } finally {globalThis.document=doc;globalThis.DOMPoint=dp;}
}
const result=[...(await trace(true)),...gestures(true)];assert.equal(createHash('sha256').update(JSON.stringify(result)).digest('hex'),'6c8d54a0e9cccdbc276c1d3abe95ad8c36138a5bfdff4b8e34aaaf901be32a67');console.log('Browser file transfer, diagnostics and minimap gestures unchanged',result.length);

expandedPan();console.log("Approved #263 expanded pan does not move field camera; tap and home verified.");
