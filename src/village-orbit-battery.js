import { CONFIG, TIME } from './expedition-config.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { FactionRelations } from './content.js';
import { VillageFrame, VillageHull } from './village-footprint.js';
import { VillageWallet } from './village-economy.js';
import { CombatChallengeTracker } from './challenge-combat.js';
import { VillageJump } from './village-jump.js';
import { ORBIT_CLEARANCE_Z, OrbitMotion, OrbitGeometry } from './orbit.js';

export class VillageOrbitBattery {
    #state; #port;
    constructor(state, port) {
        this.#state = state; this.#port = port;
    }

    clear() { delete this.#state.base.orbit; }
    refreshSlots() {
        const state = this.#state;
        const orbit = state.base.orbit;
        if (!orbit) return;
        const mounts = state.buildings.filter(b => b.type === 'orbit' && b.progress >= 1).length;
        if (!mounts) {
            delete state.base.orbit;
            return;
        }
        orbit.count = mounts * CONFIG.buildings.orbit.weapon.count;
        orbit.contacts = Array.from({ length: orbit.count }, () => []);
        orbit.powered = Array(mounts).fill(false);
        orbit.activeCount = 0;
        orbit.fast = false;
        orbit.enemyNearby = false;
    }

    static heightBand(enemy, nowMs, radius) {
        if (!enemy.isCore) {
            const z = enemy.z ?? 0;
            return [z - radius * 2, z + radius * 2];
        }
        const z = VillageJump.lift(enemy, nowMs) - ORBIT_CLEARANCE_Z;
        return [z - radius, z + VillageJump.deckHeight(enemy) + radius];
    }

    threat(rt, weapon) {
        const state = this.#state;
        const { queryHostileUnits, visitWeaponBodies, actorRadiusLimit } = this.#port;
        const { base } = state;
        const { halfWidth, halfHeight } = VillageFrame.shape(base);
        const radius = DMath.hypot(halfWidth, halfHeight) + weapon.range + actorRadiusLimit(state);
        queryHostileUnits(rt, state, base.x, base.y, radius);
        let threat = null, nearest = weapon.range;
        const lift = VillageJump.lift(base, state.elapsedMs);
        const consider = (enemy) => {
            if (enemy.hp <= 0 || !FactionRelations.opponents(state, enemy)) return;
            const [low, high] = VillageOrbitBattery.heightBand(enemy, state.elapsedMs, weapon.orbRadius);
            if (lift < low || lift > high) return;
            const gap = OrbitGeometry.gap(base, enemy, nearest);
            if (gap > nearest || (gap === nearest && threat && enemy.id > threat.id)) return;
            nearest = gap;
            threat = enemy;
        };
        visitWeaponBodies(state, rt, consider);
        for (const village of state.villages) consider(village.base);
        return threat;
    }

    energize(rt, building, weapon, threat) {
        const state = this.#state;
        const { turretEnergy, villageEconomy } = this.#port;
        const gun = building.weapon;
        gun.fireAcc = TIME.advance(gun.fireAcc);
        if (!threat) return false;
        rt.turretTargets.set(building.id, threat.id);
        if (TIME.done(gun.fireAcc)) {
            const cost = { parts: 0, energy: turretEnergy(state, building, weapon) };
            if (!VillageWallet.affordable(state.resources, cost)) return false;
            villageEconomy.spend(state, cost, 'orbit');
            gun.fireAcc = TIME.start(weapon.intervalMs);
        }
        rt.firedTurrets.add(building.id);
        return true;
    }

    arcTouches(enemy, fromRing, toRing, phase, advance, from, to, radius, a, b) {
        const { distanceToAttackSegment } = this.#port;
        const steps = Math.max(1, Math.ceil(advance * (to - from) * 36));
        OrbitMotion.sweep(fromRing, toRing, phase, advance, from, a);
        for (let i = 1; i <= steps; i++) {
            OrbitMotion.sweep(fromRing, toRing, phase, advance, from + (to - from) * i / steps, b);
            if (distanceToAttackSegment(enemy, a.x, a.y, b.x, b.y) <= radius) return true;
            [a, b] = [b, a];
        }
        return false;
    }

    advance(rt, buildings, powered, threat) {
        const state = this.#state;
        const { queryHostileUnits, DISTANCE, visitWeaponBodies, effect, actorRadiusLimit, clamp, ownerId, mechanicalHit } = this.#port;
        const { base } = state;
        const weapon = CONFIG.buildings.orbit.weapon;
        const count = buildings.length * weapon.count;
        const activeCount = powered.filter(Boolean).length;
        const fast = activeCount > 0;
        const previous = base.orbit;
        const start = previous?.phase ?? 0;
        const previousClearance = previous?.clearance ?? weapon.idleClearance;
        const target = fast ? clamp(OrbitGeometry.targetClearance(base, threat), weapon.orbRadius, weapon.range)
            : weapon.idleClearance;
        const { phase, advance, clearance, speed, radialVelocity } =
            OrbitMotion.advance(base, previous, weapon, fast, target, TIME.stepMs);
        const prior = previous?.count === count ? previous.contacts : null;
        const contacts = Array.from({ length: count }, () => []);
        base.orbit = { phase, clearance, speed, radialVelocity, fast, count, activeCount, powered, contacts, enemyNearby: !!threat };
        if (!threat) return;
        const previousPose = prior && rt.orbitStarts?.get(base);
        const lift = VillageJump.lift(base, state.elapsedMs);
        const previousLift = previousPose?.lift ?? lift;
        const fromBase = previousPose ?? base;
        const fromRing = { x: fromBase.x, y: fromBase.y, radius: OrbitMotion.radius(fromBase, previousClearance) };
        const toRing = { x: base.x, y: base.y, radius: OrbitMotion.radius(base, clearance) };
        const after = OrbitGeometry.points(base, clearance, phase, count, rt.orbitAfter ??= []);
        const sweepStart = {}, sweepEnd = {};
        for (let i = 0; i < count; i++) {
            const device = i % buildings.length;
            const old = prior?.[i];
            if (!powered[device] && !old?.length) continue;
            const b = after[i];
            const radius = weapon.orbRadius;
            const startPhase = start + i / count;
            const reach = DISTANCE(fromRing, toRing) + Math.abs(toRing.radius - fromRing.radius)
                + Math.max(fromRing.radius, toRing.radius) * advance * 2 * Math.PI;
            const source = { ...b, factionId: state.factionId, side: base.side, sourceId: ownerId(state),
                buildingId: buildings[device].id, turret: 'orbit' };
            const touches = enemy => {
                if (enemy.hp <= 0 || !FactionRelations.opponents(state, enemy)) return;
                if (!enemy.isCore && (Math.abs(enemy.x - b.x) > reach + radius + enemy.radius ||
                    Math.abs(enemy.y - b.y) > reach + radius + enemy.radius)) return;
                const latched = old?.includes(enemy.id);
                if (!powered[device] && !latched) return;
                const [low, high] = VillageOrbitBattery.heightBand(enemy, state.elapsedMs, radius);
                const dz = lift - previousLift;
                if (Math.max(lift, previousLift) < low || Math.min(lift, previousLift) > high) return;
                const from = dz === 0 ? 0 : clamp(((dz > 0 ? low : high) - previousLift) / dz, 0, 1);
                const to = dz === 0 ? 1 : clamp(((dz > 0 ? high : low) - previousLift) / dz, 0, 1);
                if (OrbitGeometry.gap(base, enemy, weapon.range) > weapon.range ||
                    !this.arcTouches(enemy, fromRing, toRing, startPhase, advance, from, to, radius, sweepStart, sweepEnd)) return;
                return { low, high, to };
            };
            function touch(enemy, contact = touches(enemy)) {
                if (!contact) return;
                const { low, high, to } = contact;
                // A swept-only contact must not remain latched once it has passed.
                const gap = enemy.isCore ? VillageHull.distance(enemy, b) : DISTANCE(enemy, b) - enemy.radius;
                if (gap <= radius && lift >= low && lift <= high) contacts[i].push(enemy.id);
                if (old?.includes(enemy.id)) return;
                const radial = DMath.atan2(b.y - base.y, b.x - base.x);
                const before = enemy.hp;
                mechanicalHit(state, rt, enemy, source, {
                    kind: 'area', origin: base, mass: weapon.mass, speed: DMath.hypot(speed, radialVelocity), lift: 0.65,
                    impulseAngle: radial + DMath.atan2(speed, Math.max(0, speed + radialVelocity)),
                });
                if (enemy.hp >= before) return;
                CombatChallengeTracker.of(state).orbit(enemy, b);
                effect(state, 'orbit-hit', b.x, b.y, {
                    tx: enemy.x, ty: enemy.y, z: ORBIT_CLEARANCE_Z + previousLift + (lift - previousLift) * to,
                    side: base.side, durationMs: 300, buildingId: buildings[device].id,
                });
            }
            queryHostileUnits(rt, state, b.x, b.y, radius + actorRadiusLimit(state) + reach);
            visitWeaponBodies(state, rt, touch, b, touches);
            for (const village of state.villages) touch(village.base);
        }
    }
}
