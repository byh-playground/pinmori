import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { PINMORI_GAMEKIT as GAMEKIT } from '../../src/gamekit-release.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const gameKitPin = GAMEKIT.pin;

function digest(bytes) {
    return createHash('sha256').update(bytes).digest('hex');
}
export async function buildExpeditionAssets(
    sdkDir,
    { includePoseReader = false, replayOnly = false } = {},
) {
    const manifest = await readFile(resolve(sdkDir, 'manifest.json'));
    if (digest(manifest) !== GAMEKIT.manifest) {
        throw Error(
            'Expected verified GameKit simulation release ' + GAMEKIT.pin,
        );
    }
    const hashes = new Map(
        JSON.parse(manifest).modules.map(({ file, sha256 }) => [file, sha256]),
    );
    const known = new Map();
    async function readSdk(file) {
        if (!/^[a-z0-9-]+[.]js$/.test(file) || !hashes.has(file)) {
            throw Error('Unexpected GameKit module: ' + file);
        }
        if (known.has(file)) return known.get(file);
        const bytes = await readFile(resolve(sdkDir, file));
        if (digest(bytes) !== hashes.get(file))
            throw Error('GameKit hash mismatch: ' + file);
        known.set(file, bytes);
        return bytes;
    }

    const raw = await readFile(resolve(ROOT, 'index.html'), 'utf8');
    const { imports } = JSON.parse(
        raw.match(/<script type="importmap">([\s\S]*?)<\/script>/u)[1],
    );
    const aliases = {
        name: 'pinmori-expedition-aliases',
        setup(bundle) {
            bundle.onResolve({ filter: /^@game\// }, ({ path }) => {
                const entry = imports[path];
                if (
                    !/^[.][/](?:src[/])[a-z0-9-]+[.]js(?:[?]release=[0-9a-f]+)?$/u.test(
                        entry,
                    )
                ) {
                    throw Error('Unexpected Pinmori module: ' + path);
                }
                return { path: resolve(ROOT, entry.split('?')[0]) };
            });
            bundle.onResolve({ filter: /^@gamekit\// }, ({ path }) => {
                const file = path.slice('@gamekit/'.length) + '.js';
                return {
                    path: resolve(sdkDir, file),
                    namespace: 'pinmori-verified-sdk',
                };
            });
            bundle.onLoad(
                { filter: /[.]js$/, namespace: 'pinmori-verified-sdk' },
                async ({ path }) => ({
                    contents: await readSdk(
                        path.slice(dirname(path).length + 1),
                    ),
                }),
            );
        },
    };

    async function bundle(entry) {
        const { outputFiles, metafile } = await build({
            absWorkingDir: ROOT,
            entryPoints: ['src/' + entry + '.js'],
            bundle: true,
            format: 'esm',
            minify: true,
            write: false,
            metafile: true,
            define: { 'import.meta.pinmoriBundledSdk': 'true' },
            plugins: [aliases],
        });
        if (
            outputFiles.length !== 1 ||
            Object.values(metafile.outputs).some(
                ({ imports }) => imports.length,
            )
        )
            throw Error(
                'The expedition entry must be one self-contained module: ' +
                    entry,
            );
        return outputFiles[0].contents;
    }
    if (replayOnly) {
        const program = new TextDecoder().decode(await bundle('expedition-player'));
        // The game SDK resolves as local microtasks before the first message task.
        return '(async()=>{\n' + program + '\n})();';
    }
    return {
        runtime: await bundle('expedition-runtime'),
        worker: {
            bytes: await readSdk('simulation-host-worker.js'),
            sha256: hashes.get('simulation-host-worker.js'),
        },
        host: {
            bytes: await readSdk('simulation-host.js'),
            sha256: hashes.get('simulation-host.js'),
        },
        ...(includePoseReader && { poses: await bundle('expedition-poses') }),
    };
}
