import { SeededPRNG } from '@gamekit/deterministic';
import { BARRACKS_SHAPES, nextBarracks } from './barracks.js';
import { SOCKET_SHAPES, nextSocket } from './sockets.js';
import { combatPower } from './combat-power.js';
import { SETTLEMENT_STYLES } from './settlement-profile.js';
import { MAX_VILLAGE_UNITS } from './sim.js';

// Each variant keeps the original block order. The first tile is the anchor,
// including for shapes which grow to its left or above it.
function variants(shape) {
    const result = new Map();
    let cells = shape;
    for (let turn = 0; turn < 4; turn++) {
        for (const sign of [-1, 1]) {
            const variant = cells.map(({ col, row }) => ({ col: col * sign || 0, row: row || 0 }));
            result.set(variant.map(cell => [cell.col, cell.row]).join('/'), variant);
        }
        cells = cells.map(({ col, row }) => ({ col: -row, row: col }));
    }
    return [...result.values()];
}

const patterns = Object.fromEntries(
    Object.entries({ ...BARRACKS_SHAPES, ...SOCKET_SHAPES }).map(([type, shape]) => [
        type,
        variants(shape),
    ]),
);

// A valid outline by itself does not prove that placing its cells works.
// Replay the same connection choices as the player, including older ID ties.
function joinsAsPlanned(buildings, type, col, row, cells, id) {
    const next = Object.hasOwn(BARRACKS_SHAPES, type) ? nextBarracks : nextSocket;
    let list = buildings;
    for (const [i, cell] of cells.entries()) {
        const chain = next(list, col + cell.col, row + cell.row);
        if (chain.buildingId !== (i ? id : null)) return false;
        if (i === cells.length - 1) return chain.type === type;
        const group = { id, type: chain.type, col, row, cells: chain.cells };
        if (!i) list = buildings.concat(group);
        else list[list.length - 1] = group;
    }
}

function planner(base, buildings, config, seed) {
    const { cols, rows } = base;
    const rng = new SeededPRNG(seed);
    const occupied = new Uint8Array(cols * rows);
    function mark(building) {
        const { col, row, cells } = building;
        if (cells) {
            for (const c of cells) occupied[(row + c.row) * cols + col + c.col] = 1;
        } else {
            const def = config.buildings[building.type];
            for (let dy = 0; dy < def.h; dy++)
                occupied.fill(1, (row + dy) * cols + col, (row + dy) * cols + col + def.w);
        }
    }
    buildings.forEach(mark);
    // Arm the front half of the deck and seat ranged squads behind the core.
    // Start near each half's centre, leaving room for expansion on both edges.
    const front = Array.from({ length: cols }, (_, i) => i);
    const distance = col => Math.abs(col + 0.5 - cols * 0.75);
    front.sort((a, b) => distance(a) - distance(b));
    const rear = front.map(col => cols - 1 - col);
    let id = Math.max(...buildings.map(b => b.id)) + 1;
    return type => {
        const def = config.buildings[type];
        if (def.unique && buildings.some(b => b.type === type)) return null;
        const choices = patterns[type];
        const first = rng.nextInt(choices.length);
        const firstRow = rng.nextInt(rows);
        const forward = def.weapon || def.powerPerSecond || config.units[def.squad?.type]?.frontOffset > 0;
        for (const col of forward ? front : rear) {
            for (let j = 0; j < rows; j++) {
                const row = (firstRow + j) % rows;
                if (occupied[row * cols + col]) continue;
                for (let k = 0; k < choices.length; k++) {
                    const cells = choices[(first + k) % choices.length];
                    if (cells.some(c => {
                        const x = col + c.col, y = row + c.row;
                        return x < 0 || x >= cols || y < 0 || y >= rows || occupied[y * cols + x];
                    })) continue;
                    if (!joinsAsPlanned(buildings, type, col, row, cells, id)) continue;
                    const cost = def.squad ? cells.length * config.buildings.barracks.cost.parts
                        : def.cost.parts;
                    const building = {
                        id: id++, type, col, row, cells: cells.map(c => ({ ...c })),
                        invested: { parts: cost, energy: 0 },
                    };
                    mark(building);
                    return building;
                }
            }
        }
        return null;
    };
}

// Choose from each style's roster using the same full-strength estimate shown
// on the map. Extra power comes from real squads and mounts, not level bonuses.
function buildOrder(profile, config) {
    const { targetPower } = profile;
    const style = SETTLEMENT_STYLES[profile.style];
    const order = [...(style.support ?? [])];
    const strength = type => combatPower({ buildings: [{ type, progress: 1 }] }, []).full;
    let demand = 0;
    let remaining = targetPower;
    const mounts = Math.ceil(targetPower / 40);
    for (let i = 0; i < mounts; i++) {
        const type = style.mounts[i % style.mounts.length];
        const weapon = config.buildings[type].weapon;
        order.push(type);
        demand += weapon.energy * 1000 / weapon.intervalMs;
        remaining -= strength(type);
    }
    for (const type of style.support ?? []) demand += config.buildings[type].energyPerSecond ?? 0;
    const { core, generator } = config.buildings;
    for (let supply = core.powerPerSecond; supply < demand; supply += generator.powerPerSecond)
        order.push('generator');

    let capacity = core.workers.capacity;
    const values = style.squads.map(type => ({ type, power: strength(type) }));
    for (let i = 0; remaining > 0; i++) {
        let next = values[i % values.length];
        if (remaining < next.power) {
            for (const candidate of values)
                if (Math.abs(remaining - candidate.power) < Math.abs(remaining - next.power))
                    next = candidate;
            if (i && next.power >= remaining * 2) break;
        }
        capacity += config.buildings[next.type].squad.capacity;
        if (capacity > MAX_VILLAGE_UNITS) break;
        order.push(next.type);
        remaining -= next.power;
    }
    return order;
}

export function settlementLayout(profile, config) {
    const { cols, rows, layoutSeed } = profile;
    const buildings = [{
        id: 0, type: 'core', col: cols / 2 - 1, row: Math.floor(rows / 2) - 1,
        invested: { parts: 0, energy: 0 },
    }];
    const place = planner(profile, buildings, config, layoutSeed);
    for (const type of buildOrder(profile, config)) {
        const group = place(type);
        if (!group) throw new Error('Cannot fit settlement facility: ' + type);
        buildings.push(group);
    }
    return buildings.map(({ type, col, row, cells, invested }) => ({ type, col, row, cells, invested }));
}

export function settlementAddition(village, config) {
    const { mounts } = SETTLEMENT_STYLES[village.style];
    const place = planner(village.base, village.buildings, config, village.id);
    const group = place(mounts[0]);
    if (!group) return null;
    const { type, col, row, cells, invested } = group;
    return { type, col, row, cells, invested };
}
