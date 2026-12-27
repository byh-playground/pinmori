import { CONFIG, TIME, TURRET_PROJECTILE } from './expedition-config.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { FactionRelations } from './content.js';
import { VillageHull } from './village-footprint.js';
import { VillageWallet } from './village-economy.js';
import { CombatChallengeTracker } from './challenge-combat.js';
import { VillageOrbitBattery } from './village-orbit-battery.js';
import { ArticulatedBody } from './articulated-body.js';
import { battleReports } from './simulation-output.js';

export class VillageArsenalRegistry {
    #owners = new WeakMap();
    #port;
    constructor(port) { this.#port = port; }
    for(village) {
        let owner=this.#owners.get(village);
        if (!owner) { owner=new VillageArsenal(village, this.#port); this.#owners.set(village,owner); }
        return owner;
    }
}

export class VillageArsenal {
    #state; #port;
    constructor(state, port) {
        this.#state = state; this.#port = port;
        this.orbit = new VillageOrbitBattery(state, port);
    }

    target(rt, origin, range, minRange = 0, visited = null, attacker = this.#state, mode, splash = 0, accept = null) {
        const state = this.#state;
        const { queryHostileUnits, DISTANCE, canStrike, visitWeaponBodies } = this.#port;
        queryHostileUnits(rt, attacker, origin.x, origin.y, range);
        let picked = null, bestRank = Infinity, bestDistance = Infinity;
        const cluster = splash > 0 ? [] : null;
        const consider = (enemy) => {
            if (!FactionRelations.opponents(attacker, enemy) || enemy.hp <= 0 || visited?.some(other => other.id === enemy.id)) return;
            const distance = enemy.isCore ? VillageHull.distance(enemy, origin) : DISTANCE(origin, enemy);
            if (distance < minRange || distance > range || (accept && !accept(enemy))) return;
            let rank = mode === 'diode' ? enemy.hp : 0;
            if (cluster && !enemy.isCore) {
                // Evaluate density only on a ready volley. Do not overwrite rt.nearby
                // while enumerating the broad-phase candidates.
                rt.spatial.queryCircle(enemy.x, enemy.y, splash, cluster, -1);
                for (const index of cluster) {
                    const member = state.units[index];
                    if (!member.chain && member.hp > 0 && FactionRelations.opponents(attacker, member) &&
                        DISTANCE(enemy, member) <= splash) rank--;
                }
                for (const head of rt.articulated) {
                    if (head.hp > 0 && FactionRelations.opponents(attacker, head) &&
                        ArticulatedBody.contacts(head).some(part => DISTANCE(enemy, part) <= splash)) rank--;
                }
            }
            if (rank > bestRank || (rank === bestRank &&
                (distance > bestDistance || (distance === bestDistance && enemy.id >= picked.id)))) return;
            if (!canStrike(rt, origin, enemy, range)) return;
            picked = enemy;
            bestRank = rank;
            bestDistance = distance;
        };
        visitWeaponBodies(state, rt, consider);
        for (const village of state.villages) consider(village.base);
        return picked;
    }

    chain(rt, origin, first, weapon, details) {
        const state = this.#state;
        const { damage, effect } = this.#port;
        const visited = [];
        let source = origin;
        let target = first;
        let hit = weapon.damage;
        let enemiesHit = 0;
        for (let hop = 0; target && hop <= weapon.chainJumps; hop++) {
            if (!target.isCore) enemiesHit++;
            damage(state, target, hit, origin, { kind: 'electric', origin: source, turret: details.turret });
            if (!target.isCore && target.hp > 0) (target.ownerUnit ?? target).slowRemaining = TIME.start(weapon.slowMs);
            effect(state, 'turret-arc', source.x, source.y, {
                ...details,
                tx: target.x,
                ty: target.y,
                hop,
                durationMs: 180,
            });
            visited.push(target);
            source = target;
            hit *= weapon.chainDamageMultiplier;
            if (hop < weapon.chainJumps)
                target = this.target(rt, source, weapon.chainRadius, 0, visited, origin);
        }
        if (details.turret === 'coilTurret') CombatChallengeTracker.of(state).volley('electricHall', enemiesHit);
        const report = battleReports.forFaction(state, origin.factionId ?? origin.side);
        report?.chain(visited.length);
    }

    fireSwarm(rt, building, origin, first, weapon, details) {
        const state = this.#state;
        const { DISTANCE, damage, recordCombatAlert, launchProjectile } = this.#port;
        const reserved = [];
        let salvoId = null;
        for (let slot = 0; slot < weapon.count; slot++) {
            // Spread the group evenly; start another pass only after all live
            // candidates have received one sprite.
            let target = slot > 0 ? this.target(rt, origin, weapon.range, 0, reserved) : null;
            if (!target) {
                reserved.length = 0;
                target = first;
            }
            reserved.push(target);
            recordCombatAlert(state, target, origin);
            const start = this.swarmCell(state.base, building, slot);
            const aim = target.isCore ? VillageHull.exterior(target, start) : target;
            const delayMs = slot * weapon.staggerMs;
            launchProjectile(state, { ...origin, ...start }, target, weapon.damage, {
                speed: weapon.speed,
                radius: TURRET_PROJECTILE.radius,
                durationMs: weapon.flightMs + delayMs,
            }, {
                ...details, slot, delayMs, z: 0, tx: aim.x, ty: aim.y,
                startDistance: DISTANCE(start, aim),
            });
            const shot = state.projectiles.at(-1);
            salvoId ??= shot.id;
            shot.salvoId = salvoId;
        }
    }

    swarmCell(base, building, slot) {
        const { getBuildingPosition } = this.#port;
        const offset = building.cells?.[slot];
        return getBuildingPosition(base, {
            col: building.col + (offset?.col ?? 0), row: building.row + (offset?.row ?? 0), w: 1, h: 1,
        });
    }

    fire(rt, building, origin, target, weapon) {
        const state = this.#state;
        const { DISTANCE, damage, effect, recordCombatAlert, launchProjectile, launchDeckPose } = this.#port;
        const details = {
            buildingId: building.id,
            turret: building.type,
            side: origin.side,
            factionId: origin.factionId,
            launchDeck: launchDeckPose(state),
        };
        if (weapon.kind === 'swarm') {
            this.fireSwarm(rt, building, origin, target, weapon, details);
            return;
        }
        recordCombatAlert(state, target, origin);
        const aim = target.isCore ? VillageHull.exterior(target, origin) : target;
        effect(state, 'turret-fire', origin.x, origin.y, {
            ...details, tx: aim.x, ty: aim.y,
            ageMs: weapon.chainJumps ? 0 : TIME.stepMs, durationMs: 170,
        });
        if (weapon.chainJumps) {
            this.chain(rt, origin, target, weapon, details);
            return;
        }
        // The lob has a visible, fixed landing marker. Its original occupant can
        // leave, and a different actor entering the marker takes the impact instead.
        const lob = weapon.kind === 'lob';
        const speed = lob ? 0 : TURRET_PROJECTILE.diodeSpeed;
        launchProjectile(state, origin, target, weapon.damage, {
            speed,
            radius: TURRET_PROJECTILE.radius,
            durationMs: lob ? weapon.flightMs :
                Math.ceil((weapon.range / speed) * 1000) + TURRET_PROJECTILE.flightSlackMs,
        }, {
            ...details, tx: aim.x, ty: aim.y, startDistance: DISTANCE(origin, aim),
            ...(lob && { targetId: null, z: 0 }),
        });
    }

    advance(rt) {
        const state = this.#state;
        const { getBuildingPosition, turretEnergy, villageEconomy, ownerId } = this.#port;
        let orbits, powered, threat, diodeTargets;
        for (const building of state.buildings) {
            const weapon = CONFIG.buildings[building.type].weapon;
            if (!weapon || building.progress < 1) continue;
            if (weapon.kind === 'orbit') {
                if (!orbits) {
                    orbits = [];
                    powered = [];
                    threat = this.orbit.threat(rt, weapon);
                }
                orbits.push(building);
                powered.push(this.orbit.energize(rt, building, weapon, threat));
                continue;
            }
            const mount = getBuildingPosition(state.base, building, rt.turretMount);
            mount.side = state.factionId === 0 ? 0 : 1;
            mount.factionId = state.factionId ?? 0;
            mount.sourceId = ownerId(state);
            const gun = building.weapon;
            gun.fireAcc = TIME.charge(gun.fireAcc, weapon.intervalMs);
            const ready = TIME.charged(gun.fireAcc, weapon.intervalMs);
            const cost = { parts: 0, energy: turretEnergy(state, building, weapon) };
            const firing = ready && VillageWallet.affordable(state.resources, cost);
            const target = this.target(rt, mount, weapon.range, weapon.minRange, null, state,
                weapon.kind, firing && weapon.kind === 'lob' ? weapon.splashRadius : 0);
            if (!target) continue;
            rt.turretTargets.set(building.id, target.id);
            gun.dir = DMath.atan2(target.y - mount.y, target.x - mount.x);
            if (!firing) continue;
            villageEconomy.spend(state, cost, 'turret');
            gun.fireAcc = TIME.spend(gun.fireAcc, weapon.intervalMs);
            rt.firedTurrets.add(building.id);
            this.fire(rt, building, mount, target, weapon);
            // Count synchronized launches, not arrivals at different ranges.
            if (weapon.kind === 'diode') {
                diodeTargets ??= new Map();
                diodeTargets.set(target.id, (diodeTargets.get(target.id) ?? 0) + 1);
            }
        }
        if (diodeTargets) CombatChallengeTracker.of(state).volley('capacitorTurret', Math.max(...diodeTargets.values()));
        if (orbits) this.orbit.advance(rt, orbits, powered, threat);
        else delete state.base.orbit;
    }
}
