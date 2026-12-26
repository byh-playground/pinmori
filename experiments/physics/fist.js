import { solveTwoBone } from '../../.qa-gamekit/kinematics.js';
import { fistPose as pose } from '../../src/machine-fist.js';
export { FIST_HIT, FIST_SIZE } from '../../src/machine-fist.js';
export const fistPose = (player, phase, aim) => pose(player, phase, aim, solveTwoBone);
