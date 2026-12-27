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

const {
    CONFIG,
    createGame,
    createMultiplayerWorld,
    joinMultiplayer,
    multiplayerPlayer,
    getRectPreview,
    applyCommand,
    stepGame,
    getWorldPortals,
    getCampaignBoard,
    restoreGame,
    snapshotGame,
} = await import('../src/sim.js');
const { CombatPower } = await import('../src/combat-power.js');
const { VillageMind } = await import('../src/village-mind.js');
const { SettlementPlanner, SettlementPurchases } = await import('../src/settlement-layout.js');
const { ChallengeLedger } = await import('../src/challenges.js');
const {BoardPopulation, CampaignBoards} =
    await import('../src/board-runtime.js');
const {WorldEcology} = await import('../src/world-ecology.js');

// Exercise actual site selection, deployment and the seeded encounter roles.
// No synthetic player money or unlocks enter the world generator.
for (const seed of [271828, 42, 8]) {
    for (const world of [createGame({ seed }), createMultiplayerWorld({ seed, playerId: 'challenge' })]) {
        const bosses = new Set();
        for (let board = 0; board < CONFIG.boards.length; board++) {
            const def = CampaignBoards.definition(world, board);
            const ecology = WorldEcology.initial(def);
            const targets = new Set();
            let next = 1;
            WorldEcology.for(ecology).serviceVillages(def, 0, {
                canPlace: () => true,
                create(site) {
                    const { profile, specialty } = site;
                    if (!specialty) return next++;
                    assert(profile.rank > 0, 'do not overwrite the opening tier');
                    const layout = SettlementPlanner.generate(profile, CONFIG);
                    assert(
                        layout.some((b) => b.type === specialty && b.progress === 1),
                        specialty,
                    );
                    assert(
                        layout.some((b) => CONFIG.buildings[b.type].squad),
                        'missing garrison',
                    );
                    assert(layout.reduce((sum, b) => sum + b.invested.parts, 0) <= profile.partsBudget);
                    assert(CombatPower.ofVillage({ buildings: layout }, []).full <= profile.targetPower + 1e-8);
                    targets.add(specialty);
                    return next++;
                },
            });
            for (const type of ['shieldHall', 'orbit', 'piercerHall', 'missileTurret'])
                assert(targets.has(type));
            if (board >= 1) assert(targets.has('bomberHall'));
            if (board >= 4) assert(targets.has('vertical'));
            let habitats = 0;
            WorldEcology.for(ecology).serviceHabitats(def, 0, {
                canPlace: () => true,
                create(site, point, generation) {
                    assert.equal(generation, 1);
                    assert.deepEqual(point, site.home);
                    bosses.add(site.giant);
                    habitats++;
                    return next++;
                },
            });
            assert.equal(habitats, 4, 'four fixed giant habitats per board');
        }
        assert.equal(bosses.size, 16, 'all sixteen giant species must own a habitat');
        console.log(world.mode, seed, 'all hunt targets, boss types', bosses.size);
    }
}

// With actual terrain, navigation and collision checks enabled, inspect
// the villages and habitats after each portal handoff. Move the observation
// party to the gateway only; leave all spawns and their prices untouched.
const solo = createGame({ seed: 271828 });
const species = new Set();
for (const to of [0, 1, 2, 4, 3, 4, 5]) {
    if (to) {
        const portal = getWorldPortals(solo).find((p) => p.to === to);
        assert(portal && !portal.locked);
        for (const unit of solo.units.filter((u) => u.villageId === 0)) {
            unit.x += portal.x - solo.base.x;
            unit.y += portal.y - solo.base.y;
        }
        Object.assign(solo.base, { x: portal.x, y: portal.y });
        stepGame(solo, [{ type: 'portal', to }]);
    }
    assert.equal(getCampaignBoard(solo), to);
    const record = CampaignBoards.record(solo);
    const villages = BoardPopulation.villages(record);
    for (const site of CampaignBoards.definition(solo).villages.filter((v) => v.specialty)) {
        const v = villages.find((v) => v.villageSlot === site.id);
        assert(
            v?.buildings.some((b) => b.type === site.specialty && b.progress === 1),
            site.specialty,
        );
    }
    for (const u of BoardPopulation.units(record)) if (u.boss) species.add(u.giant);
}
assert.equal(species.size, 16);
restoreGame(snapshotGame(solo));
console.log('Natural campaign portal spawns and checkpoint PASS');

// Two participants start with independent, fresh catalogues. Quote the same
// construction against both wallets and verify only the earner can buy it.
const shared = createMultiplayerWorld({ seed: 271828, playerId: 'player' });
joinMultiplayer(shared, 'opponent');
const opponent = multiplayerPlayer(shared, 'opponent');
const player = multiplayerPlayer(shared, 'player');
assert.deepEqual(ChallengeLedger.view(player), ChallengeLedger.view(opponent));
assert.notEqual(ChallengeLedger.view(player), ChallengeLedger.view(opponent));
opponent.resources.parts = 5000;
const brain = VillageMind.record('rotor', 7);
const order = SettlementPurchases.decide(opponent, CONFIG, brain, {});
assert.equal(order?.type, 'buildRect');
assert(ChallengeLedger.unlocked(opponent, order.buildingType));
assert.equal(brain.savingParts, undefined);
const progress = ChallengeLedger.view(opponent);
if (!progress.unlocked.includes('ram')) progress.unlocked.push('ram');
assert(!ChallengeLedger.unlocked(player, 'ram'));
const due = CONFIG.buildings.ram.cost.parts;
opponent.resources.parts = due;
const ram = SettlementPurchases.decide(opponent, CONFIG, brain, {});
assert.equal(ram?.buildingType, 'ram');
assert.equal(getRectPreview(opponent, 'ram', ram.col, ram.row, ram.w, ram.h).cost.parts, due);
player.resources.parts = due;
assert.equal(getRectPreview(player, 'ram', ram.col, ram.row, ram.w, ram.h).code, 'locked');
applyCommand(opponent, ram);
assert.equal(opponent.resources.parts, 0);
assert.equal(opponent.buildings.at(-1).invested.parts, due);
console.log('Shared expedition: locked choices excluded, no locked hoarding, independent purchase PASS');
