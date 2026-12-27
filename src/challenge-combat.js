import { award, challengeState, progress } from './challenges.js';
import { markRecovery, markSiege } from './challenge-field.js';
import { VillageFrame } from './village-footprint.js';

// Only the highest count from a single action is progress. Separate volleys,
// machines and villages never pool enemies towards a simultaneous hit.
export function checkVolley(v, reward, count) {
    if (count && challengeState(v)) progress(v, reward, count);
}

export function noteDamage(state, target, source, contact, amount) {
    if (!amount) return;
    const siege = target.villageId != null;
    const lethal = target.hp <= 0 && (target.spawnOrigin || target.lastWire);
    if (!siege && !lethal) return;
    const sourceFaction = source?.factionId ?? source?.side;
    const v =
        state.factionId === sourceFaction && state.world
            ? state
            : state.villages.find((other) => other.factionId === sourceFaction);
    if (siege && v?.id !== target.villageId) {
        if (v && challengeState(v)) markSiege(v, target);
        const victim = state.villages.find((other) => other.id === target.villageId);
        if (victim && challengeState(victim)) {
            if (v) markSiege(victim, v.base);
            if (
                target.isCore &&
                target.hp > 0 &&
                target.hp <= target.maxHp * 0.3 &&
                target.hp + amount > target.maxHp * 0.3
            )
                markRecovery(victim);
        }
    }
    if (!lethal || !v || !challengeState(v)) return;
    if (target.spawnOrigin && source.type === 'melee') target.lastMeleeHit = true;
    if (
        target.lastWire &&
        !source.turret &&
        !contact?.turret &&
        (source.villageId === v.id || source.sourceId != null)
    )
        target.lastSoldierHit = true;
}

export function noteBossContact(v, target, type) {
    if (!target.boss || !challengeState(v) || (type !== 'ram' && type !== 'hammer')) return;
    const ids = type === 'ram' ? (target.ramBy ??= []) : (target.hammerBy ??= []);
    if (!ids.includes(v.id)) ids.push(v.id);
}

export function noteOrbit(v, enemy, point) {
    const tracked = challengeState(v);
    if (!tracked || enemy.isCore || tracked.unlocked.includes('ring')) return;
    // Use the hull's heading at the hit. A lateral brush or one enemy
    // carried around to the other side is not a two-front defense.
    const { x, y } = VillageFrame.toLocal(v.base, point.x, point.y);
    if (Math.abs(x) < Math.abs(y)) return;
    const { memory } = tracked;
    const opposite = memory[x > 0 ? 'orbitBack' : 'orbitFront'];
    if (
        opposite &&
        opposite.id !== enemy.id &&
        opposite.ms <= v.elapsedMs &&
        v.elapsedMs - opposite.ms <= 2000
    ) {
        award(v, 'ring');
        delete memory.orbitBack;
        delete memory.orbitFront;
    } else {
        memory[x > 0 ? 'orbitFront' : 'orbitBack'] = { id: enemy.id, ms: v.elapsedMs };
        progress(v, 'ring', 1);
    }
}
