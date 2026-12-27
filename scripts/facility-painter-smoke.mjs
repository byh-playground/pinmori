import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { FacilityFacePainter, FacilityModelCapture } from '../src/facility-face-probe.js';
const project = (x, y, z = 0) => ({ x: x - y, y: (x + y) * 0.4 - z, depth: x + y });
function model(c) {
    const { box3, group, topSurface, wallSurface, atWorld, line3 } = { ...c };
    box3(1, 2, 0, 8, 10, 3, '#123aaa', '#face00', '#c0ffee');
    try {
        group(1, 1, () => {
            box3(0, 0, 0, 8, 8, 4, '#eee', '#555555', '#222222');
            throw new Error('abandoned component');
        });
    } catch (e) {
        assert.equal(e.message, 'abandoned component');
    }
    group(4, 5, () => {
        topSurface(2, 3, 4, 'tex');
        line3(
            [
                [1, 1, 0],
                [2, 3, 4],
            ],
            '#abc',
            2,
        );
    });
    group(-2, 3, () => {
        wallSurface('x', 1, -2, 3, 'tex', true);
        atWorld(1, 3, 5, 'tex', 0.5);
    });
}
const trace = [],
    models = { one: FacilityModelCapture.capture(model) };
const art = {
    region: { layer: 3, filter: 0 },
    models,
    textures: new Map([['tex', { uvRects: [1, 2, 3, 4], localRects: [-1, 0, 8, 9] }]]),
};
const record = (k, ...args) => trace.push(structuredClone([k, ...args]));
function ctx(label) {
    return {
        globalAlpha: 0.75,
        fillTriangleFan: (...a) => record(label, ...a),
        drawQuads: (a) => record(label, a),
        beginPath: () => record('begin'),
        moveTo: (...a) => record('move', ...a),
        lineTo: (...a) => record('line', ...a),
        stroke: () => record('stroke'),
    };
}
const left = new FacilityFacePainter(ctx('l'), art, project, function (...a) {
    assert.equal(this, undefined);
    record('face', ...a);
    return false;
});
const right = new FacilityFacePainter(ctx('r'), art, project);
for (let i = 0; i < 64; i++) {
    left.paint('one', 4 + i, 17 - i, (i * Math.PI) / 16, 1 + (i % 3) / 7);
    right.paint('one', -8, 22, ((63 - i) * Math.PI) / 16, 0.5);
}
const signature = createHash('sha256')
    .update(JSON.stringify([models, trace]))
    .digest('hex');
assert.equal(signature, '3acf7861491e17bc8a481711d745fccdc244ce7cd2ffb88b5c76071b1b1116d4');
console.log('Facility model capture, fallback and 128 interleaved orientations/data submissions match original.');
