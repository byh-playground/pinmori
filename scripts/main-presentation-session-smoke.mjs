import assert from 'node:assert/strict';
import './lib/game-imports.mjs';
const { ExpeditionGuide } = await import('../src/guide.js');
const { FacilityPlanningSession } = await import('../src/facility-interaction.js');
const { DefeatCinematic } = await import('../src/defeat-cinematic.js');
const { FieldPointers } = await import('../src/field-pointers.js');
const { PresentationFrames, FieldCameraSession } = await import('../src/client-lifecycle.js');
const { PreviewSession } = await import('../src/preview-session.js');
const { GameRenderer } = await import('../src/renderer.js');

const guide = new ExpeditionGuide();
let calls = [];
const target = { point: { x: 4, y: 8 }, node: { id: 23 } };
const input = { id: 23, tick: 8, target };
guide.setSalvage(input);
assert(guide.hasSalvage);
const lookup = (id) => {
    calls.push(id);
    return null;
};
assert.equal(guide.refreshSalvage(8, lookup), target);
assert.equal(guide.refreshSalvage(9, lookup), null);
assert.equal(guide.refreshSalvage(9, lookup), null);
assert.deepEqual(calls, [23]);
assert.equal(input.tick, 8);
assert.equal(input.target, target);
assert.equal(new ExpeditionGuide().refreshSalvage(9, lookup), null);

const planning = new FacilityPlanningSession();
planning.guideDemolition(15, 'socket');
planning.enterRoute('build', 'manage', 'socket');
planning.inspect([{ id: 15 }], 15);
assert.equal(planning.consumeGuidedDemolition(16), null);
assert.equal(planning.consumeGuidedDemolition(15), 'socket');
assert.equal(planning.consumeGuidedDemolition(15), null);
planning.guideDemolition(15, 'socket');
planning.enterRoute('build', 'place', 'socket');
planning.enterRoute('build', 'manage', 'socket');
assert.equal(planning.consumeGuidedDemolition(15), null);

const camera = new FieldCameraSession(),
    cameraOther = new FieldCameraSession();
assert(camera.following);
camera.manual();
assert.equal(camera.following, false);
assert(cameraOther.following);
camera.restore(true);
assert(camera.following);
camera.restore(false);
assert.equal(camera.following, false);
camera.resume();
assert(camera.following);
const pointers = new FieldPointers(Math.hypot, 10);
const world = { x: 41, y: 73 };
pointers.hover(world);
assert.equal(pointers.renderHover, world);
pointers.hoverCell(1, 2);
assert.deepEqual(pointers.renderHover, { col: 1, row: 2 });
pointers.clearCell();
assert.equal(pointers.renderHover, world);
pointers.clearHover();
assert.equal(pointers.renderHover, null);
assert.equal(pointers.hoveredCell, null);

let nextId = 0;
const scheduled = new Map(),
    cancelled = [],
    painted = [];
const frames = new PresentationFrames(
    (cb) => {
        const id = ++nextId;
        scheduled.set(id, cb);
        return id;
    },
    (id) => {
        cancelled.push(id);
        scheduled.delete(id);
    },
);
let legacyFrame = 0,
    legacyHud = 0;
for (const t of [0, 5, 10, 10, 9, 95, 96, 400, 411, 300, 450]) {
    const delta = legacyFrame ? Math.min(40, Math.max(0, t - legacyFrame)) : 16;
    legacyFrame = t;
    assert.equal(frames.renderDelta(t, 40, 16), delta);
    const due = t - legacyHud > 80;
    if (due) legacyHud = t;
    assert.equal(frames.hudDue(t, 80), due);
}
frames.invalidateHud();
assert(frames.hudDue(81, 80));
frames.resetRenderClock();
assert.equal(frames.renderDelta(900, 40, 16), 16);
frames.requestLayout(() => painted.push('lost'));
assert(frames.layoutPending);
frames.requestLayout(() => {
    assert(!frames.layoutPending);
    painted.push('latest');
});
assert.deepEqual(cancelled, [1]);
scheduled.get(2)();
assert.deepEqual(painted, ['latest']);
assert(!frames.layoutPending);

const clip = new DefeatCinematic(1050),
    seat = {};
assert.equal(clip.update(seat, 7, 'playing', 10, true), false);
assert.equal(clip.update(seat, 7, 'defeat', 20, true), true);
clip.beginEffect({ id: 7, type: 'ic-collapse', ageMs: 0 });
const effect = clip.effectFrame();
assert.equal(effect.ageMs, 0);
clip.update(seat, 7, 'defeat', 500, true);
assert.equal(clip.effectFrame(), effect);
assert.equal(effect.ageMs, 480);
clip.update(seat, 7, 'defeat', 1070, true);
assert.equal(clip.effectFrame(), null);
assert(clip.clearEffect());
assert(!clip.clearEffect());
clip.reset();
assert.equal(clip.effectFrame(), null);

const preview = new PreviewSession({ tickRate: 10, timing: { simulationStepMs: 100, maxCatchupMs: 240 } }, {});
assert.equal(preview.speed, 1);
preview.toggleSpeed();
assert.equal(preview.speed, 2);
assert.equal(preview.pace, 0.5);
preview.toggleSpeed();
assert.equal(preview.speed, 1);
const cameraTrace = [];
const renderer = {
    camera: { zoom: 1 },
    focus(x, y, instant) {
        cameraTrace.push(this.camera.zoom, x, y, instant);
    },
};
GameRenderer.prototype.focusAtZoom.call(renderer, 17, 25, 0.75);
assert.deepEqual(cameraTrace, [0.75, 17, 25, true]);
console.log(
    'Main presentation session: guide cache, demolition, pointer/zoom/clock, preview speed, cinematic effect ownership PASS',
);

await import("./minimap-panel-owner-smoke.mjs");
await import("./browser-host-owners-smoke.mjs");
