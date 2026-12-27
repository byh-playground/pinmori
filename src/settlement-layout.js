import { VillageMind } from './village-mind.js';
import { VillageWallet } from './village-economy.js';
import { SeededPRNG, statelessRandom } from './simulation-sdk.js';
import { CombatPower } from './combat-power.js';
import { rulesOf } from './mode-rules.js';
import { SettlementProfile, SETTLEMENT_STYLES } from './settlement-profile.js';
import { CORE_REPAIR_COST, getRectPreview, getVillageExpansion } from './sim.js';
import { rectangleSizes, FacilityRecipe } from './rect-build.js';
import { EquipmentPolicy } from './equipment-policy.js';
import { MachineMount } from './machine-slots.js';
import { ChallengeLedger } from './challenges.js';

const recipes = rectangleSizes.flatMap(([w, h]) => FacilityRecipe.types(w, h).map((type) => ({ type, w, h })));
const ordinary = recipes.filter(({ type }) => !MachineMount.slot(type));
const byType = new Map(recipes.map((r) => [r.type, r]));
const planning = { attempts: 5, desired: 0.92, closeEnough: 0.99 };
const firstChoiceBoost = 3;
const scouting = { weight: 10, minimumBudgetRatio: 1.5 };

export class SettlementCatalog {
    static #cache = new WeakMap();
    static attributes(config) {
        if (SettlementCatalog.#cache.has(config)) return SettlementCatalog.#cache.get(config);
        const values = Object.fromEntries(
            recipes.map(({ type }) => {
                const def = config.buildings[type];
                const power = CombatPower.ofVillage({ buildings: [{ type, progress: 1 }] }, []).full;
                const draw = def.weapon
                    ? (1000 * def.weapon.energy) / def.weapon.intervalMs
                    : (def.energyPerSecond ??
                      (def.energyPerScan ? (1000 * def.energyPerScan) / def.scanIntervalMs : 0));
                return [type, { power, net: (def.powerPerSecond ?? 0) - draw }];
            }),
        );
        SettlementCatalog.#cache.set(config, values);
        return values;
    }
    // Only fighters in this observer's sight and finished, exposed hardware
    // influence purchases. A radar-only position never reveals a rival's loadout.
    static roleWeights(style, view, config) {
        const weights = { ...SETTLEMENT_STYLES[style].weights };
        if (!view) return weights;
        let close = 0,
            ranged = 0,
            contactWeapon = false,
            battery = false;
        for (const enemy of view.enemies) {
            if (enemy.type === 'worker' || enemy.hp <= 0) continue;
            const unit = config.units[enemy.type];
            if (unit.range >= config.units.ranged.range) ranged++;
            else if (!unit.heal) close++;
        }
        for (const { village } of view.cores) {
            for (const b of village.buildings) {
                if (b.progress !== 1) continue;
                const slot = MachineMount.slot(b.type);
                if (slot === 'front' || slot === 'rim') contactWeapon = true;
                if (config.buildings[b.type].weapon?.range >= config.units.ranged.range) battery = true;
            }
        }
        function favor(type, amount) {
            weights[type] = (weights[type] ?? 1) + amount;
        }
        if (close >= 5 && close >= ranged) {
            favor('electricHall', 5);
            favor('coilTurret', 5);
            favor('bomberHall', 3);
        }
        if (ranged > close || battery) {
            favor('shieldHall', 5);
            favor('artilleryHall', 4);
            favor('missileTurret', 4);
        }
        if (contactWeapon) {
            favor('range', 4);
            favor('piercerHall', 4);
            favor('artilleryHall', 5);
        }
        return weights;
    }
}

// Pack from a seeded corner to leave room for the next large rectangle.
// Use the opposite orientation too. Prefer edge contact with generators
// for weapons drawing power, or with those weapons when placing generators.
const occupiedCell = 1,
    generatorCell = 2,
    turretCell = 3;
export class SettlementFootprint {
    static #cellKind(def) {
        if (def.storageCapacity) return generatorCell;
        return def.weapon && def.weapon.kind !== 'orbit' ? turretCell : occupiedCell;
    }
    static placement(state, occupied, type, width, height, corner) {
        const { cols, rows } = state.base;
        const kind = SettlementFootprint.#cellKind(state.config.buildings[type]);
        const link = kind === generatorCell ? turretCell : kind === turretCell ? generatorCell : 0;
        const preferLink = link && occupied.includes(link);
        let first;
        for (let turn = 0; turn < (width === height ? 1 : 2); turn++) {
            const w = turn ? height : width;
            const h = turn ? width : height;
            for (let y = 0; y <= rows - h; y++) {
                const row = corner & 1 ? rows - h - y : y;
                for (let x = 0; x <= cols - w; x++) {
                    const col = corner & 2 ? cols - w - x : x;
                    const start = row * cols + col;
                    let free = true;
                    for (let j = 0; free && j < h; j++) {
                        for (let i = 0; i < w; i++)
                            if (occupied[start + j * cols + i]) {
                                free = false;
                                break;
                            }
                    }
                    if (!free) continue;
                    first ??= { col, row, w, h };
                    if (!preferLink) return first;
                    for (let j = 0; j < h; j++) {
                        const edge = start + j * cols;
                        if ((col && occupied[edge - 1] === link) || (col + w < cols && occupied[edge + w] === link))
                            return { col, row, w, h };
                    }
                    for (let i = 0; i < w; i++) {
                        if (occupied[start + i - cols] === link || occupied[start + i + h * cols] === link)
                            return { col, row, w, h };
                    }
                }
            }
        }
        return first;
    }
    static occupancy({ base: { rows, cols }, buildings }, config) {
        const occupied = new Uint8Array(rows * cols);
        for (const b of buildings) {
            const def = config.buildings[b.type];
            if (b.cells) {
                const kind = SettlementFootprint.#cellKind(def);
                for (const cell of b.cells) occupied[(b.row + cell.row) * cols + b.col + cell.col] = kind;
            } else {
                for (let dy = 0; dy < def.h; dy++)
                    occupied.fill(occupiedCell, (b.row + dy) * cols + b.col, (b.row + dy) * cols + b.col + def.w);
            }
        }
        return occupied;
    }
}

export class SettlementPlanner {
    static choose(state, profile, rng, stats, biases, live) {
        const { buildings, config } = state;
        const targetPower = Math.max(profile.targetPower, stats.barracks.power);
        const counts = {};
        const occupied = SettlementFootprint.occupancy(state, config);
        let power = 0,
            net = 0,
            attackers = 0;
        for (const b of buildings) {
            counts[b.type] = (counts[b.type] ?? 0) + 1;
            const def = config.buildings[b.type];
            if (def.squad && !config.units[def.squad.type].heal) attackers++;
            power += stats[b.type]?.power ?? 0;
            net += stats[b.type]?.net ?? def.powerPerSecond ?? 0;
        }
        const lowPower = live && (net < 0 || state.resources.energy < live.energyFloor);
        const weights = SettlementCatalog.roleWeights(profile.style, live?.view, config);
        const canScout =
            profile.roaming &&
            (live
                ? !live.threat
                : profile.partsBudget >= scouting.minimumBudgetRatio * config.buildings.radar.cost.parts);
        if (lowPower) weights.generator = 8;
        else if (canScout && !counts.radar) weights.radar = scouting.weight;

        // Sample whole recipes rather than every possible starting cell. Otherwise
        // 1×1 buildings crowd out 2×4 halls simply because they fit more often.
        const choices = [];
        let total = 0;
        for (const { type, w, h } of ordinary) {
            const def = config.buildings[type];
            if (!ChallengeLedger.unlocked(state, type) || (def.unique && counts[type])) continue;
            if (!attackers && (!def.squad || config.units[def.squad.type].heal)) continue;
            const cost = def.cost.parts;
            const remaining = state.resources.parts - cost;
            if (remaining < 0 && !live?.canSave) continue;
            const gain = stats[type].power;
            const newPower = power + gain;
            if (newPower > targetPower + 1e-8) continue;
            const newNet = net + stats[type].net;
            if (!live && newNet < 0 && newNet < net && remaining < config.buildings.generator.cost.parts) continue;

            let weight = (weights[type] ?? 1) * (def.squad ? biases.troops : biases.facilities);
            if (weights[type] && !counts[type]) weight *= firstChoiceBoost;
            if (newNet < 0 && newNet < net) weight *= 0.025;
            if (type === 'generator' && net <= 2) weight *= net < 0 ? 200 : 16;
            if (net < 0 && newNet <= net && type !== 'orbit' && type !== 'socket') weight *= 0.1;
            if (!live && remaining < (profile.targetPower - newPower) * 12 && gain < cost / 12) weight *= 0.04;
            if (type === 'radar' && !weights.radar) weight *= 0.05;
            if (lowPower && newNet < net) weight *= 0.25;
            if (live?.threat && gain) weight *= 4;
            total += weight;
            choices.push({ type, w, h, weight, power: newPower, net: newNet });
        }

        while (choices.length) {
            let draw = (rng.nextInt(1000000) * total) / 1000000;
            let index = 0;
            while (index < choices.length - 1 && draw >= choices[index].weight) draw -= choices[index++].weight;
            const [candidate] = choices.splice(index, 1);
            total -= candidate.weight;
            const { type, w, h } = candidate;
            const rotate = w !== h && rng.nextInt(2);
            const spot = SettlementFootprint.placement(
                state,
                occupied,
                type,
                rotate ? h : w,
                rotate ? w : h,
                biases.corner,
            );
            if (!spot) continue;
            const preview = getRectPreview(state, type, spot.col, spot.row, spot.w, spot.h);
            if (!preview.ok && !(live?.canSave && preview.code === 'parts')) continue;
            return {
                command: { type: 'buildRect', buildingType: type, ...spot },
                cost: preview.cost,
                cells: preview.cells,
                power: candidate.power,
                net: candidate.net,
            };
        }
        return null;
    }
    static preferences(rng) {
        const facilities = (1 + rng.nextInt(8)) / 10;
        return { troops: 1 - facilities, facilities, corner: rng.nextInt(4) };
    }
    static machineOrder(state, config, stats, seed, headroom, budget, style, view, minArea = 0) {
        if (budget < config.buildings.ram.cost.parts) return null;
        const occupiedSlots = new Set(state.buildings.map((b) => MachineMount.slot(b.type)));
        const choices = machineRecipes.filter(
            ({ type, w, h }) =>
                w * h >= minArea &&
                !occupiedSlots.has(MachineMount.slot(type)) &&
                ChallengeLedger.unlocked(state, type) &&
                config.buildings[type].cost.parts <= budget &&
                stats[type].power <= headroom,
        );
        if (!choices.length) return null;
        const grid = SettlementFootprint.occupancy(state, config);
        const priorities = EquipmentPolicy.priorities(state.buildings, config, style, seed, view);
        choices.sort((a, b) => priorities.get(b.type) - priorities.get(a.type));
        const tried = new Set();
        for (const { type, w, h } of choices) {
            // Same size, same available space. Don't scan a blocked footprint twice.
            const footprint = w * h;
            if (tried.has(footprint)) continue;
            tried.add(footprint);
            const spot = SettlementFootprint.placement({ config, base: state.base }, grid, type, w, h, 0);
            if (!spot) continue;
            const preview = getRectPreview(state, type, spot.col, spot.row, spot.w, spot.h);
            if (preview.ok || preview.code === 'parts')
                return { command: { type: 'buildRect', buildingType: type, ...spot }, preview };
        }
        return null;
    }
    static #assemble(profile, config, rng, stats) {
        const { cols, rows, partsBudget } = profile;
        const biases = SettlementPlanner.preferences(rng);
        const buildings = [
            {
                id: 0,
                type: 'core',
                col: cols / 2 - 1,
                row: Math.floor(rows / 2) - 1,
                w: 2,
                h: 2,
                progress: 1,
                replenishMs: 0,
                invested: { parts: 0, energy: 0 },
            },
        ];
        const state = {
            config,
            status: 'playing',
            base: { ...profile, hp: 1 },
            buildings,
            resources: { parts: partsBudget, energy: 0 },
        };
        // Seed the signature facility through the same placement and quote as
        // regular construction. A weapon still leaves room for a combat squad.
        const specialty = byType.get(profile.specialty);
        const reserve = specialty && !config.buildings[specialty.type].squad ? stats.barracks.power : 0;
        if (specialty) {
            const { type, w, h } = specialty;
            const spot = SettlementFootprint.placement(
                state,
                SettlementFootprint.occupancy(state, config),
                type,
                w,
                h,
                biases.corner,
            );
            const quote = spot && getRectPreview(state, type, spot.col, spot.row, spot.w, spot.h);
            if (!quote?.ok || stats[type].power + reserve > profile.targetPower)
                throw new Error('Invalid village specialty: ' + type);
            VillageWallet.for(state.resources).payParts(quote.cost.parts);
            buildings.push({
                id: buildings.length,
                type,
                col: spot.col,
                row: spot.row,
                cells: quote.cells,
                w: 1,
                h: 1,
                progress: 1,
                invested: quote.cost,
            });
        }
        // Fixed gate settlements retain their authored defenses.
        if (profile.rank < 3 && !specialty) {
            // Some late rivals trade troop budget for a heavy mount. They still
            // have to fit the device, pay for a squad, and satisfy the power cap.
            const heavy =
                partsBudget >= config.buildings.hammer.cost.parts * 1.5 &&
                statelessRandom(profile.layoutSeed, 119) % 3 === 0;
            const allowance = heavy ? (partsBudget * 2) / 3 : partsBudget / 3;
            const minArea = !heavy ? 0 : allowance >= config.buildings.arm.cost.parts ? 24 : 16;
            const order = SettlementPlanner.machineOrder(
                state,
                config,
                stats,
                profile.layoutSeed,
                profile.targetPower - stats.barracks.power,
                allowance,
                profile.style,
                undefined,
                minArea,
            );
            if (order) {
                const { command, preview } = order;
                VillageWallet.for(state.resources).payParts(preview.cost.parts);
                buildings.push({
                    id: buildings.length,
                    type: command.buildingType,
                    col: command.col,
                    row: command.row,
                    w: 1,
                    h: 1,
                    progress: 1,
                    cells: preview.cells,
                    invested: preview.cost,
                });
            }
        }
        let best = specialty && !reserve ? buildings.slice() : null;
        let bestPower = best ? stats[specialty.type].power : 0;
        for (let turn = 0; turn < cols * rows; turn++) {
            const move = SettlementPlanner.choose(state, profile, rng, stats, biases);
            if (!move) break;
            const { command, cells, cost, power, net } = move;
            VillageWallet.for(state.resources).payParts(cost.parts);
            buildings.push({
                id: buildings.length,
                type: command.buildingType,
                cells,
                col: command.col,
                row: command.row,
                w: 1,
                h: 1,
                progress: 1,
                invested: cost,
            });
            if (net >= 0 && power >= bestPower && buildings.some((b) => config.buildings[b.type].squad)) {
                bestPower = power;
                best = buildings.slice();
            }
            if (
                bestPower >= profile.targetPower * planning.closeEnough ||
                state.resources.parts < config.buildings.socket.cost.parts
            )
                break;
        }
        return { buildings: best, power: bestPower };
    }
    // Try other arrangements under the same power and parts limits.
    static generate(profile, config) {
        if (profile.opening) {
            // Authored first battle: a small deck, three starting melee fighters
            // (five at most) and one diode turret. The roster cap is part of the
            // saved building so radar power and replenishment agree.
            return [
                {
                    id: 0,
                    type: 'core',
                    col: 2,
                    row: 1,
                    w: 2,
                    h: 2,
                    progress: 1,
                    replenishMs: 0,
                    invested: { parts: 0, energy: 0 },
                },
                {
                    id: 1,
                    type: 'barracks',
                    col: 1,
                    row: 3,
                    w: 1,
                    h: 1,
                    progress: 1,
                    cells: [{ col: 0, row: 0 }],
                    replenishMs: 0,
                    rosterCap: 5,
                    invested: { ...config.buildings.barracks.cost },
                },
                {
                    id: 2,
                    type: 'socket',
                    col: 4,
                    row: 3,
                    w: 1,
                    h: 1,
                    progress: 1,
                    cells: [{ col: 0, row: 0 }],
                    invested: { ...config.buildings.socket.cost },
                },
            ];
        }
        const rng = new SeededPRNG(profile.layoutSeed);
        const stats = SettlementCatalog.attributes(config);
        let winner;
        for (let attempt = 0; attempt < planning.attempts; attempt++) {
            const plan = SettlementPlanner.#assemble(profile, config, rng, stats);
            if (!winner || plan.power > winner.power) winner = plan;
            if (winner.power >= profile.targetPower * planning.desired) break;
        }
        if (!winner.buildings) throw new Error('IC has no affordable combat squad');
        return winner.buildings;
    }
}

const machineRecipes = recipes.filter(({ type }) => MachineMount.slot(type));

const economy = Object.freeze({
    repairCooldownMs: 6000,
    repairHealth: 0.75,
    reserveEnergy: 0.25,
    incomeTimeoutMs: 12000,
    expansionFill: 0.8,
});

export class SettlementPurchases {
    // Treat unfinished facilities as committed spending and strength. This keeps
    // several fast clicks from exceeding the budget before construction completes.
    static #committedPower(buildings, stats) {
        return buildings.reduce((total, b) => total + (stats[b.type]?.power ?? 0), 0);
    }
    static decide(village, config, brain, { threat, retreat, view }) {
        const { base, resources, buildings, elapsedMs } = village;
        const intent = VillageMind.of(brain).budget;
        const damaged = base.hp < base.maxHp;
        const urgent = retreat || base.hp < base.maxHp * economy.repairHealth;
        if (
            damaged &&
            (urgent || !threat) &&
            elapsedMs >= (brain.repairAtMs ?? 0) &&
            resources.parts >= CORE_REPAIR_COST.parts &&
            resources.energy >= CORE_REPAIR_COST.energy
        ) {
            intent.repairAfter(elapsedMs + economy.repairCooldownMs);
            return { type: 'repair' };
        }
        if (retreat || resources.parts < config.buildings.barracks.cost.parts) return null;

        const stats = SettlementCatalog.attributes(config);
        const power = SettlementPurchases.#committedPower(buildings, stats);
        if (power >= brain.limit) {
            intent.clear();
            return null;
        }
        if (!village.stronghold && buildings.some((b) => config.buildings[b.type].squad && b.progress === 1)) {
            const first = !buildings.some((b) => MachineMount.slot(b.type));
            // Do not spend the first 800 parts automatically. Reserve enough for a
            // larger tool if the deck already has room and freighters keep arriving.
            const opening = base.cols === 6 && (brain.style === 'rotor' || brain.style === 'mining');
            const saving =
                !threat &&
                !brain.plan &&
                !brain.savingLevel &&
                ((first && (base.cols >= 8 || opening)) || resources.parts >= config.buildings.boost.cost.parts);
            const goal = base.cols >= 12 ? 'arm' : base.cols >= 10 ? 'hammer' : base.cols >= 8 ? 'saw' : 'ram';
            const budget = saving ? Math.max(resources.parts, config.buildings[goal].cost.parts) : resources.parts;
            const order = SettlementPlanner.machineOrder(
                village,
                config,
                stats,
                brain.seed,
                brain.limit - power,
                budget,
                brain.style,
                view,
            );
            if (order?.preview.ok) {
                intent.clear();
                return order.command;
            }
            // A growing village needs several hauls to afford its first machine.
            // Release the reserve as soon as income dries up or an enemy approaches.
            if (order && saving) {
                intent.track(resources.parts, elapsedMs);
                if (elapsedMs - brain.savingSinceMs < economy.incomeTimeoutMs) return null;
            }
        }

        // Keep a worthwhile project through normal deliveries. A depleted source
        // or a new threat allows an affordable alternative on this turn.
        if (brain.plan || brain.savingLevel) intent.track(resources.parts, elapsedMs);
        const stalled = brain.savingSinceMs != null && elapsedMs - brain.savingSinceMs >= economy.incomeTimeoutMs;
        const canSave = !threat && !stalled;
        if (brain.plan) {
            const { buildingType, col, row, w, h } = brain.plan;
            const check = getRectPreview(village, buildingType, col, row, w, h);
            if (check.ok && power + stats[buildingType].power <= brain.limit + 1e-8)
                return intent.startBuild(brain.plan);
            if (check.code === 'parts' && canSave) return null;
            intent.clear();
        }

        if (canSave && brain.limit - power >= stats.barracks.power) {
            const expansion = getVillageExpansion(village);
            const fill = expansion.used / expansion.cells;
            const { investment } = SettlementProfile.traitsOf(brain.style);
            if (brain.savingLevel === expansion.level || fill * investment >= economy.expansionFill) {
                if (expansion.ok) {
                    intent.clear();
                    return { type: 'expand-village', level: expansion.level };
                }
                if (expansion.code === 'parts') {
                    intent.reserveExpansion(expansion.level, resources.parts, elapsedMs);
                    return null;
                }
            }
        }
        intent.clear();

        const rng = new SeededPRNG(statelessRandom(brain.seed, brain.turn));
        const state = { config, buildings, base, resources, status: village.status, stats: village.stats };
        const roaming = village.villageSlot != null && rulesOf(village).roamingVillages;
        const move = SettlementPlanner.choose(
            state,
            { style: brain.style, targetPower: brain.limit, roaming },
            rng,
            stats,
            SettlementPlanner.preferences(rng),
            { threat, canSave, view, energyFloor: village.energyCap * economy.reserveEnergy },
        );
        if (!move) return null;
        if (move.cost.parts > resources.parts) {
            intent.reserveFacility(move.command, resources.parts, elapsedMs);
            return null;
        }
        return intent.startBuild(move.command);
    }
}
