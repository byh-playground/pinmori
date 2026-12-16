import { considerRival } from './tactical-forecast.js';
import { pointSegmentDistance, statelessRandom } from './simulation-sdk.js';
import { CONFIG, SALVAGE, hasFacility, hostile } from './sim.js';
import { STARTER_ROUTE } from './content.js';
import { boardDefinition, boardRecord, playerNeighborhood } from './board-runtime.js';
import { chunkAt, OPEN_WORLD } from './world-ecology.js';
import { visibleInDuel } from './duel-rules.js';
import { hullDistance, hullExterior, hullFarthestDistance } from './village-footprint.js';
import { unitLevelPower } from './unit-growth.js';
import { combatPower } from './combat-power.js';
import { fighterPower } from './campaign-encounters.js';
import { rulesOf } from './mode-rules.js';
import { aiTraits } from './settlement-profile.js';
import { hasSalvage } from './salvage.js';
import { inScanRange } from './radar.js';

const TACTICS = {
    homeLimit: 2300,
    patrolRadius: 300,
    raidDistance: 1850,
    pursuit: 1100,
    safetyGap: 40,
    regroupRadius: 650,
    dangerRange: 900,
    movementTolerance: 100,
    withdrawalHp: 0.35,
    recoveryHp: 0.65,
    withdrawalStrength: 0.45,
    recoveryStrength: 0.75,
    commitmentMs: 6000,
    recoverMs: 8000,
};
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Use only this village's sources of sight. Other clients or villages waking a
// chunk must not give the AI knowledge of an unseen player or resource.
function observations(v, options) {
    const allies = v.units.filter(u => u.villageId === v.id && u.hp > 0);
    const rules = rulesOf(v);
    const chunks = !rules.sight && playerNeighborhood(v.base, allies, v.id);
    const sees = rules.sight
        ? point => visibleInDuel(point, v, allies)
        : point => chunks.has(chunkAt(point.x, point.y));
    const roaming = rules.roamingVillages && v.villageSlot != null;
    const radar = roaming && v.buildings.find(b => b.type === 'radar' && b.progress === 1);
    const scan = radar?.scan && radar.scan.boardId === v.boardId &&
        (v.tick - radar.scan.tick) * CONFIG.timing.simulationStepMs < CONFIG.buildings.radar.scanIntervalMs
        ? radar.scan : null;
    const protectedSites = rules.soloExpedition && v.boardId === STARTER_ROUTE.board
        ? boardDefinition(v).reserved : [];
    const allowed = point =>
        (roaming || !v.home || distance(v.home, point) <= TACTICS.homeLimit) &&
        (!options.center || hullFarthestDistance({ ...v.base, x: point.x, y: point.y }, options.center) <= options.center.radius) &&
        !protectedSites.some(site =>
            distance(point, site) < OPEN_WORLD.portalClearance ||
            (distance(v.base, site) >= OPEN_WORLD.portalClearance &&
                pointSegmentDistance(site.x, site.y, v.base.x, v.base.y, point.x, point.y) <
                    OPEN_WORLD.portalClearance));

    const enemies = [];
    let closest = null, nearbyForce = 0;
    for (const unit of v.units) {
        if (unit.hp <= 0 || !hostile(v, unit) || !sees(unit)) continue;
        enemies.push(unit);
        const gap = hullDistance(v.base, unit);
        if (gap > TACTICS.dangerRange || unit.type === 'worker') continue;
        nearbyForce += fighterPower(CONFIG.units[unit.type], unit.hp, unitLevelPower(unit.level));
        if (!closest || gap < closest.gap) closest = { target: unit, gap };
    }
    const cores = [];
    for (const other of v.villages) {
        if (other.base.hp <= 0 || (roaming && other.stronghold) ||
            !hostile(v, other) || !sees(other.base)) continue;
        const gap = hullDistance(v.base, other.base) - other.base.radius;
        const army = enemies.filter(unit => unit.villageId === other.id);
        const power = combatPower(other, army);
        cores.push({ target: other.base, gap, strength: other.pendingRoster ? power.full : power.current });
        if (gap > TACTICS.dangerRange) continue;
        nearbyForce += power.facilities;
        if (!closest || gap < closest.gap) closest = { target: other.base, gap };
    }
    // A nearby village may be waiting for its slice of board time. Treat it as
    // staffed rather than mistaking a sleeping roster for an undefended core.
    // Keep reports distinct from live targets: never pass a hidden village
    // to tactical simulation, hull tests or a tracking attack order.
    const reports = [];
    if (roaming) {
        for (const { village: other } of boardRecord(v).ecology.dormantVillages) {
            if (other.stronghold || other.base.hp <= 0 || !hostile(v, other) || !sees(other.base)) continue;
            const { x, y } = other.base;
            reports.push({ target: { x, y, id: other.id }, gap: distance(v.base, other.base),
                strength: combatPower(other, []).full });
        }
        for (const point of scan?.villages ?? []) {
            // Direct sight supersedes a ping, including sight of an empty spot.
            if (sees(point) || !inScanRange(v.base, point) ||
                cores.some(c => c.target.id === point.id) || reports.some(c => c.target.id === point.id)) continue;
            reports.push({ target: point, gap: distance(v.base, point), strength: point.power });
        }
    }
    return { allies, enemies, cores, reports, scan, roaming, sees, allowed, closest, nearbyForce,
        power: combatPower(v, allies) };
}

function chooseRival(v, view, traits, options, remembered, rush) {
    if (!view.allies.some(u => CONFIG.units[u.type].damage || CONFIG.units[u.type].special)) return null;
    const reach = rush ? TACTICS.raidDistance : TACTICS.pursuit * traits.aggression;
    let best = null, bestScore = 0;
    const candidates = view.reports.length ? view.cores.concat(view.reports) : view.cores;
    for (const { target, gap, strength, caution } of candidates) {
        if (!view.allowed(target)) continue;
        const main = target.id === options.opponentId;
        const committed = target.id === remembered;
        if (!view.roaming && !main && gap > reach && !committed) continue;
        if (view.roaming && view.closest && gap > TACTICS.dangerRange) continue;
        const advantage = view.power.current * traits.aggression * (caution ? 0.75 : 1) / Math.max(1, strength);
        if (advantage < (committed ? 0.65 : 0.9) && gap > TACTICS.regroupRadius) continue;
        // Stronger garrisons generally yield more salvage, but distant or
        // dangerous targets must justify the detour. No player priority.
        const value = view.roaming ? Math.sqrt(Math.max(1, strength)) : 1;
        const score = value * (main ? 2 : 1) * (committed ? 1.5 : 1) * Math.min(2, advantage)
            / (1 + Math.max(0, gap) / TACTICS.pursuit);
        if (score > bestScore) {
            best = target;
            bestScore = score;
        }
    }
    if (best) return best;
    // Nearby fighters constantly trade places. A visible, reachable target
    // keeps its order until the commitment expires or a core takes priority.
    const current = view.enemies.find(u => u.id === remembered);
    if (current && hullDistance(v.base, current) <= TACTICS.dangerRange &&
        view.allowed(current)) return current;
    const unit = view.closest?.target;
    return unit && view.allowed(unit) ? unit : null;
}

function harvest(v, view, remembered, options, traits) {
    let best = null, bestScore = 0;
    const deposits = view.scan?.deposits.filter(node => !view.sees(node) && inScanRange(v.base, node));
    const sites = deposits?.length ? v.nodes.concat(deposits) : v.nodes;
    for (const node of sites) {
        if (!hasSalvage(node) || (node.id != null && !view.sees(node)) || !view.allowed(node)) continue;
        const range = distance(v.base, node);
        if (options.center && options.leaveOpening && !node.coreLoot) {
            // Don't turn back for a depleted starting vein when the circle closes.
            if (node.deposit != null && node.parts < CONFIG.buildings.barracks.cost.parts) continue;
            if (distance(node, options.center) > distance(v.base, options.center) + SALVAGE.searchRadius) continue;
        }
        // A tempting deposit can sit just behind an enemy turret. Judge the
        // guarded site using observed defenders before committing the deck.
        if (view.cores.some(({ target, strength }) =>
            hullDistance(target, node) < TACTICS.dangerRange &&
            strength >= view.power.current * traits.aggression) ||
            view.reports.some(({ target, strength }) =>
                distance(target, node) < TACTICS.dangerRange &&
                strength >= view.power.current * traits.aggression)) continue;
        if (view.enemies.some(enemy => enemy.type !== 'worker' &&
            distance(enemy, node) < Math.max(SALVAGE.siteDangerRadius, CONFIG.units[enemy.type].range))) continue;
        const score = Math.min(500, node.parts) * (node.coreLoot ? 3 : 1) *
            (node.id != null && node.id === remembered ? 2 : 1) / (1 + range / SALVAGE.searchRadius);
        if (view.roaming && best && Boolean(best.coreLoot) !== Boolean(node.coreLoot)) {
            if (!node.coreLoot) continue;
            bestScore = 0;
        }
        if (score > bestScore) {
            best = node;
            bestScore = score;
        }
    }
    return best;
}

function retreatPoint(v, danger, allowed) {
    if (v.home && distance(v.base, v.home) <= TACTICS.homeLimit && allowed(v.home) &&
        distance(v.home, danger) > distance(v.base, danger))
        return v.home;
    const away = Math.atan2(v.base.y - danger.y, v.base.x - danger.x);
    for (const offset of [0, Math.PI / 3, -Math.PI / 3]) {
        const x = v.base.x + TACTICS.regroupRadius * Math.cos(away + offset);
        const y = v.base.y + TACTICS.regroupRadius * Math.sin(away + offset);
        if (allowed({ x, y })) return { x, y };
    }
    return v.base;
}

export function tacticalDecision(v, brain, options = {}) {
    const now = v.elapsedMs;
    const prior = brain.tactics;
    const committed = prior && now < prior.untilMs;
    const traits = aiTraits(brain.style);
    const view = observations(v, options);
    if (options.duel || rulesOf(v).fieldStudy) considerRival(v, brain, view, options.duel);
    const threat = !!view.closest;
    const activeRaid = hasFacility(v, 'orbit') && hasFacility(v, 'engine');
    const respond = (intent, point, targetId, command, duration = TACTICS.commitmentMs) => {
        const same = committed && prior.intent === intent && prior.targetId === targetId;
        if (same && command && distance(point, prior) < TACTICS.movementTolerance) command = null;
        brain.tactics = {
            intent, targetId, x: point.x, y: point.y,
            untilMs: same ? prior.untilMs : now + duration,
        };
        return { command, threat, retreat: intent === 'recover' || intent === 'return' };
    };
    const move = (intent, point, id = null, duration) => {
        const alreadyThere = distance(v.base, point) <= TACTICS.movementTolerance;
        const onCourse = v.base.target && distance(v.base.target, point) <= TACTICS.movementTolerance;
        const command = onCourse ? null : alreadyThere
            ? (v.order.type === 'attack' || v.base.target ? { type: 'recall' } : null)
            : { type: 'move', x: point.x, y: point.y };
        return respond(intent, point, id, command, duration);
    };
    const center = () => {
        const command = options.advanceToCenter();
        return respond('center', command?.type === 'move' ? command : v.base, null, command, 0);
    };
    if (options.atRisk) return center();
    if (options.transit && !view.cores.some(c => c.target.id === options.opponentId) &&
        !view.enemies.some(u => u.villageId === options.opponentId)) return center();
    if (!view.roaming && v.home && distance(v.base, v.home) > TACTICS.homeLimit) return move('return', v.home);

    const hp = v.base.hp / v.base.maxHp;
    const ready = view.power.current / Math.max(1, view.power.full);
    const recovering = prior?.intent === 'recover' && committed;
    const nearest = view.closest?.target;
    const exposed = view.cores.some(c => c.caution && c.target.id === nearest?.villageId);
    const outmatched = view.nearbyForce > view.power.current * traits.aggression * (exposed ? 1.15 : 1.5);
    if (threat && (hp < TACTICS.withdrawalHp || ready < TACTICS.withdrawalStrength || outmatched)) {
        const point = recovering ? prior : retreatPoint(v, view.closest.target, view.allowed);
        return move('recover', point, null, TACTICS.recoverMs);
    }
    // Finish disengaging before turning back toward the same threat. Otherwise
    // crossing the edge of the observation radius can reverse the order each second.
    if (recovering && (distance(v.base, prior) > TACTICS.movementTolerance ||
        hp < TACTICS.recoveryHp || ready < TACTICS.recoveryStrength))
        return move('recover', prior);

    const remembered = committed ? prior.targetId : null;
    // Secure a defeated core before leaving on the next march. A recall would
    // make the worker drop its crate, so end an assault with a move in place.
    const securing = view.roaming && !threat;
    if (securing && view.allies.some(u => u.coreLoot && u.carry > 0)) {
        const stop = v.order.type === 'attack' || v.base.target;
        return respond('gather', v.base, null, stop ? { type: 'move', x: v.base.x, y: v.base.y } : null);
    }
    const haul = securing ? harvest(v, view, remembered, options, traits) : null;
    const target = !haul?.coreLoot && chooseRival(v, view, traits, options, remembered, activeRaid);
    if (target) {
        if (activeRaid && target.isCore) {
            const point = hullExterior(target, v.base, v.base.radius + TACTICS.safetyGap);
            if (view.allowed(point)) return move('attack', point, target.id);
        }
        const targetId = options.duel ? target.id : null;
        const current = v.order.type === 'attack' &&
            (targetId != null ? v.order.targetId === targetId : distance(v.order, target) < TACTICS.movementTolerance);
        return respond('attack', target, target.id, current ? null
            : { type: 'attack', x: target.x, y: target.y, targetId });
    }
    if (v.order.type === 'attack' && !haul?.coreLoot)
        return respond('hold', v.base, null, { type: 'recall' });
    const node = securing ? haul : harvest(v, view, remembered, options, traits);
    if (node && (!activeRaid || node.coreLoot || !v.home)) {
        const range = distance(v.base, node);
        if (range <= SALVAGE.searchRadius * 0.75) {
            // A recall drops cargo. Stop on the spot and let workers deliver.
            const stop = v.order.type === 'attack' || (v.base.target && distance(v.base, v.base.target) > TACTICS.movementTolerance);
            return respond('gather', v.base, node.id, stop
                ? { type: 'move', x: v.base.x, y: v.base.y } : null);
        }
        const ratio = 1 - SALVAGE.searchRadius / (2 * range);
        const point = {
            x: v.base.x + (node.x - v.base.x) * ratio,
            y: v.base.y + (node.y - v.base.y) * ratio,
        };
        if (view.allowed(point)) return move('gather', point, node.id ?? null);
    }
    if (options.duel) return center();
    if (prior?.intent === 'patrol' && committed) return move('patrol', prior);
    const angle = statelessRandom(brain.seed, brain.turn) / 4294967296 * Math.PI * 2;
    const radius = activeRaid ? TACTICS.raidDistance : TACTICS.patrolRadius * traits.aggression;
    const anchor = view.roaming ? v.base : v.home;
    const point = { x: anchor.x + radius * Math.cos(angle), y: anchor.y + radius * Math.sin(angle) };
    return move('patrol', view.allowed(point) ? point : anchor);
}
