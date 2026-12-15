import { BOARD_SIZE } from './multiplayer-grid.js';
import { BARRACKS_SHAPES } from './barracks.js';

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
// Cost is per placed block. Extending an existing group never adds roster slots.
const SQUAD_SIZE = 10;
const BASIC_COST = 50;
const squadFacilities = {
    barracks: ['병영', 'melee', '#3973be'],
    range: ['사격장', 'ranged', '#705bb4'],
    repairHall: ['수리대', 'repair', '#389865'],
    artilleryHall: ['곡사포병소', 'artillery', '#bd5a33'],
    chargerHall: ['돌파병영', 'charger', '#c3455a'],
    shieldHall: ['방패병영', 'shield', '#198881'],
    piercerHall: ['관통포병소', 'piercer', '#315491'],
    electricHall: ['전격병영', 'electric', '#8742a5'],
    bomberHall: ['자폭병영', 'bomber', '#b34d31'],
};
function squadBuilding([id, [name, type, color]]) {
    const definition = Object.freeze({
        name,
        w: 1,
        h: 1,
        cost: Object.freeze({ parts: BASIC_COST, energy: 0 }),
        buildMs: 4000,
        color,
        squad: Object.freeze({ type, capacity: SQUAD_SIZE }),
        ...(BARRACKS_SHAPES[id]?.length > 1 && { patternOnly: true }),
    });
    return [id, definition];
}
export const SQUAD_BUILDINGS = Object.freeze(
    Object.fromEntries(Object.entries(squadFacilities).map(squadBuilding)),
);

// 양방향 포털. 끝점은 각 기판의 왼쪽 위를 기준으로 한 좌표다.
export const WORLD_LINKS = [
    // Shared expeditions use the original endpoints. Solo uses the same links
    // with local stops from SOLO_ROUTES.
    [0, 1, [990, 600], [360, 750], { seedAnchors: [[480, 330], [450, 750]], arrival: 'distributed' }],
    [1, 2, [1250, 270], [430, 750]],
    [1, 3, [1390, 1200], [300, 1190]],
    [2, 4, [1350, 1200], [400, 300]],
    [3, 4, [1510, 1260], [420, 1150]],
    [4, 5, [1500, 210], [430, 300]],
];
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
    gate: Object.freeze({ x: firstStart.x + 3.5 * ENTRY_OFFSET, y: firstStart.y + 500 }),
    portal: Object.freeze({ x: firstStart.x + 4.25 * ENTRY_OFFSET, y: firstStart.y }),
    mine: Object.freeze({ x: firstStart.x + ENTRY_OFFSET / 3, y: firstStart.y }),
    surveyMine: Object.freeze({ x: firstStart.x + 1.5 * ENTRY_OFFSET, y: firstStart.y + 2 * ENTRY_OFFSET }),
    guardian: Object.freeze({ hp: UNIT_BASE.hp * 15, parts: 50 }),
    mineParts: 500,
    patrolForce: 10,
});
// Author the stops in world units. Each branch stays within successive radar
// pulses while leaving the rest of the 40,000-square board open for exploration.
const stop = (x, y) => Object.freeze({ x, y });
export const SOLO_ROUTES = Object.freeze([
    {
        gate: STARTER_ROUTE.gate,
        portals: { [STARTER_ROUTE.destination]: STARTER_ROUTE.portal },
        mines: [STARTER_ROUTE.surveyMine],
    },
    {
        gate: stop(25000, 20000),
        portals: { 0: stop(13000, 20000), 2: stop(28000, 15000), 3: stop(28000, 24500) },
        station: stop(17000, 19000),
        mines: [stop(17000, 22250), stop(21000, 21000), stop(21000, 19000),
            stop(27500, 17500), stop(27500, 22500)],
    },
    {
        gate: stop(24000, 30500),
        portals: { 1: stop(12500, 30000), 4: stop(29500, 32750) },
        station: stop(16500, 30000),
        mines: [stop(16250, 33000), stop(20000, 31500), stop(20000, 29000), stop(27000, 32000)],
    },
    {
        gate: stop(27000, 28000),
        portals: { 1: stop(12000, 30000), 4: stop(32000, 34000) },
        station: stop(16500, 28250),
        mines: [stop(16000, 32500), stop(20500, 29800), stop(24000, 31500), stop(29000, 31000)],
    },
    {
        gate: stop(24000, 20500),
        portals: { 2: stop(12000, 15000), 3: stop(12500, 26000), 5: stop(31500, 23000) },
        station: stop(20000, 20500),
        mines: [stop(16000, 17000), stop(16000, 24500), stop(20000, 16000),
            stop(20000, 25000), stop(28000, 21500)],
    },
    {
        gate: stop(22500, 8500),
        portals: { 4: stop(12000, 7500) },
        station: stop(15500, 9000),
        mines: [stop(15500, 5500), stop(19000, 7750), stop(19250, 10500)],
    },
]);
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
    { name: '압축 전열', units: ['shield', 'charger', 'bomber'], turret: 'socket' },
    { name: '곡사 화망', units: ['artillery', 'shield'], turret: 'capacitorTurret' },
    { name: '직선 관통대', units: ['piercer', 'charger'], turret: 'socket' },
    { name: '코일 수리대', units: ['electric', 'repair'], turret: 'coilTurret' },
    { name: '장갑 보급대', units: ['shield', 'repair'], turret: 'coilTurret' },
    { name: '축전 포열', units: ['artillery', 'electric'], turret: 'capacitorTurret' },
];
// 기판의 연결 버스 앞을 지키는 마을. 자리를 옮기지 않고 일꾼을 두지 않는다.
export const GATES = [
    {
        board: 0, x: 1480, y: 750, factionId: 1, name: '새싹 관문 마을',
        stage: 0, hp: 3000, parts: 300, loot: 250,
        mounts: [['core', 2, 1], ['barracks', 0, 0], ['generator', 4, 0], ['pulseTurret', 0, 2]],
    },
    {
        board: 1, x: 3530, y: 750, factionId: 1, name: '메모리 관문 마을',
        stage: 1, hp: 15000, parts: 1200, loot: 500,
        mounts: [
            ['core', 2, 1], ['shieldHall', 0, 0], ['bomberHall', 2, 0], ['generator', 4, 0],
            ['pulseTurret', 0, 2], ['pulseTurret', 0, 4], ['socket', 5, 3],
        ],
    },
    {
        board: 2, x: 5630, y: 750, factionId: 1, name: '황금 관문 마을',
        stage: 2, hp: 50000, parts: 3000, loot: 750,
        mounts: [
            ['core', 2, 1], ['barracks', 0, 0], ['range', 2, 0], ['chargerHall', 6, 0], ['generator', 4, 0],
            ['generator', 8, 0], ['artilleryHall', 6, 2], ['pulseTurret', 0, 2], ['pulseTurret', 0, 4],
            ['pulseTurret', 8, 4], ['socket', 5, 3],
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
    }
    for (const [id, facility] of Object.entries(SQUAD_BUILDINGS)) {
        const { type, capacity } = facility.squad;
        const unit = config.units[type];
        config.buildings[id] = {
            ...facility,
            description: unit.name + ' ' + capacity + '명 · ' + unit.description,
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
