import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import './lib/game-imports.mjs';
const { MountedGearFrame } = await import('../src/machine-display.js');
const { GearDrawFrame } = await import('../src/machine-gear.js');
const { FistPose } = await import('../src/machine-fist.js');

// Golden command order from unmodified c62cf27, across all 13 machines and both passes.
// This CPU painter trace is not a GPU raster or frame-time measurement.
const hash = createHash('sha256');
let records = 0;
function record(...args) {
    hash.update(
        JSON.stringify(args, (_, value) => {
            if (typeof value === 'number') assert.ok(Number.isFinite(value));
            return value;
        }) + '\n',
    );
    records++;
}
const renderer = {};
for (const method of ['fill', 'line', 'solidDisc', 'fxGlow', 'fxStreak'])
    renderer[method] = (...args) => record(method, ...args);
renderer.painter = { quad: (...args) => record('quad', ...args) };
const kinds = [
    'ram',
    'saw',
    'vertical',
    'boost',
    'ring',
    'wire',
    'drum',
    'bar',
    'arm',
    'flip',
    'hammer',
    'claw',
    'crusher',
];
for (const kind of kinds)
    for (const reduced of [false, true])
        for (const phase of [0, 0.12, 0.48, 0.56, 0.89, 1])
            for (const heading of [0, 0.31, Math.PI / 2, Math.PI, -1.2]) {
                renderer.reducedMotion = reduced;
                const base = { x: 515, y: 823, heading, villageId: 2 };
                const buildings = [{ id: 7, type: kind, progress: 1 }];
                if (kind !== 'boost') buildings.push({ id: 8, type: 'boost', progress: 1 });
                if (kind !== 'ring') buildings.push({ id: 9, type: 'ring', progress: 1 });
                const effects =
                    phase === 0
                        ? []
                        : buildings.map(({ id }) => ({
                              type: 'machine',
                              buildingId: id,
                              villageId: 2,
                              ageMs: 500 * phase,
                              durationMs: 500,
                              tx: 650,
                              ty: 744,
                          }));
                const state = {
                    base,
                    buildings,
                    effects,
                    elapsedMs: 600 + phase * 251,
                    factionId: phase > 0.4 ? 1 : 0,
                };
                const frame = new MountedGearFrame(
                    state,
                    { halfWidth: 140 + phase * 110, halfHeight: 96 + phase * 50 },
                    23 + phase * 50,
                    reduced,
                );
                record(kind, reduced, phase, heading);
                for (const pass of ['back', 'front']) {
                    record(pass);
                    frame.draw(renderer, pass);
                }
            }
for (const heading of [0, 0.6, 2.1, -1.3])
    for (const reduced of [false, true]) {
        renderer.reducedMotion = reduced;
        const player = { x: 20, y: 60, z: 15, heading, boosting: !reduced };
        for (const p of ['back', 'front', 'over']) {
            record('combined', p);
            new GearDrawFrame(renderer, player, { ram: true, saw: true, vertical: true, boost: true }, 0.83).draw(p);
        }
        const target = { x: 175, y: 98, z: 20 };
        for (const phase of [0, 0.16, 0.34, 0.56, 0.77, 1]) {
            record(FistPose.solve(player, phase, target));
            record(FistPose.solve(player, phase, null));
            record(
                FistPose.solve(player, phase, target, (root, end, pole, len) => {
                    record('solver', root, end, pole, len);
                    return {
                        joint: { x: (root.x + end.x) / 2, y: (root.y + end.y) / 2, z: (root.z + end.z) / 2 + 4 },
                        end,
                    };
                }),
            );
        }
    }
const digest = hash.digest('hex');
assert.equal(records, 399567);
assert.equal(digest, '1ec2766e3998eb366986634467e009f4d55e594571853ea93b60c0303cbb963d');
console.log('Machine art trace', records, digest);
