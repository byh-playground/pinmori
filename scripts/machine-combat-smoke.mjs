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
const { machineMount, machineDrive } = await import('../src/machines.js');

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
        const restored = restoreGame(snapshotGame(game));
        assert.deepEqual(restored.buildings.find((b) => b.id === machine.id).cells, machine.cells);
        // Wake the weak opening village garrison and bring one real melee
        // unit back to the empty start area for the machine contact check.
        const opening = game.villages.find((v) => v.opening) ??
            game.openWorld.boards[0].ecology.dormantVillages.find((entry) => entry.village.opening)?.village;
        assert(opening, 'opening village missing');
        const dx = opening.base.x - 700 - game.base.x, dy = opening.base.y - game.base.y;
        game.base.x += dx; game.base.y += dy;
        for (const unit of game.units.filter((u) => u.villageId === 0)) { unit.x += dx; unit.y += dy; }
        for (let i = 0; i < 2; i++) stepGame(game);
        const target = game.units.find((u) => u.villageId === opening.id && u.type === 'melee');
        assert(target, 'opening garrison did not wake');
        game.base.x -= dx; game.base.y -= dy;
        for (const unit of game.units.filter((u) => u.villageId === 0 || u === target)) {
            unit.x -= dx; unit.y -= dy;
        }
        delete machine.contacts;
        stepGame(game);
        const mount = machineMount(game.base, 'ram');
        const x = mount.x + (type === 'wire' ? 190 : type === 'hammer' ? 133 : 42),
            y = mount.y;
        Object.assign(target, { x, y, homeX: x, homeY: y, hp: 5000, maxHp: 5000 });
        const startX = game.base.x;
        if (type === 'ram' || type === 'boost')
            applyCommand(game, { type: 'move', x: startX + 450, y: game.base.y });
        let effect, startOfTick;
        for (let i = 0; i < Math.ceil(spec.intervalMs / TIME.stepMs) + 1 && !effect; i++) {
            Object.assign(target, { x, y });
            startOfTick = game.base.x;
            stepGame(game);
            effect = game.effects.find((e) => e.type === 'machine' && e.buildingId === machine.id && e.ageMs >= (spec.windupMs ?? 0));
        }
        assert.ok(effect, type + ' failed to activate');
        if (type === 'boost')
            assert.ok(game.base.x - startOfTick > (CONFIG.villageSpeed * TIME.stepMs) / 1000);
        else {
            assert.ok(5000 > target.hp, type + ' no damage');
            if (type === 'wire') assert.ok(target.impact.vxFP < 0);
        }
        console.log(type, machine.invested.parts, 5000 - target.hp, game.base.x - startX);
    }

// A harpoon on another village augments the player's own requested step.
// In particular it never writes a velocity or a target to the opponent.
const rival = Object.freeze({ isCore: true, cols: 6, rows: 4, x: 500, y: 0 });
const base = { cols: 6, rows: 4, x: 0, y: 0, heading: 0, target: { x: 500, y: 0 }, moving: true };
const owner = { base, tick: 14, buildings: [{ id: 1, type: 'wire', progress: 1 }] };
const hooks = { TIME, turretEnemy: () => rival };
const step = { x: 6, y: 0 };
assert.ok(machineDrive(owner, {}, hooks, step, TIME.stepMs).x > step.x);
base.jump = {};
assert.equal(machineDrive(owner, {}, hooks, step, TIME.stepMs), step);

const { createMultiplayerWorld, multiplayerPlayer } = await import('@game/sim');
const { SettlementProfile } = await import('../src/settlement-profile.js');
const { SettlementPlanner, SettlementPurchases } = await import('../src/settlement-layout.js');
const { CombatPower } = await import('../src/combat-power.js');
const profile = SettlementProfile.forCamp(5,2,2,271828);
const layout = SettlementPlanner.generate(profile,CONFIG);
assert.ok(layout.some(b=>CONFIG.buildings[b.type].machine));
assert.ok(layout.reduce((n,b)=>n+b.invested.parts,0)<=profile.partsBudget);
assert.ok(CombatPower.ofVillage({buildings:layout},[]).full<=profile.targetPower+1e-8);
// Run the common settlement economy on a shared seat, charging the
// chosen recipe through the normal owner-scoped expedition command.
const world = createMultiplayerWorld({playerId:'builder',seed:271828});
const ai = multiplayerPlayer(world,'builder');
assert.equal(getRectPreview(ai,'ram',0,0,2,2).code,'locked');
completedChallenges(ai);
ai.resources.parts=10000;
applyCommand(ai,{type:'expand-village',level:1});
const before = ai.resources.parts;
ai.resources.parts = 150;
const brain = { style: 'mixed', seed: 1, turn: 1, limit: Infinity };
assert.equal(SettlementPurchases.decide(ai,CONFIG,brain,{}),null);
assert.equal(brain.savingParts,150);
assert.ok(!ai.buildings.some(b=>CONFIG.buildings[b.type].machine));
ai.resources.parts = before;
const purchase = SettlementPurchases.decide(ai,CONFIG,brain,{});
assert.equal(purchase?.type,'buildRect');
const quote = getRectPreview(ai,purchase.buildingType,purchase.col,purchase.row,purchase.w,purchase.h);
assert.ok(quote.ok && quote.cost.parts > 0);
stepGame(world,[{...purchase,playerId:'builder'}]);
const fitted = ai.buildings.find(b=>CONFIG.buildings[b.type].machine);
assert.ok(fitted);
assert.equal(before-ai.resources.parts,quote.cost.parts);
console.log('AI machine tests passed');
