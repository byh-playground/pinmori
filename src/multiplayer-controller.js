import { MultiplayerController } from '@gamekit/multiplayer';
import { PINMORI_NETWORK_SETTINGS } from './multiplayer-protocol.js';

// One runtime controller. Reconnects replace the region replica, not these settings.
export const pinmoriMultiplayer = new MultiplayerController(PINMORI_NETWORK_SETTINGS);
