import assert from 'node:assert/strict';
import { CONFIG, createGame, applyCommand, stepGame, getBuildPreview, getCampaignBoard, getWorldPortals, snapshotGame, restoreGame, snapshotDuel, restoreDuel } from '../src/sim.js';
import { createGuide, observeGuideCommand, advanceGuide, campaignTrainingReady } from '../src/guide.js';
import * as baseline from './baseline/src/sim.js';
const pass = (name) => console.log('PASS: ' + name);
const owned = (state) => state.units.filter((u) => u.villageId === 0 && u.hp > 0);
const tick = (s, commands = []) => stepGame(s, commands);
function stepUntil(s, predicate, max = 100) {
    for (let i = 0; i < max && !predicate(); i++) {
        tick(s);
        assert.equal(s.status, 'playing', 'campaign failed during scenario');
    }
    assert.ok(predicate(), 'scenario did not reach expected state');
}
function prep(s) {
    // Give the tutorial fixture resources without bypassing research/build/production commands.
    s.resources.parts = 10000;
    s.resources.energy = s.energyCap;
    // Do not fight unrelated guards during the instructional fixture.
    s.units = s.units.filter((u) => u.villageId === 0 || u.campId === 'central');
    s.villages.splice(1);
}
const s = createGame();
assert.equal(getWorldPortals(s).length, 1);
assert.equal(getWorldPortals(s)[0].locked, true);
const start = { x: s.base.x, y: s.base.y };
tick(s, [{ type: 'portal', to: 1 }]);
assert.equal(getCampaignBoard(s), 0);
assert.equal(s.unlockedBoard, 0);
assert.ok(s.events.some(e => e.type === 'warning'));
const guide = createGuide();
applyCommand(s, { type: 'attack', x: start.x + 30, y: start.y });
observeGuideCommand(guide, 'attack');
applyCommand(s, { type: 'recall' });
observeGuideCommand(guide, 'recall');
assert.equal(advanceGuide(guide, s), 2);
prep(s);
applyCommand(s, { type: 'research', id: 'expansion' });
assert.ok(s.research.expansion);
let cell;
for (let row = 0; row < s.base.rows && !cell; row++) {
    for (let col = 0; col < s.base.cols; col++) {
        if (getBuildPreview(s, 'lab', col, row).ok) { cell = { col, row }; break; }
    }
}
assert.ok(cell, 'lab has a legal cell');
applyCommand(s, { type: 'build', buildingType: 'lab', ...cell });
stepUntil(s, () => s.buildings.some(b => b.type === 'lab' && b.progress >= 1), 120);
applyCommand(s, { type: 'research', id: 'ranged' });
assert.ok(s.research.ranged);
applyCommand(s, { type: 'ratios', values: { worker: 20, melee: 0, ranged: 80 } });
stepUntil(s, () => owned(s).some(u => u.type === 'ranged'), 160);
assert.equal(s.unlockedBoard, 0, 'central guard must still block portals');
assert.equal(campaignTrainingReady(s), false);
for (const u of s.units) if (u.campId === 'central') u.hp = 0;
stepUntil(s, () => s.unlockedBoard === 5, 30);
assert.equal(advanceGuide(guide, s), 6);
assert.equal(getWorldPortals(s)[0].locked, false);
pass('training commands, lab, ranged production, locked until central guard clear');
applyCommand(s, { type: 'production', paused: true });
// Start the following transitions from near the entrance, not from a fabricated destination.
function approach(s, target, distance = 40) {
    const p = getWorldPortals(s).find(p => p.to === target);
    assert.ok(p && !p.locked, 'portal connection ' + getCampaignBoard(s) + ' -> ' + target);
    const old = { x: s.base.x, y: s.base.y };
    const point = { x: p.x - distance, y: p.y };
    Object.assign(s.base, point, { target: null, route: null, moving: false });
    s.order = { type: 'follow', ...point, targetId: null };
    for (const u of owned(s)) {
        u.x += point.x - old.x;
        u.y += point.y - old.y;
        const b = CONFIG.boards[p.from];
        u.x = Math.min(b.x + b.w - u.radius - 1, Math.max(b.x + u.radius + 1, u.x));
        u.y = Math.min(b.h - u.radius - 1, Math.max(u.radius + 1, u.y));
        u.targetId = null;
        u.nodeId = null;
    }
    return p;
}
const originalIds = owned(s).map(u => u.id);
const first = approach(s, 1);
applyCommand(s, { type: 'portal', to: 1 });
const inTransit = snapshotGame(s);
assert.equal(inTransit.villages[0].base.target, null);
assert.equal(inTransit.villages[0].recallRemaining, 0);
applyCommand(s, { type: 'recall' });
tick(s);
assert.equal(getCampaignBoard(s), 0);
applyCommand(s, { type: 'portal', to: 1 });
stepUntil(s, () => getCampaignBoard(s) === 1, 100);
assert.ok(owned(s).every(u => getCampaignBoard(s, u.x) === 1));
assert.ok(originalIds.every(id => owned(s).some(u => u.id === id)));
pass('portal approach, cancel, snapshot cancellation and first transfer');
let w = restoreGame(snapshotGame(s));
assert.equal(getCampaignBoard(w), 1);
assert.ok(w.portalWorld);
assert.equal(w.unlockedBoard, 5);
pass('portal save roundtrip');
for (const to of [2, 4, 5, 4, 3, 1, 3, 4, 2, 1, 0]) {
    const from = getCampaignBoard(w);
    approach(w, to, 0);
    // Keep the fixture alive while checking actual destination geometry and first-entry content.
    w.base.hp = w.base.maxHp;
    tick(w, [{ type: 'portal', to }]);
    stepUntil(w, () => getCampaignBoard(w) === to, 20);
    assert.ok(owned(w).every(u => getCampaignBoard(w, u.x) === to));
    console.log('PASS: world link ' + from + ' -> ' + to);
}
assert.deepEqual([...w.openedRegions].sort(), [3, 4, 5]);
assert.ok(w.units.some(u => u.campId === 'copperVanguard'));
assert.ok(w.units.some(u => u.campId === 'capacitorBattery'));
assert.ok(w.units.some(u => u.campId === 'powerLine'));
pass('all portal directions and first-visit formations');
const mass = createGame();
mass.unlockedBoard = 5;
mass.villages.splice(1);
mass.units = owned(mass);
mass.productionPaused = true;
mass.base.stage = 2; mass.base.cols = 10; mass.base.rows = 6;
mass.base.radius = 181;
mass.base.hp = mass.base.maxHp = 4500;
const p = getWorldPortals(mass)[0];
Object.assign(mass.base, { x: p.x, y: p.y, target: null, route: null });
const sample = mass.units.find(u => u.type === 'melee');
mass.units = Array.from({ length: 500 }, (_, index) => ({
    ...sample, id: ++mass.nextId, formationSlot: index, x: 200 + (index % 25) * 24,
    y: 640 + Math.floor(index / 25) * 24, homeX: 200 + (index % 25) * 24,
    homeY: 640 + Math.floor(index / 25) * 24, targetId: null,
}));
tick(mass, [{ type: 'portal', to: 1 }]);
assert.equal(getCampaignBoard(mass), 1);
assert.equal(owned(mass).length, 500);
assert.ok(owned(mass).every(u => getCampaignBoard(mass, u.x) === 1));
for (let i = 0; i < mass.units.length; i++) for (let j = i + 1; j < mass.units.length; j++) {
    const a = mass.units[i], b = mass.units[j];
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.radius + b.radius);
}
pass('500-unit transfer without overlap');
const old = baseline.createGame();
old.unlockedBoard = 1;
old.base.x = 1940; old.base.y = 750;
const crew = owned(old);
crew[0].x = 1700; crew[1].x = 2300;
const migrated = restoreGame(baseline.snapshotGame(old));
assert.equal(migrated.unlockedBoard, 5);
assert.ok(migrated.portalWorld);
assert.equal(owned(migrated).length, crew.length);
assert.ok(owned(migrated).every(u => getCampaignBoard(migrated, u.x) === getCampaignBoard(migrated)));
assert.equal(getCampaignBoard(restoreGame(snapshotGame(migrated))), getCampaignBoard(migrated));
pass('0.8.9 bridge/split-army save migration and second restore');
const d = createGame({ mode: 'duel', seed: 867 });
const prev = baseline.createGame({ mode: 'duel', seed: 867 });
assert.deepEqual(snapshotDuel(d), baseline.snapshotDuel(prev));
assert.deepEqual(getWorldPortals(d), []);
for (let i = 0; i < 30; i++) {
    const actions = i === 0 ? [{ playerIndex: 0, type: 'portal', to: 1 }] : i === 2 ? [{ playerIndex: 0, type: 'recall' }] : [];
    tick(d, actions);
    baseline.stepGame(prev, actions.filter(a => a.type !== 'portal'));
}
assert.deepEqual(snapshotDuel(d), baseline.snapshotDuel(prev));
assert.deepEqual(snapshotDuel(restoreDuel(snapshotDuel(d))), snapshotDuel(d));
pass('duel authoritative state matches 0.8.9; portal command ignored');
