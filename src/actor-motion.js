import { deterministicMath as DMath } from './simulation-sdk.js';
// Shared gravity and air friction for physical actors. Heights are world units.
export class ActorMotion {
    static gravity = 1000;
    static airDrag = 0.4;

    static vertical(z, vz, ms, gravity = this.gravity) {
        return z + (vz - gravity * ms / 2000) * ms / 1000;
    }

    // Villages and unit jumps use the same authored apex for a given range.
    static jumpHeight(distance) {
        return distance / 3;
    }

    static launchSpeed(height) {
        return Math.sqrt(2 * this.gravity * height);
    }

    static airFactor(ms, drag = this.airDrag) {
        return Math.max(0, 1 - drag * ms / 1000);
    }

    // Integrate old-velocity-first air damping, just as the unit contact
    // solver does. Only the last, fractional step stops exactly on landing.
    static airTravel(ms, stepMs) {
        const steps = Math.floor(ms / stepMs);
        const factor = this.airFactor(stepMs);
        const factorN = DMath.pow(factor, steps);
        return (stepMs * (1 - factorN) / (1 - factor) + (ms - steps * stepMs) * factorN) / 1000;
    }
}
