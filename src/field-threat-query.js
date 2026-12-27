import { FactionRelations } from './content.js';

export class CombatNeighborhood {
    static #owners = new WeakMap();
    #runtime;
    static for(runtime) {
        let owner = CombatNeighborhood.#owners.get(runtime);
        if (!owner) { owner = new CombatNeighborhood(runtime); CombatNeighborhood.#owners.set(runtime, owner); }
        return owner;
    }
    constructor(runtime) { this.#runtime = runtime; }
    #bucketFor(faction) {
        const rt = this.#runtime;
        if (rt.enemyBuckets.has(faction)) return rt.enemyBuckets.get(faction);
        let group = null;
        for (const other of rt.unitFactions) {
            if (!FactionRelations.hostile(faction, other)) continue;
            const bucket = other === 0 ? 0 : 1;
            if (group !== null && group !== bucket) { group = -1; break; }
            group = bucket;
        }
        rt.enemyBuckets.set(faction, group);
        return group;
    }
    queryHostileUnits(source, x, y, radius) {
        const rt = this.#runtime;
        const group = this.#bucketFor(FactionRelations.of(source));
        if (group === null) { rt.nearby.length = 0; return; }
        rt.spatial.queryCircle(x, y, radius, rt.nearby, group);
        for (const root of rt.articulated) {
            if (!FactionRelations.opponents(source, root)) continue;
            const index = rt.bodyIndices.get(root);
            if (!rt.nearby.includes(index) && root.chain.some(p => (p.x-x)**2+(p.y-y)**2 <= radius*radius))
                rt.nearby.push(index);
        }
    }
}
