import { CombatVitals, StrikePhysics } from './combat-vitals.js';
import { UnitDefinition } from './unit-definition.js';
import { CONFIG, TIME, FP } from './expedition-config.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { FactionRelations } from './content.js';
import { CampaignBoards } from './board-runtime.js';
import { UnitImpactModel } from './unit-impact.js';
import { VillageHull } from './village-footprint.js';

// Handles are transient. All authoritative fields still live in the replayable unit snapshot.
class UnitSpecialAttack {
    #unit; #port;
    constructor(unit, port) { this.#unit = unit; this.#port = port; }
    clearTravel() { delete this.#unit.special; delete this.#unit.fuseQueued; delete this.#unit.fuseEntryLeap; }
    defeated(contactType) {
        const unit = this.#unit;
        if (unit.special?.kind === 'fuse') return;
        delete unit.special;
        if (!unit.boss && CONFIG.units[contactType]?.special?.kind === 'fuse') this.queueFuse();
    }
    queueFuse() { this.#unit.fuseQueued = true; }
    resumeRam() { this.startRam(); delete this.#unit.special.lastX; delete this.#unit.special.lastY; }
    #phase(phase, durationMs) {
        const unit = this.#unit;
        const attack = unit.special;
        attack.phase = phase;
        attack.durationMs = durationMs;
        attack.remaining = TIME.start(durationMs);
        attack.remainingMs = durationMs;
    }
    #runEnd(state, rt, angle, distance) {
        const unit = this.#unit;
        const { x, y, radius } = unit;
        const dx = DMath.cos(angle) * distance, dy = DMath.sin(angle) * distance;
        const hit = rt.motion.contact;
        let end = rt.surface.cast(x, y, dx, dy, radius, null, hit) ? this.#port.clamp(hit.t, 0, 1) : 1;
        // The warning ends at the first contact along the launch direction. The
        // solver will resolve the rebound or tangent motion once it reaches it.
        for (const { base } of state.villages) {
            const clearance = Math.min(VillageHull.distance(base, unit), radius) - 1 / FP;
            if (clearance < 0 || VillageHull.segmentDistance(base, x, y, x + dx * end, y + dy * end) >= clearance)
                continue;
            let low = 0, high = end;
            while ((high - low) * distance > 1 / FP) {
                const middle = (low + high) / 2;
                if (VillageHull.segmentDistance(base, x, y, x + dx * middle, y + dy * middle) < clearance)
                    high = middle;
                else
                    low = middle;
            }
            end = low;
        }
        return { x: x + dx * end, y: y + dy * end };
    }
    #lane(state, rt, profile) {
        const unit = this.#unit;
        const attack = unit.special;
        const end = this.#runEnd(state, rt, attack.angle, profile.distance);
        attack.originX = unit.x;
        attack.originY = unit.y;
        attack.targetX = end.x;
        attack.targetY = end.y;
    }
    startRam() {
        const unit = this.#unit;
        const attack = unit.special;
        const speed = UnitDefinition.chargeSpeed();
        const mass = StrikePhysics.mass(unit);
        this.#port.unitImpact.body(unit).applyImpulse({
            x: mass * (DMath.cos(attack.angle) * speed - (unit.impact?.vxFP ?? 0) / FP),
            y: mass * (DMath.sin(attack.angle) * speed - (unit.impact?.vyFP ?? 0) / FP),
        }, speed);
        attack.motorStarted = true;
        unit.action = 'attack';
    }
    #leap(state, rt, profile, target) {
        const unit = this.#unit;
        const distance = target.isCore ? VillageHull.distance(target, unit) : this.#port.DISTANCE(unit, target);
        const point = target.isCore ? VillageHull.exterior(target, unit) : target;
        const direction = DMath.atan2(point.y - unit.y, point.x - unit.x);
        // Aim beside the current target, not through its body; reserve a full
        // radius along terrain/hulls before handing the launch to unit physics.
        const clearance = unit.radius + (target.isCore ? 0 : target.radius);
        const reach = Math.min(profile.leap.maxDistance, distance - clearance);
        if (reach <= 0 || distance - clearance > profile.leap.maxDistance ||
            !this.#port.canStrike(rt, unit, target, Infinity)) return false;
        const end = this.#runEnd(state, rt, direction, reach);
        if (!this.#port.unitImpact.body(unit).launchArc(end.x - unit.x, end.y - unit.y)) return false;
        unit.dir = direction;
        unit.fuseEntryLeap = true;
        return true;
    }
    #begin(state, rt, profile, target) {
        const unit = this.#unit;
        const angle = target ? DMath.atan2(target.y - unit.y, target.x - unit.x) : unit.dir;
        let targetX = target?.x ?? unit.x;
        let targetY = target?.y ?? unit.y;
        if (profile.kind === 'charger') {
            const end = this.#runEnd(state, rt, angle, profile.distance);
            targetX = end.x;
            targetY = end.y;
            if (DMath.hypot(targetX - unit.x, targetY - unit.y) < 1) return false;
        }
        const tellMs = unit.fuseEntryLeap ? profile.leap.tellMs
            : unit.fuseQueued ? profile.chainTellMs : profile.tellMs;
        unit.special = {
            kind: profile.kind,
            originX: unit.x,
            originY: unit.y,
            targetX,
            targetY,
            angle,
            width: profile.width ?? 0,
            radius: profile.blastRadius ?? 0,
        };
        if (profile.kind === 'piercer') {
            rt.surface.advance(
                unit.x,
                unit.y,
                unit.x + DMath.cos(angle) * profile.range,
                unit.y + DMath.sin(angle) * profile.range,
                0,
                null,
                false,
                rt.motion,
            );
            unit.special.targetX = rt.motion.x;
            unit.special.targetY = rt.motion.y;
        }
        delete unit.fuseQueued;
        delete unit.fuseEntryLeap;
        unit.dir = angle;
        this.#phase('warning', tellMs);
        return true;
    }
    #detonate(state, rt, profile) {
        const unit = this.#unit;
        // 자발적인 자폭은 비치명적인 마지막 피해만으로 처치 보상을 만들지 않는다.
        if (unit.hp > 0) delete unit.lastHitFaction;
        CombatVitals.for(unit).defeat();
        delete unit.special;
        const multiplier = CampaignBoards.isOpen(state) || (unit.villageId != null && this.#port.playerOwned(this.#port.villageOf(state, unit))) ? this.#port.unitDamageMultiplier(unit) : 1;
        this.#port.blastAt(state, rt, { x: unit.x, y: unit.y, z: unit.z ?? 0 },
            { ...profile, damage: profile.damage * multiplier }, unit, unit.id);
        // The body is consumed by its own blast at this exact position and height.
        const start = rt.fuseFlightStarts.get(unit.id);
        if (start) {
            this.#port.presentationTimelines.record(state, 'unit', { ...unit }, start,
                state.elapsedMs - TIME.stepMs, state.elapsedMs);
            rt.landings.delete(unit.id);
        }
        // Keep the consumed body's altitude for this tick's defeat effects.
        this.#port.unitImpact.body(unit).clear();
    }
    #pierce(state, rt, profile, targetX, targetY) {
        const unit = this.#unit;
        const pad = profile.width / 2 + this.#port.actorRadiusLimit(state);
        rt.spatial.queryRect(
            Math.min(unit.x, targetX) - pad,
            Math.min(unit.y, targetY) - pad,
            Math.max(unit.x, targetX) + pad,
            Math.max(unit.y, targetY) + pad,
            rt.nearby,
            -1,
        );
        const targets = [];
        const touches = t => FactionRelations.opponents(unit, t) && t.hp > 0 &&
            this.#port.distanceToAttackSegment(t, unit.x, unit.y, targetX, targetY) <= profile.width / 2 &&
            rt.field.segmentClear(unit.x, unit.y, t.x, t.y, 0, null, true, 0);
        this.#port.visitWeaponBodies(state, rt, (t, hit = touches(t)) => {
            if (hit) targets.push(t);
        }, unit, touches);
        for (const village of state.villages) if (touches(village.base)) targets.push(village.base);
        targets.sort((a, b) => this.#port.DISTANCE(a, unit) - this.#port.DISTANCE(b, unit) || a.id - b.id);
        for (const t of targets.slice(0, profile.penetrations))
            this.#port.damage(
                state,
                t,
                profile.damage * this.#port.unitDamageMultiplier(unit),
                unit,
                { kind: 'pierce' },
            );
        this.#port.recoilUnit(unit, profile.damage, 'pierce');
        this.#port.effect(state, 'pierce', unit.x, unit.y, {
            sourceId: unit.id,
            side: unit.side,
            tx: targetX,
            ty: targetY,
            width: profile.width,
            durationMs: 200,
        });
        this.#phase('recover', profile.recoverMs);
    }
    #release(state, rt, profile) {
        const unit = this.#unit;
        const attack = unit.special;
        if (profile.kind === 'fuse') return this.#detonate(state, rt, profile);
        if (profile.kind === 'charger') {
            this.#lane(state, rt, profile);
            if (DMath.hypot(attack.targetX - unit.x, attack.targetY - unit.y) < 1) {
                this.#phase('recover', profile.recoverMs);
                return;
            }
        }
        const { angle, targetX, targetY } = attack;
        unit.specialCooldown = TIME.start(profile.cooldownMs);
        this.#port.attackEffect(state, 'special-launch', profile.kind, unit.id, unit.x, unit.y, {
            z: unit.z ?? 0,
            side: unit.side,
            tx: targetX,
            ty: targetY,
            dir: angle,
            radius: profile.blastRadius ?? profile.width / 2,
            durationMs: 260,
        });
        if (profile.kind === 'piercer') return this.#pierce(state, rt, profile, targetX, targetY);
        if (profile.kind === 'charger') {
            attack.hitIds = [];
            this.#phase('charge', profile.chargeMs);
            this.startRam();
            return;
        }
        const target = { id: null, x: targetX, y: targetY };
        this.#port.recoilUnit(unit, profile.damage, 'area');
        this.#port.boardShots.for(state).launch(
            unit,
            target,
            profile.damage * this.#port.unitDamageMultiplier(unit),
            { speed: 0, radius: profile.shellRadius, durationMs: profile.flightMs },
            {
                special: 'artillery',
                sourceId: unit.id,
                originX: unit.x,
                originY: unit.y,
                blastRadius: profile.blastRadius,
                flightRemaining: TIME.start(profile.flightMs),
            },
        );
        this.#phase('recover', profile.recoverMs);
    }
    advance(state, rt) {
        const unit = this.#unit;
        if (unit.boss) return;
        if (unit.specialCooldown) unit.specialCooldown = TIME.advance(unit.specialCooldown);
        const attack = unit.special;
        if (!attack || (unit.hp <= 0 && attack.kind !== 'fuse')) return;
        const profile = CONFIG.units[unit.type].special;
        if (attack.kind === 'fuse') {
            // The attached fuse follows the body when an earlier blast shoves it.
            attack.originX = attack.targetX = unit.x;
            attack.originY = attack.targetY = unit.y;
        }
        if (attack.phase === 'warning' && attack.kind === 'charger' &&
            (attack.originX !== unit.x || attack.originY !== unit.y)) this.#lane(state, rt, profile);
        const landingCharge = attack.phase === 'charge' && rt.landedThisTick.has(unit.id);
        if ((unit.hitStopMs > 0 || UnitImpactModel.isAirborne(unit) || landingCharge) && attack.kind !== 'fuse') {
            return;
        }
        attack.remaining = TIME.advance(attack.remaining);
        attack.remainingMs = TIME.remainingMs(attack.remaining);
        if (!TIME.done(attack.remaining)) return;
        if (attack.phase === 'warning') {
            this.#release(state, rt, profile);
        } else if (attack.phase === 'charge') {
            delete attack.hitIds;
            delete attack.motorStarted;
            this.#phase('recover', profile.recoverMs);
            this.#port.unitImpact.body(unit).capGroundVelocity();
        } else {
            delete unit.special;
        }
    }
    ignite(state, rt) {
        const unit = this.#unit;
        // A voluntary leap only lights its fuse on physical touchdown, even
        // if it lost its target or absorbed a shove or a chain hit in flight.
        if (!unit.boss && (unit.fuseEntryLeap ? !UnitImpactModel.isAirborne(unit) : unit.fuseQueued))
            this.#begin(state, rt, CONFIG.units[unit.type].special, null);
    }
    acquire(state, rt) {
        const unit = this.#unit;
        const profile = CONFIG.units[unit.type].special;
        if (unit.boss || !profile || unit.hp <= 0 || unit.special || unit.specialCooldown || this.#port.staggered(unit) || UnitImpactModel.isAirborne(unit) || unit.hitStopMs > 0 ||
            (unit.villageId != null && !TIME.done(this.#port.villageOf(state, unit).recallRemaining)))
            return;
        const target = this.#port.combatTarget(state, rt, unit);
        const fuse = profile.kind === 'fuse';
        const reach = profile.range;
        if (!target || !FactionRelations.opponents(unit, target) || (fuse && !target.isCore && !this.#port.sharesBodyHeight(unit, target)) ||
            (profile.minRange && this.#port.DISTANCE(unit, target) < profile.minRange)) return;
        if (this.#port.canStrike(rt, unit, target, reach)) this.#begin(state, rt, profile, fuse ? null : target);
        else if (profile.leap) this.#leap(state, rt, profile, target);
    }
}
export class UnitSpecialAttacks {
    #byUnit = new WeakMap(); #port;
    constructor(port) { this.#port = port; }
    for(unit) {
        let owner = this.#byUnit.get(unit);
        if (!owner) { owner = new UnitSpecialAttack(unit, this.#port); this.#byUnit.set(unit, owner); }
        return owner;
    }
    static leapScanReach(unit, profile, maxRadius) {
        return profile?.leap ? profile.leap.maxDistance + unit.radius + maxRadius : 0;
    }
    advance(state, rt) {
        // The three separate passes preserve simultaneous eligibility, fuse chaining and target ordering.
        for (const unit of state.units) this.for(unit).advance(state, rt);
        for (const unit of state.units) this.for(unit).ignite(state, rt);
        for (const unit of rt.live) this.for(unit).acquire(state, rt);
    }
}
