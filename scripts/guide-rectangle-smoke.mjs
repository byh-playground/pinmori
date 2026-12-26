// Reuse the GameKit pin verified by npm run prepare:relay.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const sdk = process.env.PINMORI_GAMEKIT_DIR || resolve(root, '.qa-gamekit');
registerHooks({
    resolve(spec, context, next) {
        if (spec.startsWith('@game/')) {
            const url = pathToFileURL(resolve(root, 'src', spec.slice(6) + '.js'));
            return { url: url.href, shortCircuit: true };
        }
        if (spec.startsWith('@gamekit/')) {
            const url = pathToFileURL(resolve(sdk, spec.slice(9) + '.js'));
            return { url: url.href, shortCircuit: true };
        }
        return next(spec, context);
    },
});

const { createGame, applyCommand, getRectPreview, CONFIG, stepGame } = await import('@game/sim');
const { createGuide, advanceGuide, GUIDE_STEPS, squadPlan, radarPlan } = await import('@game/guide');

const state = createGame({ mode: 'campaign', seed: 271828 });
const guide = createGuide();
const current = () => GUIDE_STEPS[advanceGuide(guide, state)]?.id;
function build({ type, col, row, w, h, cost }) {
    const before = state.resources.parts;
    assert.equal(getRectPreview(state, type, col, row, w, h).ok, true);
    applyCommand(state, { type: 'buildRect', buildingType: type, col, row, w, h });
    assert.equal(state.resources.parts, before - cost);
    assert.equal(state.buildings.at(-1).type, type);
}
assert.equal(current(), 'squad');
const squad = squadPlan(state);
assert.equal(squad.type, 'range');
assert.equal(squad.w * squad.h, 2);
const budget = state.resources.parts;
state.resources.parts = CONFIG.buildings.barracks.cost.parts;
assert.equal(squadPlan(state).type, 'barracks');
state.resources.parts = budget;
build(squad);
assert.equal(current(), 'jump');
guide.jumped = true;
assert.equal(current(), 'hunt');

guide.step = GUIDE_STEPS.findIndex(step => step.id === 'radar');
state.resources.parts = CONFIG.buildings.radar.cost.parts + CONFIG.buildings.socket.cost.parts;
const first = radarPlan(state, guide);
build({ ...first, type: 'socket', w: 1, h: 1, cost: CONFIG.buildings.socket.cost.parts });
const next = radarPlan(state, guide);
assert.notDeepEqual(next, first);
assert.equal(next.w, 2);
assert.equal(next.h, 2);
assert.equal(next.cost, CONFIG.buildings.radar.cost.parts);
build(next);
assert.equal(current(), 'radar');
for (let i = 0; i < CONFIG.tickRate * 20 && current() === 'radar'; i++) stepGame(state);
assert.equal(current(), 'scout-fight');
console.log('Rectangle guide: starter squad, budget fallback, occupied radar slot, completion PASS');
