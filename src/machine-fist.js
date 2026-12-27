export const FIST_HIT = 0.56;
const shoulder = { x: 95, y: 0, z: 60 };
const pole = { x: -1, y: -0.28, z: 0.68 };
const segment = 158;
export const FIST_SIZE = 33;

export class FistPose {
    static smooth(t) {
        const k = Math.max(0, Math.min(1, t));
        return k * k * (3 - 2 * k);
    }

    // In deck space the shoulder and pole stay fixed while the deck turns.
    // The wrist leads the downhill stroke. Its lower face is the contact point.
    static solve(player, phase, aim, solveTwoBone = FistPose.equalLinks) {
        const c = Math.cos(player.heading),
            s = Math.sin(player.heading);
        const dx = aim ? aim.x - player.x : 0,
            dy = aim ? aim.y - player.y : 0;
        const forward = aim ? Math.max(158, dx * c + dy * s) : 192;
        const across = -dx * s + dy * c;
        const contactZ = aim ? Math.max(0, aim.z - player.z) : 0;
        const raise = FistPose.smooth(phase / 0.28);
        const drop = Math.min(1, Math.max(0, (phase - 0.34) / (FIST_HIT - 0.34))) ** 2;
        const recover = FistPose.smooth((phase - 0.61) / 0.39);
        const reach = FistPose.smooth((phase - 0.13) / 0.25) * (1 - recover);
        const height = 105 + 93 * raise - (198 - contactZ - 52) * drop;
        const wrist = {
            x: 192 + (forward - 192) * reach - 25 * Math.sin(Math.PI * raise),
            y: across * reach,
            z: height + (105 - height) * recover + 50 * Math.sin(recover * Math.PI),
        };
        // Reserve a few units of bend. Hitting full extension and immediately
        // folding back produced a visible elbow snap on distant strikes.
        const reach3d = Math.hypot(wrist.x - shoulder.x, wrist.y, wrist.z - shoulder.z);
        const softStart = 2 * segment - 22;
        if (reach3d > softStart) {
            const ratio = (softStart + 16 * Math.tanh((reach3d - softStart) / 16)) / reach3d;
            wrist.x = shoulder.x + (wrist.x - shoulder.x) * ratio;
            wrist.y *= ratio;
            wrist.z = shoulder.z + (wrist.z - shoulder.z) * ratio;
        }
        const { joint, end } = solveTwoBone(shoulder, wrist, pole, segment);
        return {
            shoulder,
            joint,
            end,
            impact: {
                x: player.x + end.x * c - end.y * s,
                y: player.y + end.x * s + end.y * c,
                z: player.z + end.z - 52,
            },
        };
    }

    // Equal-length links meet on the circle halfway to the wrist. Its radius
    // follows from one right triangle. Project the elbow pole onto that plane.
    static equalLinks(root, end, pole, length) {
        const dx = end.x - root.x,
            dy = end.y - root.y,
            dz = end.z - root.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        const dot = (pole.x * dx + pole.y * dy + pole.z * dz) / d2;
        const x = pole.x - dx * dot,
            y = pole.y - dy * dot,
            z = pole.z - dz * dot;
        const scale = Math.sqrt(Math.max(0, length * length - d2 / 4)) / Math.hypot(x, y, z);
        return {
            joint: {
                x: root.x + dx / 2 + scale * x,
                y: root.y + dy / 2 + scale * y,
                z: root.z + dz / 2 + scale * z,
            },
            end,
        };
    }
}
