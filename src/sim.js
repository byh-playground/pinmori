import { CAMPAIGN_TERRAIN_GENERATION } from './campaign-terrain.js';
import {
    BASIC_TYPES,
    BASIC_PRODUCTION,
    UNIT_BASE,
    UNIT_STATS,
    TUNING_STEP,
    RECIPES,
    TECH_FOR,
    REGION_SUPPLIES,
    FORMATIONS,
    SETTLEMENTS,
    GATES,
    DEPOSITS,
    FACTIONS,
    DUEL_GUEST_FACTION,
    MULTIPLAYER_MAX_PLAYERS,
    MULTIPLAYER_PLAYER_FACTIONS,
    extendContent,
    WORLD_LINKS,
    STARTER_ROUTE,
    PORTAL,
} from '@game/content';
import { SeededPRNG, tickTime, statelessRandom } from '@gamekit/deterministic';
import { MULTIPLAYER_TICK_MS } from './multiplayer-protocol.js';
import {
    OPEN_WORLD, createEcology, worldLoot, zoneAt, fieldDeath, villageDeath,
    serviceFields, serviceVillages, hasDueFields, hasDueVillages, withinOrigin, fieldGroupRules, fieldGroupHomeAllowed,
    createPlacementIndex, sleepingNear, chunkAt, putSleeping,
} from '@game/world-ecology';
import {
    isOpenCampaign, hasBoardEcology, boardPlayerIds, playerBoardId, processingBoardId, onPlayerBoard, boardRecord,
    boardRuntimeKey, withBoard, boardDefinition, prepareDuelBoard, duelBoardLayout, startCampaignWorld, attachCampaignRuntime,
    newBoardRecord, portalsFor, campaignVisible, campaignDiscovered, activateNeighborhood,
    settleNeighborhood, simulationChunks, savedBoardUnits, savedBoardVillages, savedBoardProjectiles,
} from '@game/board-runtime';
export { campaignVisible, campaignDiscovered };
import { hasSalvage, presentSalvage } from '@game/salvage';
import {
    DUEL, mirrorDuelPoint, selectDuelBoard, visibleInDuel,
} from '@game/duel-rules';
import { serializeSleepingUnits, decodeSleepingUnits } from './duel-sleeping-snapshot.js';
import { rulesOf } from './mode-rules.js';
import { ALL_ZONES, BOARD_COUNT, ZONES_PER_BOARD, boardZones, regionZone, zonesAround } from './multiplayer-grid.js';
import { analyzeRegion, entityRegion, ownsRegion, stampRegionBoard, projectRegionSnapshot, composeRegionSnapshots, extractAbandonedShards, REGION_ID_STRIDE } from './multiplayer-region.js';
import {
    UNIT_CHIP_WEIGHTS,
    UNIT_GROWTH,
    UNIT_LEVEL,
    unitLevelOf,
    unitLevelPower,
    unitLevelSize,
    unitLevelForPower,
    validUnitLevel,
    chipFromRoll,
    chipProgress,
    unitTrainingId,
    trainingBonus,
    trainingDescription,
} from '@game/unit-growth';
import { UniformGrid } from '@gamekit/spatial';
import {
    ObstacleField,
    SurfaceMotion,
    MotionResult,
    pointSegmentDistance,
} from '@gamekit/geometry';
import {
    ContactSolver,
    ContactEvent,
    ACTIVE,
    DYNAMIC,
    PAIRS,
    VERTICAL,
    SEPARATE,
    SOFT,
    SOLID,
} from '@gamekit/contact-solver';
import { PathGrid, RouteFinder, UNREACHED } from '@gamekit/pathfield';
import { terrainNavigation } from './terrain-navigation.js';
import { createUnitImpact } from './unit-impact.js';
import { buildRallySlots } from './rally-formation.js';
import {
    CAMPAIGN_BOSS, unitBodyScale, encounterLevelThreshold, bossPatternsFor, campaignGrowthScore,
    encounterBossLimit, fighterPower, GROWTH_WEIGHTS,
} from './campaign-encounters.js';
import { BOSS_PATTERN_EFFECT, stepBossPatterns, validBossPatterns } from './boss-patterns.js';
import { bossStrikeTouches, createBossStrikeShape } from './boss-pattern-geometry.js';

// Game policy and tuning are local. Shared geometry, timing and spatial algorithms are GameKit.
import {
    VILLAGE_CELL,
    villageCellSize,
    villageShape,
    villageBounds,
    localToWorld,
    worldToLocal,
    villageHeading,
    headingDelta,
    turnHeading,
    hullTravelDistance,
    interpolateVillageMotion,
    hullMotionClear,
    planVillageTurnRecovery,
    hullDistance,
    hullExterior,
    hullRayDistance,
    hullDetour,
    hullUnitMotion,
    hullSegmentDistance,
    hullSeparation,
    createVillageTerrain,
} from '@game/village-footprint';
export { VILLAGE_CELL };

// 적은 아군과 같은 병종·같은 수치를 쓴다. 난이도는 편성 수로만 정한다. loot는 방어대 전체의 전리품이다.
function rankedPatrol(board, x, y, [melee, shields, ranged], loot) {
    return {
        x,
        y,
        board,
        aggroRadius: 180 + board * 20,
        leashRadius: 325 + board * 40,
        guardScanRadius: 200 + board * 15,
        loot,
        ranks: [
            {
                type: 'melee',
                count: melee,
                offsetX: -210,
                spacing: 24,
                rows: 12,
                specialists:
                    board === 2
                        ? { 2: 'bomber', 3: 'bomber', 14: 'bomber' }
                        : { 3: 'bomber', 4: 'bomber' },
            },
            {
                type: 'shield',
                count: shields,
                offsetX: -90,
                spacing: 30,
                rows: 12,
                specialists:
                    board === 2 ? { 0: 'charger', 4: 'charger', 9: 'charger' } : { 1: 'charger' },
            },
            {
                type: 'ranged',
                count: ranged,
                offsetX: 60,
                spacing: 24,
                rows: 14,
                specialists:
                    board === 2 ? { 2: 'artillery', 6: 'artillery' } : { 2: 'artillery' },
            },
        ],
    };
}

function themedPatrol(board, x, y, groups, loot) {
    return {
        board,
        x,
        y,
        aggroRadius: 250,
        leashRadius: 420,
        guardScanRadius: 245,
        loot,
        ranks: groups.map(([type, count], index) => ({
            type,
            count,
            offsetX: (index - (groups.length - 1) / 2) * 40,
            spacing: 27,
            rows: 9,
        })),
    };
}

const TIMING = Object.freeze({
    simulationStepMs: MULTIPLAYER_TICK_MS,
    renderFrameMs: 1000 / 60,
    maxCatchupMs: 500,
    aiIntervalMs: 200,
    productionCheckMs: 200,
    settlementPolicyMs: 2000,
    preparationMergeMs: 500,
    settlementPrepareMs: 14000,
    giantSettlementPrepareMs: 24000,
    powerIntervalMs: 1000,
    depositIntervalMs: 1000,
    recallDurationMs: 7000,
    hitSoundIntervalMs: 133,
    killSoundIntervalMs: 167,
    showcaseDurationMs: 45000,
    hudIntervalMs: 200,
    maxRenderDeltaMs: 60,
});

export const MAX_VILLAGE_UNITS = 300;

export const CONFIG = {
    timing: TIMING,
    tickRate: 1000 / TIMING.simulationStepMs,
    seed: 271828,
    version: '0.38.5',
    units: {
        worker: {
            name: '일꾼',
            description: '부품을 찾아 마을까지 운반합니다.',
            ...UNIT_STATS.worker,
            radius: 8,
            cost: { parts: BASIC_PRODUCTION.parts, energy: BASIC_PRODUCTION.energy },
            productionMs: BASIC_PRODUCTION.durationMs,
            color: '#efbd54',
        },
        melee: {
            name: '돌격봇',
            description: '적에게 달라붙어 전선을 만듭니다.',
            ...UNIT_STATS.melee,
            radius: 9,
            cost: { parts: BASIC_PRODUCTION.parts, energy: BASIC_PRODUCTION.energy },
            productionMs: BASIC_PRODUCTION.durationMs,
            color: '#409aca',
        },
        ranged: {
            name: '원거리',
            description: '전선 뒤에서 에너지 탄을 발사합니다.',
            ...UNIT_STATS.ranged,
            radius: 8,
            cost: { parts: BASIC_PRODUCTION.parts * 1.5, energy: BASIC_PRODUCTION.energy * 2 },
            productionMs: BASIC_PRODUCTION.durationMs * 1.25,
            color: '#a68bce',
            tech: 'ranged',
            building: 'lab',
            frontOffset: -60,
        },
        shield: {
            name: '방패봇',
            description: '높은 체력과 방패로 앞줄을 지킵니다.',
            ...UNIT_STATS.shield,
            radius: 11,
            mass: 4,
            color: '#5db2ad',
            tech: 'shields',
            building: 'lab',
            frontOffset: 55,
            assaultSpeed: UNIT_BASE.speed,
        },
    },
    buildings: {
        core: {
            name: '코어',
            description: '마을의 중심. 파괴되면 안전한 곳에서 재건할 수 있습니다.',
            w: 2,
            h: 2,
            cost: { parts: 0, energy: 0 },
            buildMs: 0,
            max: 1,
            powerPerSecond: 5,
            color: '#f1c46a',
        },
        generator: {
            upgrade: 'power',
            name: '축전 발전소',
            description: '전류 +5/초 · 최대 전류 +100',
            w: 1,
            h: 2,
            cost: { parts: 50, energy: 0 },
            buildMs: 4000,
            storageCapacity: 100,
            levels: [
                { powerPerSecond: 5 },
                { powerPerSecond: 10 },
                { powerPerSecond: 20 },
            ],
            color: '#64c8b2',
        },
        factory: {
            upgrade: 'slots',
            name: '생산 소켓',
            description: '동시에 생산할 수 있는 병력 +1',
            w: 2,
            h: 1,
            cost: { parts: 70, energy: 0 },
            buildMs: 4000,
            color: '#e7ba5a',
        },
        housing: {
            upgrade: 'capacity',
            name: '메모리 주거동',
            description: `병력 정원 +25 (최대 ${MAX_VILLAGE_UNITS})`,
            w: 1,
            h: 2,
            cost: { parts: 50, energy: 0 },
            buildMs: 4000,
            color: '#86a8d1',
        },
        lab: {
            name: '트랜지스터 연구소',
            description: '새 병종과 전투 기술을 연구합니다.',
            w: 2,
            h: 1,
            cost: { parts: 60, energy: 0 },
            buildMs: 4000,
            color: '#bb99d0',
        },
        repair: {
            upgrade: 'repair',
            name: '수리 허브',
            description: '전류 1/초로 마을 근처 코어와 병력의 체력을 합계 25/초까지 수리합니다.',
            w: 1,
            h: 1,
            cost: { parts: 60, energy: 0 },
            buildMs: 4000,
            color: '#95bd83',
        },
        rapidTurret: {
            upgrade: 'damage',
            name: '다이오드 속사포',
            description: '빠른 단일 표적 사격',
            w: 1,
            h: 1,
            cost: { parts: 100, energy: 0 },
            buildMs: 4000,
            color: '#f3aa68',
            weapon: { kind: 'rapid', range: 800, damage: UNIT_BASE.damage, intervalMs: 500, energy: 1 },
        },
        capacitorTurret: {
            upgrade: 'damage',
            name: '축전 포격포',
            description: '장거리 범위 포격',
            w: 2,
            h: 1,
            cost: { parts: 150, energy: 0 },
            buildMs: 5000,
            tech: 'supportWeapons',
            color: '#e58d95',
            weapon: {
                kind: 'capacitor',
                range: 1000,
                minRange: 100,
                damage: UNIT_BASE.damage * 2,
                intervalMs: 2000,
                energy: 5,
                splashRadius: 50,
            },
        },
        coilTurret: {
            upgrade: 'damage',
            name: '유도 코일탑',
            description: '연쇄 전격 · 적 이동 감속',
            w: 1,
            h: 2,
            cost: { parts: 125, energy: 0 },
            buildMs: 5000,
            tech: 'supportWeapons',
            color: '#91c8f1',
            weapon: {
                kind: 'coil',
                range: 750,
                damage: UNIT_BASE.damage,
                intervalMs: 1500,
                energy: 3,
                chainRadius: 75,
                chainJumps: 2,
                chainDamageMultiplier: 0.5,
                slowMultiplier: 0.65,
                slowMs: 1200,
            },
        },
        // 관문 마을 전용. 예고한 지점에 충격파를 일으킨다.
        pulseTurret: {
            name: '충격 압착기',
            description: '예고한 지점에 충격파를 일으키는 관문 방어 시설',
            w: 2,
            h: 1,
            cost: { parts: 0, energy: 0 },
            buildMs: 5000,
            enemyOnly: true,
            color: '#e8a438',
            weapon: {
                kind: 'pulse',
                range: 230,
                intervalMs: 6000,
                tellMs: 2000,
                slamMs: 300,
                blastRadius: 125,
                damage: UNIT_BASE.damage * 2,
                baseDamage: UNIT_BASE.damage * 6,
                energy: 0,
            },
        },
    },
    techs: {
        ranged: {
            name: '펄스 사격',
            description: '원거리 생산 해금. 먼 거리에서 전선을 지원합니다.',
            cost: { parts: 60, energy: 0 },
            requires: [],
            building: 'lab',
            branch: '전투',
        },
        supportWeapons: {
            name: '지원 화기 회로',
            description: '축전 포격포와 유도 코일탑 건설 해금.',
            cost: { parts: 100, energy: 0 },
            requires: ['ranged'],
            building: 'lab',
            branch: '전투',
        },
        shields: {
            name: '전방 방패',
            description: '방패봇 생산 해금. 강한 적의 공격을 버팁니다.',
            cost: { parts: 80, energy: 0 },
            requires: ['ranged'],
            building: 'lab',
            branch: '전투',
        },
        overclock: {
            name: '전투 오버클록',
            description: '모든 전투 병력의 기본 공격력 +50%',
            cost: { parts: 150, energy: 0 },
            requires: ['ranged'],
            building: 'lab',
            branch: '전투',
            combatBonus: { damage: 0.5 },
        },
        durability: {
            name: '경량 합금',
            description: '모든 전투 병력의 기본 최대 체력 +25%. 현재 체력 비율을 유지합니다.',
            cost: { parts: 100, energy: 0 },
            requires: ['ranged'],
            building: 'lab',
            branch: '전투',
            combatBonus: { hp: 0.25 },
        },
        reinforcedArmor: {
            name: '복합 장갑',
            description: '모든 전투 병력의 기본 최대 체력 +25% 추가. 현재 체력 비율을 유지합니다.',
            cost: { parts: 200, energy: 0 },
            requires: ['durability', 'expansion'],
            building: 'lab',
            branch: '전투',
            combatBonus: { hp: 0.25 },
        },
        focusedFire: {
            name: '집중 사격',
            description: '모든 전투 병력의 기본 공격력 +25% 추가.',
            cost: { parts: 200, energy: 0 },
            requires: ['overclock', 'reinforcedArmor'],
            building: 'lab',
            branch: '전투',
            combatBonus: { damage: 0.25 },
        },
        expansion: {
            name: '정원 확장',
            description: '기본 병력 정원 100 · 코어 체력 +1000',
            cost: { parts: 100, energy: 0 },
            requires: [],
            branch: '마을',
        },
        industry: {
            name: '병렬 생산',
            description: '모든 생산 소켓의 생산 시간 50% 단축',
            cost: { parts: 100, energy: 0 },
            requires: ['expansion'],
            branch: '생산',
        },
        logistics: {
            name: '고속 연결 버스',
            description: '일꾼 이동속도 +50% · 한 번에 운반하는 부품 +100%',
            cost: { parts: 75, energy: 0 },
            requires: [],
            branch: '생산',
        },
        megacity: {
            name: '초고밀도 집적',
            description: `기본 병력 정원 ${MAX_VILLAGE_UNITS} · 코어 체력 +2000`,
            cost: { parts: 250, energy: 0 },
            requires: ['expansion', 'industry'],
            board: 1,
            branch: '마을',
        },
    },
    camps: {
        upperSpur: {
            x: 1080,
            y: 450,
            board: 0,
            aggroRadius: 150,
            leashRadius: 290,
            guardScanRadius: 150,
            loot: 240,
            ranks: [
                { type: 'melee', count: 4, offsetX: -30, spacing: 21, specialists: { 1: 'bomber' } },
                { type: 'shield', count: 1, offsetX: 0, spacing: 42 },
                { type: 'ranged', count: 3, offsetX: 30, spacing: 24 },
            ],
        },
        lowerSpur: {
            x: 1050,
            y: 1150,
            board: 0,
            aggroRadius: 150,
            leashRadius: 290,
            guardScanRadius: 150,
            loot: 270,
            ranks: [
                {
                    type: 'melee',
                    count: 5,
                    offsetX: -30,
                    spacing: 21,
                    specialists: { 1: 'bomber', 3: 'bomber' },
                },
                { type: 'shield', count: 1, offsetX: 0, spacing: 42, specialists: { 0: 'charger' } },
                { type: 'ranged', count: 2, offsetX: 30, spacing: 24 },
            ],
        },
        central: {
            x: 1110,
            y: 755,
            board: 0,
            aggroRadius: 175,
            leashRadius: 300,
            guardScanRadius: 225,
            loot: 840,
            ranks: [
                { type: 'melee', count: 5, offsetX: -60, spacing: 24, specialists: { 2: 'bomber' } },
                { type: 'shield', count: 8, offsetX: -15, spacing: 42, specialists: { 3: 'charger' } },
                {
                    type: 'ranged',
                    count: 10,
                    offsetX: 45,
                    spacing: 24,
                    specialists: { 4: 'artillery' },
                },
            ],
        },
        memoryEntrance: rankedPatrol(1, 2560, 500, [12, 7, 9], 640),
        memoryLower: rankedPatrol(1, 2800, 1100, [14, 11, 13], 825),
        memoryGuard: rankedPatrol(1, 3200, 550, [20, 17, 22], 1230),
        goldenEntrance: rankedPatrol(2, 4600, 450, [34, 30, 42], 1640),
        goldenLower: rankedPatrol(2, 4750, 1100, [38, 36, 48], 1850),
        goldenGuard: rankedPatrol(2, 5250, 600, [50, 50, 70], 2610),
        copperVanguard: themedPatrol(3, 7060, 370, [['melee', 18], ['charger', 8], ['shield', 8]], 850),
        copperFuse: themedPatrol(3, 7490, 1100, [['melee', 18], ['bomber', 10], ['charger', 6]], 950),
        capacitorBattery: themedPatrol(4, 9180, 280, [['ranged', 18], ['artillery', 10], ['electric', 8]], 1150),
        capacitorSupport: themedPatrol(4, 9600, 1140, [['shield', 12], ['ranged', 7], ['electric', 10]], 1300),
        powerLine: themedPatrol(5, 11400, 370, [['shield', 20], ['piercer', 16], ['electric', 12]], 1850),
        powerAssault: themedPatrol(5, 11050, 1260, [['charger', 18], ['shield', 8], ['ranged', 20]], 1750),
    },
    repair: { intervalMs: 1000, radius: 250, hpPerHub: 25, energyPerHub: 1 },
    // One contact/impulse policy for every unit and attack. World units and milliseconds.
    impact: {
        durationMs: 350, halfLifeMs: 175, contactMs: 200, maxSpeed: 320, settleSpeed: 5,
        restitution: 0.5, staggerSpeed: 45, hitStopMs: 100, hitStopCooldownMs: 300,
        referenceDamage: UNIT_BASE.damage, maxStrength: 2.5, edgeStrength: 0.25, recoilFraction: 0.2,
        // Like Rice, Beans & Boom!, a strong contact launches at the same ground/lift
        // ratio regardless of mass. Pinmori caps the speed for its own combat spacing.
        launch: { gravity: 1000, liftRatio: 0.625, airDrag: 0.4, maxSpeed: 560, burstGain: 2, ramGain: 3 },
        profiles: {
            melee: { mass: 1, speed: 120 },
            projectile: { mass: 0.5, speed: 160 },
            electric: { mass: 0.25, speed: 120 },
            pierce: { mass: 1, speed: 220 },
            area: { mass: 2, speed: 180 },
            burst: { mass: 2, speed: 255 },
            charge: { mass: 2, speed: 255 },
        },
    },
    economy: { energySampleMs: 1000, energyWindowMs: 5000 },
    boards: [
        {
            id: 0,
            x: 0,
            y: 0,
            w: 1800,
            h: 1500,
            name: '새싹 회로',
            subtitle: '작은 신호가 모이는 곳',
            palette: '#3a9877',
        },
        {
            id: 1,
            x: 2100,
            y: 0,
            w: 1800,
            h: 1500,
            name: '메모리 정원',
            subtitle: '더 넓은 세상을 연결하는 길',
            palette: '#428f91',
        },
        {
            id: 2,
            x: 4200,
            y: 0,
            w: 1800,
            h: 1500,
            name: '황금 프로세서',
            subtitle: '강력한 적 유닛이 기다리는 곳',
            palette: '#b39a61',
        },
    ],
};

extendContent(CONFIG);
const CAMPAIGN_MAP = Object.freeze({ width: CONFIG.worldWidth, height: 1500, boards: CONFIG.boards, bridges: CONFIG.bridges, landmarks: CONFIG.landmarks });
const PLAYER_TYPES = BASIC_TYPES;
const RESIDENT_TYPES = [...BASIC_TYPES, ...Object.keys(RECIPES)];
const COMBAT_TECHS = Object.entries(CONFIG.techs).filter(([, tech]) => tech.combatBonus);
const CAMPS = Object.entries(CONFIG.camps);
const MAX_ACTOR_RADIUS = Math.max(...Object.values(CONFIG.units).map((unit) => unit.radius)) * UNIT_LEVEL.maxSize;
const MAX_CAMPAIGN_ACTOR_RADIUS = Math.max(
    MAX_ACTOR_RADIUS,
    ...CAMPAIGN_BOSS.types.map((type) => CONFIG.units[type].radius * unitBodyScale(UNIT_LEVEL.maxLevel, true)),
);
const actorRadiusLimit = (state) => isOpenCampaign(state) ? MAX_CAMPAIGN_ACTOR_RADIUS : MAX_ACTOR_RADIUS;
// 스키마 3/4는 30 TPS 타이머 인코딩, 스키마 5는 새 고정 시간 간격을 사용한다.
export const SAVE_FORMAT = 5;
export const DUEL_FORMAT = 8;
export const MULTIPLAYER_FORMAT = 12;
const LEGACY_TICK_RATE = 30;
export const OUTDATED_SAVE = '이전 버전의 원정 기록은 이어 할 수 없어요. 새 원정을 시작해 주세요.';
export const TIME = tickTime({ tickRate: CONFIG.tickRate });
// Tick indices are sequence numbers. Ask GameKit whether the elapsed phase crosses a period,
// without adding persistent counters for stateless global cadence (audio and deposit refill).
function periodDue(state, periodMs) {
    if (state.tick === 0) return false;
    const previousUnits = (state.tick - 1) * (TIME.start(1000) / TIME.tickRate);
    return TIME.fires(previousUnits % TIME.start(periodMs), periodMs) > 0;
}
const MAX_TURRET_RANGE = Math.max(
    ...Object.values(CONFIG.buildings).map((building) => building.weapon?.range ?? 0),
);
const COIL = CONFIG.buildings.coilTurret.weapon;
const PROJECTILE = { speed: 450, radius: 4, durationMs: 1400 };
const TURRET_PROJECTILE = { rapidSpeed: 1100, capacitorSpeed: 850, radius: 4, flightSlackMs: 600 };
export const FP = 100;
const unitImpact = createUnitImpact(FP, TIME, CONFIG.impact, impactMass);
const { isAirborne } = unitImpact;
const IMPACT_REMAINDER_SCALE = 10000;
const FOLLOW = Object.freeze({ arrivalMs: 200, settleDistance: 1, bodyGap: 6, hullClearance: 45, goldenAngle: 2.399963229728653 });
const ATTACK_ADVANCE = { clearance: 100, startMargin: 25 };
// The alert is sampled at the existing AI cadence. The pulse is a player action,
// so its targets are checked again at command time, including after a restore.
const ESCORT = Object.freeze({
    scan: 900, guard: 250, dangerFloor: 10, reserveEvery: 4, pathPreview: 20,
    pulse: { energy: 50, parts: 0, cooldownMs: 10000, durationMs: 600, salvage: 50 },
});
const COMBAT_RADAR = new WeakMap();
const COMBAT_AI = Object.freeze({
    responseMs: 20000,
    scanRadius: 350,
    looseLeash: 550,
    pursuitMargin: 250,
    targetStickiness: 25,
    retreatFraction: 0.45,
    retreatMargin: 25,
    retreatStep: 100,
});
const BASE_ARRIVAL_DISTANCE = 6;
const NAVIGATION = {
    cellSize: 40,
    smallRadius: 12,
    largeRadius: 110,
    lookahead: 4,
    bridgeClearance: 50,
};
const SPAWN_PADDING = 30;
const CARGO_RADIUS = 25;
const SALVAGE = {
    searchRadius: 800,
    villageRadius: 900,
    dangerRadius: 120,
    siteDangerRadius: 100,
    pickupRadius: 20,
    crewSpacing: 27,
    crewReach: 55,
};
const RUNTIMES = new WeakMap();
const ENERGY_SPENDING = new WeakMap();
const DISTANCE = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const countBuilt = (state, type) =>
    state.buildings.reduce((n, b) => n + (b.type === type && b.progress >= 1 ? 1 : 0), 0);
export function getBuildingPosition(base, building, output = {}) {
    const cell = villageCellSize(base);
    return localToWorld(base,
        (building.col + building.w / 2 - base.cols / 2) * cell,
        (building.row + building.h / 2 - base.rows / 2) * cell, output);
}

// Technical integer bound, not a progression tier. All effects derive from the facility's own level.
const MAX_FACILITY_LEVEL = 1000000;
const FACILITY_GROWTH = Object.freeze({
    damageStep: 0.5,
    housingSlots: 25,
    upgradePremiumPercent: 125,
    upgradePremiumStepPercent: 10,
    costQuantum: 5,
    firstExpansionCellCost: 25,
    expansionCellCostStep: 6.25,
});
const facilityLevel = (building) => building.level ?? 1;
const sumBuiltLevels = (state, type) =>
    state.buildings.reduce(
        (sum, b) => sum + (b.type === type && b.progress >= 1 ? facilityLevel(b) : 0),
        0,
    );

export function getBuildingPowerPerSecond(building) {
    if (!(building?.progress >= 1)) return 0;
    const def = CONFIG.buildings[building.type];
    if (!def?.levels) return def?.powerPerSecond ?? 0;
    const level = facilityLevel(building);
    const last = def.levels.length;
    // Preserve the existing 5 / 10 / 20 output and extend the last increment linearly.
    const step = def.levels[last - 1].powerPerSecond - def.levels[last - 2].powerPerSecond;
    return def.levels[level - 1]?.powerPerSecond ??
        def.levels[last - 1].powerPerSecond + (level - last) * step;
}
const tuningMultiplier = (state, id) => 1 + TUNING_STEP * (state.upgrades?.[id] ?? 0);
const powerSources = (state) => {
    let corePowerPerSecond = 0;
    let generatorCount = 0;
    let generatorPowerPerSecond = 0;
    for (const building of state.buildings) {
        if (building.type === 'core') corePowerPerSecond += getBuildingPowerPerSecond(building);
        if (building.type === 'generator' && building.progress >= 1) {
            generatorCount++;
            generatorPowerPerSecond += getBuildingPowerPerSecond(building);
        }
    }
    const scale = tuningMultiplier(state, 'gridTuning');
    const padPowerPerSecond = getCircuitEffect(state)?.powerPerSecond ?? 0;
    corePowerPerSecond *= scale;
    generatorPowerPerSecond *= scale;
    return {
        corePowerPerSecond,
        generatorPowerPerSecond,
        generatorCount,
        padPowerPerSecond,
        powerPerSecond: corePowerPerSecond + generatorPowerPerSecond + padPowerPerSecond,
    };
};
const energyCapacity = (power) =>
    100 + power.generatorCount * CONFIG.buildings.generator.storageCapacity;

function hullExtent(base, dx, dy) {
    return hullRayDistance(base, dx || (dy ? 0 : 1), dy);
}
// Grid level is derived from the saved dimensions; technology stage still owns population,
// core HP and encounter pressure. The old 6×4 / 8×5 / 10×6 saves are levels 1 / 2 / 3.
export const getVillageLevel = (base) => (base.cols - 4) / 2;
const gridDimensions = (level) => ({ cols: 4 + 2 * level, rows: 3 + level });
const gridStage = (base) => getVillageLevel(base) - 1;
const villageExpansionCost = (level) => {
    const current = gridDimensions(level);
    const next = gridDimensions(level + 1);
    const addedCells = next.cols * next.rows - current.cols * current.rows;
    const cellCost = FACILITY_GROWTH.firstExpansionCellCost +
        FACILITY_GROWTH.expansionCellCostStep * (level - 1);
    return { parts: addedCells * cellCost, energy: 0 };
};
const gridRadiusLimit = (large) => large ? OPEN_WORLD.portalClearance / 2 : 1500 / 3;
function validVillageGrid(base, large) {
    if (!base || ![0, 1, 2].includes(base.stage) ||
        !Number.isSafeInteger(base.cols) || !Number.isSafeInteger(base.rows)) return false;
    // A denser deck must not unlock additional grid levels.
    if (base.compactGrid && base.cols > 40) return false;
    const level = getVillageLevel(base);
    if (!Number.isSafeInteger(level) || level < 1 || base.rows !== gridDimensions(level).rows)
        return false;
    const shape = villageShape(base);
    return Math.hypot(shape.halfWidth, shape.halfHeight) <= gridRadiusLimit(large);
}

export function getVillageExpansion(state) {
    const base = state.base;
    const level = getVillageLevel(base);
    const next = gridDimensions(level + 1);
    const cost = villageExpansionCost(level);
    const used = state.buildings.reduce((sum, b) => sum + b.w * b.h, 0);
    const result = {
        ok: false,
        code: 'inactive',
        level,
        cols: base.cols,
        rows: base.rows,
        nextCols: next.cols,
        nextRows: next.rows,
        used,
        cells: base.cols * base.rows,
        nextCells: next.cols * next.rows,
        cost,
    };
    if (state.status !== 'playing' || base.hp <= 0 || !playerOwned(state)) return result;
    const enlarged = { ...base, ...next };
    if (!validVillageGrid(enlarged, hasBoardEcology(state)))
        return { ...result, code: 'limit' };
    if (!costAvailable(state, cost)) return { ...result, code: 'parts' };
    const rt = runtime(state);
    const { terrain } = villageNavigation(rt, base);
    const villages = hasBoardEcology(state) ? savedBoardVillages(boardRecord(state)) : state.villages;
    if (!terrain.poseClear(enlarged) ||
        villages.some((v) => v.id !== ownerId(state) && v.base.hp > 0 && hullSeparation(enlarged, v.base)))
        return { ...result, code: 'space' };
    return { ...result, ok: true, code: 'ready' };
}

function expandVillage(state, expectedLevel) {
    const plan = getVillageExpansion(state);
    if (!plan.ok || plan.level !== expectedLevel) {
        event(state, 'warning', plan.code === 'space'
            ? '주변 장애물과 마을에서 떨어진 뒤 확장하세요.'
            : '마을 확장 조건이 변경되었습니다. 다시 확인하세요.');
        return;
    }
    spend(state, plan.cost);
    // Grow one column on each side. Alternate the new row between the two sides
    // to keep existing facilities near their old world positions and the core centered.
    for (const building of state.buildings) {
        building.col++;
        if (plan.level % 2 === 0) building.row++;
    }
    Object.assign(state.base, { cols: plan.nextCols, rows: plan.nextRows, route: null });
    state.base.radius = villageShape(state.base).halfWidth;
    recoverVillagePosition(state, runtime(state));
    effect(state, 'ring', state.base.x, state.base.y, {
        radius: villageShape(state.base).halfWidth, durationMs: 1200,
    });
    event(state, 'build', `마을 Lv.${plan.level + 1} · +${plan.nextCells - plan.cells}칸`, {
        villageExpanded: true,
        level: plan.level + 1,
        parts: plan.cost.parts,
        addedCells: plan.nextCells - plan.cells,
    });
}

const stageCapacity = (stage) => [25, 100, MAX_VILLAGE_UNITS][stage];
const capacity = (state, additionalHousing = 0, stage = state.base.stage) =>
    Math.min(MAX_VILLAGE_UNITS, stageCapacity(stage) + FACILITY_GROWTH.housingSlots * (sumBuiltLevels(state, 'housing') + additionalHousing));
export function getExpansionCapacity(state) {
    return { cap: capacity(state), nextCap: capacity(state, 0, 1) };
}
const unitCounts = (state) => {
    const counts = Object.fromEntries(RESIDENT_TYPES.map((type) => [type, 0]));
    const id = ownerId(state);
    for (const unit of state.units) if (unit.villageId === id && unit.hp > 0) counts[unit.type]++;
    return counts;
};
const unlockedTypes = (state) =>
    PLAYER_TYPES.filter(
        (key) =>
            !CONFIG.units[key].tech ||
            (state.research[CONFIG.units[key].tech] &&
                countBuilt(state, CONFIG.units[key].building) > 0),
    );
const nextId = (state) => ++worldOf(state).nextId;
const costAvailable = (state, cost) =>
    state.resources.parts >= cost.parts && state.resources.energy >= cost.energy;
const spend = (state, cost, category = 'production') => {
    state.resources.parts -= cost.parts;
    state.resources.energy -= cost.energy;
    if (cost.energy) recordPower(state, category, cost.energy);
};
function recordPower(state, category, value) {
    if (PREPARING.has(state)) return;
    // UI telemetry uses a fixed set of one-second totals and is reconstructed after loading.
    const { energySampleMs, energyWindowMs } = CONFIG.economy;
    const second = Math.floor(state.elapsedMs / energySampleMs);
    const owner = state.villages.find((v) => v.id === ownerId(state));
    let samples = ENERGY_SPENDING.get(owner);
    if (!samples) {
        samples = Array(energyWindowMs / energySampleMs).fill(null);
        ENERGY_SPENDING.set(owner, samples);
    }
    const index = second % samples.length;
    if (samples[index]?.second !== second)
        samples[index] = { second, production: 0, repair: 0, turret: 0, generation: 0 };
    samples[index][category] += value;
}

const VILLAGE_FIELDS = [
    'base',
    'resources',
    'energyCap',
    'buildings',
    'research',
    'upgrades',
    'ratios',
    'queue',
    'productionPaused',
    'order',
    'recallRemaining',
    'productionAcc',
    'powerAcc',
    'repairAcc',
    'stats',
];
const PORTAL_TRAVEL = new WeakMap();
const worldOf = (state) => state.world ?? state;

// Presentation samples belong to the completed tick, not to gameplay snapshots.
// An object may finish between two live snapshots; its actual endpoints must survive that tick.
const PRESENTATION_ENDS = new WeakMap();
const NO_PRESENTATION_ENDS = Object.freeze([]);
function beginPresentationTick(state) {
    const world = worldOf(state);
    const key = boardRuntimeKey(world);
    let record = PRESENTATION_ENDS.get(key);
    if (!record) {
        record = { tick: world.tick, samples: [] };
        PRESENTATION_ENDS.set(key, record);
    }
    record.tick = world.tick;
    record.samples.length = 0;
}
function recordPresentationEnd(state, kind, source, initialSource, initialTimeMs, endTimeMs) {
    const world = worldOf(state);
    const record = PRESENTATION_ENDS.get(boardRuntimeKey(state));
    if (!record || record.tick !== world.tick || initialTimeMs >= endTimeMs)
        throw new Error('Invalid presentation lifetime');
    record.samples.push({ kind, source, initialSource, initialTimeMs, endTimeMs });
}
export function getPresentationEnds(state) {
    const record = PRESENTATION_ENDS.get(boardRuntimeKey(state));
    return record?.tick === state.tick ? record.samples : NO_PRESENTATION_ENDS;
}

function launchDeckPose(state, timeMs = state.elapsedMs) {
    const { stage, moving, compactGrid, cols, rows } = state.base;
    return { stage, moving: Boolean(moving), timeMs, ...(compactGrid && { compactGrid, cols, rows }) };
}
function validLaunchDeck(deck) {
    return !!deck && [0, 1, 2].includes(deck.stage) && typeof deck.moving === 'boolean' &&
        (!deck.compactGrid || validVillageGrid(deck, true)) &&
        Number.isSafeInteger(deck.timeMs) && deck.timeMs >= 0;
}
// Only old campaign saves lack the immutable launch deck observation. Migrate once on load.
function migrateProjectileLaunches(state) {
    const owners = new Map();
    for (const village of state.villages)
        for (const building of village.buildings) owners.set(building.id, village);
    for (const shot of state.projectiles) {
        if (!shot.turret || shot.launchDeck) continue;
        const owner = owners.get(shot.buildingId);
        if (!owner) throw new Error('Saved projectile has no launch owner');
        shot.launchDeck = launchDeckPose(owner, Math.max(0, state.elapsedMs - shot.ageMs + TIME.stepMs));
    }
}
function primaryPlayer(state) {
    if (!worldOf(state).multiplayer) return state.villages[0];
    const ids = boardPlayerIds(state);
    return state.villages?.find(v => ids.includes(v.id)) ??
        worldOf(state).openWorld.boards.filter(Boolean).flatMap(b => b.villages).find(v => ids.includes(v.id));
}
const ownerId = (state) => state.world ? state.id : worldOf(state).multiplayer ? primaryPlayer(state)?.id : 0;
const portalKey = state => worldOf(state).multiplayer ? state : worldOf(state);
const portalFor = state => playerOwned(state) ? PORTAL_TRAVEL.get(portalKey(state)) : null;
export const getWorldMap = (state) =>
    hasBoardEcology(state) ? boardDefinition(state).map : CAMPAIGN_MAP;
export const playerOwned = (state) => boardPlayerIds(state).includes(ownerId(state));
const experienceOf = (state) => rulesOf(state).perPlayerState
    ? (state.world ? state : primaryPlayer(state)).unitExperience
    : worldOf(state).unitExperience;
const owned = (state, unit) => unit.villageId === ownerId(state);
export const hostile = (source, target) =>
    FACTIONS[source.factionId ?? source.side ?? 0].hostiles.includes(
        target.factionId ?? target.side ?? 0,
    );
const villageOf = (state, unit) =>
    unit.villageId == null
        ? worldOf(state)
        : (state.villages.find((v) => v.id === unit.villageId) ?? worldOf(state));
function attachVillage(world, village) {
    Object.setPrototypeOf(village, world);
    Object.defineProperty(village, 'world', { value: world });
    // Legacy saves did not store the deck angle; preserve their original visual orientation.
    village.base.heading ??= 0;
    village.base.turnBlockedMs ??= 0;
    Object.assign(village.base, {
        id: village.id,
        villageId: village.id,
        ...(village.boardId != null && { boardId: village.boardId }),
        factionId: village.factionId,
        side: village.factionId === 0 ? 0 : 1,
        radius: villageShape(village.base).halfWidth,
        isCore: true,
    });
    return village;
}
function attachPlayerFields(state, player = state.villages[0]) {
    const current = state.multiplayer ? () => primaryPlayer(state) : () => player;
    for (const key of VILLAGE_FIELDS)
        Object.defineProperty(state, key, {
            configurable: true,
            enumerable: false,
            get: () => current()[key],
            set: (value) => {
                current()[key] = value;
            },
        });
}
function initializeWorld(state) {
    const player = { id: 0, name: '핀모리', factionId: 0 };
    for (const key of VILLAGE_FIELDS) {
        player[key] = state[key];
        delete state[key];
    }
    state.villages = [attachVillage(state, player)];
    attachPlayerFields(state);
    state.openedRegions = [];
    state.clearedRegions = [];
    state.combatAlerts = {};
}
const formationOf = (v) => v.gate === undefined ? FORMATIONS[v.formation] : GATES[v.gate];
function makeSettlement(state, site) {
    const { name, factionId, board, x, y, gate } = site;
    const formation = gate === undefined ? site.formation : -1;
    const formationData = gate === undefined ? FORMATIONS[formation] : GATES[gate];
    const stage = site.stage ?? (site.giant ? 2 : 1);
    const rank = site.level != null ? 0 : gate === undefined ? (site.rank ?? Math.max(1, board - 2)) : 0;
    const hp = site.hp ?? (site.giant ? 45000 : 2500) * (1 + 0.5 * rank);
    const v = attachVillage(state, {
        id: nextId(state),
        name,
        factionId,
        board,
        ...(worldOf(state).multiplayer && { regionZone: site.slotId != null ? boardRecord(state).ecology.villageSlots[site.slotId].regionZone : regionZone(processingBoardId(state),x,y) }),
        ...(hasBoardEcology(state) && { boardId: processingBoardId(state), ecologyLevel: site.level ?? 1, ...(site.slotId != null && { villageSlot: site.slotId }) }),
        formation,
        ...(gate !== undefined && { gate }),
        rank,
        giant: !!site.giant,
        key: site.key,
        home: { x, y },
        discovered: false,
        policyPhase: 0,
        policyAcc: 0,
        base: {
            x,
            y,
            hp,
            maxHp: hp,
            stage,
            cols: [6, 8, 10][stage],
            rows: [4, 5, 6][stage],
            target: null,
            moving: false,
            dir: Math.PI,
            heading: 0,
            turnBlockedMs: 0,
            route: null,
        },
        resources: { parts: site.parts ?? (site.giant ? 2500 : 800), energy: site.energy ?? 200 },
        energyCap: 200,
        buildings: [],
        research: {
            ranged: true,
            shields: true,
            expansion: true,
            industry: true,
            supportWeapons: true,
            logistics: true,
        },
        upgrades: { attackTuning: rank, hullTuning: rank },
        ratios:
            gate === undefined
                ? {
                      worker: site.giant ? 2 : 10,
                      melee: formationData.melee,
                      ranged: (site.giant ? 98 : 90) - formationData.melee,
                  }
                : { worker: 0, melee: formationData.melee, ranged: 100 - formationData.melee },
        queue: [],
        productionPaused: false,
        order: { type: 'follow', x, y, targetId: null },
        recallRemaining: 0,
        productionAcc: 0,
        powerAcc: 0,
        repairAcc: 0,
        stats: { kills: 0, losses: 0, partsCollected: 0, produced: 0 },
    });
    for (const type of formationData.units) {
        v.research[TECH_FOR[type]] = true;
    }
    const mounts = site.mounts ?? [
        ['core', 2, 1],
        ['lab', 0, 2],
        ['factory', 0, 0],
        ['factory', 2, 0],
        ['generator', 4, 0],
        [formationData.turret, 5, 2],
        ['repair', 0, 3],
        ...(site.giant
            ? [
                  ['factory', 6, 0],
                  ['generator', 8, 0],
                  [formationData.turret, 6, 4],
                  ['housing', 9, 1],
              ]
            : []),
    ];
    for (const [type, col, row] of mounts) v.buildings.push(makeBuilding(v, type, col, row));
    state.villages.push(v);
    recoverVillagePosition(v, runtime(state));
    if (site.prepare !== false) prepareSettlement(v);
    return v;
}
// A newly discovered village has a finite, authored preparation budget. Reconstruct its opening
// roster by advancing the actual sockets, generation and merge commands before entering the map.
const PREPARING = new WeakSet();
// AI stages its first missing squad through the same paid basic production and merge commands.
function settlementStaging(v, counts, queued) {
    const formation = formationOf(v);
    const desired = formation.army ?? (v.giant ? 85 : 35);
    const type = formation.units.find((type) => counts[type] < RECIPES[type].count);
    const targets = {};
    if (type) {
        for (const [material, quantity] of Object.entries(RECIPES[type].materials))
            targets[material] = quantity + (material === 'worker' ? workforceTarget(v) : 0);
    }
    const missing = Object.entries(targets).reduce(
        (sum, [material, quantity]) => sum + Math.max(0, quantity - counts[material] - queued[material]),
        0,
    );
    const goal = Math.min(
        capacity(v),
        Math.max(desired, populationOf(counts) + populationOf(queued) + missing),
    );
    return { type, targets, goal };
}
function prepareSettlement(v) {
    PREPARING.add(v);
    const formation = formationOf(v);
    const durationMs =
        formation.prepareMs ??
        (v.giant ? TIMING.giantSettlementPrepareMs : TIMING.settlementPrepareMs);
    let remainingUnits = TIME.start(durationMs),
        commandAcc = 0,
        mergeIndex = 0;
    while (!TIME.done(remainingUnits)) {
        if (formation.army) {
            const counts = unitCounts(v);
            const staging = settlementStaging(v, counts, queuedCounts(v));
            v.productionPaused = populationOf(counts) + v.queue.length >= staging.goal;
        }
        updateEconomy(v);
        commandAcc = TIME.every(commandAcc, TIMING.preparationMergeMs, () => {
            const staging = settlementStaging(v, unitCounts(v), queuedCounts(v));
            const type = staging.type ?? formation.units[mergeIndex % formation.units.length];
            if (type && mergeBatch(v, type, true)) mergeIndex++;
        });
        remainingUnits = TIME.advance(remainingUnits);
    }
    PREPARING.delete(v);
}
function workforceFloor(state) {
    if (state.gate !== undefined) return 0;
    return state.base.stage > 0 || (!isOpenCampaign(state) && state.unlockedBoard > 0) ? 10 : 3;
}
function workforceTarget(state) {
    return Math.max(
        workforceFloor(state),
        Math.round((capacity(state) * state.ratios.worker) / 100),
    );
}
function eligibleMaterial(state, unit) {
    return (
        owned(state, unit) &&
        unit.hp > 0 &&
        !unit.special &&
        !unit.impact &&
        !unit.attackMs &&
        !unit.hitMs &&
        unit.targetId == null &&
        unit.action !== 'attack' &&
        !unit.carry &&
        unit.nodeId == null &&
        sameCombatBoard(worldOf(state), unit, state.base)
    );
}
const populationOf = (counts) => Object.values(counts).reduce((sum, count) => sum + count, 0);
const recipeSize = (recipe) => populationOf(recipe.materials);

function mergePlan(state, type) {
    const batch = RECIPES[type],
        recipe = batch.materials,
        counts = unitCounts(state),
        ready = {},
        ownedMaterials = {},
        chosen = [];
    const unlocked = Boolean(state.research[TECH_FOR[type]]);
    let possible = Infinity,
        reason = '';
    for (const [material, quantity] of Object.entries(recipe)) {
        const candidates = state.units.filter(
            (u) => u.type === material && eligibleMaterial(state, u),
        );
        const available =
            material === 'worker'
                ? Math.max(0, Math.min(candidates.length, counts.worker - workforceTarget(state)))
                : candidates.length;
        ready[material] = available;
        ownedMaterials[material] = counts[material];
        possible = Math.min(possible, Math.floor(available / quantity));
        chosen.push(...candidates.slice(0, Math.min(available, quantity)));
        if (available < quantity && !reason)
            reason =
                material === 'worker' && counts.worker - quantity < workforceTarget(state)
                    ? '생활 일꾼 목표를 보존해야 합니다.'
                    : CONFIG.units[material].name +
                      ' ' +
                      (quantity - available) +
                      '기 부족 · 비전투·비운반 재료 필요';
    }
    const growth = batch.count - recipeSize(batch);
    const population = populationOf(counts);
    let populationBlocked = false;
    // A reduction is always allowed by population, even above the hard cap after a load.
    // Only population-increasing recipes are subject to the existing quota rules.
    if (growth > 0) {
        const room = capacity(state) - population;
        const hardLimitBatches = Math.max(0, Math.floor((MAX_VILLAGE_UNITS - population) / growth));
        const batches = room < 0 ? 0 : Math.min(Math.floor(room / growth) + 1, hardLimitBatches);
        possible = Math.min(possible, batches);
        if (!batches) {
            populationBlocked = true;
            reason = '정원 초과 · 인구가 늘어나는 합성은 대기합니다.';
        }
    }
    if (!unlocked) {
        possible = 0;
        reason = '적 처치 보상으로 병종 칩을 발견하세요.';
    }
    return {
        type,
        name: CONFIG.units[type].name,
        recipe,
        count: batch.count,
        ready,
        ownedMaterials,
        possible,
        populationBlocked,
        owned: counts[type],
        unlocked,
        ok: possible > 0,
        reason: reason || '합성 가능',
        chosen,
    };
}
// Rank distribution, readiness and execution share authoritative eligibility.
export function getFusionGroups(state, type) {
    if (!Object.hasOwn(RECIPES, type)) return [];
    const groups = new Map();
    for (const unit of state.units) {
        if (!owned(state, unit) || unit.type !== type || unit.hp <= 0) continue;
        const rank = unitLevelOf(unit);
        if (!groups.has(rank)) groups.set(rank, { rank, count: 0, ready: 0 });
        const group = groups.get(rank);
        group.count++;
        if (eligibleMaterial(state, unit)) group.ready++;
    }
    return [...groups.values()].sort((a, b) => a.rank - b.rank);
}

export function getFusionPlan(state, type, rank) {
    const empty = { type, rank, ready: 0, count: 0, consumed: 0, freed: 0, targets: [], ok: false, code: 'unavailable' };
    if (!Object.hasOwn(RECIPES, type) || !Number.isInteger(rank) || rank < 1 || rank >= UNIT_LEVEL.maxLevel)
        return { ...empty, code: 'limit' };
    if (state.status !== 'playing' || state.base.hp <= 0 || !state.research[TECH_FOR[type]]) return empty;
    const candidates = state.units.filter(u => u.type === type && unitLevelOf(u) === rank && eligibleMaterial(state, u))
        .sort((a, b) => a.id - b.id);
    const count = Math.floor(candidates.length / UNIT_LEVEL.fusionMaterials);
    const consumed = count * UNIT_LEVEL.fusionMaterials;
    const def = CONFIG.units[type];
    const damage = Math.max(def.damage ?? 0, def.special?.damage ?? 0);
    const stats = (r) => ({
        hp: unitMaxHp(state, type, true, r),
        value: type === 'repair' ? repairUnitAmount(state, type, r) : damage * residentDamageMultiplier(state, type, r),
        size: unitLevelSize(r),
    });
    const before = stats(rank), after = stats(rank + 1);
    const safe = [after.hp, after.value].every(n => Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER);
    return { ...empty, ready: candidates.length, count: safe ? count : 0,
        consumed: safe ? consumed : 0, freed: safe ? consumed - count : 0,
        targets: safe ? candidates.slice(0, consumed).map(u => u.id) : [],
        before, after, ok: safe && count > 0, code: !safe ? 'limit' : count ? 'ready' : 'short' };
}

function fuseRankBatch(state, type, rank, targets) {
    const p = getFusionPlan(state, type, rank);
    if (!p.ok || !Array.isArray(targets) || targets.length !== p.targets.length ||
        targets.some((id, i) => id !== p.targets[i])) {
        event(state, 'warning', '합성 가능 병력이 변경되었습니다. 다시 확인하세요.');
        return false;
    }
    const byId = new Map(state.units.map(u => [u.id, u]));
    const consumed = new Set(p.targets.map(id => byId.get(id)));
    const exits = [];
    for (let i = 0; i < p.count; i++) {
        const exit = fusionBirthPosition(state, type, consumed, exits, rank + 1);
        if (!exit) {
            event(state, 'warning', '합성 부대의 출구가 막혀 있습니다.');
            return false;
        }
        exits.push(exit);
    }
    const world = worldOf(state);
    const materials = [...consumed];
    world.units = world.units.filter(u => !consumed.has(u));
    for (let i = 0; i < exits.length; i++) {
        const group = materials.slice(i * UNIT_LEVEL.fusionMaterials, (i + 1) * UNIT_LEVEL.fusionMaterials);
        const hp = group.reduce((sum, u) => sum + u.hp, 0);
        const maxHp = group.reduce((sum, u) => sum + u.maxHp, 0);
        const exit = exits[i];
        const unit = addUnit(state, type, 0, exit.x, exit.y, { level: rank + 1 });
        unit.hp = unit.maxHp * hp / maxHp;
        mergeEffect(state, unit, group, 0, 1, rank + 1);
    }
    event(state, 'merge', CONFIG.units[type].name + ' ' + p.count + '기 · 등급 ' + (rank + 1) + ' 합성 완료', {
        unitType: type, count: p.count, unitLevel: rank + 1, freed: p.freed, x: exits[0].x, y: exits[0].y,
    });
    return true;
}

// Compression releases the material footprints. Reuse those positions rather than
// requiring the already overcrowded village perimeter to hold additional bodies.
function canPlaceBirth(state, x, y, radius, consumed, reserved) {
    return !state.units.some(u => !consumed?.has(u) && u.hp > 0 &&
        Math.hypot(u.x - x, u.y - y) < u.radius + radius) &&
        !reserved.some(point => Math.hypot(point.x - x, point.y - y) < 2 * radius) &&
        !state.villages.some(v => hullDistance(v.base, { x, y }) < radius) &&
        (!hasBoardEcology(state) || (
            !boardRecord(state).ecology.dormantVillages.some(({ village }) => hullDistance(village.base, { x, y }) < radius) &&
            !sleepingNear(boardRecord(state).ecology, { x, y }, radius + actorRadiusLimit(state))
                .some(u => DISTANCE(u, { x, y }) < u.radius + radius)
        ));
}
function fusionBirthPosition(state, type, consumed, reserved, rank = recruitUnitLevel(state)) {
    const rt = runtime(state);
    const radius = CONFIG.units[type].radius * unitLevelSize(rank);
    const accept = (x, y) => canPlaceBirth(state, x, y, radius, consumed, reserved);
    for (const unit of consumed) {
        const x = rt.surface.round(unit.x), y = rt.surface.round(unit.y);
        if (rt.field.pointClear(x, y, radius) && accept(x, y)) return { x, y };
    }
    // The larger result may need a small shift around one of the vacated sites.
    for (const unit of consumed) {
        if (nearbyPosition(rt, unit.x, unit.y, radius, radius * 3,
            (x, y) => accept(x, y) && rt.field.segmentClear(unit.x, unit.y, x, y, radius, null, true, 0)))
            return { x: rt.motion.x, y: rt.motion.y };
    }
    return birthPosition(state, type, consumed, reserved, rank);
}

function birthPosition(state, type, consumed = null, reserved = [], rank = recruitUnitLevel(state)) {
    const rt = runtime(state),
        base = state.base,
        radius = CONFIG.units[type].radius * unitLevelSize(rank);

    const start = ((worldOf(state).nextId % (2 ** 32)) + reserved.length) * FOLLOW.goldenAngle;
    // Try multiple perimeter exits; production reservations survive a blocked perimeter.
    for (let k = 0; k < (rank > 1 ? 192 : consumed ? 48 : 16); k++) {
        const angle = start + k * FOLLOW.goldenAngle;
        const extent = hullExtent(base, Math.cos(angle), Math.sin(angle));
        const distance = extent + Math.max(SPAWN_PADDING, radius + 1) +
            (consumed ? Math.floor(k / 24) * (radius * 2 + 4) : 0);
        if (
            !positionFromAnchor(
                rt,
                base,
                base.x + Math.cos(angle) * distance,
                base.y + Math.sin(angle) * distance,
                radius,
                extent + radius + 1 / FP,
            )
        )
            continue;
        const { x, y } = rt.motion;
        if (!canPlaceBirth(state, x, y, radius, consumed, reserved)) continue;
        return { x, y };
    }
    return null;
}
function mergeEffect(state, unit, materials, index, count, rank = 1) {
    if (PREPARING.has(state)) return;
    // Only local expedition effects carry the consumed positions. Copy coordinates, not actors.
    const local = !rulesOf(state).perPlayerState && playerOwned(state);
    const origins = local ? [] : null;
    if (local) {
        // Split the input squad across exits. Expanding recipes share an origin between results.
        for (let i = index % materials.length; i < materials.length; i += count) {
            origins.push(materials[i].x, materials[i].y);
        }
    }
    effect(state, 'merge', unit.x, unit.y, {
        side: unit.side,
        unitType: unit.type,
        radius: 45 * unitLevelSize(rank),
        durationMs: local ? 1000 : 500,
        ...(local && { origins, sourceId: unit.id }),
    });
}
function mergeBatch(state, type, quiet = false) {
    if (!Object.hasOwn(RECIPES, type)) return false;
    const p = mergePlan(state, type);
    if (!p.ok) {
        if (!quiet) event(state, 'warning', p.reason);
        return false;
    }
    const consumed = new Set(p.chosen);
    const exits = [];
    // Plan the entire squad without mutating the world; a blocked exit cannot eat materials.
    for (let i = 0; i < p.count; i++) {
        const exit = p.count < consumed.size
            ? fusionBirthPosition(state, type, consumed, exits)
            : birthPosition(state, type, consumed, exits);
        if (!exit) {
            if (!quiet) event(state, 'warning', '합성 부대의 출구가 막혀 있습니다.');
            return false;
        }
        exits.push(exit);
    }
    let hp = 0, maxHp = 0;
    for (const unit of consumed) {
        hp += unit.hp;
        maxHp += unit.maxHp;
    }
    const world = worldOf(state);
    world.units = world.units.filter((unit) => !consumed.has(unit));
    for (const [index, exit] of exits.entries()) {
        const unit = addUnit(state, type, 0, exit.x, exit.y);
        unit.hp = (unit.maxHp * hp) / maxHp;
        mergeEffect(state, unit, p.chosen, index, exits.length);
    }
    event(state, 'merge', p.name + ' ' + p.count + '기 합성 완료', {
        unitType: type, count: p.count, freed: consumed.size - p.count, x: exits[0].x, y: exits[0].y,
    });
    return true;
}
function queueBasic(state, type, emergency = false) {
    const def = CONFIG.units[type],
        durationMs = productionDuration(state, type);
    if (!emergency) spend(state, def.cost, 'production');
    state.queue.push({
        type,
        durationMs,
        remainingMs: durationMs,
        time: TIME.start(durationMs),
        ...(emergency && { emergency: true }),
    });
}
const REBUILD_SPAWN_RADIUS = 3 * OPEN_WORLD.simulationChunk;
const REBUILD_SPAWN_MIN_SHIFT = 650;
const REBUILD_SPAWN_PLAYER_CLEARANCE = OPEN_WORLD.exclusion + PORTAL.exitSearchRadius;

function planMultiplayerRebuild(state, definition) {
    const {start, portals, strongholds} = definition;
    const world = worldOf(state), id = ownerId(state);
    const rng = new SeededPRNG(statelessRandom(world.seed ^ id, world.tick));
    const candidates = [];
    for (let ring = 1; ring <= REBUILD_SPAWN_RADIUS / OPEN_WORLD.simulationChunk; ring++) {
        for (let i = 0; i < 8; i++) {
            const angle = i * Math.PI / 4;
            candidates.push({
                x: Math.round(start.x + Math.cos(angle) * ring * OPEN_WORLD.simulationChunk),
                y: Math.round(start.y + Math.sin(angle) * ring * OPEN_WORLD.simulationChunk),
            });
        }
    }
    for (let i = candidates.length - 1; i > 0; i--) {
        const j = rng.nextInt(i + 1);
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    const otherVillages = state.villages.filter(v=>v.id!==id&&playerOwned(v)&&v.base.hp>0);
    const otherIds = new Set(otherVillages.map(v=>v.id));
    const threats = [
        ...otherVillages.map(v=>v.base),
        ...state.units.filter(u=>otherIds.has(u.villageId)&&u.hp>0),
    ];
    const previous = state.lastMultiplayerRebuild?.boardId === state.boardId ? state.lastMultiplayerRebuild : null;
    const safe = point =>
        point.x >= PORTAL.exitSearchRadius && point.y >= PORTAL.exitSearchRadius &&
        point.x <= OPEN_WORLD.boardSize - PORTAL.exitSearchRadius &&
        point.y <= OPEN_WORLD.boardSize - PORTAL.exitSearchRadius &&
        DISTANCE(point,state.base)>=REBUILD_SPAWN_MIN_SHIFT &&
        (!previous || DISTANCE(point,previous)>=REBUILD_SPAWN_MIN_SHIFT) &&
        threats.every(actor=>DISTANCE(point,actor)>=REBUILD_SPAWN_PLAYER_CLEARANCE) &&
        portals.every(portal=>DISTANCE(point,portal)>=OPEN_WORLD.portalClearance) &&
        (state.clearedRegions.includes(state.boardId) ||
            strongholds.every(site=>DISTANCE(point,site)>=OPEN_WORLD.starter.protectedRadius));
    const army = STARTING_ARMY.map(type=>({radius:CONFIG.units[type].radius}));
    for (const point of candidates) {
        if (!safe(point)) continue;
        const plan = planLocalArrival(state,point,army,{...state.base,heading:0,dir:0},id);
        if (plan&&safe(plan.base)) return plan;
    }
    return null;
}

function rebuild(state) {
    const rules = rulesOf(state);
    if (state.status !== 'defeat' || !rules.expedition) return;
    const definition = isOpenCampaign(state) ? boardDefinition(state) : null;
    const plan = rules.multiplayer ? planMultiplayerRebuild(state,definition) : null;
    let start = rules.multiplayer ? plan?.base : definition?.start ?? {x:400,y:850};
    if (rules.soloExpedition && definition?.starter) {
        // Use the same mine-side origin as the opening. The deck may have grown since then.
        const deck = { ...state.base, heading: 0, dir: 0 };
        const opening = campaignOpening(definition);
        const clearance = OPEN_WORLD.exclusion / 2;
        const safe = point => state.units.every(unit =>
            unit.hp <= 0 || !hostile(deck, unit) || DISTANCE(point, unit) >= clearance);
        start = planLocalArrival(state, opening, [], deck, 0, safe)?.base;
        if (!start) {
            // A defeat can freeze a horde right on top of the mine. Search the whole
            // starting clearing instead of retrying the same blocked landing forever.
            start = planLocalArrival(state, definition.start, [], deck, 0, safe,
                OPEN_WORLD.starter.protectedRadius)?.base;
        }
    }
    if (!start) { event(state,'warning','재건할 안전 지점이 없습니다.'); return; }
    for (const q of state.queue)
        if (!q.emergency) {
            state.resources.parts += CONFIG.units[q.type].cost.parts;
            state.resources.energy += CONFIG.units[q.type].cost.energy;
        }
    state.resources.parts = Math.floor(state.resources.parts * 0.75);
    state.resources.energy = Math.min(state.energyCap, Math.floor(state.resources.energy * 0.75));
    state.queue = [];
    for (const unit of state.units)
        if (owned(state, unit) && unit.type === 'worker') dropWorkerCargo(state, unit);
    state.units = state.units.filter((u) => !owned(state, u));
    state.projectiles = state.projectiles.filter((p) => p.targetId !== ownerId(state) && (rulesOf(state).multiplayer ? p.factionId !== state.factionId : p.side !== 0));
    if (isOpenCampaign(state)) boardRecord(state).ecology.dormantProjectiles =
        boardRecord(state).ecology.dormantProjectiles.filter((p) => p.targetId !== ownerId(state) && (rulesOf(state).multiplayer ? p.factionId !== state.factionId : p.side !== 0));
    Object.assign(state.base, { ...start, hp: state.base.maxHp, hitMs: 0, dir: 0, heading: 0, turnBlockedMs: 0 });
    COMBAT_RADAR.delete(state);
    if (isOpenCampaign(state)) {
        settleNeighborhood(state, (u) => assignWorkerNode(state, u), true);
        activateNeighborhood(state);
    }
    setBaseDestination(state.base);
    state.order = { type: 'follow', x: start.x, y: start.y, targetId: null };
    state.recallRemaining = 0;
    for (const [i,type] of STARTING_ARMY.entries()) {
        const at = plan ? plan.positions[i] : birthPosition(state, type);
        if (at) addUnit(state, type, 0, at.x, at.y);
    }
    if (plan) state.lastMultiplayerRebuild = {...start,boardId:state.boardId};
    if (!rules.soloExpedition) state.productionPaused = false;
    state.status = 'playing';
    event(state, 'rebuild', '안전 지점에서 마을을 재건했습니다.');
}
export function defeatPlayer(state) {
    state.base.hp = 0;
    state.status = 'defeat';
    if (rulesOf(state).multiplayer) {
        setBaseDestination(state.base);
        state.order={type:'follow',x:state.base.x,y:state.base.y,targetId:null};
        for (const u of state.units) if (owned(state,u) && u.type==='worker') dropWorkerCargo(state,u);
        state.units=state.units.filter(u=>!owned(state,u));
        state.projectiles=state.projectiles.filter(p=>p.factionId!==state.factionId);
        const ec=boardRecord(state).ecology;
        ec.dormantProjectiles=ec.dormantProjectiles.filter(p=>p.factionId!==state.factionId);
    }
    PORTAL_TRAVEL.delete(portalKey(state));
    event(
        state,
        'defeat',
        '마을의 코어가 멈췄습니다. 시설과 연구를 유지하고 안전 지점에서 재건할 수 있어요.',
    );
}
function settlementPolicy(v) {
    const world = worldOf(v);
    if (rulesOf(v).hazards.some((hazard) => hazard.avoid(v))) return;
    const units = formationOf(v).units;
    const staging = settlementStaging(v, unitCounts(v), queuedCounts(v));
    if (staging.type) {
        if (mergePlan(v, staging.type).ok) applyCommand(v, { type: 'merge', unitType: staging.type });
    } else {
        for (let i = 0; i < units.length; i++) {
            const type = units[(v.policyPhase + i) % units.length];
            if (mergePlan(v, type).ok) {
                applyCommand(v, { type: 'merge', unitType: type });
                break;
            }
        }
    }
    const pop = unitCounts(v);
    const next = settlementStaging(v, pop, queuedCounts(v));
    const pause = populationOf(pop) + v.queue.length >= next.goal;
    if (v.productionPaused !== pause) applyCommand(v, { type: 'production', paused: pause });
    v.policyPhase++;
    // 관문 마을은 자리를 지킨다.
    if (v.gate !== undefined || v.policyPhase % 4 !== 1) return;
    const danger = world.villages
        .filter((r) => r.base.hp > 0 && hostile(v, r) && DISTANCE(r.base, v.home) < 950)
        .sort((a, b) => DISTANCE(v.base, a.base) - DISTANCE(v.base, b.base) || a.id - b.id)[0];
    if (v.base.hp < v.base.maxHp * 0.3 && DISTANCE(v.base, v.home) > 180) {
        applyCommand(v, { type: 'move', ...v.home });
        return;
    }
    if (v.resources.parts > 250 && v.resources.energy < 50) {
        const generator = v.buildings.find(
            (b) => b.type === 'generator' && facilityLevel(b) < CONFIG.buildings.generator.levels.length &&
                getFacilityUpgradePlan(v, { buildingId: b.id }).count > 0,
        );
        if (generator) applyCommand(v, {
            type: 'upgrade-facilities',
            buildingId: generator.id,
            targets: [{ id: generator.id, level: facilityLevel(generator) }],
        });
    }
    const near = !!danger && DISTANCE(v.base, danger.base) < 850;
    const patrol = {
        x: v.home.x + Math.cos(v.policyPhase * 0.25) * 230,
        y: clamp(v.home.y + Math.sin(v.policyPhase * 0.25) * 190, 170, getWorldMap(v).height - 170),
    };
    const dest = near ? danger.base : patrol;
    applyCommand(v, { type: 'attack', x: dest.x, y: dest.y, targetId: near ? danger.id : null });
}
function discoverVillages(state) {
    if (!rulesOf(state).discovery || !onPlayerBoard(state)) return;
    const viewers = rulesOf(state).multiplayer ? state.villages.filter(v=>playerOwned(v)) : [state];
    for (const v of state.villages)
        if (v.id && viewers.some(viewer => isOpenCampaign(state) ? campaignVisible(viewer,v.base) : DISTANCE(viewer.base,v.base)<850)) v.discovered=true;
}

function recentRates(state) {
    const rates = { production: 0, repair: 0, turret: 0, generation: 0 };
    const samples = ENERGY_SPENDING.get(state.world ? state : primaryPlayer(state)) ?? [];
    const { energySampleMs, energyWindowMs } = CONFIG.economy;
    const second = Math.floor(state.elapsedMs / energySampleMs);
    for (const sample of samples)
        if (sample && second - sample.second < samples.length)
            for (const key of Object.keys(rates))
                rates[key] += (sample[key] * 1000) / energyWindowMs;
    rates.net = rates.generation - rates.production - rates.repair - rates.turret;
    return rates;
}
function combatMultiplier(state, stat) {
    return COMBAT_TECHS.reduce(
        (multiplier, [id, tech]) =>
            multiplier + (state.research[id] ? (tech.combatBonus[stat] ?? 0) : 0),
        tuningMultiplier(state, stat === 'hp' ? 'hullTuning' : 'attackTuning'),
    );
}

// 병종 레벨은 플레이어 원정 전체가 소유하며 개별 유닛이나 적 세력에 복제하지 않는다.
export function getUnitProgress(state, type) {
    const unlocked = !TECH_FOR[type] || Boolean(state.research[TECH_FOR[type]]);
    const progress = chipProgress(experienceOf(state)?.[type] ?? 0);
    return {
        ...progress,
        unlocked,
        level: unlocked ? progress.level : 0,
        researchRank: state.upgrades[unitTrainingId(type)] ?? 0,
        chance: UNIT_CHIP_WEIGHTS[type] / UNIT_GROWTH.rollScale,
    };
}
// Chips are research bonuses; the individual unit level is never faction-specific.
function chipMultiplier(state, type) {
    return playerOwned(state) ? chipProgress(experienceOf(state)[type] ?? 0).multiplier : 1;
}
function recruitUnitLevel(state) {
    return state.ecologyLevel ?? 1;
}
function unitTrainingRank(state, type) {
    return playerOwned(state) ? state.upgrades[unitTrainingId(type)] ?? 0 : 0;
}
function unitMaxHp(state, type, resident = true, rank = 1) {
    if (!resident) return CONFIG.units[type].hp * unitLevelPower(rank);
    return (
        CONFIG.units[type].hp *
        (type === 'worker' ? 1 : combatMultiplier(state, 'hp')) *
        chipMultiplier(state, type) * unitLevelPower(rank)
    );
}
function refreshUnitHp(state, type = null) {
    for (const unit of state.units) {
        if (!owned(state, unit) || unit.hp <= 0 || (type && unit.type !== type)) continue;
        const health = unit.hp / unit.maxHp;
        unit.maxHp = unitMaxHp(state, unit.type, true, unitLevelOf(unit));
        unit.hp = unit.maxHp * health;
    }
}
function residentDamageMultiplier(state, type, rank = 1) {
    return combatMultiplier(state, 'damage') * chipMultiplier(state, type) *
        trainingBonus(type, unitTrainingRank(state, type)).damage * unitLevelPower(rank);
}
function unitDamageMultiplier(state, unit) {
    if (unit.villageId == null) return unitLevelPower(unitLevelOf(unit));
    return residentDamageMultiplier(villageOf(state, unit), unit.type, unitLevelOf(unit));
}
function repairUnitAmount(state, type, rank = 1) {
    return CONFIG.units[type].heal.amount * tuningMultiplier(state, 'serviceTuning') *
        chipMultiplier(state, type) * trainingBonus(type, unitTrainingRank(state, type)).service *
        unitLevelPower(rank);
}
function unitRange(state, unit) {
    return CONFIG.units[unit.type].range +
        (unit.villageId != null && playerOwned(villageOf(state, unit)) && unit.type === 'ranged'
            ? trainingBonus(unit.type, unitTrainingRank(villageOf(state, unit), unit.type)).range
            : 0);
}
function awardUnitChip(state, type, x, y) {
    if (!rulesOf(state).unitChips || !playerOwned(state) || !Object.hasOwn(UNIT_CHIP_WEIGHTS, type)) return;
    const progress = getUnitProgress(state, type);
    const tech = TECH_FOR[type];
    let kind = 'chip';
    if (tech && !progress.unlocked) {
        state.research[tech] = true;
        kind = 'chip-unlock';
    } else {
        const total = experienceOf(state)[type] ?? 0;
        if (total >= UNIT_GROWTH.maxExperience) return;
        experienceOf(state)[type] = total + 1;
        if (getUnitProgress(state, type).level > progress.level) {
            kind = 'chip-level';
            refreshUnitHp(state, type);
        }
    }
    const next = getUnitProgress(state, type);
    const message =
        kind === 'chip-unlock'
            ? '새 병종 발견 · ' + CONFIG.units[type].name
            : kind === 'chip-level'
              ? CONFIG.units[type].name + ' Lv.' + next.level + ' 달성!'
              : CONFIG.units[type].name + ' 칩 +1';
    event(state, kind, message, { unitType: type, level: next.level, x, y });
    effect(state, 'ring', x, y, { radius: 45, durationMs: 500 });
}
function rollUnitChip(state, unit) {
    const { unitChips, firstKillChip } = rulesOf(state);
    if (!unitChips) return;
    if (firstKillChip && state.stats.kills === 1) {
        awardUnitChip(state, firstKillChip, unit.x, unit.y);
        return;
    }
    const world = worldOf(state);
    const owner = world.multiplayer ? state : world;
    const rng = new SeededPRNG(owner.rngState);
    const type = chipFromRoll(rng.nextInt(UNIT_GROWTH.rollScale));
    owner.rngState = rng.state;
    if (type) awardUnitChip(state, type, unit.x, unit.y);
}

function event(state, type, text, details = {}) {
    if (!onPlayerBoard(state)) return;
    const { perPlayerState } = rulesOf(state);
    if (state.world && (state.id !== 0 || rulesOf(state).multiplayer) && !(perPlayerState && playerOwned(state))) return;
    state.events.push({ type, text, ...(perPlayerState && { villageId: ownerId(state) }), ...details });
    if (state.events.length > 100) state.events.splice(0, state.events.length - 100);
}
function effect(state, type, x, y, details = {}) {
    if (PREPARING.has(state)) return;
    state.effects.push({
        id: nextId(state),
        ...entityRegion(worldOf(state), state.world ? state : null, {boardId:processingBoardId(state),x,y}),
        ...(hasBoardEcology(state) && { boardId: processingBoardId(state) }),
        type,
        x,
        y,
        z: 0,
        ageMs: 0,
        durationMs: 400,
        ...(state.world && {
            villageId: state.id,
            factionId: state.factionId,
            side: state.factionId === 0 ? 0 : 1,
        }),
        ...details,
    });
}
function addUnit(state, type, side, x, y, extra = {}) {
    const def = CONFIG.units[type];
    const resident = side === 0;
    const villageId = resident ? ownerId(state) : null;
    const factionId = resident ? (state.factionId ?? 0) : 1;
    const rank = extra.level ?? (resident ? recruitUnitLevel(state) : 1);
    const maxHp = unitMaxHp(state, type, resident, rank) * (extra.boss ? CAMPAIGN_BOSS.hpMultiplier : 1);
    const unit = {
        id: nextId(state),
        ...entityRegion(worldOf(state), resident ? (state.world ? state : primaryPlayer(state)) : null, {boardId:processingBoardId(state),x,y},extra.spawnOrigin),
        ...(hasBoardEcology(state) && { boardId: processingBoardId(state) }),
        level: rank,
        side: factionId === 0 ? 0 : 1,
        villageId,
        factionId,
        type,
        x,
        y,
        z: 0,
        hp: maxHp,
        maxHp,
        radius: def.radius * unitBodyScale(rank, extra.boss),
        dir: side === 0 ? 0 : Math.PI,
        action: 'idle',
        hitMs: 0,
        attackMs: 0,
        fireAcc: 0,
        targetId: null,
        nodeId: null,
        carry: 0,
        homeX: x,
        homeY: y,
        ...extra,
    };
    if (side === 0) {
        const used = new Set(
            state.units
                .filter((other) => other.villageId === villageId && other.hp > 0)
                .map((other) => other.formationSlot),
        );
        let slot = 0;
        while (used.has(slot)) slot++;
        unit.formationSlot = slot;
    }
    state.units.push(unit);
    return unit;
}
function addNode(state, x, y, parts, force = 1, fixed = null) {
    if (!Number.isFinite(parts) || parts <= 0) return null;
    const node = {
        id: nextId(state),
        ...entityRegion(worldOf(state), null, {boardId:processingBoardId(state),x,y}),
        ...(hasBoardEcology(state) && { boardId: processingBoardId(state) }),
        x,
        y,
        parts,
        force,
        carriers: [],
        originalParts: parts,
        delivered: false,
        ...fixed,
    };
    state.nodes.push(node);
    return node;
}
function makeBuilding(state, type, col, row, complete = true) {
    const def = CONFIG.buildings[type];
    return {
        id: nextId(state),
        type,
        col,
        row,
        w: def.w,
        h: def.h,
        progress: complete ? 1 : 0,
        buildRemaining: complete ? 0 : TIME.start(def.buildMs),
        invested: complete ? { parts: 0, energy: 0 } : { ...def.cost },
        ...(def.upgrade && { level: 1 }),
        ...(def.weapon && { weapon: { fireAcc: 0, dir: 0 } }),
    };
}
function camp(state, rng, x, y, count, loot) {
    for (let i = 0; i < count; i++) {
        const angle = i * 2.399963229728653 + (rng.nextUint32() / 4294967296) * 0.4;
        const radius = 15 + Math.sqrt(i + 1) * 17;
        const type = i % 8 === 7 ? 'shield' : i % 5 === 4 ? 'ranged' : 'melee';
        const unit = addUnit(
            state,
            type,
            1,
            x + Math.cos(angle) * radius,
            y + Math.sin(angle) * radius,
            { board: Math.floor(x / 2100), ...(loot !== undefined && { loot }) },
        );
        unit.homeX = unit.x;
        unit.homeY = unit.y;
    }
}
function visitCampPosts(camp, visit) {
    for (const { type, count, offsetX, spacing, rows = count, specialists } of camp.ranks) {
        for (let index = 0; index < count; index++) {
            const column = Math.floor(index / rows);
            const inColumn = Math.min(rows, count - column * rows);
            visit(
                specialists?.[index] ?? type,
                offsetX + column * spacing,
                ((index % rows) - (inColumn - 1) / 2) * spacing,
            );
        }
    }
}

const CAMP_POST_REACH = new Map(
    CAMPS.map(([, camp]) => {
        let extent = 0;
        visitCampPosts(camp, (_, x, y) => (extent = Math.max(extent, Math.hypot(x, y))));
        return [camp, extent];
    }),
);

function defensiveCamp(state, campId, camp) {
    const { x, y, board, ranks } = camp;
    const count = ranks.reduce((sum, rank) => sum + rank.count, 0);
    // 방어대 전리품을 정수로 나눈다. 나머지가 있어도 합계는 그대로다.
    const share = (index) => Math.floor((camp.loot * index) / count);
    let index = 0;
    visitCampPosts(camp, (type, dx, dy) => {
        const loot = share(index + 1) - share(index);
        index++;
        addUnit(state, type, 1, x + dx, y + dy, { board, campId, loot });
    });
}
// 광맥은 비어도 남는다. 이전 저장에 없는 광맥은 가득 찬 상태로 놓는다.
function placeDeposits(state) {
    const placed = new Set(state.nodes.map((node) => node.deposit));
    DEPOSITS.forEach(({ x, y, max }, deposit) => {
        if (!placed.has(deposit)) addNode(state, x, y, max, 1, { deposit });
    });
}
function refillDeposits(state, chunks = null) {
    const deposits = hasBoardEcology(state) ? boardDefinition(state).deposits : DEPOSITS;
    for (const node of state.nodes) {
        if (node.deposit === undefined || (chunks && !chunks.has(chunkAt(node.x, node.y)))) continue;
        const { perSecond, max } = deposits[node.deposit];
        node.parts = Math.min(max, node.parts + perSecond);
    }
}
// Board-local ecology uses the same real placement, production and combat functions as the legacy simulation.
function boardSpawnAdapter(state, definition) {
    const record = boardRecord(state), rt = runtime(state);
    let grid;
    const near = [];
    const index = () => grid ??= createPlacementIndex(record.units, record.ecology);
    const players = onPlayerBoard(state) ? state.villages.filter(v => playerOwned(v) && v.base.hp > 0) : [];
    const playerIds = new Set(players.map(v => v.id));
    const allies = record.units.filter(u => playerIds.has(u.villageId) && u.hp > 0);
    let simulationChunksForSpawn = simulationChunks(state);
    const villages = savedBoardVillages(record);
    const safe = (point, radius) => players.every(v => hullDistance(v.base, point) - radius >= OPEN_WORLD.exclusion) &&
        allies.every(u => DISTANCE(u, point) >= OPEN_WORLD.exclusion + u.radius + radius);
    const spawnHere = (point) => !rulesOf(state).chunkEcology || simulationChunksForSpawn.has(chunkAt(point.x, point.y));
    const nearby = (point, radius) => {
        index().queryCircle(point.x, point.y, radius, near);
        return [...near, ...sleepingNear(record.ecology, point, radius)];
    };
    const radiusOf = (type, boss = false, level = 1) => CONFIG.units[type].radius * unitBodyScale(level, boss);
    const canPlace = (point, type, zone, group, boss = false, level = 1) => {
        const radius = radiusOf(type, boss, level);
        return point.x >= zone.x + radius && point.x <= zone.x + zone.w - radius &&
            point.y >= zone.y + radius && point.y <= zone.y + zone.h - radius &&
            (definition.starter && group.classId === OPEN_WORLD.starter.classId ? definition.portals : definition.reserved)
                .every(p => DISTANCE(p, point) >= OPEN_WORLD.portalClearance + radius) &&
            spawnHere(point) && safe(point, radius) && rt.field.pointClear(point.x, point.y, radius) &&
            villages.every(v => hullDistance(v.base, point) >= radius) &&
            nearby(point, radius + actorRadiusLimit(state)).every(u => DISTANCE(u, point) >= u.radius + radius);
    };
    return {
        canPlace,
        radiusOf,
        create(type, point, home, level, spawnOrigin, boss = false) {
            const def = CONFIG.units[type];
            const unit = addUnit(state, type, 1, point.x, point.y, {
                level, spawnOrigin, loot: worldLoot(level, def.loot ?? OPEN_WORLD.baseLoot),
                ...(boss && { boss: true }),
            });
            // Real ID and HP exist even when the spawn is outside the active area.
            if (!simulationChunksForSpawn.has(chunkAt(unit.x, unit.y))) {
                record.units.pop();
                putSleeping(record.ecology, unit);
            } else index().insert(unit, unit.x, unit.y);
            return unit.id;
        },
        village: {
            canPlace(point, profile, zone) {
                const shape = { ...point, stage: profile.stage, cols: [6,8,10][profile.stage], rows: [4,5,6][profile.stage] };
                const half = villageShape(shape), radius = Math.hypot(half.halfWidth, half.halfHeight);
                return point.x >= zone.x + radius && point.x <= zone.x + zone.w - radius &&
                    point.y >= zone.y + radius && point.y <= zone.y + zone.h - radius &&
                    definition.reserved.every(p => DISTANCE(p, point) >= OPEN_WORLD.portalClearance + radius) &&
                    spawnHere(point) && safe(point, radius) && villageNavigation(rt, shape).terrain.poseClear(shape) &&
                    villages.every(v => !hullSeparation(v.base, shape)) &&
                    nearby(point, radius + actorRadiusLimit(state)).every(u => hullDistance(shape, u) >= u.radius);
            },
            create(site) {
                const { profile } = site;
                const mounts = [['core',2,1], ['factory',0,0], ['generator',4,0], ['lab',0,2]];
                if (profile.factories >= 2) mounts.push(['factory',2,0]);
                if (profile.factories >= 3) mounts.push(['factory',6,0]);
                if (profile.stage > 0) mounts.push(['rapidTurret',5,2], ['repair',0,3]);
                const v = makeSettlement(state, {
                    x: site.x, y: site.y, board: definition.boardId,
                    key: 'field-village-' + site.id, slotId: site.id,
                    name: '필드 IC', factionId: 2 + (site.id + definition.boardId) % 3,
                    formation: (site.id + definition.boardId) % FORMATIONS.length,
                    stage: profile.stage, hp: [1500,2500,4500][profile.stage],
                    parts: profile.parts, energy: profile.energy, level: site.level,
                    mounts, prepare: false,
                });
                villages.push(v);
                for (let i=0; i<3; i++) {
                    const exit = birthPosition(v, 'worker');
                    if (exit) {
                        const u = addUnit(v, 'worker', 0, exit.x, exit.y);
                        if (grid) grid.insert(u, u.x, u.y);
                    }
                }
                return v.id;
            },
        },
        refreshChunks() { simulationChunksForSpawn = simulationChunks(state); },
    };
}

// Growth is derived from authoritative state; not a second progression save or a HUD estimate.
export function getCampaignGrowthScore(state) {
    let armyPower = 0;
    let supportCount = 0;
    for (const unit of state.units) {
        if (!owned(state, unit) || unit.hp <= 0) continue;
        if (unit.type === 'worker' || unit.type === 'repair') supportCount += unitLevelPower(unitLevelOf(unit));
        else armyPower += fighterPower(CONFIG.units[unit.type], unit.maxHp, unitDamageMultiplier(state, unit));
    }
    return campaignGrowthScore({
        armyPower, supportCount, buildings: state.buildings.map(b => ({
            type: b.type, progress: b.progress,
            level: CONFIG.buildings[b.type]?.upgrade === 'damage'
                ? turretDamage(state, b.type, facilityLevel(b)) / CONFIG.buildings[b.type].weapon.damage
                : facilityLevel(b),
        })),
        research: state.research, upgrades: state.upgrades,
        unitLevels: Object.keys(CONFIG.units).map(type => getUnitProgress(state, type).level),
        villageLevel: getVillageLevel(state.base),
    });
}

function serviceOpenBoard(state, initial = false, chunks = simulationChunks(state), openingPatrol = null) {
    const record = boardRecord(state), ecology = record.ecology, now = state.elapsedMs;
    const def = boardDefinition(state);
    const width = OPEN_WORLD.boardSize / OPEN_WORLD.simulationChunk;
    const zones = new Set();
    for (const key of chunks) zones.add(zoneAt(
        (key % width + 0.5) * OPEN_WORLD.simulationChunk,
        (Math.floor(key / width) + 0.5) * OPEN_WORLD.simulationChunk,
    ));
    const near = (point) => chunks.has(chunkAt(point.x, point.y));
    const fieldEligible = (group) => {
        if (group.regionAbsent || (worldOf(state).multiplayer && !ownsRegion(worldOf(state),group.regionZone))) return false;
        if (initial) return true;
        if (group.home) return near(group.home);
        if (!rulesOf(state).chunkEcology) return zones.has(group.zoneId);
        const slot = def.groups[group.id];
        return slot.starterHome ? near(slot.starterHome) : chunks.has(slot.originChunk);
    };
    const villageEligible = (slot) => !slot.regionAbsent && (!worldOf(state).multiplayer || ownsRegion(worldOf(state),slot.regionZone)) && (initial || near(def.villages[slot.id].home));
    const fieldDue = hasDueFields(ecology, now, fieldEligible);
    const villageDue = hasDueVillages(ecology, now, villageEligible);
    if (!fieldDue && !villageDue) return;
    const adapter = boardSpawnAdapter(state, def);
    if (openingPatrol) adapter.openingPatrol = openingPatrol;
    if (villageDue) serviceVillages(def, ecology, now, adapter.village, villageEligible);
    adapter.refreshChunks();
    if (fieldDue) {
        let encounter = null;
        if (!initial && rulesOf(state).fieldPressure && onPlayerBoard(state)) {
            const force = rulesOf(state).multiplayer ? Math.max(0,...state.villages.filter(v=>playerOwned(v)&&v.base.hp>0).map(getCampaignGrowthScore)) : getCampaignGrowthScore(state);
            encounter = { near, force };
        }
        serviceFields(def, ecology, now, adapter, fieldEligible, encounter);
    }
}

function placeBoardDeposits(state, definition) {
    for (const spot of definition.deposits) addNode(state, spot.x, spot.y, spot.max, 1, { deposit: spot.id });
}

function placeBoardStronghold(state, definition, site) {
    const level = OPEN_WORLD.levelRanges[definition.zones[zoneAt(site.x, site.y)].tier][0];
    makeSettlement(state, { ...site, level });
}

function initializeOpenBoard(state, id, player = null, army = null, preferred = null) {
    if (boardRecord(state, id)) return boardRecord(state, id);
    if (state.multiplayer?.region && boardZones(id).some(z=>!ownsRegion(state,z))) throw new Error('Board initialization requires full board authority');
    const record = newBoardRecord(state, id), def = boardDefinition(state, id);
    if(state.multiplayer) {
        stampRegionBoard(state,record,def);
        if(state.multiplayer.region&&!state.multiplayer.region.initializedBoards.includes(id))state.multiplayer.region.initializedBoards.push(id);
    }
    withBoard(state, id, () => {
        if (player) {
            player.boardId = id;
            player.base.boardId = id;
            const plan = planLocalArrival(state, preferred ?? def.start, army ?? []) ?? planLocalArrival(state, def.start, army ?? []);
            if (!plan) throw new Error('No initial player placement');
            Object.assign(player.base, plan.base);
            setBaseDestination(player.base);
            player.order = { type: 'follow', x: player.base.x, y: player.base.y, targetId: null };
            player.recallRemaining = 0;
            record.villages.push(player);
            if (army) {
                army.forEach((u,i) => {
                    Object.assign(u, plan.positions[i], { boardId: id, homeX: plan.positions[i].x, homeY: plan.positions[i].y, targetId: null, nodeId: null, action: 'return' });
                    delete u.campId; delete u.board; delete u.special; delete u.fuseQueued; delete u.impact;
                    u.z = 0;
                    delete u.hitStopMs; delete u.hitStopCooldownMs;
                    record.units.push(u);
                });
            } else for (const type of ['worker','worker','worker','melee','melee']) {
                const point = birthPosition(state,type);
                if (!point) throw new Error('Initial unit placement blocked');
                addUnit(state,type,0,point.x,point.y);
            }
        }
        placeBoardDeposits(state, def);
        const legacy = state.openWorld.legacyPending?.[id];
        for (const site of def.strongholds) {
            const saved = legacy?.strongholds.find(item => site.gate !== undefined ? item.village.gate === site.gate : item.village.key === site.key);
            if (saved) restoreLegacyStronghold(state, site, saved);
            else if (!state.clearedRegions.includes(id)) placeBoardStronghold(state, def, site);
        }
        if (legacy) {
            const rt = runtime(state);
            for (const node of legacy.loot) {
                const radius = node.force > 1 ? CARGO_RADIUS : 1;
                if (!rt.field.pointClear(node.x, node.y, radius)) {
                    if (!nearbyPosition(rt, node.x, node.y, radius, OPEN_WORLD.portalClearance,
                        (x,y) => rt.field.pointClear(x,y,radius)))
                        throw new Error('No migrated loot placement');
                    node.x = rt.motion.x; node.y = rt.motion.y;
                }
                record.nodes.push(node);
            }
            state.openWorld.legacyPending[id] = null;
            if (state.openWorld.legacyPending.every(x => !x)) delete state.openWorld.legacyPending;
        }
        serviceOpenBoard(state, true, simulationChunks(state), preferred?.openingPatrol);
        activateNeighborhood(state);
        settleNeighborhood(state, (u) => assignWorkerNode(state, u), true);
    });
    return record;
}

function restoreLegacyStronghold(state, site, saved) {
    const v = saved.village, army = saved.units;
    const plan = planLocalArrival(state, v.base, army, v.base, v.id) ??
        planLocalArrival(state, site, army, v.base, v.id);
    if (!plan) throw new Error('No migrated stronghold placement');
    v.boardId = processingBoardId(state);
    v.board = v.boardId;
    v.ecologyLevel = 1;
    Object.assign(v.base, plan.base, { boardId: v.boardId });
    v.home = {...plan.base};
    v.order = { type: 'follow', ...plan.base, targetId: null };
    v.recallRemaining = 0;
    setBaseDestination(v.base);
    for (const building of v.buildings) if (building.weapon) {
        delete building.weapon.telegraph; delete building.weapon.slam;
    }
    state.villages.push(attachVillage(state, v));
    army.forEach((u,i) => {
        Object.assign(u, plan.positions[i], { boardId: v.boardId, homeX: plan.positions[i].x, homeY: plan.positions[i].y,
            targetId: null, nodeId: null, action: 'return' });
        delete u.special; delete u.fuseQueued; delete u.impact; delete u.hitStopMs; delete u.hitStopCooldownMs;
        u.z = 0;
        state.units.push(u);
    });
}
function initializeOpenCampaign(state, rng, generation) {
    const player = state.villages[0];
    state.rngState = rng.state;
    if (generation === CAMPAIGN_TERRAIN_GENERATION) player.base.compactGrid = true;
    startCampaignWorld(state, CONFIG, 0, generation);
    const def = boardDefinition(state, 0);
    initializeOpenBoard(state, 0, player, null, campaignOpening(def));
    return state;
}

// The deposit and patrol homes are seed-owned save data. Stage the village
// and the patrol's first formation on the same side as the nearby mine.
function campaignOpening({ start, deposits, groups, starter }) {
    if (!starter) return start;
    const mine = deposits.reduce((a, b) => DISTANCE(a, start) <= DISTANCE(b, start) ? a : b);
    const { id, starterHome: patrol } = groups.filter(g => g.starterHome)
        .reduce((a, b) => DISTANCE(a.starterHome, mine) <= DISTANCE(b.starterHome, mine) ? a : b);
    const opening = OPEN_WORLD.starter;
    const advance = clamp(DISTANCE(start, mine) - opening.mineClearance, 0, opening.advance);
    const distance = DISTANCE(start, patrol);
    const along = radius => ({
        x: Math.round(start.x + (patrol.x - start.x) * radius / distance),
        y: Math.round(start.y + (patrol.y - start.y) * radius / distance),
    });
    const front = Math.max(opening.distance[0] + OPEN_WORLD.formationSpacing * 2,
        advance + OPEN_WORLD.exclusion + opening.patrolClearance);
    return { ...along(advance), openingPatrol: { id, point: along(front) } };
}

function initialGameState(mode, seed) {
    return {
        schema: SAVE_FORMAT,
        mode,
        seed: seed >>> 0,
        tick: 0,
        elapsedMs: 0,
        revision: 1,
        nextId: 0,
        status: 'playing',
        resources: { parts: mode === 'campaign' ? CONFIG.buildings.rapidTurret.cost.parts + BASIC_PRODUCTION.parts * 5 : 50, energy: 50 },
        unitExperience: {},
        energyCap: 100,
        base: {
            x: 400,
            y: 850,
            hp: 1500,
            maxHp: 1500,
            stage: 0,
            cols: 6,
            rows: 4,
            target: null,
            moving: false,
            dir: 0,
            heading: 0,
            turnBlockedMs: 0,
            route: null,
        },
        units: [],
        nodes: [],
        buildings: [],
        research: {},
        ratios: { worker: 25, melee: 75, ranged: 0 },
        queue: [],
        productionPaused: false,
        unlockedBoard: 0,
        effects: [],
        projectiles: [],
        events: [],
        stats: { kills: 0, losses: 0, partsCollected: 0, produced: 0 },
        upgrades: {},
        order: { type: 'follow', x: 400, y: 850, targetId: null },
        recallRemaining: 0,
        aiAcc: 0,
        productionAcc: 0,
        powerAcc: 0,
        repairAcc: 0,
    };
}

export function createGame({ mode = 'campaign', seed = CONFIG.seed, armySize = 100, idBase = 0, campaignGeneration = CAMPAIGN_TERRAIN_GENERATION } = {}) {
    const state = initialGameState(mode, seed);
    state.nextId=idBase;
    initializeWorld(state);
    if (mode === 'campaign') state.portalWorld = true;
    if (mode === 'duel') return initializeDuel(state);
    state.buildings.push(makeBuilding(state, 'core', 2, 1), makeBuilding(state, 'factory', 0, 0));
    const rng = new SeededPRNG(state.seed);
    if (mode === 'campaign') return initializeOpenCampaign(state, rng, campaignGeneration);
    if (mode === 'showcase') {
        state.base.x = 560;
        state.base.y = 880;
        state.base.stage = 2;
        state.base.cols = 10;
        state.base.rows = 6;
        state.base.hp = state.base.maxHp = 4500;
        state.resources = { parts: 3000, energy: 200 };
        state.energyCap = 200;
        state.productionPaused = true;
        state.research = {
            ranged: true,
            shields: true,
            expansion: true,
            industry: true,
            overclock: true,
            megacity: true,
            logistics: true,
        };
        state.ratios = { worker: 0, melee: 55, ranged: 45 };
        state.buildings.push(
            makeBuilding(state, 'generator', 6, 0),
            makeBuilding(state, 'housing', 0, 2),
            makeBuilding(state, 'lab', 5, 3),
            makeBuilding(state, 'repair', 7, 4),
            makeBuilding(state, 'factory', 4, 0),
        );
        const count = clamp(Math.floor(armySize), 20, MAX_VILLAGE_UNITS);
        for (let i = 0; i < count; i++) {
            const type = [
                'melee',
                'ranged',
                'shield',
                'charger',
                'melee',
                'artillery',
                'ranged',
                'piercer',
                'electric',
                'repair',
            ][i % 10];
            const columns = count > 200 ? 20 : 10;
            const x = 710 + (i % columns) * 21;
            const y = 570 + Math.floor(i / columns) * 22;
            addUnit(state, type, 0, x, y);
        }
        camp(state, rng, 1170, 840, count);
        state.order = { type: 'attack', x: 1200, y: 850, targetId: null };
    }
    state.rngState = rng.state;
    state.base.radius = villageShape(state.base).halfWidth;

    return state;
}

// Multiplayer membership belongs to the synchronized world, not to the local view.
const STARTING_ARMY = Object.freeze(['worker','worker','worker','melee','melee']);
export function multiplayerPlayer(world, playerId) {
    const id = world.multiplayer?.players.find(p => p.id === playerId)?.villageId;
    if (id === undefined) return null;
    for (const board of world.openWorld.boards) {
        const player = board?.villages.find(v => v.id === id);
        if (player) return player;
    }
    return null;
}
export function createMultiplayerWorld({ seed = CONFIG.seed, playerId, idBase = 0 } = {}) {
    if (typeof playerId !== 'string' || !playerId) throw new Error('Player ID required');
    const world = createGame({ mode: 'campaign', seed, idBase, campaignGeneration: OPEN_WORLD.generationVersion });
    const first = world.villages[0];
    first.unitExperience = world.unitExperience;
    first.rngState = world.rngState;
    first.status = 'playing';
    first.name = '플레이어 1';
    delete world.unitExperience;
    world.mode = 'multiplayer';
    world.schema = MULTIPLAYER_FORMAT;
    world.multiplayer = { players: [{ id: playerId, villageId: first.id }], deferredCommands: [], held: false };
    if(CONFIG.boards.length!==BOARD_COUNT)throw new Error('Region grid board contract mismatch');
    for(const record of world.openWorld.boards)if(record)stampRegionBoard(world,record,boardDefinition(world,record.boardId));
    attachPlayerFields(world);
    // The first board was prepared with the smaller single-player faction grid.
    for (const board of world.openWorld.boards) if (board) RUNTIMES.delete(board);
    return world;
}
// A fully abandoned entry area can start independently, without copying or
// interrupting an unrelated active region. Every fresh entity gets a disjoint ID range.
export function createColdMultiplayerRegion({ seed, playerId, faction, epoch, tick, clearedBoards }) {
    if (!MULTIPLAYER_PLAYER_FACTIONS.includes(faction)) throw new Error('Invalid starting faction');
    const world = createMultiplayerWorld({ seed, playerId, idBase: epoch * REGION_ID_STRIDE });
    const player = multiplayerPlayer(world, playerId);
    const oldId = player.id;
    player.id = nextId(world);
    player.factionId = faction;
    player.name = '플레이어 ' + (faction === 0 ? 1 : faction - 3);
    attachVillage(world, player);
    world.multiplayer.players[0].villageId = player.id;
    for (const unit of world.units) if (unit.villageId === oldId) {
        unit.villageId = player.id;
        unit.factionId = faction;
        unit.side = faction === 0 ? 0 : 1;
    }
    world.tick = tick;
    world.elapsedMs = TIME.tickToMs(tick);
    world.clearedRegions = [...clearedBoards];
    for (const board of world.openWorld.boards)
        if (board && world.clearedRegions.includes(board.boardId)) removeClearedRegionOpponents(board);
    return world;
}

export function joinMultiplayer(world, playerId, assignedFaction = undefined, { live = false } = {}) {
    const players = world.multiplayer?.players;
    if (!players || typeof playerId !== 'string' || !playerId || players.some(p => p.id === playerId) ||
        players.length >= MULTIPLAYER_MAX_PLAYERS) throw new Error('Invalid multiplayer admission');
    const factions = new Set(players.map(p => multiplayerPlayer(world,p.id).factionId));
    const factionId = assignedFaction ?? MULTIPLAYER_PLAYER_FACTIONS.find(id => !factions.has(id));
    if (!MULTIPLAYER_PLAYER_FACTIONS.includes(factionId)||factions.has(factionId))throw new Error('Invalid multiplayer faction assignment');
    return withBoard(world, 0, () => {
        const fresh = initialGameState('campaign', world.seed);
        const army = STARTING_ARMY.map(type => ({ radius: CONFIG.units[type].radius }));
        const start=boardDefinition(world).start;
        const others=world.villages.filter(v=>playerOwned(v)&&v.base.hp>0);
        const actors=[...others.map(v=>v.base),...world.units.filter(u=>others.some(v=>v.id===u.villageId)&&u.hp>0)];
        // Existing campaign safe site, then nearby deterministic alternatives.
        // New players should not spawn directly inside another player's army.
        const candidates=[start];
        for(let ring=1;ring<=3;ring++)for(let i=0;i<8;i++){
            const angle=i*Math.PI/4;
            candidates.push({x:Math.round(start.x+Math.cos(angle)*ring*OPEN_WORLD.simulationChunk),
                y:Math.round(start.y+Math.sin(angle)*ring*OPEN_WORLD.simulationChunk)});
        }
        let plan=null;
        const entryRadius = live
            ? OPEN_WORLD.activeRadius + (OPEN_WORLD.retentionChunks + 1) * OPEN_WORLD.simulationChunk
                + PORTAL.exitSearchRadius + OPEN_WORLD.portalClearance
            : PORTAL.exitSearchRadius + OPEN_WORLD.portalClearance;
        for(const point of candidates){
            if(actors.some(actor=>DISTANCE(actor,point)<OPEN_WORLD.exclusion+PORTAL.exitSearchRadius))continue;
            if(world.multiplayer.region&&!zonesAround(0,point,entryRadius).every(z=>ownsRegion(world,z)))continue;
            plan=planLocalArrival(world,point,army,fresh.base,-1);
            if(plan)break;
        }
        if (!plan) {
            if (live) return null;
            throw new Error('No free starting position');
        }
        const player = { id: nextId(world), name: '플레이어 ' + (factionId === 0 ? 1 : factionId - 3),
            factionId, boardId: 0, status: 'playing', unitExperience: {}, rngState:statelessRandom(world.seed,factionId+1),regionPlayer:playerId };
        for (const key of VILLAGE_FIELDS) player[key] = fresh[key];
        Object.assign(player.base, plan.base);
        player.order = { type: 'follow', ...plan.base, targetId: null };
        attachVillage(world, player);
        players.push({ id: playerId, villageId: player.id });
        world.villages.push(player);
        player.buildings.push(makeBuilding(player,'core',2,1),makeBuilding(player,'factory',0,0));
        STARTING_ARMY.forEach((type,i) => addUnit(player,type,0,plan.positions[i].x,plan.positions[i].y));
        activateNeighborhood(world);
        settleNeighborhood(world,u => assignWorkerNode(world,u),true);
        world.revision++;
        return player;
    });
}
export function leaveMultiplayer(world, playerId) {
    const player = multiplayerPlayer(world,playerId);
    if (!player) return false;
    if (world.multiplayer.players.length === 1) throw new Error('Close the empty session instead');
    withBoard(world,player.boardId,() => {
        const ids = new Set([player.id,...world.units.filter(u=>u.villageId===player.id).map(u=>u.id)]);
        for (const u of world.units) if (u.villageId===player.id && u.type==='worker') dropWorkerCargo(world,u);
        world.units = world.units.filter(u=>u.villageId!==player.id);
        const keep = p => p.factionId!==player.factionId && !ids.has(p.targetId);
        world.projectiles = world.projectiles.filter(keep);
        boardRecord(world).ecology.dormantProjectiles = boardRecord(world).ecology.dormantProjectiles.filter(keep);
        world.villages = world.villages.filter(v=>v!==player);
        PORTAL_TRAVEL.delete(player);
        world.multiplayer.players = world.multiplayer.players.filter(p=>p.id!==playerId);
        for (const u of world.units) if (ids.has(u.targetId)) u.targetId=null;
        for (const v of world.villages) if (ids.has(v.order.targetId)) v.order.targetId=null;
    });
    world.openWorld.currentBoardId = multiplayerPlayer(world,world.multiplayer.players[0].id).boardId;
    world.revision++;
    return true;
}
export function applyMultiplayerCommand(world, command) {
    const v = multiplayerPlayer(world,command?.playerId);
    if (!v || typeof command.type !== 'string') return;
    if (command.type === 'merge' && !Object.hasOwn(RECIPES, command.unitType)) return;
    withBoard(world,v.boardId,() => {
        if (command.type === 'attack' && command.targetId != null) {
            const target = world.units.find(u=>u.id===command.targetId) ??
                world.villages.find(other=>other.id===command.targetId)?.base;
            if (!target || !hostile(v,target) || !campaignVisible(v,target)) command={...command,targetId:null};
        }
        applyCommand(v,command);
    });
}

// State transfer occurs at a membership boundary only. Restore without the single-player
// save migration, which deliberately drops in-flight portal movement and presentation state.
function multiplayerSnapshotData(world) {
    if (!world.multiplayer) throw new Error('Not a multiplayer expedition');
    for(const record of world.openWorld.boards)if(record)stampRegionBoard(world,record,boardDefinition(world,record.boardId));
    const { events, ...state } = world;
    const travels = world.multiplayer.players.flatMap(({id}) => {
        const travel=PORTAL_TRAVEL.get(multiplayerPlayer(world,id));
        if (!travel) return [];
        const { nav, yielding, ...data } = travel;
        return [{ id, data: { ...data, yielding: [...yielding] } }];
    });
    return { state, travels };
}
export function snapshotMultiplayer(world) {
    return JSON.parse(serializeMultiplayerCheckpoint(world));
}
export function serializeMultiplayerCheckpoint(world) {
    return JSON.stringify(multiplayerSnapshotData(world));
}
export function restoreMultiplayer(snapshot) {
    const {state:world,travels} = JSON.parse(JSON.stringify(snapshot));
    if (world?.mode !== 'multiplayer' || world.schema !== MULTIPLAYER_FORMAT ||
        !Number.isSafeInteger(world.tick) || world.tick < 0 ||
        !Array.isArray(world.openWorld?.boards) || world.openWorld.boards.length!==CONFIG.boards.length ||
        !Array.isArray(world.multiplayer?.players) || !world.multiplayer.players.length ||
        world.multiplayer.players.length> MULTIPLAYER_MAX_PLAYERS || !Array.isArray(travels)) throw new Error('Invalid multiplayer state');
    const roster=world.multiplayer.players;
    if (new Set(roster.map(p=>p.id)).size!==roster.length || new Set(roster.map(p=>p.villageId)).size!==roster.length)
        throw new Error('Duplicate player');
    attachCampaignRuntime(world,CONFIG);
    for (const board of world.openWorld.boards) if (board)
        for (const v of savedBoardVillages(board)) attachVillage(world,v);
    for(const record of world.openWorld.boards)if(record)stampRegionBoard(world,record,boardDefinition(world,record.boardId));
    const players=roster.map(p=>multiplayerPlayer(world,p.id));
    if (players.some(v=>!v||!MULTIPLAYER_PLAYER_FACTIONS.includes(v.factionId)) ||
        new Set(players.map(v=>v.factionId)).size!==players.length) throw new Error('Invalid multiplayer roster');
    attachPlayerFields(world);
    world.events=[];
    for (const {id,data} of travels) {
        const player=multiplayerPlayer(world,id);
        if (!player || !data.navSpec || !Array.isArray(data.yielding)) throw new Error('Invalid portal transfer');
        const spec=data.navSpec;
        const nav=withBoard(world,player.boardId,()=>createVillageNavigation(runtime(world),spec.base,spec.blockers,spec.axis));
        PORTAL_TRAVEL.set(player,{...data,nav,yielding:new Set(data.yielding)});
    }
    return world;
}

// Spatial control is derived solely from deterministic state, never camera position.
export function multiplayerRegionReport(world) {
    const extra=[];
    const margin=OPEN_WORLD.activeRadius+(OPEN_WORLD.retentionChunks+1)*OPEN_WORLD.simulationChunk;
    const seenBoards=new Set(world.multiplayer.region?.initializedBoards??[]);
    for(const record of world.openWorld.boards)if(record) {
        seenBoards.add(record.boardId);stampRegionBoard(world,record,boardDefinition(world,record.boardId));
    }
    for(const {id} of world.multiplayer.players) {
        const v=multiplayerPlayer(world,id);
        if(v.status==='defeat')extra.push({id,boardId:v.boardId,point:boardDefinition(world,v.boardId).start,
            radius:margin+REBUILD_SPAWN_RADIUS+PORTAL.exitSearchRadius+OPEN_WORLD.portalClearance});
        const travel=PORTAL_TRAVEL.get(v);
        for(const portal of portalsFor(v)) {
            if(travel?.to!==portal.to&&DISTANCE(v.base,portal)>PORTAL.radius+2*OPEN_WORLD.simulationChunk)continue;
            extra.push({id,boardId:portal.to,point:portal.exit,radius:margin+OPEN_WORLD.portalClearance,whole:!seenBoards.has(portal.to)});
        }
    }
    const report=analyzeRegion(world,extra);
    // Entry-zone metadata is available even when board zero has no local shards.
    report.entryZones=zonesAround(0,boardDefinition(world,0).start,margin+OPEN_WORLD.portalClearance);
    report.clearedBoards=[...world.clearedRegions].sort((a,b)=>a-b);
    return report;
}
function hasMultiplayerRegionAuthority(world) {
    if(!world.multiplayer?.region || world.multiplayer.region.zones.length===ALL_ZONES.length)return true;
    return multiplayerRegionReport(world).required.every(z=>ownsRegion(world,z));
}
export function configureMultiplayerRegion(world, group, zones, initializedBoards) {
    const next=restoreMultiplayer(projectRegionSnapshot(snapshotMultiplayer(world),group,zones,initializedBoards));
    for(const board of next.openWorld.boards)if(board)
        withBoard(next,board.boardId,()=>settleNeighborhood(next,u=>assignWorkerNode(next,u),true));
    return next;
}
export function composeMultiplayerRegions(snapshots) {
    return restoreMultiplayer(composeRegionSnapshots(snapshots));
}
function removeClearedRegionOpponents(board) {
    const removed = new Set(
        [...board.villages, ...board.ecology.dormantVillages.map(e => e.village)]
            .filter(v => v.giant || v.gate !== undefined)
            .map(v => v.id),
    );
    board.villages = board.villages.filter(v => !removed.has(v.id));
    board.units = board.units.filter(u => !removed.has(u.villageId));
    board.ecology.dormantVillages = board.ecology.dormantVillages.filter(e => !removed.has(e.village.id));
}
export function recoverAbandonedMultiplayerRegions(world,zones,epoch,initializedBoards) {
    if(!zones.length)return world;
    const replacement=createMultiplayerWorld({seed:world.seed,playerId:'__abandoned__',idBase:epoch*REGION_ID_STRIDE});
    replacement.tick=world.tick;replacement.elapsedMs=world.elapsedMs;
    replacement.clearedRegions=[...world.clearedRegions];
    for(const id of initializedBoards)if(id!==0&&boardZones(id).some(z=>zones.includes(z)))initializeOpenBoard(replacement,id);
    // Abandoned NPCs may regenerate, but do not restore a cleared world objective.
    for(const board of replacement.openWorld.boards)if(board&&world.clearedRegions.includes(board.boardId)) {
        const removed=new Set([...board.villages,...board.ecology.dormantVillages.map(e=>e.village)].filter(v=>v.giant||v.gate!==undefined).map(v=>v.id));
        board.villages=board.villages.filter(v=>!removed.has(v.id));
        board.units=board.units.filter(u=>!removed.has(u.villageId));
        board.ecology.dormantVillages=board.ecology.dormantVillages.filter(e=>!removed.has(e.village.id));
    }
    const cold=extractAbandonedShards(snapshotMultiplayer(replacement),zones,epoch,initializedBoards);
    return composeMultiplayerRegions([snapshotMultiplayer(world),cold]);
}

function initializeDuel(state) {
    const first = state.villages[0];
    const second = { id: nextId(state), name: '상대 마을', factionId: DUEL_GUEST_FACTION, unitExperience: {} };
    for (const key of VILLAGE_FIELDS) second[key] = JSON.parse(JSON.stringify(first[key]));
    first.unitExperience = state.unitExperience;
    delete state.unitExperience;
    state.villages.push(attachVillage(state, second));
    const boardId = selectDuelBoard(state.seed, CONFIG.boards.length);
    state.duel = { boardId, playerIds: [first.id, second.id], result: null, zoneDamageAcc: 0 };
    const definition = prepareDuelBoard(state, CONFIG);
    state.schema = DUEL_FORMAT;
    state.ecology = createEcology(definition);
    const layout = duelBoardLayout(state);
    state.rngState = layout.rngState;
    // Mirror the initial roster as well as the starting villages.
    const initialPositions = [];
    for (const [index, v] of state.villages.entries()) {
        const at = layout.players[index];
        v.boardId = boardId;
        Object.assign(v.base, at, { boardId, dir: index ? Math.PI : 0, heading: index ? -Math.PI : 0 });
        v.order = { type: 'follow', ...at, targetId: null };
        v.resources = { parts: DUEL.initialParts, energy: DUEL.initialEnergy };
        v.buildings.push(makeBuilding(v, 'core', 2, 1), makeBuilding(v, 'factory', 0, 0));
        let rosterIndex = 0;
        for (const [type, count] of [['worker', DUEL.initialWorkers], ['melee', DUEL.initialMelee]]) {
            for (let n = 0; n < count; n++) {
                const mirror = initialPositions[rosterIndex++];
                const pos = index ? mirrorDuelPoint(mirror, definition.map) : birthPosition(v, type);
                if (!pos) throw new Error('대전 초기 유닛 배치 실패');
                if (!index) initialPositions.push(pos);
                addUnit(v, type, 0, pos.x, pos.y, { dir: index ? Math.PI : 0 });
            }
        }
    }
    placeBoardDeposits(state, definition);
    for (const site of definition.strongholds) placeBoardStronghold(state, definition, site);
    // The rest of the board is generated by the shared service as the match explores it.
    serviceOpenBoard(state);
    activateNeighborhood(state);
    settleNeighborhood(state, (unit) => assignWorkerNode(state, unit), true);
    // Finish static path preparation before the first input or worker route.
    const navigation = runtime(state).navigation;
    navigation.graphFor(NAVIGATION.smallRadius).prepare();
    navigation.graphFor(NAVIGATION.largeRadius).prepare();
    return state;
}

export function duelPlayer(state, playerIndex) {
    const id = state.duel?.playerIds[playerIndex];
    return state.villages.find((v) => v.id === id) ?? null;
}

// Rollback snapshots must be lossless, unlike campaign imports which repair legacy positions.
// Presentation events are consumed by the local UI and are not authoritative.
function duelAuthority(state) {
    if (state.mode !== 'duel') throw new Error('대전 스냅샷만 지원합니다.');
    const world = worldOf(state);
    const { events, ...authoritative } = world;
    return authoritative;
}

// Keep the existing JSON field order and omit undefined values while reusing a pre-encoded member.
function stringifySnapshotObject(object, field, encoded) {
    const members = [];
    for (const [key, value] of Object.entries(object)) {
        const json = key === field ? encoded : JSON.stringify(value);
        if (json !== undefined) members.push(JSON.stringify(key) + ':' + json);
    }
    return '{' + members.join(',') + '}';
}

export function serializeDuel(state) {
    const authority = duelAuthority(state);
    const { ecology } = authority;
    const ecologyJson = stringifySnapshotObject(ecology, 'sleeping', serializeSleepingUnits(ecology.sleeping));
    return stringifySnapshotObject(authority, 'ecology', ecologyJson);
}

export const snapshotDuel = (state) => JSON.parse(JSON.stringify(duelAuthority(state)));

export function restoreDuel(snapshot) {
    const encoded = typeof snapshot === 'string';
    const state = encoded ? JSON.parse(snapshot) : JSON.parse(JSON.stringify(snapshot ?? null));
    const ecology = state?.ecology;
    if (state?.mode !== 'duel' || state.schema !== DUEL_FORMAT || state.openWorld
        || !Number.isInteger(state.seed) || state.seed < 0 || state.seed > 0xffffffff
        || state.duel?.boardId !== selectDuelBoard(state.seed, CONFIG.boards.length)
        || state.unlockedBoard !== 0
        || !Number.isSafeInteger(state.tick) || state.tick < 0
        || state.elapsedMs !== TIME.tickToMs(state.tick)
        || !Array.isArray(state.duel?.playerIds) || state.duel.playerIds.length !== 2
        || !Array.isArray(state.villages) || !Array.isArray(state.units)
        || !Array.isArray(state.nodes) || !Array.isArray(state.projectiles)
        || !Array.isArray(state.effects)
        || !['playing', 'finished'].includes(state.status)
        || !Array.isArray(ecology?.groups) || !Array.isArray(ecology.villageSlots)
        || !ecology.sleeping || typeof ecology.sleeping !== 'object' || Array.isArray(ecology.sleeping)
        || !Array.isArray(ecology.dormantVillages) || !Array.isArray(ecology.dormantProjectiles)
        || ecology.dormantVillages.some(entry => !entry?.village || !Array.isArray(entry.units)))
        throw new Error('대전 스냅샷 형식이 잘못되었습니다.');
    if (encoded) ecology.sleeping = decodeSleepingUnits(ecology.sleeping);
    else if (Object.values(ecology.sleeping).some(list => !Array.isArray(list)))
        throw new Error('대전 휴면 청크 형식이 잘못되었습니다.');
    const definition = prepareDuelBoard(state, CONFIG);
    const { width, height } = definition.map;
    const villages = savedBoardVillages(state);
    const owners = new Map(villages.map(v => [v.id, v]));
    const activeOwners = new Set(state.villages.map(v => v.id));
    const units = savedBoardUnits(state);
    const validUnitOwner = (unit) => {
        if (unit.villageId != null) return !unit.spawnOrigin && owners.get(unit.villageId)?.factionId === unit.factionId;
        const origin = unit.spawnOrigin;
        if (!origin && isAirborneCorpse(unit)) return true;
        const group = ecology.groups[origin?.groupId];
        return unit.factionId === 1 && !!group && origin.boardId === definition.boardId &&
            group.zoneId === origin.zoneId && group.generation === origin.generation &&
            group.members[origin.memberIndex]?.entityId === unit.id &&
            group.members[origin.memberIndex]?.level === unit.level;
    };
    if (ecology.groups.length !== definition.groups.length
        || ecology.villageSlots.length !== definition.villages.length
        || ecology.groups.some((group, index) => group?.id !== index || !Array.isArray(group.members)
            || group.pressure !== undefined || group.growthLevel !== undefined || group.growthForce !== undefined ||
            group.level !== undefined || group.continuousComposition !== undefined ||
            group.members.some((member) => member?.boss !== undefined || !validUnitLevel(member?.level)))
        || owners.size !== villages.length || state.duel.playerIds.some(id => !activeOwners.has(id))
        || state.villages[0]?.id !== state.duel.playerIds[0]
        || state.duel.playerIds[0] === state.duel.playerIds[1]
        || owners.get(state.duel.playerIds[0])?.factionId !== 0
        || owners.get(state.duel.playerIds[1])?.factionId !== DUEL_GUEST_FACTION
        || units.some((u) => u.boardId !== definition.boardId || !FACTIONS[u.factionId] || !validUnitOwner(u)
            || u.boss !== undefined || u.bossAction !== undefined || u.bossCooldowns !== undefined)
        || state.units.some(u => u.villageId != null && !activeOwners.has(u.villageId))
        || ecology.dormantVillages.some(({ village, units }) => units.some(u => u.villageId !== village.id))
        || savedBoardProjectiles(state).some((p) => p.turret && !validLaunchDeck(p.launchDeck))
        || villages.some((v) => v.boardId !== definition.boardId || !FACTIONS[v.factionId]
            || !validVillageGrid(v.base, true)
            || !Array.isArray(v.buildings) || v.buildings.length > v.base.cols * v.base.rows
            || !Number.isFinite(v.base?.x) || !Number.isFinite(v.base?.y)
            || !Number.isFinite(v.base?.hp) || !Number.isFinite(v.base?.heading) ||
            Math.abs(v.base.heading)>Math.PI || v.base.x < 0 || v.base.x > width
            || v.base.y < 0 || v.base.y > height))
        throw new Error('대전 스냅샷의 소유권 또는 위치가 잘못되었습니다.');
    for (const unit of units) {
        if (!validLeveledUnit(unit)) throw new Error('대전 합성 등급이 잘못되었습니다.');
        validateUnitAltitude(unit);
        unit.z ??= 0;
    }
    validateCombatAlerts(state);
    state.combatAlerts ??= {};
    for (const v of villages) attachVillage(state, v);
    attachPlayerFields(state);
    state.events = [];
    return state;
}

export function duelVisible(state, playerIndex, point) {
    const player = duelPlayer(state, playerIndex);
    return !!player && (point.villageId === player.id || visibleInDuel(point, player, state.units));
}

function polygon(x, y, w, h) {
    return {
        points: [
            { x, y },
            { x: x + w, y },
            { x: x + w, y: y + h },
            { x, y: y + h },
        ],
    };
}
function runtime(state) {
    const world = worldOf(state);
    if (world.multiplayer && state !== world && processingBoardId(state) !== processingBoardId(world))
        return withBoard(world, processingBoardId(state), () => runtime(world));
    state = world;
    const key = boardRuntimeKey(state);
    let rt = RUNTIMES.get(key);
    if (rt && rt.unlockedBoard === state.unlockedBoard) return rt;
    const map = getWorldMap(state);
    const blockedRects = [...(map.terrainWalls ?? [])];
    for (const bridge of map.bridges) {
        if (rulesOf(state).expedition || bridge.id >= state.unlockedBoard)
            blockedRects.push({ x: bridge.x, y: 0, w: bridge.w, h: map.height });
        else
            blockedRects.push(
                { x: bridge.x, y: 0, w: bridge.w, h: bridge.y },
                { x: bridge.x, y: bridge.y + bridge.h, w: bridge.w, h: map.height - bridge.y - bridge.h },
            );
    }
    const field = new ObstacleField({
        width: map.width,
        height: map.height,
        fixedPoint: FP,
        polygons: blockedRects.map(({ x, y, w, h }) => polygon(x, y, w, h)),
        circles: map.landmarks,
    });
    const surface = new SurfaceMotion(field);
    // Open-board terrain is stable even when rollback replaces the world object.
    const staticBoard = map.width === OPEN_WORLD.boardSize &&
        map.height === OPEN_WORLD.boardSize && !map.bridges.length;
    const solver = new ContactSolver({
        surface,
        fixedPoint: FP,
        remainderScale: IMPACT_REMAINDER_SCALE,
        pairBudget: 128,
        maxZeroTimeRepeats: 32,
        restitution: CONFIG.impact.restitution,
        // Both modes use the same sparse contact grid on a campaign-sized board.
        cellSize: map.width === OPEN_WORLD.boardSize ? 128 : 64,
    });
    // Ordinary friendly movement stays soft. A body already carrying an impulse is
    // solid against every faction, so it can transfer momentum to its own ranks.
    const factionCount = rulesOf(state).multiplayer ? FACTIONS.length : DUEL_GUEST_FACTION + 1;
    const groups = factionCount * 2;
    solver.setRelations(groups, Uint8Array.from({ length: groups * groups }, (_, index) => {
        const a = Math.floor(index / groups), b = index % groups;
        return a >= factionCount || b >= factionCount ||
            FACTIONS[a].hostiles.includes(b) ? SOLID : SOFT;
    }));
    rt = {
        unlockedBoard: state.unlockedBoard,
        factionCount,
        map,
        field,
        blockedRects,
        villageNavigation: new Map(),
        surface,
        solver,
        contact: new ContactEvent(),
        motion: new MotionResult(),
        spatial: new UniformGrid({
            cellSize: 80,
            width: map.width,
            height: map.height,
            outside: 'clamp',
            groups: factionCount,
            track: 'index',
        }),
        navigation: terrainNavigation(map, field, NAVIGATION, staticBoard),
        nearby: [],
        path: [],
        connectors: [],
        formationPositions: new WeakMap(),
        formationLayouts: new WeakMap(),
        live: [],
        liveIndices: [],
        bossUnits: [],
        deadImpacts: [],
        landings: new Map(),
        landedThisTick: new Set(),
        fuseFlightStarts: new Map(),
        ramDrivers: [],
        ramContacts: [],
        ramHullContacts: [],
        ramLift: new Set(),
        playerCombat: [],
        idMap: new Map(),
        flowKeys: new Map(),
        campAlerts: new Map(),
        campGuards: new Map(CAMPS.map(([id]) => [id, []])),
        turretTargets: new Map(),
        turretMount: { x: 0, y: 0 },
        firedTurrets: new Set(),
        combatLocks: new Map(),
    };
    RUNTIMES.set(key, rt);
    return rt;
}

const routeAxis = (base, goal) => Math.abs(goal.x-base.x) >= Math.abs(goal.y-base.y) ? 'x' : 'y';
function createVillageNavigation(rt, base, blockers = [], axis = 'x') {
    const { map } = rt;
    const terrain = createVillageTerrain({
        width: map.width,
        height: map.height,
        fixedPoint: FP,
        base,
        blockedRects: [...rt.blockedRects, ...blockers],
        landmarks: map.landmarks,
        axis,
    });
    return { terrain, map, stage: gridStage(base), axis, grid: null, finder: null };
}
function villageNavigation(rt, base, axis = 'x') {
    const key = (base.compactGrid ? 'compact:' : '') + gridStage(base) + ':' + axis;
    let nav = rt.villageNavigation.get(key);
    if (!nav) nav = createVillageNavigation(rt, base, [], axis);
    else rt.villageNavigation.delete(key);
    rt.villageNavigation.set(key, nav);
    // At most three neutral hull sizes plus two player sizes, three axes each.
    while (rt.villageNavigation.size > 15)
        rt.villageNavigation.delete(rt.villageNavigation.keys().next().value);
    return nav;
}
function prepareVillageRoute(nav) {
    if (nav.finder) return;
    const { terrain, map } = nav;
    nav.grid = new PathGrid({
        width: map.width,
        height: map.height,
        cellSize: NAVIGATION.cellSize,
        passable: (x, y) => terrain.pointClear(x, y),
        passableEdge: (x, y, tx, ty) => terrain.segmentClear(x, y, tx, ty),
    });
    nav.finder = new RouteFinder(nav.grid);
}
function villageConnector(nav, point) {
    const { grid, terrain } = nav;
    const cells = grid.openCellsWithin(point.x, point.y, Math.SQRT2 * NAVIGATION.cellSize, 0);
    let best = -1,
        distance = Infinity;
    for (const cell of cells) {
        const x = grid.centerX(cell),
            y = grid.centerY(cell);
        const d = Math.hypot(point.x - x, point.y - y);
        if (d < distance && terrain.segmentClear(point.x, point.y, x, y)) {
            best = cell;
            distance = d;
        }
    }
    return best;
}
function villageRoute(nav, base, goal) {
    prepareVillageRoute(nav);
    const start = villageConnector(nav, base),
        end = villageConnector(nav, goal);
    const cells = start < 0 || end < 0 ? null : nav.finder.find(start, [end]);
    if (!cells) return null;
    const clear = (x, y, tx, ty) => nav.terrain.segmentClear(x, y, tx, ty);
    return { cells: nav.finder.waypoints(cells, clear), index: 0, stage: gridStage(base), axis: nav.axis };
}
function recoverVillagePosition(state, rt) {
    const base = state.base;
    const { terrain } = villageNavigation(rt, base);
    if (!terrain.poseClear(base)) {
        // Recover only after an actual rotated-hull overlap (load or expansion).
        const wide = villageNavigation(rt, base, 'wide').terrain;
        wide.recover(base.x, base.y, rt.motion);
        if (terrain.poseClear({ ...base, x: rt.motion.x, y: rt.motion.y })) {
            base.x = rt.motion.x; base.y = rt.motion.y;
        } else {
            terrain.recover(base.x, base.y, rt.motion);
            base.x = rt.motion.x; base.y = rt.motion.y; base.heading = 0;
        }
    }
    if (base.target && !terrain.poseClear({ ...base, ...base.target })) setBaseDestination(base);
    else if (base.route?.stage !== gridStage(base)) base.route = null;
}
function boardAt(state, x) {
    if (isOpenCampaign(state)) return x >= 0 && x < OPEN_WORLD.boardSize ? processingBoardId(state) : -1;
    const map = getWorldMap(state);
    if (rulesOf(state).singleBoard) return x >= 0 && x <= map.width ? 0 : -1;
    for (const board of map.boards) if (x >= board.x && x <= board.x + board.w) return board.id;
    return -1;
}
export function getCampaignBoard(state, x = state.base.x) {
    if (!rulesOf(state).expedition) return 0;
    if (isOpenCampaign(state)) return processingBoardId(state);
    const id = boardAt(state, x);
    return id >= 0 ? id : clamp(Math.floor((x + 150) / 2100), 0, CONFIG.boards.length - 1);
}

// Only marked copper is conductive. Decorative tracks are not collision geometry.
const starterLane = Object.freeze({
    destination: STARTER_ROUTE.destination,
    start: STARTER_ROUTE.start,
    end: STARTER_ROUTE.portal,
    radius: 175,
    speedMultiplier: 1.5,
    station: Object.freeze({
        x: (STARTER_ROUTE.start.x + STARTER_ROUTE.portal.x) / 2,
        y: STARTER_ROUTE.start.y,
        radius: 200,
        powerPerSecond: 10,
    }),
});

export function getCircuitLane(state) {
    const world = worldOf(state);
    return rulesOf(world).soloExpedition &&
        world.openWorld?.generationVersion === CAMPAIGN_TERRAIN_GENERATION &&
        processingBoardId(state) === STARTER_ROUTE.board && playerOwned(state)
        ? starterLane : null;
}

export function getCircuitEffect(state) {
    const lane = getCircuitLane(state);
    if (!lane) return null;
    const { x, y } = state.base;
    const { start, end, station } = lane;
    const onTrack = x >= start.x && x <= end.x && Math.abs(y - start.y) <= lane.radius;
    const charging = (x - station.x) ** 2 + (y - station.y) ** 2 <= station.radius ** 2;
    if (!onTrack && !charging) return null;
    return {
        speedMultiplier: onTrack ? lane.speedMultiplier : 1,
        powerPerSecond: charging ? station.powerPerSecond : 0,
    };
}

// Read-only navigation status. The authoritative portal command owns its route.
export function getRegionStrongholdName(boardId) {
    return GATES.find((site) => site.board === boardId)?.name ??
        SETTLEMENTS.find((site) => site.board === boardId && site.giant)?.name ?? null;
}

// Public objective metadata does not activate a sleeping village or reveal ordinary
// enemies. The live/dormant record owns position; the fixed site is the fallback.
const villageLoot = (site) => GATES[site.gate]?.loot ?? (site.giant ? 500 : 150);
export function getRegionalStronghold(state) {
    const world = worldOf(state);
    if (!isOpenCampaign(world) || !rulesOf(world).expedition) return null;
    const boardId = getCampaignBoard(state);
    const site = boardDefinition(world, boardId).strongholds[0];
    if (!site) return null;
    const cleared = world.clearedRegions.includes(boardId);
    const village = cleared ? null : savedBoardVillages(boardRecord(world, boardId)).find((v) =>
        v.base.hp > 0 && (site.gate !== undefined ? v.gate === site.gate : v.key === site.key),
    );
    const point = village?.base ?? site;
    return { boardId, name: site.name, x: point.x, y: point.y, id: village?.id ?? null,
        loot: villageLoot(site), cleared };
}

export function getPortalTravel(state) {
    const travel = portalFor(state.world ? state : worldOf(state).multiplayer ? primaryPlayer(state) : state);
    return travel ? { to: travel.to, waiting: travel.waiting, ...(travel.held && { held: true }) } : null;
}

// Only expose already computed waypoints; a camera query never allocates a pathfinder.
export function getVillagePath(state) {
    const { base } = state;
    if (!base?.target) return [];
    const points = [];
    const route = base.route;
    if (route && route.stage === gridStage(base)) {
        const rt = RUNTIMES.get(boardRuntimeKey(worldOf(state)));
        const key = (base.compactGrid ? 'compact:' : '') + route.stage + ':' + (route.axis ?? 'x');
        const grid = portalFor(state)?.nav.grid ?? rt?.villageNavigation.get(key)?.grid;
        if (grid) {
            for (let i = route.index; i < route.cells.length; ++i) {
                if (points.length >= ESCORT.pathPreview) return points;
                const cell = route.cells[i];
                points.push({ x: grid.centerX(cell), y: grid.centerY(cell) });
            }
        }
    }
    points.push({ x: base.target.x, y: base.target.y });
    return points;
}

export function getWorldPortals(state) {
    if (!rulesOf(state).expedition) return [];
    if (isOpenCampaign(state)) return portalsFor(state);
    const from = getCampaignBoard(state);
    return WORLD_LINKS.flatMap(([a, b, pointA, pointB]) => {
        if (from !== a && from !== b) return [];
        const [to, local, remote] = from === a ? [b, pointA, pointB] : [a, pointB, pointA];
        return [{
            from,
            to,
            x: CONFIG.boards[from].x + local[0],
            y: local[1],
            exit: { x: CONFIG.boards[to].x + remote[0], y: remote[1] },
            locked: state.unlockedBoard < to,
        }];
    });
}

function containsPoint(rect, x, y) {
    return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}
function nearbyPosition(rt, x, y, radius, reach, accept) {
    const { field, surface, motion } = rt;
    if (
        !field.nearestOpen(
            x,
            y,
            radius,
            reach,
            (px, py) => accept(surface.round(px), surface.round(py)),
            motion,
        )
    )
        return false;
    motion.x = surface.round(motion.x);
    motion.y = surface.round(motion.y);
    return true;
}
function positionFromAnchor(rt, anchor, x, y, radius, minDistance) {
    const { field, surface, motion } = rt;
    const canPlace = (px, py) =>
        (px - anchor.x) ** 2 + (py - anchor.y) ** 2 >= minDistance ** 2 &&
        field.segmentClear(anchor.x, anchor.y, px, py, radius, null, true, 0);
    surface.advance(anchor.x, anchor.y, x, y, radius, null, false, motion);
    return (
        canPlace(motion.x, motion.y) ||
        nearbyPosition(rt, motion.x, motion.y, radius, minDistance + NAVIGATION.cellSize, canPlace)
    );
}
function commandDestination(state, { type, x, y }) {
    const invalid = { warning: '이곳으로 갈 수 없어요. 기판이나 연결 버스 안쪽을 선택하세요.' };
    if (!Number.isFinite(x) || !Number.isFinite(y)) return invalid;
    const map = getWorldMap(state);
    if (isOpenCampaign(state) && (x<0||x>=OPEN_WORLD.boardSize||y<0||y>=OPEN_WORLD.boardSize)) return invalid;
    if (rulesOf(state).expedition && boardAt(state, x) !== boardAt(state, state.base.x))
        return { warning: '다른 세계로 이동하려면 포털을 이용하세요.' };
    const bridge = map.bridges.find((item) => containsPoint(item, x, y));
    const lockedBoard = rulesOf(state).regions && map.boards.some(
        (board) => board.id > state.unlockedBoard && containsPoint(board, x, y),
    );
    if (lockedBoard || (bridge && bridge.id >= state.unlockedBoard))
        return {
            warning:
                rulesOf(state).expedition
                    ? '다른 세계로 이동하려면 포털을 이용하세요.'
                    : '이곳은 아직 열리지 않았습니다.',
        };

    const rt = runtime(state);
    if (type !== 'move') return rt.field.pointClear(x, y, 12) ? { x, y } : invalid;
    const { terrain } = villageNavigation(rt, state.base);
    if (bridge) {
        const inset = villageShape(state.base).halfHeight + NAVIGATION.bridgeClearance;
        const safeX = Math.round(x * FP) / FP;
        const safeY = clamp(
            Math.round(y * FP) / FP,
            bridge.y + inset,
            bridge.y + bridge.h - inset,
        );
        return terrain.poseClear({ ...state.base, x:safeX, y:safeY, heading:0 }) ? { x: safeX, y: safeY } : invalid;
    }
    const destination = { ...state.base, x, y };
    const facing = Math.atan2(y-state.base.y,x-state.base.x);
    return terrain.poseClear(destination) || terrain.poseClear({ ...destination, heading:facing }) ? { x, y } : invalid;
}
function directStep(unit, gx, gy, speed, dtMs, settleDistance = 1) {
    const dx = gx - unit.x;
    const dy = gy - unit.y;
    const distance = Math.hypot(dx, dy);
    if (distance < settleDistance) return { x: unit.x, y: unit.y };
    const stride = Math.min(distance, (speed * dtMs) / 1000);
    unit.dir = Math.atan2(dy, dx);
    return { x: unit.x + (dx / distance) * stride, y: unit.y + (dy / distance) * stride };
}
function visibleConnector(rt, graph, x, y, radius, gridRadius, component = -1) {
    const { grid } = graph;
    const reach = Math.SQRT2 * (grid.cellSize + Math.max(0, gridRadius - radius));
    const cells = grid.openCellsWithin(x, y, reach, 0, null, rt.connectors);
    let cell = -1;
    let bestDistance = Infinity;
    for (const candidate of cells) {
        const cx = grid.centerX(candidate);
        const cy = grid.centerY(candidate);
        const distance = (cx - x) ** 2 + (cy - y) ** 2;
        if (
            distance < bestDistance &&
            (component < 0 || graph.component(candidate) === component) &&
            rt.field.segmentClear(x, y, cx, cy, radius, null, true, 0)
        ) {
            cell = candidate;
            bestDistance = distance;
        }
    }
    return cell;
}
function projectBlockedGoal(rt, goal, radius) {
    const anchor = goal.anchor;
    if (!anchor || !rt.field.pointClear(anchor.x, anchor.y, radius)) return false;
    rt.surface.advance(anchor.x, anchor.y, goal.x, goal.y, radius, null, false, rt.motion);
    return true;
}
function terrainRoute(rt, unit, gx, gy) {
    const radius = unit.radius;
    const large = radius > NAVIGATION.smallRadius;
    const gridRadius = large ? NAVIGATION.largeRadius : NAVIGATION.smallRadius;
    const graph = rt.navigation.graphFor(gridRadius);
    const start = visibleConnector(rt, graph, unit.x, unit.y, radius, gridRadius);
    if (start < 0) return null;
    const component = graph.component(start);
    const end = visibleConnector(rt, graph, gx, gy, radius, gridRadius, component);
    if (end < 0) return null;

    const flow = graph.goal(end, 0) || graph.setGoal(end, 0, [end]);
    return flow.distance(start) === UNREACHED ? null : { graph, flow, start };
}
function canReach(rt, unit, goal) {
    return (
        rt.field.segmentClear(unit.x, unit.y, goal.x, goal.y, unit.radius, null, true, 0) ||
        terrainRoute(rt, unit, goal.x, goal.y) !== null
    );
}
function desiredStep(rt, unit, goal, speed, dtMs) {
    if (!goal || speed <= 0) return { x: unit.x, y: unit.y };
    const radius = unit.radius;
    let gx = goal.x;
    let gy = goal.y;
    if (rt.field.segmentClear(unit.x, unit.y, gx, gy, radius, null, true, 0))
        return directStep(unit, gx, gy, speed, dtMs);
    if (!rt.field.pointClear(gx, gy, radius)) {
        if (!projectBlockedGoal(rt, goal, radius)) return { x: unit.x, y: unit.y };
        ({ x: gx, y: gy } = rt.motion);
        if (rt.field.segmentClear(unit.x, unit.y, gx, gy, radius, null, true, 0))
            return directStep(unit, gx, gy, speed, dtMs);
    }

    const route = terrainRoute(rt, unit, gx, gy);
    if (!route) return { x: unit.x, y: unit.y };
    const { graph, flow, start } = route;
    const { grid } = graph;
    // Use the visible entry even when it is also the exit or the first step is occluded.
    let chosen = start;
    for (const next of flow.descend(start, NAVIGATION.lookahead, rt.path)) {
        if (
            !rt.field.segmentClear(
                unit.x,
                unit.y,
                grid.centerX(next),
                grid.centerY(next),
                radius,
                null,
                true,
                0,
            )
        )
            break;
        chosen = next;
    }
    return directStep(unit, grid.centerX(chosen), grid.centerY(chosen), speed, dtMs, 1 / FP);
}

// 시설 선택과 건설 점유 판정은 같은 마을 로컬 격자 사각형을 사용한다.
function findBuildingOverlap(state, col, row, w, h) {
    return state.buildings.find(
        (b) =>
            col < b.col + b.w &&
            col + w > b.col &&
            row < b.row + b.h &&
            row + h > b.row,
    );
}

export function getBuildingAtCell(state, col, row) {
    if (
        !Number.isInteger(col) ||
        !Number.isInteger(row) ||
        col < 0 ||
        row < 0 ||
        col >= state.base.cols ||
        row >= state.base.rows
    )
        return null;
    return findBuildingOverlap(state, col, row, 1, 1) ?? null;
}

// Only shared edges carry power. The link follows the grid, independent of deck rotation.
const LINK_SAVING = 0.25;
function sharedEdge(a, b) {
    const dx = Math.min(a.col + a.w, b.col + b.w) - Math.max(a.col, b.col);
    const dy = Math.min(a.row + a.h, b.row + b.h) - Math.max(a.row, b.row);
    return (dx === 0 && dy > 0) || (dy === 0 && dx > 0);
}
function powerLink(state, building) {
    if (!rulesOf(state).soloExpedition || !playerOwned(state)) return false;
    const def = CONFIG.buildings[building.type];
    if (!def.weapon && !def.storageCapacity) return false;
    return state.buildings.some((other) => {
        const candidate = CONFIG.buildings[other.type];
        return other.progress >= 1 && (def.weapon ? candidate.storageCapacity : candidate.weapon) &&
            sharedEdge(building, other);
    });
}
function turretEnergy(state, building, weapon) {
    return weapon.energy * (powerLink(state, building) ? 1 - LINK_SAVING : 1);
}

export function getBuildPreview(state, type, col, row) {
    const def = CONFIG.buildings[type];
    if (!Object.hasOwn(CONFIG.buildings, type) || type === 'core' || CONFIG.buildings[type].enemyOnly)
        return {
            ok: false,
            code: 'missing',
            reason: '이 시설은 직접 건설할 수 없습니다.',
            w: 1,
            h: 1,
            cost: { parts: 0, energy: 0 },
        };
    const result = { ok: false, reason: '', w: def.w, h: def.h, cost: def.cost };
    if (
        !Number.isInteger(col) ||
        !Number.isInteger(row) ||
        col < 0 ||
        row < 0 ||
        col + def.w > state.base.cols ||
        row + def.h > state.base.rows
    )
        return { ...result, code: 'bounds', reason: '격자 안에 시설 전체가 들어가야 합니다.' };
    if (findBuildingOverlap(state, col, row, def.w, def.h))
        return { ...result, code: 'occupied', reason: '다른 시설과 겹칩니다.' };
    if (def.tech && !state.research[def.tech])
        return {
            ...result,
            code: 'tech',
            reason: `${CONFIG.techs[def.tech].name} 연구가 필요합니다.`,
        };
    if (!costAvailable(state, def.cost))
        return {
            ...result,
            code: 'parts',
            reason: `건설에 부품 ${def.cost.parts}개가 필요합니다.`,
        };
    return { ...result, ok: true, code: 'ready', reason: '클릭하여 건설',
        linked: powerLink(state, { type, col, row, w: def.w, h: def.h }) };
}
export function getDemolitionPreview(state, buildingId) {
    const building = state.buildings.find((item) => item.id === buildingId);
    const result = { ok: false, refund: { parts: 0, energy: 0 } };
    if (!building)
        return { ...result, code: 'missing', reason: '철거할 시설이 없습니다.' };
    if (building.type === 'core')
        return { ...result, code: 'core', reason: '마을 코어는 철거할 수 없습니다.' };
    if (state.status !== 'playing')
        return { ...result, code: 'inactive', reason: '원정 진행 중에만 철거할 수 있습니다.' };
    return {
        ok: true,
        code: 'ready',
        type: building.type,
        refund: {
            parts: Math.floor(building.invested.parts / 2),
            energy: Math.floor(building.invested.energy / 2),
        },
    };
}

// Base level performance is shared by upgrade quotes and actual facility effects.
// Research multipliers never increase the price of an otherwise identical upgrade.
function facilityBaseValue(type, level) {
    const def = Object.hasOwn(CONFIG.buildings, type) && CONFIG.buildings[type];
    switch (def?.upgrade) {
        case 'power':
            return getBuildingPowerPerSecond({ type, level, progress: 1 });
        case 'slots':
            return level;
        case 'capacity':
            return FACILITY_GROWTH.housingSlots * level;
        case 'repair':
            return CONFIG.repair.hpPerHub * level;
        case 'damage':
            return def.weapon.damage * (1 + FACILITY_GROWTH.damageStep * (level - 1));
        default:
            return null;
    }
}

function facilityUpgradeCost(type, level) {
    const def = Object.hasOwn(CONFIG.buildings, type) && CONFIG.buildings[type];
    if (!def?.upgrade || !Number.isInteger(level) || level < 1 || level >= MAX_FACILITY_LEVEL)
        return null;
    const base = facilityBaseValue(type, 1);
    const gain = facilityBaseValue(type, level + 1) - facilityBaseValue(type, level);
    const { upgradePremiumPercent, upgradePremiumStepPercent, costQuantum } = FACILITY_GROWTH;
    const premiumPercent = upgradePremiumPercent + upgradePremiumStepPercent * (level - 1);
    const parts = Math.ceil(def.cost.parts * gain * premiumPercent /
        (base * 100 * costQuantum)) * costQuantum;
    return { parts, energy: 0 };
}

function turretDamage(state, type, level) {
    const def = CONFIG.buildings[type];
    const damage = def.upgrade === 'damage' ? facilityBaseValue(type, level) : def.weapon.damage;
    return damage * tuningMultiplier(state, 'attackTuning');
}

export function getFacilityLevelValue(state, type, level) {
    const def = Object.hasOwn(CONFIG.buildings, type) && CONFIG.buildings[type];
    const base = facilityBaseValue(type, level);
    switch (def?.upgrade) {
        case 'power':
            return base * tuningMultiplier(state, 'gridTuning');
        case 'slots':
        case 'capacity':
            return base;
        case 'repair':
            return base * tuningMultiplier(state, 'serviceTuning');
        case 'damage':
            return turretDamage(state, type, level);
        default:
            return null;
    }
}

export function getFacilityUpgradeGroups(state, type) {
    const levels = new Map();
    let constructing = 0;
    const def = Object.hasOwn(CONFIG.buildings, type) && CONFIG.buildings[type];
    if (!def?.upgrade) return { groups: [], constructing };
    for (const building of state.buildings) {
        if (building.type !== type) continue;
        if (building.progress < 1) {
            constructing++;
            continue;
        }
        const level = facilityLevel(building);
        levels.set(level, (levels.get(level) ?? 0) + 1);
    }
    return {
        groups: [...levels].sort(([a], [b]) => a - b).map(([level, count]) => ({ level, count })),
        constructing,
    };
}

// A batch is exactly one facility type and level, or one explicitly inspected facility.
// The command carries the displayed ID/level set. If anything changes, reject the
// entire transaction rather than silently adding or upgrading a subset of facilities.
export function getFacilityUpgradePlan(state, selection = {}) {
    const result = {
        count: 0,
        eligibleCount: 0,
        cost: { parts: 0, energy: 0 },
        requiredCost: { parts: 0, energy: 0 },
        targets: [],
        code: 'unavailable',
        selection: null,
    };
    if (state.status !== 'playing') return result;
    const { buildingType, level, buildingId, targets } = selection;
    const individual = Number.isSafeInteger(buildingId) && buildingType === undefined && level === undefined;
    const group = buildingId === undefined && Object.hasOwn(CONFIG.buildings, buildingType) &&
        Number.isInteger(level) && level >= 1;
    if (!individual && !group) return result;
    result.selection = individual ? { buildingId } : { buildingType, level };
    const candidates = state.buildings.filter((building) =>
        building.progress >= 1 && (individual
            ? building.id === buildingId
            : building.type === buildingType && facilityLevel(building) === level),
    ).sort((a, b) => a.id - b.id);
    if (!candidates.length) return result;
    const planned = [];
    let housingCount = 0;
    for (const building of candidates) {
        const rank = facilityLevel(building);
        const cost = facilityUpgradeCost(building.type, rank);
        if (!cost || !Number.isSafeInteger(building.invested.parts + cost.parts) ||
            !Number.isSafeInteger(building.invested.energy + cost.energy)) {
            result.code = 'limit';
            return result;
        }
        planned.push({ id: building.id, level: rank });
        result.requiredCost.parts += cost.parts;
        result.requiredCost.energy += cost.energy;
        if (CONFIG.buildings[building.type].upgrade === 'capacity') housingCount++;
    }
    result.eligibleCount = planned.length;
    if (targets !== undefined) {
        if (!Array.isArray(targets) || targets.length !== planned.length) {
            result.code = 'stale';
            return result;
        }
        const expected = new Map();
        for (const target of targets) {
            if (!target || !Number.isSafeInteger(target.id) || !Number.isInteger(target.level) ||
                expected.has(target.id)) {
                result.code = 'stale';
                return result;
            }
            expected.set(target.id, target.level);
        }
        if (planned.some((target) => expected.get(target.id) !== target.level)) {
            result.code = 'stale';
            return result;
        }
    }
    if (housingCount > Math.ceil((MAX_VILLAGE_UNITS - capacity(state)) / FACILITY_GROWTH.housingSlots)) {
        result.code = 'capacity';
        return result;
    }
    if (!costAvailable(state, result.requiredCost)) {
        result.code = 'short';
        return result;
    }
    result.count = planned.length;
    result.targets = planned;
    result.cost = { ...result.requiredCost };
    result.code = 'ready';
    return result;
}

function upgradeFacilities(state, command) {
    if (!Array.isArray(command.targets) || !command.targets.length) return;
    const plan = getFacilityUpgradePlan(state, command);
    if (!plan.count) {
        event(state, 'warning', '강화 조건이 변경되었습니다. 다시 확인하세요.');
        return;
    }
    spend(state, plan.cost);
    const byId = new Map(state.buildings.map((building) => [building.id, building]));
    for (const target of plan.targets) {
        const building = byId.get(target.id);
        const cost = facilityUpgradeCost(building.type, target.level);
        building.level = target.level + 1;
        building.invested.parts += cost.parts;
        building.invested.energy += cost.energy;
        const pos = getBuildingPosition(state.base, building);
        effect(state, 'ring', pos.x, pos.y, { radius: 30, durationMs: 650 });
    }
    event(state, 'build', `시설 ${plan.count}개 강화 · 부품 -${plan.cost.parts}`, {
        upgrade: true,
        count: plan.count,
        parts: plan.cost.parts,
    });
}

function researchGate(state, id, cost) {
    const def = CONFIG.techs[id];
    if (!Object.hasOwn(CONFIG.techs, id))
        return { ok: false, code: 'missing', reason: '없는 기술입니다.' };
    if (def.repeatable && (state.upgrades[id] ?? 0) >= 1e9)
        return { ok: false, code: 'limit', reason: '연구 등급의 수치 상한에 도달했습니다.' };
    if (!def.repeatable && state.research[id])
        return { ok: false, code: 'completed', reason: '연구 완료' };
    if (def.chipUnlock)
        return { ok: false, code: 'chip', reason: '적 처치 시 병종 칩을 발견하면 즉시 열립니다.' };
    if (def.unitTraining) {
        const progress = getUnitProgress(state, def.unitTraining);
        if (!progress.unlocked || progress.level <= progress.researchRank + 1)
            return {
                ok: false,
                code: 'unit-level',
                reason: '병종 Lv.' + (progress.researchRank + 2) + ' 필요',
            };
    }
    const missing = def.requires.filter((key) => !state.research[key]);
    if (missing.length)
        return {
            ok: false,
            code: 'prerequisite',
            reason: `먼저 ${missing.map((key) => CONFIG.techs[key].name).join(' · ')} 연구`,
        };
    if (def.building && !countBuilt(state, def.building))
        return {
            ok: false,
            code: 'building',
            reason: `${CONFIG.buildings[def.building].name}를 먼저 건설하세요.`,
        };
    if (rulesOf(state).regions && def.board != null && !state.clearedRegions.includes(def.board))
        return { ok: false, code: 'board', reason: `${getRegionStrongholdName(def.board) ?? CONFIG.boards[def.board].name}의 코어를 파괴하세요.` };
    if (!costAvailable(state, cost))
        return {
            ok: false,
            code: 'parts',
            reason: `연구에 부품 ${cost.parts}개가 필요합니다.`,
        };
    return { ok: true, code: 'ready', reason: '연구 가능' };
}
export function canResearch(state, id) {
    if (!Object.hasOwn(CONFIG.techs, id))
        return { ok: false, code: 'missing', reason: '없는 기술입니다.' };
    const def = CONFIG.techs[id],
        level = state.upgrades[id] ?? 0;
    const cost = def.repeatable ? { parts: def.cost.parts * (level + 1), energy: 0 } : def.cost;
    return {
        ...researchGate(state, id, cost),
        cost,
        level,
        nextEffect: def.unitTraining
            ? trainingDescription(def.unitTraining, level + 1)
            : def.repeatable
              ? def.bonusText
              : def.description,
    };
}
function normalizeRatios(state, input) {
    const allowed = unlockedTypes(state);
    const weights = PLAYER_TYPES.map((key) =>
        allowed.includes(key) && Number.isFinite(input?.[key])
            ? Math.max(0, Math.min(100, input[key]))
            : 0,
    );
    const total = weights.reduce((a, b) => a + b, 0);
    if (total <= 0) return false;
    const raw = weights.map((n) => (n / total) * 100);
    const out = raw.map(Math.floor);
    let remaining = 100 - out.reduce((a, b) => a + b, 0);
    const rank = raw
        .map((n, i) => ({ i, fraction: n - out[i] }))
        .sort((a, b) => b.fraction - a.fraction || a.i - b.i);
    for (const item of rank) if (remaining-- > 0) out[item.i]++;
    const minWorker = Math.ceil((workforceFloor(state) * 100) / capacity(state));
    if (out[0] < minWorker) {
        const need = minWorker - out[0];
        const combat = out[1] + out[2];
        out[1] -= Math.round((need * out[1]) / combat);
        out[2] = 100 - minWorker - out[1];
        out[0] = minWorker;
    }
    PLAYER_TYPES.forEach((key, i) => {
        state.ratios[key] = out[i];
    });
    return true;
}
function assignWorkerNode(state, worker, node = null) {
    if (worker.nodeId === (node?.id ?? null)) return;
    if (worker.nodeId != null) {
        const previous = state.nodes.find((item) => item.id === worker.nodeId);
        if (previous?.force > 1 && previous.carriers.includes(worker.id)) {
            // A cooperative job is reserved and released as one complete team.
            for (const member of state.units)
                if (member.nodeId === previous.id) member.nodeId = null;
            previous.carriers.length = 0;
        } else if (previous) previous.carriers = previous.carriers.filter((id) => id !== worker.id);
    }
    worker.nodeId = node?.id ?? null;
    if (node) node.carriers.push(worker.id);
}
function restoreWorkerAssignments(state) {
    const workers = new Map(
        state.units.filter((u) => u.type === 'worker' && u.hp > 0).map((u) => [u.id, u]),
    );
    const matched = new Set();
    for (const node of state.nodes) {
        let owner;
        node.carriers = node.carriers.filter((id) => {
            const worker = workers.get(id);
            if (!worker || worker.carry || worker.nodeId !== node.id || matched.has(id))
                return false;
            if (node.force > 1 && owner !== undefined && worker.villageId !== owner) return false;
            owner = worker.villageId;
            matched.add(id);
            return true;
        });
    }
    for (const unit of workers.values())
        if (unit.nodeId != null && !matched.has(unit.id)) assignWorkerNode(state, unit);
}
function dropWorkerCargo(state, unit) {
    if (unit.carry > 0) addNode(state, unit.x, unit.y, unit.carry);
    unit.carry = 0;
    assignWorkerNode(state, unit);
}
function setBaseDestination(base, target = null, route = null) {
    base.target = target;
    base.route = route;
    delete base.turnRecovery;
    base.turnBlockedMs = 0;
    if (!target) base.moving = false;
}
function portalRoute(state, portal) {
    const rt = runtime(state);
    const blockers = (isOpenCampaign(state) ? savedBoardVillages(boardRecord(state)) : state.villages)
         .filter((v) => v.id !== ownerId(state) && v.base.hp > 0 && boardAt(state, v.base.x) === portal.from &&
            !hullSeparation(state.base, v.base))
        .map(({ base }) => {
            const { x, y, halfWidth, halfHeight } = villageBounds(base);
            return { x: x - halfWidth, y: y - halfHeight, w: halfWidth * 2, h: halfHeight * 2 };
        });
    const axis = routeAxis(state.base, portal);
    const nav = blockers.length ? createVillageNavigation(rt, state.base, blockers, axis) : villageNavigation(rt, state.base, axis);
    for (const approach of portalPositions(portal, PORTAL.radius)) {
        if (boardAt(state, approach.x) !== portal.from || !nav.terrain.pointClear(approach.x, approach.y)) continue;
        const direct = nav.terrain.segmentClear(state.base.x, state.base.y, approach.x, approach.y);
        const route = direct ? null : villageRoute(nav, state.base, approach);
        if (direct || route) return { approach, route, nav, navSpec: { blockers, axis, base: { stage: state.base.stage, cols: state.base.cols, rows: state.base.rows } } };
    }
    return null;
}
function setPortalRoute(state, travel, plan) {
    travel.approach = plan.approach;
    travel.nav = plan.nav;
    travel.navSpec = plan.navSpec;
    travel.sample = { x: state.base.x, y: state.base.y };
    travel.retryAtMs = state.elapsedMs + PORTAL.retryMs;
    setBaseDestination(state.base, plan.approach, plan.route);
    state.order = { type: 'follow', ...plan.approach, targetId: null };
    state.recallRemaining = rulesOf(state).soloExpedition ? 0 : TIME.start(TIMING.recallDurationMs);
}
function requestPortal(state, to) {
    if (getCampaignBoard(state) === to) return;
    const current = PORTAL_TRAVEL.get(portalKey(state));
    // Repeated taps must not reset a route or its retry clock.
    if (current?.to === to) {
        if (current.held) {
            current.held = false;
            current.acknowledged = true;
        }
        return;
    }
    const portal = getWorldPortals(state).find((p) => p.to === to);
    if (!portal || portal.locked) {
        event(state, 'warning', '현재 기판에 연결된 포털을 선택하세요.');
        return;
    }
    const plan = portalRoute(state, portal);
    if (!plan) {
        event(state, 'warning', '포털 입구까지 이동할 수 있는 길이 없습니다.');
        return;
    }
    const travel = { ...portal, yielding: new Set(), waiting: false };
    PORTAL_TRAVEL.set(portalKey(state), travel);
    setPortalRoute(state, travel, plan);
    effect(state, 'command', portal.x, portal.y, { durationMs: 1000, side: 0, command: 'move' });
    event(state, 'command', CONFIG.boards[to].name + ' 포털로 이동합니다.', { command: 'move' });
}

function portalPositions(origin, maxRadius) {
    const points = [{ x: origin.x, y: origin.y }];
    for (let radius = 24; radius <= maxRadius; radius += 24)
        for (let index = 0; index < 16; index++) {
            const angle = index * Math.PI / 8;
            points.push({
                x: Math.round(origin.x + radius * Math.cos(angle)),
                y: Math.round(origin.y + radius * Math.sin(angle)),
            });
        }
    return points;
}

// 이동 전에 모든 목적 위치를 계산한다. 실패해도 플레이어의 상태는 바뀌지 않는다.
// Use a bounded local placement search around the entry, not a sort of millions of board cells.
function planLocalArrival(state, exit, army, movingBase = state.base, movingOwner = 0,
    landingClear = () => true, searchRadius = PORTAL.exitSearchRadius) {
    const rt = runtime(state), ec = boardRecord(state).ecology;
    const villages = savedBoardVillages(boardRecord(state)).filter(v => v.id !== movingOwner && v.base.hp > 0);
    const terrain = villageNavigation(rt, movingBase).terrain;
    const shape = villageShape(movingBase), radius = Math.hypot(shape.halfWidth, shape.halfHeight);
    const grid = createPlacementIndex(state.units.filter(u => u.villageId !== movingOwner), ec);
    const nearby = [];
    const reach = radius + actorRadiusLimit(state);
    const candidates = point => {
        grid.queryCircle(point.x, point.y, reach, nearby);
        return [...nearby,...sleepingNear(ec,point,reach)];
    };
    const base = portalPositions(exit, searchRadius).map(p => ({...movingBase,...p})).find(p =>
        landingClear(p) && terrain.poseClear(p) && villages.every(v=>!hullSeparation(v.base,p)) &&
        candidates(p).every(u=>u.hp<=0 || hullDistance(p,u)>=u.radius));
    if (!base) return null;
    if (!army.length) return {base:{x:base.x,y:base.y},positions:[]};
    const spacing = Math.max(24,2*army.reduce((r,u)=>Math.max(r,u.radius),0)+4);
    const points = [];
    const ringCount = Math.ceil(OPEN_WORLD.portalClearance/spacing);
    for (let ring=0; ring<=ringCount; ring++) {
        for (let y=-ring;y<=ring;y++) for (let x=-ring;x<=ring;x++) {
            if (Math.max(Math.abs(x),Math.abs(y))!==ring) continue;
            points.push({x:base.x+x*spacing,y:base.y+y*spacing});
        }
    }
    const positions=[];
    let i=0;
    for (const unit of army) {
        let placed;
        while(i<points.length) {
            const p=points[i++];
            if (!rt.field.pointClear(p.x,p.y,unit.radius) || hullDistance(base,p)<unit.radius ||
                villages.some(v=>hullDistance(v.base,p)<unit.radius) ||
                candidates(p).some(u=>u.hp>0&&DISTANCE(u,p)<u.radius+unit.radius)) continue;
            placed=p; break;
        }
        if(!placed) return null;
        positions.push(placed);
    }
    return {base:{x:base.x,y:base.y},positions};
}

function portalPlacement(state, portal, army) {
    if (isOpenCampaign(state)) {
        const base = state.base, id = ownerId(state);
        return withBoard(state,portal.to,()=>{
            if (portal.arrival !== 'distributed') return planLocalArrival(state,portal.exit,army,base,id);
            const villages = savedBoardVillages(boardRecord(state)).filter(v=>v.id!==id&&v.base.hp>0);
            const units = state.units.filter(u=>u.villageId!==id&&u.hp>0);
            const clear = point =>
                villages.every(v=>DISTANCE(v.base,point)>=PORTAL.landingVillageClearance) &&
                units.every(u=>DISTANCE(u,point)>=PORTAL.landingUnitClearance);
            const {x,y}=portal.exit;
            const r=PORTAL.landingOffset;
            const offsets = [[r,0],[0,r],[-r,0],[0,-r]];
            // Vary the first landing choice per village; every replica tries the same bounded order.
            const pick = statelessRandom(worldOf(state).seed ^ id,portal.to) % offsets.length;
            for(let i=0;i<offsets.length;i++){
                const [dx,dy]=offsets[(pick+i)%offsets.length];
                const plan=planLocalArrival(state,{x:x+dx,y:y+dy},army,base,id,clear);
                if(plan)return plan;
            }
            return null;
        });
    }
    const rt = runtime(state);
    const board = CONFIG.boards[portal.to];
    const enemies = state.units.filter((u) => !owned(state, u) && u.hp > 0 && boardAt(state, u.x) === portal.to);
    const villages = state.villages.filter((v) => v.id !== 0 && v.base.hp > 0 && boardAt(state, v.base.x) === portal.to);
    const terrain = villageNavigation(rt, state.base).terrain;
    const exits = portalPositions(portal.exit, PORTAL.exitSearchRadius);
    const base = exits.map((exit) => ({ ...state.base, ...exit })).find((point) =>
        boardAt(state, point.x) === portal.to &&
        terrain.poseClear(point) &&
        villages.every((v) => !hullSeparation(v.base, point)) &&
        enemies.every((u) => hullDistance(point, u) >= u.radius)
    );
    if (!base) return null;

    const spacing = Math.max(24, 2 * army.reduce((r, u) => Math.max(r, u.radius), 0) + 4);
    const candidates = [];
    for (let x = board.x + spacing; x <= board.x + board.w - spacing; x += spacing)
        for (let y = board.y + spacing; y <= board.y + board.h - spacing; y += spacing)
            candidates.push({ x, y, distance: (x - base.x) ** 2 + (y - base.y) ** 2 });
    candidates.sort((a, b) => a.distance - b.distance || a.x - b.x || a.y - b.y);
    const positions = [];
    let index = 0;
    for (const unit of army) {
        let placed = null;
        while (index < candidates.length) {
            const point = candidates[index++];
            if (!rt.field.pointClear(point.x, point.y, unit.radius) || hullDistance(base, point) < unit.radius) continue;
            if (villages.some((v) => hullDistance(v.base, point) < unit.radius)) continue;
            if (enemies.some((u) => DISTANCE(u, point) < u.radius + unit.radius)) continue;
            placed = { x: point.x, y: point.y };
            break;
        }
        if (!placed) return null;
        positions.push(placed);
    }
    return { base, positions };
}

function updatePortalTravel(state) {
    const portal = PORTAL_TRAVEL.get(portalKey(state));
    if (!portal) return;
    if (state.status !== 'playing' || getCampaignBoard(state) !== portal.from) {
        PORTAL_TRAVEL.delete(portalKey(state));
        return;
    }
    if (portal.held) return;
    if (!rulesOf(state).soloExpedition) state.recallRemaining = TIME.start(TIMING.recallDurationMs);
    if (DISTANCE(state.base, portal.approach) > PORTAL.arrivalRadius ||
        portal.nav.stage !== gridStage(state.base)) {
        if (state.elapsedMs < portal.retryAtMs && portal.nav.stage === gridStage(state.base)) return;
        const progressed = DISTANCE(state.base, portal.sample) > BASE_ARRIVAL_DISTANCE;
        portal.sample = { x: state.base.x, y: state.base.y };
        portal.retryAtMs = state.elapsedMs + PORTAL.retryMs;
        if (progressed && state.base.target && portal.nav.stage === gridStage(state.base)) return;
        const plan = portalRoute(state, portal);
        if (plan) {
            setPortalRoute(state, portal, plan);
            portal.waiting = false;
        } else {
            setBaseDestination(state.base);
            if (!portal.waiting) event(state, 'warning', '포털 길이 막혀 있습니다. 길이 열리면 이동을 재개합니다.');
            portal.waiting = true;
        }
        return;
    }
    setBaseDestination(state.base);
    if (state.elapsedMs < portal.retryAtMs && portal.waiting) return;
    if (state.units.some(u => owned(state,u) && (isAirborne(u) || (u.hp <= 0 && awaitingFuseBurst(u))))) return;
    if (worldOf(state).multiplayer?.region && !hasMultiplayerRegionAuthority(worldOf(state))) return;
    initializeOpenBoard(worldOf(state), portal.to);
    const army = state.units.filter((u) => owned(state, u) && u.hp > 0);
    const plan = portalPlacement(state, portal, army);
    if (!plan) {
        if (!portal.waiting) event(state, 'warning', '도착 포털 주변이 막혀 있습니다. 공간이 열리면 이동합니다.');
        portal.waiting = true;
        portal.retryAtMs = state.elapsedMs + PORTAL.retryMs;
        return;
    }
    PORTAL_TRAVEL.delete(portalKey(state));
    COMBAT_RADAR.delete(state);
    transferOpenPortal(state, portal.to, army, plan);
    event(state, 'portal', CONFIG.boards[portal.to].name + ' 도착', { board: portal.to });
}

function transferOpenPortal(state, to, army, plan) {
    const source = boardRecord(state), target = boardRecord(state,to);
    const player = source.villages.find(v=>v.id===ownerId(state));
    const world = worldOf(state);
    relocatePortalArmy(state,army,plan);
    const travelers = new Set(army);
    source.units = source.units.filter(u=>!travelers.has(u));
    source.villages = source.villages.filter(v=>v!==player);
    player.boardId=player.base.boardId=to;
    for (const unit of army) unit.boardId=to;
    target.villages.unshift(player);
    if (world.multiplayer) target.villages.sort((a,b) => a.id-b.id);
    target.units.push(...army);
    if (!world.multiplayer || world.multiplayer.players[0].villageId === player.id) world.openWorld.currentBoardId=to;
    withBoard(world, source.boardId, () => settleNeighborhood(world, (u) => assignWorkerNode(world, u), true));
    withBoard(world, to, () => {
        activateNeighborhood(world);
        settleNeighborhood(world, (u) => assignWorkerNode(world, u), true);
    });
}

function relocatePortalArmy(state, army, plan) {
    const travelers = new Set([ownerId(state), ...army.map((u) => u.id)]);
    for (let i = 0; i < army.length; i++) {
        const unit = army[i];
        if (unit.type === 'worker') assignWorkerNode(state, unit);
        Object.assign(unit, plan.positions[i], {
            homeX: plan.positions[i].x,
            homeY: plan.positions[i].y,
            targetId: null,
            action: 'return',
            hitMs: 0,
            attackMs: 0,
        });
        delete unit.special;
        delete unit.impact;
        unit.z = 0;
        delete unit.hitStopMs;
        delete unit.hitStopCooldownMs;
        delete unit.fuseQueued;
    }
    state.projectiles = state.projectiles.filter((p) => (rulesOf(state).multiplayer ? p.factionId !== state.factionId : p.side !== 0) && !travelers.has(p.targetId));
    if (isOpenCampaign(state)) {
        const ecology = boardRecord(state).ecology;
        ecology.dormantProjectiles = ecology.dormantProjectiles.filter((p) => (rulesOf(state).multiplayer ? p.factionId !== state.factionId : p.side !== 0) && !travelers.has(p.targetId));
    }
    Object.assign(state.base, { x: plan.base.x, y: plan.base.y, hitMs: 0 });
    setBaseDestination(state.base);
    state.order = { type: 'follow', x: state.base.x, y: state.base.y, targetId: null };
    state.recallRemaining = 0;
    if (!isOpenCampaign(state)) RUNTIMES.delete(state);
}

export function applyCommand(state, command) {
    if (!command || typeof command.type !== 'string') return;
    const world = worldOf(state),
        v = state.world ? state : primaryPlayer(state);
    world.revision++;
    if (rulesOf(state).expedition && (!state.world || (rulesOf(state).multiplayer && playerOwned(state)))) {
        if (command.type === 'portal') {
            if (state.status === 'playing') requestPortal(state, command.to);
            return;
        }
        if (command.type === 'rebuild') PORTAL_TRAVEL.delete(portalKey(state));
    }
    if (command.type === 'rebuild') {
        if (!state.world || (rulesOf(state).multiplayer && playerOwned(state))) rebuild(state);
        return;
    }
    if (state.status !== 'playing') return;
    if (command.type === 'discharge') {
        if (rulesOf(state).soloExpedition && !state.world) discharge(state);
        return;
    }
    if (command.type === 'merge') {
        if (command.rank === undefined) mergeBatch(v, command.unitType);
        else fuseRankBatch(v, command.unitType, command.rank, command.targets);
        return;
    }
    if (command.type === 'move' || command.type === 'attack') {
        const { x, y, warning } = commandDestination(state, command);
        if (warning) {
            event(state, 'warning', warning, command.type === 'move' ? {code:'move-target-blocked',diagnosticTick:worldOf(state).tick} : {});
            return;
        }
        if (rulesOf(state).expedition && (!state.world || (rulesOf(state).multiplayer && playerOwned(state)))) PORTAL_TRAVEL.delete(portalKey(state));
        if (command.type === 'move') {
            setBaseDestination(state.base, { x, y });
            state.order = { type: 'follow', x, y, targetId: null };
        } else {
            setBaseDestination(state.base);
            state.order = {
                type: 'attack',
                x,
                y,
                targetId: command.targetId ?? null,
            };
        }
        state.recallRemaining = 0;
        effect(state, 'command', x, y, {
            durationMs: 1000,
            side: 0,
            command: command.type,
        });
        event(
            state,
            'command',
            command.type === 'move' ? '마을이 이동합니다.' : '유닛이 공격합니다.',
            { command: command.type },
        );
    } else if (command.type === 'recall') {
        if (rulesOf(state).expedition && (!state.world || (rulesOf(state).multiplayer && playerOwned(state)))) PORTAL_TRAVEL.delete(portalKey(state));
        state.order = { type: 'follow', x: state.base.x, y: state.base.y, targetId: null };
        setBaseDestination(state.base);
        state.recallRemaining = TIME.start(TIMING.recallDurationMs);
        compactRallySlots(state);
        for (const unit of state.units)
            if (owned(state, unit)) {
                unit.targetId = null;
                unit.action = 'return';
                if (unit.type === 'worker') dropWorkerCargo(state, unit);
            }
        event(state, 'command', '모든 유닛이 마을로 돌아옵니다.', { command: 'recall' });
    } else if (command.type === 'budget' && rulesOf(state).soloExpedition && playerOwned(state)) {
        if (typeof command.repair === 'boolean') world.reserveRepair = command.repair;
        if (command.research === null) delete world.reserveResearch;
        else if (typeof command.research === 'string') {
            const check = canResearch(state, command.research);
            if (check.ok || check.code === 'parts') world.reserveResearch = command.research;
        }
    } else if (command.type === 'production') {
        state.productionPaused = Boolean(command.paused);
        event(
            state,
            'command',
            state.productionPaused ? '새 병력 생산을 잠시 멈춥니다.' : '자동 생산을 재개합니다.',
        );
    } else if (command.type === 'ratios') {
        if (!normalizeRatios(state, command.values))
            event(state, 'warning', '생산할 병종의 비율을 하나 이상 지정하세요.');
    } else if (command.type === 'build') {
        const preview = getBuildPreview(state, command.buildingType, command.col, command.row);
        if (!preview.ok) {
            event(state, 'warning', preview.reason);
            return;
        }
        spend(state, preview.cost);
        state.buildings.push(
            makeBuilding(state, command.buildingType, command.col, command.row, false),
        );
        event(state, 'build', `${CONFIG.buildings[command.buildingType].name} 건설 시작`);
    } else if (command.type === 'expand-village') {
        expandVillage(state, command.level);
    } else if (command.type === 'upgrade-facilities') {
        upgradeFacilities(state, command);
    } else if (command.type === 'demolish') {
        const preview = getDemolitionPreview(state, command.buildingId);
        if (!preview.ok) {
            event(state, 'warning', preview.reason);
            return;
        }
        const { refund, type } = preview;
        const id = command.buildingId;
        state.buildings = state.buildings.filter((building) => building.id !== id);
        // 제거된 포탑의 탄은 더 이상 저장 가능한 발사체가 아니다.
        world.projectiles = world.projectiles.filter((shot) => shot.buildingId !== id);
        const rt = RUNTIMES.get(boardRuntimeKey(world));
        rt?.turretTargets.delete(id);
        rt?.firedTurrets.delete(id);
        if (type === 'generator') state.energyCap = energyCapacity(powerSources(state));
        state.resources.parts += refund.parts;
        state.resources.energy = Math.min(state.energyCap, state.resources.energy + refund.energy);
        event(state, 'demolish', CONFIG.buildings[type].name + ' 철거 · 부품 +' + refund.parts, {
            buildingId: id,
            buildingType: type,
            refund,
        });
    } else if (command.type === 'research') {
        const result = canResearch(state, command.id);
        if (!result.ok) {
            event(state, 'warning', result.reason);
            return;
        }
        const tech = CONFIG.techs[command.id];
        spend(state, result.cost);
        if (tech.repeatable) state.upgrades[command.id] = (state.upgrades[command.id] ?? 0) + 1;
        else state.research[command.id] = true;
        if (playerOwned(state) && rulesOf(state).soloExpedition && world.reserveResearch === command.id)
            delete world.reserveResearch;
        if (tech.combatBonus?.hp || command.id === 'hullTuning') refreshUnitHp(state);
        if (command.id === 'expansion' || command.id === 'megacity') {
            const stage = command.id === 'expansion' ? 1 : 2;
            state.base.stage = stage;
            const extraHp = stage === 1 ? 1000 : 2000;
            state.base.maxHp += extraHp;
            state.base.hp += extraHp;
        }
        effect(state, 'ring', state.base.x, state.base.y, { radius: 150, durationMs: 1200 });
        event(state, 'research', `${tech.name} 연구 완료`, {
            researchId: command.id,
            level: tech.repeatable ? state.upgrades[command.id] : 1,
            tick: world.tick,
        });
    } else if (command.type === 'repair') {
        if (state.base.hp >= state.base.maxHp) {
            event(state, 'warning', '코어가 이미 튼튼합니다.');
            return;
        }
        const cost = CORE_REPAIR_COST;
        if (!costAvailable(state, cost)) {
            event(state, 'warning', '긴급 수리에는 부품 25 · 전류 10이 필요합니다.');
            return;
        }
        spend(state, cost, 'repair');
        state.base.hp = Math.min(state.base.maxHp, state.base.hp + 500);
        event(state, 'repair', '코어 체력 +500');
    }
}

function updateEconomy(state) {
    for (const building of state.buildings) {
        if (building.progress >= 1) continue;
        building.buildRemaining = TIME.advance(building.buildRemaining);
        building.progress =
            1 - TIME.remainingMs(building.buildRemaining) / CONFIG.buildings[building.type].buildMs;
        if (TIME.done(building.buildRemaining)) {
            building.progress = 1;
            event(state, 'build', `${CONFIG.buildings[building.type].name} 완성`);
            effect(state, 'ring', state.base.x, state.base.y, { radius: 120, durationMs: 700 });
        }
    }
    state.powerAcc = TIME.every(state.powerAcc, TIMING.powerIntervalMs, () => {
        const power = powerSources(state);
        state.energyCap = energyCapacity(power);
        const previous = state.resources.energy;
        state.resources.energy = Math.min(state.energyCap, previous + power.powerPerSecond);
        const credited = state.resources.energy - previous;
        if (credited > 0) {
            recordPower(state, 'generation', credited);
            effect(state, 'energy', state.base.x, state.base.y, {
                value: credited,
                durationMs: 1000,
            });
            event(state, 'energy', `전류 +${credited}`, {
                value: credited,
                x: state.base.x,
                y: state.base.y,
            });
        }
    });
    let population = populationOf(unitCounts(state));
    const cap = capacity(state);
    state.queue = state.queue.filter((queue) => {
        queue.time = TIME.advance(queue.time);
        queue.remainingMs = TIME.remainingMs(queue.time);
        if (!TIME.done(queue.time) || population >= cap) return true;
        const exit = birthPosition(state, queue.type);
        if (!exit) return true;
        const unit = addUnit(state, queue.type, 0, exit.x, exit.y);
        population++;
        state.stats.produced++;
        effect(state, 'produce', unit.x, unit.y, { side: 0, durationMs: 500 });
        event(state, 'produce', `${CONFIG.units[queue.type].name} 합류`, {
            x: unit.x,
            y: unit.y,
        });
        return false;
    });
    state.productionAcc = TIME.every(state.productionAcc, TIMING.productionCheckMs, () => reserveProduction(state));
    state.repairAcc = TIME.every(state.repairAcc, CONFIG.repair.intervalMs, () =>
        repairVillage(state),
    );
}

function needsLocalRepair(state, unit) {
    return (
        owned(state, unit) &&
        unit.hp > 0 &&
        unit.hp < unit.maxHp &&
        DISTANCE(unit, state.base) < CONFIG.repair.radius
    );
}

function requestedRepairHubs(state) {
    const hubs = sumBuiltLevels(state, 'repair');
    if (!hubs) return 0;
    const { hpPerHub } = CONFIG.repair;
    let missingHp = Math.max(0, state.base.maxHp - state.base.hp);
    for (const unit of state.units) {
        if (missingHp >= hubs * hpPerHub) break;
        if (needsLocalRepair(state, unit)) missingHp += unit.maxHp - unit.hp;
    }
    return Math.min(hubs, Math.ceil(missingHp / hpPerHub));
}

function repairVillage(state) {
    const { hpPerHub, energyPerHub } = CONFIG.repair;
    const hubs = Math.min(
        requestedRepairHubs(state),
        Math.floor(state.resources.energy / energyPerHub),
    );
    if (!hubs) return;
    spend(state, { parts: 0, energy: hubs * energyPerHub }, 'repair');
    let budget = hubs * hpPerHub * tuningMultiplier(state, 'serviceTuning');
    const coreRepair = Math.min(budget, state.base.maxHp - state.base.hp);
    state.base.hp += coreRepair;
    budget -= coreRepair;
    for (const unit of state.units) {
        if (!budget) break;
        if (!needsLocalRepair(state, unit)) continue;
        const healing = Math.min(budget, unit.maxHp - unit.hp);
        unit.hp += healing;
        budget -= healing;
    }
}

function productionTargets(state) {
    const cap = capacity(state);
    const types = unlockedTypes(state);
    const workerTarget = workforceTarget(state);
    const counts = unitCounts(state);
    const special = Object.keys(RECIPES).reduce((n, k) => n + counts[k], 0);
    const combatCap = Math.max(0, cap - workerTarget - special);
    const weights = types.map((type) => (type === 'worker' ? 0 : state.ratios[type] || 0));
    const total = weights.reduce((a, b) => a + b, 0);
    if (!total) return [{ type: 'worker', count: Math.max(0, cap - special), index: 0 }];
    const targets = types.map((type, i) => ({
        type,
        index: PLAYER_TYPES.indexOf(type),
        exact: type === 'worker' ? workerTarget : (combatCap * weights[i]) / total,
    }));
    for (const item of targets) item.count = Math.floor(item.exact);
    let left = combatCap + workerTarget - targets.reduce((n, item) => n + item.count, 0);
    const rank = [...targets].sort(
        (a, b) => b.exact - b.count - (a.exact - a.count) || a.index - b.index,
    );
    for (const item of rank) if (left-- > 0) item.count++;
    return targets;
}

function queuedCounts(state) {
    const counts = Object.fromEntries(RESIDENT_TYPES.map((type) => [type, 0]));
    for (const item of state.queue) counts[item.type]++;
    return counts;
}

function productionPlan(state, counts, queued, targets) {
    const factories = sumBuiltLevels(state, 'factory');
    const freeSlots = Math.max(0, factories - state.queue.length);
    const population = populationOf(counts);
    const openCapacity = Math.max(0, capacity(state) - population - state.queue.length);
    const offers = [];
    const staging = playerOwned(state) ? null : settlementStaging(state, counts, queued);
    const needs = targets
        .map((target) => {
            const priorityCount = staging?.targets[target.type] ?? 0;
            return {
                ...target,
                priorityCount,
                count: Math.max(target.count, priorityCount),
                assigned: counts[target.type] + queued[target.type],
            };
        })
        .filter((target) => target.count > target.assigned);
    // Keep one upcoming request visible even while every production slot is occupied.
    const stagingRoom = staging && (!PREPARING.has(state) || formationOf(state).army)
        ? Math.max(0, staging.goal - population - state.queue.length)
        : openCapacity;
    const maxOffers = Math.min(openCapacity, stagingRoom, Math.max(freeSlots, 1));
    for (let i = 0; i < maxOffers; i++) {
        needs.sort(
            (a, b) =>
                Number(b.assigned < b.priorityCount) - Number(a.assigned < a.priorityCount) ||
                a.assigned / a.count - b.assigned / b.count ||
                b.count - b.assigned - (a.count - a.assigned) ||
                a.index - b.index,
        );
        const next = needs[0];
        if (!next || next.assigned >= next.count) break;
        offers.push(next.type);
        next.assigned++;
    }
    return { factories, freeSlots, openCapacity, offers };
}

function productionDuration(state, type) {
    const { productionMs } = CONFIG.units[type];
    return state.research.industry ? productionMs / 2 : productionMs;
}

// Recover a missing workforce when there is capacity. Never create another unit at or above cap.
// The emergency request can bypass the pause and socket checks, not the population check.
function ensureWorker(state) {
    if (!rulesOf(state).workerRecovery || state.gate !== undefined || state.base.hp <= 0) return;
    if (populationOf(unitCounts(state)) + state.queue.length >= capacity(state)) return;
    if (state.queue.some((q) => q.type === 'worker')) return;
    if (state.units.some((u) => u.type === 'worker' && u.hp > 0 && owned(state, u))) return;
    const workerCost = CONFIG.units.worker.cost;
    const free = !costAvailable(state, workerCost) ||
        (rulesOf(state).soloExpedition && state.resources.parts - workerCost.parts < productionBudget(state).reserveParts);
    queueBasic(state, 'worker', free);
    event(
        state,
        'warning',
        free ? '일꾼이 없어 긴급 일꾼을 보냅니다.' : '일꾼이 없어 일꾼부터 생산합니다.',
    );
}
// New open-board starts reserve the next growth investment from automatic recruitment.
function starterProductionReserve(state, nextUnit) {
    const world = worldOf(state);
    const opening = rulesOf(world).startsOnFreshBoard(world);
    if (!playerOwned(state) || !opening || state.research.expansion) return 0;
    if (!state.buildings.some(b => b.type === 'rapidTurret')) return CONFIG.buildings.rapidTurret.cost.parts;
    if (!state.buildings.some(b => b.type === 'lab')) return CONFIG.buildings.lab.cost.parts;
    if (!state.research.ranged) return CONFIG.techs.ranged.cost.parts;
    if (state.units.some(u => owned(state, u) && u.type === 'ranged' && u.hp > 0))
        return CONFIG.techs.expansion.cost.parts;
    const housing = getRangedHousingStatus(state);
    if (rulesOf(world).soloExpedition && housing.code === 'ready') {
        if (housing.rangedQueued) return CONFIG.techs.expansion.cost.parts;
        // Keep enough for the first ranged recruit even when a slider is changed late.
        if (nextUnit !== 'ranged') return CONFIG.units.ranged.cost.parts;
    }
    if (housing.code === 'no-space') return villageExpansionCost(getVillageLevel(state.base)).parts;
    return housing.code === 'housing' ? housing.cost : 0;
}
const CORE_REPAIR_COST = Object.freeze({ parts: 25, energy: 10 });
// These floors constrain automatic orders only. Manual purchases remain the player's choice.
function productionBudget(state, nextUnit) {
    const opening = starterProductionReserve(state, nextUnit);
    if (!rulesOf(state).soloExpedition || !playerOwned(state)) return { reserveParts: opening };
    const world = worldOf(state);
    const id = world.reserveResearch;
    const check = id && canResearch(state, id);
    const research = check && (check.ok || check.code === 'parts') ? id : null;
    const repair = world.reserveRepair ?? Boolean(state.research.expansion);
    const repairParts = repair ? CORE_REPAIR_COST.parts : 0;
    const researchParts = research ? check.cost.parts : 0;
    return {
        reserveParts: Math.max(opening, researchParts) + repairParts,
        repair, repairCost: CORE_REPAIR_COST.parts, research, researchParts,
        linkSaving: LINK_SAVING,
    };
}
// Query the actual recruitment limit, including in-flight orders. Shared by guidance and savings.
export function getRangedHousingStatus(state) {
    const counts = unitCounts(state);
    const population = populationOf(counts);
    const reserved = state.queue.length;
    const rangedQueued = state.queue.some(q => q.type === 'ranged');
    const cap = capacity(state);
    const needed = population + reserved + Number(!rangedQueued);
    const nextCap = capacity(state, 1);
    const constructing = state.buildings.filter(b => b.type === 'housing' && b.progress < 1);
    const result = { population, reserved, cap, nextCap, rangedQueued, cost: CONFIG.buildings.housing.cost.parts };
    if (counts.ranged > 0 || needed <= cap) return { ...result, code: 'ready' };
    if (nextCap === cap) return { ...result, code: 'limit' };
    if (constructing.length) return { ...result, code: 'building', nextCap: capacity(state, constructing.length) };
    const { w, h } = CONFIG.buildings.housing;
    for (let row = 0; row + h <= state.base.rows; row++) {
        for (let col = 0; col + w <= state.base.cols; col++) {
            const check = getBuildPreview(state, 'housing', col, row);
            if (check.ok || check.code === 'parts') return { ...result, code: 'housing' };
        }
    }
    return { ...result, code: 'no-space' };
}
function reserveProduction(state) {
    ensureWorker(state);
    if (state.productionPaused || state.queue.length >= sumBuiltLevels(state, 'factory')) return;
    const { offers } = productionPlan(
        state,
        unitCounts(state),
        queuedCounts(state),
        productionTargets(state),
    );
    for (const type of offers) {
        const def = CONFIG.units[type];
        if (!costAvailable(state, def.cost) || state.resources.parts - def.cost.parts < productionBudget(state, type).reserveParts) break;
        queueBasic(state, type);
    }
}

const HOSTILE_MASKS = FACTIONS.map((faction) =>
    faction.hostiles.reduce((mask, id) => mask | (1 << id), 0),
);
function queryHostileUnits(rt, source, x, y, radius) {
    const groups = rt.unitFactions & HOSTILE_MASKS[source.factionId ?? source.side ?? 0];
    if (!groups) {
        rt.nearby.length = 0;
        return;
    }
    // A single live opposing faction is common; the SDK can skip every friendly bucket.
    const group = (groups & (groups - 1)) === 0 ? 31 - Math.clz32(groups) : -1;
    rt.spatial.queryCircle(x, y, radius, rt.nearby, group);
}
function buildSpatial(state, rt) {
    rt.hasVanguard = false;
    const advancing = rulesOf(state).soloExpedition && state.order.type === 'attack';
    rt.spatial.clear();
    rt.idMap.clear();
    rt.live.length = 0;
    rt.liveIndices.length = 0;
    rt.bossUnits.length = 0;
    rt.deadImpacts.length = 0;
    rt.playerCombat.length = 0;
    rt.unitFactions = 0;
    rt.bodyFactions = 0;
    rt.woundedFactions = 0;
    for (const v of state.villages) {
        rt.idMap.set(v.id, v.base);
        rt.bodyFactions |= 1 << v.factionId;
    }
    for (const guards of rt.campGuards.values()) guards.length = 0;
    for (let i = 0; i < state.units.length; i++) {
        const unit = state.units[i];
        if (unit.hp <= 0) {
            if (isAirborne(unit) || (awaitingFuseBurst(unit) && unit.impact)) rt.deadImpacts.push(unit);
            continue;
        }
        const factionBit = 1 << unit.factionId;
        rt.unitFactions |= factionBit;
        if (unit.hp < unit.maxHp) rt.woundedFactions |= factionBit;
        rt.spatial.insert(i, unit.x, unit.y, unit.factionId);
        rt.idMap.set(unit.id, unit);
        rt.live.push(unit);
        rt.liveIndices.push(i);
        if (unit.boss) rt.bossUnits.push(unit);
        if (unit.villageId != null && CONFIG.units[unit.type].damage > 0) {
            rt.playerCombat.push(unit);
            if (advancing && owned(state, unit) && !guardSlot(unit)) rt.hasVanguard = true;
        }
        if (unit.campId) {
            rt.campGuards.get(unit.campId).push(unit);
        }
    }
    rt.bodyFactions |= rt.unitFactions;
}
function nearestEnemy(state, rt, unit, radius, camp, leash = camp?.leashRadius) {
    queryHostileUnits(rt, unit, unit.x, unit.y, radius);
    let target = null;
    let best = radius * radius;
    for (const index of rt.nearby) {
        const other = state.units[index];
        if (!hostile(unit, other) || other.hp <= 0 || (camp && DISTANCE(other, camp) > leash))
            continue;
        const dx = other.x - unit.x;
        const dy = other.y - unit.y;
        const distance = dx * dx + dy * dy;
        if (distance < best || (distance === best && target && other.id < target.id)) {
            best = distance;
            target = other;
        }
    }
    return target;
}

function distanceToAttackSegment(target, x, y, tx, ty) {
    return target.isCore
        ? hullSegmentDistance(target, x, y, tx, ty)
        : pointSegmentDistance(target.x, target.y, x, y, tx, ty) - target.radius;
}
function canStrike(rt, unit, target, reach) {
    const point = target.isCore ? hullExterior(target, unit) : target;
    return (
        (target.isCore ? hullDistance(target, unit) : DISTANCE(unit, target)) <= reach &&
        rt.field.segmentClear(unit.x, unit.y, point.x, point.y, 0, null, true, 0)
    );
}

function guardSlot(unit) {
    return unit.formationSlot % ESCORT.reserveEvery === 0;
}

function pulseRadius(base) {
    return base.radius + ESCORT.guard;
}

export function getCombatAlert(state) {
    if (!rulesOf(state).soloExpedition) return null;
    const radar = COMBAT_RADAR.get(worldOf(state));
    const travel = portalFor(state);
    if (!radar && !travel?.held) return null;
    return {
        ...(radar ?? { count: 0, nearby: 0, danger: false }),
        held: Boolean(travel?.held),
        to: travel?.to,
        cooldownMs: Math.max(0, (state.pulseReadyMs ?? 0) - state.elapsedMs),
        energy: ESCORT.pulse.energy,
        salvage: ESCORT.pulse.salvage,
    };
}

function scanEscort(state, rt) {
    const base = state.base;
    const travel = portalFor(state);
    const radius = base.radius + ESCORT.scan;
    const close = pulseRadius(base);
    let nearest = null, distance = Infinity, nearby = 0, count = 0, power = 0;
    queryHostileUnits(rt, base, base.x, base.y, radius);
    for (const index of rt.nearby) {
        const unit = state.units[index];
        if (unit.hp <= 0 || !hostile(base, unit)) continue;
        const gap = DISTANCE(base, unit);
        if (gap > radius || !campaignVisible(state, unit)) continue;
        if (gap < distance) {
            nearest = unit;
            distance = gap;
        }
        if (gap <= close) nearby++;
        count++;
        power += fighterPower(CONFIG.units[unit.type], unit.maxHp, unitDamageMultiplier(state, unit));
    }
    if (!nearest) {
        COMBAT_RADAR.delete(state);
        return;
    }
    let defense = 0;
    for (const unit of rt.playerCombat) {
        if (owned(state, unit) && DISTANCE(base, unit) <= radius)
            defense += fighterPower(CONFIG.units[unit.type], unit.maxHp, unitDamageMultiplier(state, unit));
    }
    for (const building of state.buildings)
        if (building.progress >= 1 && CONFIG.buildings[building.type].weapon)
            defense += facilityLevel(building) * GROWTH_WEIGHTS.facility[building.type];
    const danger = power >= Math.max(ESCORT.dangerFloor, defense);
    COMBAT_RADAR.set(state, { x: nearest.x, y: nearest.y, count, nearby, danger });
    // Holding suspends the existing path, not the battle. A second press commits
    // to that route, even if this particular group hasn't dispersed yet.
    if (danger && travel && !travel.acknowledged && !travel.waiting) travel.held = true;
    // Rally can pull soldiers away from a fight, but it must never suppress
    // the entire garrison while enemies are already in contact with the hull.
    if (nearby && !TIME.done(state.recallRemaining)) state.recallRemaining = 0;
}

function discharge(state) {
    const { base } = state;
    const pulse = ESCORT.pulse;
    if (state.pulseReadyMs > state.elapsedMs || !costAvailable(state, pulse)) return;
    const radius = pulseRadius(base);
    let hits = 0;
    // A command runs before the tick's spatial rebuild. Never reuse stale indices.
    for (const unit of state.units) {
        if (unit.hp <= 0 || !hostile(base, unit) || DISTANCE(base, unit) > radius) continue;
        // No HP damage or cast cancellation. Use the existing mass/altitude solver.
        applyStrikeImpact(unit, CONFIG.impact.referenceDamage, base, { kind: 'burst' });
        hits++;
    }
    if (!hits) return;
    spend(state, pulse, 'turret');
    state.pulseReadyMs = state.elapsedMs + pulse.cooldownMs;
    let recovered = 0;
    for (const node of state.nodes) {
        if (node.deposit !== undefined || node.force !== 1 || node.carriers.length ||
            !hasSalvage(node) || DISTANCE(base, node) > radius) continue;
        const taken = Math.min(node.parts, pulse.salvage - recovered);
        node.parts -= taken;
        recovered += taken;
        if (recovered >= pulse.salvage) break;
    }
    if (recovered) depositParts(state, recovered, false);
    effect(state, 'discharge', base.x, base.y, { durationMs: pulse.durationMs, side: 0, radius });
}

function playerTarget(state, rt, unit) {
    const scanRadius = 260;
    const reach = unitRange(state, unit) + 2;
    const explicit = state.order.type === 'attack' ? state.order.targetId : null;
    const { x, y, radius } = unit;
    const units = state.units;
    const hostiles = HOSTILE_MASKS[unit.factionId ?? unit.side ?? 0];
    queryHostileUnits(rt, unit, x, y, scanRadius);
    let target = null;
    let best = Infinity;
    for (const index of rt.nearby) {
        const candidate = units[index];
        if (candidate.hp <= 0 || !(hostiles & (1 << (candidate.factionId ?? candidate.side ?? 0)))) continue;
        const dx = x - candidate.x;
        const dy = y - candidate.y;
        const lowerDistance = Math.max(Math.abs(dx), Math.abs(dy));
        if (lowerDistance > scanRadius) continue;
        const preference = candidate.id === explicit ? scanRadius : 0;
        // The largest axis delta is a lower bound on distance and therefore on this score.
        const lowerGap = lowerDistance - radius - candidate.radius;
        const lowerScore = (lowerGap <= reach ? 0 : scanRadius * 2) + (lowerGap - preference);
        if (lowerScore > best) continue;
        const distance = Math.hypot(dx, dy);
        if (distance > scanRadius) continue;
        const gap = distance - radius - candidate.radius;
        const grade = gap <= reach ? 0 : 1;
        const offset = gap - preference;
        const directScore = grade * scanRadius * 2 + offset;
        if (directScore > best || (directScore === best && candidate.id >= target.id)) continue;
        const pathClear = rt.field.segmentClear(
            unit.x,
            unit.y,
            candidate.x,
            candidate.y,
            0,
            null,
            true,
            0,
        );
        const score = pathClear ? directScore : scanRadius * 4 + offset;
        if (score < best || (score === best && candidate.id < target.id)) {
            target = candidate;
            best = score;
        }
    }
    for (const v of state.villages) {
        const core = v.base;
        if (core.hp <= 0 || !hostile(unit, core)) continue;
        const distance = hullDistance(core, unit);
        const score = distance - unit.radius - (explicit === v.id ? scanRadius : 0);
        if (distance <= scanRadius && score < best && canStrike(rt, unit, core, scanRadius)) {
            target = core;
            best = score;
        }
    }
    return target;
}

// Combat awareness is authoritative and shared by a patrol or village, not a runtime cache.
// Projectiles retain their actual shooter so a distant hit doesn't look like a nearby attacker.
function responseKey(state, unit) {
    if (unit.spawnOrigin) return 'spawn:' + unit.spawnOrigin.groupId;
    if (unit.villageId == null)
        return unit.campId ? 'camp:' + unit.campId : 'loose:' + (unit.board ?? boardAt(state, unit.homeX));
    const village = villageOf(state, unit);
    return playerOwned(village) ? null : 'village:' + village.id;
}
function sameCombatBoard(state, a, b) {
    if (!rulesOf(state).expedition) return true;
    if (isOpenCampaign(state))
        return a.x >= 0 && a.x < OPEN_WORLD.boardSize && b.x >= 0 && b.x < OPEN_WORLD.boardSize;
    return boardAt(state, a.x) >= 0 && boardAt(state, a.x) === boardAt(state, b.x);
}
function combatAnchor(state, unit) {
    if (unit.villageId != null) return villageOf(state, unit).base;
    return CONFIG.camps[unit.campId] ?? { x: unit.homeX, y: unit.homeY };
}
function responseLeash(post) {
    const maxMountReach = Math.hypot(9 * VILLAGE_CELL.width, 5 * VILLAGE_CELL.height) / 2;
    return MAX_TURRET_RANGE + maxMountReach + (CAMP_POST_REACH.get(post) ?? 0) + COMBAT_AI.pursuitMargin;
}
function recordCombatAlert(state, target, source) {
    const world = worldOf(state);
    if (!source || !hostile(target, source)) return;
    const key = responseKey(world, target);
    if (key == null) return;
    let sourceId = source.sourceId ?? ((source.isCore || Object.hasOwn(CONFIG.units, source.type)) ? source.id : null);
    if (sourceId == null && source.buildingId != null)
        sourceId = world.villages.find((v) => v.buildings.some((b) => b.id === source.buildingId))?.id ?? null;
    const attacker = sourceId == null ? null : RUNTIMES.get(boardRuntimeKey(world))?.idMap.get(sourceId);
    const point = attacker ?? {
        x: source.originX ?? source.x,
        y: source.originY ?? source.y,
    };
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !sameCombatBoard(world, target, point)) return;
    (world.combatAlerts ??= {})[key] = {
        ...(world.multiplayer && {regionZone:target.regionZone ?? (target.isCore ? state.villages.find(v=>v.id===target.villageId)?.regionZone : undefined) ?? (target.spawnOrigin ? target.spawnOrigin.boardId*ZONES_PER_BOARD+target.spawnOrigin.zoneId : regionZone(processingBoardId(state),target.x,target.y))}),
        sourceId, factionId: source.factionId ?? source.side ?? 0,
        x: point.x, y: point.y, expiresMs: world.elapsedMs + COMBAT_AI.responseMs,
    };
}
function combatResponse(state, rt, unit) {
    const world = worldOf(state);
    const key = responseKey(world, unit);
    const alert = key == null ? null : world.combatAlerts?.[key];
    if (!alert || alert.expiresMs <= world.elapsedMs) return null;
    const target = alert.sourceId == null ? null : rt.idMap.get(alert.sourceId);
    // A dead or departed shooter is not an excuse to pursue across the world.
    if (alert.sourceId != null && (!target || target.hp <= 0 || !hostile(unit, target))) return null;
    const point = target ?? alert;
    const post = combatAnchor(world, unit);
    const leash = Math.max(post.leashRadius ?? COMBAT_AI.looseLeash, responseLeash(post));
    if (unit.spawnOrigin) {
        if (!withinOrigin(boardDefinition(world),unit,point) || !withinOrigin(boardDefinition(world),unit,unit)) return null;
    } else if (!sameCombatBoard(world, unit, point) || DISTANCE(post, point) > leash || DISTANCE(post, unit) > leash) return null;
    return { target, point, leash };
}
function withinCombatArea(state, unit, point, response = null) {
    if (!sameCombatBoard(worldOf(state), unit, point)) return false;
    if (unit.villageId != null) return true;
    if (unit.spawnOrigin) return withinOrigin(boardDefinition(state),unit,point) && withinOrigin(boardDefinition(state),unit,unit);
    const post = combatAnchor(worldOf(state), unit);
    const leash = response?.leash ?? post.leashRadius ?? COMBAT_AI.looseLeash;
    return DISTANCE(post, point) <= leash && DISTANCE(post, unit) <= leash;
}
function campAlert(state, rt, campId, camp) {
    const guards = rt.campGuards.get(campId);
    if (!guards.length) return null;
    const guard = guards[0];
    const alerted = guards.some((unit) => unit.targetId != null);
    const radius = alerted ? camp.leashRadius : camp.aggroRadius;
    queryHostileUnits(rt, guard, camp.x, camp.y, camp.leashRadius);
    let target = null;
    let best = Infinity;
    const consider = (candidate) => {
        if (candidate.hp <= 0 || !hostile(guard, candidate) || !sameCombatBoard(state, guard, candidate)) return;
        const distance = DISTANCE(candidate, camp);
        if (distance > camp.leashRadius || distance > best) return;
        if (distance > radius && !guards.some((u) => Math.hypot(u.homeX - candidate.x, u.homeY - candidate.y) <= camp.guardScanRadius)) return;
        if (distance < best || !target || candidate.id < target.id) {
            target = candidate;
            best = distance;
        }
    };
    for (const index of rt.nearby) consider(state.units[index]);
    for (const village of state.villages) consider(village.base);
    return target;
}
function opponentTarget(state, rt, unit, response, groupTarget) {
    const def = CONFIG.units[unit.type];
    const reach = Math.max(unitRange(state, unit), def.special?.range ?? 0);
    const scan = Math.max(COMBAT_AI.scanRadius, reach + MAX_ACTOR_RADIUS);
    let chosen = null;
    let best = Infinity;
    const consider = (target, remote = false) => {
        if (!target || target.hp <= 0 || !hostile(unit, target)) return;
        const distance = target.isCore ? hullDistance(target, unit) : DISTANCE(target, unit);
        if (!remote && distance > scan) return;
        const inRange = distance <= reach + unit.radius + (target.isCore ? 0 : target.radius);
        const directScore =
            distance + (inRange ? 0 : scan) + (target.isCore ? scan * 0.25 : 0) -
            (target.id === unit.targetId ? COMBAT_AI.targetStickiness : 0);
        // A blocked line only increases the score. Skip geometry if even a clear line loses.
        if (directScore > best || (directScore === best && chosen && target.id >= chosen.id) ||
            !withinCombatArea(state, unit, target, response)) return;
        const line = canStrike(rt, unit, target, Infinity);
        // Prefer an enemy that can actually be engaged, then a nearby unit rather than a distant core.
        const score = distance + (line ? 0 : scan * 2) + (inRange ? 0 : scan) +
            (target.isCore ? scan * 0.25 : 0) - (target.id === unit.targetId ? COMBAT_AI.targetStickiness : 0);
        if (score < best || (score === best && target.id < chosen.id)) {
            chosen = target;
            best = score;
        }
    };
    const { x, y, radius, targetId } = unit;
    const units = state.units;
    const hostiles = HOSTILE_MASKS[unit.factionId ?? unit.side ?? 0];
    queryHostileUnits(rt, unit, x, y, scan);
    for (const index of rt.nearby) {
        const target = units[index];
        if (target.hp <= 0 || !(hostiles & (1 << (target.factionId ?? target.side ?? 0)))) continue;
        const dx = target.x - x;
        const dy = target.y - y;
        const lowerDistance = Math.max(Math.abs(dx), Math.abs(dy));
        if (lowerDistance > scan) continue;
        const targetReach = reach + radius + target.radius;
        const preference = target.id === targetId ? COMBAT_AI.targetStickiness : 0;
        const lowerScore = lowerDistance + (lowerDistance <= targetReach ? 0 : scan) - preference;
        if (lowerScore > best) continue;
        const distance = Math.hypot(dx, dy);
        if (distance > scan) continue;
        const rangePenalty = distance <= targetReach ? 0 : scan;
        const directScore = distance + rangePenalty - preference;
        if (directScore > best || (directScore === best && chosen && target.id >= chosen.id) ||
            !withinCombatArea(state, unit, target, response)) continue;
        const visible = rt.field.segmentClear(x, y, target.x, target.y, 0, null, true, 0);
        const score = visible ? directScore : distance + scan * 2 + rangePenalty - preference;
        if (score < best || (score === best && target.id < chosen.id)) {
            chosen = target;
            best = score;
        }
    }
    for (const village of state.villages) consider(village.base);
    if (!chosen || best >= scan * 2) consider(response?.target, true);
    if (!chosen) consider(groupTarget, true);
    return chosen;
}

function sameFieldGroup(unit, target) {
    const origin = unit.spawnOrigin;
    const counterpart = target.spawnOrigin;
    return origin && counterpart && origin.boardId === counterpart.boardId &&
        origin.groupId === counterpart.groupId && origin.generation === counterpart.generation;
}

function repairTarget(state, rt, unit, village) {
    const core = village?.base;
    let target = core && core.hp > 0 && core.hp < core.maxHp && DISTANCE(core, unit) < 350 ? core : null;
    if (!(rt.woundedFactions & (1 << unit.factionId))) return target;
    rt.spatial.queryCircle(unit.x, unit.y, 350, rt.nearby, unit.factionId);
    for (const index of rt.nearby) {
        const t = state.units[index];
        if (t === unit || t.hp <= 0 || t.hp >= t.maxHp || DISTANCE(t, unit) >= 350 ||
            (!village && !sameFieldGroup(unit, t))) continue;
        const health = t.hp / t.maxHp,
            best = target ? target.hp / target.maxHp : Infinity;
        if (health < best || (health === best && t.id < target.id)) target = t;
    }
    return target;
}
function think(state, rt) {
    if (rulesOf(state).soloExpedition) scanEscort(state, rt);
    for (const [key, alert] of Object.entries(state.combatAlerts ?? {}))
        if (alert.expiresMs <= state.elapsedMs) delete state.combatAlerts[key];
    for (const [id, camp] of CAMPS) rt.campAlerts.set(id, campAlert(state, rt, id, camp));
    for (const unit of state.units) {
        if (unit.hp <= 0 || unit.type === 'worker') continue;
        const village = villageOf(state, unit);
        if (unit.villageId != null && !TIME.done(village.recallRemaining)) {
            unit.targetId = null;
        } else if (unit.type === 'repair' && (unit.villageId != null || unit.boss)) {
            unit.targetId = repairTarget(state, rt, unit, unit.villageId == null ? null : village)?.id ?? null;
        } else if (unit.villageId != null && playerOwned(village)) {
            unit.targetId = playerTarget(village, rt, unit)?.id ?? null;
        } else {
            const response = combatResponse(state, rt, unit);
            const groupTarget = rt.campAlerts.get(unit.campId);
            // Preserve the authored idle patrol aggro radius; a hit explicitly overrides it.
            unit.targetId = unit.campId && !response && !groupTarget
                ? null
                : opponentTarget(village, rt, unit, response, groupTarget)?.id ?? null;
        }
    }
    for (const v of state.villages) assignWorkers(v, rt);
}
function workerLoad(state) {
    return Math.round(
        (state.research.logistics ? 20 : 10) *
            tuningMultiplier(state, 'serviceTuning') *
            chipMultiplier(state, 'worker') * unitLevelPower(recruitUnitLevel(state)) *
            trainingBonus('worker', unitTrainingRank(state, 'worker')).service,
    );
}
function pickupPosition(state, rt, node, radius) {
    // Both the approach and the contact solver must allow the worker's body at pickup.
    let point = node;
    for (const v of state.villages) {
        const clearance = radius + 1 / FP;
        const distance = hullDistance(v.base, point);
        if (distance >= clearance) continue;
        if (clearance - distance >= SALVAGE.pickupRadius) return null;
        point = hullExterior(v.base, point, clearance);
    }
    if (DISTANCE(point, node) >= SALVAGE.pickupRadius) return null;
    if (rt.field.pointClear(point.x, point.y, radius)) return point;
    const acceptable = (x, y) =>
        rt.field.pointClear(x, y, radius) &&
        DISTANCE({ x, y }, node) < SALVAGE.pickupRadius &&
        state.villages.every((v) => hullDistance(v.base, { x, y }) >= radius);
    return nearbyPosition(rt, point.x, point.y, radius, SALVAGE.pickupRadius, acceptable)
        ? { x: rt.motion.x, y: rt.motion.y }
        : null;
}
function approachAroundVillages(state, rt, unit, goal) {
    const clear = (x, y, tx, ty) => rt.field.segmentClear(x, y, tx, ty, unit.radius, null, true, 0);
    for (const { base, halfWidth, halfHeight } of rt.movementHulls) {
        // A disjoint swept AABB cannot intersect the rounded hull.
        if (
            Math.min(unit.x, goal.x) > base.x + halfWidth + unit.radius ||
            Math.max(unit.x, goal.x) < base.x - halfWidth - unit.radius ||
            Math.min(unit.y, goal.y) > base.y + halfHeight + unit.radius ||
            Math.max(unit.y, goal.y) < base.y - halfHeight - unit.radius
        ) continue;
        if (goal === base || hullDistance(base, goal) < unit.radius) continue;
        const next = hullDetour(base, unit, goal, unit.radius, clear);
        if (next !== goal) return next;
    }
    return goal;
}
function crewPosition(node, index) {
    const angle = (index / node.force) * Math.PI * 2;
    return {
        x: node.x + Math.cos(angle) * SALVAGE.crewSpacing,
        y: node.y + Math.sin(angle) * SALVAGE.crewSpacing,
        anchor: node,
    };
}
function siteAccess(state, rt, node, base = state.base) {
    if (
        !hasSalvage(node) ||
        boardAt(state, node.x) > state.unlockedBoard ||
        (rulesOf(state).expedition && boardAt(state, node.x) !== boardAt(state, state.base.x)) ||
        DISTANCE(node, base) > SALVAGE.villageRadius ||
        nearestEnemy(
            state,
            rt,
            { x: node.x, y: node.y, factionId: state.factionId },
            SALVAGE.siteDangerRadius,
        )
    )
        return null;
    if (node.force === 1) return pickupPosition(state, rt, node, CONFIG.units.worker.radius);
    if (!rt.field.pointClear(node.x, node.y, CARGO_RADIUS)) return null;
    if (!canReach(rt, { x: node.x, y: node.y, radius: CARGO_RADIUS }, state.base)) return null;
    // A crew can only assemble where its members can physically reach the load.
    for (const v of state.villages)
        if (hullDistance(v.base, node) + SALVAGE.crewReach <= CONFIG.units.worker.radius)
            return null;
    return node;
}

export function getSalvageApproach(state, node) {
    if (node.force !== 1) return null;
    const rt = runtime(state);
    const pickup = siteAccess(state, rt, node);
    if (pickup && state.units.some((unit) =>
        owned(state, unit) && unit.type === 'worker' && unit.hp > 0 &&
        DISTANCE(unit, node) < SALVAGE.searchRadius && canReach(rt, unit, pickup),
    )) return { node, point: null };

    // Leave room for the deck while keeping the workers well inside their search radius.
    const radius = Math.min(SALVAGE.villageRadius, SALVAGE.searchRadius) / 2;
    const heading = Math.atan2(state.base.y - node.y, state.base.x - node.x);
    const point = commandDestination(state, {
        type: 'move',
        x: node.x + radius * Math.cos(heading),
        y: node.y + radius * Math.sin(heading),
    });
    return !point.warning && siteAccess(state, rt, node, point) ? { node, point } : null;
}

function assignWorkers(state, rt) {
    const workers = state.units.filter(
        (unit) => owned(state, unit) && unit.type === 'worker' && unit.hp > 0,
    );
    if (!workers.length || !TIME.done(state.recallRemaining)) return;
    const sites = new Map();
    for (const node of state.nodes) {
        const point = siteAccess(state, rt, node);
        if (point) sites.set(node.id, { node, point });
    }
    const ready = workers.filter((unit) => {
        const available =
            !unit.carry &&
            !nearestEnemy(state, rt, unit, SALVAGE.dangerRadius);
        if (unit.nodeId != null) {
            const site = sites.get(unit.nodeId);
            if (!available || !site || !canReach(rt, unit, site.point))
                assignWorkerNode(state, unit);
        }
        return available;
    });
    // An incomplete crew (lost member, interrupted job, or old save) releases its claim.
    // A new crew claims the entire load together, including when two loads compete.
    for (const { node } of sites.values()) {
        if (node.force === 1 || !node.carriers.length || node.carriers.length === node.force)
            continue;
        for (const worker of ready) if (worker.nodeId === node.id) assignWorkerNode(state, worker);
    }
    const load = workerLoad(state);
    for (const worker of ready) {
        if (worker.nodeId != null) continue;
        let best = SALVAGE.searchRadius;
        let choice;
        for (const { node, point } of sites.values()) {
            const distance = DISTANCE(worker, node);
            if (distance >= best) continue;
            if (
                node.force === 1
                    ? node.carriers.length >= Math.ceil(node.parts / load)
                    : node.carriers.length > 0
            )
                continue;
            if (!canReach(rt, worker, point)) continue;
            const crew = [worker];
            if (node.force > 1) {
                for (const other of ready) {
                    if (
                        other === worker ||
                        other.nodeId != null ||
                        DISTANCE(other, node) >= SALVAGE.searchRadius
                    )
                        continue;
                    if (canReach(rt, other, point)) crew.push(other);
                    if (crew.length === node.force) break;
                }
                if (crew.length < node.force) continue;
            }
            best = distance;
            choice = { node, crew };
        }
        if (choice) for (const member of choice.crew) assignWorkerNode(state, member, choice.node);
    }
}
function depositParts(state, amount, cooperative) {
    state.resources.parts += amount;
    state.stats.partsCollected += amount;
    const { x, y } = state.base;
    event(state, 'deposit', (cooperative ? '협동 운반 완료! ' : '') + '부품 +' + amount, {
        value: amount,
        x,
        y,
    });
    effect(state, 'deposit', x, y, { value: amount, durationMs: cooperative ? 1500 : 1000 });
}
function workerGoal(state, rt, unit) {
    if (!TIME.done(state.recallRemaining)) {
        unit.action = 'return';
        return formationGoal(state, rt, unit);
    }
    if (nearestEnemy(state, rt, unit, SALVAGE.dangerRadius)) {
        assignWorkerNode(state, unit);
        unit.action = 'return';
        return state.base;
    }
    if (unit.carry > 0) {
        unit.action = 'haul';
        if (hullDistance(state.base, unit) <= 35) {
            depositParts(state, unit.carry, false);
            unit.carry = 0;
        }
        return state.base;
    }
    if (unit.nodeId == null) return formationGoal(state, rt, unit);
    const node = state.nodes.find((item) => item.id === unit.nodeId);
    if (node && hasSalvage(node)) {
        if (node.force > 1) {
            unit.action = 'haul';
            return crewPosition(node, node.carriers.indexOf(unit.id));
        }
        const point = pickupPosition(state, rt, node, unit.radius);
        if (point) {
            unit.action = 'walk';
            if (DISTANCE(unit, node) >= SALVAGE.pickupRadius) return point;
            unit.carry = Math.min(node.parts, workerLoad(state));
            node.parts -= unit.carry;
            assignWorkerNode(state, unit);
            unit.action = 'haul';
            return state.base;
        }
    }
    assignWorkerNode(state, unit);
    return formationGoal(state, rt, unit);
}
function assembledCrew(node, workerMap) {
    if (node.carriers.length !== node.force) return null;
    const crew = [];
    for (const id of node.carriers) {
        const unit = workerMap.get(id);
        if (!unit || unit.nodeId !== node.id || DISTANCE(unit, node) > SALVAGE.crewReach)
            return null;
        crew.push(unit);
    }
    return crew;
}
function heavyCargo(state, rt, dtMs) {
    for (const node of state.nodes) {
        if (node.force <= 1 || !hasSalvage(node)) continue;
        const crew = assembledCrew(node, rt.idMap);
        if (!crew) continue;
        const village = villageOf(state, crew[0]);
        if (hullDistance(village.base, node) <= 45) {
            depositParts(village, node.parts, true);
            node.parts = 0;
            node.delivered = true;
            for (const unit of crew) assignWorkerNode(state, unit);
        } else {
            const desired = desiredStep(
                rt,
                { x: node.x, y: node.y, radius: CARGO_RADIUS, dir: 0 },
                village.base,
                village.research.logistics ? 55 : 35,
                dtMs,
            );
            rt.surface.advance(
                node.x,
                node.y,
                desired.x,
                desired.y,
                CARGO_RADIUS,
                null,
                false,
                rt.motion,
            );
            node.x = rt.motion.x;
            node.y = rt.motion.y;
        }
    }
}
// Explicit rally may compact old holes; ordinary production/death keep logical slots.
function compactRallySlots(state) {
    const units = state.units.filter(u => owned(state, u) && u.hp > 0)
        .sort((a, b) => (a.formationSlot ?? a.id) - (b.formationSlot ?? b.id) || a.id - b.id);
    for (let i = 0; i < units.length; i++) units[i].formationSlot = i;
}
function prepareFormationLayouts(state, rt) {
    const groups = new Map(state.villages.map(v => [v.id, { base: v.base, units: [], radius: 0, highest: -1 }]));
    for (const unit of rt.live) {
        const group = groups.get(unit.villageId);
        if (!group) continue;
        group.units.push(unit);
        group.radius = Math.max(group.radius, unit.radius);
        group.highest = Math.max(group.highest, unit.formationSlot ?? 0);
    }
    for (const { base, units, radius, highest } of groups.values()) {
        if (!units.length) continue;
        // A malformed or old sparse slot number must never allocate an unbounded layout.
        const limit = Math.max(MAX_VILLAGE_UNITS, units.length) * 2;
        const dense = highest >= limit || units.some(u => !Number.isSafeInteger(u.formationSlot) || u.formationSlot < 0);
        const indices = dense ? new Map(units.sort((a, b) =>
            (a.formationSlot ?? a.id) - (b.formationSlot ?? b.id) || a.id - b.id).map((u, i) => [u.id, i])) : null;
        const count = dense ? units.length : highest + 1;
        const shape = villageShape(base);
        let layout = rt.formationLayouts.get(base);
        if (!layout || layout.radius !== radius || layout.width !== shape.halfWidth ||
            layout.height !== shape.halfHeight || layout.offsets.length < count) {
            layout = {
                width: shape.halfWidth,
                height: shape.halfHeight,
                radius,
                offsets: buildRallySlots(shape.halfWidth, shape.halfHeight, radius,
                    FOLLOW.bodyGap, FOLLOW.hullClearance, count),
            };
            rt.formationLayouts.set(base, layout);
        }
        layout.indices = indices;
    }
}
function formationGoal(state, rt, unit) {
    const layout = rt.formationLayouts.get(state.base);
    const offset = layout.offsets[layout.indices?.get(unit.id) ?? unit.formationSlot];
    const goal = localToWorld(state.base, offset.x, offset.y);
    const edge = Math.max(20, unit.radius + 1 / FP);
    const map = getWorldMap(state);
    return {
        x: clamp(goal.x, edge, map.width - edge),
        y: clamp(goal.y, edge, map.height - edge),
        offsetX: goal.x - state.base.x,
        offsetY: goal.y - state.base.y,
        followBase: true,
    };
}
function settledFormationPosition(state, rt, unit, goal, minDistance) {
    const base = state.base;
    let saved = rt.formationPositions.get(unit);
    if (
        saved?.baseX === base.x &&
        saved.baseY === base.y &&
        saved.heading === villageHeading(base) &&
        saved.goalX === goal.x &&
        saved.goalY === goal.y &&
        saved.minDistance === minDistance
    )
        return saved;
    if (!positionFromAnchor(rt, base, goal.x, goal.y, unit.radius, minDistance)) return null;
    saved = {
        baseX: base.x,
        baseY: base.y,
        heading: villageHeading(base),
        goalX: goal.x,
        goalY: goal.y,
        minDistance,
        x: rt.motion.x,
        y: rt.motion.y,
    };
    rt.formationPositions.set(unit, saved);
    return saved;
}
function formationArrived(state, rt, unit, goal, baseMoving, projected = false) {
    const remaining = DISTANCE(unit, goal);
    if (remaining <= FOLLOW.settleDistance) return true;
    if (!projected) return false;
    const reach = unit.radius + NAVIGATION.smallRadius;
    if (
        baseMoving ||
        remaining > reach ||
        !rt.field.segmentClear(unit.x, unit.y, goal.x, goal.y, unit.radius, null, true, 0)
    )
        return false;

    // Only terrain-projected slots may share a destination. Normal slots stay separated.
    rt.spatial.queryCircle(
        unit.x,
        unit.y,
        reach + FOLLOW.settleDistance,
        rt.nearby,
        unit.factionId,
    );
    for (const index of rt.nearby) {
        const other = state.units[index];
        if (other === unit) continue;
        const spacing = unit.radius + other.radius;
        const separation = DISTANCE(unit, other);
        if (
            separation <= spacing + FOLLOW.settleDistance &&
            DISTANCE(goal, other) < Math.min(spacing, separation)
        )
            return true;
    }
    return false;
}
function formationStep(state, rt, unit, goal, baseDesired, speed, dtMs) {
    const margin = unit.radius + 1 / FP;
    const minDistance =
        hullExtent(state.base, goal.x - state.base.x, goal.y - state.base.y) + margin;
    const outsideBase = hullDistance(state.base, goal) >= margin;
    const onUnlockedBoard = rulesOf(state).expedition
        ? boardAt(state, goal.x) === boardAt(state, state.base.x)
        : boardAt(state, goal.x) <= state.unlockedBoard;
    const rawTargetAllowed = outsideBase && onUnlockedBoard;
    if (
        !rawTargetAllowed ||
        !rt.field.segmentClear(unit.x, unit.y, goal.x, goal.y, unit.radius, null, true, 0)
    ) {
        const validGoal =
            rawTargetAllowed && rt.field.pointClear(goal.x, goal.y, unit.radius)
                ? goal
                : settledFormationPosition(state, rt, unit, goal, minDistance);
        if (!validGoal || formationArrived(state, rt, unit, validGoal, state.base.moving, validGoal !== goal)) {
            unit.action = 'idle';
            return { x: unit.x, y: unit.y };
        }
        unit.action = unit.action === 'return' ? 'return' : 'walk';
        return desiredStep(rt, unit, approachAroundVillages(state, rt, unit, validGoal), speed, dtMs);
    }
    // Feed forward the moving slot, then smoothly close the remaining formation error.
    // A hard arrival radius on a moving target made followers alternate walk/idle every tick.
    const edge = Math.max(20, unit.radius + 1 / FP);
    const map = getWorldMap(state);
    const leaderX = clamp(baseDesired.x + goal.offsetX, edge, map.width - edge) - goal.x;
    const leaderY = clamp(baseDesired.y + goal.offsetY, edge, map.height - edge) - goal.y;
    const errorX = goal.x - unit.x;
    const errorY = goal.y - unit.y;
    const moving = Math.hypot(leaderX, leaderY) > 1 / FP;
    if (!moving && formationArrived(state, rt, unit, goal, state.base.moving)) {
        unit.action = 'idle';
        return { x: unit.x, y: unit.y };
    }
    const response = Math.min(1, dtMs / FOLLOW.arrivalMs);
    const dx = leaderX + errorX * response;
    const dy = leaderY + errorY * response;
    const distance = Math.hypot(dx, dy);
    const stride = Math.min(distance, (speed * dtMs) / 1000);
    if (distance < 1 / FP) return { x: unit.x, y: unit.y };
    unit.action = unit.action === 'return' ? 'return' : 'walk';
    unit.dir = Math.atan2(dy, dx);
    return { x: unit.x + (dx / distance) * stride, y: unit.y + (dy / distance) * stride };
}
function combatTarget(state, rt, unit) {
    const target = rt.idMap.get(unit.targetId);
    if (!target || target.hp <= 0 || !sameCombatBoard(worldOf(state), unit, target)) return null;
    if (unit.villageId == null && !withinCombatArea(state, unit, target, combatResponse(state, rt, unit)))
        return null;
    return target;
}
function rangedRetreat(state, rt, unit, target, reach) {
    const def = CONFIG.units[unit.type];
    if (!def.damage || def.range <= 50 || !hostile(unit, target) ||
        (unit.villageId != null && playerOwned(state))) return null;
    const minimum = Math.max(reach * COMBAT_AI.retreatFraction,
        (def.special?.minRange ?? 0) + COMBAT_AI.retreatMargin);
    const gap = target.isCore ? hullDistance(target, unit) : DISTANCE(unit, target);
    if (gap >= minimum) return null;
    const away = Math.atan2(unit.y - target.y, unit.x - target.x);
    const response = combatResponse(state, rt, unit);
    for (const offset of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2]) {
        const goal = {
            x: unit.x + Math.cos(away + offset) * COMBAT_AI.retreatStep,
            y: unit.y + Math.sin(away + offset) * COMBAT_AI.retreatStep,
        };
        if (!withinCombatArea(state, unit, goal, response) || DISTANCE(goal, target) <= DISTANCE(unit, target)) continue;
        if (!rt.field.segmentClear(unit.x, unit.y, goal.x, goal.y, unit.radius, null, true, 0)) continue;
        if (worldOf(state).villages.some((v) => hullDistance(v.base, goal) < unit.radius)) continue;
        return goal;
    }
    return null;
}

function attackObjective(state, rt) {
    const target = rt.idMap.get(state.order.targetId);
    if (rulesOf(state).sight && playerOwned(state) && target
        && !visibleInDuel(target, state.world ? state : state.villages[0], state.units))
        return state.order;
    if (isOpenCampaign(state) && playerOwned(state) && target && !campaignVisible(state,target)) return state.order;
    return target?.hp > 0 ? target : state.order;
}

function combatGoal(state, rt, unit) {
    const def = CONFIG.units[unit.type];
    if (unit.villageId != null && !TIME.done(state.recallRemaining)) {
        unit.action = 'return';
        return formationGoal(state, rt, unit);
    }
    const target = combatTarget(state, rt, unit);
    if (target) {
        if (unit.spawnOrigin) { unit.fieldReturning = true; delete unit.roamTarget; }
        const targetRadius = target.isCore ? 0 : target.radius;
        const reach = unitRange(state, unit) + unit.radius + targetRadius;
        unit.dir = Math.atan2(target.y - unit.y, target.x - unit.x);
        const retreat = rangedRetreat(state, rt, unit, target, reach);
        if (retreat) {
            unit.action = 'walk';
            return retreat;
        }
        if (canStrike(rt, unit, target, reach + 2)) {
            unit.action = 'attack';
            return null;
        }
        unit.action = 'walk';
        if (def.range > 50) return target;
        if (target.isCore) return hullExterior(target, unit, unit.radius + 1);
        const angle = Math.atan2(unit.y - target.y, unit.x - target.x);
        // Tangential access around a large target keeps rear soldiers flowing into contact.
        const spread = ((unit.id % 7) - 3) * 0.08;
        return {
            x: target.x + Math.cos(angle + spread) * (targetRadius + unit.radius + 1),
            y: target.y + Math.sin(angle + spread) * (targetRadius + unit.radius + 1),
            anchor: target,
        };
    }
    const response = combatResponse(state, rt, unit);
    if (response && unit.type !== 'repair' && unit.type !== 'worker' && DISTANCE(unit, response.point) > COMBAT_AI.retreatMargin) {
        if (unit.spawnOrigin) { unit.fieldReturning = true; delete unit.roamTarget; }
        unit.action = 'walk';
        return response.point.isCore ? hullExterior(response.point, unit, unit.radius + 1) : response.point;
    }
    if (unit.spawnOrigin) {
        const home={x:unit.homeX,y:unit.homeY};
        const engaged=unit.action==='attack'||unit.action==='return'||unit.fieldReturning;
        if (engaged || DISTANCE(unit,home)>OPEN_WORLD.wanderRadius*2) {
            delete unit.roamTarget;
            if (DISTANCE(unit,home)>10) { unit.fieldReturning=true; unit.action='return'; return home; }
            delete unit.fieldReturning;
        }
        if (!unit.roamTarget && !unit.idleSinceMs && state.elapsedMs >= (unit.nextWanderMs??0)) {
            const rng=new SeededPRNG(statelessRandom(state.seed, (unit.id+Math.floor(state.elapsedMs/OPEN_WORLD.wanderMs))>>>0));
            const zone=boardDefinition(state).zones[unit.spawnOrigin.zoneId];
            const angle=rng.nextUint32()/4294967296*Math.PI*2;
            const p={x:Math.round(clamp(home.x+Math.cos(angle)*OPEN_WORLD.wanderRadius,zone.x+unit.radius,zone.x+zone.w-unit.radius)),
                y:Math.round(clamp(home.y+Math.sin(angle)*OPEN_WORLD.wanderRadius,zone.y+unit.radius,zone.y+zone.h-unit.radius))};
            if(rt.field.pointClear(p.x,p.y,unit.radius)) unit.roamTarget=p;
            unit.nextWanderMs=state.elapsedMs+OPEN_WORLD.wanderMs;
        }
        if(unit.roamTarget&&DISTANCE(unit,unit.roamTarget)>10){unit.action='walk';return unit.roamTarget;}
        delete unit.roamTarget;
        unit.action='idle';
        return null;
    }
    if (unit.villageId == null) {
        unit.action = DISTANCE(unit, { x: unit.homeX, y: unit.homeY }) > 10 ? 'walk' : 'idle';
        return { x: unit.homeX, y: unit.homeY };
    }
    if (state.order.type === 'attack') {
        // One squad in four stays with the deck on long advances. Keep at least
        // one actual vanguard even with sparse formation slots after casualties.
        if (rt.hasVanguard && guardSlot(unit) && playerOwned(state))
            return formationGoal(state, rt, unit);
        let goal = attackObjective(state, rt);
        const offset = def.frontOffset;
        if (offset != null) {
            const heading = Math.atan2(goal.y - state.base.y, goal.x - state.base.x);
            const lateral = Math.sin(unit.formationSlot * FOLLOW.goldenAngle) * Math.abs(offset);
            goal = {
                x: goal.x + Math.cos(heading) * offset - Math.sin(heading) * lateral,
                y: goal.y + Math.sin(heading) * offset + Math.cos(heading) * lateral,
                anchor: goal,
            };
            if (
                !rt.field.pointClear(goal.x, goal.y, unit.radius) &&
                projectBlockedGoal(rt, goal, unit.radius)
            ) {
                goal.x = rt.motion.x;
                goal.y = rt.motion.y;
            }
        }
        if (DISTANCE(unit, goal) > 25) {
            unit.action = 'walk';
            return goal;
        }
        unit.action = 'idle';
        return null;
    }
    return formationGoal(state, rt, unit);
}

function planAttackAdvance(state, rt) {
    const { base } = state;
    const objective = attackObjective(state, rt);
    const distance = DISTANCE(base, objective);
    const radius = hullExtent(base, objective.x - base.x, objective.y - base.y);
    const separation = radius + ATTACK_ADVANCE.clearance;
    if (distance <= separation) return setBaseDestination(base);

    const axisX = (objective.x - base.x) / distance;
    const axisY = (objective.y - base.y) / distance;
    const progress = (x, y) => (x - base.x) * axisX + (y - base.y) * axisY;
    let leader = null;
    let nearest = distance;
    let front = 0;
    let engagementLimit = Infinity;
    for (const unit of rt.playerCombat) {
        if (!owned(state, unit)) continue;
        const advance = progress(unit.x, unit.y);
        if (advance <= 0) continue;
        const remaining = DISTANCE(unit, objective);
        if (remaining >= distance) continue;
        if (unit.action === 'attack') {
            // Leave room for fighters that have stopped to fire closer to the village.
            const clearance = radius + unit.radius + ATTACK_ADVANCE.startMargin;
            engagementLimit = Math.min(engagementLimit, advance - clearance);
        }
        if (advance <= separation || remaining >= nearest) continue;
        leader = unit;
        nearest = remaining;
        front = advance;
    }
    if (!leader) return setBaseDestination(base);

    // Limit advancement by the actual front, the attack objective and room for engaged allies.
    const maxAdvance = Math.min(front - separation, distance - separation, engagementLimit);
    const targetAdvance = base.target ? progress(base.target.x, base.target.y) : 0;
    const canKeepTarget = targetAdvance > 0 && targetAdvance <= maxAdvance + 1 / FP;
    const minAdvance = canKeepTarget ? BASE_ARRIVAL_DISTANCE : ATTACK_ADVANCE.startMargin;
    if (!canKeepTarget) setBaseDestination(base);
    if (maxAdvance < minAdvance) return;

    const fraction = maxAdvance / front;
    let x = base.x + (leader.x - base.x) * fraction;
    let y = base.y + (leader.y - base.y) * fraction;
    const nav = villageNavigation(rt, base, routeAxis(base,{x,y}));
    if (!nav.terrain.pointClear(x, y)) {
        nav.terrain.recover(x, y, rt.motion);
        const advance = progress(rt.motion.x, rt.motion.y);
        if (
            advance < minAdvance ||
            advance > maxAdvance + 1 / FP ||
            DISTANCE({ x, y }, rt.motion) > NAVIGATION.cellSize * 2
        )
            return;
        ({ x, y } = rt.motion);
    }
    const target = { x, y };
    if (canKeepTarget && DISTANCE(target, base.target) < ATTACK_ADVANCE.startMargin) return;
    if (nav.terrain.segmentClear(base.x, base.y, x, y)) return setBaseDestination(base, target);
    const route = villageRoute(nav, base, target);
    if (route) setBaseDestination(base, target, route);
}

const VILLAGE_TURN_STALL_MS = 600;
const canRecoverVillageTurn = (state) =>
    rulesOf(state).multiplayer && state.order.type === 'follow' && playerOwned(state) && !portalFor(state);

function beginVillageTurnRecovery(state, rt) {
    if (!canRecoverVillageTurn(state)) return false;
    const { base } = state;
    const used = base.turnRecovery?.used ?? 0;
    if (used >= 2) return false;
    const others = state.villages.filter((v) => v.base !== base).map((v) => v.base);
    const steps = planVillageTurnRecovery(base, base.target, villageNavigation(rt, base).terrain, others, FP);
    if (!steps) return false;
    base.route = null;
    base.turnRecovery = { steps, index: 0, used: used + 1 };
    if (used === 0)
        event(state, 'move-recovery', '회전할 공간을 찾아 우회 중이에요.');
    return true;
}

function turnRecoveryStep(base, dtMs) {
    const plan = base.turnRecovery;
    if (!plan?.steps) return null;
    while (plan.index < plan.steps.length) {
        const step = plan.steps[plan.index];
        if (DISTANCE(base, step) >= 1 / FP) {
            base.moving = true;
            return { ...directStep(base, step.x, step.y, 60, dtMs, 1 / FP), turnTo: step.heading };
        }
        if (Math.abs(headingDelta(villageHeading(base), step.heading)) > 1e-5)
            return { x: base.x, y: base.y, turnTo: step.heading };
        plan.index++;
    }
    base.turnRecovery = { used: plan.used };
    return null;
}

function baseGoal(state, rt, dtMs) {
    const base = state.base;
    const attacking = state.order.type === 'attack';
    const wasMoving = base.moving;
    base.moving = false;
    if (!base.target || portalFor(state)?.held) return { x: base.x, y: base.y };
    if (attacking && !rt.playerCombat.some((u) => owned(state, u))) {
        setBaseDestination(base);
        return { x: base.x, y: base.y };
    }
    const recovery = turnRecoveryStep(base, dtMs);
    if (recovery) return recovery;
    const remaining = DISTANCE(base, base.target);
    if (remaining < BASE_ARRIVAL_DISTANCE) {
        if (remaining > 1 / FP) base.dir = Math.atan2(base.target.y - base.y, base.target.x - base.x);
        if ((wasMoving || remaining > 1 / FP) &&
            Math.abs(headingDelta(villageHeading(base), base.dir)) > 1e-5)
            return { x: base.x, y: base.y, turnTo: base.dir };
        setBaseDestination(base);
        return { x: base.x, y: base.y };
    }
    let goal = base.target;
    const portal = portalFor(state);
    let nav = portal?.nav.stage === gridStage(base) ? portal.nav :
        villageNavigation(rt, base, base.route?.axis ?? routeAxis(base,goal));
    const clear = (x, y, tx, ty) => nav.terrain.segmentClear(x, y, tx, ty);
    if (!clear(base.x, base.y, goal.x, goal.y)) {
        if (!base.route || base.route.stage !== gridStage(base) || (base.route.axis ?? 'x') !== nav.axis) {
            base.route = villageRoute(nav, base, goal);
            if (!base.route && !portal) {
                nav = villageNavigation(rt,base,nav.axis === 'x' ? 'y' : 'x');
                base.route = villageRoute(nav,base,goal);
            }
            if (!base.route) {
                if (beginVillageTurnRecovery(state, rt)) return turnRecoveryStep(base, dtMs);
                setBaseDestination(base);
                if (!attacking && !portal) event(state, 'warning', '마을이 지나갈 만큼 넓은 길이 없습니다.', {code:'move-route-blocked',diagnosticTick:worldOf(state).tick});
                return { x: base.x, y: base.y };
            }
        }
        prepareVillageRoute(nav);
        base.route.index = nav.finder.advance(
            base.route.cells,
            base.route.index,
            base.x,
            base.y,
            1 / FP,
            clear,
        );
        const cell = base.route.cells[base.route.index];
        goal = { x: nav.grid.centerX(cell), y: nav.grid.centerY(cell) };
        if (!clear(base.x, base.y, goal.x, goal.y)) {
            base.route = null;
            return { x: base.x, y: base.y };
        }
    }
    base.moving = true;
    const speed = 60 * (getCircuitEffect(state)?.speedMultiplier ?? 1);
    return directStep(base, goal.x, goal.y, speed, dtMs, 1 / FP);
}
function staggered(unit) {
    const impact = unit.impact;
    return !!impact && Math.hypot(impact.vxFP, impact.vyFP) >= CONFIG.impact.staggerSpeed * FP;
}
function sharesBodyHeight(a, b) {
    const za = a.z ?? 0, zb = b.z ?? 0;
    return za < zb + 2 * b.radius && zb < za + 2 * a.radius;
}
function portalYieldGoal(state, rt, unit, baseDesired) {
    const base = state.base;
    const next = { ...base, ...baseDesired };
    const { halfWidth, halfHeight } = villageShape(base);
    const local = worldToLocal(base, unit.x, unit.y);
    const clearance = unit.radius + NAVIGATION.smallRadius;
    const x = halfWidth + clearance, y = halfHeight + clearance;
    const currentGap = hullDistance(base, unit);
    const candidates = [
        [-x, -y], [x, -y], [-x, y], [x, y],
        [-x, local.y], [x, local.y],
        [local.x, -y], [local.x, y],
    ].map(([dx,dy]) => localToWorld(base,dx,dy));
    const clear = (ax, ay, bx, by) => rt.field.segmentClear(ax, ay, bx, by, unit.radius, null, true, 0);
    let best = null, distance = Infinity;
    for (const point of candidates) {
        if (hullDistance(next, point) < unit.radius ||
            !clear(unit.x, unit.y, point.x, point.y) ||
            hullSegmentDistance(base, unit.x, unit.y, point.x, point.y) < Math.min(currentGap, unit.radius) - 1 / FP)
            continue;
        const d = DISTANCE(unit, point);
        if (d < distance && d > 1 / FP) { best = point; distance = d; }
    }
    return best;
}
function desiredUnitMotion(state, rt, unit, baseDesired, dtMs) {
    const def = CONFIG.units[unit.type];
    // Local hit stop suspends this unit's own action, never the world or passive contacts.
    if (unit.hitStopMs > 0 || isAirborne(unit)) return unit;
    if (unit.special || staggered(unit)) {
        unit.action = unit.special?.phase === 'warning' || unit.special?.phase === 'charge' ? 'attack' : 'idle';
        return unit;
    }
    const villageWorker = unit.type === 'worker' && unit.villageId != null;
    const goal = villageWorker ? workerGoal(state, rt, unit) : combatGoal(state, rt, unit);
    const assault = unit.villageId == null ? unit.targetId != null : state.order.type === 'attack';
    let speed = assault ? (def.assaultSpeed ?? def.speed) : def.speed;
    if (villageWorker && state.research.logistics) speed *= 1.5;
    if (unit.slowRemaining) speed *= COIL.slowMultiplier;
    if (!goal) return unit;
    const portal = portalFor(state);
    if (portal?.yielding.has(unit.id)) {
        const yieldGoal = portalYieldGoal(state, rt, unit, baseDesired);
        if (yieldGoal) {
            unit.action = 'return';
            return desiredStep(rt, unit, yieldGoal, speed, dtMs);
        }
    }
    const navigationGoal = approachAroundVillages(state, rt, unit, goal);
    return navigationGoal.followBase
        ? formationStep(state, rt, unit, navigationGoal, baseDesired, speed, dtMs)
        : desiredStep(rt, unit, navigationGoal, speed, dtMs);
}


function separateVillagePositions(bases, motions, rt) {
    for (let i=0;i<bases.length;i++) for(let j=i+1;j<bases.length;j++){
        const a=bases[i].base,b=bases[j].base;
        const existing=hullSeparation(a,b);
        if(existing){
            // Expansion or old saves can begin in contact. Let a separating move
            // finish normally; only correct the actual remaining penetration.
            const overlap=hullSeparation({...a,...motions[i]},{...b,...motions[j]});
            if(!overlap)continue;
            const first=hullTravelDistance(a,motions[i])>0?i:j;
            for(const k of [first,first===i?j:i]){
                const sign=k===i?1:-1,base=bases[k].base;
                const at=motions[k], next={...at,x:at.x+sign*overlap.x,y:at.y+sign*overlap.y};
                if(villageNavigation(rt,base).terrain.poseClear({...base,...next})){motions[k]=next;break;}
            }
            continue;
        }
        if(hullMotionClear(a,motions[i],b,motions[j]))continue;
        const na=motions[i],nb=motions[j];
        let low=0,high=1;
        for(let k=0;k<10;k++){
            const mid=(low+high)/2;
            if(hullMotionClear(a,interpolateVillageMotion(a,na,mid),b,interpolateVillageMotion(b,nb,mid)))low=mid;
            else high=mid;
        }
        motions[i]=interpolateVillageMotion(a,na,low);
        motions[j]=interpolateVillageMotion(b,nb,low);
    }
}
function unitHullContact(rt, base, next, unit, endpoint, bodies, index) {
    hullUnitMotion(base, next, unit, endpoint, unit.radius, rt.motion);
    if (bodies && bodies.flags[index] & DYNAMIC) {
        const { nx, ny } = rt.motion;
        const inward = bodies.ivx[index] * nx + bodies.ivy[index] * ny;
        if (inward < 0) {
            bodies.ivx[index] -= Math.round(inward * nx);
            bodies.ivy[index] -= Math.round(inward * ny);
        }
    }
    if (rt.motion.x === endpoint.x && rt.motion.y === endpoint.y) return endpoint;
    const x = rt.motion.x,
        y = rt.motion.y;
    rt.surface.advance(unit.x, unit.y, x, y, unit.radius, null, false, rt.motion);
    return { x: rt.motion.x, y: rt.motion.y };
}
function limitVillagePush(state, bases, motions, rt, bodies) {
    for (const v of bases) portalFor(v)?.yielding.clear();
    for (let j = 0; j < bases.length; j++) {
        const portal = portalFor(bases[j]);
        const base = bases[j].base;
        let next = motions[j];
        const travel = hullTravelDistance(base, next);
        if (travel < 1 / FP) continue;
        for (let i = 0; i < rt.live.length; i++) {
            const unit = rt.live[i],
                endpoint = { x: bodies.x[i] / FP, y: bodies.y[i] / FP };
            const reach = unit.radius + DISTANCE(unit, endpoint) + travel;
            if (hullDistance(base, unit) > reach || rt.field.pointClear(unit.x, unit.y, reach))
                continue;
            // Existing contact overlap must not freeze a deck that is moving away.
            // A valid starting contact still cannot become a new overlap.
            const minimumGap = Math.min(unit.radius, hullDistance(base, unit)) - 1 / FP;
            const fits = (position) => {
                const contact = unitHullContact(rt, base, position, unit, endpoint);
                return hullDistance({ ...base, ...position }, contact) >= minimumGap;
            };
            if (fits(next)) continue;
            if (portal && unit.villageId === bases[j].id) portal.yielding.add(unit.id);
            // The map stops the unit sliding outward. Clip the hull's translation to the
            // last reachable contact, using the same sweep as the final unit placement.
            let low = 0,
                high = 1;
            const at = (fraction) => interpolateVillageMotion(base,next,fraction);
            while ((high - low) * travel > 1 / FP) {
                const mid = (low + high) / 2;
                if (fits(at(mid))) low = mid;
                else high = mid;
            }
            next = motions[j] = at(low);
        }
    }
}

// The hull sweep is also used in post-movement collision cleanup. Bound the
// motor before solving pairs so it cannot strike through an occupied deck.
function boundRamByHull(rt, bases, motions, unit, i, dtMs) {
    const bodies = rt.solver.bodies;
    const vx = bodies.ivx[i] / FP, vy = bodies.ivy[i] / FP;
    let end = { x: unit.x + vx * dtMs / 1000, y: unit.y + vy * dtMs / 1000 };
    for (let j = 0; j < bases.length; j++) {
        const { base } = bases[j];
        const next = motions[j];
        const reach = DISTANCE(unit, end) + unit.radius + hullTravelDistance(base, next);
        if (hullDistance(base, unit) > reach) continue;
        hullUnitMotion(base, next, unit, end, unit.radius, rt.motion);
        const { x, y, nx, ny } = rt.motion;
        if (Math.hypot(x - end.x, y - end.y) < 1 / FP) continue;
        end = { x, y };
        const closing = -(vx * nx + vy * ny);
        if (closing > 0) {
            rt.ramHullContacts[i] = { base, x, y, nx, ny, closing };
        }
    }
    if (!rt.ramHullContacts[i]) return;
    bodies.ivx[i] = Math.round((end.x - unit.x) * FP * 1000 / dtMs);
    bodies.ivy[i] = Math.round((end.y - unit.y) * FP * 1000 / dtMs);
}

function ramMayHit(source, target) {
    const attack = source.special;
    return target.hp > 0 && hostile(source, target) && !attack.hitIds.includes(target.id);
}

function keepRamContact(rt, source, target, x, y, nx, ny, impulse) {
    source.special.hitIds.push(target.id);
    rt.ramContacts.push({ source, target, x, y, nx, ny, impulse });
}

function chargeContactGain(source, bodies, index, nx, ny, impulse) {
    const vx = bodies.vx[index], vy = bodies.vy[index];
    const along = vx * nx + vy * ny;
    const sideways = vx * ny - vy * nx;
    const cap = CONFIG.impact.launch.maxSpeed;
    // Bound the receiving velocity before the solver spends the remainder of the tick.
    const room = Math.sqrt(Math.max(0, cap * cap - sideways * sideways)) - along;
    const available = Math.max(0, room - 1 / FP) * bodies.mass[index];
    const profile = CONFIG.units.charger.special;
    const tierImpulse = shapedAttack('charger', source.special.tier ?? 0).impulse;
    const gain = CONFIG.impact.launch.ramGain * tierImpulse / profile.impulse;
    return Math.min(gain, available / impulse);
}

function solveRamContact(state, rt, movers, ev) {
    const { i, j, nx, ny } = ev;
    if (j < 0 || ev.stuck || (!rt.ramDrivers[i] && !rt.ramDrivers[j])) return false;
    const a = movers[i], b = movers[j];
    const hitA = rt.ramDrivers[j] && ramMayHit(b, a);
    const hitB = rt.ramDrivers[i] && ramMayHit(a, b);
    if (!hitA && !hitB) return false;
    const closing = rt.solver.closing(ev);
    if (closing <= 0) return false;
    const bodies = rt.solver.bodies;
    const ax = bodies.x[i] / FP, ay = bodies.y[i] / FP;
    const bx = bodies.x[j] / FP, by = bodies.y[j] / FP;
    // A village has a separate hull sweep from the circular-body solver.
    for (const { base } of state.villages) {
        if (hullSegmentDistance(base, ax, ay, bx, by) <= 0) return false;
    }
    const restitution = CONFIG.impact.restitution;
    const expected = (1 + restitution) * closing / (1 / bodies.mass[i] + 1 / bodies.mass[j]);
    const gainA = hitA ? chargeContactGain(b, bodies, i, nx, ny, expected) : 1;
    const gainB = hitB ? chargeContactGain(a, bodies, j, -nx, -ny, expected) : 1;
    const impulse = rt.solver.exchange(ev, restitution, gainA, gainB);
    if (hitA && impulse * gainA > 0) rt.ramLift.add(i);
    if (hitB && impulse * gainB > 0) rt.ramLift.add(j);
    if (hitA) keepRamContact(rt, b, a, ax - nx * a.radius, ay - ny * a.radius, nx, ny, impulse * gainA);
    if (hitB) keepRamContact(rt, a, b, bx + nx * b.radius, by + ny * b.radius, -nx, -ny, impulse * gainB);
    return true;
}

function finishRamHullContact(rt, unit, index, endpoint) {
    const contact = rt.ramHullContacts[index];
    if (!contact || Math.hypot(endpoint.x - contact.x, endpoint.y - contact.y) > 2 / FP) return;
    const { base, nx, ny, closing } = contact;
    const bodies = rt.solver.bodies;
    const inward = bodies.ivx[index] * nx + bodies.ivy[index] * ny;
    // Keep the solved tangent velocity and reflect the incoming normal at the hull.
    const rebound = closing * CONFIG.impact.restitution * FP - inward;
    bodies.ivx[index] += Math.round(nx * rebound);
    bodies.ivy[index] += Math.round(ny * rebound);
    if (ramMayHit(unit, base)) {
        keepRamContact(rt, unit, base, endpoint.x - nx * unit.radius, endpoint.y - ny * unit.radius, -nx, -ny, 0);
    }
}

function flushRamContacts(state, rt) {
    for (const { source, target, x, y, nx, ny, impulse } of rt.ramContacts) {
        if (target.hp <= 0) continue;
        const profile = shapedAttack('charger', source.special?.tier ?? 0);
        const dir = Math.atan2(ny, nx);
        damage(state, target, profile.damage * unitDamageMultiplier(state, source), source, {
            kind: 'charge',
            origin: { x, y },
            solvedImpulse: impulse,
        });
        attackEffect(state, 'special-impact', 'charger', source.id, x, y, {
            z: target.z ?? 0,
            targetId: target.id,
            dir,
            side: source.side,
            radius: source.radius,
            durationMs: 360,
        });
    }
}

function moveBodies(state, rt, dtMs) {
    prepareFormationLayouts(state, rt);
    const live = rt.live;
    const movers = rt.deadImpacts.length ? live.concat(rt.deadImpacts) : live;
    rt.landings.clear();
    rt.landedThisTick.clear();
    rt.fuseFlightStarts.clear();
    rt.ramDrivers.length = movers.length;
    rt.ramContacts.length = 0;
    rt.ramHullContacts.length = 0;
    rt.ramLift.clear();
    const bases = state.villages;
    const motions = [];
    for (const v of bases) {
        const base = v.base;
        const desired = baseGoal(v, rt, dtMs);
        const terrain = villageNavigation(rt, base).terrain;
        const moving = desired.x !== base.x || desired.y !== base.y;
        let motion = { x:base.x,y:base.y,heading:villageHeading(base) };
        if (moving || desired.turnTo != null) {
            const targetHeading = turnHeading(villageHeading(base), desired.turnTo ?? base.dir, dtMs);
            terrain.advancePose(base, { ...desired, heading:targetHeading }, motion);
        }
        motions.push(motion);
    }
    separateVillagePositions(bases, motions, rt);
    rt.movementHulls = bases.map(({ base }) => ({ base, ...villageBounds(base) }));
    const bodies = rt.solver.begin(movers.length, dtMs / 1000);
    const decay = Math.pow(0.5, dtMs / CONFIG.impact.halfLifeMs);
    const airDecay = Math.max(0, 1 - CONFIG.impact.launch.airDrag * dtMs / 1000);
    const hasImpulse = live.some((unit) => unit.impact);
    for (let i = 0; i < movers.length; i++) {
        const unit = movers[i];
        const dead = i >= live.length;
        const inFlight = isAirborne(unit);
        if (inFlight) {
            const { z, impact } = unit;
            const vzFP = impact.vzFP;
            if (awaitingFuseBurst(unit)) rt.fuseFlightStarts.set(unit.id, { ...unit, impact: { ...impact } });
            if (unitImpact.advanceHeight(unit, dtMs)) {
                rt.landedThisTick.add(unit.id);
                if (dead) rt.landings.set(unit.id, { ...unit, z, impact: { ...impact, vzFP } });
            }
        }
        let desired = unit;
        if (!dead && !inFlight) {
            const owner = villageOf(state, unit);
            desired = desiredUnitMotion(owner, rt, unit, motions[bases.indexOf(owner)] ?? motions[0], dtMs);
        }
        const ram = !dead && !inFlight && !(unit.hitStopMs > 0) && unit.special?.phase === 'charge';
        // Older snapshots can resume mid-ram; initialize their motor once.
        if (ram && !unit.special.motorStarted) {
            startRamMotion(unit);
            delete unit.special.lastX;
            delete unit.special.lastY;
        }
        const impact = unit.impact;
        rt.ramDrivers[i] = ram && Boolean(impact);
        bodies.x[i] = Math.round(unit.x * FP);
        bodies.y[i] = Math.round(unit.y * FP);
        bodies.steerX[i] = Math.round(desired.x * FP);
        bodies.steerY[i] = Math.round(desired.y * FP);
        bodies.ivx[i] = impact?.vxFP ?? 0;
        bodies.ivy[i] = impact?.vyFP ?? 0;
        bodies.rx[i] = impact?.remainderX ?? 0;
        bodies.ry[i] = impact?.remainderY ?? 0;
        bodies.radius[i] = unit.radius;
        bodies.mass[i] = impactMass(unit);
        bodies.key[i] = unit.id;
        bodies.group[i] = unit.factionId + (impact && !rt.ramDrivers[i] ? rt.factionCount : 0);
        bodies.softCap[i] = 100;
        // The existing spatial/contact solver handles both hostile contacts and friendly impulse transfers.
        // Do not turn peaceful formation movement into solid-body combat.
        const pairs = hasImpulse || (rt.bodyFactions & HOSTILE_MASKS[unit.factionId]) ? PAIRS : 0;
        const z = unit.z ?? 0;
        const separation = z > 0 ? 0 : SEPARATE;
        bodies.flags[i] = ACTIVE | (dead ? 0 : pairs | separation) | (impact ? DYNAMIC : 0) | (z > 0 ? VERTICAL : 0);
        bodies.z[i] = z;
        if (rt.ramDrivers[i]) boundRamByHull(rt, bases, motions, unit, i, dtMs);
    }
    while (rt.solver.next(rt.contact))
        if (!solveRamContact(state, rt, movers, rt.contact)) rt.solver.resolve(rt.contact);
    rt.solver.end();
    rt.solver.separate();
    limitVillagePush(state, bases, motions, rt, bodies);
    const hullTravel = bases.map(({ base }, i) => hullTravelDistance(base, motions[i]));
    for (let i = 0; i < movers.length; i++) {
        const unit = movers[i];
        let endpoint = { x: bodies.x[i] / FP, y: bodies.y[i] / FP };
        let reach = unit.radius + DISTANCE(unit, endpoint);
        for (let j = 0; j < bases.length; j++) {
            const base = bases[j].base;
            const next = motions[j];
            const { halfWidth, halfHeight } = rt.movementHulls[j];
            const bound = reach + hullTravel[j];
            if (
                Math.abs(unit.x - base.x) > halfWidth + bound ||
                Math.abs(unit.y - base.y) > halfHeight + bound ||
                hullDistance(base, unit) > bound
            ) continue;
            endpoint = unitHullContact(rt, base, next, unit, endpoint, bodies, i);
            reach = unit.radius + DISTANCE(unit, endpoint);
        }
        const x = Math.round(endpoint.x * FP) / FP;
        const y = Math.round(endpoint.y * FP) / FP;
        if (i < live.length && (x !== unit.x || y !== unit.y)) rt.spatial.move(rt.liveIndices[i], x, y);
        unit.x = x;
        unit.y = y;
        if (rt.ramDrivers[i]) finishRamHullContact(rt, unit, i, endpoint);
        if (bodies.flags[i] & DYNAMIC) {
            const lifted = rt.ramLift.has(i);
            const cap = lifted ? CONFIG.impact.launch.maxSpeed
                : unit.special?.phase === 'charge' ? chargeSpeed() : CONFIG.impact.maxSpeed;
            const friction = lifted ? airDecay : rt.ramDrivers[i] ? 1 : decay;
            unitImpact.storeSolvedVelocity(unit, bodies, i, friction, airDecay, cap);
        }
    }
    for (let i = 0; i < bases.length; i++) {
        const v=bases[i],base=v.base,next=motions[i];
        const travel=hullTravelDistance(base,next);
        if(base.target && travel < 1/FP){
            base.turnBlockedMs=(base.turnBlockedMs??0)+dtMs;
            if(base.turnBlockedMs>=VILLAGE_TURN_STALL_MS){
                const portal=portalFor(v);
                if (!portal && DISTANCE(base,base.target) < BASE_ARRIVAL_DISTANCE) {
                    setBaseDestination(base);
                } else if(!portal){
                    const rerouting = !!base.turnRecovery?.steps;
                    const route = rerouting || base.route?.axis === 'wide'
                        ? null
                        : villageRoute(villageNavigation(rt, base, 'wide'), base, base.target);
                    if (route) base.route = route;
                    else if (!beginVillageTurnRecovery(v, rt)) {
                        setBaseDestination(base);
                        if (ownerId(v) === 0 || rulesOf(v).multiplayer)
                            event(v, 'warning', rulesOf(v).multiplayer
                                ? '마을이 빠져나갈 길이 없어요. 다른 곳을 찍어보세요.'
                                : '마을이 회전하며 지나갈 공간이 없습니다.', {
                                code: 'move-route-blocked',
                                turnRecoveryExhausted: rulesOf(v).multiplayer,
                                diagnosticTick: worldOf(v).tick,
                            });
                    }
                }
                base.turnBlockedMs=0;
            }
        } else base.turnBlockedMs=0;
        base.moving=travel>1/FP;
        base.x=next.x;
        base.y=next.y;
        base.heading=next.heading??villageHeading(base);
    }
    flushRamContacts(state, rt);
}
// Local presentation data only. A load starts a new session. No actor references,
// new projectile fields, replay inputs or changes to the campaign save format.
const sessionReports = new WeakMap();
const projectileTypes = new WeakMap();
export function getBattleReport(state) {
    return sessionReports.get(worldOf(state));
}
function battleReport(state) {
    const world = worldOf(state);
    if (!rulesOf(world).soloExpedition) return null;
    if (!sessionReports.has(world)) {
        sessionReports.set(world, {
            damage: new Map(), blocked: 0, healed: 0, chain: 0, lastHit: null,
        });
    }
    return sessionReports.get(world);
}
function recordStrike(state, target, source, actual, blocked, turret) {
    if (!source || (source.side !== 0 && target.side !== 0)) return;
    const report = battleReport(state);
    if (!report) return;
    const type = turret ?? source.type ?? source.turret ?? projectileTypes.get(source);
    if (target.side === 0) {
        report.blocked += blocked;
        if (target.isCore) report.lastHit = type;
    } else if (type) {
        report.damage.set(type, (report.damage.get(type) ?? 0) + actual);
    }
}

function damage(state, target, amount, source, contact = null) {
    if (!target || target.hp <= 0) return;
    const incoming = amount;
    const hitOrigin = contact?.origin ?? source;
    if (
        target.type === 'shield' &&
        source &&
        Math.cos(Math.atan2(hitOrigin.y - target.y, hitOrigin.x - target.x) - target.dir) > 0
    ) {
        amount *=
            target.villageId != null && playerOwned(villageOf(state, target))
                ? trainingBonus(target.type, unitTrainingRank(villageOf(state, target), target.type)).guard
                : 0.5;
        effect(state, 'shield-block', target.x, target.y, {
            side: target.side,
            dir: target.dir,
            durationMs: 200,
            radius: target.radius,
        });
    }
    const actual = Math.min(target.hp, amount);
    if (actual > 0) recordStrike(state, target, source, actual, incoming - amount, contact?.turret);
    if (actual > 0) recordCombatAlert(state, target, source);
    const impactStrength = actual > 0 ? applyStrikeImpact(target, amount, source, contact) : 0;
    target.hp -= actual;
    target.lastHitFaction = source?.factionId ?? source?.side ?? 0;
    if (target.hp <= 0 && target.special?.kind !== 'fuse') {
        delete target.special;
        if (CONFIG.units[target.type]?.special?.kind === 'fuse') target.fuseQueued = true;
    }
    if (target === state.base) state.base.hitMs = 150;
    else target.hitMs = 120;
    const coreHit = target.isCore && target.villageId === 0 && rulesOf(state).soloExpedition;
    const hitX = source?.originX ?? source?.x;
    const hitY = source?.originY ?? source?.y;
    effect(state, 'hit', target.x, target.y, {
        ...(coreHit && Number.isFinite(hitX) && Number.isFinite(hitY) && {
            dir: Math.atan2(hitY - target.y, hitX - target.x),
        }),
        z: target.z ?? 0,
        side: source?.side || 0,
        value: Math.round(actual),
        impactStrength,
        radius: target.radius || 15,
        durationMs: 180,
    });
    if (periodDue(worldOf(state), TIMING.hitSoundIntervalMs)) event(state, 'hit', '', { x: target.x, y: target.y });
}

function launchProjectile(state, source, target, amount, profile, details = {}) {
    const world=worldOf(state);
    const owner=world.multiplayer?state.villages.find(v=>v.factionId===(source.factionId??source.side??0)&&playerOwned(v)):null;
    state.projectiles.push({
        id: nextId(state),
        ...entityRegion(world,owner,{boardId:processingBoardId(state),x:source.x,y:source.y}),
        ...(hasBoardEcology(state) && { boardId: processingBoardId(state) }),
        x: source.x,
        y: source.y,
        tx: target.x,
        ty: target.y,
        side: source.side ?? 0,
        factionId: source.factionId ?? source.side ?? 0,
        targetId: target.id,
        sourceId: source.sourceId ?? source.id ?? null,
        originX: source.x,
        originY: source.y,
        speed: profile.speed,
        damage: amount,
        radius: profile.radius,
        ageMs: 0,
        durationMs: profile.durationMs,
        ...details,
    });
    if (source.type && rulesOf(world).soloExpedition)
        projectileTypes.set(state.projectiles.at(-1), source.type);
}

function fire(state, unit, target) {
    const def = CONFIG.units[unit.type];
    const attackDamage = def.damage * unitDamageMultiplier(state, unit);
    unit.attackMs = 180;
    unit.dir = Math.atan2(target.y - unit.y, target.x - unit.x);
    if (def.range > 50) recoilUnit(unit, attackDamage, 'projectile');
    if (unit.type === 'electric') {
        const v = villageOf(state, unit);
        chainTurretShot(
            v,
            runtime(v),
            unit,
            target,
            {
                ...COIL,
                damage: attackDamage,
                chainJumps: COIL.chainJumps + abilityTier(state, unit),
            },
            { side: unit.side, factionId: unit.factionId, sourceId: unit.id },
        );
    } else if (def.range > 50) launchProjectile(state, unit, target, attackDamage, PROJECTILE);
    else damage(state, target, attackDamage, unit, { kind: 'melee', recoil: true });
}

function turretEnemy(state, rt, origin, range, minRange = 0, visited = null, attacker = state) {
    queryHostileUnits(rt, attacker, origin.x, origin.y, range);
    const needsSight = rulesOf(state).sight && playerOwned(state);
    let nearest = null;
    let best = range;
    for (const index of rt.nearby) {
        const enemy = state.units[index];
        if (!hostile(attacker, enemy) || enemy.hp <= 0 || visited?.includes(enemy)) continue;
        const distance = DISTANCE(origin, enemy);
        if (distance < minRange || distance > best || (distance === best && nearest?.id < enemy.id))
            continue;
        if (needsSight && !visibleInDuel(enemy, state, state.units)) continue;
        if (!canStrike(rt, origin, enemy, range)) continue;
        nearest = enemy;
        best = distance;
    }
    for (const v of state.villages) {
        const core = v.base,
            d = hullDistance(core, origin);
        if (
            core.hp > 0 &&
            hostile(attacker, core) &&
            !visited?.includes(core) &&
            d >= minRange &&
            d <= best &&
            (!needsSight || visibleInDuel(core, state, state.units)) &&
            canStrike(rt, origin, core, range)
        ) {
            nearest = core;
            best = d;
        }
    }
    return nearest;
}

function chainTurretShot(state, rt, origin, first, weapon, details) {
    const visited = [];
    let source = origin;
    let target = first;
    let hit = weapon.damage;
    for (let hop = 0; target && hop <= weapon.chainJumps; hop++) {
        damage(state, target, hit, origin, { kind: 'electric', origin: source, turret: details.turret });
        if (!target.isCore && target.hp > 0) target.slowRemaining = TIME.start(weapon.slowMs);
        effect(state, 'turret-arc', source.x, source.y, {
            ...details,
            tx: target.x,
            ty: target.y,
            hop,
            durationMs: 180,
        });
        visited.push(target);
        source = target;
        hit *= weapon.chainDamageMultiplier;
        if (hop < weapon.chainJumps)
            target = turretEnemy(state, rt, source, weapon.chainRadius, 0, visited, origin);
    }
    const report = origin.side === 0 && battleReport(state);
    if (report) report.chain = Math.max(report.chain, visited.length);
}

function fireTurret(state, rt, building, origin, target, weapon) {
    const details = {
        buildingId: building.id,
        turret: building.type,
        side: origin.side,
        factionId: origin.factionId,
        launchDeck: launchDeckPose(state),
    };
    weapon = { ...weapon, damage: turretDamage(state, building.type, facilityLevel(building)) };
    recordCombatAlert(state, target, origin);
    effect(state, 'turret-fire', origin.x, origin.y, {
        ...details,
        tx: target.x,
        ty: target.y,
        // A straight shot advances during its launch interval; its muzzle flash uses that same birth time.
        ageMs: weapon.chainJumps ? 0 : TIME.stepMs,
        durationMs: 170,
    });
    if (weapon.chainJumps) {
        chainTurretShot(state, rt, origin, target, weapon, details);
    } else {
        const speed = weapon.splashRadius
            ? TURRET_PROJECTILE.capacitorSpeed
            : TURRET_PROJECTILE.rapidSpeed;
        // Full-range shots must survive the entire flight, including a retreating target.
        const profile = {
            speed,
            radius: TURRET_PROJECTILE.radius,
            durationMs: Math.ceil((weapon.range / speed) * 1000) + TURRET_PROJECTILE.flightSlackMs,
        };
        // Core targeting uses the hull, not its center; preserve that distance in saved shots.
        const aim = target.isCore ? hullExterior(target, origin) : target;
        launchProjectile(state, origin, target, weapon.damage, profile, {
            ...details,
            tx: aim.x,
            ty: aim.y,
            startDistance: DISTANCE(origin, aim),
        });
    }
}

function slamPulse(state, rt, source, weapon, spot) {
    rt.spatial.queryCircle(spot.x, spot.y, weapon.blastRadius + actorRadiusLimit(state), rt.nearby, -1);
    for (const index of rt.nearby) {
        const target = state.units[index];
        if (
            target.hp > 0 &&
            hostile(source, target) &&
            DISTANCE(target, spot) <= weapon.blastRadius + target.radius
        )
            damage(state, target, weapon.damage, source, { kind: 'area', origin: spot, radius: weapon.blastRadius });
    }
    for (const v of state.villages)
        if (
            v.base.hp > 0 &&
            hostile(source, v) &&
            hullDistance(v.base, spot) <= weapon.blastRadius
        )
            damage(worldOf(state), v.base, weapon.baseDamage, source);
    const world = worldOf(state);
    effect(world, 'pulse', spot.x, spot.y, {
        radius: weapon.blastRadius,
        side: 1,
        durationMs: 650,
    });
    // 추가 판을 때린 자리에도 작은 충격파를 남긴다.
    effect(state, 'stamp', source.x, source.y, { radius: 70, side: 1, durationMs: 450 });
    event(world, 'pulse', '', { x: spot.x, y: spot.y });
}
function updatePulseTurret(state, rt, building, mount, weapon) {
    const gun = building.weapon;
    if (gun.slam) gun.slam = TIME.advance(gun.slam);
    const tell = gun.telegraph;
    if (tell) {
        tell.remaining = TIME.advance(tell.remaining);
        tell.remainingMs = TIME.remainingMs(tell.remaining);
        if (!TIME.done(tell.remaining)) return;
        slamPulse(state, rt, mount, weapon, tell);
        delete gun.telegraph;
        gun.slam = TIME.start(weapon.slamMs);
        return;
    }
    gun.fireAcc = TIME.charge(gun.fireAcc, weapon.intervalMs);
    if (!TIME.charged(gun.fireAcc, weapon.intervalMs)) return;
    const target = turretEnemy(state, rt, mount, weapon.range);
    if (!target) return;
    gun.fireAcc = TIME.spend(gun.fireAcc, weapon.intervalMs);
    gun.telegraph = {
        x: target.x,
        y: target.y,
        radius: weapon.blastRadius,
        remaining: TIME.start(weapon.tellMs),
        remainingMs: weapon.tellMs,
        durationMs: weapon.tellMs,
    };
    const player = worldOf(state).villages.find(v => v.id === target.villageId && playerOwned(v));
    if (player) event(player, 'warning', '충격 압착기가 내려찍으려 합니다. 유닛을 물리세요!');
}
function updateTurrets(state, rt) {
    for (const building of state.buildings) {
        const weapon = CONFIG.buildings[building.type].weapon;
        if (!weapon || building.progress < 1) continue;
        const mount = getBuildingPosition(state.base, building, rt.turretMount);
        mount.side = state.factionId === 0 ? 0 : 1;
        mount.factionId = state.factionId ?? 0;
        mount.sourceId = ownerId(state);
        if (weapon.kind === 'pulse') {
            updatePulseTurret(state, rt, building, mount, weapon);
            continue;
        }
        const gun = building.weapon;
        gun.fireAcc = TIME.charge(gun.fireAcc, weapon.intervalMs);
        const target = turretEnemy(state, rt, mount, weapon.range, weapon.minRange);
        if (!target) continue;
        rt.turretTargets.set(building.id, target.id);
        gun.dir = Math.atan2(target.y - mount.y, target.x - mount.x);
        if (!TIME.charged(gun.fireAcc, weapon.intervalMs)) continue;
        const cost = { parts: 0, energy: turretEnergy(state, building, weapon) };
        if (!costAvailable(state, cost)) continue;
        spend(state, cost, 'turret');
        gun.fireAcc = TIME.spend(gun.fireAcc, weapon.intervalMs);
        rt.firedTurrets.add(building.id);
        fireTurret(state, rt, building, mount, target, weapon);
    }
}

function projectileImpact(state, rt, shot, target) {
    const radius = shot.turret && CONFIG.buildings[shot.turret].weapon.splashRadius;
    if (radius) {
        const impact = { x: shot.tx, y: shot.ty };
        rt.spatial.queryCircle(impact.x, impact.y, radius, rt.nearby, -1);
        for (const index of rt.nearby) {
            const enemy = state.units[index];
            if (!hostile(shot, enemy) || enemy.hp <= 0 || !canStrike(rt, impact, enemy, radius))
                continue;
            damage(state, enemy, shot.damage, shot, { kind: 'area', origin: impact, radius });
        }
        for (const v of state.villages)
            if (hostile(shot, v) && canStrike(rt, impact, v.base, radius))
                damage(state, v.base, shot.damage, shot);
        effect(state, 'turret-impact', impact.x, impact.y, {
            turret: shot.turret,
            buildingId: shot.buildingId,
            radius,
            durationMs: 420,
        });
    } else if (target && target.hp > 0) {
        damage(state, target, shot.damage, shot, { kind: 'projectile' });
        if (shot.turret)
            effect(state, 'turret-impact', target.x, target.y, {
                turret: shot.turret,
                buildingId: shot.buildingId,
                radius: target.radius,
                durationMs: 160,
            });
    }
}

function hitStopUnit(unit) {
    if (unit.isCore || !Object.hasOwn(CONFIG.units, unit.type) || unit.hitStopCooldownMs > 0) return;
    unit.hitStopMs = CONFIG.impact.hitStopMs;
    unit.hitStopCooldownMs = CONFIG.impact.hitStopCooldownMs;
}

function impactMass(unit) {
    const mass = CONFIG.units[unit?.type]?.mass ?? 1;
    return mass * unitLevelSize(unitLevelOf(unit ?? {})) ** 2 * (unit?.boss ? CAMPAIGN_BOSS.massMultiplier : 1);
}
function impactStrength(amount) {
    const config = CONFIG.impact;
    return Math.min(config.maxStrength, Math.sqrt(Math.max(0, amount) / config.referenceDamage));
}
function collisionImpulse(mass, speed, targetMass, strength) {
    // Same reduced-mass impulse equation as Rally Frontier KnockbackRules.
    return (1 + CONFIG.impact.restitution) * speed * mass * targetMass / (mass + targetMass) * strength;
}
function recoilUnit(unit, amount, kind) {
    const profile = CONFIG.impact.profiles[kind];
    const mass = impactMass(unit);
    const impulse = collisionImpulse(profile.mass * mass, profile.speed, 1, impactStrength(amount));
    applyImpulseAlong(unit, unit.dir + Math.PI, impulse * CONFIG.impact.recoilFraction);
    hitStopUnit(unit);
}
function applyStrikeImpact(target, amount, source, contact) {
    const strength = impactStrength(amount);
    if (!source) return strength;
    if (contact?.solvedImpulse !== undefined) {
        // ContactSolver already exchanged the planar impulse with both bodies.
        // The lifted body receives only the new vertical component here.
        if (!target.isCore) {
            const lift = contact.solvedImpulse * CONFIG.impact.launch.liftRatio;
            if (lift > 0) unitImpact.applyImpulse(target, { x: 0, y: 0, z: lift });
            hitStopUnit(target);
        }
        return strength;
    }
    const kind = contact?.kind ?? 'projectile';
    if (target.isCore) {
        if (contact?.recoil && Object.hasOwn(CONFIG.units, source.type))
            recoilUnit(source, amount, kind);
        return strength;
    }
    if (!Object.hasOwn(CONFIG.units, target.type)) return strength;
    const profile = CONFIG.impact.profiles[kind];
    const origin = contact?.origin ?? source;
    let dx = target.x - origin.x, dy = target.y - origin.y;
    const distance = Math.hypot(dx, dy);
    // Centered area hits use the approach direction, otherwise a stable per-ID direction.
    if (distance < 1 / FP) {
        dx = target.x - (source.originX ?? source.x);
        dy = target.y - (source.originY ?? source.y);
    }
    const angle = contact?.impulseAngle ?? (Math.hypot(dx, dy) < 1 / FP
        ? (target.id * FOLLOW.goldenAngle) % (Math.PI * 2)
        : Math.atan2(dy, dx));
    const impactDistance = contact?.heightGap ? Math.hypot(distance, contact.heightGap) : distance;
    const falloff = contact?.radius
        ? Math.max(CONFIG.impact.edgeStrength, 1 - impactDistance / (contact.radius + target.radius))
        : 1;
    const mass = profile.mass * (kind === 'melee' || kind === 'charge' ? impactMass(source) : 1);
    const gain = kind === 'burst' ? CONFIG.impact.launch.burstGain : 1;
    const impulse = collisionImpulse(mass, contact?.speed ?? profile.speed, impactMass(target), strength * falloff * gain);
    if (impulse > 0) {
        applyImpulseAlong(target, angle, impulse, kind === 'burst');
        hitStopUnit(target);
        if (contact?.recoil && !source.isCore && Object.hasOwn(CONFIG.units, source.type)) {
            applyImpulseAlong(source, angle + Math.PI, impulse * CONFIG.impact.recoilFraction);
            hitStopUnit(source);
        }
    }
    return strength;
}

function applyImpulseAlong(unit, angle, impulse, launch = false) {
    const { maxSpeed, liftRatio } = CONFIG.impact.launch;
    unitImpact.applyImpulse(unit, {
        x: Math.cos(angle) * impulse,
        y: Math.sin(angle) * impulse,
        z: launch ? Math.min(impulse, impactMass(unit) * maxSpeed) * liftRatio : 0,
    });
}

function attackEffect(state, type, attackKind, sourceId, x, y, details) {
    effect(state, type, x, y, { attackKind, sourceId, side: 1, ...details });
}

function blastHeightGap(origin, target) {
    const height = origin.z ?? 0;
    const bottom = target.z ?? 0;
    return Math.max(bottom - height, height - bottom - (target.isCore ? 0 : 2 * target.radius), 0);
}
function blastReach(radius, heightGap) {
    return Math.sqrt(Math.max(0, radius * radius - heightGap * heightGap));
}

function blastCanHit(rt, origin, target, radius, heightGap, shape) {
    const heightRadius = shape?.heightRadius ?? radius;
    if (heightGap > heightRadius) return false;
    const sliceRadius = blastReach(heightRadius, heightGap);
    if (shape) return bossStrikeTouches(shape, target, sliceRadius) && canStrike(rt, origin, target, Infinity);
    return canStrike(rt, origin, target, sliceRadius + (target.isCore ? 0 : target.radius));
}

function blastAt(state, rt, origin, profile, source, sourceId, pattern = null) {
    const { blastRadius: radius, damage: amount, impulse, kind } = profile;
    const fuse = kind === 'fuse';
    const launch = fuse || profile.launch === true;
    const shape = createBossStrikeShape(pattern);
    const impulseAngle = shape?.shape === 'line' ? shape.angle : undefined;
    queryHostileUnits(rt, source, origin.x, origin.y, (shape?.broadRadius ?? radius) + actorRadiusLimit(state));
    for (const index of rt.nearby) {
        const target = state.units[index];
        if (!target || target.hp <= 0 || !hostile(source, target)) continue;
        const heightGap = blastHeightGap(origin, target);
        if (!blastCanHit(rt, origin, target, radius, heightGap, shape)) continue;
        if (fuse && CONFIG.units[target.type].special?.kind === 'fuse' && !target.special)
            target.fuseQueued = true;
        damage(state, target, amount, source, {
            kind: launch ? 'burst' : 'area', origin, radius, speed: impulse, heightGap,
            impulseAngle,
        });
    }
    for (const v of state.villages) {
        const heightGap = blastHeightGap(origin, v.base);
        if (hostile(source, v) && blastCanHit(rt, origin, v.base, radius, heightGap, shape))
            damage(state, v.base, amount, source);
    }
    attackEffect(state, 'special-impact', kind, sourceId, origin.x, origin.y, {
        z: origin.z ?? 0,
        side: source.side,
        radius,
        durationMs: 520,
        ...(pattern && { patternId: pattern.id, dir: pattern.angle ?? 0 }),
    });
}

function abilityTier(state, unit) {
    return unit.villageId == null
        ? 0
        : Math.min(
              UNIT_GROWTH.specialtyTierCap,
              Math.floor((villageOf(state, unit).upgrades.attackTuning ?? 0) / 2),
          ) +
              trainingBonus(unit.type, unitTrainingRank(villageOf(state, unit), unit.type)).tier;
}
function shapedAttack(type, tier) {
    const base = CONFIG.units[type].special;
    if (!base || !tier) return base;
    if (type === 'artillery') return { ...base, blastRadius: base.blastRadius + 5 * tier };
    if (type === 'charger')
        return { ...base, width: base.width + 4 * tier, impulse: base.impulse + 10 * tier };
    if (type === 'piercer') return { ...base, penetrations: base.penetrations + tier };
    return base;
}
function specialPhase(unit, phase, durationMs) {
    const attack = unit.special;
    attack.phase = phase;
    attack.durationMs = durationMs;
    attack.remaining = TIME.start(durationMs);
    attack.remainingMs = durationMs;
}

function chargeRunEnd(state, rt, unit, angle, distance) {
    const { x, y, radius } = unit;
    const dx = Math.cos(angle) * distance, dy = Math.sin(angle) * distance;
    const hit = rt.motion.contact;
    let end = rt.surface.cast(x, y, dx, dy, radius, null, hit) ? clamp(hit.t, 0, 1) : 1;
    // The warning ends at the first contact along the launch direction. The
    // solver will resolve the rebound or tangent motion once it reaches it.
    for (const { base } of state.villages) {
        const clearance = Math.min(hullDistance(base, unit), radius) - 1 / FP;
        if (clearance < 0 || hullSegmentDistance(base, x, y, x + dx * end, y + dy * end) >= clearance)
            continue;
        let low = 0, high = end;
        while ((high - low) * distance > 1 / FP) {
            const middle = (low + high) / 2;
            if (hullSegmentDistance(base, x, y, x + dx * middle, y + dy * middle) < clearance)
                high = middle;
            else
                low = middle;
        }
        end = low;
    }
    return { x: x + dx * end, y: y + dy * end };
}

function updateChargeLane(state, rt, unit, profile) {
    const attack = unit.special;
    const end = chargeRunEnd(state, rt, unit, attack.angle, profile.distance);
    attack.originX = unit.x;
    attack.originY = unit.y;
    attack.targetX = end.x;
    attack.targetY = end.y;
}

function chargeSpeed() {
    const charge = CONFIG.units.charger.special;
    return charge.distance * 1000 / charge.chargeMs;
}

function startRamMotion(unit) {
    const attack = unit.special;
    const speed = chargeSpeed();
    const mass = impactMass(unit);
    unitImpact.applyImpulse(unit, {
        x: mass * (Math.cos(attack.angle) * speed - (unit.impact?.vxFP ?? 0) / FP),
        y: mass * (Math.sin(attack.angle) * speed - (unit.impact?.vyFP ?? 0) / FP),
    }, speed);
    attack.motorStarted = true;
    unit.action = 'attack';
}

function beginSpecial(state, rt, unit, profile, target) {
    const angle = target ? Math.atan2(target.y - unit.y, target.x - unit.x) : unit.dir;
    let targetX = target?.x ?? unit.x;
    let targetY = target?.y ?? unit.y;
    if (profile.kind === 'charger') {
        const end = chargeRunEnd(state, rt, unit, angle, profile.distance);
        targetX = end.x;
        targetY = end.y;
        if (Math.hypot(targetX - unit.x, targetY - unit.y) < 1) return false;
    }
    const tellMs = unit.fuseQueued ? profile.chainTellMs : profile.tellMs;
    unit.special = {
        kind: profile.kind,
        tier: abilityTier(state, unit),
        originX: unit.x,
        originY: unit.y,
        targetX,
        targetY,
        angle,
        width: profile.width ?? 0,
        radius: profile.blastRadius ?? 0,
    };
    if (profile.kind === 'piercer') {
        rt.surface.advance(
            unit.x,
            unit.y,
            unit.x + Math.cos(angle) * profile.range,
            unit.y + Math.sin(angle) * profile.range,
            0,
            null,
            false,
            rt.motion,
        );
        unit.special.targetX = rt.motion.x;
        unit.special.targetY = rt.motion.y;
    }
    delete unit.fuseQueued;
    unit.dir = angle;
    specialPhase(unit, 'warning', tellMs);
    return true;
}

function releaseSpecial(state, rt, unit, profile) {
    const attack = unit.special;
    if (profile.kind === 'fuse') {
        // 자발적인 자폭은 비치명적인 마지막 피해만으로 처치 보상을 만들지 않는다.
        if (unit.hp > 0) delete unit.lastHitFaction;
        unit.hp = 0;
        delete unit.special;
        const multiplier = hasBoardEcology(state) || (unit.villageId != null && playerOwned(villageOf(state, unit))) ? unitDamageMultiplier(state, unit) : 1;
        blastAt(state, rt, { x: unit.x, y: unit.y, z: unit.z ?? 0 },
            { ...profile, damage: profile.damage * multiplier }, unit, unit.id);
        // The body is consumed by its own blast at this exact position and height.
        const start = rt.fuseFlightStarts.get(unit.id);
        if (start) {
            recordPresentationEnd(state, 'unit', { ...unit }, start,
                state.elapsedMs - TIME.stepMs, state.elapsedMs);
            rt.landings.delete(unit.id);
        }
        // Keep the consumed body's altitude for this tick's defeat effects.
        delete unit.impact;
        return;
    }
    if (profile.kind === 'charger') {
        updateChargeLane(state, rt, unit, profile);
        if (Math.hypot(attack.targetX - unit.x, attack.targetY - unit.y) < 1) {
            specialPhase(unit, 'recover', profile.recoverMs);
            return;
        }
    }
    const { angle, targetX, targetY } = attack;
    unit.specialCooldown = TIME.start(profile.cooldownMs);
    attackEffect(state, 'special-launch', profile.kind, unit.id, unit.x, unit.y, {
        z: unit.z ?? 0,
        side: unit.side,
        tx: targetX,
        ty: targetY,
        dir: angle,
        radius: profile.blastRadius ?? profile.width / 2,
        durationMs: 260,
    });
    if (profile.kind === 'piercer') {
        const pad = profile.width / 2 + actorRadiusLimit(state);
        rt.spatial.queryRect(
            Math.min(unit.x, targetX) - pad,
            Math.min(unit.y, targetY) - pad,
            Math.max(unit.x, targetX) + pad,
            Math.max(unit.y, targetY) + pad,
            rt.nearby,
            -1,
        );
        const targets = [
            ...rt.nearby.map((i) => state.units[i]),
            ...state.villages.map((v) => v.base),
        ]
            .filter(
                (t) =>
                    hostile(unit, t) &&
                    t.hp > 0 &&
                    distanceToAttackSegment(t, unit.x, unit.y, targetX, targetY) <=
                        profile.width / 2 &&
                    rt.field.segmentClear(unit.x, unit.y, t.x, t.y, 0, null, true, 0),
            )
            .sort((a, b) => DISTANCE(a, unit) - DISTANCE(b, unit) || a.id - b.id);
        for (const t of targets.slice(0, profile.penetrations))
            damage(
                state,
                t,
                profile.damage * unitDamageMultiplier(state, unit),
                unit,
                { kind: 'pierce' },
            );
        recoilUnit(unit, profile.damage, 'pierce');
        effect(state, 'pierce', unit.x, unit.y, {
            sourceId: unit.id,
            side: unit.side,
            tx: targetX,
            ty: targetY,
            width: profile.width,
            durationMs: 200,
        });
        specialPhase(unit, 'recover', profile.recoverMs);
        return;
    }
    if (profile.kind === 'charger') {
        attack.hitIds = [];
        specialPhase(unit, 'charge', profile.chargeMs);
        startRamMotion(unit);
        return;
    }
    const target = { id: null, x: targetX, y: targetY };
    recoilUnit(unit, profile.damage, 'area');
    launchProjectile(
        state,
        unit,
        target,
        profile.damage * unitDamageMultiplier(state, unit),
        { speed: 0, radius: profile.shellRadius, durationMs: profile.flightMs },
        {
            special: 'artillery',
            tier: attack.tier ?? 0,
            sourceId: unit.id,
            originX: unit.x,
            originY: unit.y,
            blastRadius: profile.blastRadius,
            flightRemaining: TIME.start(profile.flightMs),
        },
    );
    specialPhase(unit, 'recover', profile.recoverMs);
}

function updateSpecialAttacks(state, rt) {
    for (const unit of state.units) {
        if (unit.specialCooldown) unit.specialCooldown = TIME.advance(unit.specialCooldown);
        const attack = unit.special;
        if (!attack || (unit.hp <= 0 && attack.kind !== 'fuse')) continue;
        const profile = shapedAttack(unit.type, attack.tier ?? 0);
        if (attack.kind === 'fuse') {
            // The attached fuse follows the body when an earlier blast shoves it.
            attack.originX = attack.targetX = unit.x;
            attack.originY = attack.targetY = unit.y;
        }
        if (attack.phase === 'warning' && attack.kind === 'charger' &&
            (attack.originX !== unit.x || attack.originY !== unit.y)) updateChargeLane(state, rt, unit, profile);
        const landingCharge = attack.phase === 'charge' && rt.landedThisTick.has(unit.id);
        if ((unit.hitStopMs > 0 || isAirborne(unit) || landingCharge) && attack.kind !== 'fuse') {
            continue;
        }
        attack.remaining = TIME.advance(attack.remaining);
        attack.remainingMs = TIME.remainingMs(attack.remaining);
        if (!TIME.done(attack.remaining)) continue;
        if (attack.phase === 'warning') {
            releaseSpecial(state, rt, unit, profile);
        } else if (attack.phase === 'charge') {
            delete attack.hitIds;
            delete attack.motorStarted;
            specialPhase(unit, 'recover', profile.recoverMs);
            unitImpact.capGroundVelocity(unit);
        } else {
            delete unit.special;
        }
    }
    // Every queued fuse and every eligible unit advances independently.
    for (const unit of state.units)
        if (unit.fuseQueued) beginSpecial(state, rt, unit, CONFIG.units[unit.type].special, null);
    for (const unit of rt.live) {
        const profile = shapedAttack(unit.type, abilityTier(state, unit));
        if (!profile || unit.hp <= 0 || unit.special || unit.specialCooldown || staggered(unit) || isAirborne(unit) || unit.hitStopMs > 0 ||
            (unit.villageId != null && !TIME.done(villageOf(state, unit).recallRemaining)))
            continue;
        const target = combatTarget(state, rt, unit);
        const fuse = profile.kind === 'fuse';
        const reach = profile.range;
        if (!target || !hostile(unit, target) || (fuse && !target.isCore && !sharesBodyHeight(unit, target)) ||
            (profile.minRange && DISTANCE(unit, target) < profile.minRange)) continue;
        if (!canStrike(rt, unit, target, reach)) continue;
        beginSpecial(state, rt, unit, profile, fuse ? null : target);
    }
}

function bossPatternTarget(state, rt, unit, range) {
    queryHostileUnits(rt, unit, unit.x, unit.y, range);
    let nearest = null;
    let distance = range;
    const consider = (target) => {
        if (target.hp <= 0 || !hostile(unit, target)) return;
        const gap = target.isCore ? hullDistance(target, unit) : DISTANCE(unit, target);
        if (gap > distance || (gap === distance && nearest && target.id >= nearest.id)) return;
        if (!withinCombatArea(state, unit, target) || !canStrike(rt, unit, target, range)) return;
        nearest = target;
        distance = gap;
    };
    for (const index of rt.nearby) consider(state.units[index]);
    for (const village of state.villages) consider(village.base);
    return nearest?.isCore ? hullExterior(nearest, unit) : nearest;
}

function updateBossPatterns(state, rt) {
    if (!rt.bossUnits.length || !isOpenCampaign(state)) return;
    for (const unit of rt.bossUnits) {
        if (unit.hp <= 0) {
            delete unit.bossAction;
            continue;
        }
        stepBossPatterns(unit, bossPatternsFor(unit.type), TIME, {
            grounded: !isAirborne(unit),
            targetInReach(range) {
                return bossPatternTarget(state, rt, unit, range);
            },
            strike(area) {
                const origin = { x: area.x, y: area.y, z: 0 };
                blastAt(state, rt, origin, {
                    kind: BOSS_PATTERN_EFFECT,
                    blastRadius: area.radius,
                    damage: area.damage * unitDamageMultiplier(state, unit),
                    impulse: area.impulse,
                    launch: true,
                }, unit, unit.id, area);
                event(state, 'pulse', '', { x: origin.x, y: origin.y });
            },
        });
    }
}

function advanceLob(state, rt, shell) {
    const profile = shapedAttack('artillery', shell.tier ?? 0);
    const x = shell.x, y = shell.y, ageMs = shell.ageMs;
    shell.flightRemaining = TIME.advance(shell.flightRemaining);
    shell.ageMs = TIME.elapsedMs(shell.flightRemaining, shell.durationMs);
    const progress = shell.ageMs / shell.durationMs;
    shell.x = shell.originX + (shell.tx - shell.originX) * progress;
    shell.y = shell.originY + (shell.ty - shell.originY) * progress;
    if (TIME.done(shell.flightRemaining)) {
        recordPresentationEnd(
            state, 'shot', { ...shell }, { ...shell, x, y, ageMs },
            state.elapsedMs - TIME.stepMs, state.elapsedMs,
        );
        blastAt(
            state,
            rt,
            { x: shell.tx, y: shell.ty },
            { ...profile, damage: shell.damage },
            shell,
            shell.sourceId,
        );
    }
}

function updateCombat(state, rt, dtMs) {
    // Snapshot eligibility before applying hits; a same-tick strike does not unfairly
    // cancel an already-ready opposing strike just because of array iteration order.
    const locks = rt.combatLocks;
    locks.clear();
    for (const unit of rt.live) {
        const stopped = unit.hitStopMs > 0;
        const stagger = staggered(unit) || isAirborne(unit);
        if (stopped || stagger) locks.set(unit.id, stopped ? 1 : 2);
    }
    for (const unit of rt.live) {
        if (unit.type === 'worker' || unit.hp <= 0) continue;
        const def = CONFIG.units[unit.type];
        const lock = locks.get(unit.id) ?? 0;
        if (unit.type === 'repair' && !lock) {
            unit.fireAcc = TIME.charge(unit.fireAcc, def.attackIntervalMs);
            const t = combatTarget(state, rt, unit);
            const fieldBoss = unit.boss && unit.villageId == null;
            const v = fieldBoss ? null : villageOf(state, unit);
            if (
                t &&
                !hostile(unit, t) &&
                t.hp < t.maxHp &&
                (v ? v.resources.energy >= def.heal.energy && TIME.done(v.recallRemaining) : sameFieldGroup(unit, t)) &&
                TIME.charged(unit.fireAcc, def.attackIntervalMs) &&
                canStrike(rt, unit, t, def.range + (t.isCore ? 0 : t.radius) + unit.radius)
            ) {
                if (v) spend(v, { parts: 0, energy: def.heal.energy }, 'repair');
                const healing = v
                    ? repairUnitAmount(v, unit.type, unitLevelOf(unit))
                    : def.heal.amount * unitLevelPower(unitLevelOf(unit));
                const report = unit.side === 0 && battleReport(state);
                if (report) report.healed += Math.min(t.maxHp - t.hp, healing);
                t.hp = Math.min(t.maxHp, t.hp + healing);
                unit.fireAcc = TIME.spend(unit.fireAcc, def.attackIntervalMs);
                unit.attackMs = 180;
                effect(state, 'repair-beam', unit.x, unit.y, {
                    sourceId: unit.id,
                    tx: t.x,
                    ty: t.y,
                    side: unit.side,
                    durationMs: 250,
                });
            }
        }
        if (!unit.special && def.damage) {
            // Recover cooldown while moving or being knocked back. Only the local hit stop pauses it.
            if (lock !== 1) unit.fireAcc = TIME.charge(unit.fireAcc, def.attackIntervalMs);
            if (lock) continue;
            const target = combatTarget(state, rt, unit);
            if (
                target &&
                hostile(unit, target) &&
                (def.range > 50 || target.isCore || sharesBodyHeight(unit, target)) &&
                !(unit.villageId != null && !TIME.done(villageOf(state, unit).recallRemaining))
            ) {
                const reach = unitRange(state, unit) + unit.radius + (target.isCore ? 0 : target.radius);
                if (
                    TIME.charged(unit.fireAcc, def.attackIntervalMs) &&
                    canStrike(rt, unit, target, reach + 4)
                ) {
                    unit.fireAcc = TIME.spend(unit.fireAcc, def.attackIntervalMs);
                    fire(state, unit, target);
                }
            }
        }
    }
    rt.turretTargets.clear();
    rt.firedTurrets.clear();
    for (const v of state.villages) if (v.base.hp > 0) updateTurrets(v, rt);
    for (const projectile of state.projectiles) {
        if (projectile.special === 'artillery') {
            advanceLob(state, rt, projectile);
            continue;
        }
        const x = projectile.x, y = projectile.y, tx = projectile.tx, ty = projectile.ty, ageMs = projectile.ageMs;
        projectile.ageMs += dtMs;
        const target = rt.idMap.get(projectile.targetId);
        if (target && target.hp > 0) {
            const aim = target.isCore ? hullExterior(target, projectile) : target;
            projectile.tx = aim.x;
            projectile.ty = aim.y;
        }
        const distance = Math.hypot(projectile.tx - projectile.x, projectile.ty - projectile.y);
        const travel = (projectile.speed * dtMs) / 1000;
        const hit = distance <= travel + (target?.isCore ? 0 : target?.radius || 0) + 3;
        if (!hit) {
            projectile.x += ((projectile.tx - projectile.x) / distance) * travel;
            projectile.y += ((projectile.ty - projectile.y) / distance) * travel;
        }
        if (hit || projectile.ageMs >= projectile.durationMs) {
            // The combat rule resolves hits on this tick boundary. The presentation ends at
            // its resolved aim point (core hull or unit); never mutate the gameplay source before damage.
            const end = hit ? { ...projectile, x: projectile.tx, y: projectile.ty } : { ...projectile };
            recordPresentationEnd(
                state, 'shot', end, { ...projectile, x, y, tx, ty, ageMs },
                state.elapsedMs - dtMs, state.elapsedMs,
            );
        }
        if (hit) {
            projectileImpact(state, rt, projectile, target);
            projectile.ageMs = projectile.durationMs;
        }
    }
    state.projectiles = state.projectiles.filter(
        (projectile) => projectile.ageMs < projectile.durationMs,
    );
    updateSpecialAttacks(state, rt);
}
function awaitingFuseBurst(unit) {
    return unit.fuseQueued || unit.special?.kind === 'fuse';
}

function isAirborneCorpse(unit) {
    return unit.hp <= 0 && unit.rewarded === true && unit.impact?.vzFP !== undefined && isAirborne(unit);
}

function pruneSalvage(state) {
    const exhausted = new Set();
    state.nodes = state.nodes.filter((node) => {
        if (!hasSalvage(node)) {
            exhausted.add(node.id);
            node.carriers.length = 0;
        }
        return presentSalvage(node);
    });
    if (exhausted.size)
        for (const unit of state.units)
            if (exhausted.has(unit.nodeId)) unit.nodeId = null;
}

function dropUnitLoot(state, unit) {
    const baseLoot = CONFIG.units[unit.type].loot ?? OPEN_WORLD.baseLoot;
    const level = unitLevelOf(unit);
    addNode(state, unit.x, unit.y, unit.loot ?? (hasBoardEcology(state) ? worldLoot(level, baseLoot) : baseLoot));
}

function cleanDeaths(state, rt) {
    const rules = rulesOf(state);
    const ecology = hasBoardEcology(state) ? boardRecord(state).ecology : null;
    for (const unit of state.units) {
        if (unit.hp > 0 || unit.rewarded || awaitingFuseBurst(unit)) continue;
        unit.rewarded = true;
        delete unit.special;
        if (unit.spawnOrigin && ecology) {
            fieldDeath(boardDefinition(state), ecology, unit.spawnOrigin, unit.id, state.elapsedMs);
            // The population slot is free as soon as the kill is credited. Only
            // the body remains until landing, and no longer owns that spawn slot.
            if (isAirborneCorpse(unit)) delete unit.spawnOrigin;
        }
        if (unit.type === 'worker') dropWorkerCargo(state, unit);
        const { victim, killer, loot } = rules.killOutcome(state, unit);
        if (victim) victim.stats.losses++;
        if (killer) {
            killer.stats.kills++;
            rollUnitChip(killer, unit);
        }
        if (loot) dropUnitLoot(state, unit);
        effect(state, 'kill', unit.x, unit.y, {
            z: unit.z ?? 0,
            side: unit.side,
            radius: unit.radius,
            durationMs: 600,
        });
        if (periodDue(state, TIMING.killSoundIntervalMs))
            event(state, 'kill', '', { x: unit.x, y: unit.y, side: unit.side });
    }
    state.units = state.units.filter((unit) => {
        if (unit.hp > 0 || awaitingFuseBurst(unit) || isAirborneCorpse(unit)) return true;
        const start = rt.landings.get(unit.id);
        if (start) recordPresentationEnd(state, 'unit', { ...unit }, start,
            state.elapsedMs - TIME.stepMs, state.elapsedMs);
        return false;
    });
    pruneSalvage(state);
    if (rules.judgeOutcome(state)) return;
    for (const v of state.villages.filter(v => !playerOwned(v))) {
        if (v.base.hp > 0) continue;
        if (ecology && v.villageSlot != null)
            villageDeath(boardDefinition(state), ecology, v.villageSlot, v.id, state.elapsedMs);
        const gate = GATES[v.gate];
        if (rules.dropsVillageLoot(v))
            addNode(state, v.base.x, v.base.y, villageLoot(v));
        if (rules.regions && (gate || v.giant) && !state.clearedRegions.includes(v.board)) {
            state.clearedRegions.push(v.board);
            if (onPlayerBoard(state)) state.base.route = null;
            event(
                state,
                'unlock',
                v.name + ' 격파 · 지역 거점 격파',
                { regionCleared: true },
            );
        }
        for (const unit of state.units)
            if (owned(v, unit) && unit.type === 'worker') dropWorkerCargo(state, unit);
        state.units = state.units.filter((unit) => {
            if (unit.villageId !== v.id) return true;
            if (!isAirborneCorpse(unit)) return false;
            unit.villageId = null;
            return true;
        });
        const guns = new Set(v.buildings.map((b) => b.id));
        state.projectiles = state.projectiles.filter((p) => !guns.has(p.buildingId));
        if (ecology) ecology.dormantProjectiles = ecology.dormantProjectiles.filter((p) => !guns.has(p.buildingId));
        state.villages = state.villages.filter((other) => other !== v);
        if (state.combatAlerts) delete state.combatAlerts['village:' + v.id];
    }
}

export function stepGame(state, commands = [], dtMs = TIME.stepMs, profile = null) {
    const rules = rulesOf(state);
    if (state?.schema !== rules.schema(state)) throw new Error('올바른 게임 상태가 아닙니다.');
    if (Math.abs(dtMs - TIME.stepMs) > 0.0001)
        throw new Error('시뮬레이션은 CONFIG.tickRate의 고정 시간 간격으로 실행해야 합니다.');
    // Keep the SDK boundary aligned while the final predicted result becomes confirmed.
    if (rules.ticksAfterFinish && state.status === 'finished') {
        state.tick++;
        state.elapsedMs = TIME.tickToMs(state.tick);
        beginPresentationTick(state);
        return state;
    }
    if(rules.multiplayer && state.multiplayer.region) {
        const m=state.multiplayer;
        if(!hasMultiplayerRegionAuthority(state)) {
            if(m.deferredCommands.length+commands.length>4096)throw new Error('Region boundary input queue exceeded');
            commands.forEach((command,index)=>m.deferredCommands.push({tick:state.tick,epoch:m.region.epoch,index,command}));
            m.held=true;state.tick++;state.elapsedMs=TIME.tickToMs(state.tick);state.revision++;return state;
        }
        m.held=false;
        commands=[...m.deferredCommands.map(c=>c.command),...commands];m.deferredCommands=[];
    }
    for (const command of commands) rules.command(state, command);
    if (state.status !== 'playing') return state;
    state.tick++;
    state.elapsedMs = TIME.tickToMs(state.tick);
    state.revision++;
    if (rules.multiplayer) {
        const players=state.multiplayer.players.map(p=>multiplayerPlayer(state,p.id));
        const boards=[...new Set(players.map(p=>p.boardId))].sort((a,b)=>a-b);
        for (const id of boards) withBoard(state,id,()=>stepBoard(state,dtMs,profile));
        for (const player of players) withBoard(state,player.boardId,()=>updatePortalTravel(player));
    } else if (isOpenCampaign(state)) {
        // Only the player's current board advances. Other boards retain their state;
        // NPC activity never expands the player-centered simulation neighborhood.
        stepBoard(state, dtMs, profile);
        if(state.status==='playing') updatePortalTravel(state);
    } else stepBoard(state, dtMs, profile);
    return state;
}

function stepBoard(state, dtMs, profile) {
    // Injected observation only. Clock readings never enter authoritative state.
    let stamp = profile?.now();
    const mark = (name) => {
        if (!profile) return;
        const now = profile.now();
        profile.stage(name, now - stamp);
        stamp = now;
    };
    beginPresentationTick(state);
    let chunks = null;
    if (hasBoardEcology(state)) {
        chunks = activateNeighborhood(state);
        serviceOpenBoard(state, false, chunks);
    }
    mark('simWake');
    for (const v of state.villages) v.recallRemaining = TIME.advance(v.recallRemaining);
    const stopped = [];
    for (const unit of state.units) {
        if (unit.hitStopMs > 0) stopped.push(unit);
        else {
            unit.hitMs = Math.max(0, unit.hitMs - dtMs);
            unit.attackMs = Math.max(0, unit.attackMs - dtMs);
        }
        if (unit.hitStopCooldownMs > 0) unit.hitStopCooldownMs = Math.max(0, unit.hitStopCooldownMs - dtMs);
        if (unit.slowRemaining) unit.slowRemaining = TIME.advance(unit.slowRemaining);
    }
    if (hasBoardEcology(state)) for (const v of state.villages) v.base.hitMs = Math.max(0, (v.base.hitMs || 0) - dtMs);
    else state.base.hitMs = Math.max(0, (state.base.hitMs || 0) - dtMs);
    for (const fx of state.effects) {
        const ageMs = fx.ageMs;
        fx.ageMs += dtMs;
        if (fx.ageMs >= fx.durationMs && ageMs < fx.durationMs) {
            recordPresentationEnd(
                state, 'effect', { ...fx, ageMs: fx.durationMs }, { ...fx, ageMs },
                state.elapsedMs - dtMs, state.elapsedMs - dtMs + fx.durationMs - ageMs,
            );
        }
    }
    state.effects = state.effects.filter((fx) => fx.ageMs < fx.durationMs);
    mark('simTimers');
    if ((chunks || rulesOf(state).expedition) && periodDue(state,TIMING.depositIntervalMs)) refillDeposits(state, chunks);
    for (const v of state.villages) {
        if (rulesOf(state).multiplayer && playerOwned(v) && v.status === 'defeat') continue;
        updateEconomy(v);
        if (v.id && !playerOwned(v)) v.policyAcc = TIME.every(v.policyAcc, TIMING.settlementPolicyMs, () => settlementPolicy(v));
    }
    mark('simEconomy');
    const rt = runtime(state);
    buildSpatial(state, rt);
    mark('simSpatial');
    const updateAI=()=> {
        think(state, rt);
        for (const v of state.villages) if (v.order.type === 'attack') planAttackAdvance(v, rt);
        discoverVillages(state);
    };
    if(rulesOf(state).multiplayer) { if(periodDue(state,TIMING.aiIntervalMs))updateAI(); }
    else state.aiAcc=TIME.every(state.aiAcc,TIMING.aiIntervalMs,updateAI);
    mark('simAI');
    heavyCargo(state, rt, dtMs);
    moveBodies(state, rt, dtMs);
    mark('simMovement');
    updateCombat(state, rt, dtMs);
    updateBossPatterns(state, rt);
    mark('simCombat');
    // Newly hit units retain the full stop into the next step.
    for (const unit of stopped) unit.hitStopMs = Math.max(0, unit.hitStopMs - dtMs);
    for (const hazard of rulesOf(state).hazards) hazard.update(state);
    cleanDeaths(state, rt);
    if (chunks) settleNeighborhood(state, (u) => assignWorkerNode(state, u));
    mark('simCleanup');
}

function productionEconomy(state, counts, queued, targets) {
    const { factories, freeSlots, openCapacity, offers } = productionPlan(
        state,
        counts,
        queued,
        targets,
    );
    const nextUnit = state.productionPaused ? null : (offers[0] ?? null);
    const nextCost = nextUnit ? CONFIG.units[nextUnit].cost : null;
    const canStart = freeSlots > 0 && nextCost;
    const budget = productionBudget(state, nextUnit);
    const { reserveParts } = budget;
    const partsShort = canStart ? Math.max(0, nextCost.parts + reserveParts - state.resources.parts) : 0;
    const energyShort = canStart ? Math.max(0, nextCost.energy - state.resources.energy) : 0;
    let waitingCode = 'ready';
    let waitingReason = '병종 비율에 맞춰 자동 생산';
    if (populationOf(counts) >= capacity(state)) {
        waitingCode = 'full';
        waitingReason = '정원 도달 또는 초과 · 추가 생산 대기';
    } else if (state.productionPaused) {
        waitingCode = 'paused';
        waitingReason = state.queue.length
            ? '자동 생산 일시정지 · 예약된 병력은 완성됩니다'
            : '자동 생산 일시정지';
    } else if (!factories) {
        waitingCode = 'no-factory';
        waitingReason = '생산 소켓이 필요합니다';
    } else if (!openCapacity) {
        waitingCode = 'full';
        waitingReason = '정원 도달 · 마을을 증축하세요';
    } else if (!nextUnit) {
        waitingCode = 'no-request';
        waitingReason = '현재 병종 비율에 필요한 생산 요청이 없습니다';
    } else if (!freeSlots) {
        waitingCode = 'active';
        waitingReason = `${state.queue.length}기 자동 생산 중 · 빈 소켓 대기`;
    } else if (partsShort && reserveParts && state.resources.parts >= nextCost.parts) {
        waitingCode = 'growth-reserve';
        waitingReason = `성장 시설·연구용 부품 ${reserveParts}개 확보 중`;
    } else if (partsShort || energyShort) {
        waitingCode =
            partsShort && energyShort ? 'parts-and-energy' : partsShort ? 'parts' : 'energy';
        const shortages = [];
        if (partsShort) shortages.push(`부품 ${partsShort}`);
        if (energyShort) shortages.push(`전류 ${energyShort}`);
        waitingReason = `${CONFIG.units[nextUnit].name} 대기 · ${shortages.join(' · ')} 부족`;
    }
    if (populationOf(counts) < capacity(state) && state.queue.some((q) => TIME.done(q.time))) {
        waitingCode = 'exit';
        waitingReason = '출구가 막혀 완성 유닛 대기';
    }
    const queuedRate = state.queue.reduce(
        (rate, item) =>
            rate +
            (item.emergency ? 0 : CONFIG.units[item.type].cost.energy * 1000) / item.durationMs,
        0,
    );
    const pendingRate = state.productionPaused
        ? 0
        : offers
              .slice(0, freeSlots)
              .reduce(
                  (rate, type) =>
                      rate +
                      (CONFIG.units[type].cost.energy * 1000) / productionDuration(state, type),
                  0,
              );
    return {
        waitingCode,
        waitingReason,
        nextUnit,
        ...budget,
        partsShort,
        energyShort,
        productionDemandPerSecond: queuedRate + pendingRate,
    };
}

function turretTarget(runtime, building) {
    const target = runtime?.idMap.get(runtime.turretTargets.get(building.id));
    return target?.hp > 0 ? target : null;
}

function turretPowerDemand(state) {
    const rt = RUNTIMES.get(boardRuntimeKey(state));
    let turretCount = 0;
    let turretCapacityPerSecond = 0;
    let turretDemandPerSecond = 0;
    for (const building of state.buildings) {
        const weapon = CONFIG.buildings[building.type].weapon;
        if (!weapon || building.progress < 1) continue;
        const demand = (turretEnergy(state, building, weapon) * 1000) / weapon.intervalMs;
        turretCount++;
        turretCapacityPerSecond += demand;
        if (turretTarget(rt, building)) turretDemandPerSecond += demand;
    }
    return { turretCount, turretCapacityPerSecond, turretDemandPerSecond };
}

export function getTurretStatus(state, buildingId) {
    const building = state.buildings.find((item) => item.id === buildingId);
    const baseWeapon = CONFIG.buildings[building?.type]?.weapon;
    if (!baseWeapon) return { code: 'missing', reason: '포탑을 선택하세요.' };
    const weapon = { ...baseWeapon, energy: turretEnergy(state, building, baseWeapon), damage: baseWeapon.kind === 'pulse' ? baseWeapon.damage :
        turretDamage(state, building.type, facilityLevel(building)) };
    const position = getBuildingPosition(state.base, building);
    const energyPerSecond = (weapon.energy * 1000) / weapon.intervalMs;
    const result = { weapon, position, energyPerSecond };
    if (building.progress < 1) return { ...result, code: 'building', reason: '건설 중' };
    const rt = RUNTIMES.get(boardRuntimeKey(state));
    if (rt?.firedTurrets.has(building.id)) return { ...result, code: 'active', reason: '사격 중' };
    if (!turretTarget(rt, building))
        return { ...result, code: 'idle', reason: '사거리 내 적 없음' };
    if (state.resources.energy < weapon.energy)
        return { ...result, code: 'no-power', reason: '전류 부족' };
    return { ...result, code: 'charging', reason: '다음 사격 준비' };
}

export function getView(state) {
    const counts = unitCounts(state);
    const population = populationOf(counts);
    const cap = capacity(state);
    const reserved = state.queue.length;
    const queued = queuedCounts(state);
    const targets = productionTargets(state);
    const production = productionEconomy(state, counts, queued, targets);
    const centralGuards = state.units.reduce(
        (n, unit) => n + (unit.campId === 'central' && unit.hp > 0 ? 1 : 0),
        0,
    );
    const centralCamp = centralGuards
        ? { x: CONFIG.camps.central.x, y: CONFIG.camps.central.y, remaining: centralGuards }
        : null;
    let objective;
    const fixedObjective = rulesOf(state).objective;
    if (fixedObjective) objective = fixedObjective;
    else if (isOpenCampaign(state) && getCampaignBoard(state) === 0 && !state.research.expansion) {
        if (!countBuilt(state, 'rapidTurret')) objective = '다이오드 속사포를 먼저 건설하세요.';
        else if (!state.stats.kills) objective = '마을을 이동시켜 작은 적 무리를 사냥하세요.';
        else objective = '일꾼이 회수한 부품으로 시설과 병력을 키우세요.';
    } else if (rulesOf(state).expedition && state.unlockedBoard > 0)
        objective = CONFIG.boards[getCampaignBoard(state)].name + ' · 자유롭게 탐험하고 부품과 병종 칩을 모으세요.';
    else if (state.stats.kills === 0)
        objective = '앞쪽 적 병사를 공격하세요. 일꾼이 전리품을 회수합니다.';
    else if (!state.research.expansion)
        objective = '부품 100으로 정원 확장을 연구해 병력 상한을 늘리세요.';
    else if (centralCamp && !state.clearedRegions.includes(0))
        objective = '중앙 방어대를 정찰하세요. 부품으로 병력과 연구를 키운 뒤 다시 공격하세요.';
    else objective = '원거리 병사를 생산하고 기초 원정을 완료하세요.';
    const workers = state.units.filter(
        (unit) => owned(state, unit) && unit.type === 'worker' && unit.hp > 0,
    );
    const workerMap = new Map(workers.map((unit) => [unit.id, unit]));
    const availableNodes = state.nodes.filter(hasSalvage);
    const activeNodes = new Set(availableNodes.map((node) => node.id));
    let partsInTransit = workers.reduce((sum, unit) => sum + unit.carry, 0);
    for (const node of availableNodes) {
        if (node.force <= 1 || node.carriers.length < node.force) continue;
        if (assembledCrew(node, workerMap)) partsInTransit += node.parts;
    }
    const { intervalMs, energyPerHub } = CONFIG.repair;
    const repairDemandPerSecond = (requestedRepairHubs(state) * energyPerHub * 1000) / intervalMs;
    const turrets = turretPowerDemand(state);
    const economy = {
        ...powerSources(state),
        ...production,
        ...turrets,
        recentRates: recentRates(state),
        recentEnergyWindowMs: CONFIG.economy.energyWindowMs,
        repairDemandPerSecond,
        demandPerSecond:
            production.productionDemandPerSecond +
            repairDemandPerSecond +
            turrets.turretDemandPerSecond,
        partsInTransit,
        workingWorkers: workers.filter((unit) => unit.carry > 0 || activeNodes.has(unit.nodeId))
            .length,
        workersTotal: workers.length,
    };
    economy.recentEnergySpentPerSecond =
        economy.recentRates.production + economy.recentRates.turret + economy.recentRates.repair;
    const queue = state.queue.map(({ type, durationMs, remainingMs }) => ({
        type,
        durationMs,
        remainingMs,
    }));
    const duelViewer = rulesOf(state).sight ? (state.world ? state : primaryPlayer(state)) : null;
    const duelObservers = duelViewer && state.units.filter(
        (unit) => unit.villageId === duelViewer.id && unit.hp > 0,
    );
    return {
        population,
        cap,
        reserved,
        counts,
        queuedCounts: queued,
        queue,
        unlockedTypes: unlockedTypes(state),
        productionStatus: production.waitingReason,
        objective,
        centralCamp,
        regionName: isOpenCampaign(state) ? CONFIG.boards[getCampaignBoard(state)].name : getWorldMap(state).boards[Math.max(0, boardAt(state, state.base.x))].name,
        ratioTotal: Object.values(state.ratios).reduce((a, b) => a + b, 0),
        targets,
        energyPerSecond: economy.powerPerSecond,
        economy,
        enemyCount: state.units.filter((unit) => unit.hp > 0 && (rulesOf(state).sight
            ? hostile(state, unit) && visibleInDuel(unit, duelViewer, duelObservers)
            : unit.side === 1 && (!rulesOf(state).expedition || getCampaignBoard(state, unit.x) === getCampaignBoard(state)))).length,
        merges: Object.keys(RECIPES).map((type) => {
            const { chosen, ...p } = mergePlan(state, type);
            if (p.recipe.worker) p.workerFloor = workforceTarget(state);
            if (p.ok) {
                p.outputHp = unitMaxHp(state, type, true, recruitUnitLevel(state));
                p.inputHp = chosen.reduce((sum, unit) => sum + unit.maxHp, 0);
            }
            return p;
        }),
        workforceFloor: workforceFloor(state),
        workforceTarget: workforceTarget(state),
        workforceMinRatio: Math.ceil((workforceFloor(state) * 100) / capacity(state)),
        canCheckpoint: false,
        completed: false,
    };
}

export function snapshotGame(state) {
    if (worldOf(state).multiplayer) throw new Error('Multiplayer world is not a campaign save');
    const { effects, events, ...authoritative } = state;
    const snapshot = JSON.parse(JSON.stringify(authoritative));
    if (snapshot.openWorld) for (const record of snapshot.openWorld.boards) if (record) delete record.effects;
    if (PORTAL_TRAVEL.has(state)) {
        const player = snapshot.openWorld ? snapshot.openWorld.boards[snapshot.openWorld.currentBoardId].villages[0] : snapshot.villages[0];
        setBaseDestination(player.base);
        player.order = { type: 'follow', x: player.base.x, y: player.base.y, targetId: null };
        player.recallRemaining = 0;
    }
    return snapshot;
}
function assertFinite(value, name, min = -Infinity, max = Infinity) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
        throw new Error(`저장 데이터 오류: ${name}`);
}

function assertRemaining(value, name, maxMs, minimum = 0) {
    assertFinite(value, name, minimum, TIME.start(maxMs));
    if (!Number.isInteger(value)) throw new Error(`저장 데이터 오류: ${name}`);
}

function validLeveledUnit(unit) {
    return Object.hasOwn(CONFIG.units, unit.type) && unit.fusionRank === undefined &&
        validUnitLevel(unit.level) &&
        unit.radius === CONFIG.units[unit.type].radius * unitBodyScale(unit.level, unit.boss);
}
function validateUnitAltitude(unit) {
    const z = unit.z === undefined ? 0 : unit.z;
    assertFinite(z, 'unit.z', 0, Number.MAX_SAFE_INTEGER / FP);
    if (Math.abs(z * FP - Math.round(z * FP)) > 1e-6)
        throw new Error('저장된 공중 높이가 잘못되었습니다.');
    const vzFP = unit.impact?.vzFP;
    if (vzFP !== undefined) {
        const maxLift = Math.round(CONFIG.impact.launch.maxSpeed * FP * CONFIG.impact.launch.liftRatio);
        assertFinite(vzFP, 'impact.vzFP', Number.MIN_SAFE_INTEGER, maxLift);
        if (!Number.isSafeInteger(vzFP) || (z === 0 && vzFP <= 0))
            throw new Error('저장된 수직 속도가 잘못되었습니다.');
    } else if (z > 0) {
        throw new Error('저장된 공중 병력의 충격 상태가 없습니다.');
    }
}

function validateEnemyAction(unit, nextId, maxX = CONFIG.worldWidth, maxY = 1500) {
    validateUnitAltitude(unit);
    const tier = unit.special?.tier ?? 0;
    if (!Number.isInteger(tier) || tier < 0 || tier > UNIT_GROWTH.specialtyTierCap * 2)
        throw new Error('저장된 행동 등급이 잘못되었습니다.');
    const profile = shapedAttack(unit.type, tier);
    const action = unit.special;
    if (unit.fuseQueued !== undefined) {
        if (unit.fuseQueued !== true || profile?.kind !== 'fuse' || action || unit.rewarded)
            throw new Error('저장된 퓨즈 예고가 잘못되었습니다.');
    }
    if (unit.specialCooldown !== undefined) {
        if (!profile?.cooldownMs) throw new Error('저장된 특수 공격 장전이 잘못되었습니다.');
        assertRemaining(unit.specialCooldown, 'specialCooldown', profile.cooldownMs);
    }
    if (action !== undefined) {
        if (!profile || !action || action.kind !== profile.kind)
            throw new Error('저장된 특수 공격이 잘못되었습니다.');
        const durations = {
            warning: [profile.tellMs, profile.chainTellMs],
            charge: [profile.chargeMs],
            recover: [profile.recoverMs],
        }[action.phase];
        if (
            !durations?.filter(Number.isFinite).includes(action.durationMs) ||
            (unit.hp <= 0 && (profile.kind !== 'fuse' || action.phase !== 'warning')) ||
            action.radius !== (profile.blastRadius ?? 0) ||
            action.width !== (profile.width ?? 0) ||
            unit.rewarded
        )
            throw new Error('저장된 특수 공격 단계가 잘못되었습니다.');
        for (const key of ['originX', 'targetX'])
            assertFinite(action[key], key, 0, maxX);
        for (const key of ['originY', 'targetY']) assertFinite(action[key], key, 0, maxY);
        assertFinite(action.angle, 'special.angle', -100, 100);
        assertRemaining(action.remaining, 'special.remaining', action.durationMs, 1);
        if (action.remainingMs !== TIME.remainingMs(action.remaining))
            throw new Error('저장된 특수 공격 시간이 잘못되었습니다.');
        if (action.phase === 'charge') {
            if (action.motorStarted !== undefined && action.motorStarted !== true)
                throw new Error('저장된 돌진 모터 상태가 잘못되었습니다.');
            if (!action.motorStarted) {
                assertFinite(action.lastX, 'special.lastX', 0, maxX);
                assertFinite(action.lastY, 'special.lastY', 0, maxY);
            }
            if (
                !Array.isArray(action.hitIds) ||
                new Set(action.hitIds).size !== action.hitIds.length ||
                action.hitIds.some((id) => !Number.isSafeInteger(id) || id < 0 || id > nextId)
            )
                throw new Error('저장된 돌진 충돌 기록이 잘못되었습니다.');
        }
    }
    for (const key of ['hitStopMs', 'hitStopCooldownMs'])
        if (unit[key] !== undefined)
            assertFinite(unit[key], key, 0, CONFIG.impact[key]);
    const impact = unit.impact;
    if (impact !== undefined) {
        if (
            !impact ||
            ![CONFIG.impact.durationMs, CONFIG.impact.contactMs].includes(impact.durationMs)
        )
            throw new Error('저장된 충격 상태가 잘못되었습니다.');
        const speed = isAirborne(unit) ? CONFIG.impact.launch.maxSpeed
            : action?.phase === 'charge' ? chargeSpeed() : CONFIG.impact.maxSpeed;
        const maximum = speed * FP;
        for (const axis of ['vxFP', 'vyFP']) {
            assertFinite(impact[axis], axis, -maximum, maximum);
            if (!Number.isInteger(impact[axis]))
                throw new Error('저장된 충격 속도가 잘못되었습니다.');
        }
        for (const axis of ['remainderX', 'remainderY']) {
            assertFinite(impact[axis], axis, -IMPACT_REMAINDER_SCALE, IMPACT_REMAINDER_SCALE);
            if (!Number.isInteger(impact[axis]))
                throw new Error('저장된 충격 잔차가 잘못되었습니다.');
        }
        assertRemaining(impact.remaining, 'impact.remaining', impact.durationMs, 1);
        if (impact.remainingMs !== TIME.remainingMs(impact.remaining))
            throw new Error('저장된 충격 시간이 잘못되었습니다.');
    }
}

function validateSnapshot(snapshot, depth = 0) {
    const maxX = snapshot?.openWorld ? OPEN_WORLD.boardSize : CONFIG.worldWidth;
    const maxY = snapshot?.openWorld ? OPEN_WORLD.boardSize : 1500;
    if (
        !snapshot ||
        typeof snapshot !== 'object' ||
        snapshot.schema !== (snapshot.openWorld ? OPEN_WORLD.schema : SAVE_FORMAT) ||
        !['campaign', 'showcase'].includes(snapshot.mode)
    )
        throw new Error('지원하지 않는 저장 형식입니다.');
    if (!['playing', 'victory', 'defeat'].includes(snapshot.status))
        throw new Error('저장된 진행 상태가 잘못되었습니다.');
    assertFinite(snapshot.tick, 'tick', 0, Number.MAX_SAFE_INTEGER);
    if (!Number.isInteger(snapshot.tick)) throw new Error('저장된 시간 형식이 잘못되었습니다.');
    assertFinite(snapshot.nextId, 'nextId', 0, Number.MAX_SAFE_INTEGER);
    assertFinite(snapshot.revision, 'revision', 0, Number.MAX_SAFE_INTEGER);
    assertFinite(snapshot.resources?.parts, 'parts', 0, Number.MAX_SAFE_INTEGER);
    assertFinite(snapshot.resources?.energy, 'energy', 0, 1000000);
    assertFinite(snapshot.energyCap, 'energyCap', 0, 1000000);
    assertFinite(snapshot.base?.x, 'base.x', 0, maxX);
    assertFinite(snapshot.base?.y, 'base.y', 0, maxY);
    if(snapshot.base.heading !== undefined)assertFinite(snapshot.base.heading,'base.heading',-Math.PI,Math.PI);
    if(snapshot.base.turnBlockedMs !== undefined)assertFinite(snapshot.base.turnBlockedMs,'base.turnBlockedMs',0,600);
    assertFinite(snapshot.base?.hp, 'base.hp', 0, Number.MAX_SAFE_INTEGER);
    assertFinite(snapshot.base?.maxHp, 'base.maxHp', 1, Number.MAX_SAFE_INTEGER);
    if (
        !validVillageGrid(snapshot.base, Boolean(snapshot.openWorld))
    )
        throw new Error('저장된 마을 격자가 잘못되었습니다.');
    if (
        !Number.isInteger(snapshot.unlockedBoard) ||
        snapshot.unlockedBoard < 0 ||
        snapshot.unlockedBoard > 5
    )
        throw new Error('저장된 기판 진행이 잘못되었습니다.');
    for (const [key, max] of [
        ['units', Infinity],
        ['nodes', Infinity],
        ['buildings', snapshot.base.cols * snapshot.base.rows],
        ['queue', MAX_VILLAGE_UNITS],
        ['projectiles', Infinity],
    ])
        if (!Array.isArray(snapshot[key]) || snapshot[key].length > max)
            throw new Error(`저장된 ${key} 배열이 잘못되었습니다.`);
    const ids = new Set();
    const formationSlots = new Set();
    for (const entity of [
        ...snapshot.units,
        ...snapshot.nodes,
        ...snapshot.buildings,
        ...snapshot.projectiles,
    ]) {
        if (
            !Number.isSafeInteger(entity.id) ||
            entity.id <= 0 ||
            entity.id > snapshot.nextId ||
            ids.has(entity.id)
        )
            throw new Error('저장된 개체 번호가 겹칩니다.');
        ids.add(entity.id);
    }
    for (const unit of snapshot.units) {
        if (
            !Object.hasOwn(CONFIG.units, unit.type) ||
            ![0, 1].includes(unit.side) ||
            (unit.side === 0 && !RESIDENT_TYPES.includes(unit.type))
        )
            throw new Error('저장된 병종이 잘못되었습니다.');
        for (const key of ['x', 'y', 'hp', 'maxHp', 'radius', 'fireAcc'])
            assertFinite(
                unit[key],
                `unit.${key}`,
                0,
                key === 'x' ? maxX : key === 'y' ? maxY : Number.MAX_SAFE_INTEGER,
            );
        if (
            unit.formationSlot !== undefined &&
            (!Number.isInteger(unit.formationSlot) ||
                unit.formationSlot < 0 ||
                unit.formationSlot > snapshot.nextId)
        )
            throw new Error('저장된 유닛 배치가 잘못되었습니다.');
        if (unit.campId !== undefined) {
            const camp = CONFIG.camps[unit.campId];
            if (
                !Object.hasOwn(CONFIG.camps, unit.campId) ||
                unit.side !== 1 ||
                unit.board !== camp.board ||
                !camp.ranks.some(
                    (rank) =>
                        rank.type === unit.type ||
                        Object.values(rank.specialists ?? {}).includes(unit.type),
                )
            )
                throw new Error('저장된 방어대 정보가 잘못되었습니다.');
        }
        if (unit.turretProvoked !== undefined && (unit.turretProvoked !== true || !unit.campId))
            throw new Error('저장된 방어 반격 정보가 잘못되었습니다.');
        if (unit.loot !== undefined) assertFinite(unit.loot, 'unit.loot', 0, Number.MAX_SAFE_INTEGER);
        if (unit.slowRemaining !== undefined) {
            assertFinite(unit.slowRemaining, 'unit.slowRemaining', 0, TIME.start(COIL.slowMs));
            if (!Number.isInteger(unit.slowRemaining))
                throw new Error('저장된 감속 시간이 잘못되었습니다.');
        }
        if ((unit.boss !== undefined || unit.bossAction !== undefined || unit.bossCooldowns !== undefined) && (
            unit.boss !== true || !snapshot.openWorld || unit.villageId !== null || unit.factionId !== 1 ||
            !CAMPAIGN_BOSS.types.includes(unit.type) ||
            (unit.type === 'worker' && (unit.nodeId != null || unit.carry !== 0)) ||
            unit.radius !== CONFIG.units[unit.type].radius * unitBodyScale(unitLevelOf(unit), true) ||
            !validBossPatterns(unit, bossPatternsFor(unit.type), TIME, maxX, maxY)
        )) throw new Error('저장된 대형 보스가 잘못되었습니다.');
        if (!validLeveledUnit(unit)) throw new Error('저장된 합성 등급이 잘못되었습니다.');
        validateEnemyAction(unit, snapshot.nextId, maxX, maxY);
        if (
            (unit.side === 0 || unit.villageId != null) &&
            unit.hp > 0 &&
            unit.formationSlot !== undefined
        ) {
            if (formationSlots.has((unit.villageId ?? 0) + '/' + unit.formationSlot))
                throw new Error('저장된 유닛 배치가 겹칩니다.');
            formationSlots.add((unit.villageId ?? 0) + '/' + unit.formationSlot);
        }
    }
    for (const unit of snapshot.units) {
        if (!Number.isInteger(unit.fireAcc)) throw new Error('저장된 공격 주기가 잘못되었습니다.');
        for (const key of ['dir', 'homeX', 'homeY', 'hitMs', 'attackMs', 'carry'])
            assertFinite(unit[key], `unit.${key}`, key === 'dir' ? -100 : 0, 1000000);
    }
    for (const node of snapshot.nodes) {
        assertFinite(node.x, 'node.x', 0, maxX);
        assertFinite(node.y, 'node.y', 0, maxY);
        assertFinite(node.parts, 'node.parts', 0, Number.MAX_SAFE_INTEGER);
        if (
            !Number.isInteger(node.force) ||
            node.force < 1 ||
            node.force > 500 ||
            !Array.isArray(node.carriers)
        )
            throw new Error('저장된 운반 정보가 잘못되었습니다.');
        if (node.deposit !== undefined) {
            const spot = (snapshot.boardDepositDefs ?? DEPOSITS)[node.deposit];
            if (!spot || node.x !== spot.x || node.y !== spot.y || node.parts > spot.max)
                throw new Error('저장된 광맥 정보가 잘못되었습니다.');
        }
    }
    for (const building of snapshot.buildings) {
        const def = CONFIG.buildings[building.type];
        if (
            !Object.hasOwn(CONFIG.buildings, building.type) ||
            building.w !== def.w ||
            building.h !== def.h ||
            !Number.isInteger(building.col) ||
            !Number.isInteger(building.row) ||
            building.col < 0 ||
            building.row < 0 ||
            building.col + building.w > snapshot.base.cols ||
            building.row + building.h > snapshot.base.rows
        )
            throw new Error('저장된 시설 배치가 잘못되었습니다.');
        assertFinite(building.progress, 'building.progress', 0, 1);
        assertFinite(building.buildRemaining, 'building.buildRemaining', 0, 100000000);
        if (
            building.invested !== undefined &&
            (!building.invested ||
                !['parts', 'energy'].every(
                    (key) =>
                        Number.isSafeInteger(building.invested[key]) &&
                        building.invested[key] >= 0,
                ))
        )
            throw new Error('저장된 시설 투자 비용이 잘못되었습니다.');
        if (
            building.level !== undefined &&
            (!def.upgrade ||
                !Number.isInteger(building.level) ||
                building.level < 1 ||
                building.level > MAX_FACILITY_LEVEL ||
                (building.progress < 1 && building.level !== 1))
        )
            throw new Error('저장된 시설 단계가 잘못되었습니다.');
        if (building.weapon !== undefined) {
            if (!def.weapon || !building.weapon || !Number.isInteger(building.weapon.fireAcc))
                throw new Error('저장된 포탑 정보가 잘못되었습니다.');
            assertFinite(
                building.weapon.fireAcc,
                'building.weapon.fireAcc',
                0,
                TIME.start(def.weapon.intervalMs) + TIME.start(1000) / CONFIG.tickRate - 1,
            );
            assertFinite(building.weapon.dir, 'building.weapon.dir', -Math.PI, Math.PI);
            const { telegraph, slam } = building.weapon;
            if ((telegraph || slam !== undefined) && def.weapon.kind !== 'pulse')
                throw new Error('저장된 포탑 정보가 잘못되었습니다.');
            if (slam !== undefined) assertRemaining(slam, 'weapon.slam', def.weapon.slamMs);
            if (telegraph) {
                assertFinite(telegraph.x, 'telegraph.x', 0, maxX);
                assertFinite(telegraph.y, 'telegraph.y', 0, maxY);
                assertRemaining(telegraph.remaining, 'telegraph.remaining', def.weapon.tellMs, 1);
                if (
                    telegraph.radius !== def.weapon.blastRadius ||
                    telegraph.durationMs !== def.weapon.tellMs ||
                    telegraph.remainingMs !== TIME.remainingMs(telegraph.remaining)
                )
                    throw new Error('저장된 충격 예고가 잘못되었습니다.');
            }
        }
    }
    for (let a = 0; a < snapshot.buildings.length; a++)
        for (let b = a + 1; b < snapshot.buildings.length; b++) {
            const one = snapshot.buildings[a];
            const two = snapshot.buildings[b];
            if (
                one.col < two.col + two.w &&
                one.col + one.w > two.col &&
                one.row < two.row + two.h &&
                one.row + one.h > two.row
            )
                throw new Error('저장된 시설끼리 겹칩니다.');
        }
    for (const item of snapshot.queue) {
        if (!BASIC_TYPES.includes(item.type))
            throw new Error('저장된 생산 병종이 잘못되었습니다.');
        assertFinite(item.time, 'queue.time', 0, 100000000);
        assertFinite(item.durationMs, 'queue.durationMs', 1, 100000);
    }
    if (snapshot.base.target) {
        assertFinite(snapshot.base.target.x, 'base.target.x', 0, maxX);
        assertFinite(snapshot.base.target.y, 'base.target.y', 0, maxY);
    }
    if (
        !snapshot.ratios ||
        !snapshot.research ||
        !snapshot.order ||
        !snapshot.stats
    )
        throw new Error('저장 데이터의 필수 항목이 없습니다.');
    if (!['follow', 'attack'].includes(snapshot.order.type))
        throw new Error('저장된 유닛 명령이 잘못되었습니다.');
    assertFinite(snapshot.order.x, 'order.x', 0, maxX);
    assertFinite(snapshot.order.y, 'order.y', 0, maxY);
    for (const key of Object.keys(snapshot.research))
        if (!CONFIG.techs[key] || typeof snapshot.research[key] !== 'boolean')
            throw new Error('저장된 연구 기록이 잘못되었습니다.');
    for (const key of ['kills', 'losses', 'partsCollected', 'produced'])
        assertFinite(snapshot.stats[key], `stats.${key}`, 0, 1000000000);
    const lob = CONFIG.units.artillery.special;
    for (const projectile of snapshot.projectiles) {
        for (const key of [
            'x',
            'y',
            'tx',
            'ty',
            'speed',
            'damage',
            'radius',
            'ageMs',
            'durationMs',
        ])
            assertFinite(projectile[key], `projectile.${key}`, 0, Number.MAX_SAFE_INTEGER);
        if (![0, 1].includes(projectile.side))
            throw new Error('저장된 투사체 진영이 잘못되었습니다.');
        if (projectile.turret !== undefined) {
            const weapon = CONFIG.buildings[projectile.turret]?.weapon;
            const mount = (snapshot.allBuildings ?? snapshot.buildings).find(
                (building) => building.id === projectile.buildingId,
            );
            if (!weapon || weapon.chainJumps || mount?.type !== projectile.turret)
                throw new Error('저장된 포탑 발사체가 잘못되었습니다.');
            assertFinite(projectile.startDistance, 'projectile.startDistance', 0, weapon.range + 1 / FP);
            if (projectile.launchDeck !== undefined && !validLaunchDeck(projectile.launchDeck))
                throw new Error('저장된 포탑 발사 자세가 잘못되었습니다.');
        }
        if (projectile.special !== undefined) {
            if (
                projectile.special !== 'artillery' ||
                projectile.targetId !== null ||
                projectile.turret !== undefined ||
                projectile.durationMs !== lob.flightMs ||
                !Number.isInteger(projectile.tier ?? 0) ||
                (projectile.tier ?? 0) < 0 ||
                (projectile.tier ?? 0) > UNIT_GROWTH.specialtyTierCap * 2 ||
                projectile.blastRadius !==
                    shapedAttack('artillery', projectile.tier ?? 0).blastRadius ||
                !Number.isSafeInteger(projectile.sourceId) ||
                projectile.sourceId <= 0 ||
                projectile.sourceId > snapshot.nextId
            )
                throw new Error('저장된 곡사탄이 잘못되었습니다.');
            assertFinite(projectile.originX, 'projectile.originX', 0, maxX);
            assertFinite(projectile.originY, 'projectile.originY', 0, maxY);
            assertRemaining(
                projectile.flightRemaining,
                'projectile.flightRemaining',
                lob.flightMs,
                1,
            );
            if (projectile.ageMs !== TIME.elapsedMs(projectile.flightRemaining, lob.flightMs))
                throw new Error('저장된 곡사탄 시간이 잘못되었습니다.');
        }
    }
    for (const type of BASIC_TYPES)
        assertFinite(snapshot.ratios[type], `ratios.${type}`, 0, 100);
    if (Math.abs(Object.values(snapshot.ratios).reduce((a, b) => a + b, 0) - 100) > 0.001)
        throw new Error('저장된 생산 비율이 잘못되었습니다.');
    for (const key of ['recallRemaining', 'aiAcc', 'productionAcc', 'powerAcc', 'repairAcc']) {
        assertFinite(snapshot[key], key, 0, 1000000000);
        if (!Number.isInteger(snapshot[key]))
            throw new Error('저장된 시간 누적값이 잘못되었습니다.');
    }
    if (snapshot.checkpoint) {
        if (depth > 0) throw new Error('저장된 체크포인트가 재귀적입니다.');
        validateSnapshot(snapshot.checkpoint, depth + 1);
    }
}
function recoverSavedPositions(state) {
    const rt = runtime(state);
    for (const village of state.villages) recoverVillagePosition(village, rt);
    const positions = state.villages.map(({ base }) => ({ x: base.x, y: base.y }));
    separateVillagePositions(state.villages, positions, rt);
    state.villages.forEach(({ base }, i) => Object.assign(base, positions[i]));
    for (const unit of state.units) {
        if (unit.hp <= 0) continue;
        for (const { base } of state.villages) {
            if (hullDistance(base, unit) >= unit.radius - 1 / FP) continue;
            const projected = hullExterior(base, unit, unit.radius + 1 / FP);
            const free = (x, y) =>
                rt.field.pointClear(x, y, unit.radius) &&
                state.villages.every((v) => hullDistance(v.base, { x, y }) >= unit.radius);
            if (
                nearbyPosition(
                    rt,
                    projected.x,
                    projected.y,
                    unit.radius,
                    SPAWN_PADDING + NAVIGATION.cellSize,
                    free,
                )
            ) {
                unit.x = rt.motion.x;
                unit.y = rt.motion.y;
            }
        }
        if (unit.villageId == null || rt.surface.clear(unit.x, unit.y, unit.x, unit.y, unit.radius))
            continue;
        if (
            !nearbyPosition(
                rt,
                unit.x,
                unit.y,
                unit.radius,
                SPAWN_PADDING + NAVIGATION.cellSize,
                (x, y) =>
                    boardAt(state, x) <= state.unlockedBoard && rt.field.pointClear(x, y, unit.radius),
            )
        )
            continue;
        unit.x = rt.motion.x;
        unit.y = rt.motion.y;
    }
}
function validateCombatAlerts(world) {
    const alerts = world.combatAlerts;
    if (alerts === undefined) return;
    if (!alerts || typeof alerts !== 'object' || Array.isArray(alerts)) throw new Error('저장된 전투 경계 상태가 잘못되었습니다.');
    const map = rulesOf(world).singleBoard ? getWorldMap(world) : CAMPAIGN_MAP;
    const campaignSize = isOpenCampaign(world) ? OPEN_WORLD.boardSize : null;
    const record = hasBoardEcology(world) ? boardRecord(world) : null;
    for (const [key, alert] of Object.entries(alerts)) {
        const known = key.startsWith('camp:') ? Object.hasOwn(CONFIG.camps, key.slice(5))
            : /^loose:[0-5]$/.test(key) || (key.startsWith('village:') && (record ? savedBoardVillages(record) : world.villages).some(v => 'village:' + v.id === key))
                || (record && key.startsWith('spawn:') && Number.isInteger(Number(key.slice(6))) && !!record.ecology.groups[Number(key.slice(6))]);
        if (!known || !alert || !FACTIONS[alert.factionId] ||
            (alert.sourceId !== null && (!Number.isSafeInteger(alert.sourceId) || alert.sourceId < 0 || alert.sourceId > world.nextId)) ||
            !Number.isSafeInteger(alert.expiresMs) || alert.expiresMs < 0 ||
            alert.expiresMs > world.elapsedMs + COMBAT_AI.responseMs)
            throw new Error('저장된 전투 경계 상태가 잘못되었습니다.');
        assertFinite(alert.x, 'combatAlert.x', 0, campaignSize ?? map.width);
        assertFinite(alert.y, 'combatAlert.y', 0, campaignSize ?? map.height);
    }
}

function validateWorld(world) {
    const fail = () => {
        throw new Error('저장된 마을·세력 정보가 잘못되었습니다.');
    };
    if (
        world.schema !== SAVE_FORMAT ||
        !['playing', 'defeat'].includes(world.status) ||
        !Array.isArray(world.villages) ||
        world.villages.length < 1 ||
        world.villages.length > SETTLEMENTS.length + GATES.length + 1 ||
        !Array.isArray(world.units) ||
        !Array.isArray(world.projectiles) ||
        !Array.isArray(world.nodes) ||
        world.villages[0]?.id !== 0
    )
        fail();
    if (
        !Number.isSafeInteger(world.tick) ||
        world.tick < 0 ||
        world.elapsedMs !== TIME.tickToMs(world.tick) ||
        !Number.isSafeInteger(world.nextId) ||
        world.nextId < 0 ||
        !Number.isSafeInteger(world.revision) ||
        world.revision < 0 ||
        !Number.isSafeInteger(world.rngState) ||
        world.rngState < 0 ||
        world.rngState > 0xffffffff
    )
        fail();
    for (const [list, boards] of [
        [world.openedRegions, [3, 4, 5]],
        [world.clearedRegions, [0, 1, 2, 3, 4, 5]],
    ])
        if (
            !Array.isArray(list) ||
            new Set(list).size !== list.length ||
            list.some((b) => !boards.includes(b) || b > world.unlockedBoard)
        )
            fail();
    validateCombatAlerts(world);
    const xp = world.unitExperience;
    if (
        !xp ||
        typeof xp !== 'object' ||
        Array.isArray(xp) ||
        Object.entries(xp).some(
            ([type, amount]) =>
                !Object.hasOwn(UNIT_CHIP_WEIGHTS, type) ||
                !Number.isSafeInteger(amount) ||
                amount < 0 ||
                amount > UNIT_GROWTH.maxExperience ||
                (amount > 0 && TECH_FOR[type] && !world.villages[0].research?.[TECH_FOR[type]]),
        )
    )
        fail();
    const ids = new Set(),
        owners = new Map();
    function register(id) {
        if (!Number.isSafeInteger(id) || id < 0 || id > world.nextId || ids.has(id)) fail();
        ids.add(id);
    }
    for (const v of world.villages) {
        if (!v || VILLAGE_FIELDS.some((k) => !Object.hasOwn(v, k)) || !Array.isArray(v.buildings))
            fail();
        register(v.id);
        owners.set(v.id, v);
        const gate = v.gate === undefined ? null : GATES[v.gate];
        if (v.gate !== undefined && (!v.id || !gate || v.board !== gate.board)) fail();
        if (v.id === 0 ? v.factionId !== 0 : gate ? v.factionId !== 1 : ![2, 3, 4].includes(v.factionId))
            fail();
        if (
            v.base.id !== v.id ||
            v.base.factionId !== v.factionId ||
            v.base.villageId !== v.id ||
            v.base.hp > v.base.maxHp
        )
            fail();
        if (
            v.id &&
            (!Number.isSafeInteger(v.formation) ||
                (!gate && !FORMATIONS[v.formation]) ||
                !Number.isSafeInteger(v.rank) ||
                v.rank < (gate ? 0 : 1) ||
                !Number.isSafeInteger(v.policyPhase) ||
                v.policyPhase < 0 ||
                !Number.isSafeInteger(v.policyAcc) ||
                v.policyAcc < 0 ||
                !(gate ? [0, 1, 2] : [3, 4, 5]).includes(v.board) ||
                !v.home ||
                !Number.isFinite(v.home.x) ||
                !Number.isFinite(v.home.y))
        )
            fail();
        if (
            !v.upgrades ||
            !v.ratios ||
            Object.keys(v.ratios).some((k) => !BASIC_TYPES.includes(k)) ||
            Object.entries(v.upgrades).some(
                ([k, n]) =>
                    !CONFIG.techs[k]?.repeatable || !Number.isSafeInteger(n) || n < 0 || n > 1e9,
            )
        )
            fail();
        for (const type of Object.keys(UNIT_CHIP_WEIGHTS)) {
            const rank = v.upgrades[unitTrainingId(type)] ?? 0;
            if (rank > 0 && (v.id || rank >= chipProgress(xp[type] ?? 0).level)) fail();
        }
        for (const b of v.buildings) register(b.id);
    }
    for (const entity of [...world.units, ...world.nodes, ...world.projectiles])
        register(entity.id);
    for (const u of world.units) {
        const v = owners.get(u.villageId);
        if (
            u.villageId === null
                ? u.factionId !== 1 || u.side !== 1
                : !v ||
                  v.factionId !== u.factionId ||
                  u.side !== (u.factionId === 0 ? 0 : 1) ||
                  !RESIDENT_TYPES.includes(u.type)
        )
            fail();
    }
    for (const p of world.projectiles)
        if (!FACTIONS[p.factionId] || p.side !== (p.factionId === 0 ? 0 : 1)) fail();
    const allBuildings = world.villages.flatMap((v) => v.buildings);
    for (const v of world.villages) {
        const shared = v.id === 0;
        validateSnapshot({
            ...world,
            ...v,
            allBuildings,
            units: shared ? world.units : [],
            nodes: shared ? world.nodes : [],
            projectiles: shared ? world.projectiles : [],
        });
    }
}
// 0.3.0은 방어대 전리품을 소수로 나눠, 그때 저장한 원정에는 부품에 소수점이 남아 있다.
function roundParts(state) {
    for (const village of state.villages) {
        village.resources.parts = Math.round(village.resources.parts);
        village.stats.partsCollected = Math.round(village.stats.partsCollected);
    }
    for (const unit of state.units) {
        unit.carry = Math.round(unit.carry);
        if (unit.loot !== undefined) unit.loot = Math.round(unit.loot);
    }
    for (const node of state.nodes) {
        node.parts = Math.round(node.parts);
        node.originalParts = Math.round(node.originalParts);
    }
}
// 스키마 3의 원정을 잃지 않고 새 칩 계약으로 한 번 이관한다.
function migrateChipGrowth(state) {
    if (state.schema !== 3) return;
    const player = state.villages?.[0];
    if (!player?.blueprints)
        throw new Error('이전 병종 설계도 기록이 잘못되었습니다.');
    const blueprints = player.blueprints;
    for (const type of Object.keys(RECIPES))
        if (type !== 'shield' && blueprints[type]) player.research[TECH_FOR[type]] = true;
    for (const village of state.villages) delete village.blueprints;
    state.unitExperience = {};
    state.schema = 4;
}
// 0.8.0까지의 저장에는 개별 투자액이 없었다. 초기 무상 시설과
// 기존 건설·개량의 고정 가격을 기준으로 최초 복원에서만 기록한다.
function migrateBuildingInvestment(state) {
    for (const village of state.villages) {
        for (const building of village.buildings) {
            if (building.invested !== undefined) continue;
            const def = CONFIG.buildings[building.type];
            // 구형 createGame은 코어/첫 생산 소켓을 ID 1/2로, 체험 시설은 ID 3~7로 생성했다.
            // 적 마을은 초기 시설을 무상으로 배치하고 발전소만 유상 개량했다.
            const initial = village.id !== 0 || building.id <= (state.mode === 'showcase' ? 7 : 2);
            const invested = initial ? { parts: 0, energy: 0 } : { ...def.cost };
            for (let index = 1; index < (building.level ?? 1); index++) {
                // These saves predate the new growth economy. Reconstruct historical
                // payments using the old prices, never the current quote.
                if (!def.upgrade || index >= MAX_FACILITY_LEVEL)
                    throw new Error('저장된 시설 단계가 잘못되었습니다.');
                invested.parts += (building.type === 'generator' ? 75 : def.cost.parts) * index;
            }
            building.invested = invested;
        }
    }
}

// Only the serialization boundary knows the old tick rate. Counters are GameKit's
// integer time units (ms × TPS), not ticks. Countdown values round up, accumulators
// round down; derived display fields are recomputed with the current GameKit clock.
function migrateClock(state) {
    if (state.schema === SAVE_FORMAT) return;
    const legacyTime = tickTime({ tickRate: LEGACY_TICK_RATE });
    const convert = (owner, key, countdown = false) => {
        if (!owner || !Object.hasOwn(owner, key)) return;
        const old = owner[key];
        if (!Number.isSafeInteger(old) || old < 0)
            throw new Error(`저장된 시간 값이 잘못되었습니다: ${key}`);
        const scaled = (old * TIME.tickRate) / LEGACY_TICK_RATE;
        owner[key] = countdown ? Math.ceil(scaled) : Math.floor(scaled);
    };
    const countdown = (owner, key) => convert(owner, key, true);
    const migrateRemaining = (owner) => {
        if (!owner) return;
        countdown(owner, 'remaining');
        owner.remainingMs = TIME.remainingMs(owner.remaining);
    };
    const migrateVillage = (village) => {
        countdown(village, 'recallRemaining');
        for (const key of ['productionAcc', 'powerAcc', 'repairAcc', 'policyAcc'])
            convert(village, key);
        for (const building of village.buildings ?? []) {
            countdown(building, 'buildRemaining');
            if (building.progress < 1)
                building.progress = Math.max(
                    0,
                    1 - TIME.remainingMs(building.buildRemaining) / CONFIG.buildings[building.type].buildMs,
                );
            if (!building.weapon) continue;
            convert(building.weapon, 'fireAcc');
            countdown(building.weapon, 'slam');
            migrateRemaining(building.weapon.telegraph);
        }
        for (const item of village.queue ?? []) {
            countdown(item, 'time');
            item.remainingMs = TIME.remainingMs(item.time);
        }
    };
    if (
        !Number.isSafeInteger(state.tick) ||
        state.tick < 0 ||
        state.elapsedMs !== legacyTime.tickToMs(state.tick)
    )
        throw new Error('이전 원정의 시간 형식이 잘못되었습니다.');
    state.tick = Math.floor(state.elapsedMs / TIME.stepMs);
    state.elapsedMs = TIME.tickToMs(state.tick);
    convert(state, 'aiAcc');
    for (const village of state.villages ?? [state]) migrateVillage(village);
    for (const unit of state.units ?? []) {
        convert(unit, 'fireAcc');
        countdown(unit, 'slowRemaining');
        countdown(unit, 'specialCooldown');
        migrateRemaining(unit.special);
        migrateRemaining(unit.impact);
    }
    for (const projectile of state.projectiles ?? []) {
        if (!Object.hasOwn(projectile, 'flightRemaining')) continue;
        countdown(projectile, 'flightRemaining');
        projectile.ageMs = TIME.elapsedMs(projectile.flightRemaining, projectile.durationMs);
    }
    if (state.checkpoint) migrateClock(state.checkpoint);
    state.schema = SAVE_FORMAT;
}

// 기존 버스에서 저장했거나 마을과 병력이 서로 다른 기판에 있던 기록을 이관한다.
function migratePortalWorld(state) {
    if (state.unlockedBoard > 0) state.unlockedBoard = CONFIG.boards.length - 1;
    const board = getCampaignBoard(state);
    const terrain = villageNavigation(runtime(state), state.base).terrain;
    const army = state.units.filter((unit) => owned(state, unit) && unit.hp > 0);
    const needsPlacement = boardAt(state, state.base.x) !== board ||
        !terrain.pointClear(state.base.x, state.base.y) ||
        army.some((unit) => boardAt(state, unit.x) !== board);
    if (needsPlacement) {
        const area = CONFIG.boards[board];
        const shape = villageShape(state.base);
        const exit = {
            x: clamp(state.base.x, area.x + shape.halfWidth + 24, area.x + area.w - shape.halfWidth - 24),
            y: clamp(state.base.y, shape.halfHeight + 24, area.h - shape.halfHeight - 24),
        };
        const candidates = [exit, { x: area.x + 400, y: 850 }, { x: area.x + 900, y: 300 }];
        let plan = null;
        for (const point of candidates) {
            plan = portalPlacement(state, { to: board, exit: point }, army);
            if (plan) break;
        }
        if (!plan) throw new Error('이전 원정의 마을과 병력을 한 기판에 안전하게 배치할 수 없습니다.');
        relocatePortalArmy(state, army, plan);
    }
    if (
        (state.base.target && boardAt(state, state.base.target.x) !== board) ||
        boardAt(state, state.order.x) !== board
    ) {
        setBaseDestination(state.base);
        state.order = { type: 'follow', x: state.base.x, y: state.base.y, targetId: null };
        state.recallRemaining = 0;
    }
    state.portalWorld = true;
}

// Only the campaign import boundary knows the removed frontier feature.
// Earned loot remains an ordinary salvage node; an unfinished spawned village is not rewarded.
function removeLegacyFrontier(state) {
    delete state.challenge;
    for (const node of state.nodes ?? []) delete node.challengeSite;
    if (!Array.isArray(state.villages) || !Array.isArray(state.units) ||
        !Array.isArray(state.projectiles)) return;
    const removed = new Set();
    const entities = new Set();
    for (const village of state.villages) {
        if (village.id === 0 || village.key !== 'challenge') continue;
        removed.add(village.id);
        entities.add(village.id);
        for (const building of village.buildings) entities.add(building.id);
    }
    if (removed.size) {
        for (const unit of state.units)
            if (removed.has(unit.villageId)) entities.add(unit.id);
        state.villages = state.villages.filter((village) => !removed.has(village.id));
        state.units = state.units.filter((unit) => !removed.has(unit.villageId));
        state.projectiles = state.projectiles.filter((projectile) =>
            !entities.has(projectile.sourceId) && !entities.has(projectile.targetId) &&
            !entities.has(projectile.buildingId),
        );
        for (const unit of state.units) {
            if (!entities.has(unit.targetId)) continue;
            unit.targetId = null;
            if (unit.action === 'attack') unit.action = 'idle';
        }
        for (const village of state.villages) {
            if (entities.has(village.order?.targetId))
                village.order = { type: 'follow', x: village.base.x, y: village.base.y, targetId: null };
        }
        for (const node of state.nodes ?? [])
            if (Array.isArray(node.carriers))
                node.carriers = node.carriers.filter((id) => !entities.has(id));
        for (const [key, alert] of Object.entries(state.combatAlerts ?? {}))
            if (removed.has(Number(key.slice('village:'.length))) && key.startsWith('village:') ||
                entities.has(alert?.sourceId))
                delete state.combatAlerts[key];
    }
    if (state.checkpoint) removeLegacyFrontier(state.checkpoint);
}

function restoreUnitHealth(state) {
    const villages = new Map(state.villages.map((village) => [village.id, village]));
    for (const unit of state.units) {
        const resident = unit.villageId != null;
        const owner = resident ? villages.get(unit.villageId) : state;
        const maxHp = unitMaxHp(owner, unit.type, resident, unitLevelOf(unit)) * (unit.boss ? CAMPAIGN_BOSS.hpMultiplier : 1);
        if (unit.maxHp === maxHp) continue;
        const health = unit.maxHp > 0 ? clamp(unit.hp / unit.maxHp, 0, 1) : 0;
        unit.maxHp = maxHp;
        unit.hp = maxHp * health;
    }
}

function upgradeLegacyCampaign(state) {
    const oldBoard = getCampaignBoard(state);
    const player = state.villages[0], army = state.units.filter(u => u.villageId === 0 && u.hp > 0);
    const mapped = (point,id) => ({
        x: clamp(Math.round((point.x - CONFIG.boards[id].x) / CONFIG.boards[id].w * OPEN_WORLD.boardSize), 200, OPEN_WORLD.boardSize-200),
        y: clamp(Math.round(point.y / CONFIG.boards[id].h * OPEN_WORLD.boardSize), 200, OPEN_WORLD.boardSize-200),
    });
    const preferred = mapped(player.base, oldBoard);
    const pending = CONFIG.boards.map(() => ({ loot: [], strongholds: [] }));
    for (const node of state.nodes) {
        if (node.deposit !== undefined || !hasSalvage(node)) continue;
        const id = getCampaignBoard(state, node.x);
        pending[id].loot.push({...node, ...mapped(node,id), boardId:id, carriers:[]});
    }
    for (const v of state.villages) if (v.id !== 0 && (v.gate !== undefined || v.giant)) {
        const id = v.board;
        const village = JSON.parse(JSON.stringify(v));
        Object.assign(village.base, mapped(v.base,id));
        const units = state.units.filter(u => u.villageId === v.id && u.hp > 0).map(u => ({...u}));
        pending[id].strongholds.push({village,units});
    }
    for (let id=0; id<pending.length; id++) if (!pending[id].loot.length && !pending[id].strongholds.length) pending[id] = null;
    startCampaignWorld(state, CONFIG, oldBoard, 1);
    if (pending.some(Boolean)) state.openWorld.legacyPending = pending;
    delete state.checkpoint;
    initializeOpenBoard(state, oldBoard, player, army, preferred);
    return state;
}

// Schema 6/7 used a linear enemy level (+5% per step), while fusionRank
// was already a power-of-two level. Convert once at the save boundary.
function legacyEnemyPower(level) {
    if (!Number.isInteger(level) || level < 1 || level > 100000)
        throw new Error('이전 적 레벨이 잘못되었습니다.');
    return 1 + UNIT_GROWTH.levelBonus * (level - 1);
}
function migrateIndividualLevel(unit, level = unit.fusionRank ?? unit.level ?? 1, oldPower = null) {
    if (!Object.hasOwn(CONFIG.units, unit.type) || !validUnitLevel(level) ||
        (unit.fusionRank !== undefined && !validUnitLevel(unit.fusionRank)))
        throw new Error('이전 유닛 레벨이 잘못되었습니다.');
    if (oldPower !== null) {
        const ratio = unitLevelPower(level) / oldPower;
        unit.maxHp *= ratio;
        unit.hp *= ratio;
        if (unit.spawnOrigin && unit.loot !== undefined)
            unit.loot = worldLoot(level, CONFIG.units[unit.type].loot ?? OPEN_WORLD.baseLoot);
    }
    unit.level = level;
    unit.radius = CONFIG.units[unit.type].radius * unitBodyScale(level, unit.boss);
    delete unit.fusionRank;
}
function migrateBoardUnitLevels(def, ec, villages, units) {
    // Group levels remain the source for every current and future replacement member.
    const oldLevels = new Map();
    for (const group of ec.groups) {
        if (!group.generation) continue;
        const previous = group.level;
        const desired = unitLevelForPower(legacyEnemyPower(previous));
        oldLevels.set(group.id, previous);
        const floor = group.growthLevel !== undefined ? unitLevelForPower(legacyEnemyPower(group.growthLevel)) : 1;
        const bossCount = group.members.filter(member => member?.boss === true).length;
        const { levels: [lo, hi] } = fieldGroupRules(def, group, group.pressure, bossCount, null);
        group.level = clamp(desired, Math.max(lo, floor), Math.max(hi, floor));
    }
    const oldVillageLevels = new Map();
    for (const village of villages) if (village.ecologyLevel !== undefined) {
        oldVillageLevels.set(village.id, village.ecologyLevel);
        village.ecologyLevel = unitLevelForPower(legacyEnemyPower(village.ecologyLevel));
    }
    for (const unit of units) {
        if (unit.spawnOrigin) {
            const group = ec.groups[unit.spawnOrigin.groupId];
            const previous = oldLevels.get(group?.id);
            if (previous === undefined || unit.level !== previous)
                throw new Error('이전 적 무리 레벨이 잘못되었습니다.');
            migrateIndividualLevel(unit, group.level, legacyEnemyPower(previous));
        } else if (oldVillageLevels.has(unit.villageId)) {
            const previous = oldVillageLevels.get(unit.villageId);
            const oldRank = unit.fusionRank ?? 1;
            const power = legacyEnemyPower(previous) * unitLevelPower(oldRank);
            migrateIndividualLevel(unit, unitLevelForPower(power), power);
        } else if (unit.villageId == null && unit.level !== undefined) {
            const power = legacyEnemyPower(unit.level);
            migrateIndividualLevel(unit, unitLevelForPower(power), power);
        } else migrateIndividualLevel(unit);
    }
}

// Schema 8 still stored one uniform group level. Transfer it to every member,
// including vacant slots; replacements must not reroll when a save is loaded.
function migrateGroupMemberLevels(def, ecology) {
    for (const group of ecology.groups) {
        if (group.generation) {
            if (!validUnitLevel(group.level)) throw new Error('이전 무리 레벨이 잘못되었습니다.');
            const { levels: [lo, hi] } = fieldGroupRules(def, group, group.pressure, 0, null);
            if (group.level < lo || (!group.pressure && group.level > hi))
                throw new Error('이전 지역 무리 레벨이 잘못되었습니다.');
            if (group.level > hi) group.growthForce = encounterLevelThreshold(group.level);
            for (const member of group.members) member.level = group.level;
        }
        delete group.level;
        delete group.growthLevel;
    }
}
function restoreOpenCampaign(snapshot) {
    const state = JSON.parse(JSON.stringify(snapshot)), data = state.openWorld;
    const migrate = state.schema === 6;
    const migrateLevels = state.schema === 6 || state.schema === 7;
    const migrateGroups = migrateLevels || state.schema === 8;
    if (migrateGroups || state.schema === 9) state.schema = OPEN_WORLD.schema;
    const fail = () => { throw new Error('대형 원정 저장 데이터 오류'); };
    if (state.reserveRepair !== undefined && typeof state.reserveRepair !== 'boolean') fail();
    if (state.reserveResearch !== undefined &&
        (typeof state.reserveResearch !== 'string' || !Object.hasOwn(CONFIG.techs, state.reserveResearch))) fail();
    if (state.pulseReadyMs !== undefined)
        assertFinite(state.pulseReadyMs, 'pulseReadyMs', 0, state.elapsedMs + ESCORT.pulse.cooldownMs);
    if (state.mode !== 'campaign' || data?.generationVersion !== CAMPAIGN_TERRAIN_GENERATION ||
        !Array.isArray(data.boards) || data.boards.length !== CONFIG.boards.length ||
        !Number.isInteger(data.currentBoardId) || !data.boards[data.currentBoardId] ||
        !['playing','defeat'].includes(state.status) ||
        !Number.isSafeInteger(state.tick) || state.tick<0 || state.elapsedMs !== TIME.tickToMs(state.tick) ||
        !Number.isSafeInteger(state.nextId) || state.nextId<0 ||
        !Number.isSafeInteger(state.rngState) || state.rngState<0 || state.rngState>0xffffffff ||
        state.unlockedBoard !== CONFIG.boards.length-1) fail();
    const player = data.boards[data.currentBoardId].villages?.find(v => v.id === 0);
    if (!player) fail();
    const initialized = data.boards.flatMap((record,id) => record ? [id] : []);
    if (!Array.isArray(state.openedRegions) || state.openedRegions.length !== initialized.length ||
        initialized.some(id => !state.openedRegions.includes(id)) ||
        !Array.isArray(state.clearedRegions) || new Set(state.clearedRegions).size !== state.clearedRegions.length ||
        state.clearedRegions.some(id => !Number.isInteger(id) || id<0 || id>=CONFIG.boards.length)) fail();
    if (!state.unitExperience || Object.entries(state.unitExperience).some(([type,amount]) =>
        !Object.hasOwn(UNIT_CHIP_WEIGHTS,type) || !Number.isSafeInteger(amount) || amount<0 || amount>UNIT_GROWTH.maxExperience ||
        (amount>0 && TECH_FOR[type] && !player.research?.[TECH_FOR[type]]))) fail();
    attachCampaignRuntime(state,CONFIG);
    attachPlayerFields(state,player);
    state.events = [];
    const ids = new Set();
    const register = id => { if (!Number.isSafeInteger(id) || id<0 || id>state.nextId || ids.has(id)) fail(); ids.add(id); };
    const deadline = n => Number.isSafeInteger(n) && n>=0;
    const fogWords = Math.ceil((OPEN_WORLD.boardSize/OPEN_WORLD.fogCell)**2/32);
    for (const id of initialized) withBoard(state,id,() => {
        const record = boardRecord(state), def = boardDefinition(state), ec = record.ecology;
        if (migrate && ec) {
            ec.dormantVillages = [];
            ec.dormantProjectiles = [];
        }
        if (record.boardId !== id || !Array.isArray(record.units) || !Array.isArray(record.nodes) ||
            !Array.isArray(record.villages) || !Array.isArray(record.projectiles) ||
            !ec || !Array.isArray(ec.groups) || ec.groups.length !== def.groups.length ||
            !Array.isArray(ec.villageSlots) || ec.villageSlots.length !== OPEN_WORLD.villageCount ||
            !ec.sleeping || typeof ec.sleeping !== 'object' || Array.isArray(ec.sleeping) ||
            !Array.isArray(ec.dormantVillages) || !Array.isArray(ec.dormantProjectiles) ||
            ec.dormantVillages.some((entry) => !entry?.village || entry.village.id === 0 ||
                !Array.isArray(entry.units) || entry.units.some((u) => u.villageId !== entry.village.id ||
                    (u.type === 'worker' && u.nodeId != null))) ||
            !Array.isArray(ec.discovered) || ec.discovered.length !== fogWords ||
            ec.discovered.some(n => !Number.isInteger(n) || n<0 || n>0xffffffff)) fail();
        record.effects = [];
        const units = savedBoardUnits(record), byId = new Map(units.map(u=>[u.id,u]));
        const villages = savedBoardVillages(record), shots = savedBoardProjectiles(record);
        if (migrateLevels) migrateBoardUnitLevels(def, ec, villages, units);
        if (migrateGroups) migrateGroupMemberLevels(def, ec);
        const owners = new Map(villages.map(v=>[v.id,v]));
        const dormantIds = new Set(ec.dormantVillages.map((entry) => entry.village.id));
        if (record.units.some((u) => dormantIds.has(u.villageId))) fail();
        const slots = new Set();
        for (const v of villages) {
            register(v.id);
            if ((v.base.compactGrid ?? false) !== (v === player)) fail();
            if ((v.id===0)!==(v===player) || (v.id===0 && id!==data.currentBoardId) ||
                v.boardId!==id || v.base.boardId!==id || v.base.id!==v.id ||
                !FACTIONS[v.factionId] || !v.buildings || !v.research || !v.upgrades ||
                VILLAGE_FIELDS.some(k=>!Object.hasOwn(v,k))) fail();
            if (v.villageSlot !== undefined) {
                const slot=ec.villageSlots[v.villageSlot];
                if (!slot || slot.entityId!==v.id || slots.has(v.villageSlot) ||
                    !validUnitLevel(v.ecologyLevel)) fail();
                slots.add(v.villageSlot);
            }
            for (const building of v.buildings) register(building.id);
            validateSnapshot({...state,...v,openWorld:data,aiAcc:record.aiAcc,units:[],nodes:[],projectiles:[],allBuildings:v.buildings,boardDepositDefs:def.deposits});
            attachVillage(state,v);
        }
        for (const u of units) {
            register(u.id);
            const owner=owners.get(u.villageId);
            const detachedCorpse = isAirborneCorpse(u) && !u.spawnOrigin;
            if (u.boardId!==id || u.hp>u.maxHp || !FACTIONS[u.factionId] ||
                (u.villageId!==null
                    ? (!owner || owner.factionId!==u.factionId || u.spawnOrigin)
                    : (!detachedCorpse && (!u.spawnOrigin || u.factionId!==1)))) fail();
        }
        for (const [key,list] of Object.entries(ec.sleeping)) {
            if (!Array.isArray(list)) fail();
            for (const u of list) if ((!u.spawnOrigin && !isAirborneCorpse(u)) ||
                (u.hp <= 0 && !awaitingFuseBurst(u) && !isAirborneCorpse(u)) ||
                String(chunkAt(u.x,u.y))!==key) fail();
        }
        let occupied=0;
        ec.groups.forEach((group,index)=>{
            const template=def.groups[index];
            if (group.id!==index || group.zoneId!==template.zoneId || group.classId!==template.classId ||
                !deadline(group.generation) || !deadline(group.attempt) || !deadline(group.dueMs) || !Array.isArray(group.members) ||
                (group.pressure !== undefined && (!Number.isInteger(group.pressure) ||
                    group.pressure < 1 || group.pressure > 3 || group.generation < 2)) ||
                group.level !== undefined || group.growthLevel !== undefined ||
                (group.continuousComposition !== undefined && (group.continuousComposition !== true ||
                    group.pressure !== undefined || group.growthForce === undefined || group.generation < 2)) ||
                (group.growthForce !== undefined && (!Number.isFinite(group.growthForce) ||
                    group.growthForce < 0 || group.generation < 2))) fail();
            if (!group.generation) { if(group.members.length || group.home!==null) fail(); return; }
            const bossCount = group.members.reduce((count, member) => count + Number(member?.boss === true), 0);
            const { size: [min,max], levels: [lo,hi], pool, maxBosses } = fieldGroupRules(def, group, group.pressure, bossCount);
            const size = group.members.length;
            const earlierPack = !group.continuousComposition && bossCount === 1 && group.pressure >= 2
                ? fieldGroupRules(def, group).size : null;
            const validSize = (size >= Math.floor(min) && size <= Math.ceil(max)) ||
                (earlierPack && size >= earlierPack[0] && size <= earlierPack[1]);
            const bossLimit = group.continuousComposition ? encounterBossLimit(group.growthForce, size) : maxBosses;
            if (!fieldGroupHomeAllowed(def, group, group.home) ||
                !validSize || bossCount > bossLimit) fail();
            const bossTypes = bossCount > 1 ? new Set() : null;
            group.members.forEach((member,i)=>{
                if (!member) fail();
                const validType = i < bossCount
                    ? member.boss === true && CAMPAIGN_BOSS.types.includes(member.type) && !bossTypes?.has(member.type)
                    : member.boss === undefined && pool.includes(member.type);
                if (!validType || !validUnitLevel(member.level) || member.level < lo || member.level > hi ||
                    !deadline(member.dueMs) || !deadline(member.attempt)) fail();
                if (i < bossCount) bossTypes?.add(member.type);
                if (member.entityId===null) return;
                const u=byId.get(member.entityId), o=u?.spawnOrigin;
                if (!u || !o || u.type!==member.type || u.level!==member.level || u.boss !== member.boss ||
                    o.boardId!==id || o.zoneId!==group.zoneId || o.groupId!==group.id ||
                    o.generation!==group.generation || o.memberIndex!==i || member.dueMs!==0 ||
                    (u.hp<=0 && !awaitingFuseBurst(u))) fail();
                occupied++;
            });
        });
        if (occupied!==units.filter(u=>u.spawnOrigin).length) fail();
        ec.villageSlots.forEach((slot,i)=>{
            if (slot.id!==i || !deadline(slot.dueMs) || !deadline(slot.sequence) ||
                (slot.entityId!==null && (!slots.has(i) || owners.get(slot.entityId)?.villageSlot!==i))) fail();
        });
        const deposits=new Set();
        for (const node of record.nodes) { register(node.id); if (node.boardId!==id) fail();
            if (node.deposit!==undefined) { if(deposits.has(node.deposit)) fail(); deposits.add(node.deposit); } }
        if (deposits.size!==def.deposits.length) fail();
        for (const shot of shots) { register(shot.id); if(shot.boardId!==id) fail(); }
        validateSnapshot({...state,...player,openWorld:data,buildings:[],queue:[],units,nodes:record.nodes,projectiles:shots,
            aiAcc:record.aiAcc,allBuildings:villages.flatMap(v=>v.buildings),boardDepositDefs:def.deposits});
        for (const unit of units) unit.z ??= 0;
        validateCombatAlerts(state);
        restoreWorkerAssignments(state);
        if (migrate) {
            activateNeighborhood(state);
            settleNeighborhood(state, (u) => assignWorkerNode(state, u), true);
        }
    });
    if (data.legacyPending!==undefined) {
        if (!Array.isArray(data.legacyPending) || data.legacyPending.length!==CONFIG.boards.length) fail();
        for (let id=0;id<data.legacyPending.length;id++) {
            const pending=data.legacyPending[id]; if(!pending) continue;
            if (data.boards[id] || !Array.isArray(pending.loot) || !Array.isArray(pending.strongholds)) fail();
            for (const node of pending.loot) { register(node.id); if(node.boardId!==id || node.deposit!==undefined || !hasSalvage(node)) fail(); }
            for (const item of pending.strongholds) {
                if (!item.village || item.village.id===0 || item.village.board!==id || !Array.isArray(item.units) || !Array.isArray(item.village.buildings)) fail();
                register(item.village.id);
                for (const b of item.village.buildings) register(b.id);
                for (const u of item.units) {
                    if (migrateLevels) migrateIndividualLevel(u);
                    if (!validLeveledUnit(u)) fail();
                    register(u.id);
                }
            }
        }
    }
    return state;
}
export function isOutdatedCampaignSave(snapshot) {
    return !!snapshot && (snapshot.schema === 1 || snapshot.schema === 2 ||
        (snapshot.mode === 'campaign' && snapshot.openWorld?.generationVersion !== CAMPAIGN_TERRAIN_GENERATION));
}
export function restoreGame(snapshot) {
    if (isOutdatedCampaignSave(snapshot)) throw new Error(OUTDATED_SAVE);
    if ([6, 7, 8, 9, OPEN_WORLD.schema].includes(snapshot?.schema)) return restoreOpenCampaign(snapshot);
    if (![3, 4, SAVE_FORMAT].includes(snapshot?.schema)) throw new Error(OUTDATED_SAVE);
    const state = JSON.parse(JSON.stringify(snapshot));
    migrateChipGrowth(state);
    migrateClock(state);
    delete state.specialWarningRemaining;
    if (state.checkpoint) delete state.checkpoint.specialWarningRemaining;
    // 기존에 지급된 칩·연구는 그대로 유지하고 폐지된 거점 상태만 버린다.
    delete state.outposts;
    removeLegacyFrontier(state);
    for (const unit of state.units) if (unit.level === undefined || unit.fusionRank !== undefined) migrateIndividualLevel(unit);
    if (state.checkpoint) for (const unit of state.checkpoint.units)
        if (unit.level === undefined || unit.fusionRank !== undefined) migrateIndividualLevel(unit);
    validateWorld(state);
    migrateBuildingInvestment(state);
    for (const village of state.villages) attachVillage(state, village);
    attachPlayerFields(state);
    restoreUnitHealth(state);
    migrateProjectileLaunches(state);
    roundParts(state);
    state.effects = [];
    state.events = [];
    state.combatAlerts ??= {};
    for (const unit of state.units) {
        unit.z ??= 0;
        if (unit.turretProvoked) {
            // Carry over the old counter-battery flag once, then use the shared alert model.
            recordCombatAlert(state, unit, state.base);
            delete unit.turretProvoked;
        }
    }
    if (state.mode === 'campaign') {
        if (state.portalWorld !== true) migratePortalWorld(state);
        placeDeposits(state);
    }
    restoreWorkerAssignments(state);
    recoverSavedPositions(state);
    return state.mode === 'campaign' ? upgradeLegacyCampaign(state) : state;
}
