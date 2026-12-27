import { CONFIG, TIME } from './expedition-config.js';
import { GIANTS } from './giants.js';
import { UnitGrowth } from './unit-growth.js';
import { CombatChallengeTracker } from './challenge-combat.js';

// Runtime behavior attaches to the canonical body while save, replay and wire snapshots
// remain plain data. Articulated contact views can project part-specific HP bounds.
export class CombatVitals {
    static #owners = new WeakMap();
    #body;
    constructor(body) { this.#body = body; }
    static for(target) {
        const body = target.ownerUnit ?? target;
        let owner = CombatVitals.#owners.get(body);
        if (!owner) {
            owner = new CombatVitals(body);
            CombatVitals.#owners.set(body, owner);
        }
        return owner;
    }
    restoreFromDefeat() {
        this.#body.hp = this.#body.maxHp;
        this.#body.hitMs = 0;
    }
    defeat() { this.#body.hp = 0; }
    initializeFull(maximum) { this.#body.hp = this.#body.maxHp = maximum; }
    expand(gain) { this.#body.maxHp += gain; this.#body.hp += gain; }
    restoreRatio(ratio) { this.#body.hp = this.#body.maxHp * Math.max(0, Math.min(1, ratio)); }
    heal(contact, amount) { this.#body.hp = Math.min(contact.maxHp, contact.hp + amount); }
    hitStop() {
        const body = this.#body;
        if (body.isCore || !Object.hasOwn(CONFIG.units, body.type) || body.hitStopCooldownMs > 0) return;
        body.hitStopMs = CONFIG.impact.hitStopMs;
        body.hitStopCooldownMs = CONFIG.impact.hitStopCooldownMs;
    }
    advanceImpact(dt) { this.#body.hitMs = Math.max(0, this.#body.hitMs - dt); }
    advanceStop(dt) { this.#body.hitStopMs = Math.max(0, this.#body.hitStopMs - dt); }
    advanceRecovery(dt) {
        const body = this.#body;
        if (body.hitStopCooldownMs > 0) body.hitStopCooldownMs = Math.max(0, body.hitStopCooldownMs - dt);
        if (body.slowRemaining) body.slowRemaining = TIME.advance(body.slowRemaining);
    }
    slow(contact, duration) { this.#body.slowRemaining = Math.max(contact.slowRemaining ?? 0, TIME.start(duration)); }
    takeHit(state, target, source, contact, amount, specials) {
        const body = this.#body;
        body.hp -= amount;
        CombatChallengeTracker.of(state).damage(body, source, contact, amount);
        body.lastHitFaction = source?.factionId ?? source?.side ?? 0;
        if (body.hp <= 0) specials.for(body).defeated(target.type);
        if (target === state.base) state.base.hitMs = 150;
        else body.hitMs = 120;
    }
}

export class StrikePhysics {
    static mass(unit) {
        const mass = unit?.boss ? GIANTS[unit.giant].mass : CONFIG.units[unit?.type]?.mass ?? 1;
        return mass * UnitGrowth.size(UnitGrowth.levelOf(unit ?? {})) ** 2;
    }

    static strength(amount) {
        const config = CONFIG.impact;
        return Math.min(config.maxStrength, Math.sqrt(Math.max(0, amount) / config.referenceDamage));
    }

    static collisionImpulse(mass, speed, targetMass, strength) {
        // Same reduced-mass impulse equation as Rally Frontier KnockbackRules.
        return (1 + CONFIG.impact.restitution) * speed * mass * targetMass / (mass + targetMass) * strength;
    }

    static damage(impulse) {
        return 480 * impulse / (3000 + impulse);
    }
}
