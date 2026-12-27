import { deterministicMath as DMath } from './simulation-sdk.js';
import { stepStudy } from './tactical-forecast.js';
import { statelessRandom } from '@gamekit/deterministic';
import { CONFIG, duelPlayer, duelVisible, getWorldMap } from '@game/sim';
import { DUEL, duelZone } from '@game/duel-rules';
import { hullFarthestDistance } from '@game/village-footprint';
import { createBrain, villageCommands } from './village-ai.js';
import { SETTLEMENT_STYLES, aiTraits } from './settlement-profile.js';

const AI_PLAYER = 1;
const TACTICS = {
    intervalMs: 1000,
    openingMs: 30000,
    scoutMs: 150000,
    stormLookaheadMs: 60000,
    stormMargin: 100,
    moveLeg: 2000,
    holdRadius: 100,
    movementSampleDistance: 25,
    retryAfterMs: 8000,
    retryAngles: [0, Math.PI / 6, -Math.PI / 6, Math.PI / 3, -Math.PI / 3],
    neutralLaneHalfWidth: 650,
    neutralBypass: 2000,
    bypassAdvance: 500,
};
const distance = (a, b) => DMath.hypot(a.x - b.x, a.y - b.y);

function neutralBypass(world, base, zone, towardCenter) {
    const left = { x: -towardCenter.y, y: towardCenter.x };
    const inTravelLane = (target) => {
        const dx = target.x - base.x;
        const dy = target.y - base.y;
        return (
            dx * towardCenter.x + dy * towardCenter.y > 0 &&
            Math.abs(dx * left.x + dy * left.y) < TACTICS.neutralLaneHalfWidth &&
            target.hp > 0 &&
            duelVisible(world, AI_PLAYER, target)
        );
    };
    const neutral = (id) => id != null && !world.duel.playerIds.includes(id);
    const fortress = world.villages.find((v) => neutral(v.id) && inTravelLane(v.base));
    const obstacle =
        fortress?.base ??
        world.units.find(
            (unit) => neutral(unit.villageId) && unit.type !== 'worker' && inTravelLane(unit),
        );
    if (!obstacle) return null;
    const side = (obstacle.x - base.x) * left.x + (obstacle.y - base.y) * left.y <= 0 ? 1 : -1;
    const destination = {
        x:
            base.x +
            left.x * side * TACTICS.neutralBypass +
            towardCenter.x * TACTICS.bypassAdvance,
        y:
            base.y +
            left.y * side * TACTICS.neutralBypass +
            towardCenter.y * TACTICS.bypassAdvance,
    };
    return hullFarthestDistance({ ...base, ...destination }, zone) <=
        zone.radius - TACTICS.stormMargin
        ? destination
        : null;
}

export function createDuelAI() {
    let nextDecisionMs = 0;
    let movement = null;
    let brain;
    let scout;

    function advanceToCenter(world, player, center, atRisk) {
        const { elapsedMs } = world;
        const { base, order } = player;
        // A side approach searches a second strip of ground on the way in.
        // Pick its direction from the match seed, never from unseen deposits.
        if (scout && (atRisk || elapsedMs >= TACTICS.scoutMs ||
            world.villages.some(other => other !== player && duelVisible(world, AI_PLAYER, other.base)) ||
            distance(base, scout) < TACTICS.holdRadius ||
            distance(base, center) < distance(scout, center))) {
            scout = null;
            movement = null;
        }
        const waypoint = scout ?? center;
        const remaining = distance(base, waypoint);
        if (remaining <= TACTICS.holdRadius)
            return order.type === 'attack' || (movement?.bypass && base.target)
                ? { type: 'recall' }
                : null;
        const towardCenter = {
            x: (waypoint.x - base.x) / remaining,
            y: (waypoint.y - base.y) / remaining,
        };
        const followingPlan =
            movement &&
            order.type === 'follow' &&
            base.target &&
            distance(base.target, movement.destination) <= TACTICS.movementSampleDistance;
        const bypassing = followingPlan && movement.bypass && elapsedMs < movement.retryAtMs;
        const bypass =
            atRisk || bypassing ? null : neutralBypass(world, base, center, towardCenter);
        if (!bypass && followingPlan && !(atRisk && movement.bypass)) {
            if (distance(base, movement.sample) >= TACTICS.movementSampleDistance) {
                movement.sample = { x: base.x, y: base.y };
                movement.retryAtMs = elapsedMs + TACTICS.retryAfterMs;
                movement.angleIndex = 0;
            }
            if (elapsedMs < movement.retryAtMs) return null;
        }
        const arrived =
            movement && distance(base, movement.destination) <= TACTICS.movementSampleDistance;
        const angleIndex =
            movement && !arrived ? (movement.angleIndex + 1) % TACTICS.retryAngles.length : 0;
        const angle =
            DMath.atan2(waypoint.y - base.y, waypoint.x - base.x) + TACTICS.retryAngles[angleIndex];
        const stride = Math.min(remaining, TACTICS.moveLeg);
        const destination = bypass ?? {
            x: base.x + DMath.cos(angle) * stride,
            y: base.y + DMath.sin(angle) * stride,
        };
        movement = {
            sample: { x: base.x, y: base.y },
            destination,
            retryAtMs: elapsedMs + TACTICS.retryAfterMs,
            angleIndex,
            bypass: Boolean(bypass),
        };
        return { type: 'move', ...destination };
    }

    return (world) => {
        const { elapsedMs } = world;
        if (world.status !== 'playing') return [];
        stepStudy(brain, elapsedMs);
        if (elapsedMs < nextDecisionMs) return [];
        const player = duelPlayer(world, AI_PLAYER);
        if (!player || player.base.hp <= 0) return [];
        nextDecisionMs = elapsedMs + TACTICS.intervalMs;
        const center = duelZone(elapsedMs + TACTICS.stormLookaheadMs, getWorldMap(world));
        if (!brain) {
            const seed = statelessRandom(world.seed, AI_PLAYER);
            const styles = Object.keys(SETTLEMENT_STYLES);
            brain = createBrain(styles[seed % styles.length], seed);
            const { x, y } = player.base;
            const side = statelessRandom(world.seed, 2) % 2 ? 1 : -1;
            const investment = aiTraits(brain.style).investment;
            const angle = DMath.atan2(center.y - y, center.x - x) + side * Math.PI / 4;
            const length = Math.min(distance(player.base, center) / 2, DUEL.villageSight * 2 * investment);
            // Investors are more willing to detour. The style seed also
            // supplies a stable per-opponent willingness to take the side route.
            if ((seed / 4294967296) * investment > 0.5) {
                scout = { x: x + DMath.cos(angle) * length, y: y + DMath.sin(angle) * length };
            }
        }
        const atRisk = hullFarthestDistance(player.base, center) > center.radius - TACTICS.stormMargin;
        // Reserve enough travel time to contest the centre before the late
        // contractions. Don't repeatedly attack the same neutral on the way.
        const remaining = distance(player.base, center);
        const travelMs = 1000 * remaining / CONFIG.villageSpeed;
        const arrivalMs = DUEL.zone.stages.at(-1).endMs / 2 + DUEL.zone.warningMs;
        const transit = remaining > DUEL.villageSight && elapsedMs + travelMs >= arrivalMs;
        // A workshop needs more than the opening vein. Allow equipment-focused
        // villages a safe stop on the inward route while they still have time.
        const outfitting = (brain.style === 'rotor' || brain.style === 'mining') &&
            !player.buildings.some(b => CONFIG.buildings[b.type].machine) &&
            elapsedMs + travelMs < DUEL.zone.stages.at(-1).startMs - DUEL.zone.warningMs;
        const commands = villageCommands(player, brain, {
            duel: true,
            opponentId: world.duel.playerIds[0],
            center,
            atRisk, transit, outfitting,
            leaveOpening: elapsedMs >= TACTICS.openingMs * aiTraits(brain.style).investment,
            advanceToCenter: () => advanceToCenter(world, player, center, atRisk),
        });
        if (brain.tactics?.intent !== 'center') movement = null;
        return commands;
    };
}
