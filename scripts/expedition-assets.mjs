import { resolve } from 'node:path';
import { buildPwaSimulationAssets } from './vendor/gamekit/pwa-build.mjs';
import { buildExpeditionAssets, gameKitPin } from './lib/expedition-build.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const check = process.argv.slice(2).includes('--check');
const { host, worker, runtime } = await buildExpeditionAssets(
    resolve(process.env.PINMORI_GAMEKIT_DIR || resolve(ROOT, '.qa-gamekit')),
);
const { changed } = await buildPwaSimulationAssets({
    out: ROOT,
    assetDirectory: 'pwa/expedition',
    entry: 'pwa/expedition/index.js',
    runtime,
    host,
    worker,
    check,
});
console.log(
    'Verified expedition browser assets',
    gameKitPin,
    changed.length ? changed : '',
);
