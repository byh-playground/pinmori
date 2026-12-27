import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const sdk = process.env.PINMORI_GAMEKIT_DIR || resolve(root, '.qa-gamekit');
registerHooks({
    resolve(spec, context, next) {
        if (!spec.startsWith('@game/') && !spec.startsWith('@gamekit/')) return next(spec, context);
        const folder = spec.startsWith('@game/') ? resolve(root, 'src') : sdk;
        return { url: pathToFileURL(resolve(folder, spec.split('/')[1] + '.js')).href, shortCircuit: true };
    },
});

// Use the normal duel opening without a treasury injection or a forced loadout.
// A passive opponent isolates income and equipment choices on a fixed board.
const { createGame, stepGame, duelPlayer, CONFIG } = await import('../src/sim.js');
const { createDuelAI } = await import('../src/duel-ai.js');
const seeds = process.argv.slice(2).map(Number);
if (!seeds.length) seeds.push(271828, 42, 11, 8);
for (const seed of seeds) {
    const world = createGame({ mode: 'duel', seed });
    const player = duelPlayer(world, 1);
    const choose = createDuelAI();
    const purchases = [];
    for (let i = 0; i < 300 * CONFIG.tickRate && world.status === 'playing'; i++) {
        const commands = choose(world);
        for (const command of commands) {
            if (command.type !== 'buildRect') continue;
            const type = command.buildingType;
            assert(player.resources.parts >= CONFIG.buildings[type].cost.parts);
            purchases.push({ second: i / CONFIG.tickRate, type });
        }
        stepGame(
            world,
            commands.map((c) => ({ ...c, playerIndex: 1 })),
        );
    }
    console.log(
        JSON.stringify({
            seed,
            earned: player.stats.partsCollected,
            remaining: player.resources.parts,
            purchases,
            equipped: player.buildings
                .filter((b) => CONFIG.buildings[b.type].machine && b.progress === 1)
                .map((b) => b.type),
        }),
    );
}
