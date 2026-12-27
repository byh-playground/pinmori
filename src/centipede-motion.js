import { solveTwoBone } from '@gamekit/kinematics';
import { createGait } from '@gamekit/procedural-motion';

// Coordinates in this module stay on the board. Only GameKit's gait uses Y
// for elevation. A camera pan, zoom or change of sprite facing cannot move a pin.
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const limit = (x, radius) => Math.max(-radius, Math.min(radius, x));
const linkLength = 9;
const bend = .52;
const swingMs = 90;

function placeHips(link) {
    const { x, y, z, dir, size } = link;
    const c = Math.cos(dir), s = Math.sin(dir);
    for (const f of link.feet) {
        const px = x + f.fore * 2.2 * size * c;
        const py = y + f.fore * 2.2 * size * s;
        const nx = -s * f.side, ny = c * f.side;
        f.hip.x = px + nx * 5.4 * size;
        f.hip.z = py + ny * 5.4 * size;
        f.hip.y = z;
        const xHome = px + nx * 11.6 * size, yHome = py + ny * 11.6 * size;
        f.dx = xHome - (f.home.x ?? xHome);
        f.dy = yHome - (f.home.z ?? yHome);
        f.home.x = xHome;
        f.home.z = yHome;
        f.pole.x = nx + c * f.fore * .18;
        f.pole.y = ny + s * f.fore * .18;
    }
}

function createLink(i, x, y, dir, scale) {
    const taper = 1 - Math.max(0, i - 3) * .085;
    const size = scale * taper;
    const feet = [];
    for (const side of [-1, 1]) for (const fore of [-1, 1]) feet.push({
        side, fore, team: side * fore > 0 ? 1 : 0, swing: null,
        hip: {}, home: { y: 0 }, pole: { z: 1 },
    });
    const link = { x, y, z: 5.5 * size, dir, taper, size, feet };
    placeHips(link);
    for (const foot of feet) foot.p = { ...foot.home };
    // Offset neighbouring pairs along the spine. Within each package a
    // diagonal pair always supports the weight as the other two pins swing.
    link.gait = createGait(feet, {
        periodMs: swingMs, lift: 2.65 * size, threshold: (1.25 + (i % 4) * .56) * size,
        maxReach: 12.6 * size, stepReach: 12 * size,
        root: f => f.hip, home: f => f.home, state: { next: Math.floor(i / 2) % 2 },
    });
    return link;
}

function stepLegs(link, dt, flying) {
    placeHips(link);
    if (flying || link.flying) {
        // There is no planted foot while launched. Re-establish support
        // directly under the landing pose before accepting new steps.
        for (const f of link.feet) {
            f.swing = null;
            f.p = { ...f.home };
        }
    } else {
        // Normal walking uses a time-based lift. At charge speed a shorter
        // stride clock keeps planted pins inside their extension limit.
        let fastest = 0;
        for (const f of link.feet) fastest = Math.max(fastest, f.dx * f.dx + f.dy * f.dy);
        const moveTime = Math.sqrt(fastest) * swingMs / (4 * link.size);
        const stride = Math.min(dt * swingMs / 24, Math.max(dt, moveTime));
        const lead = swingMs * 1.42 / stride;
        link.gait.step(stride, f => ({ x: f.home.x + f.dx * lead, y: 0, z: f.home.z + f.dy * lead }));
    }
    link.flying = flying;
}

function solvePins(link, elevation, reduced) {
    const { size, feet } = link;
    const legs = [];
    for (let i = 0; i < feet.length; i++) {
        const f = feet[i];
        const root = { x: f.hip.x, y: f.hip.z, z: f.hip.y };
        const target = { x: f.p.x, y: f.p.z, z: reduced ? 0 : f.p.y };
        if (link.flying) {
            target.z = elevation + size * 1.6;
            target.x += (root.x - target.x) * .25;
            target.y += (root.y - target.y) * .25;
        }
        // An external shove can outrun even the fast gait. Keep the toe on
        // the board at maximum reach instead of letting the solver lift it.
        const dx = target.x - root.x, dy = target.y - root.y, dz = target.z - root.z;
        const reach = 12.58 * size;
        const distance = Math.hypot(dx, dy);
        const horizontal = Math.sqrt(Math.max(0, reach * reach - dz * dz));
        if (distance > horizontal) {
            target.x = root.x + dx * horizontal / distance;
            target.y = root.y + dy * horizontal / distance;
        }
        const { joint, end } = solveTwoBone(root, target, f.pole, 5.8 * size, 6.8 * size);
        legs[i] = { root, joint, end, side: f.side };
    }
    return legs;
}

// Presentation state belongs to one visible actor, never the simulation or
// its snapshots. Every follower is projected back onto a fixed-length link.
export function createCentipede() {
    let links, poses, last, travel, brace;
    function update({ x, y, z = 0, dir, now, scale, attack = 0, airborne = false, reduced = false }) {
        const flying = airborne || z > 0;
        const gap = last ? now - last.now : 0;
        const shift = last ? Math.hypot(x - last.x, y - last.y) : 0;
        if (!last || gap < 0 || gap > 450 || scale !== last.scale ||
            shift > 65 * scale || (!gap && shift > 0)) {
            travel = brace = 0;
            links = [];
            for (let i = 0; i < 7; i++) {
                const angle = dir + (reduced ? 0 : .33 * Math.sin(i * 1.08));
                const ahead = links[i - 1];
                const offset = (ahead ? -linkLength : 3) * scale;
                const link = createLink(i, (ahead?.x ?? x) + Math.cos(angle) * offset,
                    (ahead?.y ?? y) + Math.sin(angle) * offset, angle, scale);
                link.z += z;
                stepLegs(link, 1, flying);
                links.push(link);
            }
        } else if (gap > 0) {
            // Interpolate long display frames in bounded steps. Replaying
            // the same paused tick does not advance the spine or the feet.
            const steps = Math.ceil(Math.max(gap / 12, shift / (scale * 1.8)));
            const dt = gap / steps;
            const advance = shift / (steps * scale);
            for (let k = 1; k <= steps; k++) {
                const t = k / steps;
                travel += advance;
                const lift = reduced ? 0 : attack === 1 ? 2.6 : attack === 2 ? -1.1 : 0;
                brace += (lift - brace) * (1 - Math.exp(-dt / 72));
                for (const [i, link] of links.entries()) {
                    const px = link.x, py = link.y;
                    if (!i) {
                        link.dir += limit(wrap(dir - link.dir), .0065 * dt);
                        link.x = last.x + (x - last.x) * t + 3 * scale * Math.cos(link.dir);
                        link.y = last.y + (y - last.y) * t + 3 * scale * Math.sin(link.dir);
                    } else {
                        const ahead = links[i - 1];
                        const follow = Math.atan2(ahead.y - py, ahead.x - px);
                        const wave = reduced || flying ? 0 : .032 * advance * Math.sin(travel / 11 - i);
                        link.dir = ahead.dir + limit(wrap(follow - ahead.dir) + wave, bend);
                        link.x = ahead.x - linkLength * scale * Math.cos(link.dir);
                        link.y = ahead.y - linkLength * scale * Math.sin(link.dir);
                    }
                    link.z = z + link.size * (5.5 + Math.max(0, 1 - i / 3) * brace);
                    stepLegs(link, dt, flying || (last.flying && k < steps));
                }
            }
        } else return poses;
        poses = links.map(link => {
            return {
                x: link.x, y: link.y, z: link.z, dir: link.dir,
                taper: link.taper, legs: solvePins(link, z, reduced),
            };
        });
        last = { x, y, now, scale, flying };
        return poses;
    }
    return { update };
}
