import { CHALLENGE_TARGETS } from './challenge-targets.js';
import { award, challengeState, progress } from './challenges.js';
import { hullDistance, hullSegmentDistance, localToWorld, villageShape } from './village-footprint.js';
import { VILLAGE_JUMP } from './village-jump.js';
import { factionsHostile } from './content.js';

const RECENT = 8;
const NEAR_CORE = 300;
const enemy = (v, other) => other.base.hp > 0 && factionsHostile(v.base.factionId, other.base.factionId);

// Project the four actual edges. A bounding circle would count empty
// corners or exclude a legitimate landing when the deck rotates.
function landedBeside(base, other) {
    const { halfWidth: x, halfHeight: y } = villageShape(base);
    const vertices = [
        localToWorld(base, -x, -y),
        localToWorld(base, x, -y),
        localToWorld(base, x, y),
        localToWorld(base, -x, y),
    ];
    return vertices.some((p, i) => {
        const q = vertices[(i + 1) % 4];
        return hullSegmentDistance(other, p.x, p.y, q.x, q.y) <= VILLAGE_JUMP.landingMargin;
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
                hullDistance(v.base, u) <= NEAR_CORE,
        )
    )
        return;
    if (
        v.villages.some(
            (other) => enemy(v, other) && hullDistance(other.base, v.base) <= NEAR_CORE + v.base.radius,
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

// Patrol replacements reuse their member index. One bit per member avoids
// counting repeated kills on a single respawn as a complete group.
function meleePatrol(v, victim, origin, group, tracker) {
    if (!group || tracker.unlocked.includes('chargerHall')) return;
    const { memory } = tracker;
    const home = origin.boardId + ':' + origin.groupId;
    if (memory.meleeGroups?.includes(home)) return;
    const key = home + ':' + origin.generation;
    const marks = (memory.meleeKills ??= []);
    let mark = marks.find((entry) => entry.key === key);
    if (!mark) {
        if (!victim.lastMeleeHit) return;
        if (marks.length >= RECENT) marks.shift();
        marks.push((mark = { key, mask: 0 }));
    }
    const bit = 1 << origin.memberIndex;
    if (
        victim.lastMeleeHit &&
        !v.units.some((u) => u.villageId === v.id && u.hp > 0 && u.type !== 'worker' && u.type !== 'melee')
    )
        mark.mask |= bit;
    else mark.mask &= ~bit;
    if (group.members.some((m) => m.entityId != null)) return;
    marks.splice(marks.indexOf(mark), 1);
    if (mark.mask !== (1 << group.members.length) - 1) return;
    const groups = (memory.meleeGroups ??= []);
    groups.push(home);
    if (groups.length >= 2) delete memory.meleeKills;
    progress(v, 'chargerHall', groups.length);
}

export function noteFieldKill(v, victim, origin, group, tickMs) {
    const tracker = challengeState(v);
    if (!tracker || v.base.hp <= 0) return;
    if (
        victim.lastWire?.villageId === v.id &&
        victim.lastSoldierHit &&
        (v.tick - victim.lastWire.tick) * tickMs <= 3000
    )
        award(v, 'claw');
    if (origin) meleePatrol(v, victim, origin, group, tracker);
    if (!victim.boss) return;
    if (victim.ramBy?.includes(v.id)) award(v, 'hammer');
    if (victim.hammerBy?.includes(v.id) && !tracker.unlocked.includes('arm')) {
        const types = (tracker.memory.hammerTypes ??= []);
        if (types.includes(victim.type)) return;
        types.push(victim.type);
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
        v.villages.some((other) => enemy(v, other) && hullDistance(other.base, node) <= NEAR_CORE)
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
    if (source.riskyPickup && source.type === 'worker' && source.hp > 0 && hullDistance(v.base, source) <= 35)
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
    delete memory.meleeKills;
}

const natural = (n) => Number.isSafeInteger(n) && n >= 0;
const validList = (list, max, test) =>
    list === undefined || (Array.isArray(list) && list.length <= max && list.every(test));
export function validFieldMemory(m) {
    return (
        !!m &&
        (m.recovery === undefined || m.recovery === true) &&
        validList(m.sieges, RECENT, (s) => s && natural(s.id) && natural(s.ms) && natural(s.losses)) &&
        validList(
            m.meleeKills,
            RECENT,
            (s) =>
                s &&
                typeof s.key === 'string' &&
                /^\d+:\d+:\d+$/.test(s.key) &&
                s.key.length < 52 &&
                natural(s.mask) &&
                s.mask <= 255,
        ) &&
        validList(m.meleeGroups, 2, (k) => typeof k === 'string' && k.length < 35 && /^\d+:\d+$/.test(k)) &&
        validList(m.cores, 2, natural) &&
        validList(m.hammerTypes, 3, (type) => typeof type === 'string' && type.length < 32)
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
