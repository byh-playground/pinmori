import assert from 'node:assert/strict';
import * as sim from '../src/sim.js';
import * as old from './baseline/src/sim.js';
import { hullDistance } from '../src/village-footprint.js';
const types = ['rapidTurret', 'capacitorTurret', 'coilTurret'];
const oldRanges = [225, 300, 200], newRanges = [800, 1000, 750];
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const pass = (name, detail = {}) => console.log('PASS:', name, JSON.stringify(detail));
function position(v, x, y) {
    Object.assign(v.base, { x, y, stage: 2, cols: 10, rows: 6, radius: 181, hp: 4500, maxHp: 4500, target: null, route: null, moving: false, dir: 0 });
    v.order = { type: 'follow', x, y, targetId: null };
    v.research = { expansion: true, megacity: true, industry: true, ranged: true, supportWeapons: true };
    v.resources = { parts: 10000, energy: 100 };
    v.energyCap = 100;
    v.productionPaused = true;
    v.queue = [];
}
function build(api, v, type, col = 0, row = 2) {
    assert.ok(api.getBuildPreview(v, type, col, row).ok, 'legal turret cell ' + type);
    api.applyCommand(v, { type: 'build', buildingType: type, col, row });
    const gun = v.buildings.at(-1);
    assert.equal(gun.type, type);
    gun.progress = 1; gun.buildRemaining = 0;
    gun.weapon.fireAcc = api.CONFIG.buildings[type].weapon.intervalMs * api.CONFIG.tickRate;
    return gun;
}
function fixture(api, type, x = 400) {
    const s = api.createGame({ mode: 'campaign' });
    const enemyTemplate = s.units.find(u => u.villageId === null && !u.campId);
    const friendlyTemplate = s.units.find(u => u.villageId === 0 && u.type === 'melee');
    const gate = s.villages.find(v => v.gate === 0);
    s.villages.splice(1);
    s.units = s.units.filter(u => u.villageId === 0 && u.type === 'worker');
    position(s, x, 750);
    s.unlockedBoard = 5;
    s.nodes = []; s.projectiles = []; s.effects = []; s.events = [];
    s.units.forEach((u, i) => Object.assign(u, { x: x + 25 * i, y: 900, homeX: x + 25 * i, homeY: 900, targetId: null, nodeId: null }));
    const gun = build(api, s, type);
    return { s, gun, enemyTemplate, friendlyTemplate, gate, mount: api.getBuildingPosition(s.base, gun) };
}
function addEnemy(f, x, y) {
    const e = { ...f.enemyTemplate, id: ++f.s.nextId, type: 'ranged', radius: 8, x, y, homeX: x, homeY: y, hp: 10000, maxHp: 10000, targetId: null, action: 'idle', fireAcc: 0 };
    delete e.campId; delete e.turretProvoked;
    f.s.units.push(e);
    return e;
}
function fired(s, gun) {
    return s.effects.find(e => e.type === 'turret-fire' && e.buildingId === gun.id && e.ageMs === 0);
}
for (const [index, type] of types.entries()) {
    const w = sim.CONFIG.buildings[type].weapon;
    const was = old.CONFIG.buildings[type].weapon;
    assert.equal(w.range, newRanges[index]);
    assert.equal(was.range, oldRanges[index]);
    for (const k of Object.keys(was)) if (k !== 'range') assert.deepEqual(w[k], was[k], type + ' unchanged ' + k);
    const f = fixture(sim, type);
    const target = addEnemy(f, f.mount.x + w.range - 5, f.mount.y);
    sim.stepGame(f.s);
    assert.ok(fired(f.s, f.gun), type + ' full-range acquisition');
    for (let i = 0; i < 22 && target.hp === 10000; i++) sim.stepGame(f.s);
    assert.ok(target.hp < 10000, type + ' full-range hit');
    pass(type + ' near maximum range fires and damages', { distance: w.range - 5, damage: 10000 - target.hp });
    const out = fixture(sim, type);
    addEnemy(out, out.mount.x + w.range + 65, out.mount.y);
    sim.stepGame(out.s);
    assert.ok(!fired(out.s, out.gun), type + ' out-of-range refusal');
    pass(type + ' out of range rejected');
}
assert.deepEqual(sim.CONFIG.buildings.pulseTurret.weapon, old.CONFIG.buildings.pulseTurret.weapon);
const min = fixture(sim, 'capacitorTurret');
addEnemy(min, min.mount.x - 75, min.mount.y);
sim.stepGame(min.s);
assert.ok(!fired(min.s, min.gun), 'capacitor minimum range');
pass('capacitor min range 100 and enemy-only pulse unchanged');
for (const [index, type] of types.entries()) {
    const f = fixture(sim, type);
    const target = addEnemy(f, 1160, 750);
    const friend = f.friendlyTemplate;
    for (let i = 0; i < 5; i++) {
        const x = 620 + (i % 2) * 25, y = 700 + i * 25;
        f.s.units.push({ ...friend, id: ++f.s.nextId, formationSlot: 10 + i, type: 'ranged', radius: 8, hp: 1000, maxHp: 1000, x, y, homeX: x, homeY: y, targetId: null, fireAcc: 0 });
    }
    sim.applyCommand(f.s, { type: 'attack', x: target.x, y: target.y, targetId: target.id });
    let supported = null;
    for (let i = 0; i < 160; i++) {
        sim.stepGame(f.s);
        const shot = fired(f.s, f.gun);
        const frontline = f.s.units.some(u => u.villageId === 0 && u.type === 'ranged' && u.action === 'attack' && u.x > f.s.base.x + 180);
        if (shot && frontline && f.s.base.x > 415 && distance(shot, { x: shot.tx, y: shot.ty }) > oldRanges[index]) {
            supported = { baseAdvance: Math.round(f.s.base.x - 400), supportDistance: Math.round(distance(shot, { x: shot.tx, y: shot.ty })) };
            break;
        }
    }
    assert.ok(supported, type + ' established front must receive support from rear mount');
    pass(type + ' supports active attack-command front from rear of expanded village', supported);
}
// A moving target and core-hull distance must survive projectile flight and saved state.
const core = fixture(sim, 'capacitorTurret');
const v = core.gate;
v.base.x = core.mount.x + 1090; v.base.y = core.mount.y;
v.home = { x: v.base.x, y: v.base.y };
v.order = { type: 'follow', ...v.home, targetId: null };
v.productionPaused = true; v.queue = [];
core.s.villages.push(v);
sim.stepGame(core.s);
const shot = core.s.projectiles.find(p => p.buildingId === core.gun.id);
assert.ok(shot);
assert.ok(distance(core.mount, v.base) > 1000);
assert.ok(shot.startDistance <= 1000 && shot.startDistance > 900);
const restored = sim.restoreGame(sim.snapshotGame(core.s));
assert.ok(restored.projectiles.some(p => p.id === shot.id), 'far core shot save restore');
const hp = restored.villages.find(a => a.id === v.id).base.hp;
for (let i = 0; i < 22; i++) sim.stepGame(restored);
assert.ok(restored.villages.find(a => a.id === v.id).base.hp < hp);
pass('core hull targeting and long-range in-flight save restoration', { startDistance: shot.startDistance });
const legacy = fixture(old, 'rapidTurret', 800);
addEnemy(legacy, legacy.mount.x - 210, legacy.mount.y);
old.stepGame(legacy.s);
assert.ok(legacy.s.projectiles.some(p => p.buildingId === legacy.gun.id));
const migrated = sim.restoreGame(old.snapshotGame(legacy.s));
assert.ok(migrated.projectiles.some(p => p.buildingId === legacy.gun.id && p.speed === 750));
pass('0.9.0 in-flight projectile save compatible');
const boundary = fixture(sim, 'capacitorTurret', 1500);
addEnemy(boundary, 2300, boundary.mount.y);
sim.stepGame(boundary.s);
assert.ok(!fired(boundary.s, boundary.gun));
pass('portal-separated board blocks long-distance fire');
const d = sim.createGame({ mode: 'duel', seed: 777 });
const a = sim.duelPlayer(d, 0), b = sim.duelPlayer(d, 1);
d.villages = [a, b];
d.units = d.units.filter(u => u.type === 'worker' && d.duel.playerIds.includes(u.villageId));
position(a, 1000, 1000); position(b, 1900, 1000);
d.nodes = []; d.projectiles = []; d.effects = []; d.events = [];
for (const v of [a, b]) d.units.filter(u => u.villageId === v.id).forEach((u,i) => Object.assign(u, { x: v.base.x + 22 * i, y: 1150, homeX: v.base.x + 22*i, homeY: 1150, targetId: null, nodeId: null }));
const gun = build(sim, a, 'capacitorTurret');
assert.ok(hullDistance(b.base, sim.getBuildingPosition(a.base, gun)) < 1000);
assert.equal(sim.duelVisible(d, 0, b.base), false);
sim.stepGame(d);
assert.ok(!fired(d, gun), 'cannot shoot an unseen target');
const scout = d.units.find(u => u.villageId === a.id);
scout.x = 1470; scout.y = 1000;
assert.ok(sim.duelVisible(d, 0, b.base));
sim.stepGame(d);
assert.ok(fired(d, gun), 'scouted target should be supported');
const duplicate = sim.restoreDuel(sim.snapshotDuel(d));
for (let i = 0; i < 20; i++) { sim.stepGame(d); sim.stepGame(duplicate); }
assert.deepEqual(sim.snapshotDuel(d), sim.snapshotDuel(duplicate));
pass('duel fog blocks acquisition; scouting enables support; deterministic restore');
