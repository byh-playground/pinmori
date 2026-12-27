import { deterministicMath as DMath } from './simulation-sdk.js';
import { CONFIG, CORE_REPAIR_COST, CORE_REPAIR_HP, MARCH, SALVAGE, SQUAD_REFILL_MS } from './sim.js';
import { pointSegmentDistance } from './simulation-sdk.js';

const distance = (a, b) => DMath.hypot(a.x - b.x, a.y - b.y);
const position = contact => contact.target ?? contact;
const force = contact => contact.strength ?? contact.power.full;
const reference = Object.freeze({
    decisionWindowMs: 30000,
    partsPerPower: 12.5,
    averageYield: 4,
});

// Both the map and an IC evaluate only observed contacts. These are estimates
// in parts, not rewards, win probabilities or orders to the combat engine.
export function expeditionValue({ base, power, rivals, deposits, parts, traits }) {
    const aggression = traits?.aggression ?? 1;
    const investment = traits?.investment ?? 1;
    const marchSpeed = CONFIG.villageSpeed * MARCH.speedMultiplier;
    const travel = p => Math.max(0, distance(base, p) - SALVAGE.searchRadius) / marchSpeed;
    const horizon = reference.decisionWindowMs / 1000;
    const need = investment / (1 + parts / CONFIG.buildings.radar.cost.parts);
    // A depleted board cannot charge a full vein's income for every second away.
    let rate = 0;
    for (const node of deposits) {
        if (node.parts > 0) rate = Math.max(rate, Math.min(reference.averageYield,
            node.parts / (horizon + travel(node))));
    }
    const earnings = rate * need;
    const hp = base.hp / base.maxHp;
    const strength = Math.max(1, power.current);
    const readiness = Math.min(1, strength / Math.max(1, power.full));
    const fullRefill = CONFIG.buildings.barracks.squad.capacity * SQUAD_REFILL_MS / 1000;
    const repair = (base.maxHp - base.hp) / CORE_REPAIR_HP * CORE_REPAIR_COST.parts;

    // A rival close to the approach or destination can intercept a march.
    // Exclude the intended opponent itself, regardless of who controls it.
    function interference(goal, opponent) {
        let risk = 0;
        for (const rival of rivals) {
            if (rival === opponent || (opponent && goal.id != null && position(rival).id === goal.id)) continue;
            const { x, y } = position(rival);
            const gap = pointSegmentDistance(x, y, base.x, base.y, goal.x, goal.y);
            if (gap >= SALVAGE.villageRadius * 2) continue;
            const reach = 1 - gap / (SALVAGE.villageRadius * 2);
            risk += reach * force(rival) / strength * (rival.fighting ? 0.5 : 1);
        }
        return risk;
    }

    function attack(contact, danger = interference(position(contact), contact)) {
        const target = position(contact);
        const opposing = force(contact);
        const confidence = aggression * Math.sqrt(hp) * (contact.caution ? 0.5 : 1);
        const ratio = strength * confidence / Math.max(1, opposing);
        const odds = ratio ** 2 / (ratio ** 2 + 1);
        const reward = (contact.power?.full ?? contact.full ?? opposing) * reference.partsPerPower;
        const expected = reward * odds * (contact.fighting ? 1.25 : 1) / (1 + danger);
        const exposedSeconds = fullRefill * (1 - readiness * odds);
        const loss = (1 - odds) * base.maxHp * CORE_REPAIR_COST.parts / CORE_REPAIR_HP;
        return expected - (travel(target) + exposedSeconds) * earnings - (repair + loss) / aggression;
    }

    function gather(node) {
        if (!(node.parts > 0)) return 0;
        const yieldParts = node.coreLoot ? node.parts : Math.min(node.parts, horizon * reference.averageYield);
        const trip = horizon / (horizon + travel(node));
        return yieldParts * trip * (node.coreLoot ? investment : need) / (1 + interference(node));
    }

    return { attack, gather, interception: contact => interference(position(contact), contact) };
}
