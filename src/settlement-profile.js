import { statelessRandom } from '@gamekit/deterministic';

// A player and a generated IC use the same expansion steps.
export function villageGrid(level) {
    return { cols: 4 + 2 * level, rows: 3 + level, stage: Math.min(level - 1, 2) };
}

// Preferences are odds on legal next cells. They never prescribe a roster.
export const SETTLEMENT_STYLES = Object.freeze({
    mining: {
        label: ['채굴 마을', 'Mining camp'],
        weights: { magnet: 6, generator: 2, range: 2 },
    },
    artillery: {
        label: ['포격 요새', 'Mortar fort'],
        weights: { capacitorTurret: 6, artilleryHall: 3, shieldHall: 2 },
    },
    missile: {
        label: ['미사일 기지', 'Missile base'],
        weights: { missileTurret: 8, range: 2, piercerHall: 2 },
    },
    rotor: {
        label: ['회전 돌격대', 'Rotor raiders'],
        weights: { orbit: 5, engine: 4, chargerHall: 3, bomberHall: 2 },
    },
    electric: {
        label: ['전격 마을', 'Arc village'],
        weights: { coilTurret: 7, electricHall: 3, shieldHall: 2 },
    },
    repair: {
        label: ['수리 요새', 'Repair fort'],
        weights: { repairHall: 6, shieldHall: 3, generator: 2 },
    },
    mixed: { label: ['혼합 마을', 'Combined forces'], weights: {} },
    hybrid: {
        label: ['복합 요새', 'Hybrid fort'],
        weights: { missileTurret: 4, coilTurret: 4, capacitorTurret: 4 },
    },
});

const signatures = {
    missileTurret: 'missile', capacitorTurret: 'artillery', orbit: 'rotor',
    coilTurret: 'electric', repairHall: 'repair', magnet: 'mining',
};

// Name what actually got built. A failed connection cannot advertise a weapon.
export function settlementStyle(buildings, preference) {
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

// Field ranks and the regional objective have fixed budgets. The two middle
// routes emphasize different squads at comparable strength.
const regions = [
    { power: [10, 22, 37, 11], gate: 'mixed' },
    { power: [21, 48, 92, 75], gate: 'artillery' },
    { power: [48, 92, 160, 135], gate: 'missile' },
    { power: [53, 105, 180, 150], gate: 'rotor' },
    { power: [92, 180, 225, 200], gate: 'electric' },
    { power: [160, 220, 300, 265], gate: 'hybrid' },
];
const fieldStyles = ['artillery', 'missile', 'rotor', 'electric', 'repair', 'mixed', 'mining'];
const starterStyles = ['mixed', 'repair'];
const rewards = [250, 600, 1200];
const strongholdLoot = 1500;

export function settlementProfile(boardId, rank, slotId = 0, seed = 0) {
    const region = regions[boardId];
    const guard = rank === rewards.length;
    const targetPower = region.power[rank];
    const layoutSeed = statelessRandom(statelessRandom(seed, boardId), slotId + (guard ? 1 << 16 : 0));
    const choices = targetPower < 30 ? starterStyles : fieldStyles;
    const rare = rank === 2 && targetPower >= 75 && layoutSeed % 10 === 0;
    const style = guard ? region.gate : rare ? 'hybrid' : choices[layoutSeed % choices.length];
    // Area rises with the force budget while both edges follow player expansion.
    const villageLevel = Math.max(1, Math.ceil(Math.sqrt(targetPower / 3)) - 1);
    return {
        ...villageGrid(villageLevel),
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
