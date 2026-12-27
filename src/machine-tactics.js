import { deterministicMath as DMath } from './simulation-sdk.js';
import { MachineMount } from './machine-slots.js';
import { MACHINE_BUILDINGS } from './machines.js';
import { horizontal, vertical } from './machine-mounts.js';
import { VillageHull, VillageFrame } from './village-footprint.js';

export class MachineApproach {
    static #mounted(v, slot) {
        return v.buildings.find((b) => b.progress >= 1 && MachineMount.slot(b.type) === slot)?.type;
    }
    static #distance(a, b) {
        return DMath.hypot(a.x - b.x, a.y - b.y);
    }
    static #reach(type) {
        return MACHINE_BUILDINGS[type].machine.reach;
    }
    // Aim for the working part of a weapon. A sweep's search radius includes
    // sideways reach, which is not usable straight ahead of a moving village.
    static workingGap(type, base) {
        switch (type) {
            case 'ram':
                return 0;
            case 'saw':
                return horizontal({}).x - 113;
            case 'vertical':
                return vertical.x - 113;
            case 'drum':
                return 47;
            case 'hammer':
                return MachineApproach.#reach(type) - MACHINE_BUILDINGS[type].machine.splash;
            case 'boost':
                return 270;
            case 'ring': {
                const { halfWidth, halfHeight } = VillageFrame.shape(base);
                return DMath.hypot(halfWidth, halfHeight) * 1.12 - halfWidth;
            }
            default:
                return MachineApproach.#reach(type) * 0.7;
        }
    }
    // Prefer the nearest shoulder outside a visible, longer weapon's line of fire.
    static #flank(base, foe, front, view) {
        const theirFront = MachineApproach.#mounted(foe, 'front');
        if (
            !theirFront ||
            theirFront === 'wire' ||
            theirFront === 'flip' ||
            MachineApproach.workingGap(front) > MachineApproach.#reach(theirFront)
        )
            return null;
        const local = VillageFrame.toLocal(foe.base, base.x, base.y);
        const { halfHeight, halfWidth } = VillageFrame.shape(foe.base);
        const own = VillageFrame.shape(base);
        const clearance = DMath.hypot(own.halfWidth, own.halfHeight) + 30;
        if (local.x < halfWidth || Math.abs(local.y) >= halfHeight + clearance * 0.75) return null;
        const sign = local.y < 0 ? -1 : 1;
        for (const side of [sign, -sign]) {
            const point = VillageFrame.toWorld(foe.base, halfWidth, side * (halfHeight + clearance));
            if (view.allowed(point) && view.sees(point)) return point;
        }
        return null;
    }
    // Moving the hull into contact requires a Move order. Normal Attack following
    // keeps the village behind the troops, beyond the reach of short weapons.
    static target(v, view, target) {
        const { base } = v;
        if (base.jump || base.jumpAim || !view.sees(target)) return null;
        const contact = view.cores.find((c) => c.target === target);
        if (!contact && !view.enemies.includes(target)) return null; // Do not track a radar-only ping.
        const front = MachineApproach.#mounted(v, 'front');
        const ring = MachineApproach.#mounted(v, 'rim');
        const boost = MachineApproach.#mounted(v, 'rear');
        const foe = contact?.village;
        if ((!front && !ring && !boost) || contact?.caution) return null;
        // Pull a visible guard into the formation instead of hooking a core.
        let aim = target;
        if (foe && (front === 'wire' || front === 'flip')) {
            let best = Infinity;
            for (const enemy of view.enemies) {
                if (enemy.villageId !== foe.id || enemy.type === 'worker' || !view.allowed(enemy)) continue;
                const d = MachineApproach.#distance(base, enemy);
                if (d < best) {
                    aim = enemy;
                    best = d;
                }
            }
        }
        const surface = aim.isCore ? VillageHull.exterior(aim, base) : aim;
        const range = MachineApproach.#distance(base, surface);
        const { halfWidth } = VillageFrame.shape(base);
        if (range <= 1 || range > halfWidth + (boost ? 1500 : 900)) return null;
        const direct = front && (!aim.isCore || (front !== 'wire' && front !== 'flip'));
        const approach = direct ? front : ring || boost || (front === 'wire' && front);
        if (!approach) return null;
        const gap = MachineApproach.workingGap(approach, base);
        if (foe && aim === target) {
            // Fall back to the troop attack when reaching the target would
            // require driving through a spinning rim with a shorter weapon.
            if (MachineApproach.#mounted(foe, 'rim')) {
                const other = VillageFrame.shape(foe.base);
                const outer = (DMath.hypot(other.halfWidth, other.halfHeight) * 175) / 132;
                if (gap + MachineApproach.#distance(surface, foe.base) < outer && !ring) return null;
            }
            if (direct) {
                const side = MachineApproach.#flank(base, foe, front, view);
                if (side) return side;
            }
        }
        const stride = range - halfWidth - gap;
        if (stride <= 8) return null;
        const point = {
            x: base.x + ((surface.x - base.x) * stride) / range,
            y: base.y + ((surface.y - base.y) * stride) / range,
        };
        return view.allowed(point) && view.sees(point) ? point : null;
    }
}
