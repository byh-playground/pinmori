import { walkerParts, strikeBodyFrame } from './giant-parts.js';
import { GiantToolRig } from './giant-tools.js';
import { CentipedeMotion } from './centipede-motion.js';
import { GiantGait } from './giant-gait.js';
import { GiantSupport } from './giant-support.js';
import { project, PITCH_COS } from './art.js';

// Horizontal 3/4-facing silhouettes in the same orthographic view as the
// original model. Limb endpoints remain in board space until submission.

export class GiantMotion {
    static #bearing(left) {
        return Math.PI * 0.75 + (left ? 0.5 : -0.5);
    }
    static #pt(a) {
        return project(a.x, a.y, a.z);
    }
    static #chipPose(link, head, queue) {
        const { x, y } = project(Math.cos(link.dir), Math.sin(link.dir));
        const flip = head || y <= 0 ? x > 0 : x < 0;
        // The terminal plates are symmetric. Select the closest authored
        // yaw, then rotate the remaining fraction of the projected angle.
        const yaw = Math.atan2(Math.abs(x), -y / PITCH_COS);
        const bin = Math.round(((head ? yaw : Math.min(yaw, Math.PI - yaw)) * 4) / Math.PI);
        const frame = (head ? 1 : 6) + bin;
        const sourceAngle = Math.atan2(-Math.cos((bin * Math.PI) / 4) * PITCH_COS, -Math.sin((bin * Math.PI) / 4));
        const destAngle = Math.atan2(head ? y : -Math.abs(y), -Math.abs(x));
        const delta = destAngle - sourceAngle;
        const angle =
            (flip ? -1 : 1) *
            (head
                ? Math.atan2(Math.sin(delta), Math.cos(delta))
                : Math.atan2(Math.sin(2 * delta), Math.cos(2 * delta)) / 2);
        return {
            ...GiantMotion.#pt(link),
            sprite: queue(frame, flip),
            scale: link.size * (head ? 0.59 : 0.44),
            angle,
            link,
            head,
        };
    }
    static #strut(r, a, b, width, sprite) {
        const length = Math.hypot(a.x - b.x, a.y - b.y);
        const angle = Math.atan2(a.x - b.x, b.y - a.y);
        r.sprite(
            sprite,
            (a.x + b.x) / 2,
            (a.y + b.y) / 2,
            width / sprite.w,
            (length + width * 0.32) / sprite.h,
            false,
            angle,
        );
    }
    static #limb(r, leg, rig, s) {
        const { id, joints } = rig;
        const a = GiantMotion.#pt(leg.root),
            b = GiantMotion.#pt(leg.joint),
            d = GiantMotion.#pt(leg.end);
        const pin = id === 5;
        const w = s * (pin ? 2.15 : leg.hand ? 9 : id === 13 ? 6.4 : id === 6 ? 4.2 : 3.8);
        const shoe = leg.hand ? rig.fist : rig.shoe;
        const size = s * (leg.hand ? 18 : walkerParts[id]?.shoe || 0);
        if (shoe && !leg.contact) d.y -= size * 0.2;
        if (id === 2) {
            // The damper follows the solved knee and the spring covers its piston.
            GiantMotion.#strut(r, a, b, w, joints.upper);
            GiantMotion.#strut(r, b, d, w, joints.upper);
            GiantMotion.#strut(r, a, d, w * 1.9, joints.lower);
        } else {
            GiantMotion.#strut(r, a, b, w, joints.upper);
            GiantMotion.#strut(r, b, d, w * 0.9, joints.lower);
            r.sprite(joints.pivot, b.x, b.y, (w * (pin ? 0.86 : 1.27)) / joints.pivot.w);
        }
        if (leg.contact) {
            const skin = shoe || joints.pivot;
            r.sprite(skin, d.x, d.y, (2 * leg.contact.radius) / skin.w, (2 * leg.contact.radius) / skin.h);
        } else if (shoe) {
            const factor = size / Math.max(shoe.w, shoe.h);
            r.sprite(shoe, d.x, d.y - shoe.h * factor * 0.26, factor);
        } else {
            r.sprite(joints.lower, d.x, d.y, (w * 1.27) / joints.lower.w, (w * 0.86) / joints.lower.h);
        }
    }
    static draw(r, pose, drawBody) {
        const { rig, magnitude: s } = pose;
        if (rig.links) {
            for (const seg of rig.links) {
                for (const leg of seg.link.legs)
                    if (GiantMotion.#pt(leg.end).depth < seg.depth) GiantMotion.#limb(r, leg, rig, seg.link.size);
            }
            for (const seg of rig.links) {
                const { link, sprite, x, y, scale, angle } = seg;
                // The head tile includes antennae above the casing. Pivot on
                // the casing so its physical centre stays on the head marker.
                const offset = seg.head ? scale * 4.5 : 0;
                r.sprite(
                    sprite,
                    x + Math.sin(angle) * offset,
                    y - Math.cos(angle) * offset,
                    scale,
                    scale,
                    false,
                    angle,
                );
                if (r.ctx.forceColor === null && r.ctx.filter === 'none') r.reflectFlash(seg, link.z, r.spriteQuad);
            }
            for (const seg of rig.links) {
                for (const leg of seg.link.legs)
                    if (GiantMotion.#pt(leg.end).depth >= seg.depth) GiantMotion.#limb(r, leg, rig, seg.link.size);
            }
            return;
        }
        GiantToolRig.draw(r, pose, false);
        if (!rig.legs) {
            drawBody();
            GiantToolRig.draw(r, pose, true);
            return;
        }
        const front = (leg) => leg.hand || (rig.id === 13 && GiantMotion.#pt(leg.end).depth > rig.depth + 8 * s);
        for (const leg of rig.legs) if (!front(leg)) GiantMotion.#limb(r, leg, rig, s);
        drawBody();
        for (const leg of rig.legs) if (front(leg)) GiantMotion.#limb(r, leg, rig, s);
        GiantToolRig.draw(r, pose, true);
    }

    id;
    #tools;
    #crawling;
    #walking;
    #rig;
    #last;
    #phase;
    constructor(id) {
        const crawling = id === 5,
            walking = walkerParts[id];
        const rig = crawling ? new CentipedeMotion() : walking ? new GiantGait(id) : new GiantSupport(id);
        const phase = 0;
        this.id = id;
        this.#tools = new GiantToolRig(id);
        this.#crawling = crawling;
        this.#walking = walking;
        this.#rig = rig;

        this.#phase = phase;
        this.pose = this.pose.bind(this);
    }
    pose(input, left, lighting) {
        const queue = (i, mirror = !left) => lighting.queue(this.id + ':' + i, mirror);
        const state = this.#rig.update(this.#walking ? { ...input, dir: GiantMotion.#bearing(left) } : input);
        if (!this.#walking && !this.#crawling)
            return this.#tools.prepare(
                input,
                GiantMotion.#bearing(left),
                { id: this.id, ...state, sprite: queue(strikeBodyFrame(this.id, state.frame)) },
                lighting,
            );
        const skin = (base, n) => lighting.queue(base + ':' + n, false);
        const skinId = this.#crawling ? 17 : (this.#walking.shared ?? this.id);
        const joints = {
            upper: skin(skinId, this.#crawling ? 5 : 4),
            lower: skin(skinId, 5),
            pivot: skin(skinId, 6),
        };
        if (this.#crawling) {
            const links = GiantToolRig.fitPinStrike(state, input).map((link) =>
                GiantMotion.#chipPose({ ...link, size: link.taper * input.scale }, link.part === 0, queue),
            );
            const head = links[0];
            links.sort((a, b) => a.depth - b.depth);
            return { id: this.id, sprite: head.sprite, head, links, joints };
        }
        if (this.#last && input.now >= this.#last.now && input.now - this.#last.now < 350 && !input.airborne) {
            const d = Math.hypot(input.x - this.#last.x, input.y - this.#last.y) / input.scale;
            this.#phase =
                (this.#phase + (this.id === 7 ? (input.now - this.#last.now) / 680 : Math.min(d, 16) / 22)) % 1;
        } else this.#phase = 0;
        this.#last = input;
        const sequence = this.#walking.cycle;
        const frame = input.attack
            ? 9 - input.attack
            : sequence[input.reduced ? 0 : Math.floor(this.#phase * sequence.length)];
        return this.#tools.prepare(
            input,
            GiantMotion.#bearing(left),
            {
                id: this.id,
                sprite: queue(frame),
                legs: state.legs,
                joints,
                bob: state.bob * PITCH_COS + this.#walking.elevation * input.scale,
                shoe: this.#walking.shoe && queue(2),
                fist: this.#walking.fists && queue(3),
            },
            lighting,
        );
    }
}

// Near-side knees overlap the chassis; the far side disappears behind it.
