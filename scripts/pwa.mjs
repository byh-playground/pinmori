// Local-only generator. GitHub Pages serves committed output, without a deployment build.
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { buildPwa } from './vendor/gamekit/pwa-build.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const check = process.argv.includes('--check');
const publish = process.argv.includes('--publish');
if (check && publish) throw new Error('--check and --publish are mutually exclusive');
if (process.argv.slice(2).some((arg) => !['--check', '--publish'].includes(arg))) {
    throw new Error('Unknown PWA build option');
}
const options = {
    chromium: process.env.PINMORI_CHROMIUM_PATH
        ? { launch: () => chromium.launch({ executablePath: process.env.PINMORI_CHROMIUM_PATH }) }
        : chromium,
    name: '핀모리 · Pinmori',
    shortName: '핀모리',
    description: '걸어 다니는 반도체 마을을 키우고, 유닛을 합쳐 싸우는 게임.',
    lang: 'ko',
    icon: 'assets/pwa/icon.svg',
    maskableIcon: 'assets/pwa/maskable.svg',
    share: 'assets/pwa/share.svg',
    themeColor: '#243c58',
    backgroundColor: '#244f43',
    startUrl: './',
    scope: './',
    siteUrl: 'https://byh-playground.github.io/pinmori/',
};
execFileSync(process.env.PYTHON || 'python3', ['build.py'], { stdio: 'inherit' });
await buildPwa({ ...options, html: 'dist/index.html', out: 'dist', check: false });
for (const alias of ['pinmori.html', 'pin-village.html']) {
    await copyFile('dist/index.html', 'dist/' + alias);
}
const files = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'pwa/icon-192.png',
    'pwa/icon-512.png',
    'pwa/maskable-512.png',
    'pwa/apple-touch-icon.png',
    'pwa/share.png',
];
if (check) {
    await buildPwa({ ...options, html: 'index.html', out: '.', check: true });
    for (const file of files) {
        if (!(await readFile(file)).equals(await readFile('dist/' + file))) {
            throw new Error('Stale committed PWA output: ' + file);
        }
    }
} else if (publish) {
    // Explicitly publish local build output to the repository root; no automatic push.
    for (const file of files) {
        await mkdir(dirname(file), { recursive: true });
        await copyFile('dist/' + file, file);
    }
}
console.log(check ? 'PWA output matches.' : publish ? 'PWA output copied to root.' : 'PWA candidate built in dist/.');
