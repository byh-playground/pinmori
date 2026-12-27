import assert from 'node:assert/strict';
import './lib/game-imports.mjs';

const { GIANTS } = await import('../src/giants.js');
const { GiantMotion } = await import('../src/giant-motion.js');
const { GiantShadow } = await import('../src/giant-shadow.js');
const { project } = await import('../src/art.js');

const lighting = { queue: () => ({}) };
function sample(id, z = 0, flip = false, tailLift = 0) {
    const actor = { x: 510, y: 1730, scale: 2.5, dir: 0, z, airborne: z > 0, now: 0 };
    if (id === 5) actor.chain = Array.from({ length: 6 }, (_, i) => ({
        x: actor.x - (i + 1) * actor.scale * 9, y: actor.y, z: i === 5 ? z + tailLift : z, dir: 0,
    }));
    const rig = new GiantMotion(id).pose(actor, flip, lighting);
    const ground = project(actor.x, actor.y);
    const alpha = .83, calls = [];
    const renderer = {
        ctx: { globalAlpha: alpha },
        sprite(name, x, y, w, h) {
            assert.equal(name, 'shadow');
            assert([x,y,w,h].every(Number.isFinite) && w > 0 && h > 0);
            assert(this.ctx.globalAlpha > 0 && this.ctx.globalAlpha <= alpha);
            calls.push({x,y,w,h,alpha:this.ctx.globalAlpha});
        },
    };
    const pose = { rig, magnitude: actor.scale, flip, sx: ground.x, tilt: 0, squash: 1 };
    new GiantShadow(renderer).draw( pose, actor, ground);
    assert.equal(renderer.ctx.globalAlpha, alpha);
    return { rig, ground, calls };
}
function at(calls, p) {
    const { x, y } = project(p.x,p.y);
    return calls.find(c => Math.hypot(c.x - x,c.y - y) < .001);
}
for (const id of Object.keys(GIANTS).map(Number)) {
    const grounded = sample(id);
    const air = sample(id, 120);
    const [near] = grounded.calls;
    const [high] = air.calls;
    assert(high.alpha < near.alpha && high.w > near.w);
    // Height changes diffuse attenuation, never the position on the board.
    assert.equal(high.x,near.x);
    assert.equal(high.y,near.y);
    if (grounded.rig.legs) {
        for (const leg of grounded.rig.legs) assert(at(grounded.calls,leg.end));
        assert.equal(air.calls.length,1);
    } else if (id === 5) {
        const raised = sample(id, 0, false, 20);
        assert.equal(raised.calls.length,grounded.calls.length - 4);
        for (const { link } of raised.rig.links) {
            assert(at(raised.calls,link));
            for (const { end } of link.legs) assert.equal(Boolean(at(raised.calls,end)),link.part !== 6);
        }
        assert.equal(air.calls.length,7);
    } else if ([1,11,12,15].includes(id)) {
        assert(grounded.calls.length > 1);
        assert.equal(air.calls.length,1);
        const mirrored = sample(id,0,true);
        grounded.calls.forEach(({x},i) => {
            assert(Math.abs(x + mirrored.calls[i].x - 2*grounded.ground.x) < 1e-6);
        });
    } else {
        assert.equal(grounded.calls.length,1);
    }
}
console.log('All 16 giant shadows: contact, independent tail lift, hover, mirroring, altitude and alpha PASS');

await import('./visual-ownership-smoke.mjs');
