import { localToWorld } from '@game/village-footprint';
import { drawGear } from './machine-gear.js';
import { fistPose } from './machine-fist.js';
import { clawMount } from './machine-mounts.js';

// The lab tools were authored on a starting 6×4 deck. Move their hinges out
// with the hull as it grows, without changing the length of the blades.
const startHalfWidth = 113;
const paired = new Set(['ram', 'saw', 'vertical']);
export function machineDisplay(state, shape, lift, reduced) {
    const { base, effects } = state;
    let nose, engine, ring;
    const blades = {};
    const pose = (x) => ({
        ...localToWorld(base, x, 0),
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
            ring = { ...pose(0), tool: { kind: type, phase }, ringScale: Math.hypot(shape.halfWidth, shape.halfHeight) / 132 };
        } else {
            if (paired.has(type)) blades[type] = true;
            // One articulated front socket. Prefer the latest actual strike,
            // keeping the whole static set visible when a saw is in action.
            if (!nose || (fx ? !nose.fx || fx.ageMs <= nose.fx.ageMs : !nose.fx))
                nose = { type, phase, fx };
        }
    }
    const time = reduced ? 0 : state.elapsedMs / 1000;
    const front = pose(shape.halfWidth - startHalfWidth);
    if (nose && !paired.has(nose.type)) {
        const { type: kind, phase, fx } = nose;
        const tool = front.tool = { kind, phase, ready: true };
        const target = fx ? { x: fx.tx, y: fx.ty, z: 12 } : null;
        if (kind === 'wire') tool.anchor = target;
        if (kind === 'bar') tool.angle = Math.PI / 2 + phase * Math.PI * (reduced ? 2 : 6);
        if (kind === 'arm') tool.pose = fistPose(front, phase, target);
        if (kind === 'claw') {
            const close = Math.min(1, phase / .54, (1 - phase) / .32);
            tool.jawGap = clawMount.h - close * (clawMount.h - clawMount.closed);
        }
    }
    return (renderer, pass) => {
        if (ring) drawGear(renderer, ring, {}, time, pass);
        if (engine) drawGear(renderer, engine, { boost: true }, time, pass);
        if (nose) drawGear(renderer, front, front.tool ? {} : blades, time, pass);
        if (pass === 'front' && front.tool?.kind === 'arm' && front.tool.phase)
            drawGear(renderer, front, {}, time, 'over');
    };
}
