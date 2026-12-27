import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import './lib/game-imports.mjs';
const { MinimapPanel } = await import('../src/minimap-panel.js');
const { MinimapView } = await import('../src/minimap-view.js');
const { createGame } = await import('@game/sim');
class E {
    constructor(tag='div'){this.tag=tag;this.children=[];this.dataset={};this.attributes={};this.style={setProperty:(k,v)=>this.attributes[k]=v};this.classList={contains:()=>true,toggle:(k,v)=>this.attributes[k]=v};this.hidden=false;this.textContent='';this.innerHTML='';}
    get firstElementChild(){return this.children[0]}
    get lastElementChild(){return this.children.at(-1)}
    setAttribute(k,v){this.attributes[k]=String(v)}
    getAttribute(k){return this.attributes[k]}
    removeAttribute(k){delete this.attributes[k]}
    append(...els){this.children.push(...els)}
    replaceChildren(...els){this.children=els}
    querySelector(s){if(!this[s])this[s]=new E(s);return this[s]}
    querySelectorAll(){return []}
    scrollIntoView(){}
}
const trace=async (make)=> {
 const els=new Map(), calls=[];
 globalThis.document={createElement:(t)=>new E(t),createElementNS:(_,t)=>new E(t),body:new E('body')};
 const state=createGame({mode:'campaign',seed:271828});
 state.expeditionDisplay=true; state.portalTravel=null;
 const settings={language:'ko',reducedMotion:false};
 const view=new MinimapView(); const forecasts={reset:()=>calls.push('reset'),prune:ids=>calls.push(['prune',ids]),forecast:(_,point,options)=>{calls.push(['forecast',point.id,Boolean(options?.cachedOnly)]);return {status:'ready',verdict:point.id===9?'unfavorable':'favorable'}}};
 const host={state,campaign:state,settings,element:id=>{if(!els.has(id))els.set(id,new E(id));return els.get(id)}, tr:(a,b)=>settings.language==='en'?b:a, EN:{attack:'Advance'},
 renderer:{worldToScreen:(x,y)=>({x:x-y*.5,y:y+x*.25}),viewport:{projection:{projectInto:(x,y)=>({x:x-y*.5,y:y+x*.25})}},focus:(...args)=>calls.push(['focus',...args])},
 boardName:o=>o?.name,unitName:s=>s,socketLabel:s=>s,displayForce:x=>x,expeditionGoal:()=>({kind:'gate'}),expeditionMode:()=>true,usesBoardMinimap:()=>true,minimapBoardId:()=>0,
 screenSession:{screen:'play'},sees:()=>true,scenePaused:()=>false,gateReward:()=>'',setMapOpen:b=>calls.push(['map',b]),selectCommand:t=>calls.push(['command',t]),issue:c=>calls.push(c),manualCamera:()=>{},resumeCamera:()=>{},following:true,watchBattle:p=>calls.push(['battle',p.id]), focusVillage:()=>{},trackExpeditionGoal:()=>{},toast:(...args)=>calls.push(args)};
 const owner=make(view,forecasts,host);const result=[];
 const points=[{to:2,x:105,y:105},{to:1,x:120,y:120},{to:0,x:130,y:130}];
 for(const language of ['ko','en']){settings.language=language;for(const p of points)result.push(owner.worldDirection(p));result.push(owner.chooseMapPortal(points));view.choosePortal(2);result.push(owner.chooseMapPortal(points));view.choosePortal(null);state.portalTravel={to:0};result.push(owner.chooseMapPortal(points));state.portalTravel=null;}
 state.expeditionDisplay=false; owner.buildMinimap(host.element('minimap'));
 result.push(host.element('minimap').innerHTML.replace(/>\s+</g,'><'),host.element('minimap').attributes,view.space.full);
 const p={id:9,style:'balanced',cols:3,rows:2,layout:[{type:'core',col:0,row:0,w:1,h:1},{type:'barracks',col:1,row:0,w:2,h:1,cells:[{col:0,row:0},{col:1,row:0}]}],visible:false};
 owner.renderLayout(host.element('layout'),p);
 const pack=e=>({tag:e.tag,dataset:e.dataset,attrs:e.attributes,text:e.textContent,hidden:e.hidden,children:e.children.map(c=>typeof c==='object'?pack(c):c)});
 result.push(pack(host.element('layout')));
 // Forecast top and inspected alternatives are distinct, with stale cancellation and cached-only fallback.
 state.status='playing';state.resources.parts=0;
 const radarPresenter=owner.radar??owner;
 const point={...p,x:state.base.x+1000,y:state.base.y,rank:0,risk:'favored',value:100,power:{full:10,roles:[{type:'melee',count:2,currentCount:2}]},facilities:[]};
 const alt={...point,id:10,x:point.x+1000,value:50,rank:1};
 const snapshot={reading:{tick:1},portals:[],stronghold:null,villages:[point,alt],deposits:[],threats:[],pads:[],power:{roles:[{currentCount:1}]}};
 const radar=view.radar;host.element('gate-layout').hidden=true;radar.choose('village/10');
 result.push(radarPresenter.forecastObjective(radar,snapshot,false));
 result.push(radarPresenter.mapContacts(snapshot,null,{point:alt}).map(c=>[c.key,c.recommended,c.label,c.distance]));
 radar.observeSignals(null,false);radarPresenter.updateScoutNotes(radar,snapshot,{});radar.observeSignals(snapshot.reading,true);
 const before={...point,power:{full:2,roles:[{type:'melee',count:1}]}};
 const after={...point,layout:[...point.layout],facilities:[{type:'radar',count:1}]};
 result.push(radarPresenter.scoutingChange(after,before));
 result.push(radarPresenter.forecastObjective(radar,snapshot,true));
 owner.goToFieldPoint('move',{x:25,y:45});result.push(calls);
 return result;
};
const result=await trace((v,f,h)=>new MinimapPanel(v,f,h)); assert.equal(createHash('sha256').update(JSON.stringify(result)).digest('hex'),'c688459d6b5cf49254f06b8e89cdfcbbd5b7cd9b1e164996b57339ea855b815e'); console.log('Map portal, language, SVG, contact rank, layout, forecast, scout and command trace unchanged',result.length);
