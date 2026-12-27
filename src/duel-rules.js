import { deterministicMath as DMath } from './simulation-sdk.js';
import { SeededPRNG, statelessRandom } from './simulation-sdk.js';

export const DUEL = Object.freeze({
    spawnInsetRatio: 0.25,
    spawnSearchRadius: 1000,
    villageClearance: 250,
    supplyClearance: 25,
    starterSupplyDistance: 400,
    initialParts: 100,
    initialEnergy: 50,
    initialWorkers: 5,
    initialMelee: 5,
    unitSight: 1800,
    villageSight: 1950,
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

export const selectDuelBoard = (seed, count) => new SeededPRNG(statelessRandom(seed, 1)).nextInt(count);
export const mirrorDuelPoint = ({ x, y }, { width, height }) => ({ x: width - x, y: height - y });

export function createDuelLayout(seed, map, field) {
    const { width, height } = map;
    const rng = new SeededPRNG(seed >>> 0);
    const randomInt = (min, max) => min + rng.nextInt(max - min + 1);
    const opposite = (point) => mirrorDuelPoint(point, map);
    const clear = (p, radius) => field.pointClear(p.x, p.y, radius);
    const connected = (a, b) =>
        field.segmentClear(a.x, a.y, b.x, b.y, DUEL.supplyClearance, null, true, 0);
    function place(sample, accepts, label) {
        for (let attempt = 0; attempt < 128; attempt++) {
            const point = sample();
            if (accepts(point) && accepts(opposite(point))) return point;
        }
        throw new Error(`대전 ${label} 배치 실패`);
    }
    const offset = ({ x, y }, spread) => ({
        x: x + randomInt(-spread, spread), y: y + randomInt(-spread, spread),
    });
    const spawnAnchor = {
        x: Math.round(width * DUEL.spawnInsetRatio),
        y: Math.round(height * (rng.nextInt(2) ? DUEL.spawnInsetRatio : 1 - DUEL.spawnInsetRatio)),
    };
    // Starts are inside the first safe circle, with room to turn and deploy.
    const first = place(() => offset(spawnAnchor, DUEL.spawnSearchRadius),
        (p) => clear(p, DUEL.villageClearance), '플레이어');
    const players = [first, opposite(first)];
    if (rng.nextInt(2)) players.reverse();
    const [upperStart, lowerStart] = players[0].y < height / 2 ? players : [players[1], players[0]];
    const starter = place(
        () => {
            const angle = rng.nextInt(360) * Math.PI / 180;
            return {
                x: upperStart.x + Math.round(DMath.cos(angle) * DUEL.starterSupplyDistance),
                y: upperStart.y + Math.round(DMath.sin(angle) * DUEL.starterSupplyDistance),
            };
        },
        (p) => clear(p, DUEL.supplyClearance) && connected(p.y < height / 2 ? upperStart : lowerStart, p),
        '시작 부품',
    );
    return {
        players,
        startingDeposits: players.map((spawn) => spawn === upperStart ? starter : opposite(starter)),
    };
}

export function duelZone(elapsedMs, { width, height }) {
    const center = { x: width / 2, y: height / 2 };
    const initialRadius = DMath.hypot(center.x, center.y);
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
    return DMath.hypot(Math.abs(point.x - zone.x) + halfWidth, Math.abs(point.y - zone.y) + halfHeight) > zone.radius;
}

export function visibleInDuel(point, village, units) {
    if (DMath.hypot(point.x - village.base.x, point.y - village.base.y) <= DUEL.villageSight) return true;
    return units.some((unit) => unit.villageId === village.id && unit.hp > 0
        && DMath.hypot(point.x - unit.x, point.y - unit.y) <= DUEL.unitSight);
}
