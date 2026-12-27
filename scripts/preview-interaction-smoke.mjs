import assert from 'node:assert/strict';
import { PreviewCommands, PreviewSession } from '../src/preview-session.js';
import { FacilityPlanningSession } from '../src/facility-interaction.js';
import { EXPEDITION_MANAGEMENT_COMMANDS } from '../src/multiplayer-protocol.js';

const a = new FacilityPlanningSession(), b = new FacilityPlanningSession();
assert(!a.active && !a.placing && a.type === 'barracks');
a.enterRoute('build', null, 'socket');
assert(a.active && a.placing && a.mode === 'place');
a.inspect([{ id: 3 }], 3);
assert.equal(a.id, 3);
a.rememberFrame({ zoom: 2 }, false);
assert.deepEqual(a.returnView, { zoom: 2, follow: false });
a.enterRoute('build', 'move', 'socket');
assert(a.placing);
a.enterRoute('build', 'manage', 'socket');
assert(!a.placing && a.active);
a.resetView();
assert.equal(a.id, null); assert.equal(a.returnView, null); assert.equal(b.type, 'barracks');
a.enterRoute('main', 'move', 'bad');
assert(!a.active && a.type === 'socket');
const gesture=a.gesture;
gesture.begin(2, { col:4, row:3 }); assert.equal(gesture.drag.pointerId,2);
const resolved=[];
const preview=(...args)=> { resolved.push(args); return { code:'parts' }; };
gesture.sample({ col:3,row:2,inBounds:true },true,()=>['coil'],preview,true);
assert.deepEqual(gesture.footprint,{ col:3,row:2,w:2,h:2,valid:true,machine:true });
assert.deepEqual(resolved,[['coil',3,2,2,2]]);
gesture.sample({inBounds:false},false,()=>{throw Error();},()=>{throw Error();},false);
assert.equal(gesture.footprint,null);
gesture.sample({ col:3,row:2,inBounds:true },true,()=>['coil'],()=>({code:'occupied'}),false);
assert(!gesture.footprint.valid);
gesture.finish(10,20); assert(!gesture.drag && gesture.footprint); assert.deepEqual(gesture.release,{x:10,y:20});
gesture.cancel(); assert(!gesture.drag&&!gesture.footprint&&!gesture.release && !b.gesture.footprint);

const queue=new PreviewCommands(EXPEDITION_MANAGEMENT_COMMANDS);
const intents=[
    {type:'move'}, {type:'repair'}, {type:'repair'}, {type:'demolish',buildingId:2},
    {type:'demolish',buildingId:2}, {type:'demolish',buildingId:5}, {type:'village-jump-aim',x:1},
    {type:'village-jump-aim',x:2}, {type:'village-jump'}, {type:'village-jump-aim',x:4}
];
for (const cmd of intents) queue.submit(cmd);
assert.deepEqual(queue.drain(),[intents[0],intents[1],intents[3],intents[5],intents[7],intents[8],intents[9]]);
for (const cmd of intents) queue.submit(cmd);
queue.cancelAim(); queue.releaseWorld();assert.deepEqual(queue.drain(),[intents[1],intents[3],intents[5]]);
queue.submit({type:'expand-village'}); queue.submit({type:'expand-village'}); assert.equal(queue.drain().length,1);
queue.submit({type:'moveFacility'}); queue.reset(); assert(!queue.has('moveFacility'));
const events=[];let state={ tick:3,base:{jump:true},openWorld:true }, previewScene=null, time=1;
const profile={ stage:'cpu' },s=new PreviewSession({tickRate:10,timing:{simulationStepMs:100,maxCatchupMs:240}},{
    commands:queue,now:()=>++time, state:()=>state,preview:()=>previewScene,metrics:{
        stage:(...args)=>events.push(args), count:label=>events.push(label)},
    profile,releaseWorldInput:()=>events.push('release'),stepGame:(current, inputs, dt, trace)=>{
        assert.strictEqual(current,state);assert.deepEqual(inputs,[{type:'repair'}]);assert.equal(dt,100);assert.strictEqual(trace,profile);
        current.base.jump=false;current.base.jumpReadyMs=7;current.tick++;
    },landed:()=>events.push('landed'),handleEvents:()=>events.push('events')
});
assert.deepEqual(s.profile,{tickRate:10,maxCatchupSteps:3});s.setSpeed(2);assert.equal(s.pace,.5);
s.releaseInput();queue.submit({type:'repair'});assert.deepEqual(s.advance(),{status:'advanced'});
assert.deepEqual(events,['release','landed','events',['simulation',1],'ticks']);
state.expeditionDisplay=true; assert.throws(()=>s.advance(),/Window loop may not advance/);
delete state.expeditionDisplay;state.mode='showcase';previewScene={scenario:{step(){state.tick++;events.push('showcase');}}};s.advance();
assert.deepEqual(events.slice(-3),['showcase',['simulation',1],'ticks']);
console.log('Preview/Worker authority guard, input queue equivalence, camera reset and construction footprint state passed.');
