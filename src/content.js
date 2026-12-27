import { BOARD_SIZE } from './multiplayer-grid.js';

// AI-008: one combat reference scale; role factors are authored here, not scattered in behavior.
export class UnitStatScale {
    static #base = Object.freeze({
        hp: 100,
        damage: 25,
        speed: 100,
        meleeRange: 5,
        rangedRange: 200,
        attackIntervalMs: 1000,
    });
    static get base() { return UnitStatScale.#base; }
    static define(hp, damage, speed, range = UnitStatScale.base.meleeRange, attackIntervalMs = UnitStatScale.base.attackIntervalMs) {
        return Object.freeze({ hp, damage, speed, range, attackIntervalMs });
    }
}
export const UNIT_BASE = UnitStatScale.base;
export const UNIT_STATS = Object.freeze({
    worker: UnitStatScale.define(75, 0, 100, 0),
    melee: UnitStatScale.define(200, 30, 150, 5, 750),
    ranged: UnitStatScale.define(120, 30, 125, 300),
    shield: UnitStatScale.define(900, 24, 112.5),
    artillery: UnitStatScale.define(125, 25, 100, 250), // Dedicated lob uses its separate profile.
    piercer: UnitStatScale.define(150, 60, 125, 250), // Dedicated pierce uses its separate profile.
    charger: UnitStatScale.define(3000, 30, 150),
    electric: UnitStatScale.define(150, 30, 150, 125, 500),
    repair: UnitStatScale.define(250, 0, 100, 150),
    bomber: UnitStatScale.define(75, 0, 250, 5, 1200),
});
// Each completed outline has its own total cost and roster. Placed prefixes
// pay only the remaining difference to the next outline.
const squadFacilities = {
    barracks: ['병영', 'melee', '#3973be', 50, 10],
    range: ['사격장', 'ranged', '#705bb4', 125, 10],
    repairHall: ['수리대', 'repair', '#389865', 350, 5],
    artilleryHall: ['곡사포병소', 'artillery', '#bd5a33', 400, 2],
    chargerHall: ['돌파병영', 'charger', '#c3455a', 350, 1],
    shieldHall: ['방패병영', 'shield', '#198881', 200, 5],
    piercerHall: ['관통포병소', 'piercer', '#315491', 300, 3],
    electricHall: ['전격병영', 'electric', '#8742a5', 500, 10],
    bomberHall: ['자폭병영', 'bomber', '#b34d31', 600, 25],
};
export class SquadFacilityDefinition {
    static fromRecipe([id, [name, type, color, parts, capacity]]) {
        const definition = Object.freeze({
            name,
            w: 1,
            h: 1,
            cost: Object.freeze({ parts, energy: 0 }),
            buildMs: 4000,
            color,
            squad: Object.freeze({ type, capacity }),
            ...(id !== 'barracks' && { patternOnly: true }),
        });
        return [id, definition];
    }
    static roofHeight(patternOnly) { return patternOnly ? 38 : 34; }
}
export const SQUAD_BUILDINGS = Object.freeze(
    Object.fromEntries(Object.entries(squadFacilities).map(SquadFacilityDefinition.fromRecipe)),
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
export class BoardCoordinates {
    static fromDesign([x, y]) {
        return {
            x: Math.round(x / 1800 * BOARD_SIZE),
            y: Math.round(y / 1500 * BOARD_SIZE),
        };
    }
    static stop(x, y) { return Object.freeze({ x, y }); }
}
// Existing authored map and presentation import ABI.
export const boardPoint = BoardCoordinates.fromDesign;
export const ENTRY_OFFSET = 1200;
const [firstBoard, nextBoard, , , { seedAnchors }] = WORLD_LINKS[0];
const anchor = BoardCoordinates.fromDesign(seedAnchors[0]);
const firstStart = Object.freeze({ x: anchor.x + ENTRY_OFFSET, y: anchor.y });
export const STARTER_ROUTE = Object.freeze({
    board: firstBoard,
    destination: nextBoard,
    start: firstStart,
    gate: Object.freeze({ x: firstStart.x + 3.5 * ENTRY_OFFSET, y: firstStart.y + 500 }),
    portal: Object.freeze({ x: firstStart.x + 4.25 * ENTRY_OFFSET, y: firstStart.y }),
    mine: Object.freeze({ x: firstStart.x + ENTRY_OFFSET / 3, y: firstStart.y }),
    surveyMine: Object.freeze({ x: firstStart.x + 1.5 * ENTRY_OFFSET, y: firstStart.y + 2 * ENTRY_OFFSET }),
    mineParts: 500,
});
// Author the stops in world units. Each branch stays within successive radar
// pulses while leaving the rest of the 40,000-square board open for exploration.
export const SOLO_ROUTES = Object.freeze([
    {
        gate: STARTER_ROUTE.gate,
        portals: { [STARTER_ROUTE.destination]: STARTER_ROUTE.portal },
        mines: [STARTER_ROUTE.surveyMine],
    },
    {
        gate: BoardCoordinates.stop(25000, 20000),
        portals: { 0: BoardCoordinates.stop(13000, 20000), 2: BoardCoordinates.stop(28000, 15000), 3: BoardCoordinates.stop(28000, 24500) },
        station: BoardCoordinates.stop(17000, 19000),
        mines: [BoardCoordinates.stop(17000, 22250), BoardCoordinates.stop(21000, 21000), BoardCoordinates.stop(21000, 19000),
            BoardCoordinates.stop(27500, 17500), BoardCoordinates.stop(27500, 22500)],
    },
    {
        gate: BoardCoordinates.stop(24000, 30500),
        portals: { 1: BoardCoordinates.stop(12500, 30000), 4: BoardCoordinates.stop(29500, 32750) },
        station: BoardCoordinates.stop(16500, 30000),
        mines: [BoardCoordinates.stop(16250, 33000), BoardCoordinates.stop(20000, 31500), BoardCoordinates.stop(20000, 29000), BoardCoordinates.stop(27000, 32000)],
    },
    {
        gate: BoardCoordinates.stop(27000, 28000),
        portals: { 1: BoardCoordinates.stop(12000, 30000), 4: BoardCoordinates.stop(32000, 34000) },
        station: BoardCoordinates.stop(16500, 28250),
        mines: [BoardCoordinates.stop(16000, 32500), BoardCoordinates.stop(20500, 29800), BoardCoordinates.stop(24000, 31500), BoardCoordinates.stop(29000, 31000)],
    },
    {
        gate: BoardCoordinates.stop(24000, 20500),
        portals: { 2: BoardCoordinates.stop(12000, 15000), 3: BoardCoordinates.stop(12500, 26000), 5: BoardCoordinates.stop(31500, 23000) },
        station: BoardCoordinates.stop(20000, 20500),
        mines: [BoardCoordinates.stop(16000, 17000), BoardCoordinates.stop(16000, 24500), BoardCoordinates.stop(20000, 16000),
            BoardCoordinates.stop(20000, 25000), BoardCoordinates.stop(28000, 21500)],
    },
    {
        gate: BoardCoordinates.stop(22500, 8500),
        portals: { 4: BoardCoordinates.stop(12000, 7500) },
        station: BoardCoordinates.stop(15500, 9000),
        mines: [BoardCoordinates.stop(15500, 5500), BoardCoordinates.stop(19000, 7750), BoardCoordinates.stop(19250, 10500)],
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
// Roof height is shared by the building art and the physical launch origin.
export const squadRoofHeight = SquadFacilityDefinition.roofHeight;
export const SQUAD_LAUNCH = Object.freeze({ minRise: 42, maxRise: 72, retryMs: 400 });

export const IC_COLLAPSE = Object.freeze({ burstMs: 300, durationMs: 1050 });
// Relay player numbers are stable across board transfers. Each field village
// owns its own board-local slot, outside the reserved player and guard IDs.
export const WILD_FACTION = 1;
export const GUARD_FACTION = 2;
const FIRST_GUEST_FACTION = 5;
export const MULTIPLAYER_MAX_PLAYERS = 8;
export const MULTIPLAYER_PLAYER_FACTIONS = Object.freeze([
    0, ...Array.from({ length: MULTIPLAYER_MAX_PLAYERS - 1 }, (_, i) => FIRST_GUEST_FACTION + i),
]);
const firstVillageFaction = MULTIPLAYER_PLAYER_FACTIONS.at(-1) + 1;
export class FactionRelations {
    static of(actor) { return actor.factionId ?? actor.side ?? 0; }
    static opponents(source, target) { return FactionRelations.hostile(FactionRelations.of(source), FactionRelations.of(target)); }
static village(slot) { return firstVillageFaction + slot; }
static hostile(a, b) {
    if (a === b) return false;
    // Only a player may contest a regional objective.
    if (a === GUARD_FACTION || b === GUARD_FACTION)
        return MULTIPLAYER_PLAYER_FACTIONS.includes(a === GUARD_FACTION ? b : a);
    return true;
}
}



// Regional objectives only supply identity and location.
export const STRONGHOLDS = [
    { board: 0, x: 1480, y: 750, factionId: GUARD_FACTION, name: '새싹 관문 마을' },
    { board: 1, x: 3530, y: 750, factionId: GUARD_FACTION, name: '메모리 관문 마을' },
    { board: 2, x: 5630, y: 750, factionId: GUARD_FACTION, name: '황금 관문 마을' },
    { board: 3, x: 7780, y: 650, factionId: GUARD_FACTION, name: '압연 거대 IC' },
    { board: 4, x: 9800, y: 820, factionId: GUARD_FACTION, name: '축전 거대 IC' },
    { board: 5, x: 11580, y: 795, factionId: GUARD_FACTION, name: '변전 거대 IC' },
];

// Assembly mutates only its owned fresh definition, never a shared caller-owned config.
export class CampaignContent {
    constructor(base) {
        this.definition=base;
        this.#populate();
    }
    #populate() {
        const config=this.definition;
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
        const roster = [
            ['artillery', '곡사포병', '예고한 위치에 곡사탄을 떨어뜨려 적을 밀어냅니다.', '#dca979'],
            ['piercer', '관통포병', '조준 뒤 일직선의 적들을 관통합니다.', '#8dbbcc'],
            ['charger', '돌파병', '짧은 돌진으로 접촉한 적 전열을 밀어냅니다.', '#dc9470'],
            ['electric', '전격병', '가까운 적 사이를 잇는 전격을 방출합니다.', '#81c5ce'],
            ['repair', '수리병', '다친 아군과 코어에 접근해 전류로 수리합니다.', '#9fbb82'],
            [
                'bomber',
                '자폭병',
                '적에게 도약해 착지한 뒤 폭발합니다. 도약할 수 없으면 지상에서 점화하며, 폭발은 적에게만 피해와 밀림을 주고 가까운 적 자폭병을 점화합니다.',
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
        config.units.charger.radius *= 2;
        config.units.electric.radius = config.units.charger.radius;
        // Only the charger is drawn as a heavy body. Collision is independent of art.
        config.units.charger.renderScale = 0.94 * 2;
        config.units.repair.heal = { amount: 50, energy: 1 };
        config.units.artillery.special = {
            kind: 'artillery',
            tellMs: 1000,
            range: 800,
            minRange: 100,
            blastRadius: 75,
            flightMs: 800,
            shellRadius: 7,
            recoverMs: 350,
            cooldownMs: 3000,
            damage: 150,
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
            cooldownMs: 1500,
            // Used only for roster valuation. Hits read the solver's impulse.
            referenceDamage: 100,
        };
        config.units.bomber.special = {
            kind: 'fuse',
            tellMs: 1000,
            chainTellMs: 450,
            range: 60,
            blastRadius: 75,
            damage: 75,
            impulse: 255,
            leap: { maxDistance: 300, tellMs: 300 },
        };
        config.units.piercer.special = {
            kind: 'piercer',
            tellMs: 550,
            range: 600,
            width: 22,
            recoverMs: 300,
            cooldownMs: 2000,
            damage: 100,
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
}
