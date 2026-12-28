import './lib/game-imports.mjs';
import assert from 'node:assert/strict';
const { memoryAdapter } = await import('@gamekit/save');
const { CampaignSlot } = await import('../src/campaign-slot.js');
const { createGame, snapshotGame, restoreGame, isOutdatedCampaignSave, OUTDATED_SAVE } = await import('@game/sim');
const settings = { language: 'ko', muted: true, volume: 17, musicVolume: 29 };
const raw = adapter => adapter.transact('player', value => ({ value, write: false }));
const memory = memoryAdapter();
const a = new CampaignSlot(memory, () => settings), b = new CampaignSlot(memory, () => settings);
await a.load(); await b.load();
assert.equal(await raw(memory), undefined, 'boot/read may never create a saved campaign');
const campaign = snapshotGame(createGame({seed: 271828}));
await a.write({campaign}, settings);
const saved = await raw(memory);
assert.equal(saved.revision, 1);
assert.deepEqual(a.campaign, campaign);
assert.ok(Number.isFinite(a.savedAt));
await assert.rejects(()=>b.write(null, settings), error => error.kind === 'conflict');
assert.deepEqual(await raw(memory), saved);
const prior = {schema:1,revision:13,campaign:{mode:'campaign',schema:5},settings,savedAt:100,firstExpeditionGuideComplete:true};
const oldStore = memoryAdapter({player:prior}), old = new CampaignSlot(oldStore, () => settings);
await old.load();
assert.equal(old.outdated,true);
assert.equal(old.campaign,null);
assert.deepEqual(await raw(oldStore),prior);
await old.removeOutdated();
const cleared = await raw(oldStore);
assert.equal(cleared.campaign,null);
assert.equal(cleared.revision,14);
assert.deepEqual(cleared.settings,settings);
assert.ok(!('savedAt' in cleared) && !('firstExpeditionGuideComplete' in cleared));
a.store.dispose(); b.store.dispose(); old.store.dispose();
// Seed 1's sleeping giants, recorded from 3454653 and 54099a1.
// Both builds wrote schema 30, generation 11. Giant 4 had rounded maximum HP.
for (const [version, stats] of [
    ['0.74.0', { 1: [22, 1100], 2: [26, 2400], 4: [24, 850], 6: [20, 1000] }],
    ['0.74.22', { 1: [44, 1925], 2: [52, 4200], 4: [48, 1488], 6: [40, 1750] }],
]) {
    const snapshot = snapshotGame(createGame({ seed: 1 }));
    const giants = Object.values(snapshot.openWorld.boards[0].ecology.sleeping).flat().filter(unit => unit.boss);
    assert.equal(giants.length, 4);
    for (const unit of giants) {
        [unit.radius, unit.maxHp] = stats[unit.giant];
        unit.hp = unit.maxHp;
    }
    assert.throws(() => restoreGame(snapshot), { message: OUTDATED_SAVE });
    const record = { ...prior, campaign: snapshot };
    const adapter = memoryAdapter({ player: record });
    const slot = new CampaignSlot(adapter, () => settings);
    await slot.load();
    assert.equal(slot.outdated, true, version);
    assert.equal(slot.campaign, null);
    assert.deepEqual(await raw(adapter), record);
    await slot.removeOutdated();
    assert.deepEqual(await raw(adapter), cleared);
    slot.store.dispose();

    giants[0].maxHp++;
    assert.equal(isOutdatedCampaignSave(snapshot), false);
    assert.throws(() => CampaignSlot.validate(record));
}
console.log('Campaign slot: absent read, explicit write, concurrent tab conflict and confirmed old-save removal PASS');
