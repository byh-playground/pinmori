// A defeat objective and its guaranteed field encounter share one record.
// "board" is the first board with a suitable budget and "rank" its site tier.
// The starter tier (0) is never repurposed, and the ordinary generator may
// still roll these facilities elsewhere.
export const CHALLENGE_TARGETS = Object.freeze([
    { type: 'shieldHall', rank: 1, board: 0 },
    { type: 'orbit', rank: 1, board: 0 },
    { type: 'piercerHall', rank: 1, board: 0 },
    { type: 'missileTurret', rank: 1, board: 0 },
    { type: 'bomberHall', rank: 2, board: 1, withoutLosses: true },
    { type: 'vertical', rank: 2, board: 4 },
]);

// Each leader belongs to that board's roster. Other groups retain their
// normal boss rolls; no giant is staged on the first board.
export const GIANT_LEADERS = Object.freeze([null, 'melee', 'ranged', 'shield', 'artillery', 'piercer']);

export function assignChallengeSites(byDepth, boardId) {
    const selected = new Set();
    for (const {type, rank, board} of CHALLENGE_TARGETS) {
        if (boardId < board) continue;
        const site = byDepth.find(({v}) => v.rank === rank && !selected.has(v.id));
        if (!site) throw new Error('No eligible village for ' + type);
        site.v.specialty = type;
        selected.add(site.v.id);
    }
}
