import assert from 'node:assert/strict';
import './lib/game-imports.mjs';
const { giantEncounter } = await import('../src/debug-campaign.js');
const { GIANTS, giantId } = await import('../src/giants.js');
const { restoreGame, stepGame } = await import('@game/sim');

for (const key of Object.keys(GIANTS)) {
    const id = Number(key);
    const scene = giantEncounter(id);
    const s = restoreGame(scene.save);
    const boss = s.units.find(u=>u.boss && giantId(u) === id);
    assert(boss);
    const target = { type: 'move', x: boss.x, y: boss.y };
    const signature = GIANTS[id].pattern.id;
    let warned = false;
    for (let tick = 0; tick < 120 && s.status === 'playing'; tick++) {
        stepGame(s, tick ? [] : [target]);
        if (boss.bossAction?.id === signature) warned = true;
        if (boss.bossCooldowns?.[signature]) break;
    }
    assert(warned && boss.bossCooldowns?.[signature], GIANTS[id].name + ' missed signature');
    assert(!boss.special);
    if(!GIANTS[id].pattern.activeMs) assert(boss.attackMs>0);
    console.log(id, GIANTS[id].name, signature, 'PASS');
}
