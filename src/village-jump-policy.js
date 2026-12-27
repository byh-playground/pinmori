import { deterministicMath as DMath } from './simulation-sdk.js';
import { CONFIG, getBuildingPosition } from './sim.js';
import { VILLAGE_JUMP, VillageJump } from './village-jump.js';
import { headingDelta, hullDistance, hullSeparation, villageHeading } from './village-footprint.js';

const SAFETY_GAP = 55;
const SUPPORT_RADIUS = 300;
const distance = (a, b) => DMath.hypot(a.x - b.x, a.y - b.y);
const combat = u => u.hp > 0 && u.type !== 'worker';
const gun = b => b.progress >= 1 && CONFIG.buildings[b.type].weapon;
const poseAt = (base, heading, stride) => ({
    ...base, x: base.x + DMath.cos(heading) * stride, y: base.y + DMath.sin(heading) * stride, heading,
});

export function clearance(pose, view) {
    let nearest = Infinity;
    for (const enemy of view.enemies) {
        const def = CONFIG.units[enemy.type];
        if (!combat(enemy) || (!def.damage && !def.special?.damage)) continue;
        const reach = Math.max(def.range,
            (def.special?.range ?? 0) + (def.special?.blastRadius ?? 0));
        nearest = Math.min(nearest, hullDistance(pose, enemy) - reach - enemy.radius);
    }
    for (const village of view.fortifications) {
        for (const building of village.buildings) {
            const weapon = gun(building);
            if (weapon) nearest = Math.min(nearest,
                hullDistance(pose, getBuildingPosition(village.base, building)) - weapon.range);
        }
    }
    return nearest;
}

function clearLanding(v, view, landing, options) {
    if (!view.allowed(landing) || !view.sees(landing) || !options.jumpAllowed(landing)) return false;
    return !v.villages.some(other => other !== v && other.base !== v.base && other.base.hp > 0 &&
        view.sees(other.base) && hullSeparation(landing, other.base)) &&
        !view.reports.some(({ target }) => hullDistance(landing, target) <= SUPPORT_RADIUS);
}

// Both policies produce the normal human aim command; all turn, sweep, air
// motion, collision and landing behavior remain the shared village physics.
function candidate(v, view, options, heading, maxMs, accept) {
    const { base } = v;
    if (typeof options.jumpAllowed !== 'function' || base.jumpAim || !VillageJump.ready(base, v.elapsedMs))
        return null;
    const turn = Math.abs(headingDelta(villageHeading(base), heading));
    const minimum = Math.max(VILLAGE_JUMP.minChargeMs, turn * 1000 / (Math.PI * 0.8));
    const step = CONFIG.timing.simulationStepMs;
    for (let heldMs = Math.ceil(minimum / step) * step; heldMs <= maxMs; heldMs += step) {
        const stride = VillageJump.distance(base, heldMs);
        const landing = poseAt(base, heading, stride);
        const time = (heldMs + VillageJump.duration({ distance: stride })) / 1000;
        if (accept(landing, time, stride) && clearLanding(v, view, landing, options))
            return { type: 'village-jump-aim', x: landing.x, y: landing.y, releaseAfterMs: heldMs };
    }
    return null;
}

export function escapeJump(v, view, options, destination) {
    if (!options.jumpAllowed) return null;
    const initial = clearance(v.base, view);
    const range = distance(v.base, destination);
    if (initial > 0 || range <= SAFETY_GAP) return null;
    const heading = DMath.atan2(destination.y - v.base.y, destination.x - v.base.x);
    return candidate(v, view, options, heading, 850, (landing, time, stride) => {
        if (stride > range || clearance(landing, view) < SAFETY_GAP) return false;
        const shelter = (v.home && distance(landing, v.home) + SAFETY_GAP < distance(v.base, v.home)) ||
            view.allies.some(u => combat(u) && hullDistance(landing, u) <= SUPPORT_RADIUS &&
                distance(landing, u) < distance(v.base, u));
        if (!shelter) return false;
        // Favor walking by giving it an unobstructed, boosted estimate.
        const walk = poseAt(v.base, heading, Math.min(range, CONFIG.villageSpeed * 3 * time));
        return clearance(walk, view) < 0;
    });
}

export function finishJump(v, view, options, target) {
    if (!options.jumpAllowed || !options.finishShotClear) return null;
    const foe = view.cores.find(contact => contact.target === target)?.village;
    const goal = foe?.base.target;
    if (!goal || foe.order.type !== 'move' || !target.moving || target.jump || target.recoil ||
        target.lastHitFaction !== v.factionId || target.rebuildUntilMs > v.elapsedMs ||
        target.hp > target.maxHp * 0.15) return null;
    const awayX = target.x - v.base.x, awayY = target.y - v.base.y;
    const moveX = goal.x - target.x, moveY = goal.y - target.y;
    const goalDistance = distance(target, goal);
    if (goalDistance <= SAFETY_GAP ||
        awayX * moveX + awayY * moveY < distance(v.base, target) * goalDistance * 0.5) return null;
    const finishers = v.buildings.filter(b => {
        const weapon = gun(b);
        return weapon && (weapon.kind === 'diode' || weapon.kind === 'coil') &&
            v.resources.energy >= weapon.energy && weapon.damage >= target.hp &&
            hullDistance(target, getBuildingPosition(v.base, b)) > weapon.range;
    });
    if (!finishers.length) return null;
    return candidate(v, view, options, DMath.atan2(awayY, awayX), 950, (landing, time) => {
        if (clearance(landing, view) < SAFETY_GAP ||
            view.enemies.some(u => combat(u) && hullDistance(landing, u) <= SUPPORT_RADIUS) ||
            !view.allies.some(u => combat(u) && hullDistance(landing, u) <= SUPPORT_RADIUS)) return false;
        const stride = Math.min(goalDistance, CONFIG.villageSpeed * 2 * time);
        const expected = { ...target, x: target.x + moveX * stride / goalDistance,
            y: target.y + moveY * stride / goalDistance };
        if (hullSeparation(landing, target) || hullSeparation(landing, expected)) return false;
        return finishers.some(b => {
            const origin = getBuildingPosition(landing, b);
            const range = CONFIG.buildings[b.type].weapon.range - SAFETY_GAP;
            return options.finishShotClear(origin, expected, range);
        });
    });
}
