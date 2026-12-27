import { CampaignNeighborhood } from './board-runtime.js';

// Session-only, just like the cumulative defeat report. A running skirmish
// belongs to one opposing IC, even when multiple armies are in range.
const quietMs = 5000;
const burstWindowMs = 1000;
const burstFraction = 0.1;

export class EncounterReport {
    #data = {
        damage: new Map(),
        blocked: 0,
        healed: 0,
        chain: 0,
        lastHit: null,
        fights: new Map(),
        coreHits: [],
    };
    get view() {
        return this.#data;
    }
    chain(count) {
        this.#data.chain = Math.max(this.#data.chain, count);
    }
    heal(amount) {
        this.#data.healed += amount;
    }
    dealt(type, amount) {
        if (type) this.#tally(this.#data.damage, type, amount);
    }
    defended(blocked, core, type) {
        this.#data.blocked += blocked;
        if (core) this.#data.lastHit = type;
    }
    drop(v, parts) {
        const fight = this.#data.fights.get(v.id);
        if (!fight) return;
        fight.drop = parts;
        fight.name = v.name;
        fight.style = v.style;
        if (v.identity) fight.identity = { ...v.identity };
    }

    #coreDamage(nowMs, core, damage) {
        const report = this.#data;
        const hits = report.coreHits;
        while (hits.length && hits[0].timeMs <= nowMs - burstWindowMs) hits.shift();
        if (hits.at(-1)?.timeMs === nowMs) hits.at(-1).damage += damage;
        else hits.push({ timeMs: nowMs, damage });
        if (hits.reduce((sum, hit) => sum + hit.damage, 0) >= core.maxHp * burstFraction)
            report.warningUntilMs = nowMs + 2 * burstWindowMs;
    }

    #tally(map, type, amount) {
        map.set(type, (map.get(type) ?? 0) + amount);
    }

    villageHit(world, target, enemyId, type, actual, mounted, incoming) {
        const report = this.#data;
        if (incoming && target.isCore) this.#coreDamage(world.elapsedMs, target, actual);
        if (enemyId == null) return;
        let fight = report.fights.get(enemyId);
        const enemy = !fight?.style && world.villages.find((v) => v.id === enemyId);
        if (!fight) {
            if (!enemy?.style) return;
            fight = {
                boardId: enemy.boardId,
                stronghold: !!enemy.stronghold,
                factionId: enemy.factionId,
                damage: new Map(),
                threats: new Map(),
                losses: new Map(),
                lost: 0,
                coreDamage: 0,
                coreTaken: 0,
                turretDamage: 0,
            };
            report.fights.set(enemyId, fight);
        }
        // Long-range fire can start a fight before the opposing core is visible.
        // Keep a detached snapshot once we identify the attacker in direct sight.
        if (enemy && CampaignNeighborhood.visible(world, enemy.base)) {
            fight.name = enemy.name;
            fight.style = enemy.style;
            if (enemy.identity) fight.identity = { ...enemy.identity };
        }
        fight.lastHitMs = world.elapsedMs;
        if (incoming) {
            this.#tally(fight.threats, type, actual);
            if (target.isCore) fight.coreTaken += actual;
            else if (target.hp === actual) {
                this.#tally(fight.losses, target.type, 1);
                fight.lost++;
            }
        } else {
            this.#tally(fight.damage, type, actual);
            if (target.isCore) fight.coreDamage += actual;
            if (mounted) fight.turretDamage += actual;
        }
    }

    finish(world) {
        const report = this.#data;
        const lost = world.base.hp <= 0;
        if (lost) {
            report.coreHits.length = 0;
            delete report.warningUntilMs;
        }
        if (!report.fights.size) return;
        for (const [id, fight] of report.fights) {
            if (!fight.drop && !lost && world.elapsedMs - fight.lastHitMs < quietMs) continue;
            report.fights.delete(id);
            // Several fronts can close on a single tick. Preserve the rival
            // responsible for the loss, or the IC the player actually destroyed.
            if (report.latest?.endMs === world.elapsedMs) {
                if (lost && report.latest.factionId === world.base.lastHitFaction) continue;
                if (!lost && report.latest.drop && !fight.drop) continue;
            }
            if (lost && world.defeatedBy && fight.factionId === world.base.lastHitFaction)
                fight.identity = { ...world.defeatedBy };
            fight.endMs = world.elapsedMs;
            fight.defeat = lost;
            report.latest = fight;
        }
    }
}
