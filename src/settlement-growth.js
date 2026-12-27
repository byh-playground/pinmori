import { CONFIG } from './expedition-config.js';
import { SettlementProfile } from './settlement-profile.js';
import { VillageMind } from './village-mind.js';
import { VillageAffiliation } from './world-village-directory.js';

export const RESIDENT_TYPES = Object.keys(CONFIG.units);

export const facilityByUnit = new Map(Object.entries(CONFIG.buildings)
    .filter(([, def]) => def.squad).map(([type, def]) => [def.squad.type, type]));

export class SettlementGrowth {
    static growthLimit(profile, style, guard) {
        return profile.targetPower * (guard ? 1 : SettlementProfile.traitsOf(style).growth);
    }
    static settlementBrain(profile, style, guard) {
        // A group's preference is stable even when a later upgrade changes its map label.
        const identity = style === 'mixed' ? profile.style : style;
        return VillageMind.record(identity, profile.layoutSeed, SettlementGrowth.growthLimit(profile, identity, guard));
    }
    static squadFacility(unit) {
        if (unit === CONFIG.buildings.core.workers.type) return 'core';
        const facility = facilityByUnit.get(unit);
        if (!facility) throw new Error('부대 시설이 없습니다. ' + unit);
        return facility;
    }
    static populationOf(counts) { return Object.values(counts).reduce((sum, count) => sum + count, 0); }
    static unitCounts(state) {
        const counts = Object.fromEntries(RESIDENT_TYPES.map((type) => [type, 0]));
        const id = VillageAffiliation.ownerId(state);
        for (const unit of state.units) if (unit.villageId === id && unit.hp > 0) counts[unit.type]++;
        return counts;
    }
}
