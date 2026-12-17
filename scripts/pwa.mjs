// Local-only generator. GitHub Pages serves committed output, without a deployment build.
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPwa, buildPwaRelease } from './vendor/gamekit/pwa-build.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const args = process.argv.slice(2);
const check = args.includes('--check');
if (args.some((arg) => arg !== '--check' && arg !== '--release')) {
    throw new Error('Unknown PWA build option');
}
const graph = { html: 'index.html', out: '.', assetDirectories: ['src'], check };

async function generate() {
    if (args.includes('--release')) return buildPwaRelease(graph);
    const { chromium } = await import('playwright');
    return buildPwa({
        ...graph,
        chromium: process.env.PINMORI_CHROMIUM_PATH
            ? { launch: () => chromium.launch({ executablePath: process.env.PINMORI_CHROMIUM_PATH }) }
            : chromium,
        name: '핀모리 · Pinmori',
        shortName: '핀모리',
        description: '걷는 반도체 마을에서 병영과 소켓을 이어 보세요. 아홉 가지 시설을 조합해 기판을 탐험하세요.',
        lang: 'ko',
        icon: 'assets/pwa/icon.svg',
        maskableIcon: 'assets/pwa/maskable.svg',
        share: 'assets/pwa/share.svg',
        themeColor: '#243c58',
        backgroundColor: '#244f43',
        startUrl: './',
        scope: './',
        siteUrl: 'https://byh-playground.github.io/pinmori/',
        crossOriginIsolation: true,
    });
}
const { changed } = await generate();
console.log(changed.length ? 'PWA files written: ' + changed.join(', ') : 'PWA files up to date.');
