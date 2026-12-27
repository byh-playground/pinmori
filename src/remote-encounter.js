import { deterministicMath as DMath } from './simulation-sdk.js';
// Off-screen encounters lease actual existing villages. The stable owner zone
// travels with both participants across a sealed authority handoff.
import { EcologyGrid } from './world-ecology.js';
import { RegionGrid } from './multiplayer-grid.js';

const engagement = 1400;
const leaseMs = 45000;
const recoveryMs = 24000;
export class BoardEncounterLeases {
    static #owners = new WeakMap();
    #record;
    constructor(record) { this.#record = record; }
    static for(record) {
        let owner = this.#owners.get(record);
        if (!owner) { owner = new BoardEncounterLeases(record); this.#owners.set(record, owner); }
        return owner;
    }
    static #distance(a, b) { return DMath.hypot(a.base.x - b.base.x, a.base.y - b.base.y); }
    #select(sites, active, lease, slots, now, eligibleOrigin) {
        const previous = lease.encounter;
        if (previous && previous.until > now) {
            const pair = sites.filter(v => previous.ids.includes(v.id));
            if (pair.length === 2 && BoardEncounterLeases.#distance(...pair) < engagement + 500) return previous.ids;
            if (pair.length === 1 && !active.some(v => previous.ids.includes(v.id) && v !== pair[0])) {
                previous.until = Math.min(previous.until, now + recoveryMs);
                return [pair[0].id];
            }
        }
        delete lease.encounter;
        const first = lease.encounterCursor ?? 0;
        sites.sort((a,b) => ((a.villageSlot - first + slots) % slots) - ((b.villageSlot - first + slots) % slots));
        for (const v of sites) {
            if (!eligibleOrigin(v)) continue;
            let nearest = engagement, rival;
            for (const other of sites) {
                if (v === other) continue;
                const gap = BoardEncounterLeases.#distance(v, other);
                if (gap >= nearest) continue;
                nearest = gap;
                rival = other;
            }
            if (!rival) continue;
            const ids = [v.id, rival.id];
            lease.encounter = { ids, until: now + leaseMs };
            lease.encounterCursor = (v.villageSlot + 1) % slots;
            return ids;
        }
        return [];
    }
    choose(visible, now, { ownerOf, canOwn, canStep }) {
        const record = this.#record;
        const ec = record.ecology;
        const all = record.villages.concat(ec.dormantVillages.map(e => e.village))
            .filter(v => v.villageSlot != null && v.base.hp > 0 && canOwn(ownerOf(v)));
        const available = all.filter(v => canStep(v) && !visible.has(EcologyGrid.chunk(v.base.x, v.base.y)));
        const stores = ec.encountersByOwner ??= {};
        const byId = new Map(all.map(v => [v.id, v]));
        const free = new Set(available.map(v => v.id)), selected = [], blocked = new Set();
        const owners = new Set(all.map(ownerOf));
        for (const key of Object.keys(stores)) if (canOwn(Number(key))) owners.add(Number(key));
        const sequence = [...owners].sort((a,b) => a-b);
        const exclude = ids => { for (const id of ids) free.delete(id); };
        // Retain existing fights before assigning new ones so the same actor
        // cannot be added to a neighbouring lease after a partition merge.
        for (const zone of sequence) {
            const lease = stores[zone];
            if (!lease?.encounter || lease.encounter.until <= now) continue;
            const ids = lease.encounter.ids;
            const safe = ids.every(id => {
                const actor = byId.get(id);
                return !actor || canStep(actor);
            });
            exclude(ids);
            blocked.add(zone);
            if (!safe) continue;
            const used = this.#select(available.filter(v => ids.includes(v.id)), record.villages,
                lease, ec.villageSlots.length, now, () => false);
            if (!lease.encounter) {
                blocked.delete(zone);
                for (const id of ids) if (available.some(v => v.id === id)) free.add(id);
            } else selected.push(...used);
        }
        for (const zone of sequence) {
            if (blocked.has(zone)) continue;
            const eligible = available.filter(v => free.has(v.id));
            if (eligible.length < 2 || !eligible.some(v => ownerOf(v) === zone)) continue;
            const lease = stores[zone] ?? (stores[zone] = {});
            const used = this.#select(eligible, record.villages, lease, ec.villageSlots.length, now,
                v => ownerOf(v) === zone);
            if (used.length) {
                lease.encounter.zones = [...new Set(used.map(id => ownerOf(byId.get(id))))].sort((a,b) => a-b);
                exclude(used);
                selected.push(...used);
            }
        }
        for (const zone of sequence) {
            const lease = stores[zone];
            if (lease?.encounter?.until <= now) delete lease.encounter;
        }
        return selected;
    }
    static #validLease(lease, slots, now) {
        const e = lease.encounter;
        return (lease.encounterCursor === undefined || (Number.isInteger(lease.encounterCursor) &&
            lease.encounterCursor >= 0 && lease.encounterCursor < slots)) &&
            (e === undefined || Boolean(e && Number.isSafeInteger(e.until) && e.until >= 0 &&
                e.until <= now + leaseMs && Array.isArray(e.ids) && e.ids.length === 2 &&
                e.ids[0] !== e.ids[1] && e.ids.every(id => Number.isSafeInteger(id) && id > 0)));
    }
    static valid(ec, now, boardId) {
        if (!Array.isArray(ec?.villageSlots)) return false;
        const valid = lease => BoardEncounterLeases.#validLease(lease, ec.villageSlots.length, now);
        if (!valid(ec)) return false;
        const owned = ec.encountersByOwner;
        if (owned === undefined) return true;
        if (!owned || Array.isArray(owned) || typeof owned !== 'object') return false;
        const board = new Set(RegionGrid.board(boardId)), seen = new Set();
        for (const [key, lease] of Object.entries(owned)) {
            const zone = Number(key);
            if (key !== String(zone) || !board.has(zone) || !lease || typeof lease !== 'object' ||
                Array.isArray(lease) || !valid(lease)) return false;
            const fight = lease.encounter;
            if (!fight) continue;
            if (!Array.isArray(fight.zones) || !fight.zones.includes(zone) ||
                fight.zones.length > 2 || new Set(fight.zones).size !== fight.zones.length ||
                !fight.zones.every(candidate => board.has(candidate))) return false;
            if (fight.until > now) for (const id of fight.ids) {
                if (seen.has(id)) return false;
                seen.add(id);
            }
        }
        return true;
    }
}
