import { VillageFrame } from '@game/village-footprint';
import { drawGear } from './machine-gear.js';
import { fistPose } from './machine-fist.js';
import { clawMount, rotorRate } from './machine-mounts.js';

// The lab tools were authored on a starting 6×4 deck. Move their hinges out
// with the hull as it grows, without changing the length of the blades.
const startHalfWidth = 113;
const fixedFront = new Set(['ram', 'saw', 'vertical']);
export class MountedGearFrame {
    #ring; #engine; #front; #parts; #nose; #time;
    constructor(state, shape, lift, reduced) {
        const { base, effects } = state;
        // Rotation follows interpolated simulation time. Contact pulses may start
        // or expire without stopping the rotor or snapping it back to zero.
        const time = reduced ? 0 : state.elapsedMs / 1000;
        let nose, engine, ring, parts;
        const pose = (x) => ({
            ...VillageFrame.toWorld(base, x, 0),
            heading: base.heading ?? 0,
            factionId: state.factionId,
            z: lift,
        });
        for (const building of state.buildings) {
            if (building.progress < 1) continue;
            const type = building.type;
            const fx = effects.findLast(e => e.type === 'machine' && e.buildingId === building.id &&
                (e.villageId ?? 0) === (base.villageId ?? state.id ?? 0) && e.ageMs < e.durationMs);
            const phase = fx ? Math.max(.001, fx.ageMs / fx.durationMs) : 0;
            if (type === 'boost') {
                engine = { ...pose(startHalfWidth - shape.halfWidth), boosting: !!fx };
            } else if (type === 'ring') {
                ring = { ...pose(0), tool: { kind: type, phase, rotorAngle: time * rotorRate.ring },
                    ringScale: Math.hypot(shape.halfWidth, shape.halfHeight) / 132 };
            } else {
                nose = { type, phase, fx };
            }
        }
        const front = pose(shape.halfWidth - startHalfWidth);
        if (nose && fixedFront.has(nose.type)) {
            parts = { [nose.type]: true };
        } else if (nose) {
            const { type: kind, phase, fx } = nose;
            const tool = front.tool = { kind, phase, ready: true };
            const target = fx ? { x: fx.tx, y: fx.ty, z: 12 } : null;
            if (kind === 'wire') tool.anchor = target;
            // Two opposed tips sweep the whole circle in one 200 ms hit cycle.
            if (kind === 'bar') tool.angle = Math.PI / 2 + time * rotorRate.bar;
            if (kind === 'drum') tool.rotorAngle = time * rotorRate.drum;
            if (kind === 'arm') tool.pose = fistPose(front, phase, target);
            if (kind === 'claw') {
                const close = Math.min(1, (fx?.ageMs ?? 0) / 200, (1 - phase) / .32);
                tool.jawGap = clawMount.h - close * (clawMount.h - clawMount.closed);
            }
        }
        this.#ring = ring; this.#engine = engine; this.#front = front;
        this.#parts = parts; this.#nose = !!nose; this.#time = time;
    }
    draw(renderer, pass) {
        const ring = this.#ring, engine = this.#engine, front = this.#front, parts = this.#parts;
        const nose = this.#nose, time = this.#time;
        if (ring) drawGear(renderer, ring, {}, time, pass);
        if (engine) drawGear(renderer, engine, { boost: true }, time, pass);
        if (nose) drawGear(renderer, front, parts ?? {}, time, pass);
        if (pass === 'front' && front.tool?.kind === 'arm' && front.tool.phase)
            drawGear(renderer, front, {}, time, 'over');
    }
}
