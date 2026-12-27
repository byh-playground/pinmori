import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const { ChallengeProfile } = await import('../src/challenge-profile.js');
const { LocalExpedition } = await import('../src/expedition-local-provider.js');
const writes = [];
let stored = { unlocked: ['ram'] };
const store = {
    async transact(key, update) {
        assert.equal(key, 'challenge-profile');
        const { value, write } = update(stored);
        if (write) { stored = structuredClone(value); writes.push(value.unlocked.join(',')); }
    },
};
const errors = [];
const profile = new ChallengeProfile(store, error => errors.push(error));
assert.deepEqual(await profile.read(), { unlocked: ['ram'] });
profile.observe({id: 1, mode: 'campaign', stats:{ challenges:{unlocked:['hammer']} }});
profile.observe({mode: 'campaign', multiplayer:{players:[1]}, stats:{challenges:{unlocked:['hammer']}}});
assert.equal(writes.length, 0);
profile.observe({id:0,mode:'campaign',stats:{challenges:{unlocked:['wire','no-such-id']}}});
await profile.flush();
assert.deepEqual(stored.unlocked,['ram','wire']);
const detached={unlocked:['hammer'],memory:{x:3},progress:{wire:0}};
assert.deepEqual(ChallengeProfile.inheritedUnlocks(detached,stored),['hammer','ram','wire']);
assert.deepEqual(detached,{unlocked:['hammer'],memory:{x:3},progress:{wire:0}});
const prior = {mode:'campaign',openWorld:{currentBoardId:0,boards:[{villages:[{id:0,stats:{challenges:detached}},{id:7}]}]}};
const projected = await profile.includeIn(prior);
assert.deepEqual(prior.openWorld.boards[0].villages[0].stats.challenges.unlocked,['hammer']);
assert.deepEqual(projected.openWorld.boards[0].villages[0].stats.challenges.unlocked,['hammer','ram','wire']);
assert.equal(projected.openWorld.boards[0].villages[1],prior.openWorld.boards[0].villages[1]);
const callbacks = {onWorld(){},onStatus(){},onApplied(){},onError:e=>errors.push(e)};
const run=new LocalExpedition({hidden:false,soloUnlocks:stored},callbacks);
const other=new LocalExpedition({hidden:false},callbacks);
try {
    assert.equal(run.local,true);
    assert.deepEqual(run.player.stats.challenges.unlocked,stored.unlocked);
    assert.deepEqual(other.player.stats.challenges.unlocked,[]);
    assert.equal(run.command({type:'recall'}),false);
    run.setLocalControl({playing:true,paused:false,speed:1});
    assert.equal(run.command({type:'repair'}),true);
    assert.equal(run.command({type:'repair'}),false);
    run.setLocalControl({playing:true,paused:true,speed:1});
    run.setHidden(true);
    assert.equal(run.command({type:'recall'}),false);
    assert.equal(run.connected,true);
    run.close();
    assert.equal(run.connected,false);
    assert.equal(other.connected,true);
    assert.equal(run.command({type:'repair'}),false);
    assert.deepEqual(errors,[]);
} finally {run.close();other.close();}
console.log('Verified profile union and detached unlock projection, solo run/queue ownership, pause, hide and isolated shutdown.');
