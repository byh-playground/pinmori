import { deterministicMath as DMath } from './simulation-sdk.js';

export const SALVAGE = {
    searchRadius: 800,
    villageRadius: 900,
    dangerRadius: 120,
    siteDangerRadius: 100,
    pickupRadius: 20,
    crewSpacing: 27,
    crewReach: 55,
};

export class SalvageGeometry {
    static crewPosition(node, index) {
        const angle = (index / node.force) * Math.PI * 2;
        return {
            x: node.x + DMath.cos(angle) * SALVAGE.crewSpacing,
            y: node.y + DMath.sin(angle) * SALVAGE.crewSpacing,
            anchor: node,
        };
    }
    static salvageStagingPoint(base, node) {
        const radius = Math.min(SALVAGE.villageRadius, SALVAGE.searchRadius) / 2;
        const heading = DMath.atan2(base.y - node.y, base.x - node.x);
        return { x: node.x + radius * DMath.cos(heading), y: node.y + radius * DMath.sin(heading) };
    }
}
