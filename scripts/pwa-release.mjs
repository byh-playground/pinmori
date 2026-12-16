// Version URLs for the browser module graph. The GameKit worker already caches
// subresources by the full URL, so a legacy controller cannot mix releases.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const entry = new URL('index.html', root);
const marker = /(<script type="importmap">)[\s\S]*?(<\/script>)/;
const localCode = /^\.\/src\/[\w-]+\.(?:js|css)$/;
const match = (url) => url.split('?')[0];

export async function versionGameUrls({ check = false } = {}) {
    const before = await readFile(entry, 'utf8');
    const source = new URL('src/', root);
    const files = (await readdir(source)).filter((name) => /\.(?:js|css)$/.test(name)).sort();
    const hash = createHash('sha256');
    const digests = {};
    for (const name of files) {
        const bytes = await readFile(new URL(name, source));
        digests[name] = 'sha256-' + createHash('sha256').update(bytes).digest('base64');
        hash.update(name + '\0').update(digests[name] + '\0');
    }
    const release = hash.digest('hex').slice(0, 24);
    const urlFor = (path) => path + '?release=' + release;
    const existing = before.match(marker);
    if (!existing) throw new Error('Missing the game import map');
    // Keep the package names and the verified immutable CDN entries; derive all
    // relative URL keys so nested and lazy imports use this same release.
    const { imports } = JSON.parse(existing[0].slice(existing[1].length, -existing[2].length));
    const aliases = Object.fromEntries(
        Object.entries(imports).filter(([name]) => !name.startsWith('./src/')).map(([name, url]) => [
            name,
            localCode.test(match(url)) ? urlFor(match(url)) : url,
        ]),
    );
    for (const name of files.filter((item) => item.endsWith('.js'))) {
        const path = './src/' + name;
        aliases[path] = urlFor(path);
    }
    const integrity = Object.fromEntries(
        files.filter((name) => name.endsWith('.js')).map((name) => [
            urlFor('./src/' + name), digests[name],
        ]),
    );
    const map = JSON.stringify({ imports: aliases, integrity }, null, 4).replace(/^/gm, '            ');
    const after = before.replace(marker, '$1\n' + map + '\n        $2').replace(
        /((?:src|href)=")(\.\/src\/[\w-]+\.(?:js|css))(?:\?release=[a-f\d]+)?"(?: integrity="sha256-[A-Za-z\d+/=]+")?/g,
        (_, start, path) => start + urlFor(path) + '" integrity="' + digests[path.split('/').at(-1)] + '"',
    );
    if (before === after) return false;
    if (check) throw new Error('PWA module URLs are stale. Run npm run pwa:build.');
    await writeFile(entry, after);
    return true;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    await versionGameUrls({ check: process.argv.includes('--check') });
}
