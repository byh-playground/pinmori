import { CampaignBoards } from '../../src/board-runtime.js';

// Shared input sequence for fresh expeditions. Tick numbers precede stepGame.
// The first jump lands by the survey vein; the village then closes to jump
// range of the weak opening village, lands on its garrison, defeats it and
// returns to the vein so workers can fund the ram.
export function openingJump(state) {
    if (![3, 18, 60, 100, 115, 140, 320].includes(state.tick)) return;
    if (state.tick === 320) {
        const mine = CampaignBoards.definition(state).jumpMine;
        return { type: 'move', x: mine.x, y: mine.y };
    }
    const opening = state.villages.find(village => village.opening);
    if (!opening) throw Error('Missing opening village');
    if (state.tick === 3 || state.tick === 100)
        return { type: 'village-jump-aim', x: opening.base.x, y: opening.base.y };
    if (state.tick === 18) return { type: 'village-jump', heldMs: 1500 };
    if (state.tick === 60) {
        const dx = state.base.x - opening.base.x, dy = state.base.y - opening.base.y;
        const distance = Math.hypot(dx, dy);
        return {
            type: 'move',
            x: opening.base.x + dx / distance * 1300,
            y: opening.base.y + dy / distance * 1300,
        };
    }
    if (state.tick === 115) return { type: 'village-jump', heldMs: 1300 };
    if (state.tick === 140)
        return { type: 'attack', x: opening.base.x, y: opening.base.y, targetId: opening.id };
}
