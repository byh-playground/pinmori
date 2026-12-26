import { build } from 'esbuild';
import { mkdir, readFile, cp, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { PINMORI_GAMEKIT } from '../../scripts/lib/gamekit-release.mjs';

const root = resolve(import.meta.dirname, '../..');
const local = process.argv.includes('--serve');
const out = resolve(root, local ? '.cache/lab' : 'dist', 'physics');
const sdk = resolve(root, '.qa-gamekit');
const digest = (data) => createHash('sha256').update(data).digest('hex');
const manifest = await readFile(resolve(sdk, 'manifest.json'));
if (digest(manifest) !== PINMORI_GAMEKIT.manifest) throw Error('Run npm run prepare:relay first');
const verified = new Map(JSON.parse(manifest).modules.map((m) => [m.file, m.sha256]));
const source = await readFile(resolve(root, 'index.html'), 'utf8');
const { imports } = JSON.parse(source.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
const alias = {};
// Kinematics was introduced after the campaign SDK. Pin only this standalone
// math module for the lab and verify the v0.74.0 release digest before bundling.
const ikFile = resolve(sdk, 'kinematics.js');
const ikHash = '102882cc9f197e6e0d2df508cc5aa1a7ed59eb9b71b38ebdc72b5107cdb2dbe8';
if (!existsSync(ikFile)) {
    const response = await fetch('https://cdn.jsdelivr.net/gh/byh-playground/bloom-gamekit@0.74.0/kinematics.js', {
        signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw Error('GameKit kinematics: HTTP ' + response.status);
    const data = Buffer.from(await response.arrayBuffer());
    if (digest(data) !== ikHash) throw Error('Unexpected kinematics release');
    await writeFile(ikFile, data);
}
if (digest(await readFile(ikFile)) !== ikHash) throw Error('GameKit kinematics hash mismatch');
for (const [key, url] of Object.entries(imports)) {
    if (key.startsWith('@game/')) alias[key] = resolve(root, url.split('?')[0]);
    if (key.startsWith('@gamekit/')) {
        const file = key.slice(9) + '.js';
        alias[key] = resolve(sdk, file);
        if (digest(await readFile(alias[key])) !== verified.get(file)) throw Error('SDK mismatch: ' + file);
    }
}
await mkdir(out, { recursive: true });
const output = await build({
    absWorkingDir: import.meta.dirname,
    entryPoints: ['lab.js', 'worker.js'],
    outdir: out,
    bundle: true,
    format: 'esm',
    alias,
    minify: true,
    metafile: true,
    define: { 'import.meta.pinmoriBundledSdk': 'true' },
});
if (Object.values(output.metafile.outputs).some((o) => o.imports.length)) throw Error('Unresolved lab module');
for (const name of ['index.html', 'lab.css']) await cp(resolve(import.meta.dirname, name), resolve(out, name));
if (local) {
    const types = {
        js: 'text/javascript',
        css: 'text/css',
        html: 'text/html',
        svg: 'image/svg+xml',
        png: 'image/png',
        webp: 'image/webp',
    };
    createServer(async (req, res) => {
        const { pathname } = new URL(req.url, 'http://localhost');
        if (pathname === '/' || pathname === '/physics')
            return res.writeHead(302, { location: '/physics/' }).end();
        const name = pathname === '/physics/' ? 'index.html' : pathname.slice(9);
        const file = /^\/assets\/[a-z0-9_/-]+\.(png|webp|svg)$/i.test(pathname)
            ? resolve(root, '.' + pathname)
            : pathname.startsWith('/physics/') && ['lab.js', 'lab.css', 'worker.js', 'index.html'].includes(name)
              ? resolve(out, name)
              : null;
        if (!file) return res.writeHead(404).end();
        try {
            const data = await readFile(file);
            res.writeHead(200, {
                'Content-Type': types[file.split('.').pop()] + '; charset=utf-8',
                'Cache-Control': 'no-store',
            }).end(data);
        } catch {
            res.writeHead(404).end();
        }
    }).listen(48219, '127.0.0.1', () => console.log('http://127.0.0.1:48219/physics/'));
}
