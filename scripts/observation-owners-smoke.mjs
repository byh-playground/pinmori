import assert from 'node:assert/strict';
import './lib/game-imports.mjs';
const { EncounterReport } = await import('../src/encounters.js');
const { PresentationTimelines } = await import('../src/simulation-output.js');
const { createGame } = await import('../src/sim.js');
const source = new EncounterReport(),
    other = new EncounterReport();
source.dealt('wire', 12);
source.dealt('wire', 5);
source.heal(4);
source.chain(3);
source.chain(1);
source.defended(9, false, 'shield');
source.defended(0, true, 'wire');
assert.equal(source.view.damage.get('wire'), 17);
assert.deepEqual([source.view.healed, source.view.chain, source.view.blocked, source.view.lastHit], [4, 3, 9, 'wire']);
assert.equal(other.view.damage.size, 0);
assert.equal(other.view.lastHit, null);
assert.deepEqual(structuredClone(source.view), source.view);
const a = createGame({ seed: 1729 }),
    b = createGame({ seed: 1729 });
const timeline = new PresentationTimelines(),
    different = new PresentationTimelines();
timeline.begin(a);
timeline.begin(b);
timeline.record(a, 'effect', { x: 5 }, { x: 1 }, 0, 37);
assert.equal(timeline.read(a).length, 1);
assert.equal(timeline.read(b).length, 0);
assert.equal(different.read(a).length, 0);
assert.throws(() => timeline.record(a, 'effect', {}, {}, 40, 40), /lifetime/);
timeline.begin(a);
assert.equal(timeline.read(a).length, 0);
console.log('Encounter report mutations, DTO projection and independent world/tick samples PASS');

const {DeckSave}=await import('../src/deck-save.js');
const {SaveNumbers}=await import('../src/save-numbers.js');
const {CONFIG,TIME,FP}=await import('../src/expedition-config.js');
const {CONFIG:publicConfig,TIME:publicClock,FP:publicScale}=await import('../src/sim.js');
assert.equal(publicConfig,CONFIG);
assert.equal(publicClock,TIME);
assert.equal(publicScale,FP);
SaveNumbers.remaining(TIME.start(150), 'edge', 150);
assert.throws(()=>SaveNumbers.remaining(TIME.start(150)+1,'edge',150),/edge/);
assert.throws(()=>SaveNumbers.remaining(0.5,'fractional',150),/fractional/);
assert.equal(DeckSave.launch({stage:0,moving:false,timeMs:0}),true);
assert.equal(DeckSave.launch({stage:0,moving:0,timeMs:0}),false);
assert.equal(DeckSave.launch({stage:0,moving:false,timeMs:-1}),false);
assert.equal(DeckSave.grid({stage:0,cols:42,rows:42,compactGrid:true},true),false);
console.log('Single config identity and original save boundaries PASS');
