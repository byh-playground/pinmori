// Fixed board, faction and formation data. All production and ability execution lives in sim.
import { UNIT_GROWTH, unitTrainingId, trainingDescription } from '@game/unit-growth';
import { BOARD_SIZE } from './multiplayer-grid.js';
export const BASIC_TYPES = ['worker', 'melee', 'ranged'];

// AI-008: one combat reference scale; role factors are authored here, not scattered in behavior.
export const UNIT_BASE = Object.freeze({
    hp: 100,
    damage: 25,
    speed: 100,
    meleeRange: 5,
    rangedRange: 200,
    attackIntervalMs: 1000,
});
const scaledStats = ({
    hpRatio = 1,
    damageRatio = 1,
    speedRatio = 1,
    range = UNIT_BASE.meleeRange,
    intervalRatio = 1,
} = {}) => Object.freeze({
    hp: UNIT_BASE.hp * hpRatio,
    damage: UNIT_BASE.damage * damageRatio,
    speed: UNIT_BASE.speed * speedRatio,
    range,
    attackIntervalMs: UNIT_BASE.attackIntervalMs * intervalRatio,
});
export const UNIT_STATS = Object.freeze({
    worker: scaledStats({ hpRatio: 0.75, damageRatio: 0, range: 0 }),
    melee: scaledStats({ intervalRatio: 0.75 }),
    ranged: scaledStats({ hpRatio: 0.75, range: UNIT_BASE.rangedRange }),
    shield: scaledStats({ hpRatio: 3, damageRatio: 0.8, speedRatio: 0.75 }),
    artillery: scaledStats({ hpRatio: 1.25, speedRatio: 0.75, range: UNIT_BASE.rangedRange * 1.25 }),
    piercer: scaledStats({ damageRatio: 2.4, speedRatio: 0.75, range: UNIT_BASE.rangedRange * 1.25, intervalRatio: 2 }),
    charger: scaledStats({ hpRatio: 2, damageRatio: 1.2 }),
    electric: scaledStats({ damageRatio: 2, speedRatio: 0.9, range: UNIT_BASE.rangedRange * 0.75 }),
    repair: scaledStats({ damageRatio: 0, range: UNIT_BASE.rangedRange * 0.75 }),
    bomber: scaledStats({ hpRatio: 0.5, damageRatio: 0, speedRatio: 1.2, intervalRatio: 1.2 }),
});
export const BASIC_PRODUCTION = Object.freeze({
    parts: 10,
    energy: 5,
    durationMs: 2000,
});
export const TUNING_STEP = 0.1;

// 양방향 포털. 끝점은 각 기판의 왼쪽 위를 기준으로 한 좌표다.
export const WORLD_LINKS = [
    // Seed anchors preserve existing terrain, initial locations and deposit IDs.
    // The first travel endpoint in the solo campaign is given by STARTER_ROUTE.
    [0, 1, [990, 600], [360, 750], { seedAnchors: [[480, 330], [450, 750]], arrival: 'distributed' }],
    [1, 2, [1250, 270], [430, 750]],
    [1, 3, [1390, 1200], [300, 1190]],
    [2, 4, [1350, 1200], [400, 300]],
    [3, 4, [1510, 1260], [420, 1150]],
    [4, 5, [1500, 210], [430, 300]],
];
// The compact solo campaign has a short first leg. World generation still uses the
// original anchors so a saved seed keeps identical deposit IDs and field slots.
export const boardPoint = ([x, y]) => ({
    x: Math.round(x / 1800 * BOARD_SIZE),
    y: Math.round(y / 1500 * BOARD_SIZE),
});
export const ENTRY_OFFSET = 1200;
const [firstBoard, nextBoard, , , { seedAnchors }] = WORLD_LINKS[0];
const anchor = boardPoint(seedAnchors[0]);
const firstStart = Object.freeze({ x: anchor.x + ENTRY_OFFSET, y: anchor.y });
export const STARTER_ROUTE = Object.freeze({
    board: firstBoard,
    destination: nextBoard,
    start: firstStart,
    gate: Object.freeze({ x: firstStart.x + 2 * ENTRY_OFFSET, y: firstStart.y + 500 }),
    portal: Object.freeze({ x: firstStart.x + 3 * ENTRY_OFFSET, y: firstStart.y }),
    guardian: Object.freeze({ hp: UNIT_BASE.hp * 15, parts: BASIC_PRODUCTION.parts * 5 }),
    mineParts: 500,
    patrolForce: 10,
});
export const PORTAL = Object.freeze({
    radius: 86,
    arrivalRadius: 28,
    exitSearchRadius: 240,
    landingOffset: 720,
    landingVillageClearance: 480,
    landingUnitClearance: 200,
    retryMs: 1000,
    respawnMs: 15000,
});
export const WORLD_ROSTERS = [
    ['melee', 'ranged', 'shield'],
    ['melee', 'shield', 'bomber'],
    ['ranged', 'artillery', 'charger'],
    ['charger', 'bomber', 'shield'],
    ['artillery', 'electric', 'repair'],
    ['piercer', 'electric', 'shield', 'repair'],
];
// One tap consumes an entire squad recipe and creates all of its independent units.
export const RECIPES = {
    shield: { materials: { melee: 15 }, count: 5 },
    artillery: { materials: { melee: 10, ranged: 10 }, count: 5 },
    piercer: { materials: { ranged: 20 }, count: 5 },
    charger: { materials: { melee: 6 }, count: 4 },
    electric: { materials: { melee: 5, ranged: 10 }, count: 5 },
    repair: { materials: { worker: 5, ranged: 5 }, count: 5 },
    bomber: { materials: { melee: 5 }, count: 10 },
};
export const TECH_FOR = {
    shield: 'shields',
    ...Object.fromEntries(
        Object.keys(RECIPES)
            .slice(1)
            .map((k) => [k, k]),
    ),
};
// 지역 최초 진입 시 생성하는 일반 부품 더미. 병종 해금과 무관하다.
export const REGION_SUPPLIES = [
    { board: 3, x: 6595, y: 635, parts: 600 },
    { board: 4, x: 8775, y: 1195, parts: 600 },
    { board: 5, x: 10775, y: 565, parts: 600 },
];
// 되살아나는 부품 광맥. 1초마다 perSecond만큼 max까지 다시 찬다. 일꾼이 다른 부품처럼 실어 나른다.
// 안전한 곳은 느리고, 먼 곳은 적을 밀어내야 하는 대신 빠르다.
export const DEPOSITS = [
    // 새싹 회로: 합계 초당 6
    { x: 560, y: 1130, perSecond: 2, max: 200 },
    { x: 700, y: 340, perSecond: 2, max: 200 },
    { x: 1200, y: 970, perSecond: 2, max: 200 },
    // 메모리 정원: 합계 초당 10
    { x: 2350, y: 1100, perSecond: 3, max: 300 },
    { x: 2950, y: 380, perSecond: 3, max: 300 },
    { x: 3150, y: 990, perSecond: 4, max: 300 },
    // 황금 프로세서: 합계 초당 13
    { x: 4450, y: 1150, perSecond: 4, max: 400 },
    { x: 4950, y: 350, perSecond: 4, max: 400 },
    { x: 5200, y: 1020, perSecond: 5, max: 400 },
    // 바깥 기판
    { x: 6450, y: 1150, perSecond: 6, max: 500 },
    { x: 7550, y: 1250, perSecond: 6, max: 500 },
    { x: 8550, y: 750, perSecond: 6, max: 500 },
    { x: 9650, y: 1250, perSecond: 6, max: 500 },
    { x: 10650, y: 1000, perSecond: 6, max: 500 },
    { x: 11150, y: 1200, perSecond: 6, max: 500 },
];
export const FORMATIONS = [
    { name: '압축 전열', units: ['shield', 'charger', 'bomber'], turret: 'rapidTurret', melee: 70 },
    { name: '곡사 화망', units: ['artillery', 'shield'], turret: 'capacitorTurret', melee: 40 },
    { name: '직선 관통대', units: ['piercer', 'charger'], turret: 'rapidTurret', melee: 35 },
    { name: '코일 수리대', units: ['electric', 'repair'], turret: 'coilTurret', melee: 30 },
    { name: '장갑 보급대', units: ['shield', 'repair'], turret: 'coilTurret', melee: 55 },
    { name: '축전 포열', units: ['artillery', 'electric'], turret: 'capacitorTurret', melee: 30 },
];
// 기판의 연결 버스 앞을 지키는 마을. 코어를 부수면 다음 기판이 열린다. 자리를 옮기지 않고 일꾼을 두지 않는다.
export const GATES = [
    {
        board: 0, x: 1480, y: 750, factionId: 1, name: '새싹 관문 마을',
        stage: 0, hp: 3000, parts: 300, army: 8, units: [], melee: 60, loot: 250, prepareMs: 10000,
        mounts: [['core', 2, 1], ['factory', 0, 0], ['generator', 4, 0], ['lab', 4, 3], ['pulseTurret', 0, 2]],
    },
    {
        board: 1, x: 3530, y: 750, factionId: 1, name: '메모리 관문 마을',
        stage: 1, hp: 15000, parts: 1200, army: 20, units: ['shield', 'bomber'], melee: 55, loot: 500, prepareMs: 16000,
        mounts: [
            ['core', 2, 1], ['factory', 0, 0], ['factory', 2, 0], ['generator', 4, 0], ['lab', 6, 0],
            ['pulseTurret', 0, 2], ['pulseTurret', 0, 4], ['rapidTurret', 5, 3],
        ],
    },
    {
        board: 2, x: 5630, y: 750, factionId: 1, name: '황금 관문 마을',
        stage: 2, hp: 50000, parts: 3000, army: 40, units: ['charger', 'artillery'], melee: 40, loot: 750, prepareMs: 24000,
        mounts: [
            ['core', 2, 1], ['factory', 0, 0], ['factory', 2, 0], ['factory', 6, 0], ['generator', 4, 0],
            ['generator', 8, 0], ['lab', 6, 2], ['pulseTurret', 0, 2], ['pulseTurret', 0, 4],
            ['pulseTurret', 8, 4], ['rapidTurret', 5, 3],
        ],
    },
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
export const DUEL_GUEST_FACTION = 5;
export const MULTIPLAYER_MAX_PLAYERS = 8;
export const MULTIPLAYER_PLAYER_FACTIONS = Object.freeze([0, ...Array.from({ length: MULTIPLAYER_MAX_PLAYERS - 1 }, (_, i) => 5 + i)]);
export const FACTIONS = [
    { id: 0, name: '핀모리' },
    { id: 1, name: '오류 경비대' },
    { id: 2, name: '동박 연합' },
    { id: 3, name: '축전 연맹' },
    { id: 4, name: '코일 공단' },
    { id: DUEL_GUEST_FACTION, name: '대전 상대' },
    ...MULTIPLAYER_PLAYER_FACTIONS.slice(2).map(id => ({ id, name: '플레이어 ' + (id - 3) })),
].map((f, _, factions) => ({ ...f, hostiles: factions.flatMap(({ id }) => id === f.id ? [] : [id]) }));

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
    config.buildings.core.description = '마을의 중심이며 파괴되면 안전 지점에서 재건합니다.';
    config.techs.shields.description = '전면 피해를 줄이는 방패병 부대를 합성합니다.';
    Object.assign(config.units.shield, {
        name: '방패병',
        description: '전면 피해를 줄이고 충격을 버팁니다.',
    });
    const roster = [
        ['artillery', '곡사포병', '예고한 위치에 곡사탄을 떨어뜨려 적을 밀어냅니다.', '#dca979'],
        ['piercer', '관통포병', '조준 뒤 일직선의 적들을 관통합니다.', '#8dbbcc'],
        ['charger', '돌파병', '짧은 돌진으로 접촉한 적 전열을 밀어냅니다.', '#dc9470'],
        ['electric', '전격병', '가까운 적 사이를 잇는 전격을 방출합니다.', '#81c5ce'],
        ['repair', '수리병', '다친 아군과 코어에 접근해 전류로 수리합니다.', '#9fbb82'],
        [
            'bomber',
            '자폭병',
            '적 무리 앞에서 도화선에 불을 붙이고 터집니다. 폭발은 적에게만 피해와 밀림을 주고 가까운 적 자폭병을 점화합니다.',
            '#f4c274',
        ],
    ];
    for (const [id, name, description, color] of roster) {
        const stats = UNIT_STATS[id];
        config.units[id] = {
            name,
            description,
            ...stats,
            radius: 10,
            color,
            frontOffset: stats.range < 50 ? 45 : -35,
        };
        config.techs[id] = { name: name + ' 발견', description };
    }
    for (const [type, techId] of Object.entries(TECH_FOR)) {
        const def = config.techs[techId];
        config.techs[techId] = {
            name: config.units[type].name + ' 발견',
            description: def.description,
            chipUnlock: type,
            cost: { parts: 0, energy: 0 },
            requires: [],
            branch: '합성',
        };
    }
    for (const type of [...BASIC_TYPES, ...Object.keys(RECIPES)]) {
        config.techs[unitTrainingId(type)] = {
            name: config.units[type].name + ' 특화',
            description: trainingDescription(type, 1),
            unitTraining: type,
            repeatable: true,
            cost: { parts: UNIT_GROWTH.researchCost, energy: 0 },
            requires: TECH_FOR[type] ? [TECH_FOR[type]] : type === 'ranged' ? ['ranged'] : [],
            building: 'lab',
            branch: '개량',
        };
    }
    config.units.bomber.radius = 9;
    config.units.repair.heal = { amount: 25, energy: 1 };
    config.units.artillery.special = {
        kind: 'artillery',
        tellMs: 1000,
        range: 300,
        minRange: 100,
        blastRadius: 75,
        flightMs: 800,
        shellRadius: 7,
        recoverMs: 350,
        cooldownMs: 4000,
        damage: config.units.artillery.damage * 3.2,
        impulse: 255,
    };
    config.units.charger.special = {
        kind: 'charger',
        tellMs: 1000,
        range: UNIT_BASE.rangedRange,
        distance: 180,
        width: 58,
        chargeMs: 500,
        recoverMs: 550,
        cooldownMs: 4200,
        damage: config.units.charger.damage * 2,
        impulse: 255,
    };
    config.units.bomber.special = {
        kind: 'fuse',
        tellMs: 1000,
        chainTellMs: 450,
        range: 60,
        blastRadius: 75,
        damage: UNIT_BASE.damage,
        impulse: 255,
    };
    config.units.piercer.special = {
        kind: 'piercer',
        tellMs: 550,
        range: 275,
        width: 22,
        recoverMs: 300,
        cooldownMs: 2300,
        damage: config.units.piercer.damage * 1.25,
        penetrations: 5,
    };
    const tuningPercent = Math.round(TUNING_STEP * 100) + '%';
    for (const [id, name, req, bonusText] of [
        [
            'attackTuning',
            '신호 증폭',
            'focusedFire',
            `기본 공격력 +${tuningPercent} · 2등급마다 곡사 범위, 돌파 충격, 관통·전격 대상 강화 (3회)`,
        ],
        ['hullTuning', '적층 장갑', 'reinforcedArmor', `기본 내구 +${tuningPercent}`],
        ['gridTuning', '전력 최적화', 'industry', `발전 출력 +${tuningPercent}`],
        ['serviceTuning', '정밀 공구', 'logistics', `운반량·수리량 +${tuningPercent}`],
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
        [3, '구리 배선 평원', '#ae8260', '돌파병과 자폭병의 돌진 전장'],
        [4, '커패시터 지대', '#527f91', '곡사포와 전격의 교차 사선'],
        [5, '전원부 공업지대', '#667078', '관통포와 장갑 전열이 교전하는 기판'],
    ]) {
        config.boards.push({ id: i, x: i * 2100, y: 0, w: 1800, h: 1500, name, palette, subtitle });
    }
    // 모든 기판 사이에 대형 마을과 병력이 함께 지날 수 있는 통행 폭을 사용한다.
    const bridgeHeight = 600;
    config.bridges = config.boards.slice(1).map((board, id) => {
        const previous = config.boards[id];
        const x = previous.x + previous.w;
        return {
            id,
            x,
            y: previous.y + (previous.h - bridgeHeight) / 2,
            w: board.x - x,
            h: bridgeHeight,
        };
    });
}
