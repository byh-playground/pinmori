import assert from 'node:assert/strict';
import { ApplicationScenes, WindowActivation } from '../src/application-scenes.js';
import { MusicBedSession } from '../src/music-bed-session.js';
const scenes = new ApplicationScenes(),
    other = new ApplicationScenes();
const trace = [],
    scenario = {
        dispose() {
            trace.push('dispose');
        },
    };
const solo = { mode: 'campaign', tick: 1 },
    next = { mode: 'campaign', tick: 2 },
    demo = { mode: 'showcase' },
    online = { mode: 'multiplayer' };
assert.equal(scenes.state, undefined);
assert.equal(scenes.campaign, null);
assert.equal(scenes.preview, undefined);
scenes.preparePreview(300);
assert.equal(scenes.previewSize, 300);
scenes.display(demo);
scenes.installPreview(scenario, true);
assert.equal(scenes.state, demo);
assert.equal(scenes.preview.scenario, scenario);
scenes.discardPreview();
assert.deepEqual(trace, ['dispose']);
assert.equal(scenes.preview, null);
scenes.activateCampaign(solo, (model) => {
    assert.equal(scenes.state, solo);
    assert.equal(scenes.campaign, null);
    assert.equal(model, solo);
});
assert.equal(scenes.campaign, solo);
scenes.receiveCampaign(next);
assert.equal(scenes.state, next);
assert.equal(scenes.campaign, next);
scenes.receiveFrame(online);
assert.equal(scenes.state, online);
assert.equal(scenes.campaign, next);
scenes.closeMultiplayer();
assert.equal(scenes.state, null);
scenes.receiveFrame(solo);
assert.equal(scenes.campaign, solo);
scenes.closeMultiplayer();
assert.equal(scenes.state, solo);
assert.equal(other.state, undefined);
assert.equal(other.previewSize, 100);

const host = new WindowActivation();
assert.equal(host.resumeShowcase(), false);
host.pauseShowcase();
assert(host.showcasePaused);
assert(host.resumeShowcase());
assert(!host.showcasePaused);
const saved = Promise.resolve(42);
host.saveRequested(saved);
assert.equal(await host.pendingSave, 42);

const audioTrace = [];
const audio = {
    context: { state: 'suspended' },
    setBuffer(k, v) {
        audioTrace.push(['buffer', k, v]);
    },
    startBed(k, o) {
        audioTrace.push(['start', k, o]);
        return {
            stop(v) {
                audioTrace.push(['stop', v]);
            },
        };
    },
};
const bed = new MusicBedSession(audio, (context) => {
    assert.equal(context, audio.context);
    audioTrace.push(['compose']);
    return 17;
});
const ready = { stopped: false, debug: false, hidden: false, muted: false, volume: 50 };
bed.sync(ready);
assert.deepEqual(audioTrace, []);
audio.context.state = 'running';
for (const flag of ['debug', 'hidden', 'muted']) bed.sync({ ...ready, [flag]: true });
bed.sync({ ...ready, volume: 0 });
assert.deepEqual(audioTrace, []);
bed.sync(ready);
bed.sync(ready);
bed.sync({ ...ready, muted: true });
bed.sync({ ...ready, stopped: true });
bed.sync({ ...ready, stopped: true });
bed.sync(ready);
assert.deepEqual(audioTrace, [
    ['compose'],
    ['buffer', 'score', 17],
    ['start', 'score', { fadeMs: 250 }],
    ['stop', 0],
    ['start', 'score', { fadeMs: 250 }],
]);
console.log('App execution-model selection, host activation and existing score-bed lifecycle PASS');
