import { DurableObject } from 'cloudflare:workers';
import { createCloudflareRelayAdapter } from '../../.qa-gamekit/game-server-cloudflare.js';
import * as sdk from '../../.qa-gamekit/region-sync.js';
import { createMultiplayerRelayCore } from '../region-relay-core.mjs';
import { readMultiplayerHealth } from '../multiplayer-health.mjs';
import { MULTIPLAYER_TICK_MS } from '../../src/multiplayer-protocol.js';

const relay = createCloudflareRelayAdapter({
    durableObjectBase: DurableObject,
    binding: 'PINMORI_ROOM',
    tickMs: MULTIPLAYER_TICK_MS,
    selectRoom: (_request,env) => ({
        name: env.PINMORI_ROOM_NAME || 'public-world-apac-ne-v1',
        locationHint: env.PINMORI_ROOM_LOCATION_HINT || 'apac-ne',
    }),
    createCore: env => createMultiplayerRelayCore({
        sdk,
        qaCommandStream: env.PINMORI_COMMAND_MODE !== 'off',
        commandMode: env.PINMORI_COMMAND_MODE === 'immediate' ? 'immediate' : 'adaptive',
        onDiagnostics: record => console.log(record),
    }),
    readHealth: readMultiplayerHealth,
    onError: error => console.error('Pinmori relay',error),
});

export class PinmoriRoom extends relay.Room {}
export default relay.worker;
