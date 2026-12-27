// Coordinates are in the moving deck's local frame. +X is the nose.
export class MachineMounts {
    static #vertical = Object.freeze({ x: 171, r: 46, halfWidth: 17, z: 48 });
    static #pair(offset) { return Object.freeze({ x: 155, offset, r: 40, z: 31 }); }
    static #close = MachineMounts.#pair(40);
    static #split = MachineMounts.#pair(59);
    static horizontal(parts) { return parts.vertical ? MachineMounts.#split : MachineMounts.#close; }
    static #claw = Object.freeze({ x: 183, w: 62, h: 107, closed: 18 });
    // Positive rotation follows local +X toward +Y (or +Z for rollers).
    // Reduced motion changes drawing only, never contact velocity.
    static #rotorRate = Object.freeze({
        saw: 7, vertical: 6.2, drum: 8, ring: 2.8, bar: Math.PI * 5,
    });
    static get vertical() { return MachineMounts.#vertical; }
    static get claw() { return MachineMounts.#claw; }
    static get rotorRate() { return MachineMounts.#rotorRate; }
}
// Existing physics and presentation imports share these same immutable records.
export const vertical = MachineMounts.vertical;
export const horizontal = MachineMounts.horizontal;
export const clawMount = MachineMounts.claw;
export const rotorRate = MachineMounts.rotorRate;
