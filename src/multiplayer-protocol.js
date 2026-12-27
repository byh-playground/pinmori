import { validPart } from './body-layout.js';
import { FacilityRecipe } from './rect-build.js';

// Game control and state-transfer envelope; command sequencing is GameKit's responsibility.
export const PINMORI_NETWORK_SETTINGS = Object.freeze({
    protocol:'pinmori-expedition-38',
    tickRate:10,
    topology:'star-command',
    profile:'interpolated',
    capacity:8,
    inputLimits:Object.freeze({ inputDelayTicks:0, maxPlayers:256, maxBufferedTicks:120, maxPendingCommands:128, maxPayloadBytes:2048 }),
});
export const MULTIPLAYER_PROTOCOL = PINMORI_NETWORK_SETTINGS.protocol;
export const MULTIPLAYER_TICK_MS = 1000 / PINMORI_NETWORK_SETTINGS.tickRate;
export const MULTIPLAYER_CAPACITY = PINMORI_NETWORK_SETTINGS.capacity;
export const MULTIPLAYER_LIMITS = PINMORI_NETWORK_SETTINGS.inputLimits;
export const SNAPSHOT_MARKER = 255;
export const SNAPSHOT_LIMIT = 32 * 1024 * 1024;
export const COMMAND_LIMIT = 2048;
export const REGION_REPORT_INTERVAL = 4;
export const SNAPSHOT_RAW_LIMIT = 128 * 1024 * 1024;
export const MULTIPLAYER_RECOVERY_GRACE_MS = 30000;
export const MULTIPLAYER_RECOVERY_ATTEMPT_MS = 12000;

// A live observer starts from a checkpoint and retains only this recent tail.
export const LIVE_JOIN_TAIL_TICKS = 80;
export const LIVE_JOIN_TAIL_PACKETS = 96;
export const LIVE_JOIN_TAIL_BYTES = 2 * 1024 * 1024;
export const LIVE_JOIN_WINDOW_MS = 18000;
export const LIVE_JOIN_CAPTURE_MS = 6000;

// Filter submissions and received payloads alike. The simulation still checks
// ownership, capacity and placement against the state at the command's tick.
export class ExpeditionProtocol {
    static #commands = new Set([
        'move', 'attack', 'recall', 'demolish', 'moveFacility',
        'expand-village', 'repair', 'portal', 'rebuild', 'village-jump-aim', 'village-jump', 'village-jump-cancel',
    ]);

    static privateExpedition(channel) {
        return typeof channel === 'string' && /^private-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(channel);
    }
    static acceptsExpeditionCommand(command) {
        if (command?.type === 'buildRect') {
            const { col, row, w, h, buildingType } = command;
            return Number.isSafeInteger(col) && col >= 0 && Number.isSafeInteger(row) && row >= 0 &&
                FacilityRecipe.types(w, h).includes(buildingType);
        }
        if (command?.type === 'attack' && command.targetPart != null &&
            !validPart(command.targetPart)) return false;
        return ExpeditionProtocol.#commands.has(command?.type);
    }
}

// Existing protocol API for external/versioned importers. The class owns the
// actual predicates; the aliases are the same static methods, not copies.
export const privateExpedition = ExpeditionProtocol.privateExpedition;
export const acceptsExpeditionCommand = ExpeditionProtocol.acceptsExpeditionCommand;

// Local and relay intents are checked here, not separately in menu/worker code.
export const EXPEDITION_MANAGEMENT_COMMANDS = new Set([
    'buildRect', 'demolish', 'expand-village', 'moveFacility', 'repair',
]);
