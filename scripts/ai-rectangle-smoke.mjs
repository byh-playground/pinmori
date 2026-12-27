import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const sdk = process.env.PINMORI_GAMEKIT_DIR || resolve(root, '.qa-gamekit');
registerHooks({
    resolve(spec, context, next) {
        if (!spec.startsWith('@game/') && !spec.startsWith('@gamekit/')) return next(spec, context);
        const folder = spec.startsWith('@game/') ? resolve(root, 'src') : sdk;
        return { url: pathToFileURL(resolve(folder, spec.split('/')[1] + '.js')).href, shortCircuit: true };
    },
});

const { CONFIG, createGame, getRectPreview, applyCommand } = await import('../src/sim.js');
const { CombatPower } = await import('../src/combat-power.js');
const { SettlementProfile } = await import('../src/settlement-profile.js');
const { SettlementPlanner, SettlementPurchases } = await import('../src/settlement-layout.js');
const { rectangleSizes, FacilityRecipe } = await import('../src/rect-build.js');
const { VillageAI } = await import('../src/village-ai.js');
const { VillageMind } = await import('../src/village-mind.js');
const { completedChallenges } = await import('./lib/unlocked-fixture.mjs');

const ordinary = rectangleSizes
    .flatMap(([w, h]) => FacilityRecipe.types(w, h))
    .filter((t) => !CONFIG.buildings[t].machine);
const built = new Set();
const initialMachines = new Set();
let heavyCount = 0;
const starter = CombatPower.ofVillage({ buildings: [{ type: 'barracks', progress: 1 }] }, []).full;
for (let board = 0; board < 6; board++)
    for (let rank = 0; rank < 4; rank++)
        for (let slot = 0; slot < 24; slot++) {
            const profile = { ...SettlementProfile.forCamp(board, rank, slot, 271828), roaming: rank < 3 };
            const layout = SettlementPlanner.generate(profile, CONFIG);
            const base = { ...profile, hp: 1 };
            const resources = { parts: profile.partsBudget, energy: 0 };
            const replay = { status: 'playing', base, resources, buildings: [layout[0]] };
            assert.ok(
                layout.some(
                    (b) =>
                        CONFIG.buildings[b.type].squad &&
                        !CONFIG.units[CONFIG.buildings[b.type].squad.type].heal,
                ),
            );
            for (const b of layout.slice(1)) {
                const { type, col, row, cells } = b;
                assert.ok(FacilityRecipe.fits(type, cells), type);
                const { col: x, row: y } = cells.at(-1);
                const quote = getRectPreview(replay, type, col, row, x + 1, y + 1);
                assert.ok(quote.ok, type + ' ' + quote.code);
                assert.deepEqual(quote.cost, b.invested);
                assert.deepEqual(quote.cells, cells);
                resources.parts -= quote.cost.parts;
                replay.buildings.push(b);
                if (!CONFIG.buildings[type].machine) built.add(type);
                else {
                    assert.ok(rank < 3);
                    initialMachines.add(type);
                    if (cells.length >= 16) {
                        assert.ok(board >= 4);
                        assert.ok(b.invested.parts <= profile.partsBudget * 2 / 3);
                        heavyCount++;
                    } else assert.ok(b.invested.parts <= profile.partsBudget / 3);
                }
            }
            assert.ok(resources.parts >= 0);
            const power = CombatPower.ofVillage({ buildings: layout }, []).full;
            assert.ok(power <= Math.max(starter, profile.targetPower) + 1e-8);
            assert.equal(
                SettlementProfile.loot(profile, layout, Math.min(power, profile.targetPower), CONFIG.buildings),
                profile.loot,
            );
        }
assert.deepEqual(built, new Set(ordinary));
assert.equal(initialMachines.size, 13);
assert(heavyCount > 0 && heavyCount < 144);
console.log('AI setup: 432 field and 144 gate layouts at player prices, heavy machines',heavyCount);

// Keep the same board, money, personality and RNG sequence. Only the observed
// enemy composition or finished equipment changes between these samples.
const v = createGame({ mode: 'campaign', seed: 271828 });
completedChallenges(v);
v.resources.parts = 750;
function choices(enemies = [], hardware = []) {
    const samples = [];
    const view = { enemies, cores: hardware.length ? [{ village: { buildings: hardware } }] : [] };
    for (let seed = 1; seed <= 120; seed++) {
        const brain = VillageMind.record('mixed', seed, 120);
        const command = SettlementPurchases.decide(v, CONFIG, brain, { threat: true, view });
        assert.equal(command.type, 'buildRect');
        const { buildingType, col, row, w, h } = command;
        assert.ok(getRectPreview(v, buildingType, col, row, w, h).ok);
        samples.push(buildingType);
    }
    return samples;
}
const count = (samples, types) => samples.filter((t) => types.includes(t)).length;
const baseline = choices();
const swarm = choices(Array.from({ length: 8 }, () => ({ type: 'melee', hp: 25 })));
const ranged = choices([{ type: 'ranged', hp: 25 }]);
const blade = choices([], [{ type: 'saw', progress: 1 }]);
for (const [choices, roles] of [
    [swarm, ['electricHall', 'coilTurret', 'bomberHall']],
    [ranged, ['shieldHall', 'artilleryHall', 'missileTurret']],
    [blade, ['range', 'piercerHall', 'artilleryHall']],
]) {
    assert.ok(count(choices, roles) > count(baseline, roles));
}
assert.deepEqual(choices([], [{ type: 'saw', progress: 0.5 }]), baseline);
assert.deepEqual(choices(), baseline);

// Save a complete plan, wait for income and pay only on acceptance.
v.resources.parts = 50;
let brain;
for (let seed = 0; seed < 120; seed++) {
    brain = VillageMind.record('artillery', seed, 120);
    SettlementPurchases.decide(v, CONFIG, brain, {});
    if (brain.plan?.buildingType === 'artilleryHall') break;
}
assert.equal(brain.plan?.buildingType, 'artilleryHall');
assert.ok(VillageAI.validBrain(brain, v.base));
const saved = structuredClone(brain.plan);
assert.equal(SettlementPurchases.decide(v, CONFIG, brain, {}), null);
assert.equal(v.resources.parts, 50);
v.resources.parts = CONFIG.buildings.artilleryHall.cost.parts;
const purchase = SettlementPurchases.decide(v, CONFIG, brain, {});
assert.deepEqual(purchase, saved);
applyCommand(v, purchase);
assert.equal(v.resources.parts, 0);
assert.equal(v.buildings.at(-1).cells.length, 6);
console.log(
    'Live AI: observed threats affect purchases, unfinished gear ignored, 2×3 savings and debit PASS',
);

const { equipmentColumns, matchupGains } = await import('../src/equipment-matchups.js');
const { MachineMount } = await import('../src/machine-slots.js');
const { SETTLEMENT_STYLES } = await import('../src/settlement-profile.js');
const allTypes = rectangleSizes.flatMap(([w, h]) => FacilityRecipe.types(w, h));
assert.deepEqual(Object.keys(matchupGains).sort(), [...allTypes].sort());
assert.deepEqual([...equipmentColumns].sort(), allTypes.filter(MachineMount.slot).sort());
for (const row of Object.values(matchupGains)) {
    assert.equal(row.length, equipmentColumns.length);
    assert(row.every(Number.isFinite));
}

// Identical resources, board and personality, different observed threats.
const large = createGame({ mode: 'campaign', seed: 271828 });
completedChallenges(large);
large.resources.parts = 150000;
for (let level = 1; level < 5; level++) applyCommand(large, { type: 'expand-village', level });
const buy = (type, seed = 1, style = 'mixed', progress = 1) => {
    const item = CONFIG.buildings[type];
    const view = {
        enemies: item?.squad ? [{ type: item.squad.type, hp: 100, villageId: 1 }] : [],
        cores: type ? [{ target: { id: 1 }, gap: 100, village: { buildings: [{ type, progress }] } }] : [],
    };
    return SettlementPurchases.decide(large, CONFIG, VillageMind.record(style, seed), { view, threat: true });
};
const seen = new Set();
for (const style of Object.keys(SETTLEMENT_STYLES)) {
    for (let seed = 1; seed <= 30; seed++)
        for (const type of allTypes) seen.add(buy(type, seed, style).buildingType);
}
assert.deepEqual(seen, new Set(equipmentColumns));
assert.deepEqual(buy('saw', 1, 'mixed', 0.5), buy(null));
assert.notEqual(buy('saw').buildingType, buy('vertical').buildingType);
console.log(
    'Visible saw / vertical / melee choices',
    ['saw', 'vertical', 'barracks'].map((t) => buy(t).buildingType),
);
const slots = new Set();
for (let i = 0; i < 3; i++) {
    const c = buy('barracks');
    const before = large.resources.parts;
    const quote = getRectPreview(large, c.buildingType, c.col, c.row, c.w, c.h);
    assert.ok(quote.ok && quote.cost.parts > 0);
    applyCommand(large, c);
    assert.equal(large.resources.parts, before - quote.cost.parts);
    slots.add(MachineMount.slot(c.buildingType));
}
assert.deepEqual(slots, new Set(['front', 'rear', 'rim']));
assert(!MachineMount.slot(buy('barracks')?.buildingType));
console.log('AI matchup table, all 13 purchases, fog and three paid mounts PASS');
