// Coordinates are in the moving deck's local frame. +X is the nose.
export const vertical = Object.freeze({ x: 171, r: 46, halfWidth: 17, z: 48 });
const pair = (offset) => Object.freeze({ x: 155, offset, r: 40, z: 31 });
const close = pair(40);
const split = pair(59);
export const horizontal = (parts) => (parts.vertical ? split : close);

export const clawMount = Object.freeze({ x: 183, w: 62, h: 107, closed: 18 });
