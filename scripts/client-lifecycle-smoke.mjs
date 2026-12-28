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
import { FieldPointers } from '../src/field-pointers.js';
const pointers = new FieldPointers(Math.hypot, 10),
    projection = [];
const camera = {
    zoomBy: (...args) => projection.push(['zoom', ...args]),
    pan: (...args) => projection.push(['pan', ...args]),
};
pointers.begin(1, 0, 0, 0);
assert(!pointers.move(1, 10, 0).dragged);
assert(pointers.move(1, 11, 0).dragged);
pointers.begin(2, 31, 0, 0);
pointers.markPinch();
assert(pointers.get(1).pinched);
pointers.projectPinch(camera);
pointers.move(2, 51, 0);
pointers.projectPinch(camera);
assert.deepEqual(projection, [
    ['zoom', 2, 31, 0],
    ['pan', 10, 0],
]);
pointers.suppress(2);
pointers.end(2);
pointers.release();
assert(pointers.consumeSuppressed(2));
assert(!pointers.consumeSuppressed(2));
assert.equal(pointers.size, 0);

await import('./preview-interaction-smoke.mjs');

await import('./minimap-owner-smoke.mjs');

import './player-settings-smoke.mjs';

await import('./ui-session-smoke.mjs');

await import('./field-guide-session-smoke.mjs');
import './solo-client-session-smoke.mjs';

await import('./main-presentation-session-smoke.mjs');
await import('./campaign-recovery-smoke.mjs');

await import('./application-scenes-smoke.mjs');

await import('./battle-admission-presentation-smoke.mjs');

await import('./screen-feedback-smoke.mjs');
await import('./field-command-view-smoke.mjs');
