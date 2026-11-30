// Fixed board, faction and formation data. All production and ability execution lives in sim.
export const BASIC_TYPES = ['worker', 'melee', 'ranged'];
export const RECIPES = {
    shield: { melee: 3 },
    artillery: { melee: 2, ranged: 2 },
    piercer: { melee: 1, ranged: 3 },
    charger: { melee: 4 },
    electric: { melee: 1, ranged: 3 },
    repair: { worker: 2, ranged: 1 },
};
export const TECH_FOR = {
    shield: 'shields',
    ...Object.fromEntries(
        Object.keys(RECIPES)
            .slice(1)
            .map((k) => [k, k]),
    ),
};
export const OUTPOSTS = [
    { id: 'copper', name: '동박 압축 프레스', board: 3, x: 6670, y: 490, recipes: ['charger'] },
    {
        id: 'capacitor',
        name: '축전기 탄도 시험장',
        board: 4,
        x: 8850,
        y: 1050,
        recipes: ['artillery', 'piercer'],
    },
    {
        id: 'induction',
        name: '유도 코일 수리소',
        board: 5,
        x: 10850,
        y: 420,
        recipes: ['electric', 'repair'],
    },
];
export const SITES = [
    { x: 12050, y: 450 },
    { x: 11900, y: 1100 },
];
export const FORMATIONS = [
    { name: '압축 전열', units: ['shield', 'charger'], turret: 'rapidTurret', melee: 70 },
    { name: '곡사 화망', units: ['artillery', 'shield'], turret: 'capacitorTurret', melee: 40 },
    { name: '직선 관통대', units: ['piercer', 'charger'], turret: 'rapidTurret', melee: 35 },
    { name: '코일 수리대', units: ['electric', 'repair'], turret: 'coilTurret', melee: 30 },
    { name: '장갑 보급대', units: ['shield', 'repair'], turret: 'coilTurret', melee: 55 },
    { name: '축전 포열', units: ['artillery', 'electric'], turret: 'capacitorTurret', melee: 30 },
];
export const SETTLEMENTS = [
    { key: 'press', board: 3, x: 6750, y: 760, factionId: 2, name: '동박 정찰 IC', formation: 0 },
    { key: 'relay', board: 3, x: 7280, y: 805, factionId: 3, name: '릴레이 원정 IC', formation: 1 },
    {
        key: 'copper-core',
        board: 3,
        x: 7780,
        y: 650,
        factionId: 2,
        name: '압연 거대 IC',
        formation: 2,
        giant: true,
    },
    {
        key: 'capacitor-core',
        board: 4,
        x: 9800,
        y: 820,
        factionId: 3,
        name: '축전 거대 IC',
        formation: 1,
        giant: true,
    },
    {
        key: 'coil-patrol',
        board: 4,
        x: 9300,
        y: 450,
        factionId: 4,
        name: '코일 순찰 IC',
        formation: 3,
    },
    {
        key: 'power-core',
        board: 5,
        x: 11580,
        y: 795,
        factionId: 4,
        name: '변전 거대 IC',
        formation: 3,
        giant: true,
    },
];
export const FACTIONS = [
    { id: 0, name: '핀모리' },
    { id: 1, name: '오류 경비대' },
    { id: 2, name: '동박 연합' },
    { id: 3, name: '축전 연맹' },
    { id: 4, name: '코일 공단' },
].map((f) => ({ ...f, hostiles: [0, 1, 2, 3, 4].filter((id) => id !== f.id) }));

export function extendContent(config) {
    config.worldWidth = 12300;
    config.landmarks = [
        [3, 'fixedChip', 560, 330, 1.4, 42],
        [3, 'resistor', 970, 1050, 1.3, 32],
        [3, 'spool', 1280, 395, 1.35, 30],
        [4, 'capBlue', 500, 525, 1.9, 45],
        [4, 'capTeal', 705, 1000, 1.9, 45],
        [4, 'capBlue', 1000, 610, 2.1, 50],
        [4, 'capTeal', 1260, 1080, 1.9, 45],
        [4, 'capBlue', 1480, 400, 1.8, 42],
        [5, 'spool', 450, 850, 1.8, 40],
        [5, 'fixedChip', 745, 370, 1.55, 45],
        [5, 'spool', 875, 1080, 1.9, 43],
        [5, 'fixedChip', 1250, 565, 1.5, 42],
        [5, 'capTeal', 1490, 1050, 1.65, 39],
    ].map(([board, asset, x, y, scale, r], i) => ({
        id: i,
        board,
        asset,
        x: board * 2100 + x,
        y,
        scale,
        r,
    }));
    config.factions = FACTIONS;
    config.recipes = RECIPES;
    config.mergeRadius = 250;
    config.buildings.core.description = '마을의 중심이며 파괴되면 안전 지점에서 재건합니다.';
    config.techs.shields.description = '근거리 3기를 방패병 1기로 합성합니다.';
    Object.assign(config.units.shield, {
        name: '방패병',
        description: '전면 피해를 줄이고 충격을 버팁니다.',
    });
    delete config.units.shield.cost;
    delete config.units.shield.productionMs;
    const roster = [
        [
            'artillery',
            '곡사포병',
            '예고한 위치에 곡사탄을 떨어뜨려 적을 밀어냅니다.',
            120,
            24,
            70,
            240,
            '#dca979',
        ],
        ['piercer', '관통포병', '조준 뒤 일직선의 적들을 관통합니다.', 100, 65, 80, 235, '#8dbbcc'],
        [
            'charger',
            '돌파병',
            '짧은 돌진으로 접촉한 적 전열을 밀어냅니다.',
            210,
            28,
            105,
            7,
            '#dc9470',
        ],
        [
            'electric',
            '전격병',
            '가까운 적 사이를 잇는 전격을 방출합니다.',
            100,
            48,
            85,
            145,
            '#81c5ce',
        ],
        [
            'repair',
            '수리병',
            '다친 아군과 코어에 접근해 전류로 수리합니다.',
            100,
            0,
            95,
            145,
            '#9fbb82',
        ],
    ];
    for (const [id, name, description, hp, damage, speed, range, color] of roster) {
        config.units[id] = {
            name,
            description,
            hp,
            damage,
            speed,
            range,
            radius: 10,
            color,
            attackIntervalMs: id === 'piercer' ? 1800 : 1100,
            frontOffset: range < 50 ? 45 : -35,
        };
        config.techs[id] = {
            name: name + ' 합성',
            description,
            blueprint: id,
            cost: { parts: 150, energy: 0 },
            building: 'lab',
            requires: [
                { charger: 'shields', artillery: 'supportWeapons', electric: 'supportWeapons' }[
                    id
                ] ?? 'ranged',
            ],
            branch: '합성',
        };
    }
    config.techs.repair.requires = [];
    config.techs.piercer.requires = ['focusedFire'];
    config.techs.electric.requires = ['supportWeapons', 'reinforcedArmor'];
    config.units.artillery.special = { ...config.units.lobber.special, damage: 85 };
    config.units.charger.special = { ...config.units.rammer.special, damage: 60 };
    config.units.piercer.special = {
        kind: 'piercer',
        tellMs: 550,
        range: 275,
        width: 22,
        recoverMs: 300,
        cooldownMs: 2300,
        damage: 75,
    };
    for (const [id, name, req, bonusText] of [
        [
            'attackTuning',
            '신호 증폭',
            'focusedFire',
            '기본 공격력 +10% · 2등급마다 곡사 범위, 돌파 폭, 관통·전격 대상 강화 (3회)',
        ],
        ['hullTuning', '적층 장갑', 'reinforcedArmor', '기본 내구 +10%'],
        ['gridTuning', '전력 최적화', 'industry', '발전 출력 +10%'],
        ['serviceTuning', '정밀 공구', 'logistics', '운반량·수리량 +10%'],
    ])
        config.techs[id] = {
            name,
            description: bonusText,
            bonusText,
            repeatable: true,
            cost: { parts: 200, energy: 0 },
            requires: [req],
            building: 'lab',
            branch: '개량',
        };
    config.techs.serviceTuning.requires = ['megacity', 'logistics'];
    for (const [i, name, palette, subtitle] of [
        [3, '구리 배선 평원', '#4c9972', '압연 프레스와 경쟁하는 원정대'],
        [4, '커패시터 지대', '#527f91', '축전기 사이의 교차 사선'],
        [5, '전원부 공업지대', '#648763', '유도 코일 공단과 외곽 도전'],
    ]) {
        config.boards.push({ id: i, x: i * 2100, y: 0, w: 1800, h: 1500, name, palette, subtitle });
        config.bridges.push({ id: i - 1, x: i * 2100 - 300, y: 550, w: 300, h: 400 });
    }
}
