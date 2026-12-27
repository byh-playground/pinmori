import { SQUAD_BUILDINGS, UNIT_BASE, UNIT_STATS, CampaignContent } from './content.js';
import { ActorMotion } from './actor-motion.js';
import { MACHINE_BUILDINGS } from './machines.js';
import { MULTIPLAYER_TICK_MS } from './multiplayer-protocol.js';
import { tickTime } from './simulation-sdk.js';
import { OPEN_WORLD } from './world-ecology.js';

class PatrolRoster {
    static ranked(board, x, y, [melee, shields, ranged], loot) {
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

    static themed(board, x, y, groups, loot) {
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
}

export const TIMING = Object.freeze({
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

class SocketRecipe {
    static for(type,parts) {
        return {
            w: 1,
            h: 1,
            cost: { parts, energy: 0 },
            buildMs: 4000,
            patternOnly: type !== 'socket',
        };
    }
}

export const CONFIG = new CampaignContent({
    timing: TIMING,
    tickRate: 1000 / TIMING.simulationStepMs,
    seed: 271828,
    version: '0.74.16',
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
            ...SocketRecipe.for('socket', 50),
            name: '다이오드',
            description: '남은 체력이 가장 낮은 적부터 공격합니다.',
            color: '#eed07a',
            weapon: { kind: 'diode', range: 400, damage: 10, intervalMs: 1000, energy: 1 },
        },
        orbit: {
            ...SocketRecipe.for('orbit', 100),
            name: '궤도 회전기',
            description: '구체가 마을 둘레를 돌며 가까운 적에 맞춰 궤도를 조절합니다. 전류를 써서 가속하고 밀어냅니다.',
            color: '#64ecff',
            weapon: { kind: 'orbit', range: 150, mass: 2, intervalMs: 1000, energy: 1,
                idleSpeed: 80, activeSpeed: 320, idleClearance: 35, orbRadius: 14, count: 2,
                spinUpMs: 240, coastMs: 360, radiusResponseMs: 240 },
        },
        generator: {
            ...SocketRecipe.for('generator', 150),
            name: '발전소',
            description: '전류를 생산하고 저장 용량을 늘립니다.',
            storageCapacity: 100,
            powerPerSecond: 5,
            color: '#64c8b2',
        },
        capacitorTurret: {
            ...SocketRecipe.for('capacitorTurret', 200),
            name: '포격포',
            description: '적이 모인 땅을 표시하고 높은 포물선으로 범위 공격을 합니다.',
            color: '#e58d95',
            weapon: { kind: 'lob', range: 1000, minRange: 100, damage: UNIT_BASE.damage * 2,
                intervalMs: 2000, energy: 5, splashRadius: 80, flightMs: 1500, impulse: 255, arcHeight: 220 },
        },
        missileTurret: {
            ...SocketRecipe.for('missileTurret', 300),
            name: '유도 미사일',
            description: '미사일이 적을 나눠 추적하고 착탄 지점 주변에 작은 폭발을 일으킵니다.',
            color: '#ff9962',
            weapon: { kind: 'swarm', range: 900, damage: UNIT_BASE.damage, intervalMs: 3000,
                energy: 8, count: 4, staggerMs: 100, riseMs: 400, hoverMs: 300, hoverHeight: 130,
                splashRadius: 40, impulse: 100, warningMs: 450, impactMs: 360,
                speed: 700, flightMs: 2500 },
        },
        radar: {
            ...SocketRecipe.for('radar', 500),
            unique: true, name: '레이더', color: '#39cfc0',
            description: '주변 자원과 적을 탐지하고 원정에서 필드 IC 전력을 분석합니다.',
            scanRadius: OPEN_WORLD.radarRadius, scanIntervalMs: 5000, energyPerScan: 5,
        },
        engine: {
            ...SocketRecipe.for('engine', 600),
            unique: true, name: '오버클록 엔진', color: '#6294ff',
            description: '이동을 계속하면 가속하고 멈추면 가속이 초기화됩니다.',
            speedMultiplier: 2, rampMs: 8000, energyPerSecond: 8,
        },
        magnet: {
            ...SocketRecipe.for('magnet', 700),
            unique: true, name: '전자석 회수기', color: '#ef6969',
            description: '일꾼이 채굴한 부품과 근처 전리품을 가까운 순서로 회수합니다.',
            pickupRange: 900, pickupIntervalMs: 200, energyPerPickup: 1, effectMs: 550,
        },
        coilTurret: {
            name: '유도 코일탑',
            description: '연쇄 전격 · 적 이동 감속',
            ...SocketRecipe.for('coilTurret', 250),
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
        memoryEntrance: PatrolRoster.ranked(1, 2560, 500, [12, 7, 9], 640),
        memoryLower: PatrolRoster.ranked(1, 2800, 1100, [14, 11, 13], 825),
        memoryGuard: PatrolRoster.ranked(1, 3200, 550, [20, 17, 22], 1230),
        goldenEntrance: PatrolRoster.ranked(2, 4600, 450, [34, 30, 42], 1640),
        goldenLower: PatrolRoster.ranked(2, 4750, 1100, [38, 36, 48], 1850),
        goldenGuard: PatrolRoster.ranked(2, 5250, 600, [50, 50, 70], 2610),
        copperVanguard: PatrolRoster.themed(3, 7060, 370, [['melee', 18], ['charger', 8], ['shield', 8]], 850),
        copperFuse: PatrolRoster.themed(3, 7490, 1100, [['melee', 18], ['bomber', 10], ['charger', 6]], 950),
        capacitorBattery: PatrolRoster.themed(4, 9180, 280, [['ranged', 18], ['artillery', 10], ['electric', 8]], 1150),
        capacitorSupport: PatrolRoster.themed(4, 9600, 1140, [['shield', 12], ['ranged', 7], ['electric', 10]], 1300),
        powerLine: PatrolRoster.themed(5, 11400, 370, [['shield', 20], ['piercer', 16], ['electric', 12]], 1850),
        powerAssault: PatrolRoster.themed(5, 11050, 1260, [['charger', 18], ['shield', 8], ['ranged', 20]], 1750),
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
}).definition;

export const CAMPAIGN_MAP = Object.freeze({ width: CONFIG.worldWidth, height: 1500, boards: CONFIG.boards, bridges: CONFIG.bridges, landmarks: CONFIG.landmarks });
export const TIME = tickTime({ tickRate: CONFIG.tickRate });
export const COIL = CONFIG.buildings.coilTurret.weapon;
export const TURRET_PROJECTILE = { diodeSpeed: 1100, radius: 4, flightSlackMs: 600 };
export const FP = 100;
export const IMPACT_REMAINDER_SCALE = 10000;
export const MAX_TURN_RECOVERIES = 2;
export const VILLAGE_TURN_STALL_MS = 600;
