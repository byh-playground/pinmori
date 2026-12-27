import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const { createGame, CONFIG, stepGame, SALVAGE, getRectPreview, snapshotGame, restoreGame } = await import('@game/sim');
const { ExpeditionGuide } = await import('@game/guide');
const { CampaignBoards } = await import('@game/board-runtime');
const { ForecastBranch } = await import('@game/forecast');

for (const [seed, heldMs] of [
    [271828, 1500],
    [11, 1050],
    [1, 1500],
]) {
    const run = new ForecastBranch(createGame({ seed }));
    const s = run.state;
    const { deposits, jumpMine } = CampaignBoards.definition(s);
    assert.equal(deposits.length, 64);
    const build = ({ type, col, row, w, h }) => {
        assert(getRectPreview(s, type, col, row, w, h).ok);
        run.step([{ type: 'buildRect', buildingType: type, col, row, w, h }]);
    };
    build(ExpeditionGuide.squadPlan(s));
    const direction = ExpeditionGuide.openingJumpDirection(s);
    assert(Number.isFinite(direction));
    const { x, y } = s.base;
    run.step([{ type: 'village-jump-aim', x: x + 320 * Math.cos(direction), y: y + 320 * Math.sin(direction) }]);
    run.advance(Math.ceil((heldMs / 1000) * CONFIG.tickRate) - 1);
    run.step([{ type: 'village-jump', heldMs }]);
    assert(s.base.jump);
    run.advance(40, { until: (state) => !state.base.jump });
    const distance = () => Math.hypot(s.base.x - jumpMine.x, s.base.y - jumpMine.y);
    assert(distance() < SALVAGE.searchRadius);
    const vein = s.nodes.find((n) => n.deposit === jumpMine.id);
    const guide = new ExpeditionGuide();
    const plan = guide.radarPlan(s);
    let mined = false;
    run.advance(100 * CONFIG.tickRate, {
        until: (state) => {
            if (vein.parts < jumpMine.max) mined = true;
            return state.resources.parts >= plan.cost;
        },
    });
    console.log({ seed, heldMs, mined, tick: s.tick, parts: s.resources.parts, distance: Math.round(distance()) });
    assert(mined);
    assert(distance() < SALVAGE.villageRadius);
    build(plan);
    run.advance(20 * CONFIG.tickRate, { until: (state) => state.buildings.at(-1).progress === 1 });
    assert.equal(new ExpeditionGuide().radarPlan(restoreGame(snapshotGame(s))).radar.progress, 1);
}
