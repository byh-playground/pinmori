// Publish exactly the simulation graph verified by prepare:relay. World selects a
// game-owned bundle by product version, and never rebuilds this game's rules.
import { execFileSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { publishReplay, buildReplay } from '../.qa-gamekit/replay-build.mjs';
import { buildExpeditionAssets } from './lib/expedition-build.mjs';
import { PINMORI_GAMEKIT } from './lib/gamekit-release.mjs';

const root = resolve(import.meta.dirname, '..');
const sdk = resolve(root, '.qa-gamekit');
const entry = await buildExpeditionAssets(sdk, { replayOnly: true });
// Inspect the linked worker as well as the game sources, so a new indirect
// dependency cannot silently reintroduce a host-specific math function.
const unsafe = entry.match(
    /\bMath\.(?:acos|acosh|asin|asinh|atan|atanh|atan2|cbrt|cos|cosh|exp|expm1|hypot|log|log1p|log2|log10|pow|random|sin|sinh|tan|tanh)\(/,
);
if (unsafe) throw Error('Host math in replay worker: ' + unsafe[0]);
const hooks = registerHooks({
    resolve(spec, context, next) {
        if (spec.startsWith('@game/'))
            return { url: pathToFileURL(resolve(root, 'src', spec.slice(6) + '.js')).href, shortCircuit: true };
        if (spec.startsWith('@gamekit/'))
            return { url: pathToFileURL(resolve(sdk, spec.slice(9) + '.js')).href, shortCircuit: true };
        return next(spec, context);
    },
});
const { CONFIG } = await import('../src/sim.js');
const { SIMULATION } = await import('../src/expedition-replay.js');
hooks.deregister();

const test = process.argv.includes('--test');
const options = {
    directory: test ? resolve(process.argv[3]) : resolve(root, 'dist/replay'),
    gameId: 'pinmori',
    version: CONFIG.version,
    firstVersion: '0.66.0',
    simulationVersion: SIMULATION,
    sdk: PINMORI_GAMEKIT.distCommit,
    revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
    entry,
};
if (test) await buildReplay(options);
else await publishReplay(options);
console.log('Pinmori replay', CONFIG.version, SIMULATION);
