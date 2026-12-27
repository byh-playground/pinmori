import './lib/game-imports.mjs';
import assert from 'node:assert/strict';
const {FieldInputController}=await import('../src/field-input-controller.js');
const {ExpeditionObjectiveView}=await import('../src/expedition-objective-view.js');
const {ExplorationContacts}=await import('../src/exploration.js');
const {GuideTargeting}=await import('../src/guide-targeting.js');
const {createGame,getWorldPortals}=await import('@game/sim');
const world=createGame({seed:271828});const view=ExplorationContacts.observe(world);const node={};const log=[];
const field={appScenes:{state:world},fieldRoutes:['play','build'],screenSession:{screen:'play'},defeatCinematic:{active:false},resourcePanel:{focus:null},
 element:()=>node,fieldCommands:{selected:'move'},scenePaused:()=>false,multiplayerMode:()=>true,
 multiplayerSession:{connection:{noteMoveBlocked:why=>log.push(why)}},renderer:{screenToWorld:(x,y)=>({x,y}),pickHostile:()=>null},
 fieldCamera:{resume:()=>log.push('resume')},fieldPointers:{hover(){}},issue:cmd=>log.push(cmd),openConstructionCell:()=>false};
const previous=globalThis.document;globalThis.document={hidden:false,elementFromPoint:()=>node};
try {
 const controller=new FieldInputController(field); const px=world.base.x,py=world.base.y;controller.pointCommand(px,py);assert.deepEqual(log.pop(),{type:'move',x:px,y:py});
 field.fieldCommands.selected='attack';field.renderer.pickHostile=()=>({id:41,x:px,y:py,part:0});controller.pointCommand(px,py);assert.deepEqual(log.pop(),{type:'attack',x:px,y:py,targetId:41,targetPart:0});
 field.renderer.pickHostile=()=>null;controller.pointCommand(px,py);assert.deepEqual(log.pop(),{type:'attack',x:px,y:py});
 const portal=getWorldPortals(world)[0];assert.ok(portal);field.appScenes.state={expeditionDisplay:true,exploration:{portals:[portal]}};controller.pointCommand(portal.x,portal.y);assert.equal(log.pop(),'resume');assert.deepEqual(log.pop(),{type:'portal',to:portal.to});
 field.fieldCommands.selected='move';globalThis.document.hidden=true;controller.pointCommand(px,py);assert.equal(log.pop(),'tap-not-on-field');globalThis.document.hidden=false;
 field.scenePaused=()=>true;controller.pointCommand(px,py);assert.equal(log.pop(),'scene-paused');field.scenePaused=()=>false;
 field.fieldCommands.selected='attack';field.openConstructionCell=()=>true;controller.pointCommand(px,py,true);assert.equal(log.length,0);
 const raw={base:{x:2,y:3,target:{}},order:{type:'follow',x:7,y:9},nodes:[{id:1,x:60,y:3,parts:3},{id:2,x:2,y:9,parts:1},{id:3,x:1,y:3,parts:0},{id:4,x:1,y:3,parts:1}]};
 const goal=new ExpeditionObjectiveView({appScenes:{state:raw},fieldObjectives:{tracked:{kind:'deposit',x:1,y:2,moveX:7,moveY:9}},usesBoardMinimap:()=>true,sees:n=>n.id!==4});
 assert.deepEqual(new GuideTargeting({state:()=>raw,usesBoardMinimap:()=>true,sees:n=>n.id!==4}).nearbySalvage().map(n=>n.id),[2,1]);assert.deepEqual(raw.nodes.map(n=>n.id),[1,2,3,4]);assert.equal(goal.movingToGoal({kind:'scout',point:{x:7,y:9}}),true);
 assert.equal(goal.movingToGoal({kind:'deposit',point:{x:1,y:2}}),true);assert.equal(goal.movingToGoal({kind:'deposit',point:{x:8,y:2}}),false);
 raw.order={type:'attack',x:7,y:9,targetId:2};assert.equal(goal.movingToGoal({kind:'gate',point:{x:7,y:9}}),true);assert.equal(goal.movingToGoal({kind:'fight',point:{id:2}}),true);
} finally {if(previous===undefined)delete globalThis.document;else globalThis.document=previous;}
console.log('Pinmori pointer command, part-zero attack, portal priority, hit predicates, sorted salvage and objective order matching PASS');
