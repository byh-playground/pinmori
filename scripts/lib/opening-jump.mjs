// Shared input sequence for fresh expeditions. Tick numbers precede stepGame.
export function openingJump(state) {
    if (state.tick === 18) return { type: 'village-jump', heldMs: 1500 };
    if (state.tick !== 3) return;
    const distance = unit => Math.hypot(state.base.x - unit.x, state.base.y - unit.y);
    const target = state.units.filter(unit => unit.spawnOrigin)
        .sort((a, b) => distance(a) - distance(b))[1];
    if (!target) throw Error('Missing opening encounter');
    return { type: 'village-jump-aim', x: target.x, y: target.y };
}
