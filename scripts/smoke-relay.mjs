import assert from 'node:assert/strict';
import { once } from 'node:events';
import { registerHooks } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { MULTIPLAYER_PROTOCOL } from '../src/multiplayer-protocol.js';

// Only test the requested Worker. No implicit local server or public player room.
const url = new URL(process.env.RELAY_HEALTH_URL);
const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
assert.ok(url.protocol === 'https:' || (local && url.protocol === 'http:'));
assert.ok(!url.username && !url.password && !url.search && !url.hash && url.pathname === '/health');
if (process.env.GITHUB_ACTIONS) assert.ok(!local);
url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
url.pathname = '/multiplayer';
url.searchParams.set('deployment-check', '1');

registerHooks({
    resolve(spec, context, next) {
        if (spec.startsWith('@game/') || spec.startsWith('@gamekit/')) {
            const dir = spec.startsWith('@game/') ? 'src' : '.qa-gamekit';
            return {
                url: new URL(`../${dir}/${spec.split('/')[1]}.js`, import.meta.url).href,
                shortCircuit: true,
            };
        }
        return next(spec, context);
    },
});
const { MultiplayerSession } = await import('../src/multiplayer-net.js');

async function checkMismatch() {
    const socket = new WebSocket(url);
    const signal = AbortSignal.timeout(15000);
    try {
        const closed = once(socket, 'close', { signal });
        socket.onopen = () => socket.send(JSON.stringify({ type: 'hello', version: 'invalid-' + MULTIPLAYER_PROTOCOL }));
        const [event] = await Promise.race([once(socket, 'message', { signal }), closed]);
        assert.equal(event.type, 'message', 'Relay closed before version validation');
        assert.deepEqual(JSON.parse(event.data), { type: 'error', message: 'Version mismatch' });
        assert.equal((await closed)[0].code, 1008);
    } finally {
        socket.close();
    }
}

await checkMismatch();
let closed;
class ProbeSocket extends WebSocket {
    constructor(endpoint) {
        super(endpoint);
        closed = new Promise(resolve => this.addEventListener('close', resolve, { once: true }));
    }
}
const client = new MultiplayerSession({ url, WebSocketClass: ProbeSocket });
try {
    const signal = AbortSignal.timeout(30000);
    while (!client.connected || client.world.tick < 4) {
        if (client.error) throw client.error;
        await sleep(10, undefined, { signal });
        client.advance(8);
    }
    assert.ok(client.player);
    assert.ok(client.channel.endsWith(':deployment-check'));
} finally {
    client.close();
}
const timeout = AbortSignal.timeout(8000);
const final = await Promise.race([closed, once(timeout, 'abort')]);
assert.equal(final.type, 'close', 'Missing WebSocket close handshake');
assert.notEqual(final.code, 1006, 'Abnormal WebSocket closure');
console.log('Pinmori Worker: version rejection, admission, confirmed play and leave passed');
