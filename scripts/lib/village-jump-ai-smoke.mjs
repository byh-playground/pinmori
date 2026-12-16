import assert from 'node:assert/strict';

const { applyCommand, CONFIG, createGame, stepGame } = await import('@game/sim');
const { createBrain, villageCommands } = await import('@game/village-ai');
const { VILLAGE_JUMP, VillageJump } = await import('@game/village-jump');

// Keep real squads, board collision and the campaign clock; arrange two visible
// opponents to probe attack and withdrawal decisions predictably.
const game = createGame({ seed: 271828 });
for (let i = 0; i < 40; i++) stepGame(game);
const village = game.villages[0];
const { base } = village;
const { x, y } = base;
base.heading = 0;
const own = game.units.filter((unit) => unit.villageId === village.id);
const opponents = game.units.filter((unit) => unit.villageId !== village.id);
assert(opponents.length >= 2);
for (const [i, unit] of own.entries()) Object.assign(unit, { x: x - 190, y: y + (i - 4) * 15 });
for (const [i, unit] of opponents.entries())
    Object.assign(unit, i < 2 ? { x: x + 520, y: y + (i - 0.5) * 55 } : { x: 39000, y: 39000 });

const brain = () => createBrain('rotor', 7, 650);
const aim = (jumpAllowed) =>
    villageCommands(village, brain(), { jumpAllowed }).find(({ type }) => type === 'village-jump-aim');
const validHold = (command) =>
    command && Number.isInteger(command.releaseAfterMs) &&
    command.releaseAfterMs >= VILLAGE_JUMP.minChargeMs && command.releaseAfterMs <= VILLAGE_JUMP.maxChargeMs;

const attack = aim(() => true);
assert(validHold(attack) && attack.x > x, 'Favorable observed group admits an aimed jump');
assert.equal(aim(() => false), undefined, 'Unsafe geometry does not issue an aim');
assert.equal(aim(), undefined, 'No capability outside the supported AI lane');
base.jumpReadyMs = village.elapsedMs + CONFIG.timing.simulationStepMs;
assert.equal(aim(() => true), undefined, 'Recovery prevents a new aim');
delete base.jumpReadyMs;

base.hp = base.maxHp / 4;
for (const [i, unit] of opponents.slice(0, 2).entries())
    Object.assign(unit, { x: x - 230, y: y + (i - 0.5) * 70 });
const retreat = aim(() => true);
assert(validHold(retreat) && retreat.x > x, 'Low-health village jumps away from observed opponents');

// Use a brain on an attached village without advancing its autonomous policy.
// Aim, release, trajectory and recovery still run through the actual command system.
village.brain = brain();
applyCommand(village, retreat);
assert(base.jumpAim && !base.jump, 'Aimed AI charge does not leap immediately');
const releaseAt = base.jumpAim.releaseAtMs;
const latestRelease = releaseAt + CONFIG.timing.simulationStepMs;
for (let tick = 0; tick < 20 && !base.jump && village.elapsedMs <= latestRelease; tick++) {
    stepGame(game);
    if (village.elapsedMs < releaseAt)
        assert(!base.jump, 'AI does not launch before its chosen charge');
}
assert(base.jump && village.elapsedMs >= releaseAt && village.elapsedMs <= latestRelease);
const landingDeadline = base.jump.startedMs + VillageJump.duration(base.jump) + CONFIG.timing.simulationStepMs;
for (let tick = 0; tick < 30 && base.jump && village.elapsedMs <= landingDeadline; tick++) stepGame(game);
assert(!base.jump && base.x > x + 100, 'AI jump lands away from the threat');
assert(base.jumpReadyMs > village.elapsedMs && !aim(() => true), 'Authoritative landing starts recovery');
console.log('Village jump AI attack, withdrawal, charge and recovery: OK');
