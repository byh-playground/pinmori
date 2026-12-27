import { GIANTS, GIANT_SIZE, giantId } from './giants.js';
import { UNIT_STATS } from './content.js';
import { UnitGrowth } from './unit-growth.js';

// Escort danger compares nearby hostile power with the player's deployed
// troops plus these fixed facility weights, in melee-equivalent points.
export const FACILITY_DEFENSE_WEIGHTS = Object.freeze({
    socket: 1, orbit: 2, capacitorTurret: 3, coilTurret: 3, missileTurret: 4,
});

// Visual model scale for giants. Species HP, speed, radius, loot and mass
// live in giants.js; this only sizes the articulated model and its labels.
// The body factor comes from GIANT_SIZE so the model, its strike parts,
// chain links, shadow and labels all grow with the collision radius.
export const GIANT_SCALE = 2.15 * GIANT_SIZE.body;

export class CampaignEncounter {
    static #loadouts = Object.fromEntries(Object.entries(GIANTS).map(([id, giant]) => [
        id, Object.freeze([giant.pattern.id]),
    ]));

    // A deployed base melee unit contributes one point of fighting power.
    static fighterPower(definition, maxHp, damageMultiplier) {
        const attack = Math.max(definition.damage ?? 0, definition.special?.referenceDamage ?? definition.special?.damage ?? 0);
        if (!attack) return 0;
        const reference = UNIT_STATS.melee;
        return (maxHp / reference.hp + attack * damageMultiplier / reference.damage) / 2;
    }

    static unitBodyScale(level, boss = false) { return UnitGrowth.size(level) * (boss ? GIANT_SCALE : 1); }
    static bossPatternsFor(unit) { return CampaignEncounter.#loadouts[giantId(unit)]; }
    static giantPattern(unit) { return GIANTS[giantId(unit)].pattern; }
}

// Stable public exports: callers use these named bindings, including render and
// simulation bundles. No instance or independent copy of the registry is created.
export const { fighterPower, unitBodyScale, bossPatternsFor, giantPattern } = CampaignEncounter;
