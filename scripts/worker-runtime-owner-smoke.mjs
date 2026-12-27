import assert from 'node:assert/strict';
import './lib/game-imports.mjs';
const { createSimulationRuntime, ExpeditionRuntime } = await import('../src/expedition-runtime.js');
const events = [],
    boundaries = [];
const io = {
    emit(message) {
        events.push(message);
    },
    emitFrameBoundary(message) {
        boundaries.push(message);
    },
    publish() {
        return false;
    },
};
const runtime = createSimulationRuntime(io, { hidden: true });
try {
    assert.ok(runtime instanceof ExpeditionRuntime);
    assert.ok(boundaries.some((e) => e.type === 'playable'));
    const { command } = runtime; // GameKit is free to call its entry callbacks detached.
    command({ type: 'save', requestId: 10 });
    const receipt = events.find((e) => e.type === 'save');
    assert.equal(receipt.requestId, 10);
    command({ type: 'visibility', hidden: false });
    const revision = boundaries.find((e) => e.type === 'playable').revision;
    command({ type: 'observe', requestId: 12, kind: 'invalid-test-query', revision: revision - 1 });
    assert.ok(!events.some((e) => e.type === 'observation'));
    command({ type: 'end-expedition' });
    command({ type: 'save', requestId: 13 });
    assert.ok(events.some((e) => e.type === 'expedition-ended'));
    assert.ok(!events.some((e) => e.requestId === 13));
} finally {
    const { close } = runtime;
    close();
    close();
}
console.log('Named GameKit adapter, fresh scene, detached callbacks, stale revision, idempotent close PASS.');
