import { createHash } from 'node:crypto';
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

const { CONFIG, createGame, applyCommand, getRectPreview, stepGame, TIME, snapshotGame, restoreGame } =
    await import('@game/sim');
const { completedChallenges } = await import('./lib/unlocked-fixture.mjs');
const { machinePlans } = await import('../src/rect-build.js');
const { MachineGeometry, MountedMachineRegistry } = await import('../src/machines.js');

const trace = createHash('sha256');
const record = (...values) => trace.update(JSON.stringify(values) + '\n');
for (const [cols, rows, types] of machinePlans)
    for (const type of types) {
        const game = createGame({ mode: 'campaign', seed: 271828 });
        completedChallenges(game);
        game.resources.parts = 100000;
        for (const level of [1, 2]) applyCommand(game, { type: 'expand-village', level });
        assert.equal(game.base.cols, 10);
        const w = cols * 2,
            h = rows * 2;
        assert.equal(getRectPreview(game, type, 0, 0, cols, rows).code, 'shape');
        const price = getRectPreview(game, type, 0, 0, w, h).cost.parts;
        assert.ok(price > 0);
        applyCommand(game, { type: 'buildRect', buildingType: type, col: 0, row: 0, w, h });
        const machine = game.buildings.at(-1);
        assert.equal(machine.type, type);
        assert.equal(machine.invested.parts, price);
        const spec = CONFIG.buildings[type].machine;
        for (let i = 0; i < CONFIG.buildings[type].buildMs / TIME.stepMs; i++) stepGame(game);
        assert.equal(machine.progress, 1);
        record(type, snapshotGame(game));
        const restored = restoreGame(snapshotGame(game));
        assert.deepEqual(restored.buildings.find((b) => b.id === machine.id).cells, machine.cells);
        // Wake the weak opening village garrison and bring one real melee
        // unit back to the empty start area for the machine contact check.
        const opening =
            game.villages.find((v) => v.opening) ??
            game.openWorld.boards[0].ecology.dormantVillages.find((entry) => entry.village.opening)?.village;
        assert(opening, 'opening village missing');
        const dx = opening.base.x - 700 - game.base.x,
            dy = opening.base.y - game.base.y;
        game.base.x += dx;
        game.base.y += dy;
        for (const unit of game.units.filter((u) => u.villageId === 0)) {
            unit.x += dx;
            unit.y += dy;
        }
        for (let i = 0; i < 2; i++) stepGame(game);
        const target = game.units.find((u) => u.villageId === opening.id && u.type === 'melee');
        assert(target, 'opening garrison did not wake');
        game.base.x -= dx;
        game.base.y -= dy;
        for (const unit of game.units.filter((u) => u.villageId === 0 || u === target)) {
            unit.x -= dx;
            unit.y -= dy;
        }
        delete machine.contacts; // Fixture reset before moving an actual target into contact.
        stepGame(game);
        const mount = MachineGeometry.mount(game.base, 'ram');
        const x = mount.x + (type === 'wire' ? 190 : type === 'hammer' ? 133 : 42),
            y = mount.y;
        Object.assign(target, { x, y, homeX: x, homeY: y, hp: 5000, maxHp: 5000 });
        const startX = game.base.x;
        if (type === 'ram' || type === 'boost') applyCommand(game, { type: 'move', x: startX + 450, y: game.base.y });
        let effect, startOfTick;
        for (let i = 0; i < Math.ceil(spec.intervalMs / TIME.stepMs) + 1 && !effect; i++) {
            Object.assign(target, { x, y });
            startOfTick = game.base.x;
            stepGame(game);
            effect = game.effects.find(
                (e) => e.type === 'machine' && e.buildingId === machine.id && e.ageMs >= (spec.windupMs ?? 0),
            );
        }
        assert.ok(effect, type + ' failed to activate');
        if (type === 'boost') assert.ok(game.base.x - startOfTick > (CONFIG.villageSpeed * TIME.stepMs) / 1000);
        else {
            assert.ok(5000 > target.hp, type + ' no damage');
            if (type === 'wire') assert.ok(target.impact.vxFP < 0);
        }
        record(type, snapshotGame(game), effect, target.hp, target.impact, machine.contacts);
        console.log(type, machine.invested.parts, 5000 - target.hp, game.base.x - startX);
    }

// A harpoon on another village augments the player's own requested step.
// In particular it never writes a velocity or a target to the opponent.
const rival = Object.freeze({ isCore: true, cols: 6, rows: 4, x: 500, y: 0 });
const base = { cols: 6, rows: 4, x: 0, y: 0, heading: 0, target: { x: 500, y: 0 }, moving: true };
const owner = { base, tick: 14, buildings: [{ id: 1, type: 'wire', progress: 1 }] };
const hooks = { TIME, turretEnemy: () => rival };
const step = { x: 6, y: 0 };
assert.ok(new MountedMachineRegistry(hooks).for(owner).drive({}, step, TIME.stepMs).x > step.x);
base.jump = {};
assert.equal(new MountedMachineRegistry(hooks).for(owner).drive({}, step, TIME.stepMs), step);

const { createMultiplayerWorld, multiplayerPlayer } = await import('@game/sim');
const { SettlementProfile } = await import('../src/settlement-profile.js');
const { SettlementPlanner, SettlementPurchases } = await import('../src/settlement-layout.js');
const { CombatPower } = await import('../src/combat-power.js');
const profile = SettlementProfile.forCamp(5, 2, 2, 271828);
const layout = SettlementPlanner.generate(profile, CONFIG);
assert.ok(layout.some((b) => CONFIG.buildings[b.type].machine));
assert.ok(layout.reduce((n, b) => n + b.invested.parts, 0) <= profile.partsBudget);
assert.ok(CombatPower.ofVillage({ buildings: layout }, []).full <= profile.targetPower + 1e-8);
// Run the common settlement economy on a shared seat, charging the
// chosen recipe through the normal owner-scoped expedition command.
const world = createMultiplayerWorld({ playerId: 'builder', seed: 271828 });
const ai = multiplayerPlayer(world, 'builder');
assert.equal(getRectPreview(ai, 'ram', 0, 0, 2, 2).code, 'locked');
completedChallenges(ai);
ai.resources.parts = 10000;
applyCommand(ai, { type: 'expand-village', level: 1 });
const before = ai.resources.parts;
ai.resources.parts = 150;
const brain = { style: 'mixed', seed: 1, turn: 1, limit: Infinity };
assert.equal(SettlementPurchases.decide(ai, CONFIG, brain, {}), null);
assert.equal(brain.savingParts, 150);
assert.ok(!ai.buildings.some((b) => CONFIG.buildings[b.type].machine));
ai.resources.parts = before;
const purchase = SettlementPurchases.decide(ai, CONFIG, brain, {});
assert.equal(purchase?.type, 'buildRect');
const quote = getRectPreview(ai, purchase.buildingType, purchase.col, purchase.row, purchase.w, purchase.h);
assert.ok(quote.ok && quote.cost.parts > 0);
stepGame(world, [{ ...purchase, playerId: 'builder' }]);
const fitted = ai.buildings.find((b) => CONFIG.buildings[b.type].machine);
assert.ok(fitted);
assert.equal(before - ai.resources.parts, quote.cost.parts);
console.log('AI machine tests passed');

const digest = trace.digest('hex');
assert.equal(digest, 'b66e698d8efe029d832258d11b77fbce7d6d1405c09b08bf63e4b097b0a2d344');
console.log('Equipment canonical trace SHA256:', digest);

// Continuous equipment keeps exactly the serialized contacts per building.
// Reusing or restoring a mounted owner cannot create an extra contact hit.
const contactOwner = {
    base: { cols: 6, rows: 4, x: 0, y: 0, heading: 0, side: 0, villageId: 1 },
    tick: 1,
    id: 1,
    factionId: 1,
    buildings: [{ type: 'ram', id: 7, progress: 1 }],
};
const ramPoint = MachineGeometry.mount(contactOwner.base, 'ram');
const contactTarget = { id: 100, x: ramPoint.x + 20, y: ramPoint.y, radius: 10, hp: 100, z: 0 };
let present = true,
    hits = 0;
const registry = new MountedMachineRegistry({
    TIME,
    actorRadiusLimit: () => 100,
    turretEnemy: (_state, _rt, _origin, _radius, _min, visited, _attacker, _mode, _splash, accept) =>
        present && !visited.includes(contactTarget) && accept(contactTarget) ? contactTarget : null,
    impact: (_state, _rt, target) => {
        hits++;
        target.hp--;
    },
    effect: () => {},
});
const mounted = registry.for(contactOwner);
assert.equal(registry.for(contactOwner), mounted);
mounted.advance({});
assert.equal(hits, 1);
assert.deepEqual(contactOwner.buildings[0].contacts, [100]);
mounted.advance({});
assert.equal(hits, 1, 'continued contact cannot hit again');
const copied = structuredClone(contactOwner);
assert.notEqual(registry.for(copied), mounted);
registry.for(copied).advance({});
assert.equal(hits, 1, 'restored contact cannot hit again');
present = false;
mounted.advance({});
assert.equal(contactOwner.buildings[0].contacts, undefined);
assert.deepEqual(copied.buildings[0].contacts, [100]);
present = true;
mounted.advance({});
assert.equal(hits, 2, 'separated equipment hits again on recontact');
contactOwner.base.jump = {};
mounted.advance({});
assert.equal(contactOwner.buildings[0].contacts, undefined);
console.log('Continuous contact ownership, fork isolation, separation/recontact and jump reset PASS');
