import { CHALLENGE_TARGETS } from './challenge-targets.js';
import { award, challengeState, progress } from './challenges.js';
import { VillageHull, VillageFrame } from './village-footprint.js';
import { VILLAGE_JUMP } from './village-jump.js';
import { factionsHostile } from './content.js';

const RECENT = 8;
const NEAR_CORE = 300;
const enemy = (v, other) => other.base.hp > 0 && factionsHostile(v.base.factionId, other.base.factionId);

// Project the four actual edges. A bounding circle would count empty
// corners or exclude a legitimate landing when the deck rotates.
function landedBeside(base, other) {
    const { halfWidth: x, halfHeight: y } = VillageFrame.shape(base);
    const vertices = [
        VillageFrame.toWorld(base, -x, -y),
        VillageFrame.toWorld(base, x, -y),
        VillageFrame.toWorld(base, x, y),
        VillageFrame.toWorld(base, -x, y),
    ];
    return vertices.some((p, i) => {
        const q = vertices[(i + 1) % 4];
        return VillageHull.segmentDistance(other, p.x, p.y, q.x, q.y) <= VILLAGE_JUMP.landingMargin;
    });
}

export function noteLanding(v, count, full) {
    if (!challengeState(v)) return;
    if (count) {
        progress(v, 'ram', count);
        progress(v, 'flip', count);
    }
    if (full && v.villages.some((other) => enemy(v, other) && landedBeside(v.base, other.base)))
        award(v, 'boost');
}

export function markRecovery(v) {
    const tracker = challengeState(v);
    if (tracker && !tracker.unlocked.includes('repairHall')) tracker.memory.recovery = true;
}

export function noteRepair(v) {
    const memory = challengeState(v)?.memory;
    if (!memory?.recovery || v.base.hp !== v.base.maxHp) return;
    delete memory.recovery;
    if (
        v.base.hitMs > 0 ||
        v.units.some(
            (u) =>
                u.hp > 0 &&
                u.type !== 'worker' &&
                factionsHostile(v.base.factionId, u.factionId) &&
                VillageHull.distance(v.base, u) <= NEAR_CORE,
        )
    )
        return;
    if (
        v.villages.some(
            (other) => enemy(v, other) && VillageHull.distance(other.base, v.base) <= NEAR_CORE + v.base.radius,
        )
    )
        return;
    award(v, 'repairHall');
}

// Record contact in either direction. After 20 quiet seconds a later
// encounter may be attempted again, matching the combat alert lifetime.
export function markSiege(v, target) {
    const tracker = challengeState(v);
    if (!tracker || tracker.unlocked.includes('bomberHall') || target.villageId == null) return;
    const sieges = (tracker.memory.sieges ??= []);
    const prior = sieges.find((s) => s.id === target.villageId);
    if (prior) {
        if (v.elapsedMs - prior.ms > 20000) prior.losses = v.stats.losses;
        prior.ms = v.elapsedMs;
    } else {
        if (sieges.length >= RECENT)
            sieges.splice(sieges.indexOf(sieges.reduce((a, b) => (a.ms <= b.ms ? a : b))), 1);
        sieges.push({ id: target.villageId, losses: v.stats.losses, ms: v.elapsedMs });
    }
}

const conquest = new Map(CHALLENGE_TARGETS.map(rule => [rule.type, rule]));
export function noteConquest(winner, fallen) {
    const memory = challengeState(winner)?.memory;
    if (!memory || winner.base.hp <= 0) return;
    const siege = memory.sieges?.find((s) => s.id === fallen.id);
    for (const building of fallen.buildings) {
        if (building.progress !== 1) continue;
        const rule = conquest.get(building.type);
        if (rule && (!rule.withoutLosses || siege?.losses === winner.stats.losses)) award(winner, building.type);
    }
    if (siege) memory.sieges.splice(memory.sieges.indexOf(siege), 1);
}

// Close quarters: melee bots alone bring down two different giant species.
// The killing blow must come from melee and no other fighter may be fielded.
function meleeGiant(v, victim, tracker) {
    if (!victim.boss || !victim.lastMeleeHit || tracker.unlocked.includes('chargerHall')) return;
    if (v.units.some((u) => u.villageId === v.id && u.hp > 0 && u.type !== 'worker' && u.type !== 'melee')) return;
    const species = (tracker.memory.meleeGiants ??= []);
    if (species.includes(victim.giant)) return;
    species.push(victim.giant);
    progress(v, 'chargerHall', species.length);
}

export function noteFieldKill(v, victim, origin, tickMs) {
    const tracker = challengeState(v);
    if (!tracker || v.base.hp <= 0) return;
    if (
        victim.lastWire?.villageId === v.id &&
        victim.lastSoldierHit &&
        (v.tick - victim.lastWire.tick) * tickMs <= 3000
    )
        award(v, 'claw');
    meleeGiant(v, victim, tracker);
    if (!victim.boss) return;
    if (victim.ramBy?.includes(v.id)) award(v, 'hammer');
    if (victim.hammerBy?.includes(v.id) && !tracker.unlocked.includes('arm')) {
        const types = (tracker.memory.hammerTypes ??= []);
        if (types.includes(victim.giant)) return;
        types.push(victim.giant);
        progress(v, 'arm', types.length);
    }
}

// Only real loot collected in the danger area qualifies. A mine never does.
// Dropping a crate retains its source and victor, but ends this rescue attempt.
export function crateOrigin(source) {
    return !source.coreLoot || source.coreSourceId == null
        ? {}
        : { coreSourceId: source.coreSourceId, coreWinnerId: source.coreWinnerId };
}
function riskyLoot(v, node) {
    return (
        node.deposit === undefined &&
        v.villages.some((other) => enemy(v, other) && VillageHull.distance(other.base, node) <= NEAR_CORE)
    );
}
export function notePickup(v, worker, node) {
    if (node.coreLoot && node.coreSourceId != null) Object.assign(worker, crateOrigin(node));
    const tracker = challengeState(v);
    if (tracker && !tracker.unlocked.includes('wire') && riskyLoot(v, node)) worker.riskyPickup = true;
}
export function noteDelivery(v, source) {
    const tracker = challengeState(v);
    if (!tracker || !(v.base.hp > 0)) return;
    if (source.riskyPickup && source.type === 'worker' && source.hp > 0 && VillageHull.distance(v.base, source) <= 35)
        award(v, 'wire');
    if (
        !source.coreLoot ||
        source.coreSourceId == null ||
        source.coreWinnerId !== v.base.villageId ||
        tracker.unlocked.includes('magnet')
    )
        return;
    const ids = (tracker.memory.cores ??= []);
    if (!ids.includes(source.coreSourceId)) {
        ids.push(source.coreSourceId);
        progress(v, 'magnet', ids.length);
    }
}

export function resetFieldLife(v) {
    const memory = challengeState(v)?.memory;
    if (!memory) return;
    delete memory.recovery;
    delete memory.sieges;
    delete memory.meleeGiants;
}

const natural = (n) => Number.isSafeInteger(n) && n >= 0;
const validList = (list, max, test) =>
    list === undefined || (Array.isArray(list) && list.length <= max && list.every(test));
export function validFieldMemory(m) {
    return (
        !!m &&
        (m.recovery === undefined || m.recovery === true) &&
        validList(m.sieges, RECENT, (s) => s && natural(s.id) && natural(s.ms) && natural(s.losses)) &&
        validList(m.meleeGiants, 2, natural) &&
        validList(m.cores, 2, natural) &&
        validList(m.hammerTypes, 3, natural)
    );
}

export function validCargoMarks(item) {
    if (
        item.riskyPickup !== undefined &&
        (item.riskyPickup !== true || item.type !== 'worker' || !(item.carry > 0))
    )
        return false;
    if (item.coreSourceId == null && item.coreWinnerId == null) return true;
    return (
        item.coreLoot === true &&
        natural(item.coreSourceId) &&
        natural(item.coreWinnerId)
    );
}
