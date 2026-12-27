import { CONFIG, TIME } from './expedition-config.js';
import { FieldChallengeTracker, CargoChallengeMark } from './challenge-field.js';
import { VillageHull } from './village-footprint.js';
import { VillageWallet } from './village-economy.js';
import { SalvageSite } from './salvage.js';

export class VillageSalvage {
    #state; #port;
    constructor(state, port) {
        this.#state = state;
        this.#port = port;
        this.roster = new SalvageRoster(state, port);
    }
    poweredMagnet() {
        const state = this.#state;
        if (state.base.hp <= 0 || state.resources.energy < CONFIG.buildings.magnet.energyPerPickup)
            return null;
        return state.buildings.find(b => b.type === 'magnet' && b.progress >= 1);
    }
    #transfer(magnet, source, amount) {
        const { getBuildingPosition, villageEconomy, effect } = this.#port;
        const state = this.#state;
        const { energyPerPickup, effectMs } = CONFIG.buildings.magnet;
        const destination = getBuildingPosition(state.base, magnet);
        villageEconomy.spend(state, { parts: 0, energy: energyPerPickup }, 'magnet');
        FieldChallengeTracker.of(state).delivery(source);
        this.deposit(amount, false);
        effect(state, 'magnet', source.x, source.y, {
            buildingId: magnet.id,
            tx: destination.x, ty: destination.y, value: amount, durationMs: effectMs,
        });
    }
    collect(tick) {
        const { periodDue, owned } = this.#port;
        const state = this.#state;
        const { pickupIntervalMs, pickupRange } = CONFIG.buildings.magnet;
        if (!periodDue(state, pickupIntervalMs, tick)) return;
        const magnet = this.poweredMagnet();
        if (!magnet) return;
        let best = null;
        let nearest = pickupRange;
        const consider = source => {
            const gap = Math.max(0, VillageHull.distance(state.base, source));
            if (gap > nearest || (gap === nearest && best && source.id >= best.id)) return;
            best = source;
            nearest = gap;
        };
        for (const node of state.nodes) {
            if (node.deposit !== undefined || node.force !== 1 || !SalvageSite.harvestable(node)) continue;
            if (node.carriers.some(id => !state.units.some(u => u.id === id && owned(state, u)))) continue;
            consider(node);
        }
        for (const u of state.units)
            if (u.hp > 0 && owned(state, u) && u.type === 'worker' && u.carry > 0) consider(u);
        if (!best) return;
        magnet.lastPickupTick = tick;
        if (best.carry > 0) {
            this.#transfer(magnet, best, best.carry);
            WorkerCargo.for(best).clear();
            return;
        }
        if (best.carriers.length)
            for (const worker of state.units)
                if (worker.nodeId === best.id) this.roster.assign(worker);
        this.#transfer(magnet, best, best.parts);
        best.parts = 0;
        best.delivered = true;
    }
    deposit(amount, cooperative) {
        const { event, effect } = this.#port;
        const state = this.#state;
        VillageWallet.for(state.resources).addParts(amount);
        state.stats.partsCollected += amount;
        const { x, y } = state.base;
        event(state, 'deposit', (cooperative ? '협동 운반 완료! ' : '') + '부품 +' + amount, {
            value: amount,
            x,
            y,
        });
        effect(state, 'deposit', x, y, { value: amount, durationMs: cooperative ? 1500 : 1000 });
    }
    schedule(rt) {
        const { owned, siteAccess, nearestEnemy, canReach, SALVAGE, DISTANCE } = this.#port;
        const state = this.#state;
        const workers = state.units.filter(
            (unit) => owned(state, unit) && unit.type === 'worker' && unit.hp > 0,
        );
        if (!workers.length || !TIME.done(state.recallRemaining)) return;
        const sites = new Map();
        const magnet = this.poweredMagnet();
        for (const node of state.nodes) {
            // Keep workers on veins instead of chasing loose parts already in magnetic reach.
            if (magnet && node.deposit === undefined && node.force === 1 &&
                VillageHull.distance(state.base, node) <= CONFIG.buildings.magnet.pickupRange) continue;
            const point = siteAccess(state, rt, node);
            if (point) sites.set(node.id, { node, point });
        }
        const ready = workers.filter((unit) => {
            const available =
                !unit.carry &&
                !nearestEnemy(state, rt, unit, SALVAGE.dangerRadius);
            if (unit.nodeId != null) {
                const site = sites.get(unit.nodeId);
                if (!available || !site || !canReach(rt, unit, site.point))
                    this.roster.assign(unit);
            }
            return available;
        });
        // An incomplete crew (lost member, interrupted job, or old save) releases its claim.
        // A new crew claims the entire load together, including when two loads compete.
        for (const { node } of sites.values()) {
            if (node.force === 1 || !node.carriers.length || node.carriers.length === node.force)
                continue;
            for (const worker of ready) if (worker.nodeId === node.id) this.roster.assign(worker);
        }
        for (const worker of ready) {
            if (worker.nodeId != null) continue;
            let best = SALVAGE.searchRadius;
            let choice;
            for (const { node, point } of sites.values()) {
                const distance = DISTANCE(worker, node);
                if (distance >= SALVAGE.searchRadius) continue;
                if (choice && Boolean(choice.node.coreLoot) !== Boolean(node.coreLoot)) {
                    if (!node.coreLoot) continue;
                } else if (distance >= best) continue;
                if (
                    node.force === 1
                        ? node.carriers.length >= Math.ceil(node.parts / SalvageSite.load(node))
                        : node.carriers.length > 0
                )
                    continue;
                if (!canReach(rt, worker, point)) continue;
                const crew = [worker];
                if (node.force > 1) {
                    for (const other of ready) {
                        if (
                            other === worker ||
                            other.nodeId != null ||
                            DISTANCE(other, node) >= SALVAGE.searchRadius
                        )
                            continue;
                        if (canReach(rt, other, point)) crew.push(other);
                        if (crew.length === node.force) break;
                    }
                    if (crew.length < node.force) continue;
                }
                best = distance;
                choice = { node, crew };
            }
            if (choice) for (const member of choice.crew) this.roster.assign(member, choice.node);
        }
    }
    workerGoal(rt, unit) {
        const { formationGoal, nearestEnemy, SALVAGE, crewPosition, pickupPosition, DISTANCE } = this.#port;
        const state = this.#state;
        if (!TIME.done(state.recallRemaining)) {
            unit.action = 'return';
            return formationGoal(state, rt, unit);
        }
        if (nearestEnemy(state, rt, unit, SALVAGE.dangerRadius)) {
            this.roster.assign(unit);
            unit.action = 'return';
            return state.base;
        }
        if (unit.carry > 0) {
            unit.action = 'haul';
            if (this.poweredMagnet() && VillageHull.distance(state.base, unit) <= CONFIG.buildings.magnet.pickupRange)
                return unit;
            if (VillageHull.distance(state.base, unit) <= 35) {
                FieldChallengeTracker.of(state).delivery(unit);
                this.deposit(unit.carry, false);
                WorkerCargo.for(unit).clear();
            }
            return state.base;
        }
        if (unit.nodeId == null) return formationGoal(state, rt, unit);
        const node = state.nodes.find((item) => item.id === unit.nodeId);
        if (node && SalvageSite.harvestable(node)) {
            if (node.force > 1) {
                unit.action = 'haul';
                return crewPosition(node, node.carriers.indexOf(unit.id));
            }
            const point = pickupPosition(state, rt, node, unit.radius);
            if (point) {
                unit.action = 'walk';
                if (DISTANCE(unit, node) >= SALVAGE.pickupRadius) {
                    delete unit.miningAcc;
                    return point;
                }
                const mining = node.deposit !== undefined;
                if (mining) {
                    unit.action = 'mine';
                    const acc = unit.miningAcc ?? 0;
                    const ready = TIME.fires(acc, CONFIG.economy.mineMs);
                    unit.miningAcc = TIME.every(acc, CONFIG.economy.mineMs);
                    if (!ready) return unit;
                    if (!unit.miningAcc) delete unit.miningAcc;
                }
                WorkerCargo.for(unit).pickUp(state, node, mining);
                this.roster.assign(unit);
                unit.action = 'haul';
                return this.poweredMagnet() && VillageHull.distance(state.base, unit) <= CONFIG.buildings.magnet.pickupRange
                    ? unit : state.base;
            }
        }
        this.roster.assign(unit);
        return formationGoal(state, rt, unit);
    }
}

class SalvageRoster {
    #state; #port;
    constructor(state, port) { this.#state = state; this.#port = port; }
    assign(worker, node = null) {
        const state = this.#state;
        if (worker.nodeId === (node?.id ?? null)) return;
        delete worker.miningAcc;
        if (worker.nodeId != null) {
            const previous = state.nodes.find((item) => item.id === worker.nodeId);
            if (previous?.force > 1 && previous.carriers.includes(worker.id)) {
                // A cooperative job is reserved and released as one complete team.
                for (const member of state.units)
                    if (member.nodeId === previous.id) member.nodeId = null;
                previous.carriers.length = 0;
            } else if (previous) previous.carriers = previous.carriers.filter((id) => id !== worker.id);
        }
        worker.nodeId = node?.id ?? null;
        if (node) node.carriers.push(worker.id);
    }
    restore() {
        const state = this.#state;
        const workers = new Map(
            state.units.filter((u) => u.type === 'worker' && u.hp > 0).map((u) => [u.id, u]),
        );
        const matched = new Set();
        for (const node of state.nodes) {
            let owner;
            node.carriers = node.carriers.filter((id) => {
                const worker = workers.get(id);
                if (!worker || worker.carry || worker.nodeId !== node.id || matched.has(id))
                    return false;
                if (node.force > 1 && owner !== undefined && worker.villageId !== owner) return false;
                owner = worker.villageId;
                matched.add(id);
                return true;
            });
        }
        for (const unit of workers.values())
            if (unit.nodeId != null && !matched.has(unit.id)) this.assign(unit);
    }
    drop(unit) {
        const { addNode } = this.#port;
        const state = this.#state;
        if (unit.carry > 0)
            addNode(state, unit.x, unit.y, unit.carry, 1, {
                ...(unit.coreLoot && { coreLoot: true }), ...CargoChallengeMark.origin(unit),
            });
        WorkerCargo.for(unit).clear();
        this.assign(unit);
    }
}
export class WorkerCargo {
    static #owners = new WeakMap();
    static for(worker) {
        let owner = this.#owners.get(worker);
        if (!owner) { owner = new WorkerCargo(worker); this.#owners.set(worker, owner); }
        return owner;
    }
    #unit;
    constructor(unit) { this.#unit = unit; }
    pickUp(state, node, mining) {
        const unit = this.#unit;
        const amount = Math.min(node.parts, SalvageSite.load(node));
        if (node.coreLoot) unit.coreLoot = true;
        if (!mining) FieldChallengeTracker.of(state).pickup(unit, node);
        node.parts -= amount;
        unit.carry = amount;
    }
    clear() {
        const unit = this.#unit;
        unit.carry = 0;
        CargoChallengeMark.of(unit).clear();
        if (unit.coreLoot) delete unit.coreLoot;
    }
}
