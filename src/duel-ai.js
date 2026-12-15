import { BARRACKS_SHAPES } from './barracks.js';
import {
    duelPlayer, duelVisible, getBuildPreview, getBuildingAtCell,
    getWorldMap, getVillageExpansion, getVillageLevel,
} from '@game/sim';
import { duelZone } from '@game/duel-rules';
import { hasSalvage } from '@game/salvage';
import { hullFarthestDistance } from '@game/village-footprint';

const AI_PLAYER = 1;
const TACTICS = {
    intervalMs: 1000,
    openingMs: 30000,
    openingSupplyRadius: 650,
    stormLookaheadMs: 20000,
    stormMargin: 100,
    moveLeg: 2000,
    holdRadius: 100,
    movementSampleDistance: 25,
    retryAfterMs: 8000,
    retryAngles: [0, Math.PI / 6, -Math.PI / 6, Math.PI / 3, -Math.PI / 3],
    unitPursuitRadius: 1300,
    neutralLaneHalfWidth: 650,
    neutralBypass: 2000,
    neutralStandOff: 500,
};
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function findBuildSite(player, buildingType, front, accepts = () => true) {
    for (let i = 0; i < player.base.cols; i++) {
        const col = front ? player.base.cols - 1 - i : i;
        for (let row = 0; row < player.base.rows; row++) {
            const preview = getBuildPreview(player, buildingType, col, row);
            if (preview.ok && accepts(preview.chain, col, row))
                return { type: 'build', buildingType, col, row };
        }
    }
    return null;
}

// A new group locks in the previous squad. Reserve a clear footprint for its
// whole pattern before laying the first block, then follow that pattern in order.
const squadPlan = ['range', 'shieldHall', 'piercerHall', 'barracks', 'repairHall'];
function economyCommand(player) {
    const groups = player.buildings.filter((building) => building.cells);
    const current = groups.at(-1);
    if (!current) return findBuildSite(player, 'barracks', true);
    if (groups.length === 1 && current.type === 'barracks') {
        return findBuildSite(player, 'barracks', true, (chain) => chain.type === 'range');
    }
    if (!player.buildings.some((building) => building.type === 'rapidTurret'))
        return findBuildSite(player, 'rapidTurret', false);

    const complete = current.type === squadPlan[groups.length - 1];
    const goal = squadPlan[complete ? groups.length : groups.length - 1];
    if (goal && (goal !== 'repairHall' || !complete || player.base.hp < player.base.maxHp)) {
        const shape = BARRACKS_SHAPES[goal];
        if (!complete) {
            const next = shape[current.cells.length];
            if (!next || !current.open) return null;
            const col = current.col + next.col;
            const row = current.row + next.row;
            const preview = getBuildPreview(player, 'barracks', col, row);
            if (preview.ok && preview.chain.buildingId === current.id)
                return { type: 'build', buildingType: 'barracks', col, row };
            return null;
        }
        const site = findBuildSite(player, 'barracks', goal === 'shieldHall', (chain, col, row) =>
            chain.buildingId === null && shape.every((cell) =>
                col + cell.col < player.base.cols &&
                row + cell.row < player.base.rows &&
                !getBuildingAtCell(player, col + cell.col, row + cell.row),
            ),
        );
        if (site) return site;
    }
    if (getVillageLevel(player.base) < 2) {
        const plan = getVillageExpansion(player);
        if (plan.ok) return { type: 'expand-village', level: plan.level };
    }
    return null;
}

function attackTarget(world, player) {
    const hasFighters = world.units.some(
        (unit) => unit.villageId === player.id && unit.hp > 0 && unit.type !== 'worker',
    );
    if (!hasFighters) return null;
    const opponent = duelPlayer(world, 0);
    if (!opponent) return null;
    const canTarget = (target) => target.hp > 0 && duelVisible(world, AI_PLAYER, target);
    if (canTarget(opponent.base)) return opponent.base;
    let closest = null;
    let nearest = TACTICS.unitPursuitRadius;
    for (const unit of world.units) {
        if (unit.villageId !== opponent.id || !canTarget(unit)) continue;
        const range = distance(player.base, unit);
        if (range < nearest) {
            closest = unit;
            nearest = range;
        }
    }
    return closest;
}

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
            left.x * side * TACTICS.neutralBypass -
            towardCenter.x * TACTICS.neutralStandOff,
        y:
            base.y +
            left.y * side * TACTICS.neutralBypass -
            towardCenter.y * TACTICS.neutralStandOff,
    };
    return hullFarthestDistance({ ...base, ...destination }, zone) <=
        zone.radius - TACTICS.stormMargin
        ? destination
        : null;
}

export function createDuelAI() {
    let nextDecisionMs = 0;
    let movement = null;

    function advanceToCenter(world, player, center, atRisk) {
        const { elapsedMs } = world;
        const { base, order } = player;
        const remaining = distance(base, center);
        if (remaining <= TACTICS.holdRadius)
            return order.type === 'attack' || (movement?.bypass && base.target)
                ? { type: 'recall' }
                : null;
        const towardCenter = {
            x: (center.x - base.x) / remaining,
            y: (center.y - base.y) / remaining,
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
            Math.atan2(center.y - base.y, center.x - base.x) + TACTICS.retryAngles[angleIndex];
        const stride = Math.min(remaining, TACTICS.moveLeg);
        const destination = bypass ?? {
            x: base.x + Math.cos(angle) * stride,
            y: base.y + Math.sin(angle) * stride,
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
        if (world.status !== 'playing' || elapsedMs < nextDecisionMs) return [];
        const player = duelPlayer(world, AI_PLAYER);
        if (!player || player.base.hp <= 0) return [];
        nextDecisionMs = elapsedMs + TACTICS.intervalMs;
        const commands = [];
        const economy = economyCommand(player);
        if (economy) commands.push(economy);

        const futureZone = duelZone(elapsedMs + TACTICS.stormLookaheadMs, getWorldMap(world));
        const atRisk =
            hullFarthestDistance(player.base, futureZone) > futureZone.radius - TACTICS.stormMargin;
        const target = atRisk ? null : attackTarget(world, player);
        const gathering =
            elapsedMs < TACTICS.openingMs &&
            world.nodes.some(
                (node) => hasSalvage(node) && distance(node, player.base) <= TACTICS.openingSupplyRadius,
            );
        if (target) {
            movement = null;
            if (player.order.type !== 'attack' || player.order.targetId !== target.id)
                commands.push({ type: 'attack', x: target.x, y: target.y, targetId: target.id });
            return commands;
        }
        if (atRisk || !gathering || player.order.type === 'attack') {
            const move = advanceToCenter(world, player, futureZone, atRisk);
            if (move) commands.push(move);
        }
        return commands;
    };
}
