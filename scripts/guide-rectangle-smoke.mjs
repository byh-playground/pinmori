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
const { CampaignBoards } = await import('@game/board-runtime');
const { ExpeditionGuide, GUIDE_STEPS } = await import('@game/guide');

const state = createGame({ mode: 'campaign', seed: 271828 });
const guide = new ExpeditionGuide();
const current = () => GUIDE_STEPS[guide.advance(state)]?.id;
function build({ type, col, row, w, h, cost }) {
    const before = state.resources.parts;
    assert.equal(getRectPreview(state, type, col, row, w, h).ok, true);
    applyCommand(state, { type: 'buildRect', buildingType: type, col, row, w, h });
    assert.equal(state.resources.parts, before - cost);
    assert.equal(state.buildings.at(-1).type, type);
}
assert.equal(current(), 'squad');
const squad = ExpeditionGuide.squadPlan(state);
assert.equal(squad.type, 'range');
assert.equal(squad.w * squad.h, 2);
const budget = state.resources.parts;
state.resources.parts = CONFIG.buildings.barracks.cost.parts;
assert.equal(ExpeditionGuide.squadPlan(state).type, 'barracks');
state.resources.parts = budget;
build(squad);
assert.equal(current(), 'jump');
guide.markJumped();
assert.equal(current(), 'hunt');

const opening = CampaignBoards.definition(state, 0).villages.find((site) => site.opening);
CampaignBoards.record(state, 0).ecology.villageSlots[opening.id].sequence = 2;
assert.equal(current(), 'radar');
state.resources.parts = CONFIG.buildings.radar.cost.parts + CONFIG.buildings.socket.cost.parts;
const first = guide.radarPlan(state);
build({ ...first, type: 'socket', w: 1, h: 1, cost: CONFIG.buildings.socket.cost.parts });
const next = guide.radarPlan(state);
assert.notDeepEqual(next, first);
assert.equal(next.w, 2);
assert.equal(next.h, 2);
assert.equal(next.cost, CONFIG.buildings.radar.cost.parts);
build(next);
assert.equal(current(), 'radar');
for (let i = 0; i < CONFIG.tickRate * 20 && current() === 'radar'; i++) stepGame(state);
assert.equal(current(), 'scout-fight');
console.log('Rectangle guide: starter squad, budget fallback, occupied radar slot, completion PASS');
// Scout identity is stable while a visible target moves; only confirmed victory closes the lesson.
const victim = { id: 12345, x: state.base.x + 40, y: state.base.y + 20, power: { full: 20 } };
const view = { reading: true, villages: [victim], power: { troops: 100 }, chunks: new Set() };
const target = guide.scoutRecommendation(state, view);
assert.equal(target.id, victim.id);
victim.x += 12;
assert.equal(guide.scoutRecommendation(state, view), target);
assert.equal(target.x, victim.x);
guide.commitScoutOrder(state, { x: target.x, y: target.y });
assert.equal(target.order.x, victim.x);
guide.observeScout({ ...view, villages: [], lastVictory: null });
assert.equal(current(), 'scout-fight');
guide.observeScout({ ...view, lastVictory: { id: target.id } });
assert.equal(current(), undefined);
assert.equal(guide.scout.won, true);
guide.announceScout(true);
assert.equal(guide.scout.announced, true);
guide.announceScout(false);
assert.equal(guide.scout.announced, false);
assert.equal(new ExpeditionGuide(true).step, GUIDE_STEPS.length);
console.log('Scout lock, movement, order, victory and completion ownership PASS');
