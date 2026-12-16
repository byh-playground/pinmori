import { statelessRandom } from '@gamekit/deterministic';

// A player and a generated IC use the same expansion steps.
export function villageGrid(level) {
    return { cols: 4 + 2 * level, rows: 3 + level, stage: Math.min(level - 1, 2) };
}

// The first mount defines the specialization. Further mounts and squads repeat
// in order as the budget grows. Support buildings do not add offensive power.
export const SETTLEMENT_STYLES = Object.freeze({
    mining: {
        label: ['채굴 마을', 'Mining camp'],
        support: ['magnet'],
        mounts: ['socket'],
        squads: ['barracks', 'range', 'shieldHall'],
    },
    artillery: {
        label: ['포격 요새', 'Mortar fort'],
        mounts: ['capacitorTurret'],
        squads: ['shieldHall', 'range', 'artilleryHall', 'repairHall'],
    },
    missile: {
        label: ['미사일 기지', 'Missile base'],
        mounts: ['missileTurret'],
        squads: ['range', 'barracks', 'shieldHall', 'piercerHall'],
    },
    rotor: {
        label: ['회전 돌격대', 'Rotor raiders'],
        behavior: 'roam',
        support: ['engine'],
        mounts: ['orbit'],
        squads: ['chargerHall', 'barracks', 'shieldHall', 'bomberHall'],
    },
    electric: {
        label: ['전격 마을', 'Arc village'],
        mounts: ['coilTurret'],
        squads: ['electricHall', 'shieldHall', 'barracks', 'range'],
    },
    repair: {
        label: ['수리 요새', 'Repair fort'],
        mounts: ['socket', 'coilTurret'],
        squads: ['shieldHall', 'repairHall', 'piercerHall', 'range'],
    },
    mixed: {
        label: ['혼합 마을', 'Combined forces'],
        mounts: ['socket', 'capacitorTurret', 'orbit', 'missileTurret'],
        squads: ['barracks', 'range', 'shieldHall', 'artilleryHall', 'chargerHall'],
    },
    hybrid: {
        label: ['희귀 복합 요새', 'Rare hybrid'],
        mounts: ['missileTurret', 'coilTurret', 'capacitorTurret'],
        squads: ['shieldHall', 'electricHall', 'repairHall', 'piercerHall'],
    },
});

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
const fieldStyles = ['artillery', 'missile', 'rotor', 'electric', 'repair', 'mixed'];
const starterStyles = ['mining', 'mixed'];
const rewards = [250, 600, 1200];
const strongholdLoot = 1500;

export function settlementProfile(boardId, rank, slotId = 0, seed = 0) {
    const region = regions[boardId];
    const guard = rank === rewards.length;
    const targetPower = region.power[rank];
    const layoutSeed = statelessRandom(seed ^ boardId, slotId);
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
        behavior: guard ? 'guard' : (SETTLEMENT_STYLES[style].behavior ?? 'patrol'),
        loot: guard ? (boardId ? strongholdLoot : rewards[0]) : rewards[rank],
    };
}
