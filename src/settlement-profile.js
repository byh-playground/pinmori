// The route sets the strength of the opposition. It never reads player power.
// Order within a row is the site's fixed rank, from outpost to fortress.
function garrison(level, ...units) {
    return Object.freeze({ level, units: Object.freeze(units), squadCount: units.length });
}

const opening = [
    garrison(1, 'melee'),
    garrison(1, 'melee', 'ranged'),
    garrison(1, 'melee', 'ranged', 'shield'),
];
const memory = [
    garrison(1, 'melee', 'ranged'),
    garrison(1, 'melee', 'ranged', 'shield', 'ranged'),
    garrison(2, 'melee', 'shield', 'artillery'),
];
const processor = [
    memory[1],
    memory[2],
    garrison(2, 'melee', 'shield', 'shield', 'artillery', 'piercer'),
];
const copper = [
    garrison(1, 'melee', 'charger', 'charger', 'ranged'),
    garrison(2, 'melee', 'charger', 'ranged', 'shield'),
    garrison(2, 'melee', 'shield', 'charger', 'charger', 'electric', 'ranged'),
];
const capacitor = [
    memory[2],
    copper[2],
    garrison(3, 'shield', 'electric', 'piercer', 'ranged', 'repair', 'melee'),
];
const power = [
    processor[2],
    capacitor[2],
    garrison(4, 'shield', 'artillery', 'ranged', 'electric'),
];

const formations = [opening, memory, processor, copper, capacitor, power];
const rewards = [250, 600, 1200];
const profiles = formations.map(row => row.map((group, stage) =>
    Object.freeze({ ...group, stage, loot: rewards[stage] }),
));

export function settlementProfile(boardId, rank) {
    return profiles[boardId][rank];
}

export const strongholdLoot = 1500;
