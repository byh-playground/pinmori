import './lib/game-imports.mjs';
import assert from 'node:assert/strict';
const { FieldGuideSession, FieldCommandSelection } = await import('../src/field-guide-session.js');
const a = new FieldGuideSession(), b = new FieldGuideSession(), first = {}, next = {}, hidden = {}, restored = {};
a.observe(first); a.active.markJumped();
a.inheritView(first, next); a.observe(next);
assert(a.active.jumped && a.observes(next));
a.inheritView(hidden, restored);
a.observe(restored); assert.equal(a.active.jumped, false);
a.observe(next); assert(a.active.jumped);
a.observe(hidden, true); assert(a.completed(hidden)); assert(!a.completed(first));
assert(!b.completed(hidden));
const site = {key:'ore-12'}, calls = [];
a.inspect(site); assert.equal(a.inspected, site);
a.offerAction(() => calls.push('parts')); a.activate();
a.offerAction(() => calls.push('guide')); a.activate();
a.offerAction(null); a.activate(); a.leaveInspection();
assert.deepEqual(calls, ['parts','guide']); assert.equal(a.inspected, null); assert(!a.hasAction);
for (const [route, expected] of [['radar','socket'],['build','barracks'],[null,'barracks']]) {
    a.routeGrowth(route); assert.equal(a.growthFacility, expected);
}
const commands = new FieldCommandSelection();
commands.select('move'); assert.equal(commands.selected, 'move'); commands.reset(); assert.equal(commands.selected,'attack');
console.log('Per-campaign guide, snapshot inheritance, tracker action replacement, field command reset PASS');
