import assert from 'node:assert/strict';
import './lib/game-imports.mjs';
import { SoloClientSession } from '../src/solo-client-session.js';

const { CampaignSlot } = await import('../src/campaign-slot.js');
const { CampaignSavePanel } = await import('../src/campaign-save-panel.js');
const { CampaignRecordTransfer } = await import('../src/campaign-record-transfer.js');
const { createGame, snapshotGame } = await import('@game/sim');

// A player retries a timed-out manual save, then imports a replacement twice.
const session = new SoloClientSession();
const settings = { language: 'en', volume: 50, muted: false };
let stored;
const slot = new CampaignSlot({
    async transact(key, operation) {
        const result = operation(stored);
        if (result.write) stored = result.value;
        return result.value;
    },
}, () => settings);
await slot.load();
const original = { campaign: snapshotGame(createGame({ seed: 1 })), close() {} };
session.launch(original);
session.promote(original);
const elements = {};
const notices = [];
let attempts = 0;
let started;
const host = {
    slot,
    element: (id) => (elements[id] ??= {}),
    tr: (ko, en) => en,
    toast: (message) => notices.push(message),
    appScenes: { get campaign() { return session.active.campaign; } },
    get campaignPending() { return !!session.pending; },
    settings: { snapshot: () => settings },
    frameWindow: { requestSave() {}, commitSave() {} },
    frameMetrics: { count() {} },
    async campaignSaveRecord() {
        if (++attempts === 1) throw new Error('Local expedition save timed out');
        return { campaign: session.active.campaign };
    },
    confirmAction: async () => true,
    launchCampaign(campaign) {
        const client = { campaign, close() {} };
        const ready = session.launch(client);
        started(client);
        return ready;
    },
};
const panel = new CampaignSavePanel(host);
const transfer = new CampaignRecordTransfer(null, host);
const log = console.error;
const errors = [];
try {
    console.error = (error) => errors.push(error.message);
    await panel.saveGame();
} finally {
    console.error = log;
}
assert.deepEqual(errors, ['Local expedition save timed out']);
assert.equal(slot.issue, null);
assert.equal(stored, undefined);
await panel.saveGame();
assert.equal(stored.campaign.seed, 1);

const text = JSON.stringify({ game: 'pin-village', version: 1, campaign: snapshotGame(createGame({ seed: 11 })) });
host.element('import-file').files = [{ size: text.length, text: async () => text }];
const overlay = host.element('result-overlay');
overlay.hidden = false;
for (const success of [false, true]) {
    const launching = new Promise((resolve) => { started = resolve; });
    const importing = transfer.importRecord();
    const client = await launching;
    await transfer.importRecord();
    await panel.saveGame();
    assert.equal(attempts, success ? 3 : 2);
    assert.equal(session.active, original);
    assert.equal(overlay.hidden, false);
    assert(!notices.includes('Expedition imported.'));
    if (success) session.promote(client);
    else session.fail(client);
    await importing;
    assert.equal(overlay.hidden, success);
    assert.equal(notices.includes('Expedition imported.'), success);
    assert.equal(host.element('import-button').disabled, false);
    await panel.saveGame();
    assert.equal(stored.campaign.seed, success ? 11 : 1);
}
slot.store.dispose();
console.log('Manual save retry, failed import recovery and first-frame import confirmation PASS');
