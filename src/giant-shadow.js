import { project } from './art.js';
import { walkerParts } from './giant-parts.js';

// Tread and roller footprints in the model's unmirrored 60-unit portrait.
// The crane's cab sits to one side of the hanging weight.
const chassis = {
    1: {
        offset: -2,
        width: 49,
        depth: 19,
        pads: [
            [-11, -4, 26, 8],
            [10, 0, 25, 9],
        ],
    },
    11: {
        offset: -14,
        width: 30,
        depth: 15,
        pads: [
            [-23, 3, 15, 7],
            [-9, 4, 21, 9],
        ],
    },
    12: {
        offset: 0,
        width: 55,
        depth: 18,
        pads: [
            [-12, 4, 34, 9],
            [9, 0, 39, 10],
        ],
    },
    15: {
        offset: -2,
        width: 51,
        depth: 23,
        pads: [
            [-14, 4, 33, 9],
            [6, 7, 30, 9],
        ],
    },
};

export class GiantShadow {
    #renderer;
    constructor(renderer) {
        this.#renderer = renderer;
    }
    // Width and depth are the full soft footprint in projected world units.
    // Use the same radial texture as ordinary soldiers. Its centre alpha is .66.
    static #shade(r, x, y, width, depth, opacity) {
        r.ctx.globalAlpha = opacity;
        r.sprite('shadow', x, y, width / 68, depth / 24);
    }

    // Only clearance changes with altitude. Never project the lifted body or
    // swinging foot onto a point above the board, even for a flying segment.
    static #ambient(r, x, y, width, depth, clearance, alpha) {
        const falloff = 1 / (1 + clearance / width);
        const spread = 1 + 0.55 * (1 - falloff);
        GiantShadow.#shade(r, x, y, width * spread, depth * spread, alpha * falloff);
    }

    static #sole(r, end, size, scale, alpha) {
        const contact = 1 - Math.max(0, end.z) / (4 * scale);
        if (contact <= 0) return;
        const p = project(end.x, end.y);
        GiantShadow.#shade(r, p.x, p.y, size * 1.85, size * 0.86, alpha * contact * contact);
        if (size > 8 * scale)
            GiantShadow.#shade(r, p.x, p.y - size * 0.06, size * 1.15, size * 0.34, alpha * contact * contact);
    }

    draw(pose, item, ground) {
        const r = this.#renderer;
        const { rig, magnitude: s, flip } = pose;
        const alpha = r.ctx.globalAlpha;
        const z = Math.max(0, item.z ?? 0);
        // Keep each moving weapon's shadow on its actual ground projection,
        // with a tight contact footprint only near touchdown.
        const weapon = (part) => {
            const p = project(part.x, part.y);
            const width = 2.24 * part.radius;
            const clearance = Math.max(0, part.z - part.radius);
            GiantShadow.#ambient(r, p.x, p.y, width, width * 0.66, clearance, alpha * 0.67);
        };
        if (rig.links) {
            for (const { link } of rig.links) {
                const p = project(link.x, link.y);
                const size = link.size;
                GiantShadow.#ambient(r, p.x, p.y, size * 22, size * 15, link.elevation, alpha * 0.77);
                for (const leg of link.legs) {
                    if (leg.contact) weapon(leg.contact);
                    else GiantShadow.#sole(r, leg.end, 4 * size, size, alpha);
                }
            }
        } else if (rig.legs) {
            // A soft, low-contrast torso shadow connects the individual supports.
            // Raising a fist or planting a different foot moves just that contact.
            GiantShadow.#ambient(r, ground.x, ground.y, 53 * s, 25 * s, z, alpha * 0.6);
            const shoe = walkerParts[rig.id].shoe ?? 6;
            for (const { end, hand, contact } of rig.legs) {
                if (contact) weapon(contact);
                else GiantShadow.#sole(r, end, (hand ? 18 : shoe) * s, s, alpha);
            }
        } else {
            const mount = chassis[rig.id];
            if (mount) {
                const x = ground.x + mount.offset * (flip ? s : -s);
                const y = ground.y + 1.5 * s;
                GiantShadow.#ambient(r, x, y, 1.42 * mount.width * s, 1.35 * mount.depth * s, z, alpha * 0.78);
                if (z < 5 * s) {
                    // Use the projected wheel or track's bottom edge, including
                    // pitch about the sprite origin. Keep it on the board in a hop.
                    const cos = Math.cos(pose.tilt),
                        sin = Math.sin(pose.tilt);
                    for (const [dx, dy, w, d] of mount.pads) {
                        const u = dx * (flip ? s : -s) * pose.squash;
                        const v = (dy * s) / pose.squash;
                        GiantShadow.#shade(
                            r,
                            pose.sx + u * cos - v * sin,
                            ground.y - rig.bob + u * sin + v * cos,
                            w * s,
                            d * s,
                            alpha * (1 - z / (5 * s)),
                        );
                    }
                }
            } else {
                // The magnet, jellyfish, ray and bee are meant to hover.
                const clearance = z + Math.max(0, 9 * s + rig.bob);
                GiantShadow.#ambient(
                    r,
                    ground.x + rig.shift,
                    ground.y + 3 * s,
                    50 * s,
                    21 * s,
                    clearance,
                    alpha * 0.59,
                );
            }
        }
        if (rig.tools)
            for (const { part } of rig.tools.items) {
                weapon(part);
                if (part.ax != null) {
                    weapon({ ...part, x: part.ax, y: part.ay });
                    weapon({ ...part, x: part.bx, y: part.by });
                }
            }
        r.ctx.globalAlpha = alpha;
    }
}
