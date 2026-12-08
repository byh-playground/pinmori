// Game control and state-transfer envelope; command sequencing is GameKit's responsibility.
export const MULTIPLAYER_PROTOCOL = 'pinmori-expedition-2';
export const MULTIPLAYER_TICK_MS = 100;
export const MULTIPLAYER_CAPACITY = 8;
export const MULTIPLAYER_LIMITS = Object.freeze({ inputDelayTicks: 0, maxBufferedTicks: 120, maxPendingCommands: 128, maxPayloadBytes: 2048 });
export const SNAPSHOT_MARKER = 255;
export const SNAPSHOT_LIMIT = 32 * 1024 * 1024;
export const COMMAND_LIMIT = 2048;
export const REGION_REPORT_INTERVAL = 4;
export const SNAPSHOT_RAW_LIMIT = 128 * 1024 * 1024;
export const MULTIPLAYER_RECOVERY_GRACE_MS = 30000;
export const MULTIPLAYER_RECOVERY_ATTEMPT_MS = 12000;
