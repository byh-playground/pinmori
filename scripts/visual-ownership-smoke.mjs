import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import './lib/game-imports.mjs';
const { GiantMotion } = await import('../src/giant-motion.js');
const { GIANTS } = await import('../src/giants.js');
const { project } = await import('../src/art.js');
const { GiantShadow } = await import('../src/giant-shadow.js');
const { GiantFieldArt } = await import('../src/giant-field-art.js');
const { UnitPose, MOTIONS, UNIT_RIGS } = await import('../src/unit-rig.js');

// Golden command traces independently replayed against the unmodified 0.74.12 / PR #252 owners. These assert submission
// order and geometry, not WebGL raster output or GPU performance.
const hash = createHash('sha256');
function trace(...args) {
    hash.update(
        JSON.stringify(args, (_, v) => {
            if (typeof v === 'number') assert(Number.isFinite(v), 'invalid draw coordinate');
            return v;
        }) + '\n',
    );
}
const ctx = new Proxy(
    { globalAlpha: 0.82, forceColor: null, filter: 'none', getTransform: () => ({ transformPoint: (p) => p }) },
    {
        get(o, k) {
            return k in o ? o[k] : (...args) => trace(k, ...args);
        },
        set(o, k, v) {
            trace(k, v);
            o[k] = v;
            return true;
        },
    },
);
const renderer = { ctx, camera: { zoom: 1.2 }, painter: { tri: (...a) => trace('tri', ...a) } };
for (const key of [
    'reflectFlash',
    'sprite',
    'line',
    'ring',
    'fxFlash',
    'fxStreak',
    'fxGlow',
    'drawBossBurstWarning',
    'drawBossArea',
])
    renderer[key] = (...a) => trace(key, ...a);
const light = { queue: (key, flip) => ({ key, flip, w: 32, h: 32 }) };
const shadow = new GiantShadow(renderer);
const fields = new GiantFieldArt(renderer);
for (const [key, spec] of Object.entries(GIANTS)) {
    const id = Number(key),
        motion = new GiantMotion(id),
        p = spec.pattern;
    for (let i = 0; i < 120; i++) {
        const x = 400 + i * 0.75,
            y = 220 + Math.sin(i / 5) * 18,
            z = i % 30 < 5 ? 12 : 0,
            dir = i / 25;
        const chain =
            id === 5
                ? Array.from({ length: 6 }, (_, j) => ({ x: x - (j + 1) * 17, y, z, dir, taper: 1 - 0.05 * j }))
                : undefined;
        const unit = { x, y, z, dir, level: 2, chain };
        const durationMs = p.warningMs + (p.activeMs || 0) + (p.recoveryMs || 0);
        const action =
            i % 12
                ? {
                      id: p.id,
                      angle: dir,
                      x: x + 100,
                      y: y + 40,
                      reach: 80,
                      durationMs,
                      remainingMs: durationMs * (1 - i / 120),
                  }
                : null;
        const flip = i % 17 < 8,
            s = 2.3,
            g = project(x, y);
        const rig = motion.pose(
            {
                unit,
                action,
                x,
                y,
                z,
                dir,
                chain,
                now: 16 * i,
                scale: s,
                attack: action ? (i % 2) + 1 : 0,
                airborne: z > 0,
                reduced: false,
            },
            flip,
            light,
        );
        rig.depth = g.depth;
        const pose = { sx: g.x, sy: g.y, magnitude: s, squash: 1.03, tilt: 0.1, flip, rig };
        trace(id, i, rig);
        shadow.draw(pose, unit, g);
        GiantMotion.draw(renderer, pose, () => trace('body', id, i));
        if (!p.activeMs) {
            const area = { ...p, id: p.id, x, y, radius: 80, width: 14, halfAngle: 0.55, angle: dir };
            renderer.reducedMotion = i % 2 === 0;
            fields.tell(unit, area, i / 120);
            fields.strike({ ...area, patternId: p.id, dir }, i / 120, g, area);
        }
    }
}
for (const type of Object.keys(UNIT_RIGS))
    for (const motion of Object.keys(MOTIONS))
        for (const ms of UnitPose.frameTimes(type, motion))
            new UnitPose(
                ctx,
                type,
                (k) => k,
                (p) => trace('tip', p),
            ).draw(motion, ms);
const actual = hash.digest('hex');
console.log('16 giant species × 120 frames + authored unit frames:', actual);
assert.equal(actual, 'd554e78980b53ede75e1671f0f554e2c83eb7f83cae7391484eff9e5035312a1');
