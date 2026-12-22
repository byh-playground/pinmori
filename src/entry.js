import { bootCommunityGame } from './community/bridge.js';

await bootCommunityGame({
    actions: [
        { id: 'new', surface: 'game' },
        { id: 'continue', surface: 'game' },
        { id: 'expedition', surface: 'game', party: true },
    ],
    showcase: {
        src: './?showcaseDemo=1',
        title: '핀모리 · Pinmori',
        tips: [
            {
                ko: '마을을 움직여 부품을 줍고 기판을 탐험하세요.',
                en: 'Move your village to collect parts and explore the board.',
            },
            {
                ko: '같은 병영을 이어 붙이면 부대가 성장합니다.',
                en: 'Connect barracks of the same type to upgrade their squad.',
            },
            {
                ko: '적을 눌러 집중 공격하고, 위험할 땐 마을째 점프하세요.',
                en: 'Tap an enemy to focus fire. Jump your entire village out of danger.',
            },
        ],
        // Set by the demo document once its boot loop is running
        // (src/main.js); polling must not build the full diagnostics object.
        ready: (win) => win.document?.documentElement?.dataset.pinmoriShowcaseReady === '1',
    },
    async load(connection, importGame) {
        const { startPinmori } = await importGame();
        await startPinmori(connection);
    },
});
