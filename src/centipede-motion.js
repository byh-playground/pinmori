import { solveTwoBone } from '@gamekit/kinematics';
import { createGait } from '@gamekit/procedural-motion';

// Coordinates in this module stay on the board. Only GameKit's gait uses Y
// for elevation. A camera pan, zoom or change of sprite facing cannot move a pin.

const swingMs = 90;

// Track the presented physics bodies exactly. Only IK contacts and the
// windup pose are local. Retain numbers, never the SDK's borrowed models.
export class CentipedeMotion {
    static #wrap(a) {
        return Math.atan2(Math.sin(a), Math.cos(a));
    }
    static #placeHips(link) {
        const { x, y, z, dir, size } = link;
        const c = Math.cos(dir),
            s = Math.sin(dir);
        for (const f of link.feet) {
            const px = x + f.fore * 2.2 * size * c;
            const py = y + f.fore * 2.2 * size * s;
            const nx = -s * f.side,
                ny = c * f.side;
            f.hip.x = px + nx * 5.4 * size;
            f.hip.z = py + ny * 5.4 * size;
            f.hip.y = z;
            const xHome = px + nx * 11.6 * size,
                yHome = py + ny * 11.6 * size;
            f.dx = xHome - (f.home.x ?? xHome);
            f.dy = yHome - (f.home.z ?? yHome);
            f.home.x = xHome;
            f.home.z = yHome;
            f.pole.x = nx + c * f.fore * 0.18;
            f.pole.y = ny + s * f.fore * 0.18;
        }
    }
    static #createLink(i, { x, y, dir, taper = 1 }, scale) {
        const size = scale * taper;
        const feet = [];
        for (const side of [-1, 1])
            for (const fore of [-1, 1])
                feet.push({
                    side,
                    fore,
                    team: side * fore > 0 ? 1 : 0,
                    swing: null,
                    hip: {},
                    home: { y: 0 },
                    pole: { z: 1 },
                });
        const link = { x, y, z: 5.5 * size, dir, taper, size, feet };
        CentipedeMotion.#placeHips(link);
        for (const foot of feet) foot.p = { ...foot.home };
        // Offset neighbouring pairs along the spine. Within each package a
        // diagonal pair always supports the weight as the other two pins swing.
        link.gait = createGait(feet, {
            periodMs: swingMs,
            lift: 2.65 * size,
            threshold: (1.25 + (i % 4) * 0.56) * size,
            maxReach: 12.6 * size,
            stepReach: 12 * size,
            root: (f) => f.hip,
            home: (f) => f.home,
            state: { next: Math.floor(i / 2) % 2 },
        });
        return link;
    }
    static #stepLegs(link, dt, flying) {
        CentipedeMotion.#placeHips(link);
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
            const moveTime = (Math.sqrt(fastest) * swingMs) / (4 * link.size);
            const stride = Math.min((dt * swingMs) / 24, Math.max(dt, moveTime));
            const lead = (swingMs * 1.42) / stride;
            link.gait.step(stride, (f) => ({ x: f.home.x + f.dx * lead, y: 0, z: f.home.z + f.dy * lead }));
        }
        link.flying = flying;
    }
    static #solvePins(link, elevation, reduced) {
        const { size, feet } = link;
        const legs = [];
        for (let i = 0; i < feet.length; i++) {
            const f = feet[i];
            const root = { x: f.hip.x, y: f.hip.z, z: f.hip.y };
            const target = { x: f.p.x, y: f.p.z, z: reduced ? 0 : f.p.y };
            if (link.flying) {
                target.z = elevation + size * 1.6;
                target.x += (root.x - target.x) * 0.25;
                target.y += (root.y - target.y) * 0.25;
            }
            // An external shove can outrun even the fast gait. Keep the toe on
            // the board at maximum reach instead of letting the solver lift it.
            const dx = target.x - root.x,
                dy = target.y - root.y,
                dz = target.z - root.z;
            const reach = 12.58 * size;
            const distance = Math.hypot(dx, dy);
            const horizontal = Math.sqrt(Math.max(0, reach * reach - dz * dz));
            if (distance > horizontal) {
                target.x = root.x + (dx * horizontal) / distance;
                target.y = root.y + (dy * horizontal) / distance;
            }
            const { joint, end } = solveTwoBone(root, target, f.pole, 5.8 * size, 6.8 * size);
            legs[i] = { root, joint, end, side: f.side };
        }
        return legs;
    }

    #links;
    #poses;
    #lastMs;
    #lastScale;
    #brace;
    constructor() {
        this.update = this.update.bind(this);
    }
    update(input) {
        const { chain, now, scale, attack = 0, reduced = false } = input;
        const dt = now - this.#lastMs;
        const bodies = [input, ...chain];
        const flying = (body, i) => body.z > 0 || (!i && input.airborne);
        const reset =
            !this.#links ||
            dt < 0 ||
            dt > 450 ||
            this.#lastScale !== scale ||
            bodies.some(({ x, y, z = 0, dir }, i) => {
                const link = this.#links[i];
                const d = Math.hypot(x - link.x, y - link.y);
                return d > 65 * scale || (!dt && (d || z !== link.elevation || dir !== link.dir));
            });
        if (reset) {
            this.#brace = 0;
            this.#links = bodies.map((body, i) => {
                const link = CentipedeMotion.#createLink(i, body, scale);
                link.elevation = body.z ?? 0;
                link.z += link.elevation;
                CentipedeMotion.#stepLegs(link, 1, flying(body, i));
                return link;
            });
        } else if (dt > 0) {
            // Long presentation intervals are split for gait timing only.
            // Displacement and rotation come from the authoritative endpoints.
            const steps = Math.ceil(dt / 10);
            const ms = dt / steps;
            const lift = reduced ? 0 : attack === 1 ? 2.6 : attack === 2 ? -1.1 : 0;
            for (let k = 1; k <= steps; k++) {
                this.#brace += (lift - this.#brace) * (1 - Math.exp(-ms / 72));
                const fraction = 1 / (steps - k + 1);
                for (const [i, link] of this.#links.entries()) {
                    const body = bodies[i];
                    const z = body.z ?? 0;
                    link.x += (body.x - link.x) * fraction;
                    link.y += (body.y - link.y) * fraction;
                    link.elevation += (z - link.elevation) * fraction;
                    link.dir =
                        k === steps ? body.dir : link.dir + CentipedeMotion.#wrap(body.dir - link.dir) * fraction;
                    link.z = link.elevation + link.size * (5.5 + Math.max(0, 1 - i / 3) * this.#brace);
                    CentipedeMotion.#stepLegs(link, ms, flying(body, i) || (link.flying && k < steps));
                }
            }
        } else return this.#poses;
        this.#poses = this.#links.map((link, part) => ({
            part,
            x: link.x,
            y: link.y,
            z: link.z,
            dir: link.dir,
            elevation: link.elevation,
            taper: link.taper,
            legs: CentipedeMotion.#solvePins(link, link.elevation, reduced),
        }));
        this.#lastMs = now;
        this.#lastScale = scale;
        return this.#poses;
    }
}
