import { SeededPRNG, statelessRandom } from './simulation-sdk.js';
import { BARRACKS_SHAPES, nextBarracks } from './barracks.js';
import { SOCKET_SHAPES, nextSocket } from './sockets.js';
import { combatPower } from './combat-power.js';
import { rulesOf } from './mode-rules.js';
import { SETTLEMENT_STYLES, aiTraits } from './settlement-profile.js';
import { CORE_REPAIR_COST, getBuildingAtCell, getBuildPreview, getRectPreview, getVillageExpansion } from './sim.js';
import { machinePlans } from './rect-build.js';

// Transformed outlines are hints only. No shape is placed as a whole.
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

const steps = [[0, 1], [0, -1], [1, 0], [-1, 0]];
const families = ['barracks', 'socket'];
const shapes = { ...BARRACKS_SHAPES, ...SOCKET_SHAPES };
const patterns = Object.fromEntries(Object.entries(shapes).map(([type, shape]) => [type, variants(shape)]));
const planning = { attempts: 5, desired: 0.92, closeEnough: 0.99, samplesPerFamily: 4 };
const firstChoiceBoost = 3;
const scouting = { weight: 10, minimumBudgetRatio: 1.5 };
const attributeCache = new WeakMap();

function attributes(config) {
    if (attributeCache.has(config)) return attributeCache.get(config);
    const values = Object.fromEntries([...Object.keys(shapes), ...machinePlans.flatMap(plan => plan[2])].map(type => {
        const def = config.buildings[type];
        const power = combatPower({ buildings: [{ type, progress: 1 }] }, []).full;
        const draw = def.weapon ? 1000 * def.weapon.energy / def.weapon.intervalMs :
            def.energyPerSecond ?? (def.energyPerScan ? 1000 * def.energyPerScan / def.scanIntervalMs : 0);
        return [type, { power, net: (def.powerPerSecond ?? 0) - draw }];
    }));
    attributeCache.set(config, values);
    return values;
}

// A shape is a scoring opportunity only. Check whether the actual prefix can
// still grow into it, including bounds, occupancy and the oldest-neighbour tie.
function canContinue(state, next, anchor, chain, type, occupied) {
    const { cols, rows } = state.base;
    for (const variant of patterns[type]) {
        if (!chain.cells.every(c => variant.some(v => v.col === c.col && v.row === c.row))) continue;
        const missing = variant.filter(v => !chain.cells.some(c => c.col === v.col && c.row === v.row));
        if (missing.some(c => {
            const x = anchor.col + c.col, y = anchor.row + c.row;
            return x < 0 || y < 0 || x >= cols || y >= rows || occupied[y * cols + x];
        })) continue;
        const group = { ...anchor, cells: chain.cells, type: chain.type };
        const list = state.buildings.filter(b => b.id !== anchor.id);
        list.push(group);
        for (const c of missing) {
            const result = next(list, anchor.col + c.col, anchor.row + c.row);
            if (result.buildingId === anchor.id) return true;
        }
    }
    return false;
}

function sampleTiles(state, occupied, rng, last) {
    const { buildings, base: { cols, rows } } = state;
    // Sample isolated and adjoining tiles, then let the same player preview
    // decide which group, cost and role each single click would produce.
    const candidates = new Set();
    function offer(col, row, family) {
        if (col < 0 || col >= cols || row < 0 || row >= rows) return;
        const index = row * cols + col;
        if (!occupied[index]) candidates.add(index * 2 + family);
    }
    for (let family = 0; family < families.length; family++) {
        for (let i = 0; i < planning.samplesPerFamily; i++) offer(rng.nextInt(cols), rng.nextInt(rows), family);
        const open = buildings.filter(b => b.cells && b.cells.length < 4 &&
            Boolean(state.config.buildings[b.type].squad) === (family === 0));
        if (!open.length) continue;
        const groups = new Set([open[rng.nextInt(open.length)]]);
        if (open.includes(last)) groups.add(last);
        for (const b of groups) for (const c of b.cells)
            for (const [dx,dy] of steps) offer(b.col + c.col + dx, b.row + c.row + dy, family);
    }

    return candidates;
}

function decision(state, profile, rng, stats, biases, last, live) {
    const { buildings, base: { cols, rows } } = state;
    const preference = SETTLEMENT_STYLES[profile.style].weights;
    // A minimum-strength NPC still needs one legal starter barracks, even if
    // the unchanged authored strength tier is now below that squad's value.
    const targetPower = Math.max(profile.targetPower, stats.barracks.power);
    const counts = {};
    const occupied = new Uint8Array(rows * cols);
    let power = 0, net = 0, squads = 0, attackers = 0;
    for (const b of buildings) {
        counts[b.type] = (counts[b.type] ?? 0) + 1;
        const def = state.config.buildings[b.type];
        if (def.squad) {
            squads++;
            if (!state.config.units[def.squad.type].heal) attackers++;
        }
        power += stats[b.type]?.power ?? 0;
        net += stats[b.type]?.net ?? def.powerPerSecond ?? 0;
        if (b.cells) {
            for (const cell of b.cells) occupied[(b.row + cell.row) * cols + b.col + cell.col] = 1;
        } else {
            for (let dy = 0; dy < def.h; dy++)
                occupied.fill(1, (b.row + dy) * cols + b.col, (b.row + dy) * cols + b.col + def.w);
        }
    }

    const lowPower = live && (net < 0 || state.resources.energy < live.energyFloor);
    // Value a legal path to the first scanner, including its one-to-three
    // tile prefixes. Small starting budgets need room for combat squads.
    // Once active, the village can save real income for the final conversion.
    const weights = { ...preference };
    const canScout = profile.roaming && (live ? !live.threat :
        profile.partsBudget >= scouting.minimumBudgetRatio * state.config.buildings.radar.cost.parts);
    if (lowPower) weights.generator = 8;
    else if (canScout && !counts.radar) weights.radar = scouting.weight;
    const candidates = sampleTiles(state, occupied, rng, last);
    let total = 0, winner;
    for (const key of candidates) {
        const family = key % 2, index = Math.floor(key / 2);
        const col = index % cols, row = Math.floor(index / cols);
        const block = families[family];
        const preview = getBuildPreview(state, block, col, row);
        // A live village can plan a legal placement before it has the funds.
        // The command still requires a successful preview before execution.
        if (!preview.ok && !(live?.canSave && preview.code === 'parts')) continue;
        const { chain, cost } = preview;
        const old = chain.buildingId == null ? null : buildings.find(b => b.id === chain.buildingId);
        const result = chain.type;
        const newPower = power + stats[result].power - (stats[old?.type]?.power ?? 0);
        const newNet = net + stats[result].net - (stats[old?.type]?.net ?? 0);
        const needSquad = family && !squads;
        const reserve = needSquad ? stats.barracks.power : 0;
        if (newPower + reserve > targetPower + 1e-8) continue;
        const remaining = state.resources.parts - cost.parts;
        if (needSquad && remaining < state.config.buildings.barracks.cost.parts) continue;
        // Stay within the initial operating budget. In live play a village
        // can earn more parts and must be able to start a new power chain.
        if (!live && newNet < 0 && newNet < net && remaining < state.config.buildings.generator.cost.parts) continue;
        // Converting the last offensive squad into healers strands the IC.
        // Other conversions can trade a little headline strength for utility.
        if (live && attackers <= 1 && state.config.units[state.config.buildings[result].squad?.type]?.heal) continue;

        const anchor = old ?? { col, row, id: buildings.at(-1).id + 1 };
        let affinity = weights[result] ?? 1;
        if (affinity > 1 && !counts[result]) affinity *= firstChoiceBoost;
        const next = family ? nextSocket : nextBarracks;
        for (const [type, weight] of Object.entries(weights)) {
            if (shapes[type].length <= chain.cells.length ||
                Boolean(BARRACKS_SHAPES[type]) !== (family === 0) ||
                (state.config.buildings[type].unique && counts[type])) continue;
            if (canContinue(state, next, anchor, chain, type, occupied)) {
                const bonus = counts[type] ? 1 : firstChoiceBoost;
                affinity = Math.max(affinity, weight * bonus * chain.cells.length / shapes[type].length);
            }
        }

        let weight = affinity * biases[family] * (old ? biases.connect : 1);
        if (old && weights[old.type] && counts[old.type] === 1) weight /= weights[old.type];
        if (newNet < 0 && newNet < net) weight *= 0.025;
        if (result === 'generator' && net <= 2) weight *= net < 0 ? 200 : 16;
        if (net < 0 && newNet <= net && result !== 'orbit' && result !== 'socket') weight *= 0.1;
        if (old?.type === 'generator' && newNet < 1) weight *= 0.02;
        if (preview.linked) weight *= 2;
        if (newPower < power && newNet <= net && !(live && weights[result])) weight *= 0.25;
        if (family && !squads) weight *= 0.3;
        if (!live && remaining < (profile.targetPower - newPower) * 12 && newPower - power < cost.parts / 12)
            weight *= 0.04;
        if (result === 'radar' && !weights.radar) weight *= 0.05;
        if (lowPower && newNet < net) weight *= 0.25;
        if (live?.threat && newPower > power) weight *= 4;
        if (old && old === last) weight *= 2;
        // Weighted reservoir sampling holds one candidate, never a queue of future actions.
        total += weight;
        if (rng.nextInt(1000000) * total < weight * 1000000)
            winner = { command: { type: 'build', buildingType: block, col, row },
                old, chain, cost, power: newPower, net: newNet };
    }
    return winner;
}

function preferences(rng) {
    const sockets = (1 + rng.nextInt(8)) / 10;
    return { 0: 1 - sockets, 1: sockets, connect: (2 + rng.nextInt(15)) / 4 };
}

// One machine per developed opponent. The seed chooses among affordable
// footprints, never among unseen opponents or future income.
function machineOrder(state, config, stats, seed, headroom, budget) {
    const { cols, rows } = state.base;
    if (cols < 8 || budget < config.buildings.ram.cost.parts ||
        state.buildings.some(b => config.buildings[b.type].machine)) return null;
    const choices = [];
    for (const [a, b, types] of machinePlans) {
        for (const type of types) {
            if (config.buildings[type].cost.parts > budget || stats[type].power > headroom) continue;
            choices.push({ type, w: a * 2, h: b * 2 });
        }
    }
    const tried = new Set();
    for (let i = 0; i < choices.length; i++) {
        const { type, w, h } = choices[(seed + i) % choices.length];
        const footprint = w + 'x' + h;
        if (tried.has(footprint)) continue;
        tried.add(footprint);
        for (const [width, height] of w === h ? [[w,h]] : [[w,h],[h,w]]) {
            for (let row = 0; row <= rows - height; row++) {
                for (let col = 0; col <= cols - width; col++) {
                    const preview = getRectPreview(state, type, col, row, width, height);
                    if (!preview.ok && preview.code !== 'parts') continue;
                    return { command: { type: 'buildRect', buildingType: type, col, row, w: width, h: height }, preview };
                }
            }
        }
    }
    return null;
}

function assemble(profile, config, rng, stats) {
    const { cols, rows, partsBudget } = profile;
    const biases = preferences(rng);
    const buildings = [{
        id: 0, type: 'core', col: cols / 2 - 1, row: Math.floor(rows / 2) - 1,
        w: 2, h: 2, progress: 1, replenishMs: 0, invested: { parts: 0, energy: 0 },
    }];
    const state = { config, base: profile, buildings, resources: { parts: partsBudget, energy: 0 } };
    // Keep most of the initial budget for a garrison. Fixed gate settlements
    // retain their authored defenses. Live purchases use the same preview.
    if (profile.rank < 3) {
        const order = machineOrder({ ...state, status: 'playing', base: { ...profile, hp: 1 } },
            config, stats, profile.layoutSeed, profile.targetPower - stats.barracks.power, partsBudget / 3);
        if (order) {
            const { command, preview } = order;
            state.resources.parts -= preview.cost.parts;
            buildings.push({ id: buildings.length, type: command.buildingType, col: command.col, row: command.row,
                w: 1, h: 1, progress: 1, cells: preview.cells, invested: preview.cost });
        }
    }
    let last, bestPower = 0, best;
    for (let turn = 0; turn < cols * rows; turn++) {
        const move = decision(state, profile, rng, stats, biases, last);
        if (!move) break;
        const { command, chain, cost, old, power, net } = move;
        state.resources.parts -= cost.parts;
        const b = { id: old?.id ?? buildings.length, type: chain.type, cells: chain.cells,
            col: old?.col ?? command.col, row: old?.row ?? command.row, w: 1, h: 1, progress: 1,
            invested: { parts: (old?.invested.parts ?? 0) + cost.parts, energy: 0 } };
        if (old) buildings[old.id] = b;
        else buildings.push(b);
        last = b;
        if (net >= 0 && power >= bestPower && buildings.some(b => config.buildings[b.type].squad)) {
            bestPower = power;
            best = buildings.slice();
        }
        if (bestPower >= profile.targetPower * planning.closeEnough || state.resources.parts < config.buildings.socket.cost.parts) break;
    }
    return { buildings: best, power: bestPower };
}

// Another sequence of individual placements can use space left stranded by an
// unlucky early connection. All attempts have the same power and parts limits.
export function settlementLayout(profile, config) {
    const rng = new SeededPRNG(profile.layoutSeed);
    const stats = attributes(config);
    let winner;
    for (let attempt = 0; attempt < planning.attempts; attempt++) {
        const plan = assemble(profile, config, rng, stats);
        if (!winner || plan.power > winner.power) winner = plan;
        if (winner.power >= profile.targetPower * planning.desired) break;
    }
    if (!winner.buildings) throw new Error('IC has no affordable combat squad');
    return winner.buildings;
}

const economy = Object.freeze({
    repairCooldownMs: 6000,
    repairHealth: 0.75,
    reserveEnergy: 0.25,
    incomeTimeoutMs: 12000,
    expansionFill: 0.8,
});

// Treat unfinished facilities as committed spending and strength. This keeps
// several fast clicks from exceeding the budget before construction completes.
function committedPower(buildings, stats) {
    return buildings.reduce((total, b) => total + (stats[b.type]?.power ?? 0), 0);
}

function clearSavings(brain) {
    delete brain.plan;
    delete brain.savingLevel;
    delete brain.savingParts;
    delete brain.savingSinceMs;
}

function trackSavings(brain, parts, nowMs) {
    if (brain.savingParts === undefined || parts > brain.savingParts) brain.savingSinceMs = nowMs;
    brain.savingParts = parts;
}

function startBuild(brain, command) {
    clearSavings(brain);
    brain.lastCell = { col: command.col, row: command.row };
    return { type: 'build', buildingType: command.buildingType, ...brain.lastCell };
}

export function economyCommand(village, config, brain, { threat, retreat }) {
    const { base, resources, buildings, elapsedMs } = village;
    const damaged = base.hp < base.maxHp;
    const urgent = retreat || base.hp < base.maxHp * economy.repairHealth;
    if (damaged && (urgent || !threat) && elapsedMs >= (brain.repairAtMs ?? 0) &&
        resources.parts >= CORE_REPAIR_COST.parts && resources.energy >= CORE_REPAIR_COST.energy) {
        brain.repairAtMs = elapsedMs + economy.repairCooldownMs;
        return { type: 'repair' };
    }
    if (retreat || resources.parts < config.buildings.barracks.cost.parts) return null;

    const stats = attributes(config);
    const power = committedPower(buildings, stats);
    if (power >= brain.limit) {
        clearSavings(brain);
        return null;
    }
    if (!village.stronghold && base.cols >= 8 &&
        buildings.some(b => config.buildings[b.type].squad && b.progress === 1)) {
        const budget = Math.max(resources.parts, config.buildings.ram.cost.parts);
        const order = machineOrder(village, config, stats, brain.seed, brain.limit - power, budget);
        if (order?.preview.ok) {
            clearSavings(brain);
            return order.command;
        }
        // A growing village needs several hauls to afford its first machine.
        // Release the reserve as soon as income dries up or an enemy approaches.
        if (order && !threat && !brain.plan && !brain.savingLevel) {
            trackSavings(brain, resources.parts, elapsedMs);
            if (elapsedMs - brain.savingSinceMs < economy.incomeTimeoutMs) return null;
        }
    }

    // Keep a worthwhile project through normal deliveries. A depleted source
    // or a new threat allows an affordable alternative on this turn.
    if (brain.plan || brain.savingLevel) trackSavings(brain, resources.parts, elapsedMs);
    const stalled = brain.savingSinceMs != null &&
        elapsedMs - brain.savingSinceMs >= economy.incomeTimeoutMs;
    const canSave = !threat && !stalled;
    if (brain.plan) {
        const { buildingType, col, row } = brain.plan;
        const check = getBuildPreview(village, buildingType, col, row);
        if (check.ok) {
            const prior = buildings.find(b => b.id === check.chain.buildingId);
            const gain = stats[check.chain.type].power - (stats[prior?.type]?.power ?? 0);
            if (power + gain <= brain.limit + 1e-8) return startBuild(brain, brain.plan);
        }
        if (check.code === 'parts' && canSave) return null;
        clearSavings(brain);
    }

    if (canSave && brain.limit - power >= stats.barracks.power) {
        const expansion = getVillageExpansion(village);
        const fill = expansion.used / expansion.cells;
        const { investment } = aiTraits(brain.style);
        if (brain.savingLevel === expansion.level || fill * investment >= economy.expansionFill) {
            if (expansion.ok) {
                clearSavings(brain);
                delete brain.lastCell;
                return { type: 'expand-village', level: expansion.level };
            }
            if (expansion.code === 'parts') {
                brain.savingLevel = expansion.level;
                trackSavings(brain, resources.parts, elapsedMs);
                return null;
            }
        }
    }
    clearSavings(brain);

    const rng = new SeededPRNG(statelessRandom(brain.seed, brain.turn));
    const last = brain.lastCell && getBuildingAtCell(village, brain.lastCell.col, brain.lastCell.row);
    const state = { config, buildings, base, resources };
    const roaming = village.villageSlot != null && rulesOf(village).roamingVillages;
    const move = decision(state, { style: brain.style, targetPower: brain.limit, roaming }, rng, stats,
        preferences(rng), last, { threat, canSave, energyFloor: village.energyCap * economy.reserveEnergy });
    if (!move) return null;
    if (move.cost.parts > resources.parts) {
        brain.plan = move.command;
        trackSavings(brain, resources.parts, elapsedMs);
        return null;
    }
    return startBuild(brain, move.command);
}
