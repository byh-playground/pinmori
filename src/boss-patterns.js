import { GIANTS } from './giants.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
// Pattern state advances independently of a unit's native attack state.
export const BOSS_PATTERN_EFFECT = 'boss-pattern-impact';

const PATTERNS = Object.freeze({
    ...Object.fromEntries(Object.values(GIANTS).map(({ pattern }) => [pattern.id, pattern])),
    shockwave: Object.freeze({
        shape: 'burst', radius: 165, range: 135, warningMs: 800, cooldownMs: 3000,
        damage: 45, impulse: 620,
    }),
    sweep: Object.freeze({
        shape: 'fan', radius: 182, halfAngle: Math.PI / 3, range: 135, warningMs: 750,
        cooldownMs: 3300, damage: 42, impulse: 620,
    }),
    line: Object.freeze({
        shape: 'line', radius: 250, width: 28, range: 210, warningMs: 950,
        cooldownMs: 3900, damage: 38, impulse: 540,
    }),
    bombard: Object.freeze({
        shape: 'mark', radius: 95, range: 245, warningMs: 1100, cooldownMs: 4300,
        damage: 46, impulse: 570,
    }),
});

export function bossPatternSpec(id) {
    return Object.hasOwn(PATTERNS, id) ? PATTERNS[id] : null;
}

export function bossPatternGeometry(unit, action) {
    const { id } = action;
    const pattern = bossPatternSpec(id);
    if (!pattern) return null;
    const { shape, radius, width, halfAngle } = pattern;
    const { x, y } = shape === 'burst' ? unit : action;
    return { id, shape, x, y, radius, angle: action.angle ?? 0, width, halfAngle };
}

function startAction(unit, id, pattern, target, time) {
    const action = {
        id,
        radius: pattern.radius,
        durationMs: pattern.warningMs,
        remaining: time.start(pattern.warningMs),
        remainingMs: pattern.warningMs,
    };
    if (pattern.shape === 'mark') return { ...action, x: target.x, y: target.y };
    if (pattern.shape === 'fan' || pattern.shape === 'line') {
        const dx = target.x - unit.x;
        const dy = target.y - unit.y;
        const facing = unit.dir ?? 0;
        const angle = dx || dy ? DMath.atan2(dy, dx) : DMath.atan2(DMath.sin(facing), DMath.cos(facing));
        return { ...action, x: unit.x, y: unit.y, angle };
    }
    return action;
}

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

    if (!host.grounded) return;
    const action = unit.bossAction;
    if (action) {
        const pattern = bossPatternSpec(action.id);
        action.remaining = time.advance(action.remaining);
        action.remainingMs = time.remainingMs(action.remaining);
        if (!time.done(action.remaining)) return;
        delete unit.bossAction;
        (unit.bossCooldowns ??= {})[action.id] = time.start(pattern.cooldownMs);
        host.strike({ ...pattern, ...bossPatternGeometry(unit, action) });
        return;
    }

    for (const id of patternIds) {
        if (unit.bossCooldowns?.[id]) continue;
        const pattern = bossPatternSpec(id);
        const target = host.targetInReach(pattern.range);
        if (!target) continue;
        unit.bossAction = startAction(unit, id, pattern, target, time);
        return;
    }
}

function validRemaining(value, durationMs, time) {
    return Number.isSafeInteger(value) && value > 0 && value <= time.start(durationMs);
}

export function validBossPatterns(unit, patternIds, time, maxX = 40000, maxY = 40000) {
    // A 0.21.0 save may carry an old radial action or cooldown on any boss.
    const known = id => (id === 'shockwave' || patternIds.includes(id)) && bossPatternSpec(id);
    const action = unit.bossAction;
    if (action !== undefined) {
        const pattern = action && known(action.id);
        if (!pattern || unit.hp <= 0 || action.radius !== pattern.radius ||
            action.durationMs !== pattern.warningMs ||
            !validRemaining(action.remaining, pattern.warningMs, time) ||
            action.remainingMs !== time.remainingMs(action.remaining)) return false;
        if (pattern.shape !== 'burst' &&
            (!Number.isFinite(action.x) || action.x < 0 || action.x > maxX ||
                !Number.isFinite(action.y) || action.y < 0 || action.y > maxY)) return false;
        if ((pattern.shape === 'fan' || pattern.shape === 'line') &&
            (!Number.isFinite(action.angle) || Math.abs(action.angle) > Math.PI)) return false;
    }
    const cooldowns = unit.bossCooldowns;
    if (cooldowns === undefined) return true;
    if (!cooldowns || Array.isArray(cooldowns) || typeof cooldowns !== 'object') return false;
    return Object.entries(cooldowns).every(([id, remaining]) => {
        const pattern = known(id);
        return pattern && validRemaining(remaining, pattern.cooldownMs, time);
    });
}
