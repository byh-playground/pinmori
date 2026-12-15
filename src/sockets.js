import { compilePatterns, shape } from './grid-patterns.js';

// Ordered prefixes are buildable. The two block families never share a group.
export const SOCKET_SHAPES = Object.freeze({
    socket: shape([0, 0]),
    orbit: shape([0, 0], [1, 0]),
    capacitorTurret: shape([0, 0], [1, 0], [2, 0]),
    generator: shape([0, 0], [1, 0], [0, 1]),
    missileTurret: shape([0, 0], [1, 0], [2, 0], [3, 0]),
    radar: shape([0, 0], [1, 0], [0, 1], [1, 1]),
    engine: shape([0, 0], [1, 0], [2, 0], [1, 1]),
    coilTurret: shape([0, 0], [1, 0], [1, 1], [2, 1]),
    magnet: shape([0, 0], [0, 1], [0, 2], [1, 2]),
});

export const {
    canExtend: canExtendSocket,
    classify: socketType,
    nextGroup: nextSocket,
} = compilePatterns(SOCKET_SHAPES);
