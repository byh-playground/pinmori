import { solveTwoBone } from '@gamekit/kinematics';

// Dimensions in local sprite units. Track pitch represents one complete
// revolution of the authored tread, idler, crawl pads or spiked drum.
const mounts = {
    1: { span: 16, pitch: 13, travel: 1.4 },
    11: { span: 11, pitch: 19, travel: 1.8 },
    12: { span: 19, pitch: 24, travel: 0.85 },
    15: { span: 17, pitch: 63, travel: 1.2 },
    // Hover field, flexible leads, ray wings and bee wings.
    3: { span: 14, period: 1320, travel: 1.4 },
    4: { span: 17, period: 1560, travel: 2.4 },
    9: { span: 24, period: 960, travel: 2.6 },
    18: { span: 15, period: 620, travel: 1.5 },
};

const tau = Math.PI * 2;

// Called once per visible body on the interpolated game clock. Positions
// already include steering and physical impacts. Camera motion never enters.
export class GiantSupport {
    static #clamp(x, bound) {
        return Math.min(bound, Math.max(-bound, x));
    }
    // Solve in the plane of the sprite, +Y up. Each wheel/wing tip closes
    // a linkage against the body rail. Its elbow carries the sprung mass.
    static #support(side, span, extension, drag, flight) {
        const ankle = { x: side * span + drag, y: flight ? extension : 0, z: 0 };
        const mount = { x: side * (span - 5), y: flight ? 0 : extension, z: 0 };
        return solveTwoBone(mount, ankle, { x: flight ? side : -side, y: -1, z: 0 }, 6, 6).joint;
    }

    #span;
    #pitch;
    #period;
    #travel;
    #flight;
    #rest;
    #last;
    #phase;
    #velocity;
    #inertia;
    #sink;
    #pose;
    constructor(id) {
        const { span, pitch, period, travel } = mounts[id];
        const flight = !!period;
        const rest = GiantSupport.#support(1, span, 6, 0, flight).y;

        const pose = { frame: 0, bob: 0, tilt: 0, shift: 0 };
        this.#span = span;
        this.#pitch = pitch;
        this.#period = period;
        this.#travel = travel;
        this.#flight = flight;
        this.#rest = rest;

        this.#pose = pose;
        this.update = this.update.bind(this);
    }
    update({ x, y, z = 0, dir, now, scale, attack = 0, airborne = false, reduced = false }) {
        const dt = this.#last ? now - this.#last.now : 0;
        const dx = this.#last ? x - this.#last.x : 0,
            dy = this.#last ? y - this.#last.y : 0;
        const distance = Math.hypot(dx, dy) / scale;
        const reset =
            !this.#last ||
            dt < 0 ||
            dt > 350 ||
            distance > 60 ||
            scale !== this.#last.scale ||
            reduced !== this.#last.reduced;
        if (reset || reduced) {
            this.#phase = this.#velocity = this.#inertia = this.#sink = 0;
        } else if (dt > 0) {
            const seconds = dt / 1000;
            const speed = distance / seconds;
            const lateral = ((dx + dy) * Math.SQRT1_2) / (scale * seconds);
            const contact = !airborne && !this.#last.airborne;
            if (this.#flight) {
                this.#phase += (dt / this.#period) * (1 + Math.min(speed / 240, 0.5));
            } else if (contact) {
                const reverse = dx * Math.cos(dir) + dy * Math.sin(dir) < 0;
                this.#phase += (reverse ? -distance : distance) / this.#pitch;
            }
            this.#phase -= Math.floor(this.#phase);
            // A low-pass velocity and its lag isolate acceleration, including
            // turns. On touchdown, start a fresh tracking interval.
            if (!contact) this.#velocity = lateral;
            const load = GiantSupport.#clamp((lateral - this.#velocity) / 65, 1);
            this.#velocity += (lateral - this.#velocity) * -Math.expm1(-dt / 125);
            this.#inertia += (load - this.#inertia) * -Math.expm1(-dt / 64);
            this.#sink *= Math.exp(-dt / 85);
            if (!airborne && this.#last.airborne)
                this.#sink = GiantSupport.#clamp(Math.max(0.4, (this.#last.z - z) / (scale * seconds * 115)), 1);
        }
        this.#last = { x, y, z, now, scale, airborne, reduced };
        this.#pose.frame = attack ? 7 + attack : Math.round(this.#phase * 8) % 8;
        if (reduced) {
            this.#pose.bob = this.#pose.tilt = this.#pose.shift = 0;
            return this.#pose;
        }

        const stroke = this.#flight ? Math.sin(this.#phase * tau) : 0;
        const lift = this.#travel * (stroke - this.#sink);
        const roll = this.#travel * (this.#flight ? -1 : 1) * this.#inertia;
        const drag = (this.#flight ? -1.6 : -0.45) * this.#inertia;
        const left = GiantSupport.#support(-1, this.#span, 6 + lift - roll, drag, this.#flight);
        const right = GiantSupport.#support(1, this.#span, 6 + lift + roll, drag, this.#flight);
        const height = (left.y + right.y) / 2 - this.#rest;
        this.#pose.tilt = GiantSupport.#clamp(
            Math.atan2(left.y - right.y, right.x - left.x),
            this.#flight ? 0.18 : 0.056,
        );
        // Keep the lower edge of the tread against the board throughout pitch.
        const grounded = Math.max(-1.6, Math.min(0, height)) + Math.abs(this.#pose.tilt) * this.#span;
        this.#pose.bob = (this.#flight ? height : grounded) * scale;
        this.#pose.shift = GiantSupport.#clamp((left.x + right.x) * 0.5, this.#flight ? 2 : 0.45) * scale;
        return this.#pose;
    }
}
