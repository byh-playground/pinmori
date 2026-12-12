import { MULTIPLAYER_PROTOCOL } from '../src/multiplayer-protocol.js';

// Public status is identical behind Node or a hosted relay.
export function readMultiplayerHealth(core, env = {}) {
    const {dispatch:_dispatch,...metrics}=core.metrics;
    return {...metrics,protocol:MULTIPLAYER_PROTOCOL,available:env.PINMORI_MULTIPLAYER_ENABLED!=='0',commit:env.BLOOM_RELAY_COMMIT};
}
