import { solveTwoBone } from '@gamekit/kinematics';

// Dimensions in local sprite units. Track pitch represents one complete
// revolution of the authored tread, idler, crawl pads or spiked drum.
const mounts = {
    1:  { span: 16, pitch: 13, travel: 1.4 },
    11: { span: 11, pitch: 19, travel: 1.8 },
    12: { span: 19, pitch: 24, travel: 0.85 },
    15: { span: 17, pitch: 63, travel: 1.2 },
    // Hover field, flexible leads, ray wings and bee wings.
    3:  { span: 14, period: 1320, travel: 1.4 },
    4:  { span: 17, period: 1560, travel: 2.4 },
    9:  { span: 24, period: 960, travel: 2.6 },
    18: { span: 15, period: 620, travel: 1.5 },
};
const clamp = (x, bound) => Math.min(bound, Math.max(-bound, x));
const tau = Math.PI * 2;

// Solve in the plane of the sprite, +Y up. Each wheel/wing tip closes
// a linkage against the body rail. Its elbow carries the sprung mass.
function support(side, span, extension, drag, flight) {
    const ankle = { x: side * span + drag, y: flight ? extension : 0, z: 0 };
    const mount = { x: side * (span - 5), y: flight ? 0 : extension, z: 0 };
    return solveTwoBone(mount, ankle, { x: flight ? side : -side, y: -1, z: 0 }, 6, 6).joint;
}

// Called once per visible body on the interpolated game clock. Positions
// already include steering and physical impacts. Camera motion never enters.
export function createGiantSupport(id) {
    const { span, pitch, period, travel } = mounts[id];
    const flight = !!period;
    const rest = support(1, span, 6, 0, flight).y;
    let last, phase, velocity, inertia, sink;
    const pose = { frame: 0, bob: 0, tilt: 0, shift: 0 };

    function update({ x, y, z = 0, dir, now, scale, attack = 0, airborne = false, reduced = false }) {
        const dt = last ? now - last.now : 0;
        const dx = last ? x - last.x : 0, dy = last ? y - last.y : 0;
        const distance = Math.hypot(dx, dy) / scale;
        const reset = !last || dt < 0 || dt > 350 || distance > 60 ||
            scale !== last.scale || reduced !== last.reduced;
        if (reset || reduced) {
            phase = velocity = inertia = sink = 0;
        } else if (dt > 0) {
            const seconds = dt / 1000;
            const speed = distance / seconds;
            const lateral = (dx + dy) * Math.SQRT1_2 / (scale * seconds);
            const contact = !airborne && !last.airborne;
            if (flight) {
                phase += dt / period * (1 + Math.min(speed / 240, 0.5));
            } else if (contact) {
                const reverse = dx * Math.cos(dir) + dy * Math.sin(dir) < 0;
                phase += (reverse ? -distance : distance) / pitch;
            }
            phase -= Math.floor(phase);
            // A low-pass velocity and its lag isolate acceleration, including
            // turns. On touchdown, start a fresh tracking interval.
            if (!contact) velocity = lateral;
            const load = clamp((lateral - velocity) / 65, 1);
            velocity += (lateral - velocity) * -Math.expm1(-dt / 125);
            inertia += (load - inertia) * -Math.expm1(-dt / 64);
            sink *= Math.exp(-dt / 85);
            if (!airborne && last.airborne)
                sink = clamp(Math.max(.4, (last.z - z) / (scale * seconds * 115)), 1);
        }
        last = { x, y, z, now, scale, airborne, reduced };
        pose.frame = attack ? 7 + attack : Math.round(phase * 8) % 8;
        if (reduced) {
            pose.bob = pose.tilt = pose.shift = 0;
            return pose;
        }

        const stroke = flight ? Math.sin(phase * tau) : 0;
        const lift = travel * (stroke - sink);
        const roll = travel * (flight ? -1 : 1) * inertia;
        const drag = (flight ? -1.6 : -.45) * inertia;
        const left = support(-1, span, 6 + lift - roll, drag, flight);
        const right = support(1, span, 6 + lift + roll, drag, flight);
        const height = (left.y + right.y) / 2 - rest;
        pose.tilt = clamp(Math.atan2(left.y - right.y, right.x - left.x), flight ? .18 : .056);
        // Keep the lower edge of the tread against the board throughout pitch.
        const grounded = Math.max(-1.6, Math.min(0, height)) + Math.abs(pose.tilt) * span;
        pose.bob = (flight ? height : grounded) * scale;
        pose.shift = clamp((left.x + right.x) * .5, flight ? 2 : .45) * scale;
        return pose;
    }
    return { update };
}
