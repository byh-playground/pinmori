import { SeededPRNG } from '@gamekit/deterministic';

export const DUEL = Object.freeze({
    width: 4000,
    height: 4000,
    spawnInset: 600,
    initialParts: 100,
    initialEnergy: 50,
    initialWorkers: 5,
    initialMelee: 5,
    depositsPerAxis: 6,
    depositParts: 400,
    depositJitter: 100,
    neutralCandidatesPerHalf: 4,
    neutralNormalChance: 0.25,
    neutralStrongChance: 0.25,
    neutralClearance: 450,
    neutralSpawnInset: 350,
    unitSight: 500,
    villageSight: 650,
    zone: {
        warningMs: 30000,
        damageIntervalMs: 1000,
        finalRadius: 500,
        stages: [
            { startMs: 120000, endMs: 180000, radiusRatio: 0.7, damagePerSecond: 0.01 },
            { startMs: 270000, endMs: 330000, radiusRatio: 0.45, damagePerSecond: 0.02 },
            { startMs: 420000, endMs: 480000, radiusRatio: 0.25, damagePerSecond: 0.04 },
            { startMs: 480000, endMs: 600000, final: true, damagePerSecond: 0.04 },
        ],
    },
});

export const DUEL_MAP = Object.freeze({
    width: DUEL.width,
    height: DUEL.height,
    boards: [{ id: 0, name: '대전 기판', x: 0, y: 0, w: DUEL.width, h: DUEL.height }],
    bridges: [],
    landmarks: [],
});

const center = { x: DUEL.width / 2, y: DUEL.height / 2 };
const initialRadius = Math.hypot(center.x, center.y);
const opposite = ({ x, y }) => ({ x: DUEL.width - x, y: DUEL.height - y });
const farFrom = (p, others, clearance) =>
    others.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= clearance);

export function createDuelLayout(seed) {
    const rng = new SeededPRNG(seed >>> 0);
    const randomInt = (min, max) => min + rng.nextInt(max - min + 1);
    const first = {
        x: DUEL.spawnInset,
        y: rng.nextInt(2) ? DUEL.spawnInset : DUEL.height - DUEL.spawnInset,
    };
    const players = [first, opposite(first)];
    if (rng.nextInt(2)) players.reverse();
    const pairs = [];
    const side = DUEL.depositsPerAxis;
    const stepX = DUEL.width / side;
    const stepY = DUEL.height / side;
    for (let row = 0; row < side / 2; row++) {
        for (let col = 0; col < side; col++) {
            const p = {
                x: Math.round((col + 0.5) * stepX) + randomInt(-DUEL.depositJitter, DUEL.depositJitter),
                y: Math.round((row + 0.5) * stepY) + randomInt(-DUEL.depositJitter, DUEL.depositJitter),
            };
            // Keep the fixed number and mirror a deterministic fallback when the spawn is too close.
            if (!farFrom(p, players, 230)) {
                p.x = Math.round((col + 0.5) * stepX);
                p.y = Math.round((row + 0.5) * stepY);
            }
            pairs.push(p, opposite(p));
        }
    }
    const candidates = [];
    for (let i = 0; i < DUEL.neutralCandidatesPerHalf; i++) {
        const inset = DUEL.neutralSpawnInset;
        const colWidth = (DUEL.width - 2 * inset) / DUEL.neutralCandidatesPerHalf;
        const left = Math.ceil(inset + i * colWidth);
        const right = Math.floor(inset + (i + 1) * colWidth - 1);
        let p;
        for (let attempt = 0; attempt < 200; attempt++) {
            const point = { x: randomInt(left, right), y: randomInt(inset, center.y - inset) };
            if (farFrom(point, [...players, ...candidates.flatMap((c) => [c, opposite(c)])], DUEL.neutralClearance)
                && farFrom(point, pairs, 180)
                && farFrom(point, [opposite(point)], DUEL.neutralClearance)) {
                p = point;
                break;
            }
        }
        if (!p) throw new Error('대전 중립 마을 스폰 후보 생성 실패');
        const roll = rng.nextInt(10000) / 10000;
        const kind = roll < DUEL.neutralNormalChance
            ? 'normal'
            : roll < DUEL.neutralNormalChance + DUEL.neutralStrongChance ? 'strong' : null;
        candidates.push({ ...p, kind });
    }
    if (!candidates.some((p) => p.kind === 'strong'))
        candidates[rng.nextInt(candidates.length)].kind = 'strong';
    return {
        players,
        deposits: pairs.map((p) => ({ ...p, parts: DUEL.depositParts })),
        neutrals: candidates.filter((p) => p.kind).flatMap((p) => [
            { ...p }, { ...opposite(p), kind: p.kind },
        ]),
        rngState: rng.state,
    };
}

export function duelZone(elapsedMs) {
    let radius = initialRadius;
    let damagePerSecond = 0;
    let nextRadius = null;
    let nextStartMs = null;
    let phase = 'hold';
    for (const stage of DUEL.zone.stages) {
        const target = stage.final ? DUEL.zone.finalRadius : initialRadius * stage.radiusRatio;
        if (elapsedMs < stage.startMs) {
            nextRadius = target;
            nextStartMs = stage.startMs;
            phase = stage.startMs - elapsedMs <= DUEL.zone.warningMs ? 'warning' : 'hold';
            break;
        }
        damagePerSecond = stage.damagePerSecond;
        if (elapsedMs < stage.endMs) {
            radius += (target - radius) * (elapsedMs - stage.startMs) / (stage.endMs - stage.startMs);
            nextRadius = target;
            nextStartMs = stage.startMs;
            phase = 'shrinking';
            break;
        }
        radius = target;
        phase = 'hold';
    }
    return { ...center, radius, damagePerSecond, nextRadius, nextStartMs, phase };
}

export function outsideDuelZone(point, zone, halfWidth = 0, halfHeight = 0) {
    return Math.hypot(Math.abs(point.x - zone.x) + halfWidth, Math.abs(point.y - zone.y) + halfHeight) > zone.radius;
}

export function visibleInDuel(point, village, units) {
    if (Math.hypot(point.x - village.base.x, point.y - village.base.y) <= DUEL.villageSight) return true;
    return units.some((unit) => unit.villageId === village.id && unit.hp > 0
        && Math.hypot(point.x - unit.x, point.y - unit.y) <= DUEL.unitSight);
}
