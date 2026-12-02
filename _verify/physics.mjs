import assert from 'node:assert/strict';
import * as sim from '../src/sim.js';
import * as old from './baseline/src/sim.js';
const log=(name,data={})=>console.log('PASS:',name,JSON.stringify(data));
const speed=u=>Math.hypot(u.impact?.vxFP??0,u.impact?.vyFP??0)/100;
const dx=u=>(u.impact?.vxFP??0)/100;
const tick=(s,api=sim,commands=[])=>api.stepGame(s,commands);
function body(sample, x, y, type=sample.type, id=sample.id, extra={}) {
  const u={...sample,id,type,x,y,homeX:x,homeY:y,radius:sim.CONFIG.units[type].radius,
    hp:2000,maxHp:2000,dir:0,targetId:null,nodeId:null,carry:0,action:'idle',fireAcc:0,
    attackMs:0,hitMs:0,...extra};
  for(const k of ['impact','special','specialCooldown','fuseQueued','hitStopMs','hitStopCooldownMs','turretProvoked'])delete u[k];
  return u;
}
function scene(api=sim, targetType='melee', rear=false, both=false) {
  const s=api.createGame({seed:271828});
  const own=s.units.find(u=>u.villageId===0&&u.type==='melee');
  const hostile=s.units.find(u=>u.villageId===null&&!u.campId);
  s.villages.splice(1);s.productionPaused=true;s.queue=[];
  s.nodes=[];s.effects=[];s.events=[];s.projectiles=[];
  s.base.x=400;s.base.y=850;s.order={type:'follow',x:400,y:850,targetId:null};
  const a=body(own,800,750);
  const b=body(hostile,800+a.radius+sim.CONFIG.units[targetType].radius+1,750,targetType);
  const watcher=body(own,610,1080,'melee',++s.nextId,{formationSlot:12});
  a.targetId=b.id;a.fireAcc=api.CONFIG.units.melee.attackIntervalMs*api.CONFIG.tickRate;
  if(both){b.targetId=a.id;b.fireAcc=api.CONFIG.units.melee.attackIntervalMs*api.CONFIG.tickRate;}
  const c=rear?body(hostile,b.x+b.radius+9+3,750,'melee',++s.nextId):null;
  s.units=[a,b,watcher,...(c?[c]:[])];
  return {s,a,b,c,watcher};
}
// Separate free knockback from a rear-body collision: a reflected front body
// need not continue moving forward once it has transferred momentum.
const freeOld=scene(old),freeNew=scene(sim);
tick(freeOld.s,old);tick(freeNew.s);
const freeX=freeNew.b.x;
freeOld.s.aiAcc=0;freeNew.s.aiAcc=0;
tick(freeOld.s,old);tick(freeNew.s);
assert.ok(freeNew.b.x>freeX+5,'unobstructed hit travels forward');
assert.equal(freeOld.b.x,freeX);
log('unobstructed melee knockback compared on equal fixture',{oldX:freeOld.b.x,newX:freeNew.b.x,initialX:freeX});
const before=scene(old,'melee',true),after=scene(sim,'melee',true);
const start={a:after.a.x,b:after.b.x,c:after.c.x,watcher:after.watcher.x,watcherY:after.watcher.y};
tick(before.s,old);tick(after.s);
console.log('TRACE single',JSON.stringify({oldDamage:2000-before.b.hp,newDamage:2000-after.b.hp,oldImpact:speed(before.b),target:dx(after.b),recoil:dx(after.a),stops:[after.a.hitStopMs,after.b.hitStopMs],oldPos:before.b.x,newPos:after.b.x}));
assert.equal(2000-after.b.hp,2000-before.b.hp);
assert.ok(2000-after.b.hp>0);
assert.equal(speed(before.b),0);
assert.ok(dx(after.b)>50&&dx(after.a)<0);
assert.equal(after.a.hitStopMs,100);assert.equal(after.b.hitStopMs,100);
const watcher={x:after.watcher.x,y:after.watcher.y};
const hitAt=after.b.x;
after.s.aiAcc=0;tick(after.s);
console.log('TRACE chain',JSON.stringify({a:after.a.x,b:after.b.x,c:after.c.x,rearV:dx(after.c),rearHP:after.c.hp,watcher:[after.watcher.x,after.watcher.y],stops:[after.a.hitStopMs,after.b.hitStopMs]}));
assert.ok(Math.abs(after.b.x-hitAt)>1,'hit body moves or reflects after rear-body contact');
assert.ok(after.a.x<start.a,'attacker recoils');
assert.ok(after.c.x>start.c&&dx(after.c)>0,'rear ally receives physical impulse');
assert.equal(after.c.hp,2000,'collision does not invent damage');
assert.equal(after.s.tick,2);
assert.ok(Math.hypot(watcher.x-after.watcher.x,watcher.y-after.watcher.y)>0);
assert.equal(after.a.hitStopMs,0);assert.equal(after.b.hitStopMs,0);
log('ordinary melee damage unchanged, real recoil, friendly chain and local stop',{hitDamage:2000-after.b.hp,front:after.b.x-hitAt,rear:after.c.x-start.c,rearSpeed:dx(after.c),bystanderMoved:true});
// Stronger mass resists the same unblocked hit.
const light=scene(sim,'melee'),heavy=scene(sim,'shield');
tick(light.s);tick(heavy.s);
assert.equal(2000-light.b.hp,2000-heavy.b.hp);
assert.ok(speed(heavy.b)<speed(light.b)*0.6);
log('mass-dependent impact without double shield penalty',{light:speed(light.b),heavy:speed(heavy.b)});
// Both ready strikes in one tick may land; no array-order stagger cancellation.
const trade=scene(sim,'melee',false,true);tick(trade.s);
assert.ok(trade.a.hp<2000&&trade.b.hp<2000);
log('nonlethal simultaneous exchange',{aDamage:2000-trade.a.hp,bDamage:2000-trade.b.hp});
// A quiet friendly pair must not become dynamic just because it walks nearby.
const quiet=scene(sim);quiet.s.units=[quiet.a,quiet.watcher];
quiet.a.targetId=null;quiet.a.fireAcc=0;quiet.watcher.x=quiet.a.x+22;quiet.watcher.y=quiet.a.y;
for(let i=0;i<5;i++)tick(quiet.s);
assert.equal(speed(quiet.a),0);assert.equal(speed(quiet.watcher),0);
log('quiet friendly formation keeps soft contacts');
// Recovery without further hits: remove combat and leave both living.
after.s.units=after.s.units.filter(u=>u===after.a||u===after.watcher);
after.a.targetId=null;after.a.fireAcc=0;
for(let i=0;i<6;i++)tick(after.s);
assert.ok(!after.a.impact);assert.ok(!after.a.hitStopMs);
assert.ok(['walk','idle','return'].includes(after.a.action));
log('impact and local stop expire, steering returns');
// Actual ranged firing and projectile hit.
const ranged=scene(sim);
ranged.a.type='ranged';ranged.a.radius=8;ranged.a.fireAcc=10000;
ranged.b.x=950;ranged.b.homeX=950;ranged.a.targetId=ranged.b.id;
let shot=false,hit=false;
for(let i=0;i<15;i++){
 ranged.s.aiAcc=0;tick(ranged.s);
 if(ranged.s.projectiles.some(p=>p.sourceId===ranged.a.id))shot=true;
 if(ranged.b.hp<2000){hit=true;break;}
}
assert.ok(shot&&hit&&speed(ranged.b)>0);
log('ordinary ranged shot creates physical impact',{damage:2000-ranged.b.hp,speed:speed(ranged.b)});
// Real artillery warning, shell and area falloff. Keep targets in the initial pattern until detonation.
const area=scene(sim);
area.a.type='artillery';area.a.radius=sim.CONFIG.units.artillery.radius;area.a.fireAcc=0;
area.b.x=1040;area.b.homeX=1040;
const edge=body(area.b,1098,750,'melee',++area.s.nextId);
area.s.units.push(edge);
area.a.targetId=area.b.id;
let shell=false,blast=false;
for(let i=0;i<40;i++){
  area.s.aiAcc=0;area.a.fireAcc=0;tick(area.s);
  if(area.s.projectiles.some(p=>p.special==='artillery'))shell=true;
  if(area.s.effects.some(f=>f.type==='special-impact'&&f.attackKind==='artillery')){blast=true;break;}
}
console.log('TRACE area',JSON.stringify({shell,blast,centerHP:area.b.hp,edgeHP:edge.hp,centerSpeed:speed(area.b),edgeSpeed:speed(edge)}));
assert.ok(shell&&blast&&area.b.hp<2000&&edge.hp<2000);
assert.ok(speed(area.b)>speed(edge)&&speed(edge)>0);
log('artillery area impact falloff',{centerSpeed:speed(area.b),edgeSpeed:speed(edge)});
// Strong physical contact cannot cross a blocked portal border. Fixed terrain response.
const wall=scene(sim);
wall.s.units=[wall.a,wall.b];
wall.a.x=1763;wall.a.y=750;wall.a.homeX=1763;
wall.b.x=1782;wall.b.y=750;wall.b.homeX=1782;
wall.a.targetId=wall.b.id;
tick(wall.s);
for(let i=0;i<6;i++){wall.s.aiAcc=0;tick(wall.s);}
assert.ok(wall.b.x<=1800-wall.b.radius+0.01);
assert.equal(sim.getCampaignBoard(wall.s,wall.b.x),0);
log('blocked board boundary holds under knockback',{x:wall.b.x});
const save=scene(sim);tick(save.s);
const saved=sim.snapshotGame(save.s);
const loaded=sim.restoreGame(saved);
const restored=loaded.units.find(u=>u.id===save.b.id);
assert.deepEqual(restored.impact,save.b.impact);
assert.equal(restored.hitStopMs,100);
const legacy=sim.restoreGame(old.snapshotGame(old.createGame()));
assert.ok(legacy.units.length>0);
log('in-flight impact and legacy campaign save compatible');
// Deterministic replay with active combat and actual rollback snapshot.
const duel=sim.createGame({mode:'duel',seed:867});
const aVillage=sim.duelPlayer(duel,0),bVillage=sim.duelPlayer(duel,1);
const aUnit=duel.units.find(u=>u.villageId===aVillage.id&&u.type==='melee');
const bUnit=duel.units.find(u=>u.villageId===bVillage.id&&u.type==='melee');
Object.assign(aUnit,{x:1950,y:2000,targetId:bUnit.id,fireAcc:8000});
Object.assign(bUnit,{x:1969,y:2000,targetId:aUnit.id,fireAcc:8000});
tick(duel);
assert.ok(aUnit.impact&&bUnit.impact);
const copy=sim.restoreDuel(sim.snapshotDuel(duel));
for(let i=0;i<18;i++){tick(duel);tick(copy);}
assert.deepEqual(sim.snapshotDuel(duel),sim.snapshotDuel(copy));
log('active physical combat deterministic duel restore');
assert.deepEqual(sim.CONFIG.units,old.CONFIG.units);
assert.deepEqual(sim.CONFIG.buildings,old.CONFIG.buildings);
assert.equal(sim.CONFIG.tickRate,10);
log('physics scenario suite complete');
