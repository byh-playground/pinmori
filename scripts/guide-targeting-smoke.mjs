import assert from 'node:assert/strict';
import './lib/game-imports.mjs';
const { createGame, getWorldMap, getWorldPortals } = await import('@game/sim');
const { deterministicMath: DMath } = await import('@game/simulation-sdk');
const { PORTAL } = await import('@game/content');
const { VillageFrame } = await import('@game/village-footprint');
const { ExpeditionGuide } = await import('@game/guide');
const { FieldGuideSession } = await import('@game/field-guide-session');
const { GuideTargeting } = await import('@game/guide-targeting');
const { FieldObjectives } = await import('@game/field-objectives');
// Historical clearance and jump target formulas, before the missed callsite migration.
const oldClearance = (map, { x, y }, gap) =>
    x > gap &&
    y > gap &&
    x < map.width - gap &&
    y < map.height - gap &&
    !map.terrainWalls?.some(
        (wall) => x > wall.x - gap && x < wall.x + wall.w + gap && y > wall.y - gap && y < wall.y + wall.h + gap,
    ) &&
    !map.landmarks.some((rock) => DMath.hypot(rock.x - x, rock.y - y) < rock.r + gap);
for (const seed of [271828, 11, 1]) {
    const state = createGame({ seed }),
        guide = new FieldGuideSession();
    const base = state.base,
        renderer = { worldToScreen: (x, y) => ({ x: 195 + (x - base.x) * 0.2, y: 430 + (y - base.y) * 0.2 }) };
    let allowed = true;
    const targeting = new GuideTargeting({
        state: () => state,
        renderer: () => renderer,
        guide,
        screenWidth: () => 390,
        screenHeight: () => 844,
        onWorld: () => allowed,
    });
    const map = getWorldMap(state),
        gap = VillageFrame.farthestDistance(base, base) + 30;
    const preferred = ExpeditionGuide.openingJumpDirection(state) ?? VillageFrame.heading(base);
    const candidates = [0, -Math.PI / 4, Math.PI / 4, -Math.PI / 2, Math.PI / 2, Math.PI].map((angle) => ({
        x: base.x + DMath.cos(preferred + angle) * (gap + 150),
        y: base.y + DMath.sin(preferred + angle) * (gap + 150),
    }));
    for (const point of candidates)
        assert.equal(FieldObjectives.clearGround(map, point, gap), oldClearance(map, point, gap));
    const point = candidates.find(
        (point) =>
            oldClearance(map, point, gap) &&
            !getWorldPortals(state).some((p) => DMath.hypot(p.x - point.x, p.y - point.y) < PORTAL.radius + gap),
    );
    assert(point, `seed ${seed} has a legal jump target`);
    const expected = renderer.worldToScreen(point.x, point.y);
    assert.deepEqual(targeting.jumpPracticePoint(), expected);
    assert.deepEqual(guide.active.jumpPoint, { ...point, originX: base.x, originY: base.y });
    assert.deepEqual(targeting.jumpPracticePoint(), expected);
    allowed = false;
    assert.equal(targeting.jumpPracticePoint(), null);
    console.log(`seed ${seed}: restored jump cue ${point.x},${point.y}; cached/occluded parity`);
}
const objectives = new FieldObjectives({});
const point = { x: 1, y: 2 };
assert.deepEqual(objectives.confirmOrder(point), { x: 1, y: 2 });
assert.deepEqual(point.order, { x: 1, y: 2 });
