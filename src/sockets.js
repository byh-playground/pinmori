import { compilePatterns, shape } from './grid-patterns.js';

// Only listed patterns connect. Other placements start a separate socket.
export const SOCKET_SHAPES = Object.freeze({
    socket: shape([0, 0]),
    generator: shape([0, 0], [1, 0]),
    rapidTurret: shape([0, 0], [1, 0], [2, 0]),
    repair: shape([0, 0], [1, 0], [0, 1]),
    capacitorTurret: shape([0, 0], [1, 0], [2, 0], [3, 0]),
    coilTurret: shape([0, 0], [1, 0], [1, 1], [2, 1]),
});

export const {
    canExtend: canExtendSocket,
    classify: socketType,
    nextGroup: nextSocket,
} = compilePatterns(SOCKET_SHAPES);
