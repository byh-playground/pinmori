import { createDuelAI } from '@game/duel-ai';
import { acceptsBattleCommand } from './multiplayer-protocol.js';
import { createGame, duelPlayer, stepGame } from '@game/sim';

export function createLocalDuel(seed = crypto.getRandomValues(new Uint32Array(1))[0]) {
    const index = 0;
    const world = createGame({ mode: 'duel', seed });
    const chooseOpponentCommands = createDuelAI();

    return {
        local: true,
        index,
        get world() {
            return world;
        },
        get player() {
            return duelPlayer(world, index);
        },
        get confirmedResult() {
            return world.duel.result;
        },
        advance(playerCommands = []) {
            if (world.status !== 'playing') return;
            const commands = playerCommands.filter(acceptsBattleCommand)
                .map((command) => ({ ...command, playerIndex: index }));
            for (const command of chooseOpponentCommands(world)) {
                commands.push({ ...command, playerIndex: 1 });
            }
            stepGame(world, commands);
        },
    };
}
