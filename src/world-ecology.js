import { OPEN_WORLD as C } from './ecology-settings.js';
import { EcologyGrid, EcologySampling } from './ecology-grid.js';
import { SettlementProfile } from './settlement-profile.js';
import { UnitGrowth } from './unit-growth.js';
export { OPEN_WORLD } from './ecology-settings.js';
export { EcologyGrid } from './ecology-grid.js';
const N = C.boardSize / C.simulationChunk,
    F = C.boardSize / C.fogCell,
    KEY_LIMIT = 0xffffffff;
export class WorldPressure {
    static interval(ms, survivalMs) {
        const { fullAtMs, maxRate } = C.villagePressure;
        const progress = EcologyGrid.clamp(survivalMs / fullAtMs, 0, 1);
        return Math.round(ms * (1 - progress * (1 - 1 / maxRate)));
    }
    static villageRange(survivalMs) {
        return C.villageRespawnMs.map((ms) => WorldPressure.interval(ms, survivalMs));
    }
}
export class WorldEcology {
    static loot(level, base = C.baseLoot) {
        return Math.round(base * UnitGrowth.power(level));
    }
    // The persisted ecology is deliberately a DTO: forks and Worker/region receipts carry no owner,
    // cache, or methods. Restore and normal creation take exactly the same lookup path.
    static #owners = new WeakMap();
    #snapshot;
    #residentEntries;
    #residentBuckets;
    constructor(snapshot) {
        this.#snapshot = snapshot;
    }
    static for(snapshot) {
        let owner = this.#owners.get(snapshot);
        if (!owner) {
            owner = new WorldEcology(snapshot);
            this.#owners.set(snapshot, owner);
        }
        return owner;
    }
    static initial(definition) {
        return {
            habitats: definition.habitats.map(({ id, zoneId, giant, home }) => ({
                id,
                zoneId,
                giant,
                home: { ...home },
                generation: 0,
                entityId: null,
                attempt: 0,
                dueMs: 0,
            })),
            villageSlots: definition.villages.map((v) => ({ id: v.id, entityId: null, dueMs: 0, sequence: 0 })),
            sleeping: {},
            dormantVillages: [],
            dormantProjectiles: [],
            discovered: Array(Math.ceil((F * F) / 32)).fill(0),
        };
    }
    habitatDeath(def, origin, entityId, nowMs) {
        const habitat = this.#snapshot.habitats[origin.habitatId];
        if (
            !habitat ||
            origin.boardId !== def.boardId ||
            origin.zoneId !== habitat.zoneId ||
            origin.generation !== habitat.generation ||
            habitat.entityId !== entityId
        )
            return false;
        const rng = EcologySampling.sequence(
            def.seed,
            def.boardId,
            604,
            habitat.id,
            habitat.generation,
            entityId & KEY_LIMIT,
        );
        habitat.entityId = null;
        habitat.dueMs = nowMs + EcologySampling.integer(rng, ...C.habitat.respawnMs);
        habitat.attempt = 0;
        return true;
    }
    hasDueHabitats(nowMs, eligible = () => true) {
        return this.#snapshot.habitats.some(
            (h) => !h.regionAbsent && h.entityId === null && h.dueMs <= nowMs && eligible(h),
        );
    }
    // One giant per habitat, always the same species. The adapter owns the
    // player-exclusion and collision checks; a blocked home retries later
    // instead of popping in next to the player.
    serviceHabitats(def, nowMs, adapter, eligible = () => true) {
        let created = 0;
        for (const habitat of this.#snapshot.habitats) {
            if (habitat.regionAbsent || habitat.entityId !== null || habitat.dueMs > nowMs || !eligible(habitat))
                continue;
            const site = def.habitats[habitat.id];
            const rng = EcologySampling.sequence(
                def.seed,
                def.boardId,
                602,
                habitat.id,
                habitat.generation + 1,
                habitat.attempt,
            );
            let placed = null;
            for (let attempt = 0; attempt < C.attempts; attempt++) {
                const point =
                    attempt === 0
                        ? site.home
                        : {
                              x: site.home.x + EcologySampling.integer(rng, -500, 500),
                              y: site.home.y + EcologySampling.integer(rng, -500, 500),
                          };
                if (EcologyGrid.zone(point.x, point.y) !== site.zoneId) continue;
                if (adapter.canPlace(point, site)) {
                    placed = point;
                    break;
                }
            }
            if (!placed) {
                habitat.attempt++;
                habitat.dueMs = nowMs + C.retryMs;
                continue;
            }
            habitat.generation++;
            habitat.entityId = adapter.create(site, placed, habitat.generation);
            habitat.attempt = 0;
            habitat.dueMs = 0;
            created++;
        }
        return created;
    }
    villageDeath(def, slotId, entityId, nowMs, survivalMs = 0) {
        const slot = this.#snapshot.villageSlots[slotId];
        if (!slot || slot.entityId !== entityId) return false;
        slot.entityId = null;
        slot.dueMs =
            nowMs +
            EcologySampling.integer(
                EcologySampling.sequence(def.seed, def.boardId, 501, slot.id, slot.sequence),
                ...WorldPressure.villageRange(survivalMs),
            );
        return true;
    }
    hasDueVillages(nowMs, eligible = () => true) {
        return this.#snapshot.villageSlots.some(
            (s) => !s.regionAbsent && s.entityId === null && s.dueMs <= nowMs && eligible(s),
        );
    }
    serviceVillages(def, nowMs, adapter, eligible = () => true) {
        for (const slot of this.#snapshot.villageSlots) {
            if (slot.regionAbsent || slot.entityId !== null || slot.dueMs > nowMs || !eligible(slot)) continue;
            const site = def.villages[slot.id],
                z = def.zones[site.zoneId];
            const rng = EcologySampling.sequence(def.seed, def.boardId, 502, slot.id, slot.sequence, slot.dueMs);
            const profile = SettlementProfile.forSite(def.boardId, site, def.seed);
            if (site.specialty) profile.specialty = site.specialty;
            let p;
            for (let i = 0; i < C.attempts; i++) {
                const point =
                    i === 0
                        ? site.home
                        : {
                              x: site.home.x + EcologySampling.integer(rng, -400, 400),
                              y: site.home.y + EcologySampling.integer(rng, -400, 400),
                          };
                if (adapter.canPlace(point, profile, z)) {
                    p = point;
                    break;
                }
            }
            if (!p) {
                slot.dueMs = nowMs + C.retryMs;
                continue;
            }
            slot.entityId = adapter.create({ ...site, ...p, profile, sequence: slot.sequence });
            slot.sequence++;
            slot.dueMs = 0;
        }
    }
    putSleeping(unit) {
        const key = EcologyGrid.chunk(unit.x, unit.y);
        (this.#snapshot.sleeping[key] ??= []).push(unit);
    }
    wakeChunks(chunks, active) {
        for (const key of [...chunks].sort((a, b) => a - b)) {
            const bucket = this.#snapshot.sleeping[key];
            if (!bucket) continue;
            for (const unit of bucket) {
                delete unit.idleSinceMs;
                active.push(unit);
            }
            delete this.#snapshot.sleeping[key];
        }
    }
    // Dormant resident armies keep ownership and production capacity intact. Their spatial
    // buckets are derived only when the immutable list of dormant entries changes.
    dormantResidentBuckets() {
        const entries = this.#snapshot.dormantVillages;
        let buckets = this.#residentEntries === entries ? this.#residentBuckets : undefined;
        if (!buckets) {
            buckets = new Map();
            for (const entry of entries)
                for (const unit of entry.units) {
                    const key = EcologyGrid.chunk(unit.x, unit.y);
                    let bucket = buckets.get(key);
                    if (!bucket) buckets.set(key, (bucket = []));
                    bucket.push(unit);
                }
            this.#residentEntries = entries;
            this.#residentBuckets = buckets;
        }
        return buckets;
    }
    sleepingNear(point, radius) {
        const result = [];
        const residents = this.dormantResidentBuckets();
        for (const key of EcologyGrid.active([point], radius)) {
            const bucket = this.#snapshot.sleeping[key];
            if (bucket) result.push(...bucket);
            const army = residents.get(key);
            if (army) result.push(...army);
        }
        return result;
    }
    reveal(chunks) {
        const cellsPerChunk = C.simulationChunk / C.fogCell;
        for (const key of chunks) {
            const x = (key % N) * cellsPerChunk;
            const y = Math.floor(key / N) * cellsPerChunk;
            for (let cy = y; cy < y + cellsPerChunk; cy++) {
                for (let cx = x; cx < x + cellsPerChunk; cx++) {
                    const bit = cy * F + cx;
                    this.#snapshot.discovered[bit >>> 5] =
                        (this.#snapshot.discovered[bit >>> 5] | (1 << (bit & 31))) >>> 0;
                }
            }
        }
    }
    discoveredAt(x, y) {
        if (x < 0 || x >= C.boardSize || y < 0 || y >= C.boardSize) return false;
        const bit = Math.floor(y / C.fogCell) * F + Math.floor(x / C.fogCell);
        return Boolean(this.#snapshot.discovered[bit >>> 5] & (1 << (bit & 31)));
    }
}
