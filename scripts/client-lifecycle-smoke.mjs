import assert from 'node:assert/strict';
import { ExpeditionLobbyEntry, GameFrameWindow, ConfirmationChoice } from '../src/client-lifecycle.js';
const lobby = new ExpeditionLobbyEntry(),
    other = new ExpeditionLobbyEntry();
const generation = lobby.begin();
assert(lobby.pending && !other.pending);
lobby.close({ diagnostics: () => ({ confirmedTick: 52 }) });
assert(!lobby.isCurrent(generation) && !lobby.pending);
assert.deepEqual(lobby.lastNetwork, { confirmedTick: 52 });
const retry = lobby.begin();
assert(lobby.isCurrent(retry));
lobby.admitted();
assert.equal(lobby.lastNetwork, null);
lobby.begin();
lobby.reject();
assert(!lobby.pending);
const order = [],
    callbacks = [];
const frames = new GameFrameWindow(
    {
        clear() {
            order.push('clear');
        },
        beginFrame(t) {
            order.push(t);
        },
        endFrame() {
            order.push('end');
        },
    },
    (fn) => callbacks.push(fn),
);
frames.requestSave();
assert.deepEqual(frames.storage, { policy: 'manual-only', manualSaveRequests: 1, manualSaveCommits: 0 });
frames.commitSave();
frames.request(() => {
    throw new Error('draw');
});
frames.restart();
assert.throws(() => callbacks.shift()(13), /draw/);
frames.request(() => order.push('draw'));
callbacks.shift()(32);
assert.deepEqual(order, ['clear', 13, 'end', 32, 'draw', 'end']);
const dialog = new ConfirmationChoice();
const choice = dialog.wait().then((v) => {
    assert.equal(order.at(-1), 'resume');
    return v;
});
assert(dialog.pending);
dialog.finish(true, () => {
    assert(!dialog.pending);
    order.push('resume');
});
assert.equal(await choice, true);
console.log(
    'Independent join ownership, stale response discard, frame reset/save accounting and confirmation ordering pass.',
);
