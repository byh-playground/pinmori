import { VillageSalvage } from './village-salvage.js';
import { SalvageSite } from './salvage.js';
import { VillageHull } from './village-footprint.js';
import { FieldChallengeTracker } from './challenge-field.js';
export class SalvageFleet {
    #owners = new WeakMap(); #port;
    constructor(port) { this.#port = port; }
    for(state) {
        let owner = this.#owners.get(state);
        if (!owner) { owner = new VillageSalvage(state, this.#port); this.#owners.set(state, owner); }
        return owner;
    }
    assembledCrew(node, workerMap) {
        const { SALVAGE, DISTANCE } = this.#port;
        if (node.carriers.length !== node.force) return null;
        const crew = [];
        for (const id of node.carriers) {
            const unit = workerMap.get(id);
            if (!unit || unit.nodeId !== node.id || DISTANCE(unit, node) > SALVAGE.crewReach)
                return null;
            crew.push(unit);
        }
        return crew;
    }
    advance(state, rt, dtMs) {
        const { villageOf, CARGO_RADIUS, desiredStep } = this.#port;
        for (const node of state.nodes) {
            if (node.force <= 1 || !SalvageSite.harvestable(node)) continue;
            const crew = this.assembledCrew(node, rt.idMap);
            if (!crew) continue;
            const village = villageOf(state, crew[0]);
            if (VillageHull.distance(village.base, node) <= 45) {
                FieldChallengeTracker.of(village).delivery(node);
                this.for(village).deposit(node.parts, true);
                node.parts = 0;
                node.delivered = true;
                for (const unit of crew) this.for(state).roster.assign(unit);
            } else {
                const desired = desiredStep(
                    rt,
                    { x: node.x, y: node.y, radius: CARGO_RADIUS, dir: 0 },
                    village.base,
                    35,
                    dtMs,
                );
                rt.surface.advance(
                    node.x,
                    node.y,
                    desired.x,
                    desired.y,
                    CARGO_RADIUS,
                    null,
                    false,
                    rt.motion,
                );
                node.x = rt.motion.x;
                node.y = rt.motion.y;
            }
        }
    }
}
