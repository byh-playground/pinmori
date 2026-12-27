import { statelessRandom } from './simulation-sdk.js';

export class SettlementProfile {
    // Fixed for a village's lifetime. The radar label may change after a build.
    // Growth caps full strength, aggression weights fights, investment brings
    // forward the point where a village starts saving for a larger deck.
    static traits(growth, aggression, investment = 1) {
        return Object.freeze({ growth, aggression, investment });
    }

    // A player and a generated IC use the same expansion steps.
    static grid(level) {
        return { cols: 4 + 2 * level, rows: 3 + level, stage: Math.min(level - 1, 2) };
    }

    static traitsOf(style) {
        return SETTLEMENT_STYLES[style].traits;
    }

    // Name what actually got built. A failed connection cannot advertise a weapon.
    static styleOf(buildings, preference) {
        const counts = new Map();
        for (const building of buildings) {
            const style = signatures[building.type];
            if (style) counts.set(style, (counts.get(style) ?? 0) + 1);
        }
        if (['missile','artillery','electric'].every(style => counts.has(style))) return 'hybrid';
        const strongest = Math.max(0, ...counts.values());
        if (counts.get(preference) === strongest) return preference;
        const leaders = [...counts].filter(([, n]) => n === strongest);
        return leaders.length === 1 ? leaders[0][0] : 'mixed';
    }

    static forCamp(boardId, rank, slotId = 0, seed = 0) {
        const region = regions[boardId];
        const guard = rank === rewards.length;
        const anchor = region.power[rank];
        const layoutSeed = statelessRandom(statelessRandom(seed, boardId), slotId + (guard ? 1 << 16 : 0));
        const variation = guard ? 0 : (statelessRandom(layoutSeed, 71) % 11 - 5) / 100;
        const targetPower = Math.max(10, Math.round(anchor * (1 + variation)));
        const choices = targetPower < 30 ? starterStyles : fieldStyles;
        const rare = rank === 2 && targetPower >= 75 && layoutSeed % 10 === 0;
        const style = guard ? region.gate : rare ? 'hybrid' : choices[layoutSeed % choices.length];
        // Area rises with the force budget while both edges follow player expansion.
        const villageLevel = Math.max(1, Math.ceil(Math.sqrt(targetPower / 3)) - 1);
        return {
            ...SettlementProfile.grid(villageLevel),
            compactGrid: true,
            targetPower,
            layoutSeed,
            rank,
            style,
            // One shared parts ceiling per power tier. Core and deck are already present.
            partsBudget: Math.ceil(targetPower / 2) * 50,
            loot: guard ? (boardId ? strongholdLoot : rewards[0]) : rewards[rank],
        };
    }

    // A rectangle is paid for once. Scans carry its final type, not its transaction history.
    static loot(profile, layout, fullPower, buildings) {
        const invested = layout.reduce((sum, building) => {
            if (building.progress !== 1 || building.type === 'core') return sum;
            const def = buildings[building.type];
            return sum + def.cost.parts;
        }, 0);
        // Initial generation never exceeds either budget. Reward growth beyond
        // each independently, up to one extra core, in bundles of ten parts.
        const strength = Math.max(0, fullPower / profile.targetPower - 1);
        const construction = Math.max(0, invested / profile.partsBudget - 1);
        const bonus = Math.min(1, (strength + construction) / 2);
        return profile.loot + Math.round(profile.loot * bonus / 10) * 10;
    }

    // The opening village is deliberately weaker than the player's starting
    // squad: one small deck, a capped budget and a fixed reward. It respawns
    // with the same profile, so the first-battle site stays a soft target.
    static forSite(boardId, site, seed = 0) {
        const profile = SettlementProfile.forCamp(boardId, site.rank, site.id, seed);
        if (!site.opening) return profile;
        return {
            ...profile,
            stage: 0,
            targetPower: 8,
            partsBudget: 100,
            loot: 300,
            coreHp: 900,
            style: 'mixed',
            opening: true,
        };
    }
}

// Preferences weight legal rectangle recipes without prescribing a roster.
export const SETTLEMENT_STYLES = Object.freeze({
    mining: {
        traits: SettlementProfile.traits(5, 0.6, 1.6),
        label: ['채굴 마을', 'Mining camp'],
        weights: { magnet: 6, generator: 2, range: 2 },
    },
    artillery: {
        traits: SettlementProfile.traits(1.5, 1),
        label: ['포격 요새', 'Mortar fort'],
        weights: { capacitorTurret: 6, artilleryHall: 3, shieldHall: 2 },
    },
    missile: {
        traits: SettlementProfile.traits(2, 1.1),
        label: ['미사일 기지', 'Missile base'],
        weights: { missileTurret: 8, range: 2, piercerHall: 2 },
    },
    rotor: {
        traits: SettlementProfile.traits(1.75, 1.35, 0.9),
        label: ['회전 돌격대', 'Rotor raiders'],
        weights: { orbit: 5, engine: 4, chargerHall: 3, bomberHall: 2 },
    },
    electric: {
        traits: SettlementProfile.traits(1.75, 1.1),
        label: ['전격 마을', 'Arc village'],
        weights: { coilTurret: 7, electricHall: 3, shieldHall: 2 },
    },
    repair: {
        traits: SettlementProfile.traits(1.5, 0.8, 1.1),
        label: ['수리 요새', 'Repair fort'],
        weights: { repairHall: 6, shieldHall: 3, generator: 2 },
    },
    mixed: { traits: SettlementProfile.traits(2, 1), label: ['혼합 마을', 'Combined forces'], weights: {} },
    hybrid: {
        traits: SettlementProfile.traits(1.5, 1.1),
        label: ['복합 요새', 'Hybrid fort'],
        weights: { missileTurret: 4, coilTurret: 4, capacitorTurret: 4 },
    },
});

const signatures = {
    missileTurret: 'missile', capacitorTurret: 'artillery', orbit: 'rotor',
    coilTurret: 'electric', repairHall: 'repair', magnet: 'mining',
};

// Adjacent boards share part of their strength range. Only field budgets
// vary around the regional anchor. A gate keeps its advertised target.
const regions = [
    { power: [10, 22, 37, 27], gate: 'mixed' },
    { power: [20, 37, 65, 60], gate: 'artillery' },
    { power: [37, 65, 110, 100], gate: 'missile' },
    { power: [55, 100, 160, 150], gate: 'rotor' },
    { power: [90, 150, 230, 210], gate: 'electric' },
    { power: [140, 220, 320, 300], gate: 'hybrid' },
];
const fieldStyles = ['artillery', 'missile', 'rotor', 'electric', 'repair', 'mixed', 'mining'];
const starterStyles = ['mixed', 'repair'];
const rewards = [250, 600, 1200];
const strongholdLoot = 1500;
