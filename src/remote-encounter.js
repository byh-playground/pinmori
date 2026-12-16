// A board has a rotating off-screen encounter in addition to every encounter
// in player vision. Only ownership changes here, never fog or camera sources.
import { chunkAt } from './world-ecology.js';

const engagement = 1400;
const leaseMs = 45000;
const recoveryMs = 24000;
const distance = (a, b) => Math.hypot(a.base.x - b.base.x, a.base.y - b.base.y);

// Keep the current fight coherent across saves. Pass the turn to another
// close pair when the window ends, and allow time to carry away a core drop.
export function remoteEncounter(record, visible, now) {
    const ec = record.ecology;
    const sites = record.villages.concat(ec.dormantVillages.map(e => e.village))
        .filter(v => v.villageSlot != null && v.base.hp > 0 && !visible.has(chunkAt(v.base.x, v.base.y)));
    const previous = ec.encounter;
    if (previous && previous.until > now) {
        const pair = sites.filter(v => previous.ids.includes(v.id));
        if (pair.length === 2 && distance(...pair) < engagement + 500) return previous.ids;
        if (pair.length === 1 && !record.villages.some(v => previous.ids.includes(v.id) && v !== pair[0])) {
            previous.until = Math.min(previous.until, now + recoveryMs);
            return [pair[0].id];
        }
    }
    delete ec.encounter;
    const slots = ec.villageSlots.length;
    const first = ec.encounterCursor ?? 0;
    sites.sort((a,b) => ((a.villageSlot - first + slots) % slots) - ((b.villageSlot - first + slots) % slots));
    for (const v of sites) {
        let nearest = engagement, rival;
        for (const other of sites) {
            if (v === other) continue;
            const gap = distance(v, other);
            if (gap >= nearest) continue;
            nearest = gap;
            rival = other;
        }
        if (!rival) continue;
        const ids = [v.id, rival.id];
        ec.encounter = { ids, until: now + leaseMs };
        ec.encounterCursor = (v.villageSlot + 1) % slots;
        return ids;
    }
    return [];
}

export function validEncounter(ec, now) {
    const e = ec.encounter;
    return (ec.encounterCursor === undefined || (Number.isInteger(ec.encounterCursor) &&
        ec.encounterCursor >= 0 && ec.encounterCursor < ec.villageSlots.length)) &&
        (e === undefined || Boolean(e && Number.isSafeInteger(e.until) && e.until >= 0 &&
            e.until <= now + leaseMs && Array.isArray(e.ids) && e.ids.length === 2 &&
            e.ids[0] !== e.ids[1] && e.ids.every(id => Number.isSafeInteger(id) && id > 0)));
}
