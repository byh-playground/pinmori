import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const GAMEKIT = Object.freeze({
    pin: '6314b06d3020c8ecad3f5a97210c2b9655db2c21',
    manifest:
        '0c405d1a5611c8c8c2dfdb323b8850b1ee8e34b440e0673f0054bd35471baad6',
});
export const gameKitPin = GAMEKIT.pin;

function digest(bytes) {
    return createHash('sha256').update(bytes).digest('hex');
}
function immutableAsset(stem, bytes) {
    return { name: stem + '-' + digest(bytes) + '.js', bytes };
}
export async function buildExpeditionAssets(
    sdkDir,
    { includePoseReader = false } = {},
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
        return immutableAsset(entry, outputFiles[0].contents);
    }
    return {
        runtime: await bundle('expedition-runtime'),
        worker: immutableAsset(
            'simulation-host-worker',
            await readSdk('simulation-host-worker.js'),
        ),
        host: immutableAsset(
            'simulation-host',
            await readSdk('simulation-host.js'),
        ),
        ...(includePoseReader && { poses: await bundle('expedition-poses') }),
    };
}
