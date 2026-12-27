import { CHALLENGES } from '../../src/challenges.js';

// These scenarios test paid construction and combat after the player has
// completed all challenges. Lock and progress tests use fresh players.
export function completedChallenges(village) {
    village.stats.challenges.unlocked = Object.keys(CHALLENGES);
}
