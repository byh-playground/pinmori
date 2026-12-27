// Match the game's immutable SDK revision. Use the same verified transport in the CI health probe.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PINMORI_GAMEKIT } from './lib/gamekit-release.mjs';

const root = new URL('../', import.meta.url);
const sdk = new URL('.qa-gamekit/', root);
const html = await readFile(new URL('index.html', root), 'utf8');
const { imports } = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
const pin = imports['@gamekit/transport'].match(/bloom-gamekit@(\d+\.\d+\.\d+)\/transport\.js$/)?.[1];
if (pin !== PINMORI_GAMEKIT.pin) throw Error('Pinmori import map does not match the verified GameKit release');
const manifestHash = PINMORI_GAMEKIT.manifest;

async function verified(file, sha256) {
    const response = await fetch(`https://cdn.jsdelivr.net/gh/byh-playground/bloom-gamekit@${pin}/${file}`, {
        signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw Error(`GameKit ${file}: HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
        throw Error('GameKit SHA-256 mismatch: ' + file);
    }
    return bytes;
}

const files = new Set(['kinematics.js', 'replay.js', 'replay-build.mjs', 'game-server.js', 'game-server-cloudflare.js', 'simulation-host.js', 'simulation-host-worker.js']);
for (const [key, url] of Object.entries(imports)) {
    if (!key.startsWith('@gamekit/')) continue;
    const file = key.slice('@gamekit/'.length) + '.js';
    if (!/^[a-z0-9-]+\.js$/.test(file) || url !== `https://cdn.jsdelivr.net/gh/byh-playground/bloom-gamekit@${pin}/${file}`) {
        throw Error('Unexpected GameKit pin: ' + key);
    }
    files.add(file);
}
const manifest=await verified('manifest.json', manifestHash);
const { modules } = JSON.parse(manifest);
const pwaTool = modules.find((item) => item.file === 'pwa-build.mjs');
const localPwaTool = await readFile(new URL('scripts/vendor/gamekit/pwa-build.mjs', root));
if (!pwaTool || createHash('sha256').update(localPwaTool).digest('hex') !== pwaTool.sha256) {
    throw Error('Vendored PWA generator does not match the verified GameKit release');
}
await mkdir(sdk, { recursive: true });
await writeFile(new URL('manifest.json', sdk), manifest);
await Promise.all([...files].map(async file => {
    const entry = modules.find(item => item.file === file);
    if (!entry) throw Error('Missing GameKit module: ' + file);
    await writeFile(new URL(file, sdk), await verified(file, entry.sha256));
}));
console.log('Verified GameKit', pin, files.size, 'modules');
