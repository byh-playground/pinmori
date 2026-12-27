import { MULTIPLAYER_PROTOCOL } from '../src/multiplayer-protocol.js';

// Public status is identical behind Node or a hosted relay.
export class RelayDeployment {
    static enabled(env) { return env.PINMORI_MULTIPLAYER_ENABLED !== '0'; }
    static health(core, env = {}) {
        const {dispatch:_dispatch,...metrics}=core.metrics;
        return {...metrics,protocol:MULTIPLAYER_PROTOCOL,available:RelayDeployment.enabled(env),commit:env.BLOOM_RELAY_COMMIT};
    }
}
// Existing GameKit readHealth callback and local harness import ABI.
export const readMultiplayerHealth = RelayDeployment.health;
