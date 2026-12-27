import { CONFIG, TIME } from './expedition-config.js';
import { UNIT_LEVEL, UnitGrowth } from './unit-growth.js';
import { GIANTS } from './giants.js';
import { DeckShape } from './deck-shape.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { VillageFrame, VillageHull } from './village-footprint.js';

export const MAX_ACTOR_RADIUS = Math.max(...Object.values(CONFIG.units).map((unit) => unit.radius)) * UNIT_LEVEL.maxSize;

export const MAX_CAMPAIGN_ACTOR_RADIUS = Math.max(
    MAX_ACTOR_RADIUS,
    ...Object.values(GIANTS).map((giant) => giant.radius * UnitGrowth.size(UNIT_LEVEL.maxLevel)),
);

export class FieldMetric {
    // Giants can appear outside the campaign (battle/debug worlds) too, and
    // their bodies outgrow the troop radius bound either way.
    static actorRadiusLimit() { return MAX_CAMPAIGN_ACTOR_RADIUS; }
    static periodDue(state, periodMs, tick = state.tick) {
        if (tick === 0) return false;
        const previousUnits = (tick - 1) * (TIME.start(1000) / TIME.tickRate);
        return TIME.fires(previousUnits % TIME.start(periodMs), periodMs) > 0;
    }
    static DISTANCE(a, b) { return DMath.hypot(a.x - b.x, a.y - b.y); }
    static clamp(value, lo, hi) { return Math.max(lo, Math.min(hi, value)); }
    static hullExtent(base, dx, dy) {
        return VillageHull.rayDistance(base, dx || (dy ? 0 : 1), dy);
    }
    static gridStage(base) { return DeckShape.level(base) - 1; }
    static containsPoint(rect, x, y) {
        return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
    }
    static getBuildingPosition(base, building, output = {}) {
        const cell = VillageFrame.cellSize(base);
        return VillageFrame.toWorld(base,
            (building.col + building.w / 2 - base.cols / 2) * cell,
            (building.row + building.h / 2 - base.rows / 2) * cell, output);
    }
}
