import { deterministicMath as DMath } from './simulation-sdk.js';
import { CONFIG, CORE_REPAIR_COST, CORE_REPAIR_HP, MARCH, SALVAGE, SQUAD_REFILL_MS } from './sim.js';
import { pointSegmentDistance } from './simulation-sdk.js';

const reference = Object.freeze({
    decisionWindowMs: 30000,
    partsPerPower: 12.5,
    averageYield: 4,
});

// Both the map and an IC evaluate only observed contacts. These are estimates
// in parts, not rewards, win probabilities or orders to the combat engine.
export class ExpeditionValuation {
    #base;
    #rivals;
    #aggression;
    #investment;
    #marchSpeed;
    #horizon;
    #need;
    #earnings;
    #strength;
    #hp;
    #readiness;
    #fullRefill;
    #repair;
    static #position(contact) {
        return contact.target ?? contact;
    }
    static #force(contact) {
        return contact.strength ?? contact.power.full;
    }
    #travel(point) {
        return (
            Math.max(0, DMath.hypot(this.#base.x - point.x, this.#base.y - point.y) - SALVAGE.searchRadius) /
            this.#marchSpeed
        );
    }
    interception(contact) {
        return this.#interference(ExpeditionValuation.#position(contact), contact);
    }
    constructor({ base, power, rivals, deposits, parts, traits }) {
        this.#base = base;
        this.#rivals = rivals;
        this.#aggression = traits?.aggression ?? 1;
        this.#investment = traits?.investment ?? 1;
        this.#marchSpeed = CONFIG.villageSpeed * MARCH.speedMultiplier;

        this.#horizon = reference.decisionWindowMs / 1000;
        this.#need = this.#investment / (1 + parts / CONFIG.buildings.radar.cost.parts);
        // A depleted board cannot charge a full vein's income for every second away.
        let rate = 0;
        for (const node of deposits) {
            if (node.parts > 0)
                rate = Math.max(
                    rate,
                    Math.min(reference.averageYield, node.parts / (this.#horizon + this.#travel(node))),
                );
        }
        this.#earnings = rate * this.#need;
        this.#hp = base.hp / base.maxHp;
        this.#strength = Math.max(1, power.current);
        this.#readiness = Math.min(1, this.#strength / Math.max(1, power.full));
        this.#fullRefill = (CONFIG.buildings.barracks.squad.capacity * SQUAD_REFILL_MS) / 1000;
        this.#repair = ((base.maxHp - base.hp) / CORE_REPAIR_HP) * CORE_REPAIR_COST.parts;
    }
    // A rival close to the approach or destination can intercept a march.
    // Exclude the intended opponent itself, regardless of who controls it.
    #interference(goal, opponent) {
        let risk = 0;
        for (const rival of this.#rivals) {
            if (
                rival === opponent ||
                (opponent && goal.id != null && ExpeditionValuation.#position(rival).id === goal.id)
            )
                continue;
            const { x, y } = ExpeditionValuation.#position(rival);
            const gap = pointSegmentDistance(x, y, this.#base.x, this.#base.y, goal.x, goal.y);
            if (gap >= SALVAGE.villageRadius * 2) continue;
            const reach = 1 - gap / (SALVAGE.villageRadius * 2);
            risk += ((reach * ExpeditionValuation.#force(rival)) / this.#strength) * (rival.fighting ? 0.5 : 1);
        }
        return risk;
    }

    attack(contact, danger = this.#interference(ExpeditionValuation.#position(contact), contact)) {
        const target = ExpeditionValuation.#position(contact);
        const opposing = ExpeditionValuation.#force(contact);
        const confidence = this.#aggression * Math.sqrt(this.#hp) * (contact.caution ? 0.5 : 1);
        const ratio = (this.#strength * confidence) / Math.max(1, opposing);
        const odds = ratio ** 2 / (ratio ** 2 + 1);
        const reward = (contact.power?.full ?? contact.full ?? opposing) * reference.partsPerPower;
        const expected = (reward * odds * (contact.fighting ? 1.25 : 1)) / (1 + danger);
        const exposedSeconds = this.#fullRefill * (1 - this.#readiness * odds);
        const loss = ((1 - odds) * this.#base.maxHp * CORE_REPAIR_COST.parts) / CORE_REPAIR_HP;
        return (
            expected -
            (this.#travel(target) + exposedSeconds) * this.#earnings -
            (this.#repair + loss) / this.#aggression
        );
    }

    gather(node) {
        if (!(node.parts > 0)) return 0;
        const yieldParts = node.coreLoot ? node.parts : Math.min(node.parts, this.#horizon * reference.averageYield);
        const trip = this.#horizon / (this.#horizon + this.#travel(node));
        return (yieldParts * trip * (node.coreLoot ? this.#investment : this.#need)) / (1 + this.#interference(node));
    }
}
