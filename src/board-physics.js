import { CampaignBoards } from './board-runtime.js';
import { OPEN_WORLD } from './ecology-settings.js';
import { TerrainNavigation } from './terrain-navigation.js';
import { HullNavigationAtlas } from './hull-navigation.js';
import { FactionRelations } from './content.js';
import {
    ObstacleField,
    SurfaceMotion,
    ContactSolver,
    UniformGrid,
    ContactEvent,
    MotionResult,
    PASS,
    SOFT,
    SOLID,
} from './simulation-sdk.js';
export class BoardRuntimeRegistry {
    #instances = new WeakMap();
    #tuning;
    constructor(tuning) {
        this.#tuning = tuning;
    }
    peek(key) {
        return this.#instances.get(key);
    }
    invalidate(key) {
        return this.#instances.delete(key);
    }
    for(state) {
        if (state.expeditionDisplay) throw Error('Expedition display cannot construct a simulation runtime');
        const world = CampaignBoards.root(state);
        if (world.multiplayer && state !== world) {
            const boardId = CampaignBoards.processingBoard(state);
            if (boardId !== CampaignBoards.processingBoard(world))
                return CampaignBoards.for(world).withBoard(boardId, () => this.for(world));
        }
        const key = CampaignBoards.runtimeKey(world);
        let rt = this.#instances.get(key);
        if (rt && rt.unlockedBoard === world.unlockedBoard) return rt;
        const map = this.#tuning.mapOf(world);
        const group = FactionRelations.village(
            CampaignBoards.isOpen(world) ? CampaignBoards.definition(world).villages.length : 1,
        );
        rt = new BoardPhysics(this.#tuning, map, world.unlockedBoard, this.#tuning.isExpedition(world), group);
        this.#instances.set(key, rt);
        return rt;
    }
}
export class BoardPhysics {
    #relationCount = 0;
    static #rectangle(x, y, w, h) {
        return {
            points: [
                { x, y },
                { x: x + w, y },
                { x: x + w, y: y + h },
                { x, y: y + h },
            ],
        };
    }
    constructor(
        { fixedPoint, remainderScale, restitution, navigation, stageOf, camps },
        map,
        unlockedBoard,
        expedition,
        impulseGroup,
    ) {
        const blockedRects = [...(map.terrainWalls ?? [])];
        for (const bridge of map.bridges) {
            if (expedition || bridge.id >= unlockedBoard)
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
            fixedPoint,
            polygons: blockedRects.map(({ x, y, w, h }) => BoardPhysics.#rectangle(x, y, w, h)),
            circles: map.landmarks,
        });
        const surface = new SurfaceMotion(field);
        // Open-board terrain is stable even when a checkpoint replaces the world object.
        const staticBoard =
            map.width === OPEN_WORLD.boardSize && map.height === OPEN_WORLD.boardSize && !map.bridges.length;
        const solver = new ContactSolver({
            surface,
            fixedPoint,
            remainderScale,
            pairBudget: 128,
            maxZeroTimeRepeats: 32,
            restitution,
            // Both modes use the same sparse contact grid on a campaign-sized board.
            cellSize: map.width === OPEN_WORLD.boardSize ? 128 : 64,
        });
        // Ordinary friendly movement stays soft. A body already carrying an impulse is
        // solid against every faction, so it can transfer momentum to its own ranks.
        // An impulse body has the same relation to every other body, so one
        // extra solver group suffices regardless of how many villages exist.

        // Reuse mutable GameKit output records and board-local scratch in the hot loop, never in snapshots.
        Object.assign(this, {
            bodyGroups: new WeakMap(),
            unlockedBoard,
            impulseGroup,
            unitFactions: new Set(),
            woundedFactions: new Set(),
            enemyBuckets: new Map(),
            map,
            field,
            blockedRects,
            villageNavigation: new HullNavigationAtlas(map, blockedRects, fixedPoint, navigation.cellSize, stageOf),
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
            navigation: TerrainNavigation.forMap(map, field, navigation, staticBoard),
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
            campGuards: new Map(camps.map(([id]) => [id, []])),
            turretTargets: new Map(),
            turretMount: { x: 0, y: 0 },
            firedTurrets: new Set(),
            combatLocks: new Map(),
        });
        this.setBodyGroups(0);
    }
    setBodyGroups(count) {
        const impulseGroup = this.impulseGroup;
        const groups = impulseGroup + 1 + count;
        if (this.#relationCount === groups) return;
        this.solver.setRelations(
            groups,
            Uint8Array.from({ length: groups * groups }, (_, index) => {
                const a = Math.floor(index / groups),
                    b = index % groups;
                if (a > impulseGroup || b > impulseGroup) return a === b ? PASS : SOLID;
                return a === impulseGroup || b === impulseGroup || FactionRelations.hostile(a, b) ? SOLID : SOFT;
            }),
        );
        this.#relationCount = groups;
    }
}
