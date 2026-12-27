import { emitPlayerEvent } from './player-events.js';
import { createChallenges, isUnlocked, progress, validChallenges, validCombatMarks } from './challenges.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { machineSlot, mountOwner } from './machine-slots.js';
import { COMBAT_LABELS } from './combat-labels.js';
import {
    crateOrigin, noteConquest, noteDelivery, noteFieldKill, noteLanding, notePickup, noteRepair,
    resetFieldLife, validCargoMarks, validFieldMemory,
} from './challenge-field.js';
import { VILLAGE_JUMP, VillageJump } from './village-jump.js';
import { VillageCollision } from './village-collision.js';
import { ActorMotion } from './actor-motion.js';
import { VillageIdentity } from './village-identity.js';
import { noteVillageScan, noteRival, noteVillageDefeat, rememberedContact, validPlayerVillageIntel, validVillageNews } from './village-news.js';
import { ownedRemoteEncounters, validEncounter } from './remote-encounter.js';
import { stepFieldStudy, validStudy } from './tactical-forecast.js';
import { SettlementProfile, SETTLEMENT_STYLES } from './settlement-profile.js';
import { CombatPower } from './combat-power.js';
import { settlementLayout } from './settlement-layout.js';
import {
    hasOutput, suppressOutput, advanceEffects, presentationTimelines, battleReports,
} from './simulation-output.js';
export { battleReports, presentationTimelines } from './simulation-output.js';
import { createBrain, validBrain, villageCommands } from './village-ai.js';
import { validPart } from './body-layout.js';
import { initArticulation, chainSpec, contactBodies, closestBody, prepareLink, finishLink, linkImpulse, coupleChain, validChain } from './articulated-body.js';
import { CAMPAIGN_TERRAIN_GENERATION } from './campaign-terrain.js';
import {
    SQUAD_BUILDINGS,
    UNIT_BASE,
    UNIT_STATS,
    STRONGHOLDS, IC_COLLAPSE, SQUAD_LAUNCH, squadRoofHeight,
    DEPOSITS,
    WILD_FACTION, GUARD_FACTION, villageFaction, factionsHostile,
    MULTIPLAYER_MAX_PLAYERS,
    MULTIPLAYER_PLAYER_FACTIONS,
    extendContent,
    WORLD_LINKS,
    STARTER_ROUTE,
    PORTAL,
} from './content.js';
import { MULTIPLAYER_TICK_MS } from './multiplayer-protocol.js';
import {
    OPEN_WORLD, WorldEcology, WorldPressure, EcologyGrid,
} from './world-ecology.js';
import {
    BoardPopulation, CampaignBoards, CampaignNeighborhood,
} from './board-runtime.js';

import { hasSalvage, presentSalvage } from './salvage.js';
import { rulesOf } from './mode-rules.js';
import { ALL_ZONES, BOARD_COUNT, ZONES_PER_BOARD, boardZones, regionZone, zonesAround } from './multiplayer-grid.js';
import { analyzeRegion, entityRegion, ownsRegion, stampRegionBoard, projectRegionSnapshot, composeRegionSnapshots, extractAbandonedShards, REGION_ID_STRIDE } from './multiplayer-region.js';
import { UNIT_LEVEL, UnitGrowth } from './unit-growth.js';
import {
    SeededPRNG, tickTime, statelessRandom, UniformGrid,
    ObstacleField, SurfaceMotion, MotionResult, pointSegmentDistance,
    ContactSolver, ContactEvent, ACTIVE, DYNAMIC, PAIRS, VERTICAL, SEPARATE, PASS, SOFT, SOLID,
    PathGrid, RouteFinder, UNREACHED,
} from './simulation-sdk.js';
import { TerrainNavigation } from './terrain-navigation.js';
import { UnitImpactModel } from './unit-impact.js';
import { RADAR_LIMITS, inScanRange, sampleRadar, surveyedDeposits } from './radar.js';
import { rectangleTypes, rectangleCells, fitsRectangle } from './rect-build.js';
import { checkVolley, noteDamage, noteOrbit } from './challenge-combat.js';
import { MACHINE_BUILDINGS, stepMachines, machineDrive } from './machines.js';
import { occupiesCell, touchesCell } from './grid-patterns.js';
import { ORBIT_CLEARANCE_Z, OrbitMotion, orbitGap, orbitGeometry, orbitTargetClearance } from './orbit.js';
import { buildRallySlots } from './rally-formation.js';
import { unitBodyScale, giantPattern, bossPatternsFor, fighterPower, FACILITY_DEFENSE_WEIGHTS } from './campaign-encounters.js';
import { GIANTS } from './giants.js';
import { captureBodies, sweepTools } from './giant-sweep.js';
import { BOSS_PATTERN_EFFECT, stepBossPatterns, validBossPatterns } from './boss-patterns.js';
import { bossStrikeTouches, createBossStrikeShape } from './boss-pattern-geometry.js';

// Game policy and tuning are local. Shared geometry, timing and spatial algorithms are GameKit.
import {
    VillageFrame, VillageHull, VillageRoute, VILLAGE_CELL, VillageTerrain,
} from './village-footprint.js';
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
    settlementPolicyMs: 2000,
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

const socketDefinition = (type, parts) => ({
    w: 1,
    h: 1,
    cost: { parts, energy: 0 },
    buildMs: 4000,
    patternOnly: type !== 'socket',
});

export const CONFIG = {
    timing: TIMING,
    tickRate: 1000 / TIMING.simulationStepMs,
    seed: 271828,
    version: '0.74.8',
    villageSpeed: 60,
    units: {
        worker: {
            name: '일꾼',
            description: '부품을 찾아 마을까지 운반합니다.',
            ...UNIT_STATS.worker,
            radius: 8,
            color: '#efbd54',
        },
        melee: {
            name: '돌격봇',
            description: '적에게 달라붙어 전선을 만듭니다.',
            ...UNIT_STATS.melee,
            radius: 9,
            color: '#409aca',
        },
        ranged: {
            name: '원거리',
            description: '전선 뒤에서 에너지 탄을 발사합니다.',
            ...UNIT_STATS.ranged,
            radius: 8,
            color: '#a68bce',
            frontOffset: -60,
        },
        shield: {
            name: '방패병',
            description: '전면 피해를 줄이고 충격을 버팁니다.',
            ...UNIT_STATS.shield,
            radius: 11,
            mass: 4,
            color: '#5db2ad',
            frontOffset: 55,
            assaultSpeed: UNIT_STATS.shield.speed,
        },
    },
    buildings: {
        core: {
            name: '코어',
            workers: Object.freeze({ type: 'worker', capacity: 5 }),
            description: '마을의 중심. 파괴되면 안전한 곳에서 재건할 수 있습니다.',
            w: 2,
            h: 2,
            cost: { parts: 0, energy: 0 },
            buildMs: 0,
            max: 1,
            powerPerSecond: 5,
            color: '#f1c46a',
        },
        ...SQUAD_BUILDINGS,
        ...MACHINE_BUILDINGS,
        socket: {
            ...socketDefinition('socket', 50),
            name: '다이오드',
            description: '남은 체력이 가장 낮은 적부터 공격합니다.',
            color: '#eed07a',
            weapon: { kind: 'diode', range: 400, damage: 10, intervalMs: 1000, energy: 1 },
        },
        orbit: {
            ...socketDefinition('orbit', 100),
            name: '궤도 회전기',
            description: '구체가 마을 둘레를 돌며 가까운 적에 맞춰 궤도를 조절합니다. 전류를 써서 가속하고 밀어냅니다.',
            color: '#64ecff',
            weapon: { kind: 'orbit', range: 150, mass: 2, intervalMs: 1000, energy: 1,
                idleSpeed: 80, activeSpeed: 320, idleClearance: 35, orbRadius: 14, count: 2,
                spinUpMs: 240, coastMs: 360, radiusResponseMs: 240 },
        },
        generator: {
            ...socketDefinition('generator', 150),
            name: '발전소',
            description: '전류를 생산하고 저장 용량을 늘립니다.',
            storageCapacity: 100,
            powerPerSecond: 5,
            color: '#64c8b2',
        },
        capacitorTurret: {
            ...socketDefinition('capacitorTurret', 200),
            name: '포격포',
            description: '적이 모인 땅을 표시하고 높은 포물선으로 범위 공격을 합니다.',
            color: '#e58d95',
            weapon: { kind: 'lob', range: 1000, minRange: 100, damage: UNIT_BASE.damage * 2,
                intervalMs: 2000, energy: 5, splashRadius: 80, flightMs: 1500, impulse: 255, arcHeight: 220 },
        },
        missileTurret: {
            ...socketDefinition('missileTurret', 300),
            name: '유도 미사일',
            description: '미사일이 적을 나눠 추적하고 착탄 지점 주변에 작은 폭발을 일으킵니다.',
            color: '#ff9962',
            weapon: { kind: 'swarm', range: 900, damage: UNIT_BASE.damage, intervalMs: 3000,
                energy: 8, count: 4, staggerMs: 100, riseMs: 400, hoverMs: 300, hoverHeight: 130,
                splashRadius: 40, impulse: 100, warningMs: 450, impactMs: 360,
                speed: 700, flightMs: 2500 },
        },
        radar: {
            ...socketDefinition('radar', 500),
            unique: true, name: '레이더', color: '#39cfc0',
            description: '주변 자원과 적을 탐지하고 원정에서 필드 IC 전력을 분석합니다.',
            scanRadius: OPEN_WORLD.radarRadius, scanIntervalMs: 5000, energyPerScan: 5,
        },
        engine: {
            ...socketDefinition('engine', 600),
            unique: true, name: '오버클록 엔진', color: '#6294ff',
            description: '이동을 계속하면 가속하고 멈추면 가속이 초기화됩니다.',
            speedMultiplier: 2, rampMs: 8000, energyPerSecond: 8,
        },
        magnet: {
            ...socketDefinition('magnet', 700),
            unique: true, name: '전자석 회수기', color: '#ef6969',
            description: '일꾼이 채굴한 부품과 근처 전리품을 가까운 순서로 회수합니다.',
            pickupRange: 900, pickupIntervalMs: 200, energyPerPickup: 1, effectMs: 550,
        },
        coilTurret: {
            name: '유도 코일탑',
            description: '연쇄 전격 · 적 이동 감속',
            ...socketDefinition('coilTurret', 250),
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
    // One contact/impulse policy for every unit and attack. World units and milliseconds.
    impact: {
        durationMs: 350, halfLifeMs: 175, contactMs: 200, maxSpeed: 320, settleSpeed: 5,
        restitution: 0.5, staggerSpeed: 45, hitStopMs: 100, hitStopCooldownMs: 300,
        referenceDamage: UNIT_BASE.damage, maxStrength: 2.5, edgeStrength: 0.25, recoilFraction: 0.2, hullKickLimit: 72,
        // Like Rice, Beans & Boom!, a strong contact launches at the same ground/lift
        // ratio regardless of mass. Pinmori caps the speed for its own combat spacing.
        launch: { gravity: ActorMotion.gravity, liftRatio: 0.625, airDrag: ActorMotion.airDrag, maxSpeed: 560, burstGain: 2, ramGain: 3 },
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
    economy: { mineMs: 1000, energySampleMs: 1000, energyWindowMs: 5000 },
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
const RESIDENT_TYPES = Object.keys(CONFIG.units);
const MAX_RESERVED_VILLAGE_UNITS = MAX_VILLAGE_UNITS - 1 + Math.max(
    ...Object.values(CONFIG.buildings).map(def => def.squad?.capacity ?? 0),
);
const CAMPS = Object.entries(CONFIG.camps);
const MAX_ACTOR_RADIUS = Math.max(...Object.values(CONFIG.units).map((unit) => unit.radius)) * UNIT_LEVEL.maxSize;
const MAX_CAMPAIGN_ACTOR_RADIUS = Math.max(
    MAX_ACTOR_RADIUS,
    ...Object.values(GIANTS).map((giant) => giant.radius * UnitGrowth.size(UNIT_LEVEL.maxLevel)),
);
const actorRadiusLimit = (state) => CampaignBoards.isOpen(state) ? MAX_CAMPAIGN_ACTOR_RADIUS : MAX_ACTOR_RADIUS;
export const SAVE_FORMAT = OPEN_WORLD.schema;
export const MULTIPLAYER_FORMAT = 38;
export const OUTDATED_SAVE = '이전 버전의 원정 기록은 이어 할 수 없어요. 새 원정을 시작해 주세요.';
export const TIME = tickTime({ tickRate: CONFIG.tickRate });
// Tick indices are sequence numbers. Ask GameKit whether the elapsed phase crosses a period,
// without adding persistent counters for stateless global cadence (audio and deposit refill).
function periodDue(state, periodMs, tick = state.tick) {
    if (tick === 0) return false;
    const previousUnits = (tick - 1) * (TIME.start(1000) / TIME.tickRate);
    return TIME.fires(previousUnits % TIME.start(periodMs), periodMs) > 0;
}
const MAX_TURRET_RANGE = Math.max(
    ...Object.values(CONFIG.buildings).map((building) => building.weapon?.range ?? 0),
);
const COIL = CONFIG.buildings.coilTurret.weapon;
const PROJECTILE = { speed: 450, radius: 4, durationMs: 1400 };
const TURRET_PROJECTILE = { diodeSpeed: 1100, radius: 4, flightSlackMs: 600 };
export const FP = 100;
const unitImpact = new UnitImpactModel(FP, TIME, CONFIG.impact, impactMass);

const IMPACT_REMAINDER_SCALE = 10000;
const FOLLOW = Object.freeze({ arrivalMs: 200, settleDistance: 1, bodyGap: 6, hullClearance: 45, goldenAngle: 2.399963229728653 });
const ATTACK_ADVANCE = { clearance: 100, startMargin: 25 };
// The escort alert is sampled at the existing AI cadence.
const ESCORT = Object.freeze({
    scan: 900, guard: 250, dangerFloor: 10, pathPreview: 20,
});
export const MARCH = Object.freeze({
    deployment: ESCORT.scan,
    speedMultiplier: 2,
    approach: ESCORT.guard,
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
export const SALVAGE = {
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
const DISTANCE = (a, b) => DMath.hypot(a.x - b.x, a.y - b.y);
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
export function getBuildingPosition(base, building, output = {}) {
    const cell = VillageFrame.cellSize(base);
    return VillageFrame.toWorld(base,
        (building.col + building.w / 2 - base.cols / 2) * cell,
        (building.row + building.h / 2 - base.rows / 2) * cell, output);
}

const VILLAGE_GROWTH = Object.freeze({
    initialHp: 1500,
    coreHpGains: [1000, 2000],
    firstExpansionCellCost: 25,
    expansionCellCostStep: 6.25,
});
export function getBuildingPowerPerSecond(building) {
    return building?.progress >= 1 ? CONFIG.buildings[building.type].powerPerSecond ?? 0 : 0;
}

export function hasFacility(state, type) {
    return state.buildings.some(b => b.type === type && b.progress >= 1);
}
export function engineActive(state) {
    return state.base.overclock > 0 && state.base.moving;
}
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
    const padPowerPerSecond = getCircuitEffect(state)?.powerPerSecond ?? 0;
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
    return VillageHull.rayDistance(base, dx || (dy ? 0 : 1), dy);
}
export const getVillageLevel = (base) => (base.cols - 4) / 2;
const gridStage = (base) => getVillageLevel(base) - 1;
const villageExpansionCost = (level) => {
    const current = SettlementProfile.grid(level);
    const next = SettlementProfile.grid(level + 1);
    const addedCells = next.cols * next.rows - current.cols * current.rows;
    const cellCost = VILLAGE_GROWTH.firstExpansionCellCost +
        VILLAGE_GROWTH.expansionCellCostStep * (level - 1);
    return { parts: addedCells * cellCost, energy: 0 };
};
const gridRadiusLimit = (large) => large ? OPEN_WORLD.portalClearance / 2 : 1500 / 3;
function validVillageGrid(base, large) {
    if (!base || ![0, 1, 2].includes(base.stage) ||
        !Number.isSafeInteger(base.cols) || !Number.isSafeInteger(base.rows)) return false;
    // A denser deck must not unlock additional grid levels.
    if (base.compactGrid && base.cols > 40) return false;
    const level = getVillageLevel(base);
    if (!Number.isSafeInteger(level) || level < 1 || base.rows !== SettlementProfile.grid(level).rows)
        return false;
    const shape = VillageFrame.shape(base);
    return DMath.hypot(shape.halfWidth, shape.halfHeight) <= gridRadiusLimit(large);
}

export function getVillageExpansion(state) {
    const base = state.base;
    const level = getVillageLevel(base);
    const next = SettlementProfile.grid(level + 1);
    const cost = villageExpansionCost(level);
    const used = state.buildings.reduce((sum, b) => sum + (b.cells?.length ?? b.w * b.h), 0);
    const result = {
        ok: false,
        code: 'inactive',
        level,
        cols: base.cols,
        rows: base.rows,
        coreHpGain: VILLAGE_GROWTH.coreHpGains[level - 1] ?? 0,
        nextCols: next.cols,
        nextRows: next.rows,
        used,
        cells: base.cols * base.rows,
        nextCells: next.cols * next.rows,
        cost,
    };
    if (state.status !== 'playing' || base.hp <= 0) return result;
    const enlarged = { ...base, ...next };
    if (!validVillageGrid(enlarged, CampaignBoards.isOpen(state)))
        return { ...result, code: 'limit' };
    if (!costAvailable(state, cost)) return { ...result, code: 'parts' };
    const rt = runtime(state);
    const { terrain } = villageNavigation(rt, base);
    const villages = CampaignBoards.isOpen(state) ? BoardPopulation.villages(CampaignBoards.record(state)) : state.villages;
    if (!terrain.poseClear(enlarged) ||
        villages.some((v) => v.id !== ownerId(state) && v.base.hp > 0 && VillageHull.separation(enlarged, v.base)))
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
    if (state.identity) state.identity = { ...state.identity, stage: state.identity.stage + 1 };
    state.base.maxHp += plan.coreHpGain;
    state.base.hp += plan.coreHpGain;
    state.base.stage = Math.min(plan.level, VILLAGE_GROWTH.coreHpGains.length);
    Object.assign(state.base, { cols: plan.nextCols, rows: plan.nextRows, route: null });
    state.base.radius = VillageFrame.shape(state.base).halfWidth;
    recoverVillagePosition(state, runtime(state));
    effect(state, 'ring', state.base.x, state.base.y, {
        radius: VillageFrame.shape(state.base).halfWidth, durationMs: 1200,
    });
    event(state, 'build', `마을 Lv.${plan.level + 1} · +${plan.nextCells - plan.cells}칸`, {
        villageExpanded: true,
        level: plan.level + 1,
        parts: plan.cost.parts,
        addedCells: plan.nextCells - plan.cells,
    });
}

export const SQUAD_REFILL_MS = 2000;
const initialSquadSize = (squad) => Math.ceil(squad.capacity / 2);
function squadOf(building) {
    const def = CONFIG.buildings[building.type];
    const squad = def.workers && building.replenishMs != null ? def.workers : def.squad;
    if (!squad || building.rosterCap == null) return squad;
    return { ...squad, capacity: Math.min(squad.capacity, building.rosterCap) };
}

// Only completed buildings field a squad. Construction also reserves the safety limit.
export function capacity(state, includePending = false) {
    let total = 0;
    for (const building of state.buildings) {
        if (includePending || building.progress >= 1) total += squadOf(building)?.capacity ?? 0;
    }
    return total;
}
const unitCounts = (state) => {
    const counts = Object.fromEntries(RESIDENT_TYPES.map((type) => [type, 0]));
    const id = ownerId(state);
    for (const unit of state.units) if (unit.villageId === id && unit.hp > 0) counts[unit.type]++;
    return counts;
};
const nextId = (state) => ++worldOf(state).nextId;
const costAvailable = (state, cost) =>
    state.resources.parts >= cost.parts && state.resources.energy >= cost.energy;
const spend = (state, cost, category) => {
    state.resources.parts -= cost.parts;
    state.resources.energy -= cost.energy;
    if (cost.energy && category) recordPower(state, category, cost.energy);
};
function recordPower(state, category, value) {
    if (!hasOutput(state)) return;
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
        samples[index] = { second, repair: 0, turret: 0, orbit: 0, engine: 0, magnet: 0, radar: 0, generation: 0 };
    samples[index][category] += value;
}

const VILLAGE_FIELDS = [
    'base',
    'resources',
    'energyCap',
    'buildings',
    'order',
    'recallRemaining',
    'powerAcc',
    'stats',
];
const PORTAL_TRAVEL = new WeakMap();

const worldOf = (state) => state.world ?? state;

function launchDeckPose(state, timeMs = state.elapsedMs) {
    const { stage, moving, compactGrid, cols, rows } = state.base;
    return { stage, moving: Boolean(moving), timeMs, ...(compactGrid && { compactGrid, cols, rows }) };
}
function validLaunchDeck(deck) {
    return !!deck && [0, 1, 2].includes(deck.stage) && typeof deck.moving === 'boolean' &&
        (!deck.compactGrid || validVillageGrid(deck, true)) &&
        Number.isSafeInteger(deck.timeMs) && deck.timeMs >= 0;
}
function primaryPlayer(state) {
    if (!worldOf(state).multiplayer) return state.villages[0];
    const ids = CampaignBoards.playerIds(state);
    return state.villages?.find(v => ids.includes(v.id)) ??
        worldOf(state).openWorld.boards.filter(Boolean).flatMap(b => b.villages).find(v => ids.includes(v.id));
}
const ownerId = (state) => state.world ? state.id : worldOf(state).multiplayer ? primaryPlayer(state)?.id : 0;
const portalKey = state => worldOf(state).multiplayer ? state : worldOf(state);
const portalFor = state => playerOwned(state) ? PORTAL_TRAVEL.get(portalKey(state)) : null;
export const getWorldMap = (state) =>
    CampaignBoards.isOpen(state) ? CampaignBoards.definition(state).map : rulesOf(state).arena ?? CAMPAIGN_MAP;
export const playerOwned = (state) => CampaignBoards.playerIds(state).includes(ownerId(state));
const owned = (state, unit) => unit.villageId === ownerId(state);
const factionOf = actor => actor.factionId ?? actor.side ?? 0;
export const hostile = (source, target) => factionsHostile(factionOf(source), factionOf(target));
const villageOf = (state, unit) =>
    unit.villageId == null
        ? worldOf(state)
        : (state.villages.find((v) => v.id === unit.villageId) ?? worldOf(state));
function attachVillage(world, village) {
    Object.setPrototypeOf(village, world);
    Object.defineProperty(village, 'world', { value: world });
    Object.assign(village.base, {
        id: village.id,
        villageId: village.id,
        ...(village.boardId != null && { boardId: village.boardId }),
        factionId: village.factionId,
        side: village.factionId === 0 ? 0 : 1,
        radius: VillageFrame.shape(village.base).halfWidth,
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
function growthLimit(profile, style, guard) {
    return profile.targetPower * (guard ? 1 : SettlementProfile.traitsOf(style).growth);
}

function settlementBrain(profile, style, guard) {
    // A group's preference is stable even when a later upgrade changes its map label.
    const identity = style === 'mixed' ? profile.style : style;
    return createBrain(identity, profile.layoutSeed, growthLimit(profile, identity, guard));
}

function villageMaxHp(stage) {
    return VILLAGE_GROWTH.coreHpGains.slice(0, stage).reduce((n, gain) => n + gain, VILLAGE_GROWTH.initialHp);
}

function makeSettlement(state, site, profile) {
    const { x, y, factionId, board, slotId } = site;
    const { stage, cols, rows, compactGrid } = profile;
    // A shared world is initialized as a campaign using the shared terrain generation.
    const roaming = slotId != null && rulesOf(state).roamingVillages &&
        state.openWorld?.generationVersion === CAMPAIGN_TERRAIN_GENERATION;
    const identity = roaming ? VillageIdentity.create(state.seed, board, slotId, site.sequence) : null;
    const layout = settlementLayout({ ...profile, roaming }, CONFIG);
    const style = SettlementProfile.styleOf(layout, profile.style);
    const brain = settlementBrain(profile, style, slotId == null || profile.opening);
    const fresh = initialGameState(state.mode, state.seed);
    const hp = profile.coreHp ?? villageMaxHp(stage);
    const id = nextId(state);
    const v = {
        id, board, boardId: board, factionId, style, brain,
        name: identity ? VillageIdentity.nameOf(identity) : site.name ?? SETTLEMENT_STYLES[style].label[0],
        ...(identity && { identity }),
        ...(slotId == null ? { stronghold: true } : { villageSlot: slotId }),
        ...(profile.opening && { opening: true }),
        home: { x, y }, discovered: false, policyAcc: 0,
        pendingRoster: true,
    };
    if (worldOf(state).multiplayer)
        v.regionZone = slotId == null ? regionZone(board, x, y)
            : CampaignBoards.record(state).ecology.villageSlots[slotId].regionZone;
    for (const key of VILLAGE_FIELDS) v[key] = fresh[key];
    v.resources.parts = 0;
    Object.assign(v.base, { x, y, hp, maxHp: hp, stage, cols, rows, compactGrid, dir: Math.PI });
    Object.assign(v.order, { x, y });
    attachVillage(state, v);
    for (const cell of layout) {
        const building = makeBuilding(v, cell.type, cell.col, cell.row);
        if (cell.cells) building.cells = cell.cells.map(c => ({ ...c }));
        if (cell.invested) building.invested = { ...cell.invested };
        if (cell.rosterCap != null) building.rosterCap = cell.rosterCap;
        v.buildings.push(building);
    }
    syncStorage(v);
    state.villages.push(v);
    recoverVillagePosition(v, runtime(state));
    return v;
}

const facilityByUnit = new Map(Object.entries(CONFIG.buildings)
    .filter(([, def]) => def.squad).map(([type, def]) => [def.squad.type, type]));
function squadFacility(unit) {
    if (unit === CONFIG.buildings.core.workers.type) return 'core';
    const facility = facilityByUnit.get(unit);
    if (!facility) throw new Error('부대 시설이 없습니다. ' + unit);
    return facility;
}

const populationOf = (counts) => Object.values(counts).reduce((sum, count) => sum + count, 0);

function canPlaceBirth(state, x, y, radius) {
    return !state.units.some(u => u.hp > 0 && (
        DMath.hypot(u.x - x, u.y - y) < u.radius + radius ||
        (u.deployment && DMath.hypot(u.deployment.landX - x, u.deployment.landY - y) < u.radius + radius)
    )) &&
        !state.villages.some(v => VillageHull.distance(v.base, { x, y }) < radius) &&
        (!CampaignBoards.isOpen(state) || (
            !CampaignBoards.record(state).ecology.dormantVillages.some(({ village }) => VillageHull.distance(village.base, { x, y }) < radius) &&
            !WorldEcology.for(CampaignBoards.record(state).ecology).sleepingNear({ x, y }, radius + actorRadiusLimit(state))
                .some(u => DISTANCE(u, { x, y }) < u.radius + radius)
        ));
}

function birthPosition(state, type) {
    const rt = runtime(state),
        base = state.base,
        radius = CONFIG.units[type].radius;
    const start = (worldOf(state).nextId % (2 ** 32)) * FOLLOW.goldenAngle;
    // Widen the search in crowded villages. A blocked exit never consumes a reinforcement.
    for (let k = 0; k < 192; k++) {
        const angle = start + k * FOLLOW.goldenAngle;
        const extent = hullExtent(base, DMath.cos(angle), DMath.sin(angle));
        const distance = extent + Math.max(SPAWN_PADDING, radius + 1) +
            Math.floor(k / 24) * (radius * 2 + 4);
        if (!positionFromAnchor(rt, base, base.x + DMath.cos(angle) * distance,
            base.y + DMath.sin(angle) * distance, radius, extent + radius + 1 / FP)) continue;
        const { x, y } = rt.motion;
        if (canPlaceBirth(state, x, y, radius)) return { x, y };
    }
    return null;
}

function squadCounts(state) {
    const counts = new Map();
    const owner = ownerId(state);
    for (const unit of state.units) {
        if (unit.villageId !== owner || unit.hp <= 0 || unit.buildingId == null) continue;
        counts.set(unit.buildingId, (counts.get(unit.buildingId) ?? 0) + 1);
    }
    return counts;
}

export function getSquadStatus(state, buildingId) {
    if (state.expeditionDisplay) return state.squads[buildingId] ?? null;
    const building = state.buildings.find(b => b.id === buildingId);
    const squad = building && squadOf(building);
    if (!squad) return null;
    const count = squadCounts(state).get(buildingId) ?? 0;
    return {
        type: squad.type,
        count,
        capacity: squad.capacity,
        progress: count >= squad.capacity ? 1 : building.replenishMs / SQUAD_REFILL_MS,
        size: building.cells?.length ?? 1,
    };
}

function squadLaunchPlan(state, building, type) {
    const { base } = state;
    if (base.jump) return null;
    const rt = runtime(state), radius = CONFIG.units[type].radius;
    const origin = getBuildingPosition(base, building);
    const { halfWidth, halfHeight } = VillageFrame.shape(base);
    const size = VillageFrame.cellSize(base);
    const heading = VillageFrame.heading(base);
    const local = VillageFrame.toLocal(base, origin.x, origin.y);
    const aim = DMath.hypot(local.x, local.y) >= size / 3 ? DMath.atan2(local.y, local.x) :
        halfWidth < halfHeight ? 0 : Math.PI / 2;
    const z = Math.round((VillageJump.deckHeight(base) +
        squadRoofHeight(CONFIG.buildings[building.type].patternOnly) * size / VILLAGE_CELL.width + 1) * FP) / FP;
    for (let ring = 0; ring < 7; ring++) {
        for (let lane = 0; lane < 9; lane++) {
            const offset = Math.ceil(lane / 2) * Math.PI / 10 * (lane % 2 ? 1 : -1);
            const angle = aim + offset, ux = DMath.cos(angle), uy = DMath.sin(angle);
            const pad = radius + 2;
            const edgeX = Math.abs(ux) < 1e-7 ? Infinity :
                (Math.sign(ux) * (halfWidth + pad) - local.x) / ux;
            const edgeY = Math.abs(uy) < 1e-7 ? Infinity :
                (Math.sign(uy) * (halfHeight + pad) - local.y) / uy;
            const distance = Math.min(edgeX, edgeY) + 23 + ring * (radius * 2 + 7);
            const dir = heading + angle;
            const landX = rt.surface.round(origin.x + DMath.cos(dir) * distance);
            const landY = rt.surface.round(origin.y + DMath.sin(dir) * distance);
            if (!rt.field.segmentClear(origin.x, origin.y, landX, landY, radius, null, true, 0) ||
                !canPlaceBirth(state, landX, landY, radius) ||
                state.villages.some(v => v.base !== base &&
                    VillageHull.segmentDistance(v.base, origin.x, origin.y, landX, landY) < radius)) continue;
            const impact = unitImpact.roofLaunch(landX - origin.x, landY - origin.y, z,
                clamp(ActorMotion.jumpHeight(distance), SQUAD_LAUNCH.minRise, SQUAD_LAUNCH.maxRise));
            if (impact) return { ...origin, z, dir, impact, landX, landY };
        }
    }
    return null;
}

function spawnSquadMember(state, building, launch = true) {
    const { type } = squadOf(building);
    if (!launch || type === 'worker') {
        const exit = birthPosition(state, type);
        return exit && addUnit(state, type, 0, exit.x, exit.y, { buildingId: building.id });
    }
    const plan = squadLaunchPlan(state, building, type);
    if (!plan) return null;
    const { x, y, z, dir, impact, landX, landY } = plan;
    return addUnit(state, type, 0, x, y, {
        buildingId: building.id, z, dir, impact,
        deployment: { x, y, z, landX, landY, startedMs: state.elapsedMs },
    });
}

function staffFacility(state, building, count, launch = true) {
    let spawned = 0;
    while (spawned < count && spawnSquadMember(state, building, launch)) spawned++;
    return spawned;
}

// Used only when placing a village with an empty roster.
function seedSquads(state) {
    for (const building of state.buildings) {
        const squad = squadOf(building);
        if (!squad || building.progress < 1) continue;
        staffFacility(state, building, initialSquadSize(squad), false);
    }
}

function replenishSquads(state, dtMs) {
    if (!rulesOf(state).replenish || state.base.hp <= 0) return;
    // The opening village refills slowly so the first battle stays winnable.
    if (state.opening) dtMs = Math.floor(dtMs / 3);
    const counts = squadCounts(state);
    for (const building of state.buildings) {
        const squad = squadOf(building);
        if (!squad || building.progress < 1) continue;
        if ((counts.get(building.id) ?? 0) >= squad.capacity) {
            building.replenishMs = 0;
            continue;
        }
        building.replenishMs = Math.min(SQUAD_REFILL_MS, building.replenishMs + dtMs);
        if (building.replenishMs < SQUAD_REFILL_MS) continue;
        const unit = spawnSquadMember(state, building);
        if (!unit) {
            building.replenishMs = Math.max(0, SQUAD_REFILL_MS - SQUAD_LAUNCH.retryMs);
            continue;
        }
        building.replenishMs = 0;
        state.stats.produced++;
        effect(state, 'produce', unit.x, unit.y, { side: unit.side, durationMs: 500 });
        event(state, 'produce', CONFIG.units[unit.type].name + ' 합류', {
            buildingId: building.id, x: unit.x, y: unit.y,
        });
    }
}

function syncStorage(state) {
    state.energyCap = energyCapacity(powerSources(state));
    state.resources.energy = Math.min(state.energyCap, state.resources.energy);
}

// A dismantled mount no longer owns a valid firing profile.
function clearTurret(state, id) {
    const world = worldOf(state);
    world.projectiles = world.projectiles.filter(shot => shot.buildingId !== id);
    if (CampaignBoards.isOpen(state)) {
        const ecology = CampaignBoards.record(state).ecology;
        ecology.dormantProjectiles = ecology.dormantProjectiles.filter(shot => shot.buildingId !== id);
    }
    const rt = RUNTIMES.get(CampaignBoards.runtimeKey(world));
    rt?.turretTargets.delete(id);
    rt?.firedTurrets.delete(id);
}

function disbandSquad(state, buildingId) {
    const world = worldOf(state);
    const former = new Set();
    world.units = world.units.filter(unit => {
        if (!owned(state, unit) || unit.buildingId !== buildingId) return true;
        if (unit.type === 'worker') dropWorkerCargo(state, unit);
        former.add(unit.id);
        return false;
    });
    if (!former.size) return;
    // Removing a roster is construction, not combat. No enemy kill,
    // salvage, pending special or old unit's in-flight attack survives it.
    const remains = shot => !former.has(shot.sourceId);
    world.projectiles = world.projectiles.filter(remains);
    if (CampaignBoards.isOpen(state)) {
        const ecology = CampaignBoards.record(state).ecology;
        ecology.dormantProjectiles = ecology.dormantProjectiles.filter(remains);
    }
}

const REBUILD_SPAWN_RADIUS = 3 * OPEN_WORLD.simulationChunk;
const REBUILD_SPAWN_MIN_SHIFT = 650;
const REBUILD_SPAWN_PLAYER_CLEARANCE = OPEN_WORLD.exclusion + PORTAL.exitSearchRadius;

function planMultiplayerRebuild(state, definition, army) {
    const {start, portals, strongholds} = definition;
    const world = worldOf(state), id = ownerId(state);
    const rng = new SeededPRNG(statelessRandom(world.seed ^ id, world.tick));
    const candidates = [];
    for (let ring = 1; ring <= REBUILD_SPAWN_RADIUS / OPEN_WORLD.simulationChunk; ring++) {
        for (let i = 0; i < 8; i++) {
            const angle = i * Math.PI / 4;
            candidates.push({
                x: Math.round(start.x + DMath.cos(angle) * ring * OPEN_WORLD.simulationChunk),
                y: Math.round(start.y + DMath.sin(angle) * ring * OPEN_WORLD.simulationChunk),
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
    for (const point of candidates) {
        if (!safe(point)) continue;
        const plan = planLocalArrival(state,point,army,{...state.base,heading:0,dir:0},id);
        if (plan&&safe(plan.base)) return plan;
    }
    return null;
}

const REBUILD_ESCAPE_MS = 4000;

function soloRebuildPositions(state, definition) {
    const opening = campaignOpening(definition);
    const record = CampaignBoards.record(state);
    const radius = OPEN_WORLD.starter.protectedRadius;
    const extent = (base) => {
        const shape = VillageFrame.shape(base);
        return DMath.hypot(shape.halfWidth, shape.halfHeight);
    };
    const deck = extent(state.base);
    const threats = [];
    function add(actor, reach) {
        if (actor.hp <= 0 || !hostile(state.base, actor)) return;
        const margin = deck + reach;
        if (DISTANCE(actor, opening) <= radius + margin + OPEN_WORLD.exclusion)
            threats.push({ actor, margin });
    }
    for (const { base } of BoardPopulation.villages(record)) add(base, extent(base) + MAX_TURRET_RANGE);
    for (const unit of BoardPopulation.units(record)) add(unit, unit.radius + unitRange(unit));

    // Prefer the usual opening when clear. In a crowded area maximize the
    // shortest gap to enemy fire, keeping nearer points first on ties.
    function clearance(point) {
        let gap = OPEN_WORLD.exclusion;
        for (const { actor, margin } of threats)
            gap = Math.min(gap, DISTANCE(actor, point) - margin);
        return gap;
    }
    return portalPositions(opening, radius)
        .map((point) => ({ point, gap: clearance(point) }))
        .sort((a, b) => b.gap - a.gap)
        .map(({ point }) => point);
}

function rebuild(state) {
    const rules = rulesOf(state);
    if (state.status !== 'defeat' || !rules.expedition) return;
    const definition = CampaignBoards.isOpen(state) ? CampaignBoards.definition(state) : null;
    const roster = initialRoster(state.buildings);
    const deck = { ...state.base, heading: 0, dir: 0 };
    const plan = definition && (rules.multiplayer ? planMultiplayerRebuild(state, definition, roster)
        : planLocalArrival(state, definition.start, roster, deck, ownerId(state), undefined,
            soloRebuildPositions(state, definition)));
    const start = definition ? plan?.base : { x: 400, y: 850 };
    if (!start) { event(state, 'warning', '재건할 안전 지점이 없습니다.'); return; }
    resetFieldLife(state);
    state.resources.parts = Math.floor(state.resources.parts * 0.75);
    state.resources.energy = Math.min(state.energyCap, Math.floor(state.resources.energy * 0.75));
    for (const unit of state.units)
        if (owned(state, unit) && unit.type === 'worker') dropWorkerCargo(state, unit);
    state.units = state.units.filter((u) => !owned(state, u));
    state.projectiles = state.projectiles.filter((p) => p.targetId !== ownerId(state) && (p.factionId ?? p.side) !== (state.factionId ?? 0));
    if (CampaignBoards.isOpen(state)) CampaignBoards.record(state).ecology.dormantProjectiles =
        CampaignBoards.record(state).ecology.dormantProjectiles.filter((p) => p.targetId !== ownerId(state) && (p.factionId ?? p.side) !== (state.factionId ?? 0));
    Object.assign(state.base, { ...start, hp: state.base.maxHp, hitMs: 0, dir: 0, heading: 0, turnBlockedMs: 0 });
    state.base.rebuildUntilMs = state.elapsedMs + REBUILD_ESCAPE_MS;
    delete state.base.nextPressureRaidMs;
    COMBAT_RADAR.delete(portalKey(state));
    if (CampaignBoards.isOpen(state)) {
        CampaignBoards.population(state).settle(state, (u) => assignWorkerNode(state, u), true);
        CampaignBoards.population(state).activate(state);
    }
    setBaseDestination(state.base);
    state.order = { type: 'follow', x: start.x, y: start.y, targetId: null };
    state.recallRemaining = 0;
    for (const b of state.buildings) if (squadOf(b)) b.replenishMs = 0;
    if (plan) placeRoster(state, roster, plan.positions);
    else seedSquads(state);
    if (plan && rules.multiplayer) state.lastMultiplayerRebuild = {...start,boardId:state.boardId};
    state.status = 'playing';
    delete state.defeatedBy;
    {
        const protectionSeconds = REBUILD_ESCAPE_MS / 1000;
        event(state, 'rebuild', `마을 재건 · 코어 보호 ${protectionSeconds}초`, { protectionSeconds });
    }
}
export function defeatPlayer(state) {
    if (state.openWorld && rulesOf(state).roamingVillages && state.status !== 'defeat')
        noteRival(state, event);
    state.base.hp = 0;
    delete state.base.jump;
    delete state.base.jumpAim;
    delete state.base.recoil;
    delete state.base.orbit;
    delete state.base.overclock;
    state.status = 'defeat';
    if (rulesOf(state).multiplayer) {
        setBaseDestination(state.base);
        state.order={type:'follow',x:state.base.x,y:state.base.y,targetId:null};
        for (const u of state.units) if (owned(state,u) && u.type==='worker') dropWorkerCargo(state,u);
        state.units=state.units.filter(u=>!owned(state,u));
        state.projectiles=state.projectiles.filter(p=>p.factionId!==state.factionId);
        const ec=CampaignBoards.record(state).ecology;
        ec.dormantProjectiles=ec.dormantProjectiles.filter(p=>p.factionId!==state.factionId);
    }
    PORTAL_TRAVEL.delete(portalKey(state));
    event(
        state,
        'defeat',
        '마을의 코어가 멈췄습니다. 시설을 유지하고 안전 지점에서 재건할 수 있어요.',
    );
}
// Initial squads use the same spawn rules as a newly joined player. The flag
// survives sleep/restore; losing a squad must never grant another free roster.
function deploySettlements(state, chunks, remote = []) {
    for (const v of state.villages) {
        if (!v.pendingRoster || (!remote.includes(v.id) && !chunks.has(EcologyGrid.chunk(v.base.x, v.base.y)))) continue;
        delete v.pendingRoster;
        seedSquads(v);
    }
}

// Remote ecology is allowed to advance only from its stable owner zone. A
// sealed relay step can never spend currency or move a worker in an unloaded
// neighbour; the local adapter owns every zone and takes the same path.
function ownsDormantTurn(state, village, units, margin) {
    const world = worldOf(state);
    if (!world.multiplayer?.region) return true;
    const own = zone => ownsRegion(world, zone);
    if (!own(village.regionZone)) return false;
    const board = CampaignBoards.processingBoard(state);
    return zonesAround(board, village.base, margin).every(own) &&
        units.every(unit => zonesAround(board, unit, margin).every(own));
}

// Distant villages take staggered economic turns. Temporarily attach just
// this owner's actors so the ordinary build, sensor, worker and movement
// routines own every transaction, without ticking a second combat engine.
function advanceDistantVillages(state) {
    const record = CampaignBoards.record(state), ec = record.ecology;
    const stride = CONFIG.tickRate;
    const batch = ec.dormantVillages.filter(({ village: v, units }) =>
        v.villageSlot != null && v.villageSlot % stride === state.tick % stride &&
        ownsDormantTurn(state, v, units, OPEN_WORLD.simulationChunk));
    if (!batch.length) return;
    const rt = runtime(state);
    const live = record.units, villages = record.villages, sleeping = ec.dormantVillages;
    for (const entry of batch) {
        const v = entry.village;
        // No catch-up for elapsed time on other boards.
        const ticks = Math.min(stride, state.tick - (v.lastFieldTick ?? 0));
        if (ticks <= 0) continue;
        v.lastFieldTick = state.tick;
        record.villages = villages.concat(v);
        record.units = live.concat(entry.units);
        ec.dormantVillages = sleeping.filter(e => e !== entry);
        try {
            if (v.pendingRoster) {
                delete v.pendingRoster;
                seedSquads(v);
            }
            for (let i = 0; i < ticks; i++) {
                v.recallRemaining = TIME.advance(v.recallRemaining);
                updateEconomy(v, state.tick - ticks + i + 1);
                v.policyAcc = TIME.every(v.policyAcc, TIMING.settlementPolicyMs, () => settlementPolicy(v));
            }
            entry.units = moveDistantVillage(state, rt, v, ticks);
            BoardPopulation.invalidateDormant(entry);
        } finally {
            record.units = live;
            record.villages = villages;
            ec.dormantVillages = sleeping;
        }
    }
}

// Carry the resting formation with its deck. Only workers walking to a
// resource or returning cargo need an independent destination at this scale.
function moveDistantVillage(state, rt, v, ticks) {
    const { base } = v;
    buildSpatial(state, rt);
    if (v.order.type === 'attack') planAttackAdvance(v, rt);
    const dt = ticks * TIME.stepMs;
    const desired = baseGoal(v, rt, dt);
    const terrain = villageNavigation(rt, base).terrain;
    const motion = { x: base.x, y: base.y, heading: VillageFrame.heading(base) };
    if (desired.x !== base.x || desired.y !== base.y || desired.turnTo != null) {
        const heading = VillageFrame.turnHeading(motion.heading, desired.turnTo ?? base.dir, dt);
        terrain.advancePose(base, { ...desired, heading }, motion);
        const next = { ...base, ...motion };
        if (BoardPopulation.villages(CampaignBoards.record(state)).some(other => other !== v && VillageHull.separation(other.base, next))) {
            motion.x = base.x;
            motion.y = base.y;
            motion.heading = VillageFrame.heading(base);
        }
    }
    const dx = motion.x - base.x, dy = motion.y - base.y;
    base.moving = !!(dx || dy);
    if (base.moving && base.overclock)
        spend(v, { parts: 0, energy: base.overclock * CONFIG.buildings.engine.energyPerSecond * dt / 1000 }, 'engine');
    if (base.target && !base.moving && motion.heading === VillageFrame.heading(base)) {
        if (!beginVillageTurnRecovery(v, rt)) stopBlockedVillage(v);
    }
    base.x = motion.x;
    base.y = motion.y;
    base.heading = motion.heading;
    assignWorkers(v, rt);
    const residents = state.units.filter(u => owned(v, u));
    for (const u of residents) {
        const job = u.type === 'worker' && (u.nodeId != null || u.carry) && TIME.done(v.recallRemaining);
        let x = u.x + dx, y = u.y + dy;
        if (job && u.hp > 0) {
            let goal = workerGoal(v, rt, u);
            for (let i = 1; i < ticks && u.action === 'mine' && u.nodeId != null; i++)
                goal = workerGoal(v, rt, u);
            if (goal && !goal.followBase) {
                const dest = directStep(u, goal.x, goal.y, CONFIG.units.worker.speed, dt);
                x = dest.x; y = dest.y;
            }
        }
        if (u.type === 'worker') assignWorkerNode(v, u);
        if (x !== u.x || y !== u.y) {
            rt.surface.advance(u.x, u.y, x, y, u.radius, null, false, rt.motion);
            u.x = rt.motion.x; u.y = rt.motion.y;
        }
    }
    return residents;
}

function settlementPolicy(v, allowJump = false) {
    if (v.stronghold || v.pendingRoster) return;
    const world = worldOf(v);
    // On the starter board, do not add surprise jump pressure to the first portal trip.
    // Directly engaging a roaming village there still enables the same combat action.
    const challenges = (player) => player.order?.type === 'attack' && player.order.targetId === v.id;
    const starterChallenge = world.multiplayer
        ? CampaignBoards.record(v).villages.some((player) => playerOwned(player) && challenges(player))
        : challenges(world);
    const canChooseJump = allowJump && v.villageSlot != null && rulesOf(v).villageJump &&
        CampaignBoards.isOpen(world) && (getCampaignBoard(v) !== 0 || starterChallenge);
    const options = canChooseJump ? {
        finishShotClear: (origin, target, range) => canStrike(runtime(v), origin, target, range),
        jumpAllowed: (landing) => {
            const terrain = villageNavigation(runtime(v), v.base).terrain;
            const facing = { ...v.base, heading: landing.heading };
            const out = { x: v.base.x, y: v.base.y, heading: VillageFrame.heading(v.base) };
            terrain.advancePose(v.base, facing, out);
            if (Math.abs(VillageFrame.headingDelta(out.heading, landing.heading)) > 0.01) return false;
            terrain.advancePose(facing, landing, out);
            return DMath.hypot(landing.x - out.x, landing.y - out.y) < 1;
        },
    } : undefined;
    for (const command of villageCommands(v, v.brain, options)) {
        applyCommand(v, command);
        if (command.type === 'buildRect') {
            v.style = SettlementProfile.styleOf(v.buildings, v.brain.style);
            if (!v.identity) v.name = SETTLEMENT_STYLES[v.style].label[0];
        }
    }
}

function discoverVillages(state) {
    if (!rulesOf(state).discovery || !CampaignBoards.onPlayerBoard(state)) return;
    const viewers = rulesOf(state).players(state);
    for (const v of state.villages)
        if (v.style && viewers.some(viewer => CampaignBoards.isOpen(state) ? CampaignNeighborhood.visible(viewer,v.base) : DISTANCE(viewer.base,v.base)<850)) v.discovered=true;
}

function recentRates(state) {
    const rates = { repair: 0, turret: 0, orbit: 0, engine: 0, magnet: 0, radar: 0, generation: 0 };
    const samples = ENERGY_SPENDING.get(state.world ? state : primaryPlayer(state)) ?? [];
    const { energySampleMs, energyWindowMs } = CONFIG.economy;
    const second = Math.floor(state.elapsedMs / energySampleMs);
    for (const sample of samples)
        if (sample && second - sample.second < samples.length)
            for (const key of Object.keys(rates))
                rates[key] += (sample[key] * 1000) / energyWindowMs;
    rates.net = rates.generation - rates.repair - rates.turret - rates.orbit - rates.engine - rates.magnet - rates.radar;
    return rates;
}
// A linked shape changes the role only. It never multiplies stats by its footprint.
function unitMaxHp(type, rank) {
    return CONFIG.units[type].hp * UnitGrowth.power(rank);
}
function unitDamageMultiplier(unit) {
    return UnitGrowth.power(UnitGrowth.levelOf(unit));
}
function unitRange(unit) {
    return CONFIG.units[unit.type].range;
}


function event(state, type, text, details = {}) {
    if (!hasOutput(state) || !CampaignBoards.onPlayerBoard(state)) return;
    const { perPlayerState } = rulesOf(state);
    if (state.world && (state.id !== 0 || rulesOf(state).multiplayer) && !(perPlayerState && playerOwned(state))) return;
    emitPlayerEvent(state, type, text, { ...(perPlayerState && { villageId: ownerId(state) }), ...details });
}
function effect(state, type, x, y, details = {}) {
    // Effects share the entity sequence. A quiet branch must consume the same
    // ID even when it does not allocate a visual record.
    const id = nextId(state);
    if (!hasOutput(state)) return;
    state.effects.push({
        id,
        ...entityRegion(worldOf(state), state.world ? state : null, {boardId:CampaignBoards.processingBoard(state),x,y}),
        ...(CampaignBoards.isOpen(state) && { boardId: CampaignBoards.processingBoard(state) }),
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
    const factionId = resident ? (state.factionId ?? 0) : WILD_FACTION;
    const rank = extra.level ?? 1;
    const species = extra.boss ? GIANTS[extra.giant] : null;
    const maxHp = species ? species.hp * UnitGrowth.power(rank) : unitMaxHp(type, rank);
    const unit = {
        id: nextId(state),
        ...entityRegion(worldOf(state), resident ? (state.world ? state : primaryPlayer(state)) : null, {boardId:CampaignBoards.processingBoard(state),x,y},extra.spawnOrigin),
        ...(CampaignBoards.isOpen(state) && { boardId: CampaignBoards.processingBoard(state) }),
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
        radius: species ? species.radius * UnitGrowth.size(rank) : def.radius * unitBodyScale(rank),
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
    if (side === 0 && unit.formationSlot == null) {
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
        ...entityRegion(worldOf(state), null, {boardId:CampaignBoards.processingBoard(state),x,y}),
        ...(CampaignBoards.isOpen(state) && { boardId: CampaignBoards.processingBoard(state) }),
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
        ...((def.squad || def.workers) && { replenishMs: 0 }),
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
            x + DMath.cos(angle) * radius,
            y + DMath.sin(angle) * radius,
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
        visitCampPosts(camp, (_, x, y) => (extent = Math.max(extent, DMath.hypot(x, y))));
        return [camp, extent];
    }),
);

function refillDeposits(state, chunks = null) {
    const deposits = CampaignBoards.isOpen(state) ? CampaignBoards.definition(state).deposits : DEPOSITS;
    for (const node of state.nodes) {
        if (node.deposit === undefined || (chunks && !chunks.has(EcologyGrid.chunk(node.x, node.y)))) continue;
        const { perSecond, max } = deposits[node.deposit];
        node.parts = Math.min(max, node.parts + perSecond);
    }
}
function boardSpawnAdapter(state, definition) {
    const record = CampaignBoards.record(state), rt = runtime(state);
    let grid;
    const near = [];
    const index = () => grid ??= EcologyGrid.placement(record.units);
    const players = CampaignBoards.onPlayerBoard(state) ? state.villages.filter(v => playerOwned(v) && v.base.hp > 0) : [];
    const playerIds = new Set(players.map(v => v.id));
    const allies = record.units.filter(u => playerIds.has(u.villageId) && u.hp > 0);
    let simulationChunksForSpawn = CampaignNeighborhood.simulationChunks(state);
    const villages = BoardPopulation.villages(record);
    const safe = (point, radius) => players.every(v => VillageHull.distance(v.base, point) - radius >= OPEN_WORLD.exclusion) &&
        allies.every(u => DISTANCE(u, point) >= OPEN_WORLD.exclusion + u.radius + radius);
    const nearby = (point, radius) => {
        index().queryCircle(point.x, point.y, radius, near);
        return [...near, ...WorldEcology.for(record.ecology).sleepingNear(point, radius)];
    };
    const habitatRadius = (site) => GIANTS[site.giant].radius * UnitGrowth.size(site.level);
    return {
        habitat: {
            canPlace(point, site) {
                const radius = habitatRadius(site);
                const zone = definition.zones[site.zoneId];
                return point.x >= zone.x + radius && point.x <= zone.x + zone.w - radius &&
                    point.y >= zone.y + radius && point.y <= zone.y + zone.h - radius &&
                    definition.reserved.every(p => DISTANCE(p, point) >= OPEN_WORLD.portalClearance + radius) &&
                    safe(point, radius) && rt.field.pointClear(point.x, point.y, radius) &&
                    villages.every(v => VillageHull.distance(v.base, point) >= radius) &&
                    nearby(point, radius + actorRadiusLimit(state)).every(u => DISTANCE(u, point) >= u.radius + radius);
            },
            create(site, point, generation) {
                const species = GIANTS[site.giant];
                const unit = addUnit(state, species.role, 1, point.x, point.y, {
                    level: site.level, boss: true, giant: site.giant,
                    spawnOrigin: { boardId: definition.boardId, zoneId: site.zoneId, habitatId: site.id, generation },
                    loot: WorldPressure.loot(site.level, species.loot),
                });
                unit.homeX = site.home.x;
                unit.homeY = site.home.y;
                initArticulation(unit, (p,r,prior) =>
                    rt.field.pointClear(p.x,p.y,r) &&
                    rt.field.segmentClear(prior.x,prior.y,p.x,p.y,r,null,true,0) &&
                    villages.every(v => VillageHull.distance(v.base,p) >= r));
                // Real ID and HP exist even when the spawn is outside the active area.
                if (!simulationChunksForSpawn.has(EcologyGrid.chunk(unit.x, unit.y))) {
                    record.units.pop();
                    WorldEcology.for(record.ecology).putSleeping(unit);
                } else index().insert(unit, unit.x, unit.y);
                return unit.id;
            },
        },
        village: {
            canPlace(point, profile, zone) {
                const shape = { ...point, stage: profile.stage, cols: profile.cols, rows: profile.rows, compactGrid: profile.compactGrid };
                const half = VillageFrame.shape(shape), radius = DMath.hypot(half.halfWidth, half.halfHeight);
                return point.x >= zone.x + radius && point.x <= zone.x + zone.w - radius &&
                    point.y >= zone.y + radius && point.y <= zone.y + zone.h - radius &&
                    (profile.opening ? definition.portals : definition.reserved)
                        .every(p => DISTANCE(p, point) >= OPEN_WORLD.portalClearance + radius) &&
                    safe(point, radius) && villageNavigation(rt, shape).terrain.poseClear(shape) &&
                    villages.every(v => !VillageHull.separation(v.base, shape)) &&
                    nearby(point, radius + actorRadiusLimit(state)).every(u => VillageHull.distance(shape, u) >= u.radius);
            },
            create(site) {
                const v = makeSettlement(state, {
                    x: site.x, y: site.y, board: definition.boardId, slotId: site.id, sequence: site.sequence,
                    factionId: villageFaction(site.id),
                }, site.profile);
                villages.push(v);
                return v.id;
            },
        },
        refreshChunks() { simulationChunksForSpawn = CampaignNeighborhood.simulationChunks(state); },
    };
}

function serviceOpenBoard(state, initial = false, chunks = CampaignNeighborhood.simulationChunks(state)) {
    const record = CampaignBoards.record(state), ecology = record.ecology, now = state.elapsedMs;
    const def = CampaignBoards.definition(state);
    const width = OPEN_WORLD.boardSize / OPEN_WORLD.simulationChunk;
    const zones = new Set();
    for (const key of chunks) zones.add(EcologyGrid.zone(
        (key % width + 0.5) * OPEN_WORLD.simulationChunk,
        (Math.floor(key / width) + 0.5) * OPEN_WORLD.simulationChunk,
    ));
    const near = (point) => chunks.has(EcologyGrid.chunk(point.x, point.y));
    const habitatEligible = (habitat) => {
        if (habitat.regionAbsent || (worldOf(state).multiplayer && !ownsRegion(worldOf(state),habitat.regionZone))) return false;
        if (initial) return true;
        return near(def.habitats[habitat.id].home) || zones.has(habitat.zoneId);
    };
    const roaming = rulesOf(state).roamingVillages;
    const villageEligible = (slot) => !slot.regionAbsent && (!worldOf(state).multiplayer || ownsRegion(worldOf(state),slot.regionZone)) && (initial || roaming || near(def.villages[slot.id].home));
    const habitatDue = WorldEcology.for(ecology).hasDueHabitats(now, habitatEligible);
    const villageDue = WorldEcology.for(ecology).hasDueVillages(now, villageEligible);
    if (!habitatDue && !villageDue) return;
    const adapter = boardSpawnAdapter(state, def);
    if (villageDue) WorldEcology.for(ecology).serviceVillages(def, now, adapter.village, villageEligible);
    adapter.refreshChunks();
    if (habitatDue) WorldEcology.for(ecology).serviceHabitats(def, now, adapter.habitat, habitatEligible);
}

function placeBoardDeposits(state, definition) {
    for (const spot of definition.deposits) addNode(state, spot.x, spot.y, spot.max, 1, { deposit: spot.id });
}

function placeBoardStronghold(state, definition, site) {
    makeSettlement(state, site, SettlementProfile.forCamp(definition.boardId, 3, 0, definition.seed));
}

function initializeOpenBoard(state, id, player = null, preferred = null) {
    if (CampaignBoards.record(state, id)) return CampaignBoards.record(state, id);
    if (state.multiplayer?.region && boardZones(id).some(z=>!ownsRegion(state,z))) throw new Error('Board initialization requires full board authority');
    const record = CampaignBoards.for(state).newRecord(id), def = CampaignBoards.definition(state, id);
    if(state.multiplayer) {
        stampRegionBoard(state,record,def);
        if(state.multiplayer.region&&!state.multiplayer.region.initializedBoards.includes(id))state.multiplayer.region.initializedBoards.push(id);
    }
    CampaignBoards.for(state).withBoard(id, () => {
        if (player) {
            player.boardId = id;
            player.base.boardId = id;
            const plan = planLocalArrival(state, preferred ?? def.start, []) ?? planLocalArrival(state, def.start, []);
            if (!plan) throw new Error('No initial player placement');
            Object.assign(player.base, plan.base);
            setBaseDestination(player.base);
            player.order = { type: 'follow', x: player.base.x, y: player.base.y, targetId: null };
            player.recallRemaining = 0;
            record.villages.push(player);
            seedSquads(player);
        }
        placeBoardDeposits(state, def);
        if (!state.clearedRegions.includes(id))
            for (const site of def.strongholds) placeBoardStronghold(state, def, site);
        serviceOpenBoard(state, true, CampaignNeighborhood.simulationChunks(state));
        CampaignBoards.population(state).activate(state);
        CampaignBoards.population(state).settle(state, (u) => assignWorkerNode(state, u), true);
    });
    return record;
}

function initializeOpenCampaign(state, generation) {
    const player = state.villages[0];
    CampaignBoards.for(state).start(CONFIG, 0, generation);
    const def = CampaignBoards.definition(state, 0);
    initializeOpenBoard(state, 0, player, campaignOpening(def));
    return state;
}

// Stage the player a short advance toward the opening village, on the same
// side as the nearby mine, so the jump lesson and first battle share a line.
function campaignOpening({ start, deposits, jumpTarget, starter }) {
    if (!starter || !jumpTarget) return start;
    const mine = deposits.reduce((a, b) => DISTANCE(a, start) <= DISTANCE(b, start) ? a : b);
    const opening = OPEN_WORLD.starter;
    const advance = clamp(DISTANCE(start, mine) - opening.mineClearance, 0, opening.advance);
    const distance = DISTANCE(start, jumpTarget);
    return {
        x: Math.round(start.x + (jumpTarget.x - start.x) * advance / distance),
        y: Math.round(start.y + (jumpTarget.y - start.y) * advance / distance),
    };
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
        resources: { parts: mode === 'campaign' ? 150 : 50, energy: 50 },
        energyCap: 100,
        base: {
            x: 400,
            y: 850,
            hp: VILLAGE_GROWTH.initialHp,
            maxHp: VILLAGE_GROWTH.initialHp,
            ...SettlementProfile.grid(1),
            compactGrid: true,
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
        unlockedBoard: 0,
        effects: [],
        projectiles: [],
        events: [],
        stats: { kills: 0, losses: 0, partsCollected: 0, produced: 0 },
        order: { type: 'follow', x: 400, y: 850, targetId: null },
        recallRemaining: 0,
        aiAcc: 0,
        powerAcc: 0,
    };
}

// A scenario supplies only observed values. It never references live actors,
// unobserved opponents, saved worlds or AI controllers.
function deployBattleDeck(v, deck, x, y, heading) {
    const grid = SettlementProfile.grid(getVillageLevel(deck));
    const maxHp = deck.maxHp ?? villageMaxHp(grid.stage);
    const hp = clamp(deck.hp ?? maxHp, 0, maxHp);
    Object.assign(v.base, grid, { x, y, hp, maxHp, heading, dir: heading });
    v.base.radius = VillageFrame.shape(v.base).halfWidth;
    Object.assign(v.order, { x, y });
    const roster = [];
    let radius = 0;
    for (const cell of deck.buildings) {
        const building = makeBuilding(v, cell.type, cell.col, cell.row);
        if (cell.cells) building.cells = cell.cells.map(({ col, row }) => ({ col, row }));
        v.buildings.push(building);
        const squad = squadOf(building);
        if (!squad) continue;
        const count = clamp(cell.count ?? squad.capacity, 0, squad.capacity);
        for (let i = 0; i < count; i++) {
            const unit = addUnit(v, squad.type, 0, x, y, {
                buildingId: building.id, formationSlot: roster.length, level: cell.level ?? 1, dir: heading,
            });
            unit.hp = unit.maxHp * clamp(cell.hpRatio ?? 1, 0, 1);
            roster.push(unit);
            radius = Math.max(radius, unit.radius);
        }
    }
    v.resources.parts = 0;
    syncStorage(v);
    v.resources.energy = clamp(deck.energy ?? v.energyCap, 0, v.energyCap);
    // A fresh encounter starts in the same formation used by a normal rally.
    const layout = buildRallySlots(v, roster, VillageFrame.shape(v.base), radius, FOLLOW);
    runtime(v).formationLayouts.set(v.base, layout);
    for (const unit of roster) {
        const offset = layout.offsets.get(unit.id);
        VillageFrame.toWorld(v.base, offset.x, offset.y, unit);
        unit.homeX = unit.x;
        unit.homeY = unit.y;
    }
}

export function createBattleWorld({ a, b, distance = 750 }) {
    const world = initialGameState('battle', CONFIG.seed);
    initializeWorld(world);
    suppressOutput(world);
    const opponent = { id: nextId(world), factionId: villageFaction(0) };
    const fresh = initialGameState(world.mode, world.seed);
    for (const key of VILLAGE_FIELDS) opponent[key] = fresh[key];
    world.villages.push(attachVillage(world, opponent));
    const { width, height } = getWorldMap(world);
    // Short AI trials can start within closing distance of both hulls.
    const halfWidth = deck => VillageFrame.shape({ ...SettlementProfile.grid(getVillageLevel(deck)), compactGrid: true }).halfWidth;
    const gap = clamp(distance, halfWidth(a) + halfWidth(b) + 100, width / 2);
    deployBattleDeck(world.villages[0], a, (width - gap) / 2, height / 2, 0);
    deployBattleDeck(opponent, b, (width + gap) / 2, height / 2, Math.PI);
    world.order = { type: 'attack', targetId: opponent.id, x: opponent.base.x, y: opponent.base.y };
    return world;
}

export function createGame({ mode = 'campaign', seed = CONFIG.seed, armySize = 100, idBase = 0, campaignGeneration = CAMPAIGN_TERRAIN_GENERATION } = {}) {
    if (!['campaign', 'showcase'].includes(mode)) throw new Error('Unknown game entry: ' + mode);
    const state = initialGameState(mode, seed);
    state.nextId=idBase;
    initializeWorld(state);
    if (mode === 'campaign') state.portalWorld = true;
    installStartingBuildings(state);
    if (mode === 'campaign') return initializeOpenCampaign(state, campaignGeneration);
    if (mode === 'showcase') {
        state.base.x = 560;
        state.base.y = 880;
        state.base.stage = 2;
        state.base.cols = 10;
        state.base.rows = 6;
        state.base.hp = state.base.maxHp = 4500;
        state.resources = { parts: 3000, energy: 200 };
        state.energyCap = 200;
        state.buildings.push(
            makeBuilding(state, 'generator', 6, 0),
            makeBuilding(state, 'range', 0, 2),
            makeBuilding(state, 'piercerHall', 5, 3),
            makeBuilding(state, 'radar', 7, 4),
            makeBuilding(state, 'shieldHall', 4, 0),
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
        camp(state, new SeededPRNG(state.seed), 1170, 840, count);
        state.order = { type: 'attack', x: 1200, y: 850, targetId: null };
    }
    state.base.radius = VillageFrame.shape(state.base).halfWidth;

    return state;
}

const STARTING_BUILDINGS = [['core', 2, 1], ['barracks', 5, 1]];
function installStartingBuildings(v) {
    if (rulesOf(v).challenges) v.stats.challenges = createChallenges();
    for (const [type, col, row] of STARTING_BUILDINGS) {
        const building = makeBuilding(v, type, col, row);
        if (type === 'barracks') building.cells = [{ col: 0, row: 0 }];
        v.buildings.push(building);
    }
}

// Reserve space before joining a shared board. Only allocate permanent IDs after placement succeeds.
function initialRoster(buildings) {
    return buildings.flatMap((b) => {
        const def = CONFIG.buildings[b.type];
        const squad = def.workers ?? def.squad;
        if (!squad || b.progress < 1) return [];
        return Array.from({ length: initialSquadSize(squad) }, () => ({
            buildingId: b.id, type: squad.type, radius: CONFIG.units[squad.type].radius,
        }));
    });
}
function placeRoster(v, roster, positions) {
    roster.forEach(({type,buildingId}, i) => addUnit(v, type, 0, positions[i].x, positions[i].y, { buildingId }));
}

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
    const world = createGame({ seed, idBase });
    const first = world.villages[0];
    first.status = 'playing';
    first.name = '플레이어 1';
    world.mode = 'multiplayer';
    world.schema = MULTIPLAYER_FORMAT;
    world.multiplayer = { players: [{ id: playerId, villageId: first.id }], deferredCommands: [], held: false };
    if(CONFIG.boards.length!==BOARD_COUNT)throw new Error('Region grid board contract mismatch');
    for(const record of world.openWorld.boards)if(record)stampRegionBoard(world,record,CampaignBoards.definition(world,record.boardId));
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
    return CampaignBoards.for(world).withBoard(0, () => {
        const fresh = initialGameState('campaign', world.seed);
        const army = initialRoster(STARTING_BUILDINGS.map(([type]) => ({type, progress: 1})));
        const start=CampaignBoards.definition(world).start;
        const others=world.villages.filter(v=>playerOwned(v)&&v.base.hp>0);
        const actors=[...others.map(v=>v.base),...world.units.filter(u=>others.some(v=>v.id===u.villageId)&&u.hp>0)];
        // Existing campaign safe site, then nearby deterministic alternatives.
        // New players should not spawn directly inside another player's army.
        const candidates=[start];
        for(let ring=1;ring<=3;ring++)for(let i=0;i<8;i++){
            const angle=i*Math.PI/4;
            candidates.push({x:Math.round(start.x+DMath.cos(angle)*ring*OPEN_WORLD.simulationChunk),
                y:Math.round(start.y+DMath.sin(angle)*ring*OPEN_WORLD.simulationChunk)});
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
            factionId, boardId: 0, status: 'playing', regionPlayer:playerId };
        for (const key of VILLAGE_FIELDS) player[key] = fresh[key];
        Object.assign(player.base, plan.base, { joinedAtMs: world.elapsedMs });
        player.order = { type: 'follow', ...plan.base, targetId: null };
        attachVillage(world, player);
        players.push({ id: playerId, villageId: player.id });
        world.villages.push(player);
        installStartingBuildings(player);
        placeRoster(player, initialRoster(player.buildings), plan.positions);
        CampaignBoards.population(world).activate(world);
        CampaignBoards.population(world).settle(world,u => assignWorkerNode(world,u),true);
        world.revision++;
        return player;
    });
}
export function leaveMultiplayer(world, playerId) {
    const player = multiplayerPlayer(world,playerId);
    if (!player) return false;
    if (world.multiplayer.players.length === 1) throw new Error('Close the empty session instead');
    CampaignBoards.for(world).withBoard(player.boardId,() => {
        const ids = new Set([player.id,...world.units.filter(u=>u.villageId===player.id).map(u=>u.id)]);
        for (const u of world.units) if (u.villageId===player.id && u.type==='worker') dropWorkerCargo(world,u);
        world.units = world.units.filter(u=>u.villageId!==player.id);
        const keep = p => p.factionId!==player.factionId && !ids.has(p.targetId);
        world.projectiles = world.projectiles.filter(keep);
        CampaignBoards.record(world).ecology.dormantProjectiles = CampaignBoards.record(world).ecology.dormantProjectiles.filter(keep);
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
    CampaignBoards.for(world).withBoard(v.boardId,() => {
        if (command.type === 'attack' && command.targetId != null) {
            const target = world.units.find(u=>u.id===command.targetId) ??
                world.villages.find(other=>other.id===command.targetId)?.base;
            if (!target || !hostile(v,target) || !CampaignNeighborhood.visible(v,target)) command={...command,targetId:null};
        }
        applyCommand(v,command);
    });
}

// State transfer occurs at a membership boundary only. Restore without the single-player
// save path, which deliberately drops in-flight portal movement and presentation state.
function multiplayerSnapshotData(world) {
    if (!world.multiplayer) throw new Error('Not a multiplayer expedition');
    for(const record of world.openWorld.boards)if(record)stampRegionBoard(world,record,CampaignBoards.definition(world,record.boardId));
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
export function serializeMultiplayerCheckpoint(world, replacer) {
    return JSON.stringify(multiplayerSnapshotData(world), replacer);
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
    CampaignBoards.for(world).attach(CONFIG);
    for (const board of world.openWorld.boards) if (board) {
        if (!validEncounter(board.ecology, world.elapsedMs, board.boardId))
            throw new Error('Invalid shared encounter lease');
        const villages = BoardPopulation.villages(board);
        validateSquads(villages, BoardPopulation.units(board), BoardPopulation.projectiles(board), board, world, Boolean(world.multiplayer.region));
        for (const v of villages) attachVillage(world, v);
    }
    for(const record of world.openWorld.boards)if(record)stampRegionBoard(world,record,CampaignBoards.definition(world,record.boardId));
    const players=roster.map(p=>multiplayerPlayer(world,p.id));
    if (players.some(v=>!v||!MULTIPLAYER_PLAYER_FACTIONS.includes(v.factionId)||!validPlayerVillageIntel(v,world)) ||
        new Set(players.map(v=>v.factionId)).size!==players.length) throw new Error('Invalid multiplayer roster');
    attachPlayerFields(world);
    world.events=[];
    for (const {id,data} of travels) {
        const player=multiplayerPlayer(world,id);
        if (!player || !data.navSpec || !Array.isArray(data.yielding)) throw new Error('Invalid portal transfer');
        attachPortalTravel(player, data);
    }
    return world;
}

// Spatial control is derived solely from deterministic state, never camera position.
export function multiplayerRegionReport(world) {
    const extra=[];
    const margin=OPEN_WORLD.activeRadius+(OPEN_WORLD.retentionChunks+1)*OPEN_WORLD.simulationChunk;
    const seenBoards=new Set(world.multiplayer.region?.initializedBoards??[]);
    for(const record of world.openWorld.boards)if(record) {
        seenBoards.add(record.boardId);stampRegionBoard(world,record,CampaignBoards.definition(world,record.boardId));
    }
    for(const {id} of world.multiplayer.players) {
        const v=multiplayerPlayer(world,id);
        if(v.status==='defeat')extra.push({id,boardId:v.boardId,point:CampaignBoards.definition(world,v.boardId).start,
            radius:margin+REBUILD_SPAWN_RADIUS+PORTAL.exitSearchRadius+OPEN_WORLD.portalClearance});
        if (hasFacility(v, 'radar')) extra.push({
            id, boardId: v.boardId, point: v.base, radius: CONFIG.buildings.radar.scanRadius,
        });
        const travel=PORTAL_TRAVEL.get(v);
        for(const portal of CampaignBoards.portals(v)) {
            if(travel?.to!==portal.to&&DISTANCE(v.base,portal)>PORTAL.radius+2*OPEN_WORLD.simulationChunk)continue;
            extra.push({id,boardId:portal.to,point:portal.exit,radius:margin+OPEN_WORLD.portalClearance,whole:!seenBoards.has(portal.to)});
        }
    }
    const report=analyzeRegion(world,extra);
    // Entry-zone metadata is available even when board zero has no local shards.
    report.entryZones=zonesAround(0,CampaignBoards.definition(world,0).start,margin+OPEN_WORLD.portalClearance);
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
        CampaignBoards.for(next).withBoard(board.boardId,()=>CampaignBoards.population(next).settle(next,u=>assignWorkerNode(next,u),true));
    return next;
}
export function composeMultiplayerRegions(snapshots) {
    return restoreMultiplayer(composeRegionSnapshots(snapshots));
}
function removeClearedRegionOpponents(board) {
    const removed = new Set(
        [...board.villages, ...board.ecology.dormantVillages.map(e => e.village)]
            .filter(v => v.stronghold)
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
        removeClearedRegionOpponents(board);
    }
    const cold=extractAbandonedShards(snapshotMultiplayer(replacement),zones,epoch,initializedBoards);
    return composeMultiplayerRegions([snapshotMultiplayer(world),cold]);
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
    if (state.expeditionDisplay) throw Error('Expedition display cannot construct a simulation runtime');
    const world = worldOf(state);
    if (world.multiplayer && state !== world && CampaignBoards.processingBoard(state) !== CampaignBoards.processingBoard(world))
        return CampaignBoards.for(world).withBoard(CampaignBoards.processingBoard(state), () => runtime(world));
    state = world;
    const key = CampaignBoards.runtimeKey(state);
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
    // Open-board terrain is stable even when a checkpoint replaces the world object.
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
    // An impulse body has the same relation to every other body, so one
    // extra solver group suffices regardless of how many villages exist.
    const impulseGroup = villageFaction(CampaignBoards.isOpen(state) ? CampaignBoards.definition(state).villages.length : 1);
    // Sections within one body overlap at the hinge. Each separate body
    // still collides with every other one through GameKit.
    let relationCount = 0;
    const setBodyGroups = count => {
        const groups = impulseGroup + 1 + count;
        if (relationCount === groups) return;
        solver.setRelations(groups, Uint8Array.from({length:groups*groups},(_,index)=>{
            const a=Math.floor(index/groups), b=index%groups;
            if(a>impulseGroup || b>impulseGroup) return a===b ? PASS : SOLID;
            return a===impulseGroup || b===impulseGroup || factionsHostile(a,b) ? SOLID : SOFT;
        }));
        relationCount=groups;
    };
    setBodyGroups(0);
    rt = {
        setBodyGroups,
        bodyGroups:new WeakMap(),
        unlockedBoard: state.unlockedBoard,
        impulseGroup,
        unitFactions: new Set(),
        woundedFactions: new Set(),
        enemyBuckets: new Map(),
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
            groups: 2,
            track: 'index',
        }),
        navigation: TerrainNavigation.forMap(map, field, NAVIGATION, staticBoard),
        nearby: [],
        path: [],
        connectors: [],
        formationPositions: new WeakMap(),
        formationLayouts: new WeakMap(),
        live: [],
        liveIndices: [],
        bossUnits: [],
        articulated: [],
        bodyIndices: new WeakMap(),
        links: [],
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
    const terrain = new VillageTerrain({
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
        const d = DMath.hypot(point.x - x, point.y - y);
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
    if (CampaignBoards.isOpen(state)) return x >= 0 && x < OPEN_WORLD.boardSize ? CampaignBoards.processingBoard(state) : -1;
    const map = getWorldMap(state);
    if (rulesOf(state).singleBoard) return x >= 0 && x <= map.width ? 0 : -1;
    for (const board of map.boards) if (x >= board.x && x <= board.x + board.w) return board.id;
    return -1;
}
export function getCampaignBoard(state, x = state.base.x) {
    if (!rulesOf(state).expedition) return 0;
    if (CampaignBoards.isOpen(state)) return CampaignBoards.processingBoard(state);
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
    if (state.expeditionDisplay) return state.circuitLane;
    const world = worldOf(state);
    return rulesOf(world).expedition &&
        world.openWorld?.generationVersion === CAMPAIGN_TERRAIN_GENERATION &&
        CampaignBoards.processingBoard(state) === STARTER_ROUTE.board
        ? starterLane : null;
}

export function getChargingPad(state) {
    if (state.expeditionDisplay) return state.chargingPad;
    const world = worldOf(state);
    if (!rulesOf(world).expedition || !world.openWorld) return null;
    const site = CampaignBoards.definition(state).station;
    return site ? { ...starterLane.station, x: site.x, y: site.y } : getCircuitLane(state)?.station;
}

export function getCircuitEffect(state) {
    const station = getChargingPad(state);
    if (!station) return null;
    const lane = getCircuitLane(state);
    const { x, y } = state.base;
    const onTrack = lane && x >= lane.start.x && x <= lane.end.x && Math.abs(y - lane.start.y) <= lane.radius;
    const charging = (x - station.x) ** 2 + (y - station.y) ** 2 <= station.radius ** 2;
    if (!onTrack && !charging) return null;
    return {
        speedMultiplier: onTrack ? lane.speedMultiplier : 1,
        powerPerSecond: charging ? station.powerPerSecond : 0,
    };
}

// Read-only navigation status. The authoritative portal command owns its route.
export function getRegionStrongholdName(boardId) {
    return STRONGHOLDS.find(site => site.board === boardId)?.name ?? null;
}

export function villageLoot(state, site, layout = site.buildings, fullPower) {
    const board = site.boardId ?? site.board;
    const slot = site.villageSlot;
    const siteDef = slot == null ? null : CampaignBoards.definition(state, board).villages[slot];
    const profile = siteDef ? SettlementProfile.forSite(board, siteDef, worldOf(state).seed)
        : SettlementProfile.forCamp(board, 3, 0, worldOf(state).seed);
    if (slot == null) return profile.loot;
    return SettlementProfile.loot(profile, layout, fullPower ?? CombatPower.ofVillage({ buildings: layout }, []).full, CONFIG.buildings);
}

export function getRegionalStronghold(state) {
    if (state.expeditionDisplay) return state.stronghold;
    const world = worldOf(state);
    if (!CampaignBoards.isOpen(world) || !rulesOf(world).expedition) return null;
    const boardId = getCampaignBoard(state);
    const site = CampaignBoards.definition(world, boardId).strongholds[0];
    if (!site) return null;
    const cleared = world.clearedRegions.includes(boardId);
    const village = cleared ? null : BoardPopulation.villages(CampaignBoards.record(world, boardId)).find((v) =>
        v.base.hp > 0 && v.stronghold,
    );
    const point = village?.base ?? site;
    return { boardId, name: site.name, x: point.x, y: point.y, id: village?.id ?? null,
        loot: villageLoot(state, site), cleared };
}

export function getPortalTravel(state) {
    if (state.expeditionDisplay) return state.portalTravel;
    const travel = portalFor(state.world ? state : worldOf(state).multiplayer ? primaryPlayer(state) : state);
    return travel ? { to: travel.to, waiting: travel.waiting, ...(travel.held && { held: true }) } : null;
}

// Only expose already computed waypoints; a camera query never allocates a pathfinder.
export function getVillagePath(state) {
    if (state.expeditionDisplay) return state.route;
    const { base } = state;
    if (!base?.target) return [];
    const points = [];
    const recovery = base.turnRecovery;
    if (recovery?.steps)
        for (let i = recovery.index; i < recovery.steps.length; i++) {
            const { x, y } = recovery.steps[i];
            if (DISTANCE(points.at(-1) ?? base, { x, y }) > 1 / FP) points.push({ x, y });
        }
    const route = base.route;
    if (route && route.stage === gridStage(base)) {
        const rt = RUNTIMES.get(CampaignBoards.runtimeKey(worldOf(state)));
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
    if (CampaignBoards.isOpen(state)) return CampaignBoards.portals(state);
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
// Pick a nearby place to turn even if a click lands just inside the obstacle.
function villageApproach(rt, base, x, y) {
    const { terrain } = villageNavigation(rt, base, 'wide');
    if (terrain.pointClear(x, y)) return { x, y };
    terrain.recover(x, y, rt.motion);
    const point = { x: rt.motion.x, y: rt.motion.y };
    if (DISTANCE(point, { x, y }) > MARCH.approach || !terrain.pointClear(point.x, point.y))
        return null;
    return point;
}
function commandDestination(state, { type, x, y }) {
    const invalid = { warning: '이곳으로 갈 수 없어요. 기판이나 연결 버스 안쪽을 선택하세요.' };
    if (!Number.isFinite(x) || !Number.isFinite(y)) return invalid;
    const map = getWorldMap(state);
    if (CampaignBoards.isOpen(state) && (x<0||x>=OPEN_WORLD.boardSize||y<0||y>=OPEN_WORLD.boardSize)) return invalid;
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
        const inset = VillageFrame.shape(state.base).halfHeight + NAVIGATION.bridgeClearance;
        const safeX = Math.round(x * FP) / FP;
        const safeY = clamp(
            Math.round(y * FP) / FP,
            bridge.y + inset,
            bridge.y + bridge.h - inset,
        );
        return terrain.poseClear({ ...state.base, x:safeX, y:safeY, heading:0 }) ? { x: safeX, y: safeY } : invalid;
    }
    if (rulesOf(state).expedition) {
        if (x === state.base.x && y === state.base.y) return { x, y };
        const point = villageApproach(rt, state.base, x, y);
        if (point) return point;
    }
    const destination = { ...state.base, x, y };
    const facing = DMath.atan2(y-state.base.y,x-state.base.x);
    return terrain.poseClear(destination) || terrain.poseClear({ ...destination, heading:facing }) ? { x, y } : invalid;
}
function directStep(unit, gx, gy, speed, dtMs, settleDistance = 1) {
    const dx = gx - unit.x;
    const dy = gy - unit.y;
    const distance = DMath.hypot(dx, dy);
    if (distance < settleDistance) return { x: unit.x, y: unit.y };
    const stride = Math.min(distance, (speed * dtMs) / 1000);
    unit.dir = DMath.atan2(dy, dx);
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
        (rt.navigation.staticRoutes
            ? rt.navigation.staticRoutes.waypoint(unit, goal.x, goal.y)
            : terrainRoute(rt, unit, goal.x, goal.y)) !== null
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

    if (rt.navigation.staticRoutes) {
        const point = rt.navigation.staticRoutes.waypoint(unit, gx, gy);
        return point ? directStep(unit, point.x, point.y, speed, dtMs, 1 / FP) : { x: unit.x, y: unit.y };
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

// Check each proposed tile, including holes in L, T and zigzag groups.
function findBuildingOverlap(state, col, row, w, h) {
    return state.buildings.find(b => {
        for (let y = row; y < row + h; y++)
            for (let x = col; x < col + w; x++)
                if (occupiesCell(b, x, y)) return true;
        return false;
    });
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
export function powerConnection(a, b) {
    if (!a.cells || !b.cells || a.id === b.id || b.progress < 1) return false;
    const left = CONFIG.buildings[a.type], right = CONFIG.buildings[b.type];
    if (left.weapon?.kind === 'orbit' || right.weapon?.kind === 'orbit') return false;
    if (!(left.weapon && right.storageCapacity || left.storageCapacity && right.weapon)) return false;
    return a.cells.some(cell => touchesCell(b, a.col + cell.col, a.row + cell.row));
}
function checkPowerChallenge(v) {
    if (isUnlocked(v, 'coilTurret')) return;
    for (const generator of v.buildings) {
        if (generator.type !== 'generator' || generator.progress < 1) continue;
        let links = 0;
        for (const other of v.buildings)
            if (powerConnection(generator, other)) links++;
        if (progress(v, 'coilTurret', links)) break;
    }
}
function powerLink(state, building) {
    return state.buildings.some(other => powerConnection(building, other));
}
function turretEnergy(state, building, weapon) {
    return weapon.energy * (powerLink(state, building) ? 1 - LINK_SAVING : 1);
}

export function getMovePreview(state, buildingId, col, row) {
    const building = state.buildings.find(b => b.id === buildingId);
    const result = { ok: false, w: 1, h: 1, cost: { parts: 0, energy: 0 } };
    if (!building?.cells || building.progress < 1 || state.status !== 'playing')
        return { ...result, code: 'missing', reason: '완공된 시설만 옮길 수 있습니다.' };
    result.cells = building.cells;
    if (!Number.isInteger(col) || !Number.isInteger(row) || (col === building.col && row === building.row))
        return { ...result, code: 'target', reason: '다른 칸을 선택하세요.' };
    for (const cell of result.cells) {
        const x = col + cell.col, y = row + cell.row;
        if (x < 0 || y < 0 || x >= state.base.cols || y >= state.base.rows)
            return { ...result, code: 'bounds', reason: '모양 전체가 마을 안에 들어가야 합니다.' };
        const other = getBuildingAtCell(state, x, y);
        if (other && other !== building)
            return { ...result, code: 'occupied', reason: '다른 시설과 겹칩니다.' };
    }
    return { ...result, ok: true, code: 'ready', reason: '이 칸으로 이동' };
}

// A rectangle is a single purchase. Its neighbours never change identity.
export function getRectPreview(state, buildingType, col, row, w, h) {
    const result = { ok: false, w, h, cost: { parts: 0, energy: 0 } };
    if (!rectangleTypes(w, h).includes(buildingType))
        return { ...result, code: 'shape', reason: '이 크기로 지을 수 없는 시설입니다.' };
    const def = CONFIG.buildings[buildingType];
    result.cost = { ...def.cost };
    if (state.status !== 'playing' || state.base.hp <= 0)
        return { ...result, code: 'inactive', reason: '지금은 건설할 수 없습니다.' };
    if (!Number.isSafeInteger(col) || !Number.isSafeInteger(row) || col < 0 || row < 0 ||
        col + w > state.base.cols || row + h > state.base.rows)
        return { ...result, code: 'bounds', reason: '격자 안에 시설 전체가 들어가야 합니다.' };
    if (findBuildingOverlap(state, col, row, w, h))
        return { ...result, code: 'occupied', reason: '다른 시설과 겹칩니다.' };
    if (!isUnlocked(state, buildingType))
        return { ...result, code: 'locked', reason: '도전 과제 달성 후 건설할 수 있습니다.' };
    if (def.unique && state.buildings.some(b => b.type === buildingType))
        return { ...result, code: 'unique', reason: '이미 설치됨' };
    const mounted = def.machine && mountOwner(state.buildings, buildingType);
    if (mounted) return { ...result, code: 'mount', mounted: mounted.type, reason: '전면에 이미 다른 기계가 있습니다.' };
    if (def.squad && capacity(state, true) >= MAX_VILLAGE_UNITS)
        return { ...result, code: 'capacity', reason: '병력 정원 초과' };
    if (!costAvailable(state, result.cost))
        return { ...result, code: 'parts', reason: '부품 부족' };
    const cells = rectangleCells(w, h);
    const linked = powerLink(state, { col, row, type: buildingType, cells });
    return { ...result, ok: true, code: 'ready', reason: '', cells, linked };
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

function assignWorkerNode(state, worker, node = null) {
    if (worker.nodeId === (node?.id ?? null)) return;
    delete worker.miningAcc;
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
function clearWorkerCargo(unit) {
    unit.carry = 0;
    delete unit.riskyPickup;
    delete unit.coreSourceId;
    delete unit.coreWinnerId;
    if (unit.coreLoot) delete unit.coreLoot;
}

function dropWorkerCargo(state, unit) {
    if (unit.carry > 0)
        addNode(state, unit.x, unit.y, unit.carry, 1, {
            ...(unit.coreLoot && { coreLoot: true }), ...crateOrigin(unit),
        });
    clearWorkerCargo(unit);
    assignWorkerNode(state, unit);
}
function setBaseDestination(base, target = null, route = null) {
    base.target = target;
    base.route = route;
    delete base.turnRecovery;
    base.turnBlockedMs = 0;
    if (!target) {
        base.moving = false;
        delete base.overclock;
    }
}
function portalRoute(state, portal) {
    const rt = runtime(state);
    const blockers = (CampaignBoards.isOpen(state) ? BoardPopulation.villages(CampaignBoards.record(state)) : state.villages)
         .filter((v) => v.id !== ownerId(state) && v.base.hp > 0 && boardAt(state, v.base.x) === portal.from &&
            !VillageHull.separation(state.base, v.base))
        .map(({ base }) => {
            const { x, y, halfWidth, halfHeight } = VillageFrame.bounds(base);
            return { x: x - halfWidth, y: y - halfHeight, w: halfWidth * 2, h: halfHeight * 2 };
        });
    const navigation = (axis) => blockers.length
        ? createVillageNavigation(rt, state.base, blockers, axis)
        : villageNavigation(rt, state.base, axis);
    let nav = navigation('wide');
    if (!nav.terrain.pointClear(state.base.x, state.base.y))
        nav = navigation(routeAxis(state.base, portal));
    for (const approach of portalPositions(portal, PORTAL.radius)) {
        if (boardAt(state, approach.x) !== portal.from || !nav.terrain.pointClear(approach.x, approach.y)) continue;
        const direct = nav.terrain.segmentClear(state.base.x, state.base.y, approach.x, approach.y);
        const route = direct ? null : villageRoute(nav, state.base, approach);
        if (direct || route) {
            const { stage, cols, rows, compactGrid } = state.base;
            const navSpec = { blockers, axis: nav.axis, base: { stage, cols, rows, compactGrid } };
            return { approach, route, nav, navSpec };
        }
    }
    return null;
}
function attachPortalTravel(state, data) {
    const { base, blockers, axis } = data.navSpec;
    const world = worldOf(state);
    const nav = CampaignBoards.for(world).withBoard(state.boardId ?? getCampaignBoard(state), () =>
        createVillageNavigation(runtime(world), base, blockers, axis),
    );
    PORTAL_TRAVEL.set(portalKey(state), { ...data, nav, yielding: new Set(data.yielding) });
}
function setPortalRoute(state, travel, plan) {
    travel.approach = plan.approach;
    travel.nav = plan.nav;
    travel.navSpec = plan.navSpec;
    travel.sample = { x: state.base.x, y: state.base.y };
    travel.retryAtMs = state.elapsedMs + PORTAL.retryMs;
    setBaseDestination(state.base, plan.approach, plan.route);
    state.order = { type: 'follow', ...plan.approach, targetId: null };
    state.recallRemaining = rulesOf(state).villageEscort ? 0 : TIME.start(TIMING.recallDurationMs);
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
                x: Math.round(origin.x + radius * DMath.cos(angle)),
                y: Math.round(origin.y + radius * DMath.sin(angle)),
            });
        }
    return points;
}

// 이동 전에 모든 목적 위치를 계산한다. 실패해도 플레이어의 상태는 바뀌지 않는다.
// Use a bounded local placement search around the entry, not a sort of millions of board cells.
function planLocalArrival(state, exit, army, movingBase = state.base, movingOwner = 0,
    landingClear = () => true, landingPoints = portalPositions(exit, PORTAL.exitSearchRadius)) {
    const rt = runtime(state), ec = CampaignBoards.record(state).ecology;
    const villages = BoardPopulation.villages(CampaignBoards.record(state)).filter(v => v.id !== movingOwner && v.base.hp > 0);
    const terrain = villageNavigation(rt, movingBase).terrain;
    const shape = VillageFrame.shape(movingBase), radius = DMath.hypot(shape.halfWidth, shape.halfHeight);
    const grid = EcologyGrid.placement(state.units.filter(u => u.villageId !== movingOwner));
    const nearby = [];
    const reach = radius + actorRadiusLimit(state);
    const candidates = point => {
        grid.queryCircle(point.x, point.y, reach, nearby);
        return [...nearby,...WorldEcology.for(ec).sleepingNear(point,reach)];
    };
    const landing = landingPoints.find((point) => {
        const p = { ...movingBase, ...point };
        return landingClear(p) && terrain.poseClear(p) && villages.every(v=>!VillageHull.separation(v.base,p)) &&
            candidates(p).every(u=>u.hp<=0 || VillageHull.distance(p,u)>=u.radius);
    });
    if (!landing) return null;
    const base = { ...movingBase, ...landing };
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
            if (!rt.field.pointClear(p.x,p.y,unit.radius) || VillageHull.distance(base,p)<unit.radius ||
                villages.some(v=>VillageHull.distance(v.base,p)<unit.radius) ||
                candidates(p).some(u=>u.hp>0&&DISTANCE(u,p)<u.radius+unit.radius)) continue;
            placed=p; break;
        }
        if(!placed) return null;
        positions.push(placed);
    }
    return {base:{x:base.x,y:base.y},positions};
}

function portalPlacement(state, portal, army) {
    if (CampaignBoards.isOpen(state)) {
        const base = state.base, id = ownerId(state);
        return CampaignBoards.for(state).withBoard(portal.to,()=>{
            if (portal.arrival !== 'distributed') return planLocalArrival(state,portal.exit,army,base,id);
            const villages = BoardPopulation.villages(CampaignBoards.record(state)).filter(v=>v.id!==id&&v.base.hp>0);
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
        villages.every((v) => !VillageHull.separation(v.base, point)) &&
        enemies.every((u) => VillageHull.distance(point, u) >= u.radius)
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
            if (!rt.field.pointClear(point.x, point.y, unit.radius) || VillageHull.distance(base, point) < unit.radius) continue;
            if (villages.some((v) => VillageHull.distance(v.base, point) < unit.radius)) continue;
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
    if (portal.held || state.base.jumpAim || state.base.jump) return;
    if (!rulesOf(state).villageEscort) state.recallRemaining = TIME.start(TIMING.recallDurationMs);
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
    if (state.units.some(u => owned(state,u) && (UnitImpactModel.isAirborne(u) || (u.hp <= 0 && awaitingFuseBurst(u))))) return;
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
    COMBAT_RADAR.delete(portalKey(state));
    transferOpenPortal(state, portal.to, army, plan);
    event(state, 'portal', CONFIG.boards[portal.to].name + ' 도착', { board: portal.to });
}

function transferOpenPortal(state, to, army, plan) {
    const source = CampaignBoards.record(state), target = CampaignBoards.record(state,to);
    const player = source.villages.find(v=>v.id===ownerId(state));
    const world = worldOf(state);
    relocatePortalArmy(state,army,plan);
    const travelers = new Set(army);
    source.units = source.units.filter(u=>!travelers.has(u));
    source.villages = source.villages.filter(v=>v!==player);
    if (source.combatAlerts) delete source.combatAlerts['village:' + player.id];
    player.boardId=player.base.boardId=to;
    for (const unit of army) unit.boardId=to;
    target.villages.unshift(player);
    if (world.multiplayer) target.villages.sort((a,b) => a.id-b.id);
    target.units.push(...army);
    if (!world.multiplayer || world.multiplayer.players[0].villageId === player.id) world.openWorld.currentBoardId=to;
    CampaignBoards.for(world).withBoard(source.boardId, () => CampaignBoards.population(world).settle(world, (u) => assignWorkerNode(world, u), true));
    CampaignBoards.for(world).withBoard(to, () => {
        CampaignBoards.population(world).activate(world);
        CampaignBoards.population(world).settle(world, (u) => assignWorkerNode(world, u), true);
    });
}

function relocatePortalArmy(state, army, plan) {
    battleReports.clearDesign(state);
    refreshOrbitSlots(state);
    for (const b of state.buildings) if (b.type === 'radar') {
        delete b.scan;
        delete b.nextScanTick;
    }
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
        unitImpact.body(unit).clear();
        unit.z = 0;
        delete unit.hitStopMs;
        delete unit.hitStopCooldownMs;
        delete unit.fuseQueued;
        delete unit.fuseEntryLeap;
        delete unit.deployment;
    }
    state.projectiles = state.projectiles.filter((p) => (p.factionId ?? p.side) !== (state.factionId ?? 0) && !travelers.has(p.targetId));
    if (CampaignBoards.isOpen(state)) {
        const ecology = CampaignBoards.record(state).ecology;
        ecology.dormantProjectiles = ecology.dormantProjectiles.filter((p) => (p.factionId ?? p.side) !== (state.factionId ?? 0) && !travelers.has(p.targetId));
    }
    Object.assign(state.base, { x: plan.base.x, y: plan.base.y, hitMs: 0 });
    setBaseDestination(state.base);
    state.order = { type: 'follow', x: state.base.x, y: state.base.y, targetId: null };
    state.recallRemaining = 0;
    if (!CampaignBoards.isOpen(state)) RUNTIMES.delete(state);
}

export function applyCommand(state, command) {
    if (!command || typeof command.type !== 'string') return;
    const world = worldOf(state);
    world.revision++;
    if (rulesOf(state).expedition && playerOwned(state)) {
        if (command.type === 'portal') {
            if (state.status === 'playing') requestPortal(state, command.to);
            return;
        }
        if (command.type === 'rebuild') PORTAL_TRAVEL.delete(portalKey(state));
    }
    if (command.type === 'rebuild') {
        if (playerOwned(state)) rebuild(state);
        return;
    }
    if (state.status !== 'playing') return;
    if (command.type.startsWith('village-jump-') || command.type === 'village-jump') {
        if (rulesOf(state).villageJump && (playerOwned(state) || state.brain))
            commandVillageJump(state, command);
        return;
    }
    if (command.type === 'moveFacility') {
        const { buildingId, col, row } = command;
        const preview = getMovePreview(state, buildingId, col, row);
        if (!preview.ok) {
            event(state, 'warning', preview.reason);
            return;
        }
        const building = state.buildings.find(b => b.id === buildingId);
        building.col = col;
        building.row = row;
        checkPowerChallenge(state);
        event(state, 'moveFacility', CONFIG.buildings[building.type].name + ' 이동 완료', {
            buildingId, col, row,
        });
        return;
    }
    if (command.type === 'move' || command.type === 'attack') {
        const { x, y, warning } = commandDestination(state, command);
        if (warning) {
            event(state, 'warning', warning, command.type === 'move' ? {code:'move-target-blocked',diagnosticTick:worldOf(state).tick} : {});
            return;
        }
        if (rulesOf(state).expedition && playerOwned(state)) PORTAL_TRAVEL.delete(portalKey(state));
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
                ...(command.targetId != null && validPart(command.targetPart) && {targetPart:command.targetPart}),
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
        if (rulesOf(state).expedition && playerOwned(state)) PORTAL_TRAVEL.delete(portalKey(state));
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
    } else if (command.type === 'buildRect') {
        const { buildingType, col, row, w, h } = command;
        const preview = getRectPreview(state, buildingType, col, row, w, h);
        if (!preview.ok) {
            event(state, 'warning', preview.reason, { code: preview.code });
            return;
        }
        spend(state, preview.cost);
        const building = makeBuilding(state, buildingType, col, row, false);
        building.cells = preview.cells;
        state.buildings.push(building);
        event(state, 'build', CONFIG.buildings[buildingType].name + ' 건설 시작', {
            buildingType, complete: false,
        });
    } else if (command.type === 'expand-village') {
        expandVillage(state, command.level);
    } else if (command.type === 'demolish') {
        const preview = getDemolitionPreview(state, command.buildingId);
        if (!preview.ok) {
            event(state, 'warning', preview.reason);
            return;
        }
        const { refund, type } = preview;
        const id = command.buildingId;
        if (CONFIG.buildings[type].squad) disbandSquad(state, id);
        state.buildings = state.buildings.filter((building) => building.id !== id);
        if (CONFIG.buildings[type].weapon) clearTurret(state, id);
        if (type === 'orbit') refreshOrbitSlots(state);
        if (type === 'engine') delete state.base.overclock;
        if (CONFIG.buildings[type].storageCapacity) syncStorage(state);
        state.resources.parts += refund.parts;
        state.resources.energy = Math.min(state.energyCap, state.resources.energy + refund.energy);
        event(state, 'demolish', CONFIG.buildings[type].name + ' 철거 · 부품 +' + refund.parts, {
            buildingId: id,
            buildingType: type,
            refund,
        });
    } else if (command.type === 'repair') {
        if (state.base.hp >= state.base.maxHp) {
            event(state, 'warning', '코어가 이미 튼튼합니다.');
            return;
        }
        const cost = CORE_REPAIR_COST;
        if (!costAvailable(state, cost)) {
            event(state, 'warning', `긴급 수리 비용: 부품 ${cost.parts} · 전류 ${cost.energy}`, { code: 'repair-cost' });
            return;
        }
        spend(state, cost, 'repair');
        state.base.hp = Math.min(state.base.maxHp, state.base.hp + CORE_REPAIR_HP);
        noteRepair(state);
        event(state, 'repair', '코어 수리 완료');
    }
}

function updateEconomy(state, tick = state.tick) {
    // Newly finished buildings start their first full reinforcement interval next tick.
    replenishSquads(state, TIME.stepMs);
    for (const building of state.buildings) {
        if (building.progress >= 1) continue;
        building.buildRemaining = TIME.advance(building.buildRemaining);
        building.progress =
            1 - TIME.remainingMs(building.buildRemaining) / CONFIG.buildings[building.type].buildMs;
        if (TIME.done(building.buildRemaining)) {
            building.progress = 1;
            checkPowerChallenge(state);
            // A distant group may finish a rotor before its next combat tick.
            // Do not retain contacts indexed for a smaller set of mounts.
            if (building.type === 'orbit') refreshOrbitSlots(state);
            if (CONFIG.buildings[building.type].storageCapacity) syncStorage(state);
            const squad = squadOf(building);
            if (squad) state.stats.produced += staffFacility(state, building, initialSquadSize(squad));
            event(state, 'build', `${CONFIG.buildings[building.type].name} 완성`, {
                buildingType: building.type, complete: true,
            });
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
    if (state.base.hp <= 0 || !CampaignBoards.isOpen(state)) return;
    const radar = state.buildings.find(b => b.type === 'radar' && b.progress >= 1);
    if (radar && state.tick >= (radar.nextScanTick ?? 0)) {
        const { scanIntervalMs, energyPerScan } = CONFIG.buildings.radar;
        radar.nextScanTick = state.tick + Math.round(scanIntervalMs / TIME.stepMs);
        if (state.resources.energy >= energyPerScan) {
            spend(state, { parts: 0, energy: energyPerScan }, 'radar');
            radar.scan = { ...sampleRadar(state), boardId: CampaignBoards.processingBoard(state), tick: state.tick };
            if (rulesOf(state).roamingVillages && playerOwned(state))
                noteVillageScan(state, radar.scan, event);
        }
    }
    collectMagneticPickup(state, tick);
}

export const CORE_REPAIR_HP = 500;
export const CORE_REPAIR_COST = Object.freeze({ parts: 25, energy: 10 });

// The SDK allocates one board-sized bucket array per spatial group. Keep
// only the primary player and everybody else as broad-phase buckets. Exact
// ownership is checked by every caller, including repairs and splash damage.
function queryHostileUnits(rt, source, x, y, radius) {
    const faction = factionOf(source);
    let group = rt.enemyBuckets.get(faction);
    if (group === undefined) {
        group = null;
        for (const other of rt.unitFactions) {
            if (!factionsHostile(faction, other)) continue;
            const bucket = other === 0 ? 0 : 1;
            if (group !== null && group !== bucket) {
                group = -1;
                break;
            }
            group = bucket;
        }
        rt.enemyBuckets.set(faction, group);
    }
    if (group === null) rt.nearby.length = 0;
    else {
        rt.spatial.queryCircle(x, y, radius, rt.nearby, group);
        for (const root of rt.articulated) {
            if (!hostile(source,root)) continue;
            const index = rt.bodyIndices.get(root);
            if (!rt.nearby.includes(index) && root.chain.some(p => (p.x-x)**2+(p.y-y)**2 <= radius*radius))
                rt.nearby.push(index);
        }
    }
}
function buildSpatial(state, rt) {
    rt.spatial.clear();
    rt.idMap.clear();
    rt.live.length = 0;
    rt.liveIndices.length = 0;
    rt.bossUnits.length = 0;
    rt.articulated.length = rt.links.length = 0;
    rt.deadImpacts.length = 0;
    rt.playerCombat.length = 0;
    rt.unitFactions.clear();
    rt.woundedFactions.clear();
    rt.enemyBuckets.clear();
    for (const v of state.villages) {
        rt.idMap.set(v.id, v.base);
    }
    for (const guards of rt.campGuards.values()) guards.length = 0;
    for (let i = 0; i < state.units.length; i++) {
        const unit = state.units[i];
        if (unit.hp <= 0) {
            if (UnitImpactModel.isAirborne(unit) || (awaitingFuseBurst(unit) && unit.impact)) rt.deadImpacts.push(unit);
            continue;
        }
        rt.unitFactions.add(unit.factionId);
        if (unit.hp < unit.maxHp) rt.woundedFactions.add(unit.factionId);
        rt.spatial.insert(i, unit.x, unit.y, unit.side);
        rt.idMap.set(unit.id, unit);
        rt.live.push(unit);
        rt.liveIndices.push(i);
        if (unit.boss) {
            rt.bossUnits.push(unit);
            if (initArticulation(unit)) {
                rt.articulated.push(unit);
                rt.bodyGroups.set(unit,rt.impulseGroup+rt.articulated.length);
                rt.bodyIndices.set(unit,i);
                rt.links.push(...contactBodies(unit).slice(1));
            }
        }
        if (unit.villageId != null && CONFIG.units[unit.type].damage > 0) {
            rt.playerCombat.push(unit);
        }
        if (unit.campId) {
            rt.campGuards.get(unit.campId).push(unit);
        }
    }
    rt.multipleFactions = rt.unitFactions.size > 1 || state.villages.length > 1;
}
function nearestEnemy(state, rt, unit, radius, camp, leash = camp?.leashRadius) {
    queryHostileUnits(rt, unit, unit.x, unit.y, radius);
    let target = null;
    let best = radius * radius;
    for (const index of rt.nearby) {
        const other = closestBody(state.units[index],unit);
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
        ? VillageHull.segmentDistance(target, x, y, tx, ty)
        : pointSegmentDistance(target.x, target.y, x, y, tx, ty) - target.radius;
}
function canStrike(rt, unit, target, reach) {
    const point = target.isCore ? VillageHull.exterior(target, unit) : target;
    return (
        (target.isCore ? VillageHull.distance(target, unit) : DISTANCE(unit, target)) <= reach &&
        rt.field.segmentClear(unit.x, unit.y, point.x, point.y, 0, null, true, 0)
    );
}

function escortGuardRadius(base) {
    return base.radius + ESCORT.guard;
}

export function getCombatAlert(state) {
    if (state.expeditionDisplay) return state.combatAlert;
    if (!rulesOf(state).villageEscort) return null;
    const radar = COMBAT_RADAR.get(portalKey(state));
    const travel = portalFor(state);
    if (!radar && !travel?.held) return null;
    return {
        ...(radar ?? { count: 0, nearby: 0, danger: false }),
        held: Boolean(travel?.held),
        to: travel?.to,
    };
}

function scanEscort(state, rt) {
    const base = state.base;
    const travel = portalFor(state);
    const radius = base.radius + ESCORT.scan;
    const close = escortGuardRadius(base);
    let nearest = null, distance = Infinity, nearby = 0, count = 0, power = 0;
    queryHostileUnits(rt, base, base.x, base.y, radius);
    for (const index of rt.nearby) {
        const unit = closestBody(state.units[index],base);
        if (unit.hp <= 0 || !hostile(base, unit)) continue;
        const gap = DISTANCE(base, unit);
        if (gap > radius || !CampaignNeighborhood.visible(state, unit)) continue;
        if (gap < distance) {
            nearest = unit;
            distance = gap;
        }
        if (gap <= close) nearby++;
        count++;
        power += fighterPower(CONFIG.units[unit.type], unit.maxHp, unitDamageMultiplier(unit));
    }
    if (!nearest) {
        COMBAT_RADAR.delete(portalKey(state));
        return;
    }
    let defense = 0;
    for (const unit of rt.playerCombat) {
        if (owned(state, unit) && DISTANCE(base, unit) <= radius)
            defense += fighterPower(CONFIG.units[unit.type], unit.maxHp, unitDamageMultiplier(unit));
    }
    for (const building of state.buildings)
        if (building.progress >= 1 && CONFIG.buildings[building.type].weapon)
            defense += FACILITY_DEFENSE_WEIGHTS[building.type] ?? 0;
    const danger = power >= Math.max(ESCORT.dangerFloor, defense);
    COMBAT_RADAR.set(portalKey(state), { x: nearest.x, y: nearest.y, count, nearby, danger });
    // Holding suspends the existing path, not the battle. A second press commits
    // to that route, even if this particular group hasn't dispersed yet.
    if (danger && travel && !travel.acknowledged && !travel.waiting) travel.held = true;
    // Rally can pull soldiers away from a fight, but it must never suppress
    // the entire garrison while enemies are already in contact with the hull.
    if (nearby && !TIME.done(state.recallRemaining)) {
        // Respect a fresh retreat through the telegraphed swing, then resume defence.
        const dodging = TIME.remainingMs(state.recallRemaining) > TIMING.recallDurationMs - 1600 &&
            rt.bossUnits.some(u => u.bossAction && hostile(base, u) && DISTANCE(base, u) <= radius);
        if (!dodging) state.recallRemaining = 0;
    }
}

function commandVillageJump(state, command) {
    const { base } = state;
    if (command.type === 'village-jump-cancel') {
        delete base.jumpAim;
        return;
    }
    if (command.type === 'village-jump') {
        if (base.jumpAim && !base.jumpAim.releaseAtMs) beginVillageJump(state, command.heldMs);
        return;
    }
    if (command.type !== 'village-jump-aim' || !VillageJump.ready(base, state.elapsedMs)) return;
    const { x, y, releaseAfterMs } = command;
    if (![x, y].every(Number.isFinite) || x < 0 || x > OPEN_WORLD.boardSize || y < 0 || y > OPEN_WORLD.boardSize)
        return;
    if (base.jumpAim?.releaseAtMs) return;
    if (state.brain && !validChargeDuration(releaseAfterMs)) return;
    const startedMs = base.jumpAim?.startedMs ?? state.elapsedMs;
    base.jumpAim = {
        x, y, startedMs,
        ...(state.brain && { releaseAtMs: startedMs + releaseAfterMs, heldMs: releaseAfterMs }),
    };
}
function validChargeDuration(heldMs) {
    return Number.isInteger(heldMs) && heldMs >= VILLAGE_JUMP.minChargeMs && heldMs <= VILLAGE_JUMP.maxChargeMs;
}
function beginVillageJump(state, heldMs, startedMs = state.elapsedMs) {
    const { base } = state;
    delete base.jumpAim;
    if (!validChargeDuration(heldMs) || !VillageJump.ready(base, state.elapsedMs)) return;
    const heading = VillageFrame.heading(base);
    const distance = VillageJump.distance(base, heldMs);
    const speed = distance / ActorMotion.airTravel(VillageJump.duration({ distance }), TIME.stepMs);
    const canceledPortal = PORTAL_TRAVEL.delete(portalKey(state));
    // A hop interrupts ground steering, not the current move. Drop the old
    // route so it is recomputed from the landing point. Commands still write
    // the same destination in flight; there is no saved order to overwrite them.
    const destination = canceledPortal ? null : base.target;
    setBaseDestination(base, destination);
    if (!destination) state.order = { type: 'follow', x: base.x, y: base.y, targetId: null };
    delete base.overclock;
    state.recallRemaining = 0;
    base.dir = heading;
    base.jump = { startedMs, distance, vx: speed * DMath.cos(heading), vy: speed * DMath.sin(heading) };
}

function landVillageJump(state, rt, base, nowMs) {
    const { startedMs, vx, vy, bounced, distance } = base.jump;
    const end = VillageJump.endAt(base.jump);
    if (nowMs < end) return;
    delete base.jump;
    if (bounced) {
        const factor = DMath.pow(ActorMotion.airFactor(TIME.stepMs), Math.floor((end - startedMs) / TIME.stepMs));
        base.recoil = { vx: vx * factor, vy: vy * factor };
    }
    base.jumpReadyMs = nowMs + VILLAGE_JUMP.recoveryMs;
    const radius = VILLAGE_JUMP.landingMargin;
    let enemiesLaunched = 0;
    for (const root of rt.live) {
        const unit = root.chain ? contactBodies(root).reduce((a,b) =>
            UnitImpactModel.isAirborne(b) || !UnitImpactModel.isAirborne(a) && VillageHull.distance(base,a)-a.radius <= VillageHull.distance(base,b)-b.radius ? a : b) : root;
        const gap = VillageHull.distance(base, unit);
        if (unit.hp <= 0 || UnitImpactModel.isAirborne(unit) || gap > radius + unit.radius) continue;
        const edge = VillageHull.exterior(base, unit);
        if (!rt.field.segmentClear(edge.x, edge.y, unit.x, unit.y, 0, null, true, 0)) continue;
        applyStrikeImpact(unit, CONFIG.impact.referenceDamage * Math.max(0.25, 1 - gap / (radius + unit.radius)),
            base, { kind: 'burst' });
        if (hostile(base, unit) && (unit.link ? unit.link.vz > 0 : UnitImpactModel.isAirborne(unit))) enemiesLaunched++;
    }
    const { halfWidth, halfHeight } = VillageFrame.shape(base);
    effect(state, 'village-landing', base.x, base.y, {
        durationMs: 350, side: base.side, radius: DMath.hypot(halfWidth, halfHeight) + radius,
    });
    event(state, 'hit', '', { x: base.x, y: base.y });
    const landed = state.villages.find(v => v.base === base && playerOwned(v));
    if (landed) noteLanding(landed, enemiesLaunched, distance === VillageJump.distance(base,VILLAGE_JUMP.maxChargeMs));
    if (landed) event(state.multiplayer ? landed : state, 'jump-landed', '', {});
}

function playerTarget(state, rt, unit) {
    const profile = CONFIG.units[unit.type].special;
    const reach = Math.max(unitRange(unit), profile?.range ?? 0) + 2;
    const scanRadius = Math.max(260, reach + unit.radius + actorRadiusLimit(state), leapScanReach(unit, profile));
    const explicit = state.order.type === 'attack' ? state.order.targetId : null;
    const { x, y, radius } = unit;
    const units = state.units;
    queryHostileUnits(rt, unit, x, y, scanRadius);
    let target = null;
    let best = Infinity;
    for (const index of rt.nearby) {
        const actor = units[index];
        const candidate = closestBody(actor,unit,actor.id===explicit ? state.order.targetPart : undefined);
        if (candidate.hp <= 0 || !hostile(unit, candidate)) continue;
        const dx = x - candidate.x;
        const dy = y - candidate.y;
        const lowerDistance = Math.max(Math.abs(dx), Math.abs(dy));
        if (lowerDistance > scanRadius) continue;
        const preference = candidate.id === explicit ? scanRadius : 0;
        // The largest axis delta is a lower bound on distance and therefore on this score.
        const lowerGap = lowerDistance - radius - candidate.radius;
        const lowerScore = (lowerGap <= reach ? 0 : scanRadius * 2) + (lowerGap - preference);
        if (lowerScore > best) continue;
        const distance = DMath.hypot(dx, dy);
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
        const distance = VillageHull.distance(core, unit);
        const score = distance - unit.radius - (explicit === v.id ? scanRadius : 0);
        if (distance <= scanRadius && score < best && canStrike(rt, unit, core, scanRadius)) {
            target = core;
            best = score;
        }
    }
    return target;
}

// Combat awareness is authoritative and shared by a habitat or village, not a runtime cache.
// Projectiles retain their actual shooter so a distant hit doesn't look like a nearby attacker.
function responseKey(state, unit) {
    if (unit.spawnOrigin) return 'spawn:' + unit.spawnOrigin.habitatId;
    if (unit.villageId == null)
        return unit.campId ? 'camp:' + unit.campId : 'loose:' + (unit.board ?? boardAt(state, unit.homeX));
    const village = villageOf(state, unit);
    return playerOwned(village) ? null : 'village:' + village.id;
}
function sameCombatBoard(state, a, b) {
    if (!rulesOf(state).expedition) return true;
    if (CampaignBoards.isOpen(state))
        return a.x >= 0 && a.x < OPEN_WORLD.boardSize && b.x >= 0 && b.x < OPEN_WORLD.boardSize;
    return boardAt(state, a.x) >= 0 && boardAt(state, a.x) === boardAt(state, b.x);
}
function combatAnchor(state, unit) {
    if (unit.villageId != null) return villageOf(state, unit).base;
    return CONFIG.camps[unit.campId] ?? { x: unit.homeX, y: unit.homeY };
}
function responseLeash(post) {
    const maxMountReach = DMath.hypot(9 * VILLAGE_CELL.width, 5 * VILLAGE_CELL.height) / 2;
    return MAX_TURRET_RANGE + maxMountReach + (CAMP_POST_REACH.get(post) ?? 0) + COMBAT_AI.pursuitMargin;
}
function recordCombatAlert(state, target, source) {
    const world = worldOf(state);
    if (!source || !hostile(target, source)) return;
    // The player directs its own response, but its recent combat is observable
    // on exactly the same terms as any other village's.
    const key = rulesOf(world).roamingVillages && target.villageId != null
        ? 'village:' + target.villageId : responseKey(world, target);
    if (key == null) return;
    let sourceId = source.sourceId ?? ((source.isCore || Object.hasOwn(CONFIG.units, source.type)) ? source.id : null);
    if (sourceId == null && source.buildingId != null)
        sourceId = world.villages.find((v) => v.buildings.some((b) => b.id === source.buildingId))?.id ?? null;
    const attacker = sourceId == null ? null : RUNTIMES.get(CampaignBoards.runtimeKey(world))?.idMap.get(sourceId);
    const point = attacker ?? {
        x: source.originX ?? source.x,
        y: source.originY ?? source.y,
    };
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !sameCombatBoard(world, target, point)) return;
    (world.combatAlerts ??= {})[key] = {
        ...(world.multiplayer && {regionZone:target.regionZone ?? (target.isCore ? state.villages.find(v=>v.id===target.villageId)?.regionZone : undefined) ?? (target.spawnOrigin ? target.spawnOrigin.boardId*ZONES_PER_BOARD+target.spawnOrigin.zoneId : regionZone(CampaignBoards.processingBoard(state),target.x,target.y))}),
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
        if (!EcologyGrid.withinOrigin(CampaignBoards.definition(world),unit,point) || !EcologyGrid.withinOrigin(CampaignBoards.definition(world),unit,unit)) return null;
    } else if (!sameCombatBoard(world, unit, point) || DISTANCE(post, point) > leash || DISTANCE(post, unit) > leash) return null;
    return { target, point, leash };
}
function withinCombatArea(state, unit, point, response = null) {
    if (!sameCombatBoard(worldOf(state), unit, point)) return false;
    if (unit.villageId != null) return true;
    if (unit.spawnOrigin) return EcologyGrid.withinOrigin(CampaignBoards.definition(state),unit,point) && EcologyGrid.withinOrigin(CampaignBoards.definition(state),unit,unit);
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
        if (distance > radius && !guards.some((u) => DMath.hypot(u.homeX - candidate.x, u.homeY - candidate.y) <= camp.guardScanRadius)) return;
        if (distance < best || !target || candidate.id < target.id) {
            target = candidate;
            best = distance;
        }
    };
    for (const index of rt.nearby) consider(closestBody(state.units[index],camp));
    for (const village of state.villages) consider(village.base);
    return target;
}
function opponentTarget(state, rt, unit, response, groupTarget) {
    const def = CONFIG.units[unit.type];
    const reach = unit.boss ? giantPattern(unit).range : Math.max(unitRange(unit), def.special?.range ?? 0);
    const scan = Math.max(COMBAT_AI.scanRadius, reach + MAX_ACTOR_RADIUS, leapScanReach(unit, def.special));
    let chosen = null;
    let best = Infinity;
    const consider = (target, remote = false) => {
        if (!target || target.hp <= 0 || !hostile(unit, target)) return;
        if (target.isCore && unit.boss && giantPattern(unit).force === 'pull') return;
        const distance = target.isCore ? VillageHull.distance(target, unit) : DISTANCE(target, unit);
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
    queryHostileUnits(rt, unit, x, y, scan);
    for (const index of rt.nearby) {
        const target = closestBody(units[index],unit);
        if (target.hp <= 0 || !hostile(unit, target)) continue;
        const dx = target.x - x;
        const dy = target.y - y;
        const lowerDistance = Math.max(Math.abs(dx), Math.abs(dy));
        if (lowerDistance > scan) continue;
        const targetReach = reach + radius + target.radius;
        const preference = target.id === targetId ? COMBAT_AI.targetStickiness : 0;
        const lowerScore = lowerDistance + (lowerDistance <= targetReach ? 0 : scan) - preference;
        if (lowerScore > best) continue;
        const distance = DMath.hypot(dx, dy);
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

function repairTarget(state, rt, unit, village) {
    const core = village?.base;
    let target = core && core.hp > 0 && core.hp < core.maxHp && DISTANCE(core, unit) < 350 ? core : null;
    if (!rt.woundedFactions.has(unit.factionId)) return target;
    rt.spatial.queryCircle(unit.x, unit.y, 350, rt.nearby, unit.side);
    for (const index of rt.nearby) {
        const t = state.units[index];
        if (t === unit || t.factionId !== unit.factionId || t.hp <= 0 || t.hp >= t.maxHp || DISTANCE(t, unit) >= 350 ||
            !village) continue;
        const health = t.hp / t.maxHp,
            best = target ? target.hp / target.maxHp : Infinity;
        if (health < best || (health === best && t.id < target.id)) target = t;
    }
    return target;
}
function think(state, rt) {
    if (rulesOf(state).villageEscort) {
        for (const v of state.villages)
            if (playerOwned(v) && v.base.hp > 0) scanEscort(state.multiplayer ? v : state, rt);
    }
    for (const [key, alert] of Object.entries(state.combatAlerts ?? {}))
        if (alert.expiresMs <= state.elapsedMs) delete state.combatAlerts[key];
    for (const [id, camp] of CAMPS) rt.campAlerts.set(id, campAlert(state, rt, id, camp));
    for (const unit of state.units) {
        if (unit.hp <= 0 || unit.type === 'worker') continue;
        const village = villageOf(state, unit);
        if (unit.villageId != null && !TIME.done(village.recallRemaining)) {
            unit.targetId = null;
        } else if (unit.type === 'repair' && unit.villageId != null) {
            unit.targetId = repairTarget(state, rt, unit, unit.villageId == null ? null : village)?.id ?? null;
        } else if (unit.villageId != null && playerOwned(village)) {
            unit.targetId = playerTarget(village, rt, unit)?.id ?? null;
        } else {
            const response = combatResponse(state, rt, unit);
            const groupTarget = rt.campAlerts.get(unit.campId);
            // Preserve the authored idle camp aggro radius; a hit explicitly overrides it.
            unit.targetId = unit.campId && !response && !groupTarget
                ? null
                : opponentTarget(village, rt, unit, response, groupTarget)?.id ?? null;
        }
    }
    for (const v of state.villages) assignWorkers(v, rt);
}
function workerLoad(node) {
    // Core salvage is one indivisible crate, even if its carrier falls.
    return node.coreLoot ? node.parts : 10;
}
function pickupPosition(state, rt, node, radius) {
    // Both the approach and the contact solver must allow the worker's body at pickup.
    let point = node;
    for (const v of state.villages) {
        const clearance = radius + 1 / FP;
        const distance = VillageHull.distance(v.base, point);
        if (distance >= clearance) continue;
        if (clearance - distance >= SALVAGE.pickupRadius) return null;
        point = VillageHull.exterior(v.base, point, clearance);
    }
    if (DISTANCE(point, node) >= SALVAGE.pickupRadius) return null;
    if (rt.field.pointClear(point.x, point.y, radius)) return point;
    const acceptable = (x, y) =>
        rt.field.pointClear(x, y, radius) &&
        DISTANCE({ x, y }, node) < SALVAGE.pickupRadius &&
        state.villages.every((v) => VillageHull.distance(v.base, { x, y }) >= radius);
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
        if (goal === base || VillageHull.distance(base, goal) < unit.radius) continue;
        const next = VillageRoute.detour(base, unit, goal, unit.radius, clear);
        if (next !== goal) return next;
    }
    return goal;
}
function crewPosition(node, index) {
    const angle = (index / node.force) * Math.PI * 2;
    return {
        x: node.x + DMath.cos(angle) * SALVAGE.crewSpacing,
        y: node.y + DMath.sin(angle) * SALVAGE.crewSpacing,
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
        if (VillageHull.distance(v.base, node) + SALVAGE.crewReach <= CONFIG.units.worker.radius)
            return null;
    return node;
}

// Use the same standoff for a map order and a worker's approach query.
// Terrain and path acceptance remain authoritative in commandDestination.
export function salvageStagingPoint(base, node) {
    const radius = Math.min(SALVAGE.villageRadius, SALVAGE.searchRadius) / 2;
    const heading = DMath.atan2(base.y - node.y, base.x - node.x);
    return { x: node.x + radius * DMath.cos(heading), y: node.y + radius * DMath.sin(heading) };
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
    const point = commandDestination(state, { type: 'move', ...salvageStagingPoint(state.base, node) });
    return !point.warning && siteAccess(state, rt, node, point) ? { node, point } : null;
}

function poweredMagnet(state) {
    if (state.base.hp <= 0 || state.resources.energy < CONFIG.buildings.magnet.energyPerPickup)
        return null;
    return state.buildings.find(b => b.type === 'magnet' && b.progress >= 1);
}

function transferParts(state, magnet, source, amount) {
    const { energyPerPickup, effectMs } = CONFIG.buildings.magnet;
    const destination = getBuildingPosition(state.base, magnet);
    spend(state, { parts: 0, energy: energyPerPickup }, 'magnet');
    noteDelivery(state, source);
    depositParts(state, amount, false);
    effect(state, 'magnet', source.x, source.y, {
        buildingId: magnet.id,
        tx: destination.x, ty: destination.y, value: amount, durationMs: effectMs,
    });
}

// Mining and ground loot share one collector. Workers hold a completed load
// at the vein until the next pulse, or carry it home if the collector loses power.
function collectMagneticPickup(state, tick) {
    const { pickupIntervalMs, pickupRange } = CONFIG.buildings.magnet;
    if (!periodDue(state, pickupIntervalMs, tick)) return;
    const magnet = poweredMagnet(state);
    if (!magnet) return;
    let best = null;
    let nearest = pickupRange;
    const consider = source => {
        const gap = Math.max(0, VillageHull.distance(state.base, source));
        if (gap > nearest || (gap === nearest && best && source.id >= best.id)) return;
        best = source;
        nearest = gap;
    };
    for (const node of state.nodes) {
        if (node.deposit !== undefined || node.force !== 1 || !hasSalvage(node)) continue;
        if (node.carriers.some(id => !state.units.some(u => u.id === id && owned(state, u)))) continue;
        consider(node);
    }
    for (const u of state.units)
        if (u.hp > 0 && owned(state, u) && u.type === 'worker' && u.carry > 0) consider(u);
    if (!best) return;
    magnet.lastPickupTick = tick;
    if (best.carry > 0) {
        transferParts(state, magnet, best, best.carry);
        clearWorkerCargo(best);
        return;
    }
    if (best.carriers.length)
        for (const worker of state.units)
            if (worker.nodeId === best.id) assignWorkerNode(state, worker);
    transferParts(state, magnet, best, best.parts);
    best.parts = 0;
    best.delivered = true;
}

function assignWorkers(state, rt) {
    const workers = state.units.filter(
        (unit) => owned(state, unit) && unit.type === 'worker' && unit.hp > 0,
    );
    if (!workers.length || !TIME.done(state.recallRemaining)) return;
    const sites = new Map();
    const magnet = poweredMagnet(state);
    for (const node of state.nodes) {
        // Keep workers on veins instead of chasing loose parts already in magnetic reach.
        if (magnet && node.deposit === undefined && node.force === 1 &&
            VillageHull.distance(state.base, node) <= CONFIG.buildings.magnet.pickupRange) continue;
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
    for (const worker of ready) {
        if (worker.nodeId != null) continue;
        let best = SALVAGE.searchRadius;
        let choice;
        for (const { node, point } of sites.values()) {
            const distance = DISTANCE(worker, node);
            if (distance >= SALVAGE.searchRadius) continue;
            if (choice && Boolean(choice.node.coreLoot) !== Boolean(node.coreLoot)) {
                if (!node.coreLoot) continue;
            } else if (distance >= best) continue;
            if (
                node.force === 1
                    ? node.carriers.length >= Math.ceil(node.parts / workerLoad(node))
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
        if (poweredMagnet(state) && VillageHull.distance(state.base, unit) <= CONFIG.buildings.magnet.pickupRange)
            return unit;
        if (VillageHull.distance(state.base, unit) <= 35) {
            noteDelivery(state, unit);
            depositParts(state, unit.carry, false);
            clearWorkerCargo(unit);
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
            if (DISTANCE(unit, node) >= SALVAGE.pickupRadius) {
                delete unit.miningAcc;
                return point;
            }
            const mining = node.deposit !== undefined;
            if (mining) {
                unit.action = 'mine';
                const acc = unit.miningAcc ?? 0;
                const ready = TIME.fires(acc, CONFIG.economy.mineMs);
                unit.miningAcc = TIME.every(acc, CONFIG.economy.mineMs);
                if (!ready) return unit;
                if (!unit.miningAcc) delete unit.miningAcc;
            }
            const amount = Math.min(node.parts, workerLoad(node));
            if (node.coreLoot) unit.coreLoot = true;
            if (!mining) notePickup(state, unit, node);
            node.parts -= amount;
            unit.carry = amount;
            assignWorkerNode(state, unit);
            unit.action = 'haul';
            return poweredMagnet(state) && VillageHull.distance(state.base, unit) <= CONFIG.buildings.magnet.pickupRange
                ? unit : state.base;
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
        if (VillageHull.distance(village.base, node) <= 45) {
            noteDelivery(village, node);
            depositParts(village, node.parts, true);
            node.parts = 0;
            node.delivered = true;
            for (const unit of crew) assignWorkerNode(state, unit);
        } else {
            const desired = desiredStep(
                rt,
                { x: node.x, y: node.y, radius: CARGO_RADIUS, dir: 0 },
                village.base,
                35,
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
// Explicit rally may compact old holes; reinforcements and deaths keep logical slots.
function compactRallySlots(state) {
    const units = state.units.filter(u => owned(state, u) && u.hp > 0)
        .sort((a, b) => (a.formationSlot ?? a.id) - (b.formationSlot ?? b.id) || a.id - b.id);
    for (let i = 0; i < units.length; i++) units[i].formationSlot = i;
}
function prepareFormationLayouts(state, rt) {
    const groups = new Map(state.villages.map(v => [v.id, { village: v, units: [], radius: 0 }]));
    for (const unit of rt.live) {
        const group = groups.get(unit.villageId);
        if (!group) continue;
        group.units.push(unit);
        group.radius = Math.max(group.radius, unit.radius);
    }
    for (const { village, units, radius } of groups.values()) {
        if (!units.length) continue;
        const { base } = village;
        const previous = rt.formationLayouts.get(base);
        const layout = buildRallySlots(village, units, VillageFrame.shape(base), radius, FOLLOW, previous);
        if (layout !== previous) rt.formationLayouts.set(base, layout);
    }
}
function formationGoal(state, rt, unit) {
    const layout = rt.formationLayouts.get(state.base);
    const offset = layout.offsets.get(unit.id);
    const goal = VillageFrame.toWorld(state.base, offset.x, offset.y);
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
        saved.heading === VillageFrame.heading(base) &&
        saved.goalX === goal.x &&
        saved.goalY === goal.y &&
        saved.minDistance === minDistance
    )
        return saved;
    if (!positionFromAnchor(rt, base, goal.x, goal.y, unit.radius, minDistance)) return null;
    saved = {
        baseX: base.x,
        baseY: base.y,
        heading: VillageFrame.heading(base),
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
        unit.side,
    );
    for (const index of rt.nearby) {
        const other = state.units[index];
        if (other === unit || other.factionId !== unit.factionId) continue;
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
    const outsideBase = VillageHull.distance(state.base, goal) >= margin;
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
    const moving = DMath.hypot(leaderX, leaderY) > 1 / FP;
    if (!moving && formationArrived(state, rt, unit, goal, state.base.moving)) {
        unit.action = 'idle';
        return { x: unit.x, y: unit.y };
    }
    const response = Math.min(1, dtMs / FOLLOW.arrivalMs);
    const dx = leaderX + errorX * response;
    const dy = leaderY + errorY * response;
    const distance = DMath.hypot(dx, dy);
    const stride = Math.min(distance, (speed * dtMs) / 1000);
    if (distance < 1 / FP) return { x: unit.x, y: unit.y };
    unit.action = unit.action === 'return' ? 'return' : 'walk';
    unit.dir = DMath.atan2(dy, dx);
    return { x: unit.x + (dx / distance) * stride, y: unit.y + (dy / distance) * stride };
}
function combatTarget(state, rt, unit) {
    const order = unit.villageId != null ? villageOf(state,unit).order : null;
    const target = closestBody(rt.idMap.get(unit.targetId),unit,order && order.targetId === unit.targetId ? order.targetPart : undefined);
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
    const gap = target.isCore ? VillageHull.distance(target, unit) : DISTANCE(unit, target);
    if (gap >= minimum) return null;
    const away = DMath.atan2(unit.y - target.y, unit.x - target.x);
    const response = combatResponse(state, rt, unit);
    for (const offset of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2]) {
        const goal = {
            x: unit.x + DMath.cos(away + offset) * COMBAT_AI.retreatStep,
            y: unit.y + DMath.sin(away + offset) * COMBAT_AI.retreatStep,
        };
        if (!withinCombatArea(state, unit, goal, response) || DISTANCE(goal, target) <= DISTANCE(unit, target)) continue;
        if (!rt.field.segmentClear(unit.x, unit.y, goal.x, goal.y, unit.radius, null, true, 0)) continue;
        if (worldOf(state).villages.some((v) => VillageHull.distance(v.base, goal) < unit.radius)) continue;
        return goal;
    }
    return null;
}

function attackObjective(state, rt) {
    const target = closestBody(rt.idMap.get(state.order.targetId),state.base,state.order.targetPart);
    if (CampaignBoards.isOpen(state) && playerOwned(state) && target && !CampaignNeighborhood.visible(state,target)) return state.order;
    return target?.hp > 0 ? target : state.order;
}

function combatGoal(state, rt, unit) {
    const def = CONFIG.units[unit.type];
    if (unit.villageId != null && !TIME.done(state.recallRemaining)) {
        unit.action = 'return';
        return formationGoal(state, rt, unit);
    }
    const playerAssault = state.order.type === 'attack' && playerOwned(state);
    if (unit.villageId != null && state.order.type === 'attack' && rulesOf(state).expedition && !playerAssault &&
        (state.base.turnRecovery?.steps || VillageHull.distance(state.base, unit) > MARCH.deployment)) {
        unit.action = 'return';
        return formationGoal(state, rt, unit);
    }
    const target = combatTarget(state, rt, unit);
    if (target) {
        if (unit.spawnOrigin) { unit.fieldReturning = true; delete unit.roamTarget; }
        const targetRadius = target.isCore ? 0 : target.radius;
        const reach = unitRange(unit) + unit.radius + targetRadius;
        const longRange = ['artillery', 'piercer'].includes(def.special?.kind) ? def.special.range : 0;
        unit.dir = DMath.atan2(target.y - unit.y, target.x - unit.x);
        if (unit.boss) {
            if (canStrike(rt,unit,target,giantPattern(unit).range)) {
                unit.action='idle';
                return null;
            }
            unit.action='walk';
            return target.isCore ? VillageHull.exterior(target,unit,unit.radius+1) : target;
        }
        const retreat = rangedRetreat(state, rt, unit, target, reach);
        if (retreat) {
            unit.action = 'walk';
            return retreat;
        }
        if (canStrike(rt, unit, target, Math.max(reach + 2, longRange))) {
            unit.action = 'attack';
            return null;
        }
        unit.action = 'walk';
        if (def.range > 50) return target;
        if (target.isCore) return VillageHull.exterior(target, unit, unit.radius + 1);
        const angle = DMath.atan2(unit.y - target.y, unit.x - target.x);
        // Tangential access around a large target keeps rear soldiers flowing into contact.
        const spread = ((unit.id % 7) - 3) * 0.08;
        return {
            x: target.x + DMath.cos(angle + spread) * (targetRadius + unit.radius + 1),
            y: target.y + DMath.sin(angle + spread) * (targetRadius + unit.radius + 1),
            anchor: target,
        };
    }
    const response = combatResponse(state, rt, unit);
    if (response && unit.type !== 'repair' && unit.type !== 'worker' && DISTANCE(unit, response.point) > COMBAT_AI.retreatMargin) {
        if (unit.spawnOrigin) { unit.fieldReturning = true; delete unit.roamTarget; }
        unit.action = 'walk';
        return response.point.isCore ? VillageHull.exterior(response.point, unit, unit.radius + 1) : response.point;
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
            const zone=CampaignBoards.definition(state).zones[unit.spawnOrigin.zoneId];
            const angle=rng.nextUint32()/4294967296*Math.PI*2;
            const p={x:Math.round(clamp(home.x+DMath.cos(angle)*OPEN_WORLD.wanderRadius,zone.x+unit.radius,zone.x+zone.w-unit.radius)),
                y:Math.round(clamp(home.y+DMath.sin(angle)*OPEN_WORLD.wanderRadius,zone.y+unit.radius,zone.y+zone.h-unit.radius))};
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
        // Only autonomous villages keep their marching formation; a player's
        // explicit attack sends every combat/support troop toward the front.
        if (state.base.target?.march && !playerAssault)
            return formationGoal(state, rt, unit);
        let goal = attackObjective(state, rt);
        const offset = def.frontOffset;
        if (offset != null) {
            const heading = DMath.atan2(goal.y - state.base.y, goal.x - state.base.x);
            const lateral = DMath.sin(unit.formationSlot * FOLLOW.goldenAngle) * Math.abs(offset);
            goal = {
                x: goal.x + DMath.cos(heading) * offset - DMath.sin(heading) * lateral,
                y: goal.y + DMath.sin(heading) * offset + DMath.cos(heading) * lateral,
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
    if (base.turnRecovery?.steps) return;
    // Distant assaults use the deck's path. Chasing individual soldiers here
    // used to replace the route every AI cycle and reset the stall clock.
    if (rulesOf(state).expedition && distance > MARCH.deployment) {
        if (base.target?.march && DISTANCE(base.target, objective) <= MARCH.approach) return;
        const point = villageApproach(rt, base, objective.x, objective.y);
        if (point) return setBaseDestination(base, { ...point, march: true });
    }
    if (base.target?.march) setBaseDestination(base);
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
    if (canKeepTarget && (base.turnBlockedMs || base.route ||
        DISTANCE(target, base.target) < ATTACK_ADVANCE.startMargin)) return;
    if (nav.terrain.segmentClear(base.x, base.y, x, y)) return setBaseDestination(base, target);
    const route = villageRoute(nav, base, target);
    if (route) setBaseDestination(base, target, route);
}

const VILLAGE_TURN_STALL_MS = 600;
const MAX_TURN_RECOVERIES = 2;
function stopBlockedVillage(state) {
    const { base } = state;
    setBaseDestination(base);
    if (state.order.type === 'attack')
        state.order = { type: 'follow', x: base.x, y: base.y, targetId: null };
    event(state, 'warning', '마을이 빠져나갈 길이 없어요. 다른 곳을 찍어보세요.', {
        code: 'move-route-blocked',
        turnRecoveryExhausted: true,
        diagnosticTick: worldOf(state).tick,
    });
}

function beginVillageTurnRecovery(state, rt) {
    if (!rulesOf(state).expedition || portalFor(state)) return false;
    const { base } = state;
    const used = base.turnRecovery?.used ?? 0;
    if (used >= MAX_TURN_RECOVERIES) return false;
    const others = state.villages.filter((v) => v.base !== base).map((v) => v.base);
    const steps = VillageRoute.turnRecovery(base, base.target, villageNavigation(rt, base).terrain, others, FP);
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
    delete base.overclock;
    while (plan.index < plan.steps.length) {
        const step = plan.steps[plan.index];
        if (DISTANCE(base, step) >= 1 / FP) {
            base.moving = true;
            return { ...directStep(base, step.x, step.y, CONFIG.villageSpeed, dtMs, 1 / FP), turnTo: step.heading };
        }
        if (Math.abs(VillageFrame.headingDelta(VillageFrame.heading(base), step.heading)) > 1e-5)
            return { x: base.x, y: base.y, turnTo: step.heading };
        plan.index++;
    }
    base.turnRecovery = { used: plan.used };
    return null;
}

function canMarch(state, rt, remaining) {
    if (!rulesOf(state).expedition || remaining <= MARCH.approach) return false;
    const { base } = state;
    if (state.villages.some(v => hostile(base, v.base) &&
        VillageHull.distance(v.base, base) <= base.radius + MARCH.deployment)) return false;
    queryHostileUnits(rt, base, base.x, base.y, base.radius + MARCH.deployment);
    for (const i of rt.nearby) {
        const unit = state.units[i];
        if (unit.type !== 'worker' && hostile(base, unit) && VillageHull.distance(base, unit) <= MARCH.deployment)
            return false;
    }
    return true;
}

function baseGoal(state, rt, dtMs) {
    const base = state.base;
    const attacking = state.order.type === 'attack';
    const wasMoving = base.moving;
    base.moving = false;
    if (base.jumpAim?.releaseAtMs && base.jumpAim.releaseAtMs <= state.elapsedMs)
        beginVillageJump(state, base.jumpAim.heldMs, state.elapsedMs - dtMs);
    if (base.jump) return { x: base.x, y: base.y };
    if (base.jumpAim) {
        delete base.overclock;
        const dx = base.jumpAim.x - base.x, dy = base.jumpAim.y - base.y;
        return { x: base.x, y: base.y, turnTo: DMath.hypot(dx, dy) < 1 / FP
            ? VillageFrame.heading(base) : DMath.atan2(dy, dx) };
    }
    if (!base.target || portalFor(state)?.held) return { x: base.x, y: base.y };
    if (attacking && !rt.playerCombat.some((u) => owned(state, u))) {
        setBaseDestination(base);
        return { x: base.x, y: base.y };
    }
    const recovery = turnRecoveryStep(base, dtMs);
    if (recovery) return recovery;
    const remaining = DISTANCE(base, base.target);
    if (remaining < BASE_ARRIVAL_DISTANCE) {
        if (remaining > 1 / FP) base.dir = DMath.atan2(base.target.y - base.y, base.target.x - base.x);
        if ((wasMoving || remaining > 1 / FP) &&
            Math.abs(VillageFrame.headingDelta(VillageFrame.heading(base), base.dir)) > 1e-5)
            return { x: base.x, y: base.y, turnTo: base.dir };
        setBaseDestination(base);
        return { x: base.x, y: base.y };
    }
    let goal = base.target;
    const portal = portalFor(state);
    let nav = portal?.nav.stage === gridStage(base) ? portal.nav :
        villageNavigation(rt, base, base.route?.axis ?? (rulesOf(state).expedition ? 'wide' : routeAxis(base, goal)));
    if (nav.axis === 'wide' && !portal && !base.route &&
        (!nav.terrain.pointClear(base.x, base.y) || !nav.terrain.pointClear(goal.x, goal.y)))
        nav = villageNavigation(rt, base, routeAxis(base, goal));
    const clear = (x, y, tx, ty) => nav.terrain.segmentClear(x, y, tx, ty);
    if (!clear(base.x, base.y, goal.x, goal.y)) {
        if (!base.route || base.route.stage !== gridStage(base) || (base.route.axis ?? 'x') !== nav.axis) {
            base.route = villageRoute(nav, base, goal);
            if (!base.route && !portal && nav.axis !== 'wide') {
                nav = villageNavigation(rt,base,nav.axis === 'x' ? 'y' : 'x');
                base.route = villageRoute(nav,base,goal);
            }
            if (!base.route) {
                if (beginVillageTurnRecovery(state, rt)) return turnRecoveryStep(base, dtMs);
                if (portal) setBaseDestination(base);
                else stopBlockedVillage(state);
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
    const engine = CONFIG.buildings.engine;
    let boost = 0;
    if (hasFacility(state, 'engine')) {
        const turn = Math.abs(VillageFrame.headingDelta(VillageFrame.heading(base), DMath.atan2(goal.y - base.y, goal.x - base.x)));
        const ramp = dtMs / engine.rampMs;
        const previous = Math.round((base.overclock ?? 0) / ramp);
        const steps = turn > Math.PI / 3 ? previous - 4 : previous + 1;
        boost = clamp(steps * ramp, 0, 1);
        if (state.resources.energy < boost * engine.energyPerSecond * dtMs / 1000) boost = 0;
    }
    if (boost) base.overclock = boost;
    else delete base.overclock;
    const speed = CONFIG.villageSpeed * (getCircuitEffect(state)?.speedMultiplier ?? 1) * (1 + boost * (engine.speedMultiplier - 1));
    const march = canMarch(state, rt, remaining);
    const step = directStep(base, goal.x, goal.y, march ? speed * MARCH.speedMultiplier : speed, dtMs, 1 / FP);
    step.march = march;
    return step;
}
function staggered(unit) {
    const impact = unit.impact;
    return !!impact && DMath.hypot(impact.vxFP, impact.vyFP) >= CONFIG.impact.staggerSpeed * FP;
}
function sharesBodyHeight(a, b) {
    const za = a.z ?? 0, zb = b.z ?? 0;
    return za < zb + 2 * b.radius && zb < za + 2 * a.radius;
}
function portalYieldGoal(state, rt, unit, baseDesired) {
    const base = state.base;
    const next = { ...base, ...baseDesired };
    const { halfWidth, halfHeight } = VillageFrame.shape(base);
    const local = VillageFrame.toLocal(base, unit.x, unit.y);
    const clearance = unit.radius + NAVIGATION.smallRadius;
    const x = halfWidth + clearance, y = halfHeight + clearance;
    const currentGap = VillageHull.distance(base, unit);
    const candidates = [
        [-x, -y], [x, -y], [-x, y], [x, y],
        [-x, local.y], [x, local.y],
        [local.x, -y], [local.x, y],
    ].map(([dx,dy]) => VillageFrame.toWorld(base,dx,dy));
    const clear = (ax, ay, bx, by) => rt.field.segmentClear(ax, ay, bx, by, unit.radius, null, true, 0);
    let best = null, distance = Infinity;
    for (const point of candidates) {
        if (VillageHull.distance(next, point) < unit.radius ||
            !clear(unit.x, unit.y, point.x, point.y) ||
            VillageHull.segmentDistance(base, unit.x, unit.y, point.x, point.y) < Math.min(currentGap, unit.radius) - 1 / FP)
            continue;
        const d = DISTANCE(unit, point);
        if (d < distance && d > 1 / FP) { best = point; distance = d; }
    }
    return best;
}
function desiredUnitMotion(state, rt, unit, baseDesired, dtMs) {
    const def = CONFIG.units[unit.type];
    // Local hit stop suspends this unit's own action, never the world or passive contacts.
    if (unit.hitStopMs > 0 || UnitImpactModel.isAirborne(unit)) return unit;
    if (unit.exposedMs) {
        unit.action = 'idle';
        return unit;
    }
    if (unit.bossAction) {
        unit.action = 'attack';
        return unit;
    }
    if (unit.special || staggered(unit)) {
        unit.action = unit.special?.phase === 'warning' || unit.special?.phase === 'charge' ? 'attack' : 'idle';
        return unit;
    }
    const villageWorker = unit.type === 'worker' && unit.villageId != null;
    const goal = villageWorker ? workerGoal(state, rt, unit) : combatGoal(state, rt, unit);
    const assault = unit.villageId == null ? unit.targetId != null : state.order.type === 'attack';
    let speed = unit.boss ? GIANTS[unit.giant].speed : assault ? (def.assaultSpeed ?? def.speed) : def.speed;
    if (unit.villageId != null && state.base.overclock && goal?.followBase && DISTANCE(unit, goal) > FOLLOW.hullClearance)
        speed *= 1 + state.base.overclock * (CONFIG.buildings.engine.speedMultiplier - 1);
    if (goal?.followBase && baseDesired.march) speed *= MARCH.speedMultiplier;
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


function villageMomentum(base, desired, dtMs, nowMs) {
    const passive = base.recoil;
    if (!base.jump && !passive) return desired;
    const motion = base.jump ?? passive;
    const seconds = base.jump
        ? VillageJump.horizontalSeconds(base.jump, nowMs - dtMs, nowMs, dtMs)
        : dtMs / 1000;
    return {
        x: (base.jump ? base.x : desired.x) + motion.vx * seconds,
        y: (base.jump ? base.y : desired.y) + motion.vy * seconds,
        turnTo: desired.turnTo,
    };
}

function exchangeVillageMomentum(a, b, na, nb, dtMs, contact) {
    // No new impact when steering keeps two hulls pressed together.
    if (!a.recoil && !b.recoil && orbitGap(a, b, 0.1) <= 0.1) return;
    const x = contact?.x ?? a.x - b.x;
    const y = contact?.y ?? a.y - b.y;
    const length = DMath.hypot(x, y);
    if (length < (contact ? 1e-9 : 1 / FP)) return;
    const nx = x / length, ny = y / length;
    const avx = (na.x - a.x) * 1000 / dtMs, avy = (na.y - a.y) * 1000 / dtMs;
    const bvx = (nb.x - b.x) * 1000 / dtMs, bvy = (nb.y - b.y) * 1000 / dtMs;
    const closing = (bvx - avx) * nx + (bvy - avy) * ny;
    if (closing <= 0) return;
    const ma = a.cols * a.rows, mb = b.cols * b.rows;
    const impulse = collisionImpulse(ma, closing, mb, (1 + VILLAGE_JUMP.restitution) / (1 + CONFIG.impact.restitution));
    for (const [base, sign, mass] of [[a, 1, ma], [b, -1, mb]]) {
        const vx = base.recoil?.vx ?? 0, vy = base.recoil?.vy ?? 0;
        const speed = sign * impulse / mass;
        const motion = (base.recoil ??= {});
        motion.vx = Math.round((vx + nx * speed) * FP) / FP;
        motion.vy = Math.round((vy + ny * speed) * FP) / FP;
    }
    return impulse;
}

function decayVillageMomentum(base, dtMs) {
    if (!base.recoil) return;
    const k = DMath.pow(2, -dtMs / VILLAGE_JUMP.momentumHalfLifeMs);
    base.recoil.vx *= k;
    base.recoil.vy *= k;
    if (DMath.hypot(base.recoil.vx, base.recoil.vy) < 1) delete base.recoil;
}

function airVillageBody(base, next, dtMs, nowMs, contactMs) {
    const { jump } = base;
    const vertical = jump ? VillageJump.verticalAt(jump, contactMs) : { z: 0, vz: 0 };
    const inverseMass = 1 / (base.cols * base.rows);
    return {
        base, jump, inverseMass,
        supported: jump?.vertical?.supported && jump.vertical.atMs === nowMs - dtMs,
        z: vertical.z, vz: vertical.vz,
        vx: (next.x - base.x) * 1000 / dtMs, vy: (next.y - base.y) * 1000 / dtMs,
        displacement: jump ? VillageJump.horizontalSeconds(jump, nowMs - dtMs, nowMs, dtMs) * 1000 / dtMs : 1,
    };
}

function airContactImpulse(a, b, n, ms, dtMs) {
    const vx = a.vx - b.vx, vy = a.vy - b.vy, vz = a.vz - b.vz;
    const closing = -(vx * n.x + vy * n.y + vz * n.z);
    const upper = n.z > 0.7 && !b.jump ? a : n.z < -0.7 && !a.jump ? b : null;
    const resting = Boolean(upper?.jump && (upper.supported || Math.abs(closing) < 8));
    if (closing <= 0 && !resting) return null;
    const inverseXY = a.inverseMass + b.inverseMass;
    const inverseZ = (a.jump ? a.inverseMass : 0) + (b.jump ? b.inverseMass : 0);
    const up = Math.abs(n.z);
    const inverseNormal = (1 - up * up) * inverseXY + up * up * inverseZ;
    const restitution = VILLAGE_JUMP.restitution * (1 - up) + 0.22 * up;
    const push = (resting ? ActorMotion.gravity * (upper.supported ? dtMs : ms) / 1000 * Math.abs(n.z) : (1 + restitution) * closing) /
        inverseNormal;
    // On the lid, sliding friction transfers lateral momentum in both bodies.
    // Its impulse cannot exceed the available normal force.
    const tx = vx + closing * n.x, ty = vy + closing * n.y, tz = vz + closing * n.z;
    const slip = DMath.hypot(tx, ty, tz);
    const inverseTangent = slip ? ((tx * tx + ty * ty) * inverseXY + tz * tz * inverseZ) / (slip * slip) : 0;
    const friction = inverseTangent ? Math.min(push * (resting ? 0.006 : 0.22) * up, slip / inverseTangent) / slip : 0;
    return { x: n.x * push - tx * friction, y: n.y * push - ty * friction, z: n.z * push - tz * friction, resting };
}

function applyAirContact(body, impulse, sign, n, nowMs, contactMs, anchor, againstGround) {
    const { base, jump, inverseMass, displacement } = body;
    const ratio = sign * inverseMass;
    if (displacement > 0 && (jump || DMath.hypot(impulse.x, impulse.y) > 1e-6)) {
        const motion = jump ?? (base.recoil ??= {});
        motion.vx = Math.round((body.vx + impulse.x * ratio) * FP / displacement) / FP;
        motion.vy = Math.round((body.vy + impulse.y * ratio) * FP / displacement) / FP;
        if (jump) jump.bounced = true;
    }
    if (!jump || Math.abs(n.z) < 1e-6 || anchor.has(base)) return;
    const dt = nowMs - contactMs;
    const vz0 = body.vz + impulse.z * ratio;
    const z = Math.max(0, ActorMotion.vertical(body.z, vz0, dt));
    const vz = vz0 - ActorMotion.gravity * dt / 1000;
    // If a small hop comes back to the supporting deck within this tick,
    // leave it on the surface; the next fixed step handles gravity and sliding.
    const supported = againstGround && sign * n.z > 0 && (impulse.resting || z < body.z);
    anchor.set(base, { atMs: nowMs, z: supported ? body.z + n.depth * Math.abs(n.z) : z, vz: supported ? 0 : vz, supported });
}

function airContactRemainder(rt, body, pose, impulse, sign, ms) {
    const ratio = sign * body.inverseMass;
    const x = pose.x + (body.vx + impulse.x * ratio) * ms / 1000;
    const y = pose.y + (body.vy + impulse.y * ratio) * ms / 1000;
    const out = { ...pose };
    villageNavigation(rt, body.base).terrain.advancePose({ ...body.base, ...pose }, { ...pose, x, y }, out);
    return out;
}

function solveAirVillageContact(bases, motions, rt, i, j, nowMs, dtMs, anchor) {
    const a = bases[i].base, b = bases[j].base;
    const na = motions[i], nb = motions[j];
    if (VillageHull.motionClear(a, na, b, nb) && !VillageHull.separation(a, b) &&
        !VillageHull.separation({ ...a, ...na }, { ...b, ...nb })) return;
    const start = nowMs - dtMs;
    const contact = VillageCollision.firstContact(a, na, b, nb, start, dtMs);
    if (!contact) return;
    const { t, normal } = contact;
    const atMs = start + t * dtMs;
    const pa = airVillageBody(a, na, dtMs, nowMs, atMs);
    const pb = airVillageBody(b, nb, dtMs, nowMs, atMs);
    const impulse = airContactImpulse(pa, pb, normal, nowMs - atMs, dtMs);
    if (!impulse) return;
    if (!impulse.resting && t > 0)
        rt.hullHits.push({ a, b, impulse: DMath.hypot(DMath.hypot(impulse.x, impulse.y), impulse.z) });
    applyAirContact(pa, impulse, 1, normal, nowMs, atMs, anchor, !b.jump);
    applyAirContact(pb, impulse, -1, normal, nowMs, atMs, anchor, !a.jump);
    motions[i] = airContactRemainder(rt, pa, VillageFrame.interpolate(a, na, t), impulse, 1, nowMs - atMs);
    motions[j] = airContactRemainder(rt, pb, VillageFrame.interpolate(b, nb, t), impulse, -1, nowMs - atMs);
}

function separateVillagePositions(bases, motions, rt, dtMs, nowMs) {
    rt.hullHits ??= [];
    rt.hullHits.length = 0;
    const anchor = new Map();
    for (let i=0;i<bases.length;i++) for(let j=i+1;j<bases.length;j++){
        const a=bases[i].base,b=bases[j].base;
        if (a.jump || b.jump) {
            solveAirVillageContact(bases, motions, rt, i, j, nowMs, dtMs, anchor);
            continue;
        }
        const existing=VillageHull.separation(a,b);
        if(existing){
            // Expansion or old saves can begin in contact. Let a separating move
            // finish normally; only correct the actual remaining penetration.
            const overlap=VillageHull.separation({...a,...motions[i]},{...b,...motions[j]});
            if(!overlap)continue;
            exchangeVillageMomentum(a,b,motions[i],motions[j],dtMs,overlap);
            const first=VillageFrame.travelDistance(a,motions[i])>0?i:j;
            for(const k of [first,first===i?j:i]){
                const sign=k===i?1:-1,base=bases[k].base;
                const at=motions[k], next={...at,x:at.x+sign*overlap.x,y:at.y+sign*overlap.y};
                if(villageNavigation(rt,base).terrain.poseClear({...base,...next})){motions[k]=next;break;}
            }
            continue;
        }
        if(VillageHull.motionClear(a,motions[i],b,motions[j]))continue;
        const na=motions[i],nb=motions[j];
        let low=0,high=1;
        for(let k=0;k<10;k++){
            const mid=(low+high)/2;
            if(VillageHull.motionClear(a,VillageFrame.interpolate(a,na,mid),b,VillageFrame.interpolate(b,nb,mid)))low=mid;
            else high=mid;
        }
        const ca=VillageFrame.interpolate(a,na,high), cb=VillageFrame.interpolate(b,nb,high);
        const impulse = exchangeVillageMomentum(a,b,na,nb,dtMs,VillageHull.separation({...a,...ca},{...b,...cb}));
        if (impulse && orbitGap(a, b, 0.1) > 0.1) rt.hullHits.push({ a, b, impulse });
        motions[i]=VillageFrame.interpolate(a,na,low);
        motions[j]=VillageFrame.interpolate(b,nb,low);
    }
    for (const [base, vertical] of anchor) base.jump.vertical = vertical;
}
function unitHullContact(rt, base, next, unit, endpoint, bodies, index) {
    VillageHull.unitMotion(base, next, unit, endpoint, unit.radius, rt.motion);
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
function clearsVillageHeight(hull, unit) {
    const z = unit.z ?? 0;
    return hull.liftMin > z + 2 * unit.radius ||
        z > hull.liftMax + VillageJump.deckHeight(hull.base);
}

function limitVillagePush(state, bases, motions, rt, bodies, active) {
    for (const v of bases) portalFor(v)?.yielding.clear();
    for (let j = 0; j < bases.length; j++) {
        const portal = portalFor(bases[j]);
        const base = bases[j].base;
        let next = motions[j];
        const travel = VillageFrame.travelDistance(base, next);
        if (travel < 1 / FP) continue;
        for (let i = 0; i < active.length; i++) {
            const unit = active[i],
                endpoint = { x: bodies.x[i] / FP, y: bodies.y[i] / FP };
            if (clearsVillageHeight(rt.movementHulls[j], unit)) continue;
            const reach = unit.radius + DISTANCE(unit, endpoint) + travel;
            if (VillageHull.distance(base, unit) > reach || rt.field.pointClear(unit.x, unit.y, reach))
                continue;
            // Existing contact overlap must not freeze a deck that is moving away.
            // A valid starting contact still cannot become a new overlap.
            const minimumGap = Math.min(unit.radius, VillageHull.distance(base, unit)) - 1 / FP;
            const fits = (position) => {
                const contact = unitHullContact(rt, base, position, unit, endpoint);
                return VillageHull.distance({ ...base, ...position }, contact) >= minimumGap;
            };
            if (fits(next)) continue;
            if (portal && unit.villageId === bases[j].id) portal.yielding.add(unit.id);
            // The map stops the unit sliding outward. Clip the hull's translation to the
            // last reachable contact, using the same sweep as the final unit placement.
            let low = 0,
                high = 1;
            const at = (fraction) => VillageFrame.interpolate(base,next,fraction);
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
        if (rt.movementHulls[j].liftMin > (unit.z ?? 0) + 2 * unit.radius) continue;
        const next = motions[j];
        const reach = DISTANCE(unit, end) + unit.radius + VillageFrame.travelDistance(base, next);
        if (VillageHull.distance(base, unit) > reach) continue;
        VillageHull.unitMotion(base, next, unit, end, unit.radius, rt.motion);
        const { x, y, nx, ny } = rt.motion;
        if (DMath.hypot(x - end.x, y - end.y) < 1 / FP) continue;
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

function keepRamContact(rt, source, target, x, y, nx, ny, impulse, closing) {
    source.special.hitIds.push(target.id);
    rt.ramContacts.push({ source, target, x, y, nx, ny, impulse, closing });
}

function chargeContactGain(bodies, index, nx, ny, impulse) {
    const vx = bodies.vx[index], vy = bodies.vy[index];
    const along = vx * nx + vy * ny;
    const sideways = vx * ny - vy * nx;
    const cap = CONFIG.impact.launch.maxSpeed;
    // Bound the receiving velocity before the solver spends the remainder of the tick.
    const room = Math.sqrt(Math.max(0, cap * cap - sideways * sideways)) - along;
    const available = Math.max(0, room - 1 / FP) * bodies.mass[index];
    const gain = CONFIG.impact.launch.ramGain;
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
        if (VillageHull.segmentDistance(base, ax, ay, bx, by) <= 0) return false;
    }
    const restitution = CONFIG.impact.restitution;
    const expected = (1 + restitution) * closing / (1 / bodies.mass[i] + 1 / bodies.mass[j]);
    const gainA = hitA ? chargeContactGain(bodies, i, nx, ny, expected) : 1;
    const gainB = hitB ? chargeContactGain(bodies, j, -nx, -ny, expected) : 1;
    const impulse = rt.solver.exchange(ev, restitution, gainA, gainB);
    if (hitA && impulse * gainA > 0) rt.ramLift.add(i);
    if (hitB && impulse * gainB > 0) rt.ramLift.add(j);
    if (hitA) keepRamContact(rt, b, a, ax - nx * a.radius, ay - ny * a.radius, nx, ny, impulse * gainA);
    if (hitB) keepRamContact(rt, a, b, bx + nx * b.radius, by + ny * b.radius, -nx, -ny, impulse * gainB);
    return true;
}

function finishRamHullContact(rt, unit, index, endpoint) {
    const contact = rt.ramHullContacts[index];
    if (!contact || DMath.hypot(endpoint.x - contact.x, endpoint.y - contact.y) > 2 / FP) return;
    const { base, nx, ny, closing } = contact;
    const bodies = rt.solver.bodies;
    const inward = bodies.ivx[index] * nx + bodies.ivy[index] * ny;
    // Keep the solved tangent velocity and reflect the incoming normal at the hull.
    const rebound = closing * CONFIG.impact.restitution * FP - inward;
    bodies.ivx[index] += Math.round(nx * rebound);
    bodies.ivy[index] += Math.round(ny * rebound);
    if (ramMayHit(unit, base)) {
        keepRamContact(rt, unit, base, endpoint.x - nx * unit.radius, endpoint.y - ny * unit.radius, -nx, -ny, 0, closing);
    }
}

function flushRamContacts(state, rt) {
    for (const { source, target, x, y, nx, ny, impulse, closing } of rt.ramContacts) {
        if (target.hp <= 0) continue;
        const dir = DMath.atan2(ny, nx);
        const delivered = target.isCore
            ? collisionImpulse(impactMass(source), closing, target.cols * target.rows, 1) : impulse;
        if (!(delivered > 0)) continue;
        damage(state, target, impulseDamage(delivered), source, {
            kind: 'charge',
            origin: { x, y },
            ...(target.isCore ? { impulseAngle: dir, transferred: delivered } : { solvedImpulse: delivered }),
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

// Scratch velocities are rebuilt every tick, including on a fresh fork.
function recordVelocity(rt, body, next, dtMs) {
    const v = rt.contactVelocity.get(body) ?? {};
    v.x = (next.x - body.x) * 1000 / dtMs;
    v.y = (next.y - body.y) * 1000 / dtMs;
    rt.contactVelocity.set(body, v);
}

function moveBodies(state, rt, dtMs) {
    rt.contactVelocity ??= new WeakMap();
    prepareFormationLayouts(state, rt);
    const live = rt.live;
    const active = rt.links.length ? live.concat(rt.links) : live;
    if (rt.bossUnits.some(u=>u.bossAction?.hitIds)) {
        const at=state.elapsedMs-dtMs;
        captureBodies(rt,active,at);
        captureBodies(rt,rt.links.map(b=>b.link),at);
        captureBodies(rt,state.villages.map(v=>v.base),at);
    }
    const movers = rt.deadImpacts.length ? active.concat(rt.deadImpacts) : active;
    const captureEndpoints = hasOutput(state);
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
        // Capture before motion, including the first step after restore. This
        // excludes teleporting between boards from the swept orb paths.
        if (base.orbit) {
            rt.orbitStarts ??= new WeakMap();
            let pose = rt.orbitStarts.get(base);
            if (!pose) rt.orbitStarts.set(base, pose = {});
            pose.x = base.x;
            pose.y = base.y;
            pose.heading = VillageFrame.heading(base);
            pose.lift = VillageJump.lift(base, state.elapsedMs - dtMs);
            pose.cols = base.cols;
            pose.rows = base.rows;
            pose.compactGrid = base.compactGrid;
        }
        decayVillageMomentum(base, dtMs);
        const drive = machineDrive(v, rt, machineHooks, baseGoal(v, rt, dtMs), dtMs);
        const desired = villageMomentum(base, drive, dtMs, state.elapsedMs);
        const terrain = villageNavigation(rt, base).terrain;
        const moving = desired.x !== base.x || desired.y !== base.y;
        let motion = { x:base.x,y:base.y,heading:VillageFrame.heading(base) };
        if (moving || desired.turnTo != null) {
            // Airborne momentum translates the hull; only ground steering can rotate it.
            const targetHeading = base.jump ? motion.heading : VillageFrame.turnHeading(motion.heading, desired.turnTo ?? base.dir, dtMs);
            terrain.advancePose(base, { ...desired, heading:targetHeading }, motion);
            if (desired.march) motion.march = true;
        }
        motions.push(motion);
    }
    separateVillagePositions(bases, motions, rt, dtMs, state.elapsedMs);
    for (const [i, village] of bases.entries()) {
        const base = village.base;
        if (!base.moving || !base.overclock || DISTANCE(base, motions[i]) <= 1 / FP) {
            delete base.overclock;
            continue;
        }
        const energy = base.overclock * CONFIG.buildings.engine.energyPerSecond * dtMs / 1000;
        spend(village, { parts: 0, energy }, 'engine');
    }
    rt.movementHulls = bases.map(({ base }) => ({
        base, ...VillageFrame.bounds(base),
        liftMin: Math.min(VillageJump.lift(base, state.elapsedMs - dtMs), VillageJump.lift(base, state.elapsedMs)),
        liftMax: Math.max(VillageJump.lift(base, state.elapsedMs - dtMs), VillageJump.lift(base, state.elapsedMs)),
    }));
    rt.setBodyGroups(rt.articulated.length);
    const bodies = rt.solver.begin(movers.length, dtMs / 1000);
    const decay = DMath.pow(0.5, dtMs / CONFIG.impact.halfLifeMs);
    const airDecay = ActorMotion.airFactor(dtMs, CONFIG.impact.launch.airDrag);
    const hasImpulse = rt.links.length || live.some((unit) => unit.impact);
    for (let i = 0; i < movers.length; i++) {
        const unit = movers[i];
        const dead = i >= active.length;
        if (unit.ownerUnit) prepareLink(unit,dtMs/1000,CONFIG.impact.launch.gravity,FP);
        const inFlight = UnitImpactModel.isAirborne(unit);
        if (inFlight && !unit.ownerUnit) {
            const { z, impact } = unit;
            const vzFP = impact.vzFP;
            if (captureEndpoints && awaitingFuseBurst(unit)) rt.fuseFlightStarts.set(unit.id, { ...unit, impact: { ...impact } });
            if (unitImpact.body(unit).advanceHeight(dtMs)) {
                rt.landedThisTick.add(unit.id);
                delete unit.deployment;
                if (captureEndpoints && dead) rt.landings.set(unit.id, { ...unit, z, impact: { ...impact, vzFP } });
            }
        }
        let desired = unit;
        if (!dead && !inFlight && !unit.ownerUnit) {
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
        bodies.key[i] = unit.ownerUnit ? -i-1 : unit.id;
        // A voluntary takeoff keeps the ordinary faction contact policy. Ally recruits
        // share a muzzle, while terrain and hostile bodies remain physically solid.
        bodies.group[i] = !dead && (unit.ownerUnit || unit.chain)
            ? rt.bodyGroups.get(unit.ownerUnit ?? unit)
            : impact && !unit.deployment && !rt.ramDrivers[i] ? rt.impulseGroup : unit.factionId;
        bodies.softCap[i] = 100;
        // The existing spatial/contact solver handles both hostile contacts and friendly impulse transfers.
        // Do not turn peaceful formation movement into solid-body combat.
        const pairs = hasImpulse || rt.multipleFactions ? PAIRS : 0;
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
    limitVillagePush(state, bases, motions, rt, bodies, active);
    const hullTravel = bases.map(({ base }, i) => VillageFrame.travelDistance(base, motions[i]));
    for (let i = 0; i < movers.length; i++) {
        const unit = movers[i];
        let endpoint = { x: bodies.x[i] / FP, y: bodies.y[i] / FP };
        let reach = unit.radius + DISTANCE(unit, endpoint);
        for (let j = 0; j < bases.length; j++) {
            const base = bases[j].base;
            const next = motions[j];
            const hull = rt.movementHulls[j];
            const { halfWidth, halfHeight } = hull;
            if (clearsVillageHeight(hull, unit)) continue;
            const bound = reach + hullTravel[j];
            if (
                Math.abs(unit.x - base.x) > halfWidth + bound ||
                Math.abs(unit.y - base.y) > halfHeight + bound ||
                VillageHull.distance(base, unit) > bound
            ) continue;
            const free = endpoint;
            endpoint = unitHullContact(rt, base, next, unit, free, bodies, i);
            if ((unit.chain || unit.ownerUnit) && endpoint !== free && hullTravel[j] > 0) {
                // A moving deck transfers its swept displacement to this
                // section. The positional cleanup below adds no second kick.
                const nx=endpoint.x-free.x, ny=endpoint.y-free.y;
                const len=DMath.hypot(nx,ny);
                const drive=((next.x-base.x)*nx+(next.y-base.y)*ny)/(len||1);
                if (len>1/FP && drive>0) {
                    const gain=Math.min(drive,len)*1000*FP/(len*dtMs);
                    bodies.ivx[i]+=Math.round(nx*gain);
                    bodies.ivy[i]+=Math.round(ny*gain);
                    bodies.flags[i]|=DYNAMIC;
                }
            }
            reach = unit.radius + DISTANCE(unit, endpoint);
        }
        const x = Math.round(endpoint.x * FP) / FP;
        const y = Math.round(endpoint.y * FP) / FP;
        if (i < live.length && (x !== unit.x || y !== unit.y)) rt.spatial.move(rt.liveIndices[i], x, y);
        recordVelocity(rt, unit, endpoint, dtMs);
        unit.x = x;
        unit.y = y;
        if (unit.ownerUnit) {
            finishLink(unit,bodies,i,dtMs,FP);
            continue;
        }
        if (rt.ramDrivers[i]) finishRamHullContact(rt, unit, i, endpoint);
        if (bodies.flags[i] & DYNAMIC) {
            const lifted = rt.ramLift.has(i);
            const cap = lifted ? CONFIG.impact.launch.maxSpeed
                : unit.special?.phase === 'charge' ? chargeSpeed() : CONFIG.impact.maxSpeed;
            const friction = lifted ? airDecay : rt.ramDrivers[i] ? 1 : decay;
            unitImpact.body(unit).storeSolvedVelocity(bodies, i, friction, airDecay, cap);
        }
    }
    const finalHulls = rt.articulated.length ? bases.map(({base},i)=>({...base,...motions[i]})) : null;
    for (const head of rt.articulated) {
        coupleChain(head,chainSpec(head),dtMs/1000,(part,goal)=>{
            rt.surface.advance(part.x,part.y,goal.x,goal.y,part.radius,null,false,rt.motion);
            let dst={x:rt.motion.x,y:rt.motion.y};
            for (let j=0;j<bases.length;j++) {
                if (clearsVillageHeight(rt.movementHulls[j],part)) continue;
                const at=finalHulls[j];
                if (VillageHull.distance(at,part)>part.radius+DISTANCE(part,dst)) continue;
                dst=unitHullContact(rt,at,at,part,dst);
            }
            const v=rt.contactVelocity.get(part);
            v.x+=(dst.x-part.x)*1000/dtMs;
            v.y+=(dst.y-part.y)*1000/dtMs;
            return dst;
        },(x,y)=>{
            const mass=impactMass(head);
            unitImpact.body(head).applyImpulse({x:x*mass,y:y*mass});
        });
        rt.spatial.move(rt.bodyIndices.get(head),head.x,head.y);
    }
    for (let i = 0; i < bases.length; i++) {
        const v=bases[i],base=v.base,next=motions[i];
        const travel=VillageFrame.travelDistance(base,next);
        if(base.target && !base.jumpAim && !base.jump && travel < 1/FP){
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
                    else if (!beginVillageTurnRecovery(v, rt)) stopBlockedVillage(v);
                }
                base.turnBlockedMs=0;
            }
        } else base.turnBlockedMs=0;
        recordVelocity(rt, base, next, dtMs);
        base.moving=travel>1/FP;
        base.x=next.x;
        base.y=next.y;
        base.heading=next.heading??VillageFrame.heading(base);
        if (base.jump) landVillageJump(state, rt, base, state.elapsedMs);
    }
    // The solver already applied both reactions. Attribute equal damage once
    // to hostile hulls, skipping sustained support and overlap correction.
    for (const { a, b, impulse } of rt.hullHits) {
        if (!hostile(a, b) || a.hp <= 0 || b.hp <= 0) continue;
        const hit = { kind: 'charge', solvedImpulse: impulse };
        damage(state, a, impulseDamage(impulse), b, hit);
        damage(state, b, impulseDamage(impulse), a, hit);
    }
    flushRamContacts(state, rt);
}
function damage(state, target, amount, source, contact = null) {
    if (!target || target.hp <= 0) return;
    const coreHit = target.isCore && rulesOf(state).villageEscort && CampaignBoards.playerIds(state).includes(target.villageId);
    if (target.isCore && target.rebuildUntilMs > state.elapsedMs) return;
    if ((target.ownerUnit ?? target).boss && (target.ownerUnit ?? target).exposedMs > 0 && source && hostile(source, target)) amount *= 2;
    const incoming = amount;
    const hitOrigin = contact?.origin ?? source;
    if (
        target.type === 'shield' &&
        source &&
        DMath.cos(DMath.atan2(hitOrigin.y - target.y, hitOrigin.x - target.x) - target.dir) > 0
    ) {
        amount *= 0.5;
        effect(state, 'shield-block', target.x, target.y, {
            side: target.side,
            dir: target.dir,
            durationMs: 200,
            radius: target.radius,
        });
    }
    const actual = Math.min(target.hp, amount);
    if (actual > 0) battleReports.strike(state, target, source, actual, incoming - amount, contact?.turret);
    if (actual > 0) recordCombatAlert(state, target, source);
    const impactStrength = actual > 0 ? applyStrikeImpact(target, amount, source, contact) : 0;
    const owner = target.ownerUnit ?? target;
    owner.hp -= actual;
    noteDamage(state, owner, source, contact, actual);
    owner.lastHitFaction = source?.factionId ?? source?.side ?? 0;
    if (owner.hp <= 0 && owner.special?.kind !== 'fuse') {
        delete owner.special;
        if (!owner.boss && CONFIG.units[target.type]?.special?.kind === 'fuse') owner.fuseQueued = true;
    }
    if (target === state.base) state.base.hitMs = 150;
    else owner.hitMs = 120;
    const hitX = source?.originX ?? source?.x;
    const hitY = source?.originY ?? source?.y;
    const heavyHit = ['charge', 'burst', 'area', 'pierce'].includes(contact?.kind);
    effect(state, 'hit', target.x, target.y, {
        ...(coreHit && Number.isFinite(hitX) && Number.isFinite(hitY) && {
            dir: DMath.atan2(hitY - target.y, hitX - target.x),
        }),
        z: target.z ?? 0,
        side: source?.side || 0,
        value: Math.round(actual),
        heavyHit,
        targetCoreId: target.isCore ? target.villageId : null,
        impactStrength,
        radius: target.radius || 15,
        durationMs: heavyHit ? COMBAT_LABELS.heavy : COMBAT_LABELS.hit,
    });
    if (periodDue(worldOf(state), TIMING.hitSoundIntervalMs)) event(state, 'hit', '', { x: target.x, y: target.y });
}

function launchProjectile(state, source, target, amount, profile, details = {}) {
    const world=worldOf(state);
    const owner=world.multiplayer?state.villages.find(v=>v.factionId===(source.factionId??source.side??0)&&playerOwned(v)):null;
    state.projectiles.push({
        id: nextId(state),
        ...entityRegion(world,owner,{boardId:CampaignBoards.processingBoard(state),x:source.x,y:source.y}),
        ...(CampaignBoards.isOpen(state) && { boardId: CampaignBoards.processingBoard(state) }),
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
        ...(details.targetId !== null && (target.ownerUnit || target.chain) && {targetLink:target.linkIndex ?? 0}),
    });
    battleReports.shooter(world, source, state.projectiles.at(-1));
}

function fire(state, unit, target) {
    const def = CONFIG.units[unit.type];
    const attackDamage = def.damage * unitDamageMultiplier(unit);
    unit.attackMs = 180;
    unit.dir = DMath.atan2(target.y - unit.y, target.x - unit.x);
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
                chainJumps: COIL.chainJumps,
            },
            { side: unit.side, factionId: unit.factionId, sourceId: unit.id },
        );
    } else if (def.range > 50) launchProjectile(state, unit, target, attackDamage, PROJECTILE);
    else damage(state, target, attackDamage, unit, { kind: 'melee', recoil: true });
}

// Spatial buckets store one entry per unit. A tail can be inside a weapon's
// reach with the head entirely outside the query. Enumerate these bodies
// separately; one strike or volley can still credit only one unit per ID.
function visitWeaponBodies(state, rt, visit, origin, accepts) {
    for (const index of rt.nearby) {
        const unit = state.units[index];
        if (!unit.chain) visit(unit);
    }
    for (const head of rt.articulated) {
        if (head.hp <= 0) continue;
        // A shape that overlaps several links strikes the nearest valid one.
        // A ranking query instead needs to compare all bodies individually.
        let nearest, contact, best = Infinity;
        for (const part of contactBodies(head)) {
            if (!accepts) {
                visit(part);
                continue;
            }
            const gap = DISTANCE(origin, part) - part.radius;
            const hit = gap < best && accepts(part);
            if (hit) {
                contact = hit;
                nearest = part;
                best = gap;
            }
        }
        if (nearest) visit(nearest, contact);
    }
}

function trackedShotTarget(rt, shot) {
    const unit = rt.idMap.get(shot.targetId);
    return unit?.chain && shot.targetLink != null ? contactBodies(unit)[shot.targetLink] : unit;
}

// Use the same visibility, terrain and hostility tests for ordinary fire and
// delayed effects. Only the ranking policy differs between the four sockets.
function turretEnemy(state, rt, origin, range, minRange = 0, visited = null, attacker = state, mode, splash = 0, accept = null) {
    queryHostileUnits(rt, attacker, origin.x, origin.y, range);
    let picked = null, bestRank = Infinity, bestDistance = Infinity;
    const cluster = splash > 0 ? [] : null;
    function consider(enemy) {
        if (!hostile(attacker, enemy) || enemy.hp <= 0 || visited?.some(other => other.id === enemy.id)) return;
        const distance = enemy.isCore ? VillageHull.distance(enemy, origin) : DISTANCE(origin, enemy);
        if (distance < minRange || distance > range || (accept && !accept(enemy))) return;
        let rank = mode === 'diode' ? enemy.hp : 0;
        if (cluster && !enemy.isCore) {
            // Evaluate density only on a ready volley. Do not overwrite rt.nearby
            // while enumerating the broad-phase candidates.
            rt.spatial.queryCircle(enemy.x, enemy.y, splash, cluster, -1);
            for (const index of cluster) {
                const member = state.units[index];
                if (!member.chain && member.hp > 0 && hostile(attacker, member) &&
                    DISTANCE(enemy, member) <= splash) rank--;
            }
            for (const head of rt.articulated) {
                if (head.hp > 0 && hostile(attacker, head) &&
                    contactBodies(head).some(part => DISTANCE(enemy, part) <= splash)) rank--;
            }
        }
        if (rank > bestRank || (rank === bestRank &&
            (distance > bestDistance || (distance === bestDistance && enemy.id >= picked.id)))) return;
        if (!canStrike(rt, origin, enemy, range)) return;
        picked = enemy;
        bestRank = rank;
        bestDistance = distance;
    }
    visitWeaponBodies(state, rt, consider);
    for (const village of state.villages) consider(village.base);
    return picked;
}

function chainTurretShot(state, rt, origin, first, weapon, details) {
    const visited = [];
    let source = origin;
    let target = first;
    let hit = weapon.damage;
    let enemiesHit = 0;
    for (let hop = 0; target && hop <= weapon.chainJumps; hop++) {
        if (!target.isCore) enemiesHit++;
        damage(state, target, hit, origin, { kind: 'electric', origin: source, turret: details.turret });
        if (!target.isCore && target.hp > 0) (target.ownerUnit ?? target).slowRemaining = TIME.start(weapon.slowMs);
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
    if (details.turret === 'coilTurret') checkVolley(state, 'electricHall', enemiesHit);
    const report = battleReports.forFaction(state, origin.factionId ?? origin.side);
    report?.chain(visited.length);
}

function fireSwarm(state, rt, building, origin, first, weapon, details) {
    const reserved = [];
    let salvoId = null;
    for (let slot = 0; slot < weapon.count; slot++) {
        // Spread the group evenly; start another pass only after all live
        // candidates have received one sprite.
        let target = slot > 0 ? turretEnemy(state, rt, origin, weapon.range, 0, reserved) : null;
        if (!target) {
            reserved.length = 0;
            target = first;
        }
        reserved.push(target);
        recordCombatAlert(state, target, origin);
        const start = swarmCell(state.base, building, slot);
        const aim = target.isCore ? VillageHull.exterior(target, start) : target;
        const delayMs = slot * weapon.staggerMs;
        launchProjectile(state, { ...origin, ...start }, target, weapon.damage, {
            speed: weapon.speed,
            radius: TURRET_PROJECTILE.radius,
            durationMs: weapon.flightMs + delayMs,
        }, {
            ...details, slot, delayMs, z: 0, tx: aim.x, ty: aim.y,
            startDistance: DISTANCE(start, aim),
        });
        const shot = state.projectiles.at(-1);
        salvoId ??= shot.id;
        shot.salvoId = salvoId;
    }
}

function swarmCell(base, building, slot) {
    const offset = building.cells?.[slot];
    return getBuildingPosition(base, {
        col: building.col + (offset?.col ?? 0), row: building.row + (offset?.row ?? 0), w: 1, h: 1,
    });
}

function fireTurret(state, rt, building, origin, target, weapon) {
    const details = {
        buildingId: building.id,
        turret: building.type,
        side: origin.side,
        factionId: origin.factionId,
        launchDeck: launchDeckPose(state),
    };
    if (weapon.kind === 'swarm') {
        fireSwarm(state, rt, building, origin, target, weapon, details);
        return;
    }
    recordCombatAlert(state, target, origin);
    const aim = target.isCore ? VillageHull.exterior(target, origin) : target;
    effect(state, 'turret-fire', origin.x, origin.y, {
        ...details, tx: aim.x, ty: aim.y,
        ageMs: weapon.chainJumps ? 0 : TIME.stepMs, durationMs: 170,
    });
    if (weapon.chainJumps) {
        chainTurretShot(state, rt, origin, target, weapon, details);
        return;
    }
    // The lob has a visible, fixed landing marker. Its original occupant can
    // leave, and a different actor entering the marker takes the impact instead.
    const lob = weapon.kind === 'lob';
    const speed = lob ? 0 : TURRET_PROJECTILE.diodeSpeed;
    launchProjectile(state, origin, target, weapon.damage, {
        speed,
        radius: TURRET_PROJECTILE.radius,
        durationMs: lob ? weapon.flightMs :
            Math.ceil((weapon.range / speed) * 1000) + TURRET_PROJECTILE.flightSlackMs,
    }, {
        ...details, tx: aim.x, ty: aim.y, startDistance: DISTANCE(origin, aim),
        ...(lob && { targetId: null, z: 0 }),
    });
}

// A mount change or board transition replaces contact indexes, not the motor.
function refreshOrbitSlots(state) {
    const orbit = state.base.orbit;
    if (!orbit) return;
    const mounts = state.buildings.filter(b => b.type === 'orbit' && b.progress >= 1).length;
    if (!mounts) {
        delete state.base.orbit;
        return;
    }
    orbit.count = mounts * CONFIG.buildings.orbit.weapon.count;
    orbit.contacts = Array.from({ length: orbit.count }, () => []);
    orbit.powered = Array(mounts).fill(false);
    orbit.activeCount = 0;
    orbit.fast = false;
    orbit.enemyNearby = false;
}

function orbitHeightBand(enemy, nowMs, radius) {
    if (!enemy.isCore) {
        const z = enemy.z ?? 0;
        return [z - radius * 2, z + radius * 2];
    }
    const z = VillageJump.lift(enemy, nowMs) - ORBIT_CLEARANCE_Z;
    return [z - radius, z + VillageJump.deckHeight(enemy) + radius];
}

function orbitThreat(state, rt, weapon) {
    const { base } = state;
    const { halfWidth, halfHeight } = VillageFrame.shape(base);
    const radius = DMath.hypot(halfWidth, halfHeight) + weapon.range + actorRadiusLimit(state);
    queryHostileUnits(rt, state, base.x, base.y, radius);
    let threat = null, nearest = weapon.range;
    const lift = VillageJump.lift(base, state.elapsedMs);
    function consider(enemy) {
        if (enemy.hp <= 0 || !hostile(state, enemy)) return;
        const [low, high] = orbitHeightBand(enemy, state.elapsedMs, weapon.orbRadius);
        if (lift < low || lift > high) return;
        const gap = orbitGap(base, enemy, nearest);
        if (gap > nearest || (gap === nearest && threat && enemy.id > threat.id)) return;
        nearest = gap;
        threat = enemy;
    }
    visitWeaponBodies(state, rt, consider);
    for (const village of state.villages) consider(village.base);
    return threat;
}

function energizeOrbit(state, rt, building, weapon, threat) {
    const gun = building.weapon;
    gun.fireAcc = TIME.advance(gun.fireAcc);
    if (!threat) return false;
    rt.turretTargets.set(building.id, threat.id);
    if (TIME.done(gun.fireAcc)) {
        const cost = { parts: 0, energy: turretEnergy(state, building, weapon) };
        if (!costAvailable(state, cost)) return false;
        spend(state, cost, 'orbit');
        gun.fireAcc = TIME.start(weapon.intervalMs);
    }
    rt.firedTurrets.add(building.id);
    return true;
}

function orbitArcTouches(enemy, fromRing, toRing, phase, advance, from, to, radius, a, b) {
    const steps = Math.max(1, Math.ceil(advance * (to - from) * 36));
    OrbitMotion.sweep(fromRing, toRing, phase, advance, from, a);
    for (let i = 1; i <= steps; i++) {
        OrbitMotion.sweep(fromRing, toRing, phase, advance, from + (to - from) * i / steps, b);
        if (distanceToAttackSegment(enemy, a.x, a.y, b.x, b.y) <= radius) return true;
        [a, b] = [b, a];
    }
    return false;
}

function stepOrbit(state, rt, buildings, powered, threat) {
    const { base } = state;
    const weapon = CONFIG.buildings.orbit.weapon;
    const count = buildings.length * weapon.count;
    const activeCount = powered.filter(Boolean).length;
    const fast = activeCount > 0;
    const previous = base.orbit;
    const start = previous?.phase ?? 0;
    const previousClearance = previous?.clearance ?? weapon.idleClearance;
    const target = fast ? clamp(orbitTargetClearance(base, threat), weapon.orbRadius, weapon.range)
        : weapon.idleClearance;
    const { phase, advance, clearance, speed, radialVelocity } =
        OrbitMotion.advance(base, previous, weapon, fast, target, TIME.stepMs);
    const prior = previous?.count === count ? previous.contacts : null;
    const contacts = Array.from({ length: count }, () => []);
    base.orbit = { phase, clearance, speed, radialVelocity, fast, count, activeCount, powered, contacts, enemyNearby: !!threat };
    if (!threat) return;
    const previousPose = prior && rt.orbitStarts?.get(base);
    const lift = VillageJump.lift(base, state.elapsedMs);
    const previousLift = previousPose?.lift ?? lift;
    const fromBase = previousPose ?? base;
    const fromRing = { x: fromBase.x, y: fromBase.y, radius: OrbitMotion.radius(fromBase, previousClearance) };
    const toRing = { x: base.x, y: base.y, radius: OrbitMotion.radius(base, clearance) };
    const after = orbitGeometry(base, clearance, phase, count, rt.orbitAfter ??= []);
    const sweepStart = {}, sweepEnd = {};
    for (let i = 0; i < count; i++) {
        const device = i % buildings.length;
        const old = prior?.[i];
        if (!powered[device] && !old?.length) continue;
        const b = after[i];
        const radius = weapon.orbRadius;
        const startPhase = start + i / count;
        const reach = DISTANCE(fromRing, toRing) + Math.abs(toRing.radius - fromRing.radius)
            + Math.max(fromRing.radius, toRing.radius) * advance * 2 * Math.PI;
        const source = { ...b, factionId: state.factionId, side: base.side, sourceId: ownerId(state),
            buildingId: buildings[device].id, turret: 'orbit' };
        function touches(enemy) {
            if (enemy.hp <= 0 || !hostile(state, enemy)) return;
            if (!enemy.isCore && (Math.abs(enemy.x - b.x) > reach + radius + enemy.radius ||
                Math.abs(enemy.y - b.y) > reach + radius + enemy.radius)) return;
            const latched = old?.includes(enemy.id);
            if (!powered[device] && !latched) return;
            const [low, high] = orbitHeightBand(enemy, state.elapsedMs, radius);
            const dz = lift - previousLift;
            if (Math.max(lift, previousLift) < low || Math.min(lift, previousLift) > high) return;
            const from = dz === 0 ? 0 : clamp(((dz > 0 ? low : high) - previousLift) / dz, 0, 1);
            const to = dz === 0 ? 1 : clamp(((dz > 0 ? high : low) - previousLift) / dz, 0, 1);
            if (orbitGap(base, enemy, weapon.range) > weapon.range ||
                !orbitArcTouches(enemy, fromRing, toRing, startPhase, advance, from, to, radius, sweepStart, sweepEnd)) return;
            return { low, high, to };
        }
        function touch(enemy, contact = touches(enemy)) {
            if (!contact) return;
            const { low, high, to } = contact;
            // A swept-only contact must not remain latched once it has passed.
            const gap = enemy.isCore ? VillageHull.distance(enemy, b) : DISTANCE(enemy, b) - enemy.radius;
            if (gap <= radius && lift >= low && lift <= high) contacts[i].push(enemy.id);
            if (old?.includes(enemy.id)) return;
            const radial = DMath.atan2(b.y - base.y, b.x - base.x);
            const before = enemy.hp;
            mechanicalHit(state, rt, enemy, source, {
                kind: 'area', origin: base, mass: weapon.mass, speed: DMath.hypot(speed, radialVelocity), lift: 0.65,
                impulseAngle: radial + DMath.atan2(speed, Math.max(0, speed + radialVelocity)),
            });
            if (enemy.hp >= before) return;
            noteOrbit(state, enemy, b);
            effect(state, 'orbit-hit', b.x, b.y, {
                tx: enemy.x, ty: enemy.y, z: ORBIT_CLEARANCE_Z + previousLift + (lift - previousLift) * to,
                side: base.side, durationMs: 300, buildingId: buildings[device].id,
            });
        }
        queryHostileUnits(rt, state, b.x, b.y, radius + actorRadiusLimit(state) + reach);
        visitWeaponBodies(state, rt, touch, b, touches);
        for (const village of state.villages) touch(village.base);
    }
}

function updateTurrets(state, rt) {
    let orbits, powered, threat, diodeTargets;
    for (const building of state.buildings) {
        const weapon = CONFIG.buildings[building.type].weapon;
        if (!weapon || building.progress < 1) continue;
        if (weapon.kind === 'orbit') {
            if (!orbits) {
                orbits = [];
                powered = [];
                threat = orbitThreat(state, rt, weapon);
            }
            orbits.push(building);
            powered.push(energizeOrbit(state, rt, building, weapon, threat));
            continue;
        }
        const mount = getBuildingPosition(state.base, building, rt.turretMount);
        mount.side = state.factionId === 0 ? 0 : 1;
        mount.factionId = state.factionId ?? 0;
        mount.sourceId = ownerId(state);
        const gun = building.weapon;
        gun.fireAcc = TIME.charge(gun.fireAcc, weapon.intervalMs);
        const ready = TIME.charged(gun.fireAcc, weapon.intervalMs);
        const cost = { parts: 0, energy: turretEnergy(state, building, weapon) };
        const firing = ready && costAvailable(state, cost);
        const target = turretEnemy(state, rt, mount, weapon.range, weapon.minRange, null, state,
            weapon.kind, firing && weapon.kind === 'lob' ? weapon.splashRadius : 0);
        if (!target) continue;
        rt.turretTargets.set(building.id, target.id);
        gun.dir = DMath.atan2(target.y - mount.y, target.x - mount.x);
        if (!firing) continue;
        spend(state, cost, 'turret');
        gun.fireAcc = TIME.spend(gun.fireAcc, weapon.intervalMs);
        rt.firedTurrets.add(building.id);
        fireTurret(state, rt, building, mount, target, weapon);
        // Count synchronized launches, not arrivals at different ranges.
        if (weapon.kind === 'diode') {
            diodeTargets ??= new Map();
            diodeTargets.set(target.id, (diodeTargets.get(target.id) ?? 0) + 1);
        }
    }
    if (diodeTargets) checkVolley(state, 'capacitorTurret', Math.max(...diodeTargets.values()));
    if (orbits) stepOrbit(state, rt, orbits, powered, threat);
    else delete state.base.orbit;
}

function projectileImpact(state, rt, shot, target) {
    const weapon = shot.turret && CONFIG.buildings[shot.turret].weapon;
    if (weapon?.splashRadius) {
        const impact = { x: shot.tx, y: shot.ty, z: 0 };
        const lob = weapon.kind === 'lob';
        blastAt(state, rt, impact, {
            kind: lob ? 'artillery' : 'missile', blastRadius: weapon.splashRadius,
            damage: shot.damage, impulse: weapon.impulse, launch: lob, impactMs: weapon.impactMs,
        }, shot, shot.sourceId);
    } else if (target && target.hp > 0 && hostile(shot, target)) {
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
    unit=unit.ownerUnit ?? unit;
    if (unit.isCore || !Object.hasOwn(CONFIG.units, unit.type) || unit.hitStopCooldownMs > 0) return;
    unit.hitStopMs = CONFIG.impact.hitStopMs;
    unit.hitStopCooldownMs = CONFIG.impact.hitStopCooldownMs;
}

function impactMass(unit) {
    const mass = unit?.boss ? GIANTS[unit.giant].mass : CONFIG.units[unit?.type]?.mass ?? 1;
    return mass * UnitGrowth.size(UnitGrowth.levelOf(unit ?? {})) ** 2;
}
function impactStrength(amount) {
    const config = CONFIG.impact;
    return Math.min(config.maxStrength, Math.sqrt(Math.max(0, amount) / config.referenceDamage));
}
function collisionImpulse(mass, speed, targetMass, strength) {
    // Same reduced-mass impulse equation as Rally Frontier KnockbackRules.
    return (1 + CONFIG.impact.restitution) * speed * mass * targetMass / (mass + targetMass) * strength;
}
// One monotone damage curve for resolved physical impulses. The soft limit
// keeps a landing by a large village from erasing an entire starting core.
export function impulseDamage(impulse) {
    return 480 * impulse / (3000 + impulse);
}

function mechanicalHit(state, rt, target, source, contact, driver = state.base) {
    const { impulseAngle: angle, speed, mass } = contact;
    const from = rt.contactVelocity.get(driver);
    const to = rt.contactVelocity.get(target);
    const nx = DMath.cos(angle), ny = DMath.sin(angle);
    const approach = (from.x - to.x) * nx + (from.y - to.y) * ny;
    if (contact.turret === 'ram' && from.x * nx + from.y * ny <= 0) return;
    const closing = speed + approach;
    if (closing <= 0) return;
    const bodyMass = target.isCore ? target.cols * target.rows : impactMass(target);
    const limit = target.isCore ? CONFIG.impact.hullKickLimit :
        contact.lift ? CONFIG.impact.launch.maxSpeed : CONFIG.impact.maxSpeed;
    const impulse = Math.min(bodyMass * limit, collisionImpulse(mass, closing, bodyMass, 1));
    damage(state, target, impulseDamage(impulse), source, { ...contact, transferred: impulse });
}

function recoilUnit(unit, amount, kind) {
    const profile = CONFIG.impact.profiles[kind];
    const mass = impactMass(unit);
    const impulse = collisionImpulse(profile.mass * mass, profile.speed, 1, impactStrength(amount));
    applyImpulseAlong(unit, unit.dir + Math.PI, impulse * CONFIG.impact.recoilFraction);
    hitStopUnit(unit);
}
// Feed momentum into the same terrain and hull sweeps as a landing. A hit
// cannot cancel a jump, change steering or clamp a faster existing recoil.
function kickHull(base, angle, mass, speed, strength, transferred) {
    if (base.jump) return;
    const chassis = base.cols * base.rows;
    const vx = base.recoil?.vx ?? 0, vy = base.recoil?.vy ?? 0;
    const nx = DMath.cos(angle), ny = DMath.sin(angle);
    const closing = Math.max(0, speed - vx * nx - vy * ny);
    const kick = (transferred ?? collisionImpulse(mass, closing, chassis, strength)) / chassis;
    if (kick <= 0) return;
    const x = vx + nx * kick, y = vy + ny * kick;
    const limit = Math.max(CONFIG.impact.hullKickLimit, DMath.hypot(vx, vy));
    const scale = Math.min(1, limit / (DMath.hypot(x, y) || 1));
    base.recoil = { vx: Math.round(x * scale * FP) / FP, vy: Math.round(y * scale * FP) / FP };
}

function applyStrikeImpact(target, amount, source, contact) {
    const strength = impactStrength(amount);
    if (!source) return strength;
    if (contact?.solvedImpulse !== undefined) {
        // ContactSolver already exchanged the planar impulse with both bodies.
        // The lifted body receives only the new vertical component here.
        if (target.isCore) return strength;
        const lift = contact.solvedImpulse * CONFIG.impact.launch.liftRatio;
        if (target.ownerUnit) linkImpulse(target,0,0,lift/impactMass(target),CONFIG.impact.launch.maxSpeed);
        else if (lift > 0) unitImpact.body(target).applyImpulse({ x: 0, y: 0, z: lift });
        hitStopUnit(target);
        return strength;
    }
    const kind = contact?.kind ?? 'projectile';
    if (!target.isCore && !Object.hasOwn(CONFIG.units, target.type)) return strength;
    const profile = CONFIG.impact.profiles[kind];
    const origin = contact?.origin ?? source;
    let dx = target.x - origin.x, dy = target.y - origin.y;
    const distance = DMath.hypot(dx, dy);
    // Centered area hits use the approach direction, otherwise a stable per-ID direction.
    if (distance < 1 / FP) {
        dx = target.x - (source.originX ?? source.x);
        dy = target.y - (source.originY ?? source.y);
    }
    const angle = contact?.impulseAngle ?? (DMath.hypot(dx, dy) < 1 / FP
        ? (target.id * FOLLOW.goldenAngle) % (Math.PI * 2)
        : DMath.atan2(dy, dx));
    const impactDistance = contact?.heightGap ? DMath.hypot(distance, contact.heightGap) : distance;
    const falloff = contact?.radius
        ? Math.max(CONFIG.impact.edgeStrength, 1 - impactDistance / (contact.radius + target.radius))
        : 1;
    const mass = profile.mass * (kind === 'melee' || kind === 'charge' ? impactMass(source) : 1);
    if (target.isCore) {
        if (contact?.recoil && Object.hasOwn(CONFIG.units, source.type))
            recoilUnit(source, amount, kind);
        if (kind !== 'electric')
            kickHull(target, angle, mass, contact?.speed ?? profile.speed, strength * falloff, contact?.transferred);
        return strength;
    }
    const gain = kind === 'burst' ? CONFIG.impact.launch.burstGain : 1;
    const impulse = contact?.transferred ?? collisionImpulse(mass, contact?.speed ?? profile.speed, impactMass(target), strength * falloff * gain);
    if (impulse > 0) {
        applyImpulseAlong(target, angle, impulse, contact?.lift ?? (kind === 'burst' ? 1 : 0));
        hitStopUnit(target);
        if (contact?.recoil && !source.isCore && Object.hasOwn(CONFIG.units, source.type)) {
            applyImpulseAlong(source, angle + Math.PI, impulse * CONFIG.impact.recoilFraction);
            hitStopUnit(source);
        }
    }
    return strength;
}

function applyImpulseAlong(unit, angle, impulse, lift = 0) {
    const { maxSpeed, liftRatio } = CONFIG.impact.launch;
    if (unit.ownerUnit) {
        const v = impulse/impactMass(unit);
        linkImpulse(unit,DMath.cos(angle)*v,DMath.sin(angle)*v,Math.min(v,maxSpeed)*liftRatio*lift,maxSpeed);
        return;
    }
    unitImpact.body(unit).applyImpulse({
        x: DMath.cos(angle) * impulse,
        y: DMath.sin(angle) * impulse,
        z: lift ? Math.min(impulse, impactMass(unit) * maxSpeed) * liftRatio * lift : 0,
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

// The warning geometry determines who was touched. Direction is a separate
// local response, so a fan can either open a lane or close its pincers.
function giantContact(state, rt, source, target, origin, pattern) {
    if (target.isCore && pattern.force === 'pull') return;
    const dx = target.x - origin.x, dy = target.y - origin.y;
    const axis = pattern.angle;
    const side = dy * DMath.cos(axis) - dx * DMath.sin(axis) >= 0 ? 1 : -1;
    const radial = dx || dy ? DMath.atan2(dy, dx) : axis;
    let angle = radial;
    switch (pattern.force) {
        case 'forward': angle = axis; break;
        case 'pull': angle = radial + Math.PI; break;
        case 'swing': angle = radial + Math.PI / 2; break;
        case 'pinch': angle = axis - side * Math.PI / 2; break;
        case 'split': angle = axis + side * Math.PI / 2; break;
    }
    const hp = target.hp;
    mechanicalHit(state, rt, target, source, {
        kind: 'area', origin, mass: impactMass(source), speed: pattern.impulse,
        impulseAngle: angle, lift: pattern.lift,
    }, source);
    if (pattern.slowMs && !target.isCore && target.hp > 0 && target.hp < hp)
        (target.ownerUnit ?? target).slowRemaining = Math.max(target.slowRemaining ?? 0, TIME.start(pattern.slowMs));
}

function blastAt(state, rt, origin, profile, source, sourceId, pattern = null) {
    const { blastRadius: radius, damage: amount, impulse, kind } = profile;
    const mechanical = pattern?.lift !== undefined;
    const fuse = kind === 'fuse';
    let unitsHit = 0, coreHit = false;
    const launch = fuse || profile.launch === true;
    const shape = createBossStrikeShape(pattern);
    const impulseAngle = shape?.shape === 'line' ? shape.angle : undefined;
    queryHostileUnits(rt, source, origin.x, origin.y, (shape?.broadRadius ?? radius) + actorRadiusLimit(state));
    const touches = target => target.hp > 0 && hostile(source, target) &&
        blastCanHit(rt, origin, target, radius, blastHeightGap(origin, target), shape);
    visitWeaponBodies(state, rt, (target, hit = touches(target)) => {
        if (!hit) return;
        const heightGap = blastHeightGap(origin, target);
        unitsHit++;
        if (fuse && !target.boss && CONFIG.units[target.type].special?.kind === 'fuse' && !target.special)
            target.fuseQueued = true;
        if (mechanical) giantContact(state, rt, source, target, origin, pattern);
        else damage(state, target, amount, source, {
            kind: launch ? 'burst' : 'area', origin, radius, speed: impulse, heightGap,
            impulseAngle,
        });
    }, origin, touches);
    if (source.turret === 'capacitorTurret' && unitsHit) {
        const owner = state.villages.find(v => v.factionId === source.factionId);
        if (owner) checkVolley(owner, 'artilleryHall', unitsHit);
    }
    for (const v of state.villages) {
        const heightGap = blastHeightGap(origin, v.base);
        if (!hostile(source, v) || !blastCanHit(rt, origin, v.base, radius, heightGap, shape)) continue;
        if (mechanical && pattern.force !== 'pull') coreHit = true;
        if (mechanical) giantContact(state, rt, source, v.base, origin, pattern);
        else damage(state, v.base, amount, source, { kind: launch ? 'burst' : 'area', origin, speed: impulse });
    }
    attackEffect(state, 'special-impact', kind, sourceId, origin.x, origin.y, {
        z: origin.z ?? 0,
        side: source.side,
        radius,
        durationMs: profile.impactMs ?? 520,
        ...(pattern && { patternId: pattern.id, dir: pattern.angle ?? 0 }),
    });
    return unitsHit > 0 || coreHit;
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
    const dx = DMath.cos(angle) * distance, dy = DMath.sin(angle) * distance;
    const hit = rt.motion.contact;
    let end = rt.surface.cast(x, y, dx, dy, radius, null, hit) ? clamp(hit.t, 0, 1) : 1;
    // The warning ends at the first contact along the launch direction. The
    // solver will resolve the rebound or tangent motion once it reaches it.
    for (const { base } of state.villages) {
        const clearance = Math.min(VillageHull.distance(base, unit), radius) - 1 / FP;
        if (clearance < 0 || VillageHull.segmentDistance(base, x, y, x + dx * end, y + dy * end) >= clearance)
            continue;
        let low = 0, high = end;
        while ((high - low) * distance > 1 / FP) {
            const middle = (low + high) / 2;
            if (VillageHull.segmentDistance(base, x, y, x + dx * middle, y + dy * middle) < clearance)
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
    unitImpact.body(unit).applyImpulse({
        x: mass * (DMath.cos(attack.angle) * speed - (unit.impact?.vxFP ?? 0) / FP),
        y: mass * (DMath.sin(attack.angle) * speed - (unit.impact?.vyFP ?? 0) / FP),
    }, speed);
    attack.motorStarted = true;
    unit.action = 'attack';
}

function leapScanReach(unit, profile) {
    return profile?.leap ? profile.leap.maxDistance + unit.radius + MAX_ACTOR_RADIUS : 0;
}

function beginFuseEntryLeap(state, rt, unit, profile, target) {
    const distance = target.isCore ? VillageHull.distance(target, unit) : DISTANCE(unit, target);
    const point = target.isCore ? VillageHull.exterior(target, unit) : target;
    const direction = DMath.atan2(point.y - unit.y, point.x - unit.x);
    // Aim beside the current target, not through its body; reserve a full
    // radius along terrain/hulls before handing the launch to unit physics.
    const clearance = unit.radius + (target.isCore ? 0 : target.radius);
    const reach = Math.min(profile.leap.maxDistance, distance - clearance);
    if (reach <= 0 || distance - clearance > profile.leap.maxDistance ||
        !canStrike(rt, unit, target, Infinity)) return false;
    const end = chargeRunEnd(state, rt, unit, direction, reach);
    if (!unitImpact.body(unit).launchArc(end.x - unit.x, end.y - unit.y)) return false;
    unit.dir = direction;
    unit.fuseEntryLeap = true;
    return true;
}

function beginSpecial(state, rt, unit, profile, target) {
    const angle = target ? DMath.atan2(target.y - unit.y, target.x - unit.x) : unit.dir;
    let targetX = target?.x ?? unit.x;
    let targetY = target?.y ?? unit.y;
    if (profile.kind === 'charger') {
        const end = chargeRunEnd(state, rt, unit, angle, profile.distance);
        targetX = end.x;
        targetY = end.y;
        if (DMath.hypot(targetX - unit.x, targetY - unit.y) < 1) return false;
    }
    const tellMs = unit.fuseEntryLeap ? profile.leap.tellMs
        : unit.fuseQueued ? profile.chainTellMs : profile.tellMs;
    unit.special = {
        kind: profile.kind,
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
            unit.x + DMath.cos(angle) * profile.range,
            unit.y + DMath.sin(angle) * profile.range,
            0,
            null,
            false,
            rt.motion,
        );
        unit.special.targetX = rt.motion.x;
        unit.special.targetY = rt.motion.y;
    }
    delete unit.fuseQueued;
    delete unit.fuseEntryLeap;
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
        const multiplier = CampaignBoards.isOpen(state) || (unit.villageId != null && playerOwned(villageOf(state, unit))) ? unitDamageMultiplier(unit) : 1;
        blastAt(state, rt, { x: unit.x, y: unit.y, z: unit.z ?? 0 },
            { ...profile, damage: profile.damage * multiplier }, unit, unit.id);
        // The body is consumed by its own blast at this exact position and height.
        const start = rt.fuseFlightStarts.get(unit.id);
        if (start) {
            presentationTimelines.record(state, 'unit', { ...unit }, start,
                state.elapsedMs - TIME.stepMs, state.elapsedMs);
            rt.landings.delete(unit.id);
        }
        // Keep the consumed body's altitude for this tick's defeat effects.
        unitImpact.body(unit).clear();
        return;
    }
    if (profile.kind === 'charger') {
        updateChargeLane(state, rt, unit, profile);
        if (DMath.hypot(attack.targetX - unit.x, attack.targetY - unit.y) < 1) {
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
        const targets = [];
        const touches = t => hostile(unit, t) && t.hp > 0 &&
            distanceToAttackSegment(t, unit.x, unit.y, targetX, targetY) <= profile.width / 2 &&
            rt.field.segmentClear(unit.x, unit.y, t.x, t.y, 0, null, true, 0);
        visitWeaponBodies(state, rt, (t, hit = touches(t)) => {
            if (hit) targets.push(t);
        }, unit, touches);
        for (const village of state.villages) if (touches(village.base)) targets.push(village.base);
        targets.sort((a, b) => DISTANCE(a, unit) - DISTANCE(b, unit) || a.id - b.id);
        for (const t of targets.slice(0, profile.penetrations))
            damage(
                state,
                t,
                profile.damage * unitDamageMultiplier(unit),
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
        profile.damage * unitDamageMultiplier(unit),
        { speed: 0, radius: profile.shellRadius, durationMs: profile.flightMs },
        {
            special: 'artillery',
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
        if (unit.boss) continue;
        if (unit.specialCooldown) unit.specialCooldown = TIME.advance(unit.specialCooldown);
        const attack = unit.special;
        if (!attack || (unit.hp <= 0 && attack.kind !== 'fuse')) continue;
        const profile = CONFIG.units[unit.type].special;
        if (attack.kind === 'fuse') {
            // The attached fuse follows the body when an earlier blast shoves it.
            attack.originX = attack.targetX = unit.x;
            attack.originY = attack.targetY = unit.y;
        }
        if (attack.phase === 'warning' && attack.kind === 'charger' &&
            (attack.originX !== unit.x || attack.originY !== unit.y)) updateChargeLane(state, rt, unit, profile);
        const landingCharge = attack.phase === 'charge' && rt.landedThisTick.has(unit.id);
        if ((unit.hitStopMs > 0 || UnitImpactModel.isAirborne(unit) || landingCharge) && attack.kind !== 'fuse') {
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
            unitImpact.body(unit).capGroundVelocity();
        } else {
            delete unit.special;
        }
    }
    // Every queued fuse and every eligible unit advances independently.
    for (const unit of state.units) {
        // A voluntary leap only lights its fuse on physical touchdown, even
        // if it lost its target or absorbed a shove or a chain hit in flight.
        if (!unit.boss && (unit.fuseEntryLeap ? !UnitImpactModel.isAirborne(unit) : unit.fuseQueued))
            beginSpecial(state, rt, unit, CONFIG.units[unit.type].special, null);
    }
    for (const unit of rt.live) {
        const profile = CONFIG.units[unit.type].special;
        if (unit.boss || !profile || unit.hp <= 0 || unit.special || unit.specialCooldown || staggered(unit) || UnitImpactModel.isAirborne(unit) || unit.hitStopMs > 0 ||
            (unit.villageId != null && !TIME.done(villageOf(state, unit).recallRemaining)))
            continue;
        const target = combatTarget(state, rt, unit);
        const fuse = profile.kind === 'fuse';
        const reach = profile.range;
        if (!target || !hostile(unit, target) || (fuse && !target.isCore && !sharesBodyHeight(unit, target)) ||
            (profile.minRange && DISTANCE(unit, target) < profile.minRange)) continue;
        if (canStrike(rt, unit, target, reach)) beginSpecial(state, rt, unit, profile, fuse ? null : target);
        else if (profile.leap) beginFuseEntryLeap(state, rt, unit, profile, target);
    }
}

function bossPatternTarget(state, rt, unit, range) {
    queryHostileUnits(rt, unit, unit.x, unit.y, range);
    let nearest = null;
    let distance = range;
    const consider = (target) => {
        if (target.hp <= 0 || !hostile(unit, target)) return;
        const gap = target.isCore ? VillageHull.distance(target, unit) : DISTANCE(unit, target);
        if (gap > distance || (gap === distance && nearest && target.id >= nearest.id)) return;
        if (!withinCombatArea(state, unit, target) || !canStrike(rt, unit, target, range)) return;
        nearest = target;
        distance = gap;
    };
    visitWeaponBodies(state, rt, consider);
    if (giantPattern(unit).force !== 'pull') for (const village of state.villages) consider(village.base);
    return nearest?.isCore ? VillageHull.exterior(nearest, unit) : nearest;
}

function strikeContacts(state,rt,source,pattern,action,from,to) {
    const sweep=sweepTools(rt,source,action,from,to,state.elapsedMs);
    const accepts=target=>target.hp>0 && hostile(source,target) && sweep(target);
    function touch(target,hit=accepts(target)) {
        if (!hit) return;
        const {part}=hit;
        action.hitIds.push(target.id);
        const origin = pattern.force==='swing' ? source : part;
        giantContact(state,rt,source,target,origin,{...pattern,angle:action.angle});
    }
    // Include targets which cross the weapon and end beyond its footprint.
    const extent = source.chain ? 600 : pattern.range+200;
    queryHostileUnits(rt,source,source.x,source.y,extent+actorRadiusLimit(state));
    visitWeaponBodies(state,rt,touch,source,accepts);
    for(const village of state.villages)touch(village.base);
}

function updateBossPatterns(state, rt) {
    for (const unit of rt.bossUnits) {
        if (unit.hp <= 0) {
            delete unit.bossAction;
            continue;
        }
        const mass=impactMass(unit);
        stepBossPatterns(unit, bossPatternsFor(unit), TIME, {
            grounded: !UnitImpactModel.isAirborne(unit),
            targetInReach(range) {
                return bossPatternTarget(state, rt, unit, range);
            },
            hop(speed) {
                unitImpact.body(unit).applyImpulse({x:0,y:0,z:mass*speed});
            },
            sweep(pattern,action,from,to) {
                strikeContacts(state,rt,unit,pattern,action,from,to);
            },
            strike(area) {
                let hit = false;
                const origin = { x: area.x, y: area.y, z: 0 };
                if (!area.activeMs) {
                    unit.attackMs = 200;
                    hit = blastAt(state, rt, origin, {
                        kind: BOSS_PATTERN_EFFECT, blastRadius: area.radius,
                        impulse: area.impulse, launch: true,
                    }, unit, unit.id, area);
                }
                if (area.drive) {
                    const forward = mass * area.drive;
                    unitImpact.body(unit).applyImpulse({
                        x: DMath.cos(area.angle) * forward, y: DMath.sin(area.angle) * forward,
                    });
                }
                event(state, 'pulse', '', { x: origin.x, y: origin.y });
                return hit;
            },
        });
    }
}

function advanceLob(state, rt, shell) {
    const profile = CONFIG.units.artillery.special;
    const x = shell.x, y = shell.y, ageMs = shell.ageMs;
    shell.flightRemaining = TIME.advance(shell.flightRemaining);
    shell.ageMs = TIME.elapsedMs(shell.flightRemaining, shell.durationMs);
    const progress = shell.ageMs / shell.durationMs;
    shell.x = shell.originX + (shell.tx - shell.originX) * progress;
    shell.y = shell.originY + (shell.ty - shell.originY) * progress;
    if (TIME.done(shell.flightRemaining)) {
        presentationTimelines.record(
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

function swarmTarget(state, rt, shot, weapon) {
    const current = trackedShotTarget(rt, shot);
    if (current && current.hp > 0 && hostile(shot, current)) return current;
    const owner = state.villages.find(v => v.id === shot.sourceId);
    if (!owner) return null;
    // Give still-unassigned targets priority before allowing a shared target.
    const reserved = [];
    for (const other of state.projectiles) {
        if (other === shot || other.salvoId !== shot.salvoId || other.ageMs >= other.durationMs)
            continue;
        const target = rt.idMap.get(other.targetId);
        if (target && target.hp > 0) reserved.push(target);
    }
    return turretEnemy(owner, rt, shot, weapon.range, 0, reserved, shot) ??
        turretEnemy(owner, rt, shot, weapon.range, 0, null, shot);
}

function advanceSwarm(state, rt, shot, weapon, dtMs) {
    const localAge = shot.ageMs - shot.delayMs;
    if (localAge <= dtMs) {
        const village = state.villages.find(v => v.id === shot.sourceId);
        const building = village?.buildings.find(b => b.id === shot.buildingId);
        if (building) {
            const cell = swarmCell(village.base, building, shot.slot);
            shot.x = shot.originX = cell.x;
            shot.y = shot.originY = cell.y;
            shot.launchDeck = launchDeckPose(village);
        }
        if (localAge <= 0) return false;
        effect(state, 'turret-fire', shot.x, shot.y, {
            turret: shot.turret, buildingId: shot.buildingId,
            launchDeck: shot.launchDeck, side: shot.side, factionId: shot.factionId,
            tx: shot.tx, ty: shot.ty, ageMs: dtMs, durationMs: 170,
        });
    }
    const target = swarmTarget(state, rt, shot, weapon);
    shot.targetId = target?.id ?? null;
    if (target?.ownerUnit || target?.chain) shot.targetLink = target.linkIndex ?? 0;
    else delete shot.targetLink;
    if (target) {
        const aim = target.isCore ? VillageHull.exterior(target, shot) : target;
        shot.tx = aim.x;
        shot.ty = aim.y;
    }
    if (localAge <= weapon.riseMs + weapon.hoverMs) {
        const t = Math.min(1, localAge / weapon.riseMs);
        shot.z = weapon.hoverHeight * t * (2 - t);
        return false;
    }
    // Eased downward sweep. Decay the remaining height with the fraction
    // still to travel so a target switch never teleports the sprite.
    const distance = DMath.hypot(shot.tx - shot.x, shot.ty - shot.y);
    const stride = (shot.speed * dtMs) / 1000;
    const step = Math.min(1, stride / Math.max(distance, shot.z, 1 / FP));
    shot.x += (shot.tx - shot.x) * step;
    shot.y += (shot.ty - shot.y) * step;
    shot.z *= (1 - step) ** 2;
    if (step < 1) return false;
    shot.ageMs = shot.durationMs;
    // A lost target leaves its last aim point. Do not explode in midair at timeout.
    return true;
}

function advanceFacilityShot(state, rt, shot, weapon, dtMs) {
    const initial = hasOutput(state) && { ...shot };
    shot.ageMs += dtMs;
    let landed = weapon.kind === 'lob';
    if (landed) {
        const t = Math.min(1, shot.ageMs / shot.durationMs);
        shot.x = shot.originX + (shot.tx - shot.originX) * t;
        shot.y = shot.originY + (shot.ty - shot.originY) * t;
        shot.z = 4 * weapon.arcHeight * t * (1 - t);
    } else {
        landed = advanceSwarm(state, rt, shot, weapon, dtMs);
    }
    if (shot.ageMs < shot.durationMs) return;
    if (initial) presentationTimelines.record(state, 'shot', { ...shot, ageMs: initial.ageMs + dtMs },
        initial, state.elapsedMs - dtMs, state.elapsedMs);
    if (landed) projectileImpact(state, rt, shot);
}

const machineHooks = { actorRadiusLimit, impact: mechanicalHit, effect, TIME, turretEnemy, periodDue };
function updateCombat(state, rt, dtMs) {
    // Snapshot eligibility before applying hits; a same-tick strike does not unfairly
    // cancel an already-ready opposing strike just because of array iteration order.
    const locks = rt.combatLocks;
    locks.clear();
    for (const unit of rt.live) {
        const stopped = unit.hitStopMs > 0;
        const stagger = staggered(unit) || UnitImpactModel.isAirborne(unit);
        if (stopped || stagger) locks.set(unit.id, stopped ? 1 : 2);
    }
    for (const unit of rt.live) {
        if (unit.boss || unit.type === 'worker' || unit.hp <= 0) continue;
        const def = CONFIG.units[unit.type];
        const lock = locks.get(unit.id) ?? 0;
        if (unit.type === 'repair' && !lock) {
            unit.fireAcc = TIME.charge(unit.fireAcc, def.attackIntervalMs);
            const t = combatTarget(state, rt, unit);
            const v = villageOf(state, unit);
            if (
                t &&
                unit.factionId === t.factionId &&
                t.hp < t.maxHp &&
                v.resources.energy >= def.heal.energy && TIME.done(v.recallRemaining) &&
                TIME.charged(unit.fireAcc, def.attackIntervalMs) &&
                canStrike(rt, unit, t, def.range + (t.isCore ? 0 : t.radius) + unit.radius)
            ) {
                if (v) spend(v, { parts: 0, energy: def.heal.energy }, 'repair');
                const healing = def.heal.amount * UnitGrowth.power(UnitGrowth.levelOf(unit));
                const report = battleReports.forFaction(state, unit.factionId ?? unit.side);
                const recovered = Math.min(t.maxHp - t.hp, healing);
                report?.heal(recovered);
                (t.ownerUnit ?? t).hp = Math.min(t.maxHp, t.hp + healing);
                unit.fireAcc = TIME.spend(unit.fireAcc, def.attackIntervalMs);
                unit.attackMs = 180;
                effect(state, 'repair-beam', unit.x, unit.y, {
                    sourceId: unit.id,
                    tx: t.x,
                    ty: t.y,
                    targetZ: t.z ?? 0,
                    targetRadius: t.radius,
                    value: Math.round(recovered),
                    side: unit.side,
                    durationMs: COMBAT_LABELS.repair,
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
                const reach = unitRange(unit) + unit.radius + (target.isCore ? 0 : target.radius);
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
    for (const v of state.villages) if (v.base.hp > 0) {
        updateTurrets(v, rt);
        stepMachines(v, rt, machineHooks);
    }
    for (const projectile of state.projectiles) {
        if (projectile.special === 'artillery') {
            advanceLob(state, rt, projectile);
            continue;
        }
        const weapon = projectile.turret && CONFIG.buildings[projectile.turret].weapon;
        if (weapon?.kind === 'lob' || weapon?.kind === 'swarm') {
            advanceFacilityShot(state, rt, projectile, weapon, dtMs);
            continue;
        }
        const x = projectile.x, y = projectile.y, tx = projectile.tx, ty = projectile.ty, ageMs = projectile.ageMs;
        projectile.ageMs += dtMs;
        const target = trackedShotTarget(rt, projectile);
        if (target && target.hp > 0) {
            const aim = target.isCore ? VillageHull.exterior(target, projectile) : target;
            projectile.tx = aim.x;
            projectile.ty = aim.y;
        }
        const distance = DMath.hypot(projectile.tx - projectile.x, projectile.ty - projectile.y);
        const travel = (projectile.speed * dtMs) / 1000;
        const hit = distance <= travel + (target?.isCore ? 0 : target?.radius || 0) + 3;
        if (!hit) {
            projectile.x += ((projectile.tx - projectile.x) / distance) * travel;
            projectile.y += ((projectile.ty - projectile.y) / distance) * travel;
        }
        if ((hit || projectile.ageMs >= projectile.durationMs) && hasOutput(state)) {
            // The combat rule resolves hits on this tick boundary. The presentation ends at
            // its resolved aim point (core hull or unit); never mutate the gameplay source before damage.
            const end = hit ? { ...projectile, x: projectile.tx, y: projectile.ty } : { ...projectile };
            presentationTimelines.record(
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
    return unit.hp <= 0 && unit.rewarded === true && unit.impact?.vzFP !== undefined && UnitImpactModel.isAirborne(unit);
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
            if (exhausted.has(unit.nodeId)) {
                unit.nodeId = null;
                delete unit.miningAcc;
            }
}

function dropUnitLoot(state, unit) {
    const baseLoot = CONFIG.units[unit.type].loot ?? OPEN_WORLD.baseLoot;
    const level = UnitGrowth.levelOf(unit);
    addNode(state, unit.x, unit.y, unit.loot ?? (CampaignBoards.isOpen(state) ? WorldPressure.loot(level, baseLoot) : baseLoot));
}

function lifeAgeMs(village, now) {
    const { joinedAtMs = 0, rebuildUntilMs = 0 } = village.base;
    return now - Math.max(joinedAtMs, rebuildUntilMs - REBUILD_ESCAPE_MS);
}

function nearbySurvivalMs(state, home) {
    let closest = null, minDistance = OPEN_WORLD.radarRadius;
    for (const village of state.villages) {
        if (!playerOwned(village) || village.base.hp <= 0) continue;
        const distance = DISTANCE(village.base, home);
        if (distance > minDistance || (distance === minDistance && closest && village.id > closest.id)) continue;
        closest = village;
        minDistance = distance;
    }
    return closest ? lifeAgeMs(closest, state.elapsedMs) : 0;
}

function scheduleVillageRaids(state) {
    const now = state.elapsedMs;
    const { raidMinTroops, raidIntervalMs } = OPEN_WORLD.villagePressure;
    const players = state.villages.filter(v => playerOwned(v) && v.base.hp > 0);
    if (!players.length) return;
    const armies = new Map();
    for (const unit of state.units) {
        if (unit.hp <= 0 || unit.villageId == null || unit.type === 'worker') continue;
        if (!armies.has(unit.villageId)) armies.set(unit.villageId, []);
        armies.get(unit.villageId).push(unit);
    }
    const roster = v => armies.get(v.id) ?? [];
    const raiders = state.villages.filter(v => v.brain && v.villageSlot != null && v.base.hp > 0);
    const occupied = new Set([...raiders, ...CampaignBoards.record(state).ecology.dormantVillages.map(e => e.village)]
        .filter(v => v.base.hp > 0 && v.brain?.pressureRaid?.untilMs > now)
        .map(v => v.brain.pressureRaid.targetId));
    for (const player of players) {
        if (CombatPower.ofVillage(player, roster(player)).troops < raidMinTroops) {
            delete player.base.nextPressureRaidMs;
            continue;
        }
        const due = player.base.nextPressureRaidMs;
        if (due > now) continue;
        const interval = WorldPressure.interval(raidIntervalMs, lifeAgeMs(player, now));
        player.base.nextPressureRaidMs = now + interval;
        if (due === undefined || occupied.has(player.id)) continue;
        let chosen = null, nearest = Infinity;
        for (const npc of raiders) {
            const d = DISTANCE(npc.base, player.base);
            if (d > nearest || (d === nearest && chosen && npc.id > chosen.id) ||
                npc.pendingRoster || npc.stronghold || npc.base.jump || npc.base.jumpAim ||
                npc.order.type === 'attack' || npc.brain.tactics?.intent === 'recover' ||
                npc.brain.pressureRaid?.untilMs > now || !hostile(npc, player) ||
                !CampaignNeighborhood.visible(npc, player.base)) continue;
            const troops = roster(npc);
            if (!troops.some(u => CONFIG.units[u.type].damage || CONFIG.units[u.type].special)) continue;
            const power = CombatPower.ofVillage(npc, troops);
            if (npc.base.hp < npc.base.maxHp * 0.65 || power.troops < (power.full - power.facilities) * 0.75 ||
                !ownsDormantTurn(state, npc, troops, OPEN_WORLD.simulationChunk)) continue;
            chosen = npc;
            nearest = d;
        }
        if (!chosen) continue;
        chosen.brain.pressureRaid = { targetId: player.id, untilMs: now + raidIntervalMs };
        occupied.add(player.id);
    }
}

function cleanDeaths(state, rt) {
    const rules = rulesOf(state);
    const ecology = CampaignBoards.isOpen(state) ? CampaignBoards.record(state).ecology : null;
    for (const unit of state.units) {
        if (unit.hp > 0 || unit.rewarded || awaitingFuseBurst(unit)) continue;
        unit.rewarded = true;
        delete unit.special;
        const origin = unit.spawnOrigin;
        if (origin && ecology) {
            WorldEcology.for(ecology).habitatDeath(CampaignBoards.definition(state), origin, unit.id, state.elapsedMs);
            // The population slot is free as soon as the kill is credited. Only
            // the body remains until landing, and no longer owns that spawn slot.
            if (isAirborneCorpse(unit)) delete unit.spawnOrigin;
        }
        if (unit.type === 'worker') dropWorkerCargo(state, unit);
        const { victim, killer, loot } = rules.killOutcome(state, unit);
        if (victim) victim.stats.losses++;
        if (killer) {
            killer.stats.kills++;
            noteFieldKill(killer, unit, origin, TIME.stepMs);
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
        if (start) presentationTimelines.record(state, 'unit', { ...unit }, start,
            state.elapsedMs - TIME.stepMs, state.elapsedMs);
        return false;
    });
    pruneSalvage(state);
    // Credit the attacking player before the defeated village is rebuilt.
    if (rules.perPlayerState) for (const fallen of state.villages) {
        if (fallen.base.hp > 0 || fallen.status === 'defeat' || !playerOwned(fallen)) continue;
        const victor = state.villages.find(other => other.factionId === fallen.base.lastHitFaction && hostile(other,fallen));
        if (victor) noteConquest(victor, fallen);
    }
    if (rules.judgeOutcome(state)) return;
    for (const v of state.villages.filter(v => !playerOwned(v))) {
        if (v.base.hp > 0) continue;
        if (ecology && v.villageSlot != null) {
            const definition = CampaignBoards.definition(state);
            const age = rules.roamingVillages ? nearbySurvivalMs(state, definition.villages[v.villageSlot].home) : 0;
            WorldEcology.for(ecology).villageDeath(definition, v.villageSlot, v.id, state.elapsedMs, age);
        }
        const victor = state.villages.find(other =>
            other.factionId === v.base.lastHitFaction && hostile(other, v));
        if (victor) noteConquest(victor, v);
        noteVillageDefeat(state, v, event);
        battleReports.recordDesign(state, v);
        effect(state, 'ic-collapse', v.base.x, v.base.y, {
            durationMs: IC_COLLAPSE.durationMs, side: 1, radius: v.base.radius,
            dir: VillageFrame.heading(v.base), halfHeight: VillageFrame.shape(v.base).halfHeight,
        });
        if (rules.dropsVillageLoot(v)) {
            const parts = villageLoot(state, v);
            battleReports.drop(state, v, parts);
            const crate = addNode(state, v.base.x, v.base.y, parts, 1, {
                coreLoot: true,
                ...(victor && playerOwned(victor) && { coreSourceId: v.id, coreWinnerId: victor.id }),
            });
            if (v.identity && (state.multiplayer || rememberedContact(state, v.villageSlot)?.id === v.id))
                crate.fallenId = v.id;
            if (rules.expedition && v.villageSlot != null) {
                const winner = state.villages.find(owner => playerOwned(owner) && owner.factionId === v.base.lastHitFaction);
                if (winner) event(state.multiplayer ? winner : state, 'fieldVictory', '필드 IC 격파',
                    { parts, identity: v.identity });
            }
        }
        if (rules.regions && v.stronghold && !state.clearedRegions.includes(v.board)) {
            state.clearedRegions.push(v.board);
            if (CampaignBoards.onPlayerBoard(state)) state.base.route = null;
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
            delete unit.buildingId;
            delete unit.deployment;
            return true;
        });
        const guns = new Set(v.buildings.map((b) => b.id));
        state.projectiles = state.projectiles.filter((p) => !guns.has(p.buildingId));
        if (ecology) ecology.dormantProjectiles = ecology.dormantProjectiles.filter((p) => !guns.has(p.buildingId));
        state.villages = state.villages.filter((other) => other !== v);
        if (state.combatAlerts) delete state.combatAlerts['village:' + v.id];
    }
}

// 싱글과 멀티의 원정은 기본적으로 같은 게임 규칙을 사용한다.
// 로컬 시계·저장과 서버 확정 틱은 실행 방식의 차이이며, 어느 쪽에만 게임 규칙을 추가하지 않는다.
export function stepGame(state, commands = [], dtMs = TIME.stepMs, profile = null) {
    if (state.expeditionDisplay) throw Error('Expedition display cannot advance simulation');
    const rules = rulesOf(state);
    if (state?.schema !== rules.schema(state)) throw new Error('올바른 게임 상태가 아닙니다.');
    if (Math.abs(dtMs - TIME.stepMs) > 0.0001)
        throw new Error('시뮬레이션은 CONFIG.tickRate의 고정 시간 간격으로 실행해야 합니다.');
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
        for (const id of boards) CampaignBoards.for(state).withBoard(id,()=>stepBoard(state,dtMs,profile));
        for (const player of players) CampaignBoards.for(state).withBoard(player.boardId,()=>updatePortalTravel(player));
    } else if (CampaignBoards.isOpen(state)) {
        // Only the player's current board advances. Other boards retain their state;
        // NPC activity never expands the player-centered simulation neighborhood.
        stepBoard(state, dtMs, profile);
        if(state.status==='playing') updatePortalTravel(state);
    } else stepBoard(state, dtMs, profile);
    return state;
}

// One ordered set of systems for every board, including speculative branches.
// Scratch references live for one tick only. No system receives a clock or a
// forecast flag. Mode-specific behavior belongs to rulesOf(state).
const boardSystems = Object.entries({
    simWake(frame) {
        const { state } = frame;
        presentationTimelines.begin(state);
        if (!CampaignBoards.isOpen(state)) return;
        frame.chunks = CampaignNeighborhood.simulationChunks(state);
        if (frame.rules.roamingVillages) {
            const board = CampaignBoards.record(state);
            const boardId = CampaignBoards.processingBoard(state);
            const slots = CampaignBoards.definition(state).villages;
            const ownerOf = v => boardId * ZONES_PER_BOARD + slots[v.villageSlot].zoneId;
            const living = new Map(board.ecology.dormantVillages.map(({ village, units }) => [village.id, units]));
            frame.remote = ownedRemoteEncounters(board, frame.chunks, state.elapsedMs, {
                ownerOf,
                canOwn: zone => ownsRegion(worldOf(state), zone),
                canStep: village => ownsDormantTurn(state, village, living.get(village.id) ?? [],
                    OPEN_WORLD.simulationChunk + MAX_TURRET_RANGE),
            });
        }
        CampaignBoards.population(state).activate(state, frame.remote, frame.chunks);
        serviceOpenBoard(state, false, frame.chunks);
        deploySettlements(state, frame.chunks, frame.remote);
    },
    simTimers({ state, dtMs, stopped }) {
        for (const v of state.villages) v.recallRemaining = TIME.advance(v.recallRemaining);
        for (const unit of state.units) {
            if (unit.hitStopMs > 0) stopped.push(unit);
            else {
                unit.hitMs = Math.max(0, unit.hitMs - dtMs);
                unit.attackMs = Math.max(0, unit.attackMs - dtMs);
            }
            if (unit.hitStopCooldownMs > 0) unit.hitStopCooldownMs = Math.max(0, unit.hitStopCooldownMs - dtMs);
            if (unit.slowRemaining) unit.slowRemaining = TIME.advance(unit.slowRemaining);
        }
        if (CampaignBoards.isOpen(state)) {
            for (const v of state.villages) v.base.hitMs = Math.max(0, (v.base.hitMs || 0) - dtMs);
        } else state.base.hitMs = Math.max(0, (state.base.hitMs || 0) - dtMs);
        advanceEffects(state, dtMs);
    },
    simEconomy({ state, chunks, rules }) {
        if (rules.fieldStudy) stepFieldStudy(state);
        if ((chunks || rules.expedition) && periodDue(state, TIMING.depositIntervalMs))
            refillDeposits(state, rules.roamingVillages ? null : chunks);
        if (rules.roamingVillages) {
            if (periodDue(state, OPEN_WORLD.villagePressure.pulseMs)) scheduleVillageRaids(state);
            advanceDistantVillages(state);
        }
        for (const v of state.villages) {
            if (v.status === 'defeat') continue;
            if (rules.roamingVillages && v.villageSlot != null) v.lastFieldTick = state.tick;
            updateEconomy(v);
            if (v.brain && !playerOwned(v))
                v.policyAcc = TIME.every(v.policyAcc, TIMING.settlementPolicyMs, () => settlementPolicy(v, true));
        }
    },
    simSpatial(frame) {
        frame.rt = runtime(frame.state);
        buildSpatial(frame.state, frame.rt);
    },
    simAI({ state, rt, rules }) {
        const updateAI = () => {
            think(state, rt);
            for (const v of state.villages) if (v.order.type === 'attack') planAttackAdvance(v, rt);
            discoverVillages(state);
        };
        if (rules.multiplayer) {
            if (periodDue(state, TIMING.aiIntervalMs)) updateAI();
        } else state.aiAcc = TIME.every(state.aiAcc, TIMING.aiIntervalMs, updateAI);
    },
    simMovement({ state, rt, dtMs }) {
        heavyCargo(state, rt, dtMs);
        moveBodies(state, rt, dtMs);
    },
    simCombat({ state, rt, dtMs }) {
        updateCombat(state, rt, dtMs);
        updateBossPatterns(state, rt);
    },
    simCleanup({ state, rt, dtMs, stopped, chunks, rules, remote }) {
        // Newly hit units retain the full stop into the next step.
        for (const unit of stopped) unit.hitStopMs = Math.max(0, unit.hitStopMs - dtMs);
        cleanDeaths(state, rt);
        for (const v of rules.players(state)) battleReports.finish(v);
        if (chunks) CampaignBoards.population(state).settle(state, u => assignWorkerNode(state, u), false, remote);
    },
});

function stepBoard(state, dtMs, profile) {
    const frame = { state, dtMs, rules: rulesOf(state), chunks: null, rt: null, stopped: [] };
    let stamp = profile?.now();
    for (const [name, run] of boardSystems) {
        run(frame);
        if (profile) {
            const now = profile.now();
            profile.stage(name, now - stamp);
            stamp = now;
        }
    }
}

function turretTarget(runtime, building) {
    const target = runtime?.idMap.get(runtime.turretTargets.get(building.id));
    return target?.hp > 0 ? target : null;
}

function turretPowerDemand(state) {
    const rt = RUNTIMES.get(CampaignBoards.runtimeKey(state));
    let turretCount = 0;
    let turretCapacityPerSecond = 0;
    let turretDemandPerSecond = 0;
    let orbitDemandPerSecond = 0;
    for (const building of state.buildings) {
        const weapon = CONFIG.buildings[building.type].weapon;
        if (!weapon || building.progress < 1) continue;
        const demand = (turretEnergy(state, building, weapon) * 1000) / weapon.intervalMs;
        turretCount++;
        turretCapacityPerSecond += demand;
        if (weapon.kind === 'orbit') {
            if (state.base.orbit?.enemyNearby) orbitDemandPerSecond += demand;
        } else if (turretTarget(rt, building)) turretDemandPerSecond += demand;
    }
    return { turretCount, turretCapacityPerSecond, turretDemandPerSecond, orbitDemandPerSecond };
}

export function getTurretStatus(state, buildingId) {
    if (state.expeditionDisplay) return state.turrets[buildingId] ?? { code: 'missing', reason: 'No turret selected.' };
    const building = state.buildings.find((item) => item.id === buildingId);
    const baseWeapon = CONFIG.buildings[building?.type]?.weapon;
    if (!baseWeapon) return { code: 'missing', reason: '포탑을 선택하세요.' };
    const weapon = { ...baseWeapon, energy: turretEnergy(state, building, baseWeapon) };
    const position = getBuildingPosition(state.base, building);
    const energyPerSecond = (weapon.energy * 1000) / weapon.intervalMs;
    const result = { weapon, position, energyPerSecond };
    if (building.progress < 1) return { ...result, code: 'building', reason: '건설 중' };
    const rt = RUNTIMES.get(CampaignBoards.runtimeKey(state));
    if (weapon.kind === 'orbit') {
        if (state.base.orbit?.enemyNearby && building.weapon.fireAcc > 0)
            return { ...result, code: 'active', reason: '고속 회전 중' };
        return state.base.orbit?.enemyNearby ? { ...result, code: 'no-power', reason: '전류 부족' }
            : { ...result, code: 'idle', reason: '저속 회전 중' };
    }
    if (rt?.firedTurrets.has(building.id)) return { ...result, code: 'active', reason: '사격 중' };
    if (!turretTarget(rt, building))
        return { ...result, code: 'idle', reason: '사거리 내 적 없음' };
    if (state.resources.energy < weapon.energy)
        return { ...result, code: 'no-power', reason: '전류 부족' };
    return { ...result, code: 'charging', reason: '다음 사격 준비' };
}

export function getView(state) {
    if (state.expeditionDisplay) return state.view;
    const counts = unitCounts(state);
    const population = populationOf(counts);
    const cap = capacity(state);
    let objective = rulesOf(state).objective;
    if (!objective) {
        if (CampaignBoards.isOpen(state) && getCampaignBoard(state) === 0 && !state.stats.kills) {
            objective = state.buildings.reduce((count, b) => count + (b.cells && squadOf(b) ? b.cells.length : 0), 0) > 1
                ? '부대를 진격시켜 약한 적 마을을 공략하세요.'
                : '병영을 붙여 병종을 바꾸거나, 띄워서 부대를 늘리세요.';
        } else objective = '부품을 모아 부대를 늘리고 적 거점을 공략하세요.';
    }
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
    const engineDemandPerSecond = (state.base.overclock ?? 0) * CONFIG.buildings.engine.energyPerSecond;
    const recent = recentRates(state);
    const turrets = turretPowerDemand(state);
    const economy = {
        ...powerSources(state),
        linkSaving: LINK_SAVING,
        ...turrets,
        recentRates: recent,
        recentEnergyWindowMs: CONFIG.economy.energyWindowMs,
        engineDemandPerSecond,
        demandPerSecond: engineDemandPerSecond + recent.repair + recent.magnet + recent.radar +
            turrets.orbitDemandPerSecond + turrets.turretDemandPerSecond,
        partsInTransit,
        workingWorkers: workers.filter((unit) => unit.carry > 0 || activeNodes.has(unit.nodeId))
            .length,
        workersTotal: workers.length,
    };
    economy.recentEnergySpentPerSecond =
        recent.turret + recent.repair + recent.orbit + recent.engine + recent.magnet + recent.radar;
    return {
        population,
        cap,
        counts,
        objective,
        regionName: CampaignBoards.isOpen(state) ? CONFIG.boards[getCampaignBoard(state)].name : getWorldMap(state).boards[Math.max(0, boardAt(state, state.base.x))].name,
        energyPerSecond: economy.powerPerSecond,
        economy,
        enemyCount: state.units.filter((unit) => unit.hp > 0 && hostile(state, unit) &&
            (!rulesOf(state).expedition || getCampaignBoard(state, unit.x) === getCampaignBoard(state))).length,
    };
}

// Branch a trusted live world between ticks, preserving pending movement and
// dormant actors. Save files have different semantics and must use restoreGame.
export function forkGame(state) {
    if (!state || state.world || state.multiplayer || !state.villages ||
        state.schema !== rulesOf(state).schema(state))
        throw new TypeError('Expected a local simulation world');

    const source = { ...state, events: [] };
    if (state.openWorld) {
        source.openWorld = {
            ...state.openWorld,
            boards: state.openWorld.boards.map(board => board && { ...board, effects: [] }),
        };
    } else source.effects = [];

    // Keep aliases between the route and its target. The pathfinder is derived
    // from navSpec and owns mutable scratch space, so never clone/share it.
    const travel = PORTAL_TRAVEL.get(state);
    const { world, crossing } = structuredClone({
        world: source,
        crossing: travel && { ...travel, nav: undefined },
    });
    if (world.openWorld) CampaignBoards.for(world).attach(CONFIG, state);
    for (const board of world.openWorld?.boards ?? [world]) {
        if (!board) continue;
        const villages = board.ecology ? BoardPopulation.villages(board) : board.villages;
        for (const village of villages) attachVillage(world, village);
    }
    attachPlayerFields(world);
    if (crossing) attachPortalTravel(world, crossing);
    // Escort status remains available before the next AI scan.
    const alert = COMBAT_RADAR.get(state);
    if (alert) COMBAT_RADAR.set(world, { ...alert });
    return world;
}

export function snapshotGame(state) {
    if (worldOf(state).multiplayer) throw new Error('Multiplayer world is not a campaign save');
    const { effects, events, ...authoritative } = state;
    const snapshot = JSON.parse(JSON.stringify(authoritative));
    if (snapshot.openWorld) for (const record of snapshot.openWorld.boards) if (record) {
        delete record.effects;
        const player = record.villages.find(v => v.id === 0);
        if (player) delete player.base.jumpAim;
    }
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
    if (!Object.hasOwn(CONFIG.units, unit.type) || !UnitGrowth.isValidLevel(unit.level)) return false;
    if (unit.boss) return GIANTS[unit.giant]?.role === unit.type &&
        unit.radius === (chainSpec(unit)?.radius ?? GIANTS[unit.giant].radius * UnitGrowth.size(unit.level)) &&
        unit.maxHp === GIANTS[unit.giant].hp * UnitGrowth.power(unit.level);
    return unit.giant === undefined &&
        unit.radius === CONFIG.units[unit.type].radius * unitBodyScale(unit.level);
}
function validateUnitAltitude(unit) {
    const z = unit.z === undefined ? 0 : unit.z;
    assertFinite(z, 'unit.z', 0, Number.MAX_SAFE_INTEGER / FP);
    if (Math.abs(z * FP - Math.round(z * FP)) > 1e-6)
        throw new Error('저장된 공중 높이가 잘못되었습니다.');
    const vzFP = unit.impact?.vzFP;
    if (vzFP !== undefined) {
        const knockbackLift = CONFIG.impact.launch.maxSpeed * CONFIG.impact.launch.liftRatio;
        const leapDistance = unit.fuseEntryLeap ? CONFIG.units[unit.type]?.special?.leap?.maxDistance : 0;
        const leapLift = ActorMotion.launchSpeed(ActorMotion.jumpHeight(leapDistance ?? 0));
        const maxLift = Math.round(FP * Math.max(knockbackLift, leapLift));
        assertFinite(vzFP, 'impact.vzFP', Number.MIN_SAFE_INTEGER, maxLift);
        if (!Number.isSafeInteger(vzFP) || (z === 0 && vzFP <= 0))
            throw new Error('저장된 수직 속도가 잘못되었습니다.');
    } else if (z > 0) {
        throw new Error('저장된 공중 병력의 충격 상태가 없습니다.');
    }
}

function validateEnemyAction(unit, nextId, maxX = CONFIG.worldWidth, maxY = 1500) {
    validateUnitAltitude(unit);
    const profile = CONFIG.units[unit.type].special;
    const action = unit.special;
    if (unit.deployment !== undefined) {
        const d = unit.deployment;
        if (!d || unit.villageId == null || unit.buildingId == null || unit.type === 'worker' ||
            !UnitImpactModel.isAirborne(unit) || unit.fuseEntryLeap || action) throw new Error('저장된 병영 출격 상태가 잘못되었습니다.');
        for (const key of ['x', 'landX']) assertFinite(d[key], 'launch.' + key, 0, maxX);
        for (const key of ['y', 'landY']) assertFinite(d[key], 'launch.' + key, 0, maxY);
        assertFinite(d.z, 'launch.z', 0, 500);
        assertFinite(d.startedMs, 'launch.startedMs', 0, Number.MAX_SAFE_INTEGER);
    }
    if (unit.fuseEntryLeap !== undefined &&
        (unit.fuseEntryLeap !== true || !profile?.leap || action || !UnitImpactModel.isAirborne(unit) || unit.rewarded))
        throw new Error('저장된 자폭 도약 상태가 잘못되었습니다.');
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
            warning: [profile.tellMs, profile.chainTellMs, profile.leap?.tellMs],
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
        const speed = UnitImpactModel.isAirborne(unit) ? CONFIG.impact.launch.maxSpeed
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

// Validate a group's actual occupied cells, including offsets left and above the anchor.
// A polyomino may leave usable gaps inside its enclosing rectangle.
function validateFacilityLayout(village, scanned = false) {
    const { base, buildings } = village;
    if (!validVillageGrid(base, true) || !Array.isArray(buildings) ||
        buildings.length > base.cols * base.rows)
        throw new Error('저장된 시설 목록이 잘못되었습니다.');
    const occupied = new Set();
    const unique = new Set();
    const mounts = new Set();
    let coreCount = 0;
    function claim(col, row) {
        if (col < 0 || row < 0 || col >= base.cols || row >= base.rows)
            throw new Error('저장된 시설이 마을 밖에 있습니다.');
        const key = row * base.cols + col;
        if (occupied.has(key)) throw new Error('저장된 시설끼리 겹칩니다.');
        occupied.add(key);
    }
    for (const building of buildings) {
        if (!building || !Object.hasOwn(CONFIG.buildings, building.type))
            throw new Error('저장된 시설 정보가 잘못되었습니다.');
        const def = CONFIG.buildings[building.type];
        if (building.contacts !== undefined && (
            !(def.machine?.rotor || building.type === 'ram') || !Array.isArray(building.contacts) ||
            building.contacts.length > def.machine.hits || !building.contacts.every(id => Number.isSafeInteger(id) && id >= 0) ||
            new Set(building.contacts).size !== building.contacts.length
        )) throw new Error('Invalid machine contacts');
        if (def.machine) {
            const slot = machineSlot(building.type);
            if (mounts.has(slot)) throw new Error('기계 장착 위치가 겹칩니다.');
            mounts.add(slot);
        }
        if (def.unique) {
            if (unique.has(building.type)) throw new Error('마을에 같은 특수 시설이 두 곳 이상 있습니다.');
            unique.add(building.type);
        }
        const { col, row, w, h, cells } = building;
        if (Object.hasOwn(building, 'open')) throw new Error('사용하지 않는 건물 연결 상태입니다.');
        if (!Number.isSafeInteger(col) || !Number.isSafeInteger(row) || w !== def.w || h !== def.h)
            throw new Error('저장된 시설 배치가 잘못되었습니다.');
        if (building.type === 'core') {
            coreCount++;
            if (building.progress !== 1 || (!scanned && !squadOf(building)))
                throw new Error('저장된 코어의 일꾼 정보가 잘못되었습니다.');
        }
        if (building.type !== 'core') {
            if (!scanned && !def.squad &&
                (building.invested?.parts !== def.cost.parts || building.invested?.energy !== def.cost.energy))
                throw new Error('저장된 시설 누적 비용이 잘못되었습니다.');
            if (!scanned && def.squad &&
                (building.invested?.parts > def.cost.parts || building.invested?.energy !== def.cost.energy))
                throw new Error('저장된 병영 누적 비용이 잘못되었습니다.');
            if (!fitsRectangle(building.type, cells))
                throw new Error('저장된 시설 모양이 잘못되었습니다.');
            for (const cell of cells) claim(col + cell.col, row + cell.row);
        } else {
            if (cells !== undefined)
                throw new Error('연결할 수 없는 시설에 블록 정보가 있습니다.');
            for (let dx = 0; dx < w; dx++)
                for (let dy = 0; dy < h; dy++) claim(col + dx, row + dy);
        }
    }
    if (coreCount !== 1) throw new Error('마을마다 코어가 하나 필요합니다.');
    if (base.overclock !== undefined) {
        assertFinite(base.overclock, 'base.overclock', 0, 1);
        if (base.overclock > 0 && !buildings.some(b => b.type === 'engine' && b.progress === 1))
            throw new Error('가속 중인 마을에 완공된 엔진이 없습니다.');
    }
}

function validateFacilityState(building) {
    const def = CONFIG.buildings[building.type];
    assertRemaining(building.buildRemaining, 'building.buildRemaining', def.buildMs);
    const progress = TIME.done(building.buildRemaining)
        ? 1 : 1 - TIME.remainingMs(building.buildRemaining) / def.buildMs;
    if (building.progress !== progress) throw new Error('저장된 건설 진행률이 잘못되었습니다.');
    if (!['parts', 'energy'].every(key =>
        Number.isSafeInteger(building.invested?.[key]) && building.invested[key] >= 0))
        throw new Error('저장된 시설 투자 비용이 잘못되었습니다.');
    if (Object.hasOwn(building, 'level')) throw new Error('저장된 시설 형식이 잘못되었습니다.');
    if (building.rosterCap !== undefined) {
        const squad = def.squad ?? def.workers;
        if (!squad || !Number.isSafeInteger(building.rosterCap) ||
            building.rosterCap < 1 || building.rosterCap > squad.capacity)
            throw new Error('저장된 시설 편성 상한이 잘못되었습니다.');
    }
    const { weapon } = building;
    if (!def.weapon) {
        if (weapon !== undefined) throw new Error('포탑이 아닌 시설에 발사 정보가 있습니다.');
        return;
    }
    if (!Number.isInteger(weapon?.fireAcc) || (progress < 1 && weapon.fireAcc !== 0))
        throw new Error('저장된 포탑 정보가 잘못되었습니다.');
    assertFinite(weapon.fireAcc, 'building.weapon.fireAcc', 0,
        TIME.start(def.weapon.intervalMs) + TIME.start(1000) / CONFIG.tickRate - 1);
    assertFinite(weapon.dir, 'building.weapon.dir', -Math.PI, Math.PI);
}

function validateRadarScan(building, board, world, owner) {
    const { scan, nextScanTick } = building;
    if (scan === undefined && nextScanTick === undefined) return;
    const def = CONFIG.buildings[building.type];
    if (!def.scanIntervalMs || building.progress !== 1 || !Number.isSafeInteger(nextScanTick) ||
        nextScanTick < 0 || nextScanTick > world.tick + Math.ceil(def.scanIntervalMs / TIME.stepMs))
        throw new Error('저장된 레이더 주기가 잘못되었습니다.');
    if (scan === undefined) return;
    const boardId = board.boardId;
    if (!scan || scan.boardId !== boardId || !Number.isSafeInteger(scan.tick) ||
        scan.tick < 0 || scan.tick > world.tick || scan.tick >= nextScanTick)
        throw new Error('저장된 레이더 탐지 시점이 잘못되었습니다.');
    const deposits = surveyedDeposits(world, boardId, scan);
    if (!Array.isArray(scan.deposits) || scan.deposits.length !== deposits.length ||
        !Array.isArray(scan.villages) || scan.villages.length > RADAR_LIMITS.villages ||
        !Array.isArray(scan.threats) || scan.threats.length > RADAR_LIMITS.threats)
        throw new Error('저장된 레이더 신호 목록이 잘못되었습니다.');
    // The last scan survives power loss. Stock and enemy locations may be stale.
    for (const [i, reading] of scan.deposits.entries()) {
        const spot = deposits[i];
        if (!reading || reading.x !== spot.x || reading.y !== spot.y)
            throw new Error('저장된 광맥 신호가 잘못되었습니다.');
        if (reading.parts !== null || !world.multiplayer?.region)
            assertFinite(reading.parts, 'radar.parts', 0, spot.max);
    }
    for (const point of [scan, ...scan.villages, ...scan.threats]) {
        assertFinite(point?.x, 'radar.x', 0, OPEN_WORLD.boardSize);
        assertFinite(point?.y, 'radar.y', 0, OPEN_WORLD.boardSize);
    }
    if (rulesOf(world).localRadar) {
        const seen = new Set();
        for (const point of scan.villages) {
            const { id, cols, rows, style, layout, villageSlot, fighting } = point;
            if (!Number.isSafeInteger(id) || id < 0 || id > world.nextId || id === owner.id ||
                seen.has(id) || !inScanRange(scan, point) || (fighting !== undefined && fighting !== true))
                throw new Error('저장된 레이더 마을 정보가 잘못되었습니다.');
            seen.add(id);
            if (point.identity !== undefined && (!VillageIdentity.isValid(point.identity) || villageSlot == null ||
                point.identity.code !== VillageIdentity.create(world.seed, boardId, villageSlot, point.identity.generation).code))
                throw new Error('저장된 마을 표식이 잘못되었습니다.');
            if (owner.villageSlot != null) {
                assertFinite(point.power, 'radar.power', 0, Number.MAX_SAFE_INTEGER);
                continue;
            }
            if (villageSlot !== undefined && (!Number.isSafeInteger(villageSlot) ||
                !CampaignBoards.definition(world, boardId).villages[villageSlot]))
                throw new Error('저장된 레이더 관측 정보가 잘못되었습니다.');
            if (!Object.hasOwn(SETTLEMENT_STYLES, style) || !Array.isArray(layout) ||
                !Number.isSafeInteger(cols) || !Number.isSafeInteger(rows) ||
                layout.length > cols * rows || layout.some(b => b?.progress !== 1))
                throw new Error('저장된 마을 정찰 정보가 잘못되었습니다.');
            const base = { cols, rows, compactGrid: true, stage: SettlementProfile.grid(getVillageLevel({cols})).stage };
            validateFacilityLayout({ base, buildings: layout }, true);
        }
    }
    if (scan.threats.some(signal => typeof signal.boss !== 'boolean' ||
        (signal.boss
            ? !GIANTS[signal.giant] || !Number.isSafeInteger(signal.habitat) ||
                signal.habitat < 0 || signal.habitat >= 4
            : signal.giant !== undefined || signal.habitat !== undefined)))
        throw new Error('저장된 적 신호가 잘못되었습니다.');
}

function validateOrbit(village, nextId) {
    const orbit = village.base.orbit;
    if (orbit === undefined) return;
    const count = village.buildings.filter(b => b.type === 'orbit' && b.progress === 1).length;
    const weapon = CONFIG.buildings.orbit.weapon;
    const orbs = count * weapon.count;
    if (!orbit || !count || !Number.isFinite(orbit.phase) || orbit.phase < 0 || orbit.phase >= 1 ||
        !Number.isFinite(orbit.clearance) || orbit.clearance < weapon.orbRadius || orbit.clearance > weapon.range ||
        (orbit.speed !== undefined && (!Number.isFinite(orbit.speed) || orbit.speed < weapon.idleSpeed || orbit.speed > weapon.activeSpeed)) ||
        (orbit.radialVelocity !== undefined && (!Number.isFinite(orbit.radialVelocity) ||
            Math.abs(orbit.radialVelocity) > (weapon.range - weapon.orbRadius) * 1000 / weapon.radiusResponseMs)) ||
        orbit.count !== orbs || typeof orbit.enemyNearby !== 'boolean' ||
        !Array.isArray(orbit.powered) || orbit.powered.length !== count ||
        orbit.powered.some(flag => typeof flag !== 'boolean') ||
        orbit.activeCount !== orbit.powered.filter(Boolean).length ||
        orbit.fast !== (orbit.activeCount > 0) || (orbit.fast && !orbit.enemyNearby) ||
        !Array.isArray(orbit.contacts) || orbit.contacts.length !== orbs)
        throw new Error('저장된 공전 상태가 잘못되었습니다.');
    for (const ids of orbit.contacts) {
        // A target may have died on this tick. Its identifier remains until separation.
        if (!Array.isArray(ids) || ids.some(id => !Number.isSafeInteger(id) || id < 0 || id > nextId) ||
            new Set(ids).size !== ids.length)
            throw new Error('저장된 공전 접촉 기록이 잘못되었습니다.');
    }
}

function validateTurretShot(shot, weapon, world) {
    const { kind } = weapon;
    const swarm = kind === 'swarm';
    const lob = kind === 'lob';
    if ((!swarm && !lob && kind !== 'diode') || !validLaunchDeck(shot.launchDeck) ||
        shot.special !== undefined || shot.damage !== weapon.damage || shot.radius !== TURRET_PROJECTILE.radius ||
        (shot.targetId !== null && (!Number.isSafeInteger(shot.targetId) ||
            shot.targetId < 0 || shot.targetId > world.nextId)))
        throw new Error('저장된 시설 공격 정보가 잘못되었습니다.');
    for (const key of ['x', 'y', 'tx', 'ty', 'originX', 'originY'])
        assertFinite(shot[key], 'projectile.' + key, 0, OPEN_WORLD.boardSize);
    // A compact deck may expand between selecting the salvo and launching its last slot.
    const extra = swarm ? (weapon.count - 1) * VILLAGE_CELL.width : 0;
    assertFinite(shot.startDistance, 'projectile.startDistance', 0, weapon.range + extra + 1 / FP);
    assertFinite(shot.ageMs, 'projectile.ageMs', 0, Number.MAX_SAFE_INTEGER);
    if (!Number.isFinite(shot.durationMs) || shot.ageMs >= shot.durationMs)
        throw new Error('저장된 발사체 시간이 잘못되었습니다.');
    if (swarm) {
        if (!Number.isSafeInteger(shot.salvoId) || shot.salvoId <= 0 || shot.salvoId > shot.id ||
            !Number.isInteger(shot.slot) || shot.slot < 0 || shot.slot >= weapon.count ||
            shot.delayMs !== shot.slot * weapon.staggerMs ||
            shot.durationMs !== weapon.flightMs + shot.delayMs || shot.speed !== weapon.speed)
            throw new Error('저장된 유도탄 연속 발사 상태가 잘못되었습니다.');
        assertFinite(shot.z, 'projectile.z', 0, weapon.hoverHeight);
    } else if (shot.salvoId !== undefined || shot.slot !== undefined || shot.delayMs !== undefined) {
        throw new Error('연속 발사 정보가 잘못된 발사체에 있습니다.');
    } else if (lob) {
        if (shot.targetId !== null || shot.durationMs !== weapon.flightMs || shot.speed !== 0)
            throw new Error('저장된 포격포 착탄 정보가 잘못되었습니다.');
        assertFinite(shot.z, 'projectile.z', 0, weapon.arcHeight);
    } else if (shot.speed !== TURRET_PROJECTILE.diodeSpeed ||
        shot.durationMs !== Math.ceil(weapon.range * 1000 / shot.speed) + TURRET_PROJECTILE.flightSlackMs) {
        throw new Error('저장된 다이오드 발사체가 잘못되었습니다.');
    }
}

// Active and sleeping residents share a single roster per facility.
function validateVillageMotion({ base, order }, player) {
    for (const ms of [base.joinedAtMs, base.nextPressureRaidMs])
        if (ms !== undefined && (!Number.isSafeInteger(ms) || ms < 0))
            throw new Error('잘못된 마을 생존 공세 시간');
    const speedLimit = 2 * OPEN_WORLD.boardSize * 1000 / TIME.stepMs;
    if (base.jumpAim !== undefined) {
        const aim = base.jumpAim;
        assertFinite(aim?.x, 'jumpAim.x', 0, OPEN_WORLD.boardSize);
        assertFinite(aim?.y, 'jumpAim.y', 0, OPEN_WORLD.boardSize);
        assertFinite(aim?.startedMs, 'jumpAim.startedMs', 0, Number.MAX_SAFE_INTEGER);
        if (player ? aim.heldMs !== undefined || aim.releaseAtMs !== undefined :
            !validChargeDuration(aim.heldMs) || aim.releaseAtMs !== aim.startedMs + aim.heldMs)
            throw new Error('저장된 AI 점프 준비가 잘못되었습니다.');
    }
    for (const motion of [base.jump, base.recoil]) {
        if (motion === undefined) continue;
        assertFinite(motion?.vx, 'base.vx', -speedLimit, speedLimit);
        assertFinite(motion?.vy, 'base.vy', -speedLimit, speedLimit);
    }
    if (base.jump !== undefined) {
        assertFinite(base.jump.startedMs, 'base.jump.startedMs', 0, Number.MAX_SAFE_INTEGER);
        if (base.jump.distance !== undefined)
            assertFinite(base.jump.distance, 'base.jump.distance', 0, OPEN_WORLD.boardSize);
        if (base.jump.vertical !== undefined) {
            const { atMs, z, vz } = base.jump.vertical;
            assertFinite(atMs, 'base.jump.vertical.atMs', base.jump.startedMs, Number.MAX_SAFE_INTEGER);
            assertFinite(z, 'base.jump.vertical.z', 0, OPEN_WORLD.boardSize);
            assertFinite(vz, 'base.jump.vertical.vz', -speedLimit, speedLimit);
            if (base.jump.vertical.supported !== undefined && typeof base.jump.vertical.supported !== 'boolean')
                throw new Error('저장된 마을 지지 상태가 잘못되었습니다.');
        }
    }
    if (base.jumpReadyMs !== undefined)
        assertFinite(base.jumpReadyMs, 'base.jumpReadyMs', 0, Number.MAX_SAFE_INTEGER);
    if (base.turnBlockedMs !== undefined)
        assertFinite(base.turnBlockedMs, 'base.turnBlockedMs', 0, VILLAGE_TURN_STALL_MS);
    if (order.targetPart != null && !validPart(order.targetPart)) throw Error('잘못된 공격 마디입니다.');
    if (base.target?.march !== undefined && (base.target.march !== true || order.type !== 'attack'))
        throw new Error('저장된 행군 명령이 잘못되었습니다.');
    const plan = base.turnRecovery;
    if (plan === undefined) return;
    if (!base.target || !Number.isInteger(plan?.used) || plan.used < 1 || plan.used > MAX_TURN_RECOVERIES)
        throw new Error('저장된 우회 횟수가 잘못되었습니다.');
    if (plan.steps === undefined) return;
    if (!Array.isArray(plan.steps) || !Number.isInteger(plan.index) ||
        plan.index < 0 || plan.index >= plan.steps.length)
        throw new Error('저장된 우회 경로가 잘못되었습니다.');
    for (const step of plan.steps) {
        assertFinite(step?.x, 'turn.x', 0, OPEN_WORLD.boardSize);
        assertFinite(step?.y, 'turn.y', 0, OPEN_WORLD.boardSize);
        assertFinite(step?.heading, 'turn.heading', -Math.PI, Math.PI);
    }
}
function validateStudyDeck({ cols, rows, buildings }) {
    const base = { cols, rows, compactGrid: true, stage: SettlementProfile.grid(getVillageLevel({cols})).stage };
    const layout = buildings.map(b => {
        const { w, h } = CONFIG.buildings[b.type];
        return { ...b, w, h, progress: 1 };
    });
    validateFacilityLayout({ base, buildings: layout }, true);
}

function validBoardFaction(id, board) {
    return id === WILD_FACTION || id === GUARD_FACTION || MULTIPLAYER_PLAYER_FACTIONS.includes(id) ||
        (Number.isSafeInteger(id) && id >= villageFaction(0) &&
            id < villageFaction(board?.ecology?.villageSlots.length ?? 0));
}
function validateSquads(villages, units, shots, board, world, partialBoard = false) {
    const facilities = new Map();
    const players = new Set(CampaignBoards.playerIds(world));
    const factions = new Set();
    for (const village of villages) {
        const id = village.factionId;
        const validOwner = players.has(village.id)
            ? MULTIPLAYER_PLAYER_FACTIONS.includes(id)
            : village.stronghold
                ? id === GUARD_FACTION && village.villageSlot == null
                : Number.isSafeInteger(village.villageSlot) && id === villageFaction(village.villageSlot) &&
                    board.ecology.villageSlots[village.villageSlot]?.entityId === village.id;
        if (!validOwner || factions.has(id) || village.base?.factionId !== id)
            throw new Error('저장된 마을 소속이 잘못되었습니다.');
        factions.add(id);
        if (players.has(village.id) ? !validChallenges(village.stats?.challenges, world.tick) :
            village.stats?.challenges !== undefined) throw new Error('도전 과제 기록이 잘못되었습니다.');
        validateFacilityLayout(village);
        if (village.stats?.challenges && !validFieldMemory(village.stats.challenges.memory))
            throw new Error('Invalid field challenge memory');
        validateVillageMotion(village, players.has(village.id));
        if (players.has(village.id) ? village.brain !== undefined : !validBrain(village.brain, village.base))
            throw new Error('저장된 마을 AI 정보가 잘못되었습니다.');
        if (village.brain?.study !== undefined &&
            (!rulesOf(world).fieldStudy || !validStudy(village.brain.study, world, validateStudyDeck)))
            throw new Error('저장된 교전 예측 정보가 잘못되었습니다.');
        validateOrbit(village, world.nextId);
        for (const building of village.buildings) {
            if (!Number.isSafeInteger(building.id) || building.id <= 0 || facilities.has(building.id))
                throw new Error('저장된 시설 정보가 잘못되었습니다.');
            if (!isUnlocked(village, building.type)) throw new Error('아직 해금되지 않은 시설입니다.');
            validateFacilityState(building);
            validateRadarScan(building, board, world, village);
            if (building.lastPickupTick !== undefined && (building.type !== 'magnet' || building.progress !== 1 ||
                !Number.isSafeInteger(building.lastPickupTick) || building.lastPickupTick < 0 ||
                building.lastPickupTick > world.tick))
                throw new Error('전자석 회수 시각이 잘못되었습니다.');
            const squad = squadOf(building);
            facilities.set(building.id, { village, building, squad, count: 0 });
            if (!squad) {
                if (building.replenishMs !== undefined)
                    throw new Error('부대가 없는 시설에 충원 정보가 있습니다.');
                continue;
            }
            assertFinite(building.replenishMs, 'building.replenishMs', 0, SQUAD_REFILL_MS);
            if (building.progress !== 1 && building.replenishMs !== 0)
                throw new Error('공사 중인 시설의 충원 시간이 잘못되었습니다.');
        }
        if (capacity(village, true) > MAX_RESERVED_VILLAGE_UNITS)
            throw new Error('저장된 부대 편성이 잘못되었습니다.');
    }
    // A turret dismantled after firing must not retain the old type's projectiles.
    for (const shot of shots) {
        if (shot.targetLink != null && !validPart(shot.targetLink)) throw Error('잘못된 표적 마디입니다.');
        if (!validBoardFaction(shot.factionId, board))
            throw new Error('저장된 발사체 소속이 잘못되었습니다.');
        if (shot.turret === undefined) {
            if (shot.buildingId !== undefined || shot.salvoId !== undefined || shot.slot !== undefined)
                throw new Error('소속 시설이 없는 포탑 발사체입니다.');
            continue;
        }
        const weapon = CONFIG.buildings[shot.turret]?.weapon;
        const owner = facilities.get(shot.buildingId);
        if (!weapon || !Number.isSafeInteger(shot.buildingId) || shot.buildingId <= 0 ||
            (!owner && (!partialBoard || villages.some(v => v.id === shot.sourceId))) ||
            (owner && (owner.building.type !== shot.turret || owner.building.progress !== 1 ||
                owner.village.id !== shot.sourceId || owner.village.factionId !== shot.factionId)))
            throw new Error('저장된 포탑 발사체가 잘못되었습니다.');
        validateTurretShot(shot, weapon, world);
    }
    let deposits;
    for (const unit of units) {
        if (!validChain(unit,chainSpec(unit),OPEN_WORLD.boardSize,OPEN_WORLD.boardSize)) throw Error('잘못된 연결 몸체입니다.');
        if (!validCombatMarks(unit,world.tick)) throw new Error('도전 과제 전투 기록이 잘못되었습니다.');
        if (!validBoardFaction(unit.factionId, board) || unit.side !== (unit.factionId === 0 ? 0 : 1))
            throw new Error('저장된 유닛 소속이 잘못되었습니다.');
        if (unit.miningAcc !== undefined) {
            deposits ??= new Map(board.nodes.filter(n => n.deposit != null).map(n => [n.id, n]));
            const node = deposits.get(unit.nodeId);
            if (unit.type !== 'worker' || unit.villageId == null || unit.carry !== 0 ||
                !node?.carriers?.includes(unit.id) || !Number.isInteger(unit.miningAcc) ||
                unit.miningAcc < 0 || unit.miningAcc >= TIME.start(CONFIG.economy.mineMs))
                throw new Error('저장된 일꾼의 채굴 정보가 잘못되었습니다.');
        }
        if (unit.villageId == null) {
            if (unit.buildingId != null) throw new Error('야전 유닛에 소속 시설이 지정되었습니다.');
            continue;
        }
        const owner = facilities.get(unit.buildingId);
        if (!owner?.squad || owner.village.id !== unit.villageId ||
            owner.village.factionId !== unit.factionId || owner.building.progress !== 1 ||
            owner.squad.type !== unit.type || unit.level !== 1)
            throw new Error('저장된 유닛의 소속 시설이 잘못되었습니다.');
        if (unit.maxHp !== unitMaxHp(unit.type, unit.level) ||
            !validLeveledUnit(unit)) throw new Error('저장된 부대의 능력치가 잘못되었습니다.');
        assertFinite(unit.hp, 'unit.hp', 0, unit.maxHp);
        if (unit.hp > 0 && ++owner.count > owner.squad.capacity)
            throw new Error('저장된 시설의 부대 인원이 초과되었습니다.');
    }
}

function validateSnapshot(snapshot) {
    const maxX = OPEN_WORLD.boardSize;
    const maxY = OPEN_WORLD.boardSize;
    if (!['playing', 'defeat'].includes(snapshot.status))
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
    assertFinite(snapshot.base?.hp, 'base.hp', 0, Number.MAX_SAFE_INTEGER);
    assertFinite(snapshot.base?.maxHp, 'base.maxHp', 1, Number.MAX_SAFE_INTEGER);
    if (
        !validVillageGrid(snapshot.base, true)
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
            ![0, 1].includes(unit.side)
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
        if (unit.loot !== undefined) assertFinite(unit.loot, 'unit.loot', 0, Number.MAX_SAFE_INTEGER);
        if (unit.slowRemaining !== undefined) {
            assertFinite(unit.slowRemaining, 'unit.slowRemaining', 0, TIME.start(COIL.slowMs));
            if (!Number.isInteger(unit.slowRemaining))
                throw new Error('저장된 감속 시간이 잘못되었습니다.');
        }
        if ((unit.boss !== undefined || unit.giant !== undefined || unit.bossAction !== undefined || unit.bossCooldowns !== undefined || unit.exposedMs !== undefined) && (
            unit.boss !== true || !snapshot.openWorld || unit.villageId !== null || unit.factionId !== WILD_FACTION ||
            !GIANTS[unit.giant] || GIANTS[unit.giant].role !== unit.type ||
            !validBossPatterns(unit, bossPatternsFor(unit), TIME, maxX, maxY)
        )) throw new Error('저장된 대형 보스가 잘못되었습니다.');
        if (!validChain(unit,chainSpec(unit),maxX,maxY)) throw Error('잘못된 연결 몸체입니다.');
        if (!validLeveledUnit(unit)) throw new Error('저장된 유닛 레벨이 잘못되었습니다.');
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
        if (!validCargoMarks(unit)) throw new Error('Invalid challenge cargo');
        if (unit.coreLoot !== undefined && (unit.coreLoot !== true || unit.type !== 'worker' || unit.carry <= 0))
            throw new Error('저장된 코어 운반 정보가 잘못되었습니다.');
        if (!Number.isInteger(unit.fireAcc)) throw new Error('저장된 공격 주기가 잘못되었습니다.');
        for (const key of ['dir', 'homeX', 'homeY', 'hitMs', 'attackMs', 'carry'])
            assertFinite(unit[key], `unit.${key}`, key === 'dir' ? -100 : 0, 1000000);
    }
    for (const node of snapshot.nodes) {
        if (!validCargoMarks(node)) throw new Error('Invalid challenge crate');
        if (node.fallenId !== undefined && (!node.coreLoot || !Number.isSafeInteger(node.fallenId) ||
            node.fallenId <= 0 || node.fallenId >= node.id))
            throw new Error('격파된 마을의 기록을 확인할 수 없어요.');
        if (node.coreLoot !== undefined && (node.coreLoot !== true || node.deposit !== undefined ||
            node.force !== 1 || node.parts !== node.originalParts || node.carriers?.length > 1))
            throw new Error('저장된 코어 보상이 잘못되었습니다.');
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
    if (snapshot.base.target) {
        assertFinite(snapshot.base.target.x, 'base.target.x', 0, maxX);
        assertFinite(snapshot.base.target.y, 'base.target.y', 0, maxY);
    }
    if (
        !snapshot.order ||
        !snapshot.stats
    )
        throw new Error('저장 데이터의 필수 항목이 없습니다.');
    if (!['follow', 'attack'].includes(snapshot.order.type))
        throw new Error('저장된 유닛 명령이 잘못되었습니다.');
    assertFinite(snapshot.order.x, 'order.x', 0, maxX);
    assertFinite(snapshot.order.y, 'order.y', 0, maxY);
    for (const key of ['kills', 'losses', 'partsCollected', 'produced'])
        assertFinite(snapshot.stats[key], `stats.${key}`, 0, 1000000000);
    const lob = CONFIG.units.artillery.special;
    for (const projectile of snapshot.projectiles) {
        if (projectile.targetLink != null && !validPart(projectile.targetLink)) throw Error('잘못된 표적 마디입니다.');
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
        if (projectile.special !== undefined) {
            if (
                projectile.special !== 'artillery' ||
                projectile.targetId !== null ||
                projectile.turret !== undefined ||
                projectile.durationMs !== lob.flightMs ||
                projectile.blastRadius !== lob.blastRadius ||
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
    for (const key of ['recallRemaining', 'aiAcc', 'powerAcc']) {
        assertFinite(snapshot[key], key, 0, 1000000000);
        if (!Number.isInteger(snapshot[key]))
            throw new Error('저장된 시간 누적값이 잘못되었습니다.');
    }
}

function validateCombatAlerts(world) {
    const alerts = world.combatAlerts;
    if (alerts === undefined) return;
    if (!alerts || typeof alerts !== 'object' || Array.isArray(alerts)) throw new Error('저장된 전투 경계 상태가 잘못되었습니다.');
    const map = rulesOf(world).singleBoard ? getWorldMap(world) : CAMPAIGN_MAP;
    const campaignSize = CampaignBoards.isOpen(world) ? OPEN_WORLD.boardSize : null;
    const record = CampaignBoards.isOpen(world) ? CampaignBoards.record(world) : null;
    for (const [key, alert] of Object.entries(alerts)) {
        const known = key.startsWith('camp:') ? Object.hasOwn(CONFIG.camps, key.slice(5))
            : /^loose:[0-5]$/.test(key) || (key.startsWith('village:') && (record ? BoardPopulation.villages(record) : world.villages).some(v => 'village:' + v.id === key))
                || (record && key.startsWith('spawn:') && Number.isInteger(Number(key.slice(6))) && !!record.ecology.habitats[Number(key.slice(6))]);
        if (!known || !alert || !validBoardFaction(alert.factionId, record) ||
            (alert.sourceId !== null && (!Number.isSafeInteger(alert.sourceId) || alert.sourceId < 0 || alert.sourceId > world.nextId)) ||
            !Number.isSafeInteger(alert.expiresMs) || alert.expiresMs < 0 ||
            alert.expiresMs > world.elapsedMs + COMBAT_AI.responseMs)
            throw new Error('저장된 전투 경계 상태가 잘못되었습니다.');
        assertFinite(alert.x, 'combatAlert.x', 0, campaignSize ?? map.width);
        assertFinite(alert.y, 'combatAlert.y', 0, campaignSize ?? map.height);
    }
}

function restoreOpenCampaign(snapshot) {
    const state = JSON.parse(JSON.stringify(snapshot)), data = state.openWorld;
    const fail = () => { throw new Error('대형 원정 저장 데이터 오류'); };
    if (state.mode !== 'campaign' || data?.generationVersion !== CAMPAIGN_TERRAIN_GENERATION ||
        !Array.isArray(data.boards) || data.boards.length !== CONFIG.boards.length ||
        !Number.isInteger(data.currentBoardId) || !data.boards[data.currentBoardId] ||
        !['playing','defeat'].includes(state.status) ||
        !Number.isSafeInteger(state.tick) || state.tick<0 || state.elapsedMs !== TIME.tickToMs(state.tick) ||
        !Number.isSafeInteger(state.nextId) || state.nextId<0 ||
        state.unlockedBoard !== CONFIG.boards.length-1) fail();
    const player = data.boards[data.currentBoardId].villages?.find(v => v.id === 0);
    if (!player || state.identity !== undefined || (state.defeatedBy !== undefined &&
        (state.status !== 'defeat' || !VillageIdentity.isValid(state.defeatedBy) || !state.defeatedBy.rivalry))) fail();
    if (player.base?.rebuildUntilMs !== undefined)
        assertFinite(player.base.rebuildUntilMs, 'base.rebuildUntilMs', 0, state.elapsedMs + REBUILD_ESCAPE_MS);
    const initialized = data.boards.flatMap((record,id) => record ? [id] : []);
    if (!Array.isArray(state.openedRegions) || state.openedRegions.length !== initialized.length ||
        initialized.some(id => !state.openedRegions.includes(id)) ||
        !Array.isArray(state.clearedRegions) || new Set(state.clearedRegions).size !== state.clearedRegions.length ||
        state.clearedRegions.some(id => !Number.isInteger(id) || id<0 || id>=CONFIG.boards.length)) fail();
    CampaignBoards.for(state).attach(CONFIG);
    attachPlayerFields(state,player);
    state.events = [];
    const ids = new Set();
    const register = id => { if (!Number.isSafeInteger(id) || id<0 || id>state.nextId || ids.has(id)) fail(); ids.add(id); };
    const deadline = n => Number.isSafeInteger(n) && n>=0;
    const fogWords = Math.ceil((OPEN_WORLD.boardSize/OPEN_WORLD.fogCell)**2/32);
    for (const id of initialized) CampaignBoards.for(state).withBoard(id,() => {
        const record = CampaignBoards.record(state), def = CampaignBoards.definition(state), ec = record.ecology;
        if (record.boardId !== id || !Array.isArray(record.units) || !Array.isArray(record.nodes) ||
            !Array.isArray(record.villages) || !Array.isArray(record.projectiles) ||
            !ec || !Array.isArray(ec.habitats) || ec.habitats.length !== def.habitats.length ||
            !Array.isArray(ec.villageSlots) || ec.villageSlots.length !== def.villages.length ||
            !validEncounter(ec, state.elapsedMs, id) || !ec.sleeping || typeof ec.sleeping !== 'object' || Array.isArray(ec.sleeping) ||
            !Array.isArray(ec.dormantVillages) || !Array.isArray(ec.dormantProjectiles) ||
            ec.dormantVillages.some((entry) => !entry?.village || entry.village.id === 0 ||
                !Array.isArray(entry.units) || entry.units.some((u) => u.villageId !== entry.village.id ||
                    (u.type === 'worker' && u.nodeId != null))) ||
            !Array.isArray(ec.discovered) || ec.discovered.length !== fogWords ||
            ec.discovered.some(n => !Number.isInteger(n) || n<0 || n>0xffffffff)) fail();
        if (!validVillageNews(record, state.tick)) fail();
        record.effects = [];
        const units = BoardPopulation.units(record), byId = new Map(units.map(u=>[u.id,u]));
        const villages = BoardPopulation.villages(record), shots = BoardPopulation.projectiles(record);
        validateSquads(villages, units, shots, record, state);
        const owners = new Map(villages.map(v=>[v.id,v]));
        const dormantIds = new Set(ec.dormantVillages.map((entry) => entry.village.id));
        if (record.units.some((u) => dormantIds.has(u.villageId))) fail();
        const slots = new Set();
        for (const v of villages) {
            register(v.id);
            if (!v.base.compactGrid) fail();
            if (v.villageSlot == null && v.identity !== undefined) fail();
            if (v !== player) {
                if (v.lastFieldTick !== undefined && (!deadline(v.lastFieldTick) || v.lastFieldTick > state.tick)) fail();
                if (v.stronghold ? v.villageSlot != null : !def.villages[v.villageSlot]) fail();
                const profile = v.stronghold ? SettlementProfile.forCamp(id, 3, 0, state.seed)
                    : SettlementProfile.forSite(id, def.villages[v.villageSlot], state.seed);
                if ((v.opening === true) !== Boolean(profile.opening) ||
                    v.style !== SettlementProfile.styleOf(v.buildings, v.brain.style) ||
                    v.brain.seed !== profile.layoutSeed ||
                    v.brain.limit !== growthLimit(profile, v.brain.style, v.stronghold || profile.opening) ||
                    (v.stronghold && (v.base.cols !== profile.cols || v.base.rows !== profile.rows)) ||
                    v.base.cols < profile.cols || v.base.rows < profile.rows ||
                    (profile.opening
                        ? v.base.cols !== profile.cols || v.base.rows !== profile.rows ||
                            v.base.maxHp !== profile.coreHp || v.buildings.length !== 3 ||
                            v.buildings[0].type !== 'core' || v.buildings[1].type !== 'barracks' ||
                            v.buildings[1].rosterCap !== 5 || v.buildings[2].type !== 'socket'
                        : v.buildings.some(b => b.rosterCap !== undefined)) ||
                    (v.pendingRoster !== undefined && (v.pendingRoster !== true ||
                        units.some(u => u.villageId === v.id)))) fail();
            }
            if ((v.id===0)!==(v===player) || (v.id===0 && id!==data.currentBoardId) ||
                v.boardId!==id || v.base.boardId!==id || v.base.id!==v.id ||
                (v === player && v.factionId !== 0) || !Array.isArray(v.buildings) ||
                VILLAGE_FIELDS.some(k=>!Object.hasOwn(v,k))) fail();
            if (v.villageSlot !== undefined) {
                const slot=ec.villageSlots[v.villageSlot];
                if (!slot || slot.entityId!==v.id || slots.has(v.villageSlot)) fail();
                const identity = VillageIdentity.create(state.seed, id, v.villageSlot, slot.sequence - 1);
                // Older saves have no historical counters. Never infer victories
                // from unit kills or inherit the previous occupant’s record.
                if (v.identity === undefined) v.identity = identity;
                if (!VillageIdentity.isValid(v.identity) || v.identity.code !== identity.code ||
                    v.identity.generation !== identity.generation) fail();
                v.name = VillageIdentity.nameOf(v.identity);
                slots.add(v.villageSlot);
            }
            for (const building of v.buildings) register(building.id);
            validateSnapshot({...state,...v,openWorld:data,aiAcc:record.aiAcc,units:[],nodes:[],projectiles:[],boardDepositDefs:def.deposits});
            attachVillage(state,v);
        }
        for (const u of units) {
            register(u.id);
            const owner=owners.get(u.villageId);
            const detachedCorpse = isAirborneCorpse(u) && !u.spawnOrigin;
            if (u.boardId!==id || u.hp>u.maxHp ||
                (u.villageId!==null
                    ? (!owner || owner.factionId!==u.factionId || u.spawnOrigin)
                    : (!detachedCorpse && (!u.spawnOrigin || u.factionId!==WILD_FACTION)))) fail();
        }
        for (const [key,list] of Object.entries(ec.sleeping)) {
            if (!Array.isArray(list)) fail();
            for (const u of list) if ((!u.spawnOrigin && !isAirborneCorpse(u)) ||
                (u.hp <= 0 && !awaitingFuseBurst(u) && !isAirborneCorpse(u)) ||
                String(EcologyGrid.chunk(u.x,u.y))!==key) fail();
        }
        let occupied=0;
        ec.habitats.forEach((habitat,index)=>{
            const template=def.habitats[index];
            if (habitat.id!==index || habitat.zoneId!==template.zoneId || habitat.giant!==template.giant ||
                habitat.home?.x!==template.home.x || habitat.home?.y!==template.home.y ||
                !deadline(habitat.generation) || !deadline(habitat.attempt) || !deadline(habitat.dueMs)) fail();
            if (habitat.entityId===null) {
                // Never spawned yet, or dead and waiting out the respawn.
                if (habitat.generation && !habitat.dueMs) fail();
                return;
            }
            if (!habitat.generation) fail();
            const u=byId.get(habitat.entityId), o=u?.spawnOrigin;
            if (!u || !o || !u.boss || u.giant!==template.giant || u.level!==template.level ||
                o.boardId!==id || o.zoneId!==habitat.zoneId || o.habitatId!==habitat.id ||
                o.generation!==habitat.generation || habitat.dueMs!==0 ||
                (u.hp<=0 && !awaitingFuseBurst(u))) fail();
            occupied++;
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
        validateSnapshot({...state,...player,openWorld:data,buildings:[],units,nodes:record.nodes,projectiles:shots,
            aiAcc:record.aiAcc,boardDepositDefs:def.deposits});
        for (const unit of units) unit.z ??= 0;
        validateCombatAlerts(state);
        restoreWorkerAssignments(state);
    });
    return state;
}
export function isOutdatedCampaignSave(snapshot) {
    return !!snapshot && snapshot.mode === 'campaign' &&
        (snapshot.schema !== SAVE_FORMAT ||
            snapshot.openWorld?.generationVersion !== CAMPAIGN_TERRAIN_GENERATION);
}
export function restoreGame(snapshot) {
    if (isOutdatedCampaignSave(snapshot)) throw new Error(OUTDATED_SAVE);
    if (snapshot?.mode !== 'campaign') throw new Error('지원하지 않는 저장 형식입니다.');
    return restoreOpenCampaign(snapshot);
}
