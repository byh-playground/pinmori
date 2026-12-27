import { deterministicMath as DMath } from './simulation-sdk.js';
import { CONFIG, getBuildingPosition } from './sim.js';
import { VILLAGE_JUMP, VillageJump } from './village-jump.js';
import { VillageFrame, VillageHull } from './village-footprint.js';

const SAFETY_GAP = 55;
const SUPPORT_RADIUS = 300;

export class VillageJumpPolicy {
    static #distance(a, b) { return DMath.hypot(a.x - b.x, a.y - b.y); }

    static #isCombatant(u) { return u.hp > 0 && u.type !== 'worker'; }

    static #weapon(b) { return b.progress >= 1 && CONFIG.buildings[b.type].weapon; }

    static #poseAt(base, heading, stride) {
        return {
            ...base, x: base.x + DMath.cos(heading) * stride, y: base.y + DMath.sin(heading) * stride, heading,
        };
    }

    static clearance(pose, view) {
        let nearest = Infinity;
        for (const enemy of view.enemies) {
            const def = CONFIG.units[enemy.type];
            if (!VillageJumpPolicy.#isCombatant(enemy) || (!def.damage && !def.special?.damage)) continue;
            const reach = Math.max(def.range,
                (def.special?.range ?? 0) + (def.special?.blastRadius ?? 0));
            nearest = Math.min(nearest, VillageHull.distance(pose, enemy) - reach - enemy.radius);
        }
        for (const village of view.fortifications) {
            for (const building of village.buildings) {
                const weapon = VillageJumpPolicy.#weapon(building);
                if (weapon) nearest = Math.min(nearest,
                    VillageHull.distance(pose, getBuildingPosition(village.base, building)) - weapon.range);
            }
        }
        return nearest;
    }

    static #isClearLanding(v, view, landing, options) {
        if (!view.allowed(landing) || !view.sees(landing) || !options.jumpAllowed(landing)) return false;
        return !v.villages.some(other => other !== v && other.base !== v.base && other.base.hp > 0 &&
            view.sees(other.base) && VillageHull.separation(landing, other.base)) &&
            !view.reports.some(({ target }) => VillageHull.distance(landing, target) <= SUPPORT_RADIUS);
    }

    // Both policies produce the normal human aim command; all turn, sweep, air
    // motion, collision and landing behavior remain the shared village physics.
    static #candidate(v, view, options, heading, maxMs, accept) {
        const { base } = v;
        if (typeof options.jumpAllowed !== 'function' || base.jumpAim || !VillageJump.ready(base, v.elapsedMs))
            return null;
        const turn = Math.abs(VillageFrame.headingDelta(VillageFrame.heading(base), heading));
        const minimum = Math.max(VILLAGE_JUMP.minChargeMs, turn * 1000 / (Math.PI * 0.8));
        const step = CONFIG.timing.simulationStepMs;
        for (let heldMs = Math.ceil(minimum / step) * step; heldMs <= maxMs; heldMs += step) {
            const stride = VillageJump.distance(base, heldMs);
            const landing = VillageJumpPolicy.#poseAt(base, heading, stride);
            const time = (heldMs + VillageJump.duration({ distance: stride })) / 1000;
            if (accept(landing, time, stride) && VillageJumpPolicy.#isClearLanding(v, view, landing, options))
                return { type: 'village-jump-aim', x: landing.x, y: landing.y, releaseAfterMs: heldMs };
        }
        return null;
    }

    static escape(v, view, options, destination) {
        if (!options.jumpAllowed) return null;
        const initial = VillageJumpPolicy.clearance(v.base, view);
        const range = VillageJumpPolicy.#distance(v.base, destination);
        if (initial > 0 || range <= SAFETY_GAP) return null;
        const heading = DMath.atan2(destination.y - v.base.y, destination.x - v.base.x);
        return VillageJumpPolicy.#candidate(v, view, options, heading, 850, (landing, time, stride) => {
            if (stride > range || VillageJumpPolicy.clearance(landing, view) < SAFETY_GAP) return false;
            const shelter = (v.home && VillageJumpPolicy.#distance(landing, v.home) + SAFETY_GAP < VillageJumpPolicy.#distance(v.base, v.home)) ||
                view.allies.some(u => VillageJumpPolicy.#isCombatant(u) && VillageHull.distance(landing, u) <= SUPPORT_RADIUS &&
                    VillageJumpPolicy.#distance(landing, u) < VillageJumpPolicy.#distance(v.base, u));
            if (!shelter) return false;
            // Favor walking by giving it an unobstructed, boosted estimate.
            const walk = VillageJumpPolicy.#poseAt(v.base, heading, Math.min(range, CONFIG.villageSpeed * 3 * time));
            return VillageJumpPolicy.clearance(walk, view) < 0;
        });
    }

    static finish(v, view, options, target) {
        if (!options.jumpAllowed || !options.finishShotClear) return null;
        const foe = view.cores.find(contact => contact.target === target)?.village;
        const goal = foe?.base.target;
        if (!goal || foe.order.type !== 'move' || !target.moving || target.jump || target.recoil ||
            target.lastHitFaction !== v.factionId || target.rebuildUntilMs > v.elapsedMs ||
            target.hp > target.maxHp * 0.15) return null;
        const awayX = target.x - v.base.x, awayY = target.y - v.base.y;
        const moveX = goal.x - target.x, moveY = goal.y - target.y;
        const goalDistance = VillageJumpPolicy.#distance(target, goal);
        if (goalDistance <= SAFETY_GAP ||
            awayX * moveX + awayY * moveY < VillageJumpPolicy.#distance(v.base, target) * goalDistance * 0.5) return null;
        const finishers = v.buildings.filter(b => {
            const weapon = VillageJumpPolicy.#weapon(b);
            return weapon && (weapon.kind === 'diode' || weapon.kind === 'coil') &&
                v.resources.energy >= weapon.energy && weapon.damage >= target.hp &&
                VillageHull.distance(target, getBuildingPosition(v.base, b)) > weapon.range;
        });
        if (!finishers.length) return null;
        return VillageJumpPolicy.#candidate(v, view, options, DMath.atan2(awayY, awayX), 950, (landing, time) => {
            if (VillageJumpPolicy.clearance(landing, view) < SAFETY_GAP ||
                view.enemies.some(u => VillageJumpPolicy.#isCombatant(u) && VillageHull.distance(landing, u) <= SUPPORT_RADIUS) ||
                !view.allies.some(u => VillageJumpPolicy.#isCombatant(u) && VillageHull.distance(landing, u) <= SUPPORT_RADIUS)) return false;
            const stride = Math.min(goalDistance, CONFIG.villageSpeed * 2 * time);
            const expected = { ...target, x: target.x + moveX * stride / goalDistance,
                y: target.y + moveY * stride / goalDistance };
            if (VillageHull.separation(landing, target) || VillageHull.separation(landing, expected)) return false;
            return finishers.some(b => {
                const origin = getBuildingPosition(landing, b);
                const range = CONFIG.buildings[b.type].weapon.range - SAFETY_GAP;
                return options.finishShotClear(origin, expected, range);
            });
        });
    }
}
