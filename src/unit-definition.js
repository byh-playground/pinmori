import { CONFIG } from './expedition-config.js';

export class UnitDefinition {
    static chargeSpeed() {
        const charge = CONFIG.units.charger.special;
        return charge.distance * 1000 / charge.chargeMs;
    }
    static squad(building) {
        const def = CONFIG.buildings[building.type];
        const squad = def.workers && building.replenishMs != null ? def.workers : def.squad;
        if (!squad || building.rosterCap == null) return squad;
        return { ...squad, capacity: Math.min(squad.capacity, building.rosterCap) };
    }
}
