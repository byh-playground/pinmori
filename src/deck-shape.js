import { OPEN_WORLD } from './world-ecology.js';

export class DeckShape {
    static level(base) { return (base.cols - 4) / 2; }
    static radiusLimit(large) { return large ? OPEN_WORLD.portalClearance / 2 : 1500 / 3; }
}
