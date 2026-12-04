// Patterns run beside the normal unit state machine. A boss recipe mounts pattern IDs.
export const BOSS_SHOCKWAVE_EFFECT = 'boss-shockwave';

const shockwave = Object.freeze({
    warningMs: 800,
    cooldownMs: 3000,
    radius: 165,
    canStart(host) {
        return host.grounded && host.hostileInReach(135);
    },
    canAdvance(host) {
        return host.grounded;
    },
    release(host) {
        host.shockwave({ radius: this.radius, damage: 45, impulse: 620 });
    },
});

const PATTERNS = Object.freeze({ shockwave });

export function stepBossPatterns(unit, patternIds, time, host) {
    const cooldowns = unit.bossCooldowns;
    if (cooldowns) {
        for (const id of Object.keys(cooldowns)) {
            const remaining = time.advance(cooldowns[id]);
            if (time.done(remaining)) delete cooldowns[id];
            else cooldowns[id] = remaining;
        }
        if (!Object.keys(cooldowns).length) delete unit.bossCooldowns;
    }

    const action = unit.bossAction;
    if (action) {
        const pattern = PATTERNS[action.id];
        if (!pattern.canAdvance(host, unit)) return;
        action.remaining = time.advance(action.remaining);
        action.remainingMs = time.remainingMs(action.remaining);
        if (!time.done(action.remaining)) return;
        delete unit.bossAction;
        (unit.bossCooldowns ??= {})[action.id] = time.start(pattern.cooldownMs);
        pattern.release(host, unit);
        return;
    }

    for (const id of patternIds) {
        const pattern = PATTERNS[id];
        if (unit.bossCooldowns?.[id] || !pattern.canStart(host, unit)) continue;
        unit.bossAction = {
            id,
            radius: pattern.radius,
            durationMs: pattern.warningMs,
            remaining: time.start(pattern.warningMs),
            remainingMs: pattern.warningMs,
        };
        return;
    }
}

function validRemaining(value, durationMs, time) {
    return Number.isSafeInteger(value) && value > 0 && value <= time.start(durationMs);
}

export function validBossPatterns(unit, patternIds, time) {
    const action = unit.bossAction;
    if (action !== undefined) {
        const pattern = action && patternIds.includes(action.id) && PATTERNS[action.id];
        if (!pattern || unit.hp <= 0 || action.radius !== pattern.radius ||
            action.durationMs !== pattern.warningMs ||
            !validRemaining(action.remaining, pattern.warningMs, time) ||
            action.remainingMs !== time.remainingMs(action.remaining)) return false;
    }
    const cooldowns = unit.bossCooldowns;
    if (cooldowns === undefined) return true;
    if (!cooldowns || Array.isArray(cooldowns) || typeof cooldowns !== 'object') return false;
    return Object.entries(cooldowns).every(([id, remaining]) =>
        patternIds.includes(id) && !!PATTERNS[id] && validRemaining(remaining, PATTERNS[id].cooldownMs, time),
    );
}
