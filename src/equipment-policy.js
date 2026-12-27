import { equipmentColumns, matchupGains } from './equipment-matchups.js';
import { MachineMount } from './machine-slots.js';
import { statelessRandom } from './simulation-sdk.js';

const preferences = {
    mining: ['boost', 'flip'],
    artillery: ['hammer', 'wire'],
    missile: ['vertical', 'wire'],
    rotor: ['ram', 'saw', 'bar', 'drum'],
    electric: ['claw', 'ring'],
    repair: ['crusher', 'flip'],
    hybrid: ['arm', 'drum'],
    mixed: [],
};

// Compare each mount both with its usual results and with the other choices.
// Measuring the change from its own mean stops one expensive weapon from
// dominating every decision merely because it is good against the control.
const rows = Object.values(matchupGains);
const typical = equipmentColumns.map((_, i) => rows.reduce((sum, row) => sum + row[i], 0) / rows.length);

export class EquipmentPolicy {
    static #visibleMatchups(view, config) {
        const samples = [];
        if (!view) return samples;
        let closest;
        for (const contact of view.cores) {
            if (!closest || contact.gap < closest.gap) closest = contact;
        }
        for (const b of closest?.village.buildings ?? []) {
            if (b.progress !== 1 || !matchupGains[b.type]) continue;
            // A machine covers an entire mount. A squad is also observed through
            // its fielded units, so don't count its hall as another full squad.
            if (!config.buildings[b.type].squad) samples.push(matchupGains[b.type]);
        }
        const types = new Set(
            view.enemies
                .filter((u) => u.hp > 0 && u.type !== 'worker' && (!closest || u.villageId === closest.target.id))
                .map((u) => u.type),
        );
        for (const [type, def] of Object.entries(config.buildings)) {
            if (def.squad && types.has(def.squad.type) && matchupGains[type]) samples.push(matchupGains[type]);
        }
        return samples;
    }
    static priorities(buildings, config, style, seed, view) {
        const samples = EquipmentPolicy.#visibleMatchups(view, config);
        const existing = new Set(buildings.map((b) => MachineMount.slot(b.type)));
        const fireSupport = buildings.some(
            (b) => config.buildings[b.type].weapon || config.buildings[b.type].squad?.type === 'ranged',
        );
        const priorities = new Map();
        for (const [i, type] of equipmentColumns.entries()) {
            if (existing.has(MachineMount.slot(type))) continue;
            const parts = config.buildings[type].cost.parts;
            const mean = typical[i];
            const observed = samples.length ? samples.reduce((sum, row) => sum + row[i], 0) / samples.length : mean;
            // Use the measured relative advantage for specialization. Style and
            // seeded taste matter most when no opponent is visible.
            const specialization = (observed - mean) / Math.max(600, mean);
            const efficiency = observed / parts;
            const taste = statelessRandom(seed, i + 1) / 4294967296;
            let score = efficiency * 0.45 + specialization * 3 + taste * (samples.length ? 0.25 : 1);
            if (preferences[style]?.includes(type)) score += 0.8;
            if (type === 'wire' && fireSupport) score += 0.6;
            if (type === 'boost' && existing.has('front')) score += 0.6;
            priorities.set(type, score);
        }
        return priorities;
    }
}
