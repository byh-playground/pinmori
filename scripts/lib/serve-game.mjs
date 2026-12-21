import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const project = fileURLToPath(new URL('../../', import.meta.url));
const mime = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.webmanifest': 'application/manifest+json',
    '.webp': 'image/webp',
};

export function serveGame(root = project) {
    return createServer(async (request, response) => {
        try {
            const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
            const entry = resolve(root, path === '/' ? 'index.html' : '.' + path);
            const name = relative(root, entry);
            const gameFile =
                name === 'index.html' ||
                name === 'manifest.webmanifest' ||
                ['src', 'assets', 'pwa'].some((directory) => name.startsWith(directory + sep));
            if (isAbsolute(name) || !gameFile) {
                response.writeHead(404).end();
                return;
            }
            const bytes = await readFile(entry);
            response.writeHead(200, {
                'Content-Type': mime[extname(entry)] ?? 'application/octet-stream',
            });
            response.end(bytes);
        } catch {
            response.writeHead(404).end();
        }
    });
}

// The smoke/metrics harnesses intentionally replace the game entry module.
// Keep all other resource checks intact; the normal entry retains integrity.
export function allowInstrumentedMain(html) {
    return html
        .replace(/(<link[^>]*\bdata-community-entry[^>]*\bhref="\.\/src\/main\.js(?:\?[^"]*)?") integrity="[^"]+"/, '$1')
        .replace(/^ +"\.\/src\/main\.js\?[^"]+": "sha256-[^"]+",\r?\n/gm, '');
}
