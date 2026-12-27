import { solveTwoBone } from '../../.qa-gamekit/kinematics.js';
import { FistPose } from '../../src/machine-fist.js';
export { FIST_HIT, FIST_SIZE } from '../../src/machine-fist.js';
export const fistPose = (player, phase, aim) => FistPose.solve(player, phase, aim, solveTwoBone);
