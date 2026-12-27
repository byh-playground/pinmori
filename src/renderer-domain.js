import { UnitImpactModel } from './unit-impact.js';
import { CONFIG, FP } from '@game/sim';
import { VillageFrame } from '@game/village-footprint';
import { UnitGrowth } from '@game/unit-growth';
import { BASE_UNIT_ART_SCALE, CELL, SPECIAL_ART } from '@game/art';
import { BODY_LAYOUTS } from './body-layout.js';
import { unitBodyScale } from './campaign-encounters.js';
import { giantId } from './giants.js';
import { BOSS_PATTERN_EFFECT } from './boss-patterns.js';

// Facility art and pointer picking use the same displayed village grid.
export class DeckRenderGeometry {
    static facilityScale(base) {
        return VillageFrame.cellSize(base) / CELL.width;
    }

    static buildCell(base, point) {
        const size = VillageFrame.cellSize(base);
        const local = VillageFrame.toLocal(base, point.x, point.y);
        const col = Math.floor((local.x + (base.cols * size) / 2) / size);
        const row = Math.floor((local.y + (base.rows * size) / 2) / size);
        return { col, row, inBounds: col >= 0 && row >= 0 && col < base.cols && row < base.rows };
    }
}

export class RenderPalette {
    static #hostileColors = ['#ff8c92', '#ffb06f', '#c1a3ff', '#85d8f0'];

    static factionColor(id = 0) {
        return id === 0 ? '#91e6c7' : RenderPalette.#hostileColors[(id - 1) % RenderPalette.#hostileColors.length];
    }
}

// Scalar presentation ranges and independent animation phases never affect simulation state.
export class RenderScalar {
    static clamp(value, low, high) {
        return Math.max(low, Math.min(high, value));
    }

    static phaseProgress({ remainingMs, durationMs }) {
        return RenderScalar.clamp(1 - remainingMs / durationMs, 0, 1);
    }

    static mineSwing(clock) {
        return (((clock % CONFIG.economy.mineMs) / CONFIG.economy.mineMs) * 8) % 4;
    }

    static idPhase(id) {
        if (typeof id === 'number') return id * 2.399;
        const value = String(id);
        let phase = 0;
        for (let i = 0; i < value.length; i += 1) phase += value.charCodeAt(i) * (i + 3);
        return phase * 0.47;
    }
}

export class UnitRenderState {
    // Repair actions share the attack animation but do not start a fight.
    static inCombat(unit) {
        return unit.hitMs > 0 || (unit.action === 'attack' && !CONFIG.units[unit.type].heal);
    }

    static orderedPart(unit, order) {
        return unit.chain?.[order.targetPart - 1] ?? unit;
    }

    static airborne(unit) {
        return UnitImpactModel.isAirborne(unit);
    }

    static unitScale(unit) {
        return (
            (unit.boss
                ? (BODY_LAYOUTS[giantId(unit)]?.scale ?? 0.86)
                : (CONFIG.units[unit.type].renderScale ?? SPECIAL_ART[unit.type]?.scale ?? BASE_UNIT_ART_SCALE)) *
            unitBodyScale(UnitGrowth.levelOf(unit), unit.boss)
        );
    }

    static isCharging(unit) {
        return (
            unit.hp > 0 && !UnitRenderState.airborne(unit) && !(unit.hitStopMs > 0) && unit.special?.phase === 'charge'
        );
    }

    static chargeTrailLength(velocity) {
        return Math.min(37, (velocity * CONFIG.timing.simulationStepMs) / (FP * 1000));
    }
}

export class EffectLayer {
    static groundThreat(special) {
        return special?.phase === 'warning' && (special.kind === 'charger' || special.kind === 'fuse');
    }

    static battleUnderlay(effect) {
        return (
            effect.type === 'hit' ||
            effect.type === 'kill' ||
            effect.attackKind === 'fuse' ||
            effect.attackKind === 'charger' ||
            effect.attackKind === BOSS_PATTERN_EFFECT
        );
    }
}

const scenery = [
    ['capBlue', 537, 666, 1.05],
    ['capBlue', 565, 703, 0.82],
    ['capTeal', 492, 710, 0.55],
    ['resistor', 545, 583, 0.72],
    ['ledGreen', 666, 641, 0.84],
    ['crate', 669, 596, 0.65],
    ['fixedChip', 209, 1099, 0.95],
    ['crate', 272, 1116, 0.8],
    ['spool', 140, 1073, 0.72],
    ['resistor', 190, 1241, 1.1],
    ['capBlue', 278, 1370, 1.22],
    ['capBlue', 333, 1385, 0.8],
    ['fixedChip', 250, 481, 1.13],
    ['ledAmber', 275, 435, 0.54],
    ['resistor', 156, 550, 0.66],
    ['capBlue', 259, 332, 1.16],
    ['capTeal', 308, 340, 0.85],
    ['capBlue', 301, 261, 1],
    ['capBlue', 1115, 345, 1.23],
    ['capTeal', 1156, 362, 0.79],
    ['spool', 1125, 394, 0.58],
    ['fixedChip', 1519, 381, 1.22],
    ['ledAmber', 1592, 422, 0.81],
    ['resistor', 1547, 253, 1.04],
    ['ledGreen', 798, 1326, 1.22],
    ['ledAmber', 832, 1305, 0.85],
    ['crate', 800, 1381, 0.8],
    ['capBlue', 1167, 1169, 1.28],
    ['capBlue', 1205, 1217, 1.09],
    ['capTeal', 1251, 1175, 0.84],
    ['fixedChip', 1592, 1180, 1.33],
    ['ledPink', 1640, 1099, 1.01],
    ['spool', 1508, 1217, 0.82],
    ['resistor', 345, 145, 1],
    ['spool', 400, 126, 0.88],
    ['ledGreen', 690, 228, 0.7],
    ['fixedChip', 822, 166, 0.62],
    ['capTeal', 1595, 1354, 1.27],
    ['capBlue', 1649, 1382, 1],
    ['crate', 82, 680, 0.63],
    ['crate', 110, 709, 0.71],
    ['resistor', 84, 923, 0.73],
    ['spool', 1706, 506, 0.8],
    ['capBlue', 1646, 526, 0.75],
    ['resistor', 1602, 965, 0.86],
    ['ledGreen', 669, 1044, 0.62],
    ['crate', 710, 1119, 0.85],
    ['resistor', 636, 1220, 0.92],
];

export class ShowcaseScenery {
    static items() {
        return [
            ...CONFIG.boards.flatMap((board, i) =>
                scenery.map(([asset, x, y, scale]) => ({
                    asset:
                        i % 3 === 1 && asset === 'capBlue'
                            ? 'capTeal'
                            : i % 3 === 2 && asset === 'capTeal'
                              ? 'capPink'
                              : asset,
                    x: board.x + x,
                    y: board.y + y,
                    scale,
                })),
            ),
            ...(CONFIG.landmarks ?? []),
        ];
    }
}
