// Local-only generator. GitHub Pages serves committed output, without a deployment build.
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { buildPwa } from './vendor/gamekit/pwa-build.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const check = process.argv.includes('--check');
if (process.argv.slice(2).some((arg) => arg !== '--check')) {
    throw new Error('Unknown PWA build option');
}
const options = {
    chromium: process.env.PINMORI_CHROMIUM_PATH
        ? { launch: () => chromium.launch({ executablePath: process.env.PINMORI_CHROMIUM_PATH }) }
        : chromium,
    name: '핀모리 · Pinmori',
    shortName: '핀모리',
    description: '걷는 반도체 마을에서 병영은 부대로, 소켓은 시설로 이어집니다. 모양을 바꿔 나만의 마을을 만드세요.',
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
const { changed } = await buildPwa({ ...options, html: 'index.html', out: '.', check });
console.log(changed.length ? 'PWA files written: ' + changed.join(', ') : 'PWA files up to date.');
