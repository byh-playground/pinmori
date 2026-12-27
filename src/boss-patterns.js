import { GIANTS } from './giants.js';
import { deterministicMath as DMath } from './simulation-sdk.js';

export const BOSS_PATTERN_EFFECT = 'boss-pattern-impact';
export const OPENING_MS = 2400;
const patterns = new Map(Object.values(GIANTS).map(({ pattern }) => [pattern.id, pattern]));
export class BossPattern {
    static spec(id) {
        return patterns.get(id);
    }
    static #duration(p) {
        return p.warningMs + (p.activeMs ?? 0) + (p.recoveryMs ?? 0);
    }
    static geometry(unit, action) {
        const p = BossPattern.spec(action.id);
        if (!p) return null;
        const origin = p.shape === 'burst' ? unit : action;
        return { ...p, x: origin.x, y: origin.y, angle: action.angle ?? 0 };
    }
    static begin(unit, p, target, time) {
        const dx = target.x - unit.x,
            dy = target.y - unit.y;
        const angle = dx || dy ? DMath.atan2(dy, dx) : (unit.dir ?? 0);
        const durationMs = BossPattern.#duration(p);
        const action = {
            id: p.id,
            radius: p.radius,
            durationMs,
            remaining: time.start(durationMs),
            remainingMs: durationMs,
            x: p.shape === 'mark' ? target.x : unit.x,
            y: p.shape === 'mark' ? target.y : unit.y,
            angle,
            reach: Math.min(p.range, DMath.hypot(dx, dy)),
        };
        if (p.activeMs) action.hitIds = [];
        return action;
    }
    static #validRemaining(value, durationMs, time) {
        return Number.isSafeInteger(value) && value > 0 && value <= time.start(durationMs);
    }
    static valid(unit, patternIds, time, maxX = 40000, maxY = 40000) {
        const id = patternIds[0],
            p = BossPattern.spec(id);
        const a = unit.bossAction,
            cds = unit.bossCooldowns;
        if (!p || unit.special || unit.fuseQueued || unit.fuseEntryLeap) return false;
        if (
            cds !== undefined &&
            (!cds ||
                typeof cds !== 'object' ||
                Array.isArray(cds) ||
                Object.keys(cds).length !== 1 ||
                !BossPattern.#validRemaining(cds[id], p.cooldownMs, time))
        )
            return false;
        if (
            unit.exposedMs !== undefined &&
            (!cds || unit.exposedMs <= 0 || unit.exposedMs > OPENING_MS || unit.exposedMs % time.stepMs !== 0)
        )
            return false;
        if (a === undefined) return true;
        if (
            !a ||
            cds ||
            a.id !== id ||
            unit.hp <= 0 ||
            a.radius !== p.radius ||
            a.durationMs !== BossPattern.#duration(p) ||
            !BossPattern.#validRemaining(a.remaining, a.durationMs, time) ||
            a.remainingMs !== time.remainingMs(a.remaining) ||
            !Number.isFinite(a.x) ||
            a.x < 0 ||
            a.x > maxX ||
            !Number.isFinite(a.y) ||
            a.y < 0 ||
            a.y > maxY ||
            !Number.isFinite(a.angle) ||
            Math.abs(a.angle) > Math.PI ||
            !Number.isFinite(a.reach) ||
            a.reach < 0 ||
            a.reach > p.range ||
            (a.hopping !== undefined && (!p.hop || a.hopping !== true))
        )
            return false;
        if (!p.activeMs) return a.hitIds === undefined;
        return (
            Array.isArray(a.hitIds) &&
            a.hitIds.every((n) => Number.isSafeInteger(n) && n >= 0) &&
            new Set(a.hitIds).size === a.hitIds.length
        );
    }
}

// The serialized action, exposure and cooldown stay on the unit DTO. A rollback/restored
// unit gets a new driver; no live instance or cache token is serialized.
export class BossActionCycle {
    static #byUnit = new WeakMap();
    #unit;
    constructor(unit) {
        this.#unit = unit;
    }
    static of(unit) {
        let cycle = BossActionCycle.#byUnit.get(unit);
        if (!cycle) {
            cycle = new BossActionCycle(unit);
            BossActionCycle.#byUnit.set(unit, cycle);
        }
        return cycle;
    }
    cancel() {
        delete this.#unit.bossAction;
    }
    recordHit(id) {
        this.#unit.bossAction.hitIds.push(id);
    }
    step(patternIds, time, host) {
        const unit = this.#unit;
        const id = patternIds[0],
            p = BossPattern.spec(id);
        const action = unit.bossAction;
        if (unit.exposedMs) {
            unit.exposedMs -= time.stepMs;
            if (unit.exposedMs <= 0) delete unit.exposedMs;
            else return;
        }
        if (unit.bossCooldowns) {
            const remaining = time.advance(unit.bossCooldowns[id]);
            if (!time.done(remaining)) {
                unit.bossCooldowns[id] = remaining;
                return;
            }
            delete unit.bossCooldowns;
        }
        if (!action) {
            if (!host.grounded) return;
            const target = host.targetInReach(p.range);
            if (target) unit.bossAction = BossPattern.begin(unit, p, target, time);
            return;
        }
        // An interrupted swing cannot deal phantom damage from a floating weapon.
        // The spring is the only attack that waits for its own touchdown.
        if (!host.grounded && !action.hopping) {
            this.cancel();
            unit.bossCooldowns = { [id]: time.start(p.cooldownMs) };
            return;
        }
        const previous = action.durationMs - action.remainingMs;
        const remaining = time.advance(action.remaining);
        if (time.done(remaining) && !host.grounded) return;
        action.remaining = remaining;
        action.remainingMs = time.remainingMs(remaining);
        const elapsed = action.durationMs - action.remainingMs;
        if (p.hop && !action.hopping && action.remainingMs <= 600) {
            action.hopping = true;
            host.hop(p.hop);
        }
        if (p.activeMs && elapsed > p.warningMs && previous < p.warningMs + p.activeMs)
            host.sweep(p, action, previous, elapsed);
        if (!time.done(remaining)) return;
        this.cancel();
        unit.bossCooldowns = { [id]: time.start(p.cooldownMs) };
        const hit = host.strike(BossPattern.geometry(unit, action));
        if (!(action.hitIds?.length || hit)) unit.exposedMs = OPENING_MS;
    }
}
