import { campaignVisible } from '@game/board-runtime';

// Session-only, just like the cumulative defeat report. A running skirmish
// belongs to one opposing IC, even when multiple armies are in range.
const quietMs = 5000;
const burstWindowMs = 1000;
const burstFraction = 0.1;

function recordCoreDamage(report, nowMs, core, damage) {
    const hits = report.coreHits;
    while (hits.length && hits[0].timeMs <= nowMs - burstWindowMs) hits.shift();
    if (hits.at(-1)?.timeMs === nowMs) hits.at(-1).damage += damage;
    else hits.push({ timeMs: nowMs, damage });
    if (hits.reduce((sum, hit) => sum + hit.damage, 0) >= core.maxHp * burstFraction)
        report.warningUntilMs = nowMs + 2 * burstWindowMs;
}

function tally(map, type, amount) {
    map.set(type, (map.get(type) ?? 0) + amount);
}

export function recordVillageHit(report, world, target, enemyId, type, actual, mounted) {
    const incoming = target.side === 0;
    if (incoming && target.isCore) recordCoreDamage(report, world.elapsedMs, target, actual);
    if (enemyId == null) return;
    let fight = report.fights.get(enemyId);
    if (!fight) {
        const enemy = world.villages.find(v => v.id === enemyId);
        if (!enemy?.style) return;
        fight = {
            boardId: enemy.boardId, stronghold: !!enemy.stronghold,
            damage: new Map(), threats: new Map(), losses: new Map(),
            lost: 0, coreDamage: 0, coreTaken: 0, turretDamage: 0,
        };
        if (campaignVisible(world, enemy.base)) {
            fight.name = enemy.name;
            fight.style = enemy.style;
        }
        report.fights.set(enemyId, fight);
    }
    fight.lastHitMs = world.elapsedMs;
    if (incoming) {
        tally(fight.threats, type, actual);
        if (target.isCore) fight.coreTaken += actual;
        else if (target.hp === actual) {
            tally(fight.losses, target.type, 1);
            fight.lost++;
        }
    } else {
        tally(fight.damage, type, actual);
        if (target.isCore) fight.coreDamage += actual;
        if (mounted) fight.turretDamage += actual;
    }
}

export function finishFights(report, world) {
    if (!report) return;
    const lost = world.base.hp <= 0;
    if (lost) {
        report.coreHits.length = 0;
        delete report.warningUntilMs;
    }
    if (!report.fights.size) return;
    for (const [id, fight] of report.fights) {
        if (!fight.drop && !lost && world.elapsedMs - fight.lastHitMs < quietMs) continue;
        report.fights.delete(id);
        // Simultaneous contacts can end together. Prefer the IC we destroyed.
        if (report.latest?.endMs === world.elapsedMs && report.latest.drop && !fight.drop) continue;
        fight.endMs = world.elapsedMs;
        fight.defeat = lost;
        report.latest = fight;
    }
}
