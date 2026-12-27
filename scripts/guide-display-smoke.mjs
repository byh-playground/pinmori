import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

// Regression: the guide runs on the expedition display model, whose board
// definition is the static design shipped by the runtime. huntDone used to
// read design.villages, which the design did not carry, so advancing the
// guide after the first jump threw and stopped the game.
const { createGame } = await import('@game/sim');
const { CampaignBoards } = await import('@game/board-runtime');
const { ExpeditionReadModel } = await import('@game/expedition-read-model');
const { ExpeditionGuide, GUIDE_STEPS } = await import('@game/guide');

const live = createGame({ seed: 271828 });
const def = CampaignBoards.definition(live, 0);
const site = def.villages.find((v) => v.opening);
assert(site, 'opening village site exists');
const record = CampaignBoards.record(live, 0);
const slot = record.ecology.villageSlots[site.id];
assert(slot.entityId != null, 'opening village spawned');

const display = new ExpeditionReadModel({
    seed: live.seed,
    villageId: 0,
    mode: 'campaign',
    generationVersion: live.openWorld.generationVersion,
    revision: 1,
    board: 0,
    focus: { x: live.base.x, y: live.base.y, compactGrid: live.base.compactGrid },
    design: {
        map: def.map,
        start: def.start,
        starts: def.starts,
        portals: def.portals,
        strongholds: def.strongholds,
        deposits: def.deposits,
        jumpTarget: def.jumpTarget,
        guardedSites: def.guardedSites,
        station: def.station,
        villages: def.villages.map(({ id, zoneId, home, rank, tier, opening }) => ({
            id,
            zoneId,
            home,
            rank,
            tier,
            ...(opening && { opening: true }),
        })),
        habitats: def.habitats.map(({ id, zoneId, giant, level, home }) => ({ id, zoneId, giant, level, home })),
    },
});
display.openWorld.boards[0].ecology = {
    discovered: [],
    habitats: record.ecology.habitats.map(({ generation, giant, entityId }) => ({ generation, giant, entityId })),
    villageSlots: record.ecology.villageSlots.map(({ sequence, entityId }) => ({ sequence, entityId })),
    dormantVillages: [],
};
display.openWorld.boards[0].villages = [
    {
        id: slot.entityId,
        base: { x: site.home.x, y: site.home.y, hp: 900 },
        buildings: [],
        discovered: true,
    },
];
display.buildings = [
    {
        type: 'barracks',
        invested: { parts: 100 },
        cells: [
            { col: 0, row: 0 },
            { col: 1, row: 0 },
        ],
    },
];
display.resources = { parts: 0, energy: 0 };
display.openedRegions = [0];

const target = ExpeditionGuide.openingVillage(display);
assert.equal(target?.id, slot.entityId, 'opening village resolves on display model');

const guide = new ExpeditionGuide();
guide.markJumped();
assert.equal(GUIDE_STEPS[guide.advance(display)]?.id, 'hunt', 'guide reaches hunt without throwing');

// Defeat the opening village: slot entity clears, hunt completes.
display.openWorld.boards[0].ecology.villageSlots[site.id] = { sequence: 1, entityId: null };
display.openWorld.boards[0].villages = [];
assert.equal(ExpeditionGuide.openingVillage(display), null);
assert.notEqual(GUIDE_STEPS[guide.advance(display)]?.id, 'hunt', 'hunt completes after opening village falls');

// Map landmarks: habitats and the gate stronghold are always on the map,
// even with no radar built and nothing scouted yet.
const { ExplorationContacts } = await import('@game/exploration');
assert(!live.buildings.some((b) => b.type === 'radar'), 'no radar at start');
const view = ExplorationContacts.observe(live);
const bosses = view.threats.filter((t) => t.boss);
assert.equal(bosses.length, 4, 'four habitat landmarks without radar');
assert.deepEqual(bosses.map((t) => t.habitat).sort(), [0, 1, 2, 3]);
assert(bosses.every((t) => t.giant != null && Number.isFinite(t.x) && Number.isFinite(t.y)));
assert(view.stronghold, 'gate stronghold landmark without scouting');
assert(Number.isFinite(view.stronghold.x) && Number.isFinite(view.stronghold.y));

console.log('guide display-model regression PASS');

const { FieldObjectives } = await import('../src/field-objectives.js');
const field = new FieldObjectives({ state: () => live, sees: () => false });
const other = new FieldObjectives({ state: () => live, sees: () => false });
field.track(live, 'deposit', { x: 3, y: 5 });
field.aimDeposit({ x: 8, y: 13 });
field.issue({ type: 'move', x: 8, y: 13 });
assert.equal(field.tracked.kind, 'deposit');
assert.equal(other.tracked, null);
field.issue({ type: 'move', x: 8, y: 14 });
assert.equal(field.tracked, null);
assert.equal(field.noteScout({ boardId: 0, tick: 5 }, { x: 0, y: 1 }), true);
assert.equal(field.noteScout({ boardId: 0, tick: 15 }, { x: 1, y: 0 }), false);
assert.equal(field.noteScout({ boardId: 0, tick: 16 }, { x: 1, y: 0 }), true);
assert.equal(field.noteScout({ boardId: 1, tick: 16 }, { x: 1, y: 0 }), true);

await import('./guide-targeting-smoke.mjs');
await import('./guide-panel-smoke.mjs');
await import('./guide-content-sights-smoke.mjs');
