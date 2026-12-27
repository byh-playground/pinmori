import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const { CentipedeMotion } = await import('../src/centipede-motion.js');
const { unitBodyScale } = await import('../src/campaign-encounters.js');
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const near = (a, b) => assert(Math.abs(a - b) < 1e-7, a + ' vs ' + b);
const { ArticulatedBody } = await import('../src/articulated-body.js');
const spec = ArticulatedBody.spec({ type: 'charger', boss: true, giant: 5, level: 1 });
const start = { x: 5000, y: 32000, scale: 1.17 * unitBodyScale(1, true), dir: 0, now: 0, z: 0 };

// Feed the rig explicit poses on a straight or circular track. It must
// use the specified collision centres even when the tail moves by itself.
function path(now, speed, turn) {
    const seconds = now / 1000;
    const radius = turn && speed / turn;
    const step = spec.spacing;
    function body(i) {
        const dir = turn * seconds - (turn ? i * 2 * Math.asin(step / (2 * radius)) : 0);
        return {
            x: start.x + (turn ? radius * Math.sin(dir) : speed * seconds - step * i),
            y: start.y + (turn ? radius * (1 - Math.cos(dir)) : 0),
            dir, z: 0, taper: spec.taper(i),
        };
    }
    return { ...start, now, ...body(0), chain: Array.from({length: 6}, (_, i) => body(i + 1)) };
}
function validate(links, pose) {
    assert.equal(links.length, 7);
    for (const [i, segment] of links.entries()) {
        const body = i ? pose.chain[i-1] : pose;
        assert.equal(segment.part, i);
        near(segment.x, body.x);
        near(segment.y, body.y);
        near(segment.elevation, body.z);
        near(segment.dir, body.dir);
        assert.equal(segment.legs.length, 4);
        if (!body.z) assert(segment.legs.filter(f => f.end.z === 0).length >= 2);
        for (const { root, joint, end } of segment.legs) {
            near(distance(root, joint), 5.8 * segment.taper * pose.scale);
            near(distance(joint, end), 6.8 * segment.taper * pose.scale);
            assert(end.z >= body.z && joint.z > body.z);
        }
    }
}

// Turn radii stay wider than the link spacing, as the physics chain
// guarantees; a tighter synthetic circle has no real link positions.
for (const [speed, turn] of [[150, 0], [360, 0], [300, 2], [360, 3]]) {
    const solver = new CentipedeMotion();
    let pose = path(0, speed, turn);
    let previous = solver.update(pose);
    const stepped = new Set();
    for (let i = 1; i <= 180; i++) {
        pose = path(i * 1000 / 60, speed, turn);
        const current = solver.update(pose);
        validate(current, pose);
        for (const [index, chip] of current.entries()) {
            for (const [pin, leg] of chip.legs.entries()) {
                const last = previous[index].legs[pin].end;
                if (leg.end.z > 0) stepped.add(index * 4 + pin);
                else if (!last.z) near(distance(last, leg.end), 0);
            }
        }
        previous = current;
    }
    assert.equal(stepped.size, 28);
    // A re-render of an unchanged tick must not advance a foot or a joint.
    assert.deepEqual(solver.update(pose), previous);
    for (let i = 0; i < 30; i++) {
        pose.now += 20;
        solver.update(pose);
    }
    const rested = solver.update(pose);
    const brace = solver.update({ ...pose, attack: 1, now: pose.now + 150 });
    assert(brace[0].z > rested[0].z);
    for (let i = 0; i < rested.length; i++) {
        for (const [pin, { end }] of rested[i].legs.entries()) {
            assert.equal(end.z, 0);
            near(distance(end, brace[i].legs[pin].end), 0);
        }
    }
}

const solver = new CentipedeMotion();
const input = path(0, 150, 0);
const idle = solver.update(input);
const lifted = structuredClone(input);
lifted.now = 100;
Object.assign(lifted.chain[5], { x: lifted.chain[5].x + 4, y: lifted.chain[5].y - 10, z: 12 });
const after = solver.update(lifted);
validate(after, lifted);
assert.deepEqual(idle.slice(0, 6), after.slice(0, 6));
assert(after[6].legs.every(f => f.end.z > 12));
const landed = solver.update({ ...input, now: 200 });
validate(landed, input);
assert(landed.every(link => link.legs.every(f => f.end.z === 0)));
for (const p of [input, { ...input, now: 80, y: 500 }, { ...input, now: 150, scale: 4 }]) {
    assert.deepEqual(solver.update(p), new CentipedeMotion().update(p));
}
console.log('Chip Centipede: real collision positions, 28 alternating pins, turn/charge contact, independent tail lift and reset PASS');

// Exercise the worker pose codec and the same interpolation schema as a
// direct frame. Head stays still while the tail is struck and launched.
const { createGame, stepGame, TIME } = await import('@game/sim');
const { collectWorldPoses } = await import('../src/world-pose-source.js');
const { ExpeditionPoseCodec, EXPEDITION_POSE_BYTES } = await import('../src/expedition-poses.js');
const { PresentationRuntime } = await import('@gamekit/multiplayer');
const scene = createGame({ seed: 271828 });
// Habitat bosses sleep outside the opening chunk. Move the observation
// party to the first habitat so the real boss wakes through board runtime.
const habitat = scene.openWorld.boards[0].ecology.habitats[0];
const dx = habitat.home.x - 1000 - scene.base.x, dy = habitat.home.y - scene.base.y;
scene.base.x += dx; scene.base.y += dy;
for (const unit of scene.units) {
    unit.x += dx; unit.y += dy; unit.homeX += dx; unit.homeY += dy;
}
stepGame(scene);
const boss = scene.units.find(u => u.boss);
assert(boss, 'habitat boss did not wake');
Object.assign(boss, { boss: true, giant: 5, type: 'charger', level: 1, dir: 0 });
ArticulatedBody.of(boss).initialize();
const key = 'unit:' + boss.id;
const bytes = new Uint8Array(EXPEDITION_POSE_BYTES);
const runtimes = [0, 1].map(() => new PresentationRuntime({ stepMs: TIME.stepMs, delayMs: TIME.stepMs }));
const tail = boss.chain.at(-1);
const from = { ...tail };
for (let i = 0; i < 2; i++) {
    scene.tick = i;
    scene.elapsedMs = i * TIME.stepMs;
    tail.dir = i ? -3 : 3;
    tail.y = from.y + i * 8;
    tail.z = i * 6;
    const reset = !i;
    ExpeditionPoseCodec.write(bytes, { state: scene, revision: 1, reset });
    const packet = ExpeditionPoseCodec.read(bytes);
    const decoded = packet.entities.find(e => e.id === key).source;
    assert(Array.isArray(decoded.chain));
    assert.equal(decoded.chain.length, 6);
    assert.equal(decoded.chain[5].y, tail.y);
    assert.equal(decoded.chain[5].z, tail.z);
    const direct = [];
    collectWorldPoses(scene, reset, () => true, (source, type, prefix) => {
        if (source === boss) direct.push({ source, type, generation: 0, id: prefix + source.id });
    });
    runtimes[0].capture({ ...packet, entities: direct }, scene.elapsedMs);
    runtimes[1].capture(packet, scene.elapsedMs);
}
const samples = runtimes.map(runtime => runtime.frame(TIME.stepMs * 1.5).sample(key, 0));
for (const sample of samples) {
    assert(Array.isArray(sample.chain));
    const offset = sample.chain[5];
    near(sample.x, boss.x);
    near(sample.y, boss.y);
    near(offset.y, from.y + 4);
    near(offset.z, 3);
    near(Math.abs(offset.dir), Math.PI);
    const pose = { ...sample, scale: start.scale, now: 50 };
    validate(new CentipedeMotion().update(pose), pose);
}
assert.deepEqual(samples[0].chain, samples[1].chain);
console.log('Chip Centipede: direct and worker captures interpolate all links independently PASS');

// Real pick logic must preserve physical order even though rendering sorts
// the plates by projected depth, and the authoritative tail may be ahead.
const { GameRenderer } = await import('../src/renderer.js');
const { project } = await import('@game/art');
const shown = samples[1];
const view = {
    giantMotion: new Map(), actorDirection: {}, beamTips: new Map(),
    art: { giantLighting: { queue: () => ({}) } },
    deckPickFrame: { source: scene, timeMs: 50 },
    displaySource: scene,
    displayState: { units: [shown], villages: [], elapsedMs: 50 },
    deckPickView: { camera: { zoom: 1 }, worldToScreenInto: project },
    sees: () => true,
};
const rig = GameRenderer.prototype.prepareUnit.call(view, shown, project(shown.x, shown.y), 50).rig;
for (const { link, x, y } of rig.links) {
    const picked = GameRenderer.prototype.pickHostile.call(view, scene, x, y);
    assert.equal(picked.id, boss.id);
    assert.equal(picked.part, link.part);
    const body = link.part === 0 ? boss : boss.chain[link.part - 1];
    near(picked.x, body.x);
    near(picked.y, body.y);
}
assert.equal(rig.links.length, 7);
assert.equal(Object.hasOwn(boss, 'part'), false);
console.log('Chip Centipede: all 7 clickable centres preserve the authoritative part and attack position PASS');
