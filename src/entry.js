import { actions } from './community/actions.js';
import { bootCommunityGame } from './community/bridge.js';

await bootCommunityGame({
    actions,
    showcase: {
        title: { ko: '핀모리 · 마을 원정', en: 'Pinmori · Village expedition' },
        tips: [
            {
                ko: '마을을 움직여 부품을 줍고 기판을 탐험하세요.',
                en: 'Move your village to collect parts and explore the board.',
            },
            {
                ko: '기판에 사각형을 그려 부대와 기계를 만드세요.',
                en: 'Drag a rectangle to build a squad or machine.',
            },
            {
                ko: '적을 눌러 집중 공격하고, 위험할 땐 마을째 점프하세요.',
                en: 'Tap an enemy to focus fire. Jump your entire village out of danger.',
            },
        ],
    },
    async load(connection, importGame) {
        const { startPinmori } = await importGame();
        await startPinmori(connection);
    },
});
