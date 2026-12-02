import assert from 'node:assert/strict';
import * as sim from '../src/sim.js';
import * as old from './baseline/src/sim.js';
const log = (name, data={}) => console.log('PASS:', name, JSON.stringify(data));
const tick = (s, api=sim, commands=[]) => api.stepGame(s, commands);
function run(s, pred, max=100, api=sim) {
    for (let i=0; i<max && !pred(); i++) {
        tick(s,api);
        assert.equal(s.status,'playing','fixture survives');
    }
    assert.ok(pred(), 'expected scenario state not reached');
}
function unit(s, sample, x, y, hp=1000, extra={}) {
    const u={...sample,x,y,homeX:x,homeY:y,hp,maxHp:hp,targetId:null,action:'idle',fireAcc:0,nodeId:null,carry:0,hitMs:0,attackMs:0,...extra};
    delete u.special; delete u.impact; delete u.fuseQueued; delete u.specialCooldown;
    return u;
}
function baseFixture(api=sim, gate=false) {
    const s=api.createGame({seed:271828});
    const templates={
        own:s.units.find(u=>u.villageId===0 && u.type==='melee'),
        loose:s.units.find(u=>u.villageId===null && !u.campId && u.type==='melee'),
        central:s.units.find(u=>u.campId==='central' && u.type==='melee'),
    };
    const g=s.villages.find(v=>v.gate===0);
    templates.resident=s.units.find(u=>u.villageId===g.id && u.type==='melee');
    s.villages.splice(1);
    if(gate){s.villages.push(g);g.productionPaused=true;g.resources.parts=0;g.queue=[];}
    Object.assign(s.base,{x:400,y:750,stage:2,cols:10,rows:6,radius:181,hp:4500,maxHp:4500,target:null,route:null,moving:false});
    s.order={type:'follow',x:400,y:750,targetId:null};
    s.productionPaused=true;s.resources={parts:10000,energy:100};s.energyCap=100;s.queue=[];
    s.research={expansion:true,megacity:true,industry:true,ranged:true,supportWeapons:true};
    s.nodes=[];s.projectiles=[];s.effects=[];s.events=[];
    s.units=[];
    return {s,templates,g};
}
function addTurret(api,s,type='capacitorTurret') {
    const col=type==='rapidTurret'?9:8,row=2;
    assert.ok(api.getBuildPreview(s,type,col,row).ok);
    api.applyCommand(s,{type:'build',buildingType:type,col,row});
    const gun=s.buildings.at(-1);
    gun.progress=1;gun.buildRemaining=0;gun.weapon.fireAcc=api.CONFIG.buildings[type].weapon.intervalMs*api.CONFIG.tickRate;
    return gun;
}
function villageFight(api) {
    const f=baseFixture(api,true);
    assert.ok(f.templates.resident);
    const defender=unit(f.s,f.templates.resident,1200,750,20000);
    f.s.units=[defender];
    const gun=addTurret(api,f.s);
    return {...f,defender,gun};
}
const a=villageFight(sim),b=villageFight(old);
for(let i=0;i<30;i++){tick(a.s);tick(b.s,old);if(i%10===9)console.log('TRACE gate',i+1,JSON.stringify({new:{x:a.defender.x,y:a.defender.y,target:a.defender.targetId,action:a.defender.action,impact:a.defender.impact,hp:a.defender.hp},old:{x:b.defender.x,y:b.defender.y,target:b.defender.targetId,action:b.defender.action,impact:b.defender.impact,hp:b.defender.hp},alert:a.s.combatAlerts}));}
assert.equal(a.defender.targetId,0);
assert.ok(a.defender.x<1100,'defender advances instead of remaining at gate');
assert.ok(a.defender.x<b.defender.x-80,'same seed and initial fixture improves reaction');
assert.equal(a.g.base.x,b.g.base.x);
assert.ok(a.s.combatAlerts['village:'+a.g.id]);
log('long-range gate defenders sortie, old/new comparison', {beforeX:b.defender.x,afterX:a.defender.x,gateX:a.g.base.x,attacker:a.defender.targetId});
const startHp=a.s.base.hp;
run(a.s,()=>a.s.base.hp<startHp || a.s.units.some(u=>u.villageId===0 && u.hp<u.maxHp),110);
log('defender reaches real combat and damages player',{baseHp:a.s.base.hp,startHp});
function guardFight(type='ranged') {
    const f=baseFixture();
    const source=unit(f.s,f.templates.own,650,755,10000,{type,radius:sim.CONFIG.units[type].radius,fireAcc:type==='ranged'?10000:0});
    const hit=unit(f.s,f.templates.central,type==='ranged'?840:920,755,5000);
    const rear=unit(f.s,f.templates.central,1110,790,5000,{id:++f.s.nextId});
    f.s.units=[source,hit,rear];
    sim.applyCommand(f.s,{type:'attack',x:hit.x,y:hit.y,targetId:hit.id});
    return {...f,source,hit,rear};
}
const c=guardFight();
run(c.s,()=>c.hit.hp<5000,30);
assert.ok(c.s.combatAlerts['camp:central']);
assert.equal(c.s.combatAlerts['camp:central'].sourceId,c.source.id);
run(c.s,()=>c.rear.targetId===c.source.id,10);
assert.ok(Math.hypot(c.source.x-1110,c.source.y-755)>sim.CONFIG.camps.central.leashRadius);
log('ordinary projectile shares distant shooter with unhit camp members',{shooter:c.source.id,otherTarget:c.rear.targetId,shooterX:c.source.x,guardHp:c.hit.hp});
// Preserve active group awareness through manual campaign export/import.
const saved=sim.snapshotGame(c.s);
const restored=sim.restoreGame(saved);
assert.deepEqual(restored.combatAlerts,saved.combatAlerts);
run(restored,()=>restored.units.find(u=>u.id===c.rear.id)?.targetId===c.source.id,10);
log('combat alert campaign save roundtrip');
// A fired special shell carries the real shooter; area damage triggers a group response.
const special=guardFight('artillery');
let shellSeen=false, impactSeen=false;
for(let i=0;i<45;i++){
    tick(special.s);
    if(special.s.projectiles.some(p=>p.special==='artillery'&&p.sourceId===special.source.id))shellSeen=true;
    if(special.s.effects.some(e=>e.type==='special-impact'&&e.attackKind==='artillery')){impactSeen=true;break;}
}
assert.ok(shellSeen&&impactSeen,'real artillery shot and impact');
assert.equal(special.s.combatAlerts['camp:central']?.sourceId,special.source.id);
log('special artillery impact preserves shooter awareness');
// Loose tutorial defenders, which previously had no camp counter-battery flag.
const loose=baseFixture();
const u=unit(loose.s,loose.templates.loose,1150,750,10000);
const u2=unit(loose.s,loose.templates.loose,1190,810,10000,{id:++loose.s.nextId});
loose.s.units=[u,u2];
addTurret(sim,loose.s);
run(loose.s,()=>u.targetId===0&&u2.targetId===0,12);
assert.ok(loose.s.combatAlerts['loose:0']);
log('loose defenders share long-range turret threat');
// Ranged defender, forced into close combat; should gain distance and deal damage.
const close=baseFixture();
const ranger=unit(close.s,close.templates.loose,1000,750,10000,{type:'ranged',radius:8,fireAcc:10000});
const fighter=unit(close.s,close.templates.own,960,750,10000,{type:'shield',radius:sim.CONFIG.units.shield.radius});
close.s.units=[ranger,fighter];
const startGap=Math.hypot(ranger.x-fighter.x,ranger.y-fighter.y);
let maxGap=startGap;
for(let i=0;i<18;i++){tick(close.s);maxGap=Math.max(maxGap,Math.hypot(ranger.x-fighter.x,ranger.y-fighter.y));}
console.log('TRACE spacing',JSON.stringify({startGap,maxGap,rangerX:ranger.x,fighterX:fighter.x,damage:10000-fighter.hp}));
assert.ok(maxGap>startGap+12,'ranger opens spacing against slower melee');
assert.ok(fighter.hp<10000,'ranger still shoots');
log('autonomous ranged spacing and damage',{startGap,maxGap,damage:10000-fighter.hp});
// Teleport fixture reproduces departure across disconnected boards; pursuit must stop.
c.s.unlockedBoard=5;
c.s.base.x=2600;c.s.base.y=750;c.s.base.target=null;c.s.base.route=null;
c.s.order={type:'follow',x:2600,y:750,targetId:null};
for(const p of c.s.units.filter(u=>u.villageId===0)){p.x+=2100;p.homeX+=2100;p.targetId=null;}
c.s.projectiles=[];
run(c.s,()=>c.rear.targetId===null,10);
for(let i=0;i<210;i++)tick(c.s);
assert.ok(!c.s.combatAlerts['camp:central']);
assert.equal(c.rear.targetId,null);
assert.equal(sim.getCampaignBoard(c.s,c.rear.x),0);
log('departed target not pursued across portal; alert expires');
// Legacy counter-battery saves load and migrate.
const legacy=old.createGame();
legacy.units.find(u=>u.campId==='central').turretProvoked=true;
const legacyRestored=sim.restoreGame(old.snapshotGame(legacy));
assert.equal(legacyRestored.combatAlerts['camp:central']?.sourceId,0);
assert.ok(!legacyRestored.units.some(u=>u.turretProvoked));
log('0.9.1 legacy guard state migrated');
// The stats, weapon ranges and tick cadence are unchanged.
assert.deepEqual(sim.CONFIG.units,old.CONFIG.units);
assert.deepEqual(sim.CONFIG.buildings,old.CONFIG.buildings);
assert.equal(sim.CONFIG.timing.aiIntervalMs,200);
assert.equal(sim.CONFIG.tickRate,10);
const duel=sim.createGame({mode:'duel',seed:777});
const player=sim.duelPlayer(duel,0);
tick(duel,sim,[{type:'recall',playerIndex:0}]);
assert.ok(player.recallRemaining>0);
const copy=sim.restoreDuel(sim.snapshotDuel(duel));
for(let i=0;i<35;i++){tick(duel);tick(copy);}
assert.deepEqual(sim.snapshotDuel(duel),sim.snapshotDuel(copy));
log('player recall, unchanged stats and duel deterministic restore');
