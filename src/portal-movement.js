import { CONFIG, TIMING, TIME } from './expedition-config.js';
import { PORTAL } from './content.js';
import { deterministicMath as DMath, statelessRandom } from './simulation-sdk.js';
import { WorldEcology, EcologyGrid, OPEN_WORLD } from './world-ecology.js';
import { BoardPopulation, CampaignBoards } from './board-runtime.js';
import { VillageHull, VillageFrame } from './village-footprint.js';
import { HullNavigationAtlas } from './hull-navigation.js';
import { rulesOf } from './mode-rules.js';
import { UnitImpactModel } from './unit-impact.js';
import { DeathDisposition } from './board-aftermath.js';
import { battleReports } from './simulation-output.js';

// Owns a single route/restore/advance workflow and uses the existing lease
// registry. No duplicate saved travel data or navigation clock is introduced.
export class PortalMovement {
    #crossings;
    #port;
    constructor(crossings, port) {
        this.#crossings = crossings;
        this.#port = port;
    }
    #portalRoute(state, portal) {
        const { boardRuntimes, ownerId, boardAt } = this.#port;
        const rt = boardRuntimes.for(state);
        const blockers = (
            CampaignBoards.isOpen(state) ? BoardPopulation.villages(CampaignBoards.record(state)) : state.villages
        )
            .filter(
                (v) =>
                    v.id !== ownerId(state) &&
                    v.base.hp > 0 &&
                    boardAt(state, v.base.x) === portal.from &&
                    !VillageHull.separation(state.base, v.base),
            )
            .map(({ base }) => {
                const { x, y, halfWidth, halfHeight } = VillageFrame.bounds(base);
                return { x: x - halfWidth, y: y - halfHeight, w: halfWidth * 2, h: halfHeight * 2 };
            });
        const navigation = (axis) =>
            blockers.length
                ? rt.villageNavigation.create(state.base, blockers, axis)
                : rt.villageNavigation.for(state.base, axis);
        let nav = navigation('wide');
        if (!nav.terrain.pointClear(state.base.x, state.base.y))
            nav = navigation(HullNavigationAtlas.axis(state.base, portal));
        for (const approach of PortalMovement.positions(portal, PORTAL.radius)) {
            if (boardAt(state, approach.x) !== portal.from || !nav.terrain.pointClear(approach.x, approach.y)) continue;
            const direct = nav.terrain.segmentClear(state.base.x, state.base.y, approach.x, approach.y);
            const route = direct ? null : nav.route(state.base, approach);
            if (direct || route) {
                const { stage, cols, rows, compactGrid } = state.base;
                const navSpec = { blockers, axis: nav.axis, base: { stage, cols, rows, compactGrid } };
                return { approach, route, nav, navSpec };
            }
        }
        return null;
    }

    restore(state, data) {
        const { worldOf, getCampaignBoard, boardRuntimes, portalKey } = this.#port;
        const { base, blockers, axis } = data.navSpec;
        const world = worldOf(state);
        const nav = CampaignBoards.for(world).withBoard(state.boardId ?? getCampaignBoard(state), () =>
            boardRuntimes.for(world).villageNavigation.create(base, blockers, axis),
        );
        this.#crossings.restore(portalKey(state), data, nav);
    }

    #setPortalRoute(state, travel, plan) {
        const { setBaseDestination } = this.#port;
        travel.updateRoute(plan, state.base, state.elapsedMs);
        setBaseDestination(state.base, plan.approach, plan.route);
        state.order = { type: 'follow', ...plan.approach, targetId: null };
        state.recallRemaining = rulesOf(state).villageEscort ? 0 : TIME.start(TIMING.recallDurationMs);
    }

    request(state, to) {
        const { getCampaignBoard, portalKey, getWorldPortals, event, effect } = this.#port;
        if (getCampaignBoard(state) === to) return;
        const current = this.#crossings.get(portalKey(state));
        // Repeated taps must not reset a route or its retry clock.
        if (current?.to === to) {
            current.acknowledgeHold();
            return;
        }
        const portal = getWorldPortals(state).find((p) => p.to === to);
        if (!portal || portal.locked) {
            event(state, 'warning', '현재 기판에 연결된 포털을 선택하세요.');
            return;
        }
        const plan = this.#portalRoute(state, portal);
        if (!plan) {
            event(state, 'warning', '포털 입구까지 이동할 수 있는 길이 없습니다.');
            return;
        }
        const travel = this.#crossings.begin(portalKey(state), portal);
        this.#setPortalRoute(state, travel, plan);
        effect(state, 'command', portal.x, portal.y, { durationMs: 1000, side: 0, command: 'move' });
        event(state, 'command', CONFIG.boards[to].name + ' 포털로 이동합니다.', { command: 'move' });
    }

    static positions(origin, maxRadius) {
        const points = [{ x: origin.x, y: origin.y }];
        for (let radius = 24; radius <= maxRadius; radius += 24)
            for (let index = 0; index < 16; index++) {
                const angle = (index * Math.PI) / 8;
                points.push({
                    x: Math.round(origin.x + radius * DMath.cos(angle)),
                    y: Math.round(origin.y + radius * DMath.sin(angle)),
                });
            }
        return points;
    }

    // 이동 전에 모든 목적 위치를 계산한다. 실패해도 플레이어의 상태는 바뀌지 않는다.
    // Use a bounded local placement search around the entry, not a sort of millions of board cells.

    planLocalArrival(
        state,
        exit,
        army,
        movingBase = state.base,
        movingOwner = 0,
        landingClear = () => true,
        landingPoints = PortalMovement.positions(exit, PORTAL.exitSearchRadius),
    ) {
        const { boardRuntimes, actorRadiusLimit, DISTANCE } = this.#port;
        const rt = boardRuntimes.for(state),
            ec = CampaignBoards.record(state).ecology;
        const villages = BoardPopulation.villages(CampaignBoards.record(state)).filter(
            (v) => v.id !== movingOwner && v.base.hp > 0,
        );
        const terrain = rt.villageNavigation.for(movingBase).terrain;
        const shape = VillageFrame.shape(movingBase),
            radius = DMath.hypot(shape.halfWidth, shape.halfHeight);
        const grid = EcologyGrid.placement(state.units.filter((u) => u.villageId !== movingOwner));
        const nearby = [];
        const reach = radius + actorRadiusLimit(state);
        const candidates = (point) => {
            grid.queryCircle(point.x, point.y, reach, nearby);
            return [...nearby, ...WorldEcology.for(ec).sleepingNear(point, reach)];
        };
        const landing = landingPoints.find((point) => {
            const p = { ...movingBase, ...point };
            return (
                landingClear(p) &&
                terrain.poseClear(p) &&
                villages.every((v) => !VillageHull.separation(v.base, p)) &&
                candidates(p).every((u) => u.hp <= 0 || VillageHull.distance(p, u) >= u.radius)
            );
        });
        if (!landing) return null;
        const base = { ...movingBase, ...landing };
        if (!army.length) return { base: { x: base.x, y: base.y }, positions: [] };
        const points = PortalMovement.#localSlots(base, army);
        const positions = [];
        let i = 0;
        for (const unit of army) {
            let placed;
            while (i < points.length) {
                const p = points[i++];
                if (
                    !rt.field.pointClear(p.x, p.y, unit.radius) ||
                    VillageHull.distance(base, p) < unit.radius ||
                    villages.some((v) => VillageHull.distance(v.base, p) < unit.radius) ||
                    candidates(p).some((u) => u.hp > 0 && DISTANCE(u, p) < u.radius + unit.radius)
                )
                    continue;
                placed = p;
                break;
            }
            if (!placed) return null;
            positions.push(placed);
        }
        return { base: { x: base.x, y: base.y }, positions };
    }

    static #localSlots(base, army) {
        const spacing = Math.max(24, 2 * army.reduce((r, u) => Math.max(r, u.radius), 0) + 4);
        const points = [];
        const ringCount = Math.ceil(OPEN_WORLD.portalClearance / spacing);
        for (let ring = 0; ring <= ringCount; ring++) {
            for (let y = -ring; y <= ring; y++)
                for (let x = -ring; x <= ring; x++) {
                    if (Math.max(Math.abs(x), Math.abs(y)) !== ring) continue;
                    points.push({ x: base.x + x * spacing, y: base.y + y * spacing });
                }
        }
        return points;
    }

    #openPlacement(state, portal, army) {
        const { ownerId, worldOf, DISTANCE } = this.#port;
        const base = state.base,
            id = ownerId(state);
        return CampaignBoards.for(state).withBoard(portal.to, () => {
            if (portal.arrival !== 'distributed') return this.planLocalArrival(state, portal.exit, army, base, id);
            const villages = BoardPopulation.villages(CampaignBoards.record(state)).filter(
                (v) => v.id !== id && v.base.hp > 0,
            );
            const units = state.units.filter((u) => u.villageId !== id && u.hp > 0);
            const clear = (point) =>
                villages.every((v) => DISTANCE(v.base, point) >= PORTAL.landingVillageClearance) &&
                units.every((u) => DISTANCE(u, point) >= PORTAL.landingUnitClearance);
            const { x, y } = portal.exit;
            const r = PORTAL.landingOffset;
            const offsets = [
                [r, 0],
                [0, r],
                [-r, 0],
                [0, -r],
            ];
            // Vary the first landing choice per village; every replica tries the same bounded order.
            const pick = statelessRandom(worldOf(state).seed ^ id, portal.to) % offsets.length;
            for (let i = 0; i < offsets.length; i++) {
                const [dx, dy] = offsets[(pick + i) % offsets.length];
                const plan = this.planLocalArrival(state, { x: x + dx, y: y + dy }, army, base, id, clear);
                if (plan) return plan;
            }
            return null;
        });
    }

    static #legacySlots(board, base, army) {
        const spacing = Math.max(24, 2 * army.reduce((r, u) => Math.max(r, u.radius), 0) + 4);
        const candidates = [];
        for (let x = board.x + spacing; x <= board.x + board.w - spacing; x += spacing)
            for (let y = board.y + spacing; y <= board.y + board.h - spacing; y += spacing)
                candidates.push({ x, y, distance: (x - base.x) ** 2 + (y - base.y) ** 2 });
        candidates.sort((a, b) => a.distance - b.distance || a.x - b.x || a.y - b.y);
        return candidates;
    }

    #legacyUnitClear(rt, base, villages, enemies, point, unit) {
        const { DISTANCE } = this.#port;
        if (!rt.field.pointClear(point.x, point.y, unit.radius) || VillageHull.distance(base, point) < unit.radius)
            return false;
        if (villages.some((v) => VillageHull.distance(v.base, point) < unit.radius)) return false;
        return !enemies.some((u) => DISTANCE(u, point) < u.radius + unit.radius);
    }

    #portalPlacement(state, portal, army) {
        const { boardRuntimes, owned, boardAt } = this.#port;
        if (CampaignBoards.isOpen(state)) return this.#openPlacement(state, portal, army);
        const rt = boardRuntimes.for(state);
        const board = CONFIG.boards[portal.to];
        const enemies = state.units.filter((u) => !owned(state, u) && u.hp > 0 && boardAt(state, u.x) === portal.to);
        const villages = state.villages.filter(
            (v) => v.id !== 0 && v.base.hp > 0 && boardAt(state, v.base.x) === portal.to,
        );
        const terrain = rt.villageNavigation.for(state.base).terrain;
        const exits = PortalMovement.positions(portal.exit, PORTAL.exitSearchRadius);
        const base = exits
            .map((exit) => ({ ...state.base, ...exit }))
            .find(
                (point) =>
                    boardAt(state, point.x) === portal.to &&
                    terrain.poseClear(point) &&
                    villages.every((v) => !VillageHull.separation(v.base, point)) &&
                    enemies.every((u) => VillageHull.distance(point, u) >= u.radius),
            );
        if (!base) return null;

        const candidates = PortalMovement.#legacySlots(board, base, army);
        const positions = [];
        let index = 0;
        for (const unit of army) {
            let placed = null;
            while (index < candidates.length) {
                const point = candidates[index++];
                if (!this.#legacyUnitClear(rt, base, villages, enemies, point, unit)) continue;
                placed = { x: point.x, y: point.y };
                break;
            }
            if (!placed) return null;
            positions.push(placed);
        }
        return { base, positions };
    }

    advance(state) {
        const { portalKey, getCampaignBoard, DISTANCE, gridStage } = this.#port;
        const portal = this.#crossings.get(portalKey(state));
        if (!portal) return;
        if (state.status !== 'playing' || getCampaignBoard(state) !== portal.from) {
            this.#crossings.cancel(portalKey(state));
            return;
        }
        if (portal.held || state.base.jumpAim || state.base.jump) return;
        if (!rulesOf(state).villageEscort) state.recallRemaining = TIME.start(TIMING.recallDurationMs);
        if (
            DISTANCE(state.base, portal.approach) > PORTAL.arrivalRadius ||
            portal.nav.stage !== gridStage(state.base)
        ) {
            this.#refreshApproach(state, portal);
            return;
        }
        this.#arrive(state, portal);
    }

    #refreshApproach(state, portal) {
        const { gridStage, DISTANCE, BASE_ARRIVAL_DISTANCE, event, setBaseDestination } = this.#port;
        if (state.elapsedMs < portal.retryAtMs && portal.nav.stage === gridStage(state.base)) return;
        const progressed = DISTANCE(state.base, portal.sample) > BASE_ARRIVAL_DISTANCE;
        portal.sampleProgress(state.base, state.elapsedMs);
        if (progressed && state.base.target && portal.nav.stage === gridStage(state.base)) return;
        const plan = this.#portalRoute(state, portal);
        if (plan) {
            this.#setPortalRoute(state, portal, plan);
            portal.resume();
        } else {
            setBaseDestination(state.base);
            if (!portal.waiting) event(state, 'warning', '포털 길이 막혀 있습니다. 길이 열리면 이동을 재개합니다.');
            portal.wait();
        }
    }

    #arrive(state, portal) {
        const {
            portalKey,
            setBaseDestination,
            event,
            owned,
            worldOf,
            hasMultiplayerRegionAuthority,
            initializeOpenBoard,
        } = this.#port;
        setBaseDestination(state.base);
        if (state.elapsedMs < portal.retryAtMs && portal.waiting) return;
        if (
            state.units.some(
                (u) =>
                    owned(state, u) &&
                    (UnitImpactModel.isAirborne(u) || (u.hp <= 0 && DeathDisposition.awaitingFuseBurst(u))),
            )
        )
            return;
        if (worldOf(state).multiplayer?.region && !hasMultiplayerRegionAuthority(worldOf(state))) return;
        initializeOpenBoard(worldOf(state), portal.to);
        const army = state.units.filter((u) => owned(state, u) && u.hp > 0);
        const plan = this.#portalPlacement(state, portal, army);
        if (!plan) {
            if (!portal.waiting) event(state, 'warning', '도착 포털 주변이 막혀 있습니다. 공간이 열리면 이동합니다.');
            portal.wait(state.elapsedMs);
            return;
        }
        this.#crossings.cancel(portalKey(state));
        this.#port.clearCombatRadar(portalKey(state));
        this.#transferOpenPortal(state, portal.to, army, plan);
        event(state, 'portal', CONFIG.boards[portal.to].name + ' 도착', { board: portal.to });
    }

    #transferOpenPortal(state, to, army, plan) {
        const { ownerId, worldOf, assignWorker } = this.#port;
        const world = worldOf(state);
        CampaignBoards.for(world).transferVillage(
            state,
            to,
            ownerId(state),
            army,
            () => this.#relocatePortalArmy(state, army, plan),
            (unit) => assignWorker(world, unit),
        );
    }

    #relocatePortalArmy(state, army, plan) {
        const { ownerId, unitImpact, setBaseDestination, boardRuntimes } = this.#port;
        battleReports.clearDesign(state);
        this.#port.refreshOrbit(state);
        this.#port.clearRadar(state);
        const travelers = new Set([ownerId(state), ...army.map((u) => u.id)]);
        for (let i = 0; i < army.length; i++) {
            const unit = army[i];
            if (unit.type === 'worker') this.#port.assignWorker(state, unit);
            Object.assign(unit, plan.positions[i], {
                homeX: plan.positions[i].x,
                homeY: plan.positions[i].y,
                targetId: null,
                action: 'return',
                hitMs: 0,
                attackMs: 0,
            });
            this.#port.clearSpecial(unit);
            unitImpact.body(unit).clear();
            unit.z = 0;
            delete unit.hitStopMs;
            delete unit.hitStopCooldownMs;
            delete unit.deployment;
        }
        this.#port.clearShots(state, travelers);
        Object.assign(state.base, { x: plan.base.x, y: plan.base.y, hitMs: 0 });
        setBaseDestination(state.base);
        state.order = { type: 'follow', x: state.base.x, y: state.base.y, targetId: null };
        state.recallRemaining = 0;
        if (!CampaignBoards.isOpen(state)) boardRuntimes.invalidate(state);
    }
}
