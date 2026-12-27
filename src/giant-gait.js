import { createGait } from '@gamekit/procedural-motion';
import { solveTwoBone } from '@gamekit/kinematics';

// Authored in the same unscaled dimensions as the torso sprites. A row is
// [hip forward, half width, height, sole forward, stance half width, hand].
const rigs = {
    2:  { rows: [[0, 14, 34, 6, 16]], lift: 4, stride: 8, bend: .08, crouch: -4 },
    6:  { rows: [[6, 5, 28, 11, 20], [0, 5, 28, 0, 22], [-6, 5, 28, -11, 20]], lift: 3, stride: 6, bend: .15, high: true },
    7:  { rows: [[0, 13, 17, 8, 18]], lift: 2, stride: 5, bend: .55 },
    10: { rows: [[-7, 9, 25, -5, 10], [1, 15, 35, 14, 17, true]], lift: 3, stride: 8, bend: .8, crouch: 1.6 },
    13: { rows: [[10, 8, 19, 14, 15], [-10, 8, 19, -14, 15]], lift: 3, stride: 7, bend: .2, high: true },
    17: { rows: [[0, 5, 23, 6, 7]], lift: 4, stride: 8, bend: 3.5 },
    19: { rows: [[3, 5, 14, 7, 16], [-3, 5, 14, -4, 17], [-9, 5, 14, -14, 15]], lift: 3, stride: 6, bend: .12, high: true },
};

export function giantFeet(id) {
    return rigs[id].rows.flatMap(([x, y, h, tx, ty, hand = false]) =>
        [-1, 1].map(side => ({ hip: [x, y * side, h], toe: [tx, ty * side, 0], hand })));
}

// The board is XY with Z up. Only the procedural-motion module uses Y up.
function point(x, y, dir, scale, [forward, lateral, up]) {
    const c = Math.cos(dir) * scale, s = Math.sin(dir) * scale;
    return { x: x + c * forward - s * lateral, y: y + s * forward + c * lateral, z: up * scale };
}
const toGait = p => ({ x: p.x, y: p.z, z: p.y });
const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));

// One private solver per visible giant. Never write to the simulation or
// advance using a browser clock: a held/replayed presentation must also hold.
export function createGiantGait(id, feet = giantFeet(id)) {
    const rig = rigs[id];
    const limbs = feet.map(({ hip, toe, hand = false }, i) => {
        const side = Math.sign(toe[1]) || 1;
        // Opposite pairs alternate. On hexapods this yields two tripods.
        const team = (Math.floor(i / 2) + (side > 0 ? 1 : 0)) % 2;
        // Reserve stride distance in the ground plane, including an extended
        // forelimb walking backwards before its first turn to lift.
        const span = Math.hypot(hip[0] - toe[0], hip[1] - toe[1]);
        const length = Math.hypot(hip[2] - toe[2], span + rig.stride * 1.5);
        return { hip, toe, side, team, hand, length };
    });
    let last, heading, gait, bob, hands, compression, result;
    const period = 140;

    function plant(pose) {
        const { x, y, scale } = pose;
        for (const f of limbs) {
            f.swing = null;
            f.p = toGait(point(x, y, heading, scale, f.toe));
            f.p.y = 0;
            f.home = f.p;
            f.root = toGait(point(x, y, heading, scale, f.hip));
        }
        if (gait && last?.detached && last.scale === scale) return;
        gait = createGait(limbs, {
            periodMs: period, lift: rig.lift * scale, threshold: rig.stride * .38 * scale,
            maxReach: Math.max(...limbs.map(f => f.length)) * scale,
            root: f => f.root, home: f => f.home,
        });
    }

    function advance(x, y, dir, scale, ms, attack) {
        heading += clamp(Math.atan2(Math.sin(dir - heading), Math.cos(dir - heading)), .004 * ms);
        let farthest = 0;
        for (const f of limbs) {
            f.root = toGait(point(x, y, heading, scale, f.hip));
            const home = toGait(point(x, y, heading, scale, f.toe));
            home.y = 0;
            f.dx = home.x - f.home.x;
            f.dz = home.z - f.home.z;
            farthest = Math.max(farthest, Math.hypot(f.dx, f.dz));
            f.home = home;
        }
        // Advance faster on tight turns and long strides. Lead the next
        // touchdown by a swing and half a stance, then keep it locked.
        const fraction = Math.max(ms / period, farthest / (rig.stride * scale * .76));
        gait.step(period * fraction, f => ({
            x: f.home.x + f.dx * 1.26 / fraction, y: 0, z: f.home.z + f.dz * 1.26 / fraction,
        }));
        const target = attack === 1 ? 1 : 0;
        hands += (target - hands) * (1 - Math.exp(-ms / (attack === 2 ? 22 : 85)));
        compression *= Math.exp(-ms / 70);
    }

    function update(pose) {
        const { x, y, z = 0, dir, now, scale, attack = 0, airborne = false, reduced = false } = pose;
        const dt = last ? now - last.now : 0;
        const distance = last ? Math.hypot(x - last.x, y - last.y) : 0;
        const reset = !last || dt < 0 || dt > 350 || scale !== last.scale || distance > scale * 60;
        if (!reset && !dt && !distance && z === last.z && dir === last.dir &&
            airborne === last.airborne && attack === last.attack && reduced === last.reduced) return result;

        // Feet release during a knockback or jump and re-plant at touchdown.
        const sliding = dt > 0 && distance > dt * .28;
        const detached = airborne || sliding;
        if (reset || detached || last.detached || !dt) {
            if (reset || !dt) {
                gait = null;
                heading = dir;
                hands = attack === 1 ? 1 : 0;
                bob = 0;
                compression = 0;
            } else if (last.detached && !detached) {
                compression = 2.1;
            }
            plant(pose);
        } else {
            // Bound low frame rates and fast-forward without introducing
            // locomotion while the camera moves around a stationary body.
            const steps = Math.ceil(dt / 8);
            for (let n = 1; n <= steps; n++) {
                const u = n / steps;
                advance(last.x + (x - last.x) * u, last.y + (y - last.y) * u, dir, scale, dt / steps, attack);
            }
        }
        last = { x, y, z, dir, now, scale, attack, airborne, reduced, detached };
        const lift = limbs.reduce((sum, f) => sum + f.p.y, 0) / limbs.length;
        const load = attack === 1 ? rig.crouch ?? -.85 : attack === 2 ? -1.2 : 0;
        const target = reduced || detached ? 0 : lift * .58 + scale * (load - compression);
        bob = reset || !dt ? target : bob + (target - bob) * (1 - Math.exp(-dt / 48));
        if (Math.abs(bob) < .001) bob = 0;

        const legs = limbs.map(f => {
            const { side, hand } = f;
            const root = { x: f.root.x, y: f.root.z, z: f.root.y + z + bob };
            const end = { x: f.p.x, y: f.p.z, z: z + f.p.y * (reduced ? .25 : 1) + f.toe[2] * scale };
            if (airborne) end.z += rig.lift * scale;
            if (hand && !detached) {
                const raised = point(x, y, heading, scale, [11, 18 * side, 16]);
                end.x += (raised.x - end.x) * hands;
                end.y += (raised.y - end.y) * hands;
                end.z += (raised.z - end.z) * hands;
            }
            const pole = point(0, 0, heading, 1, [hand ? -1.3 : -rig.bend, side, rig.high ? 1.8 : .35]);
            const solved = solveTwoBone(root, end, pole, f.length * scale * .5);
            return { root, joint: solved.joint, end: solved.end, side, hand };
        });
        result = { bob, legs };
        return result;
    }
    return { update };
}
