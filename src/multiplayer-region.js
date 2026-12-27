import { CampaignBoards } from './board-runtime.js';
import { OPEN_WORLD } from './world-ecology.js';
import { ALL_ZONES, BOARD_COUNT, ZONES_PER_BOARD, RegionConnectivity, RegionGrid } from './multiplayer-grid.js';

// A step cannot cross an unowned shard. The additional chunk covers one full
// movement quantum (including the existing max impact/charge speed). Portal
// destinations and reconstruction are explicitly included before jumping.
const STEP_MARGIN = OPEN_WORLD.simulationChunk;
const ACTIVE_MARGIN = OPEN_WORLD.activeRadius + OPEN_WORLD.retentionChunks * OPEN_WORLD.simulationChunk + STEP_MARGIN;
export const REGION_ID_STRIDE = 2 ** 32;
// Authority metadata belongs to the world's region runtime. It adds no save fields
// and retains no alternate entity state; board storage stays in CampaignBoards.
export class RegionAuthority {
    static #worlds = new WeakMap();
    #world;
    static for(world) {
        let authority = RegionAuthority.#worlds.get(world);
        if (!authority) {
            authority = new RegionAuthority(world);
            RegionAuthority.#worlds.set(world, authority);
        }
        return authority;
    }
    constructor(world) {
        this.#world = world;
    }
    static ownsDormantTurn(state, village, units, margin) {
        const world = CampaignBoards.root(state);
        if (!world.multiplayer?.region) return true;
        const own = zone => RegionAuthority.owns(world, zone);
        if (!own(village.regionZone)) return false;
        const board = CampaignBoards.processingBoard(state);
        return RegionGrid.around(board, village.base, margin).every(own) &&
            units.every(unit => RegionGrid.around(board, unit, margin).every(own));
    }
    receiveTurn(commands, ownsRegion) {
        const world = this.#world, multiplayer = world.multiplayer;
        if (!ownsRegion) {
            const pending = multiplayer.deferredCommands;
            if (pending.length + commands.length > 4096) throw Error('Region boundary input queue exceeded');
            commands.forEach((command, index) => pending.push({ tick: world.tick, epoch: multiplayer.region.epoch, index, command }));
            multiplayer.held = true;
            return null;
        }
        multiplayer.held = false;
        const ready = [...multiplayer.deferredCommands.map(entry => entry.command), ...commands];
        multiplayer.deferredCommands = [];
        return ready;
    }
    registerInitializedBoard(id) {
        const region = this.#world.multiplayer.region;
        if (region && !region.initializedBoards.includes(id)) region.initializedBoards.push(id);
    }
    static #playerId(world, villageId) {
        return world.multiplayer.players.find((p) => p.villageId === villageId)?.id;
    }
    static isPlayer(entity) {
        return typeof entity.regionPlayer === 'string';
    }
    static owns(world, zone) {
        return !world.multiplayer?.region || world.multiplayer.region.zones.includes(zone);
    }
    static entity(world, state, point, origin = null) {
        if (!world.multiplayer) return {};
        const id = state ? RegionAuthority.#playerId(world, state.id) : undefined;
        if (id !== undefined) return { regionPlayer: id };
        if (Number.isInteger(state?.regionZone)) return { regionZone: state.regionZone };
        return {
            regionZone: origin
                ? origin.boardId * ZONES_PER_BOARD + origin.zoneId
                : RegionGrid.at(point.boardId, point.x, point.y),
        };
    }
    stampBoard(boardId, definition) {
        const world = this.#world;
        const record = world.openWorld.boards[boardId];
        for (const h of record.ecology.habitats) h.regionZone = boardId * ZONES_PER_BOARD + h.zoneId;
        for (const slot of record.ecology.villageSlots)
            slot.regionZone = boardId * ZONES_PER_BOARD + definition.villages[slot.id].zoneId;
        const villages = [...record.villages, ...record.ecology.dormantVillages.map((e) => e.village)];
        const byId = new Map(villages.map((v) => [v.id, v]));
        for (const v of villages) {
            const id = RegionAuthority.#playerId(world, v.id);
            if (id !== undefined) v.regionPlayer = id;
            else
                v.regionZone ??=
                    v.villageSlot != null
                        ? record.ecology.villageSlots[v.villageSlot].regionZone
                        : RegionGrid.at(boardId, v.home?.x ?? v.base.x, v.home?.y ?? v.base.y);
        }
        const units = [
            ...record.units,
            ...Object.values(record.ecology.sleeping).flat(),
            ...record.ecology.dormantVillages.flatMap((e) => e.units),
        ];
        for (const u of units) {
            if (RegionAuthority.isPlayer(u) || Number.isInteger(u.regionZone)) continue;
            Object.assign(
                u,
                RegionAuthority.entity(world, byId.get(u.villageId), { boardId, x: u.x, y: u.y }, u.spawnOrigin),
            );
        }
        const factionPlayers = new Map(
            villages.filter(RegionAuthority.isPlayer).map((v) => [v.factionId, v.regionPlayer]),
        );
        for (const p of [...record.projectiles, ...record.ecology.dormantProjectiles]) {
            if (RegionAuthority.isPlayer(p) || Number.isInteger(p.regionZone)) continue;
            const id = factionPlayers.get(p.factionId);
            Object.assign(
                p,
                id !== undefined
                    ? { regionPlayer: id }
                    : { regionZone: RegionGrid.at(boardId, p.originX ?? p.x, p.originY ?? p.y) },
            );
        }
        for (const item of [...record.nodes, ...record.effects])
            if (!RegionAuthority.isPlayer(item)) item.regionZone ??= RegionGrid.at(boardId, item.x, item.y);
        for (const [key, alert] of Object.entries(record.combatAlerts)) {
            if (Number.isInteger(alert.regionZone)) continue;
            const [kind, id] = key.split(':');
            alert.regionZone =
                kind === 'spawn'
                    ? record.ecology.habitats[Number(id)]?.regionZone
                    : kind === 'village'
                      ? byId.get(Number(id))?.regionZone
                      : undefined;
            alert.regionZone ??= RegionGrid.at(boardId, alert.x, alert.y);
        }
    }
}

export class RegionAnalysis {
    static #initialized(world) {
        return world.multiplayer.region?.initializedBoards ?? world.openWorld.boards.flatMap((b, i) => (b ? [i] : []));
    }
    static #addAll(set, values) {
        for (const v of values) set.add(v);
    }
    // Build connected components from physical locations and stable shard IDs,
    // including dormant resident armies and in-flight targets/cargo references.
    static analyze(world, extraAreas = []) {
        const graph = new RegionConnectivity();
        const rows = new Map(
            world.multiplayer.players.map((p) => [p.id, { id: p.id, hard: new Set(), soft: new Set() }]),
        );
        const boardList = world.openWorld.boards;
        for (const record of boardList) {
            if (!record) continue;
            const boardId = record.boardId;
            const entities = new Map(),
                refs = [];
            const physical = (point, radius = 0) => RegionGrid.around(boardId, point, radius);
            function add(entity, point, active, owner = entity) {
                const player = owner.regionPlayer;
                const zone = owner.regionZone;
                const radius = active ? STEP_MARGIN : 0;
                const places = physical(point, radius);
                if (RegionAuthority.isPlayer(owner)) {
                    const row = rows.get(player);
                    if (row) {
                        RegionAnalysis.#addAll(row.hard, physical(point, ACTIVE_MARGIN));
                        RegionAnalysis.#addAll(row.soft, physical(point, ACTIVE_MARGIN + STEP_MARGIN));
                    }
                } else {
                    if (!Number.isInteger(zone)) throw new Error('Missing ecological shard ID');
                    graph.connect([zone, ...places]);
                }
                if (entity.id !== undefined) entities.set(entity.id, { player, zone, places });
                const ids = [
                    entity.targetId,
                    entity.nodeId,
                    entity.order?.targetId,
                    entity.sourceId,
                    ...(entity.carriers ?? []),
                ].filter((id) => id != null);
                if (ids.length) refs.push([{ player, zone, places }, ids]);
            }
            for (const v of record.villages) add(v, v.base, true);
            for (const { village, units } of record.ecology.dormantVillages) {
                add(village, village.base, false);
                for (const u of units) add(u, u, false);
            }
            for (const u of record.units) add(u, u, true);
            for (const units of Object.values(record.ecology.sleeping)) for (const u of units) add(u, u, false);
            for (const node of record.nodes) add(node, node, node.carriers.length > 0);
            for (const p of record.projectiles) {
                add(p, p, true);
                if (Number.isFinite(p.tx) && Number.isFinite(p.ty))
                    add({ ...p, id: undefined }, { x: p.tx, y: p.ty }, true, p);
            }
            for (const p of record.ecology.dormantProjectiles) {
                add(p, p, false);
                if (Number.isFinite(p.tx) && Number.isFinite(p.ty))
                    add({ ...p, id: undefined }, { x: p.tx, y: p.ty }, false, p);
            }
            for (const lease of Object.values(record.ecology.encountersByOwner ?? {})) {
                const fight = lease.encounter;
                if (fight && fight.until > world.elapsedMs) graph.connect(fight.zones);
            }
            for (const h of record.ecology.habitats)
                if (!h.regionAbsent && h.home) graph.connect([h.regionZone, ...physical(h.home)]);
            for (const [key, alert] of Object.entries(record.combatAlerts)) {
                const zone = alert.regionZone;
                if (Number.isInteger(zone)) refs.push([{ zone, places: [zone] }, [alert.sourceId]]);
            }
            // Bind references to their actual owners. Player references also constrain
            // partition membership until the target/cargo/shot is no longer shared.
            const anchors = (row) =>
                row.player
                    ? [...(rows.get(row.player)?.hard ?? row.places)]
                    : Number.isInteger(row.zone)
                      ? [row.zone, ...row.places]
                      : row.places;
            for (const [source, ids] of refs)
                for (const id of ids) {
                    const target = entities.get(id);
                    if (!target) continue;
                    graph.connect([...anchors(source), ...anchors(target)]);
                }
        }
        for (const { id, boardId, point, radius = ACTIVE_MARGIN, whole = false } of extraAreas) {
            const row = rows.get(id);
            if (!row) continue;
            const hard = whole ? RegionGrid.board(boardId) : RegionGrid.around(boardId, point, radius);
            RegionAnalysis.#addAll(row.hard, hard);
            RegionAnalysis.#addAll(row.soft, whole ? hard : RegionGrid.around(boardId, point, radius + STEP_MARGIN));
        }
        for (const row of rows.values()) graph.connect([...row.hard]);
        const components = graph.components();
        const players = [...rows.values()].map((row) => ({
            id: row.id,
            hard: RegionGrid.expand([...row.hard], components),
            zones: RegionGrid.expand([...row.soft, ...row.hard], components),
        }));
        const hard = new Set(players.flatMap((p) => p.hard));
        const owned = new Set(world.multiplayer.region?.zones ?? ALL_ZONES);
        // If a retained object crosses a shard boundary, the two shards must stay
        // together even when neither player is standing directly on the object.
        for (const part of components)
            if (part.some((z) => owned.has(z)) && part.some((z) => !owned.has(z))) RegionAnalysis.#addAll(hard, part);
        return {
            players,
            required: [...hard].sort((a, b) => a - b),
            links: components.filter((c) => c.length > 1),
            initializedBoards: [
                ...new Set([...RegionAnalysis.#initialized(world), ...boardList.flatMap((b, i) => (b ? [i] : []))]),
            ].sort((a, b) => a - b),
        };
    }
}

// Projection/composition construct checkpoint DTOs without mutating source records.
export class RegionSnapshot {
    static #clone(value) {
        return JSON.parse(JSON.stringify(value));
    }
    static #byId(a, b) {
        return a.id - b.id;
    }
    static #placeholderHabitat(habitat) {
        return {
            id: habitat.id,
            zoneId: habitat.zoneId,
            giant: habitat.giant,
            home: habitat.home,
            regionZone: habitat.regionZone,
            generation: 0,
            entityId: null,
            attempt: 0,
            dueMs: Number.MAX_SAFE_INTEGER,
            regionAbsent: true,
        };
    }
    static #placeholderVillage(slot) {
        return {
            id: slot.id,
            regionZone: slot.regionZone,
            entityId: null,
            dueMs: Number.MAX_SAFE_INTEGER,
            sequence: 0,
            regionAbsent: true,
        };
    }
    static #keepEntity(item, zones, players) {
        if (RegionAuthority.isPlayer(item)) return players.has(item.regionPlayer);
        if (!Number.isInteger(item.regionZone)) throw new Error('Unclassified region entity ' + item.id);
        return zones.has(item.regionZone);
    }
    static #projectBoard(board, zones, players, now) {
        const keep = (item) => RegionSnapshot.#keepEntity(item, zones, players);
        const result = { ...board };
        for (const key of ['villages', 'units', 'nodes', 'projectiles', 'effects'])
            result[key] = board[key].filter(keep).sort(RegionSnapshot.#byId);
        result.combatAlerts = Object.fromEntries(Object.entries(board.combatAlerts).filter(([, a]) => keep(a)));
        const e = board.ecology;
        for (const [zone, lease] of Object.entries(e.encountersByOwner ?? {})) {
            if (
                zones.has(Number(zone)) &&
                lease.encounter?.until > now &&
                lease.encounter.zones.some((shared) => !zones.has(shared))
            )
                throw new Error('Cannot project an active encounter without all participant owners');
        }
        result.ecology = {
            ...e,
            habitats: e.habitats.map((h) => (zones.has(h.regionZone) ? h : RegionSnapshot.#placeholderHabitat(h))),
            villageSlots: e.villageSlots.map((v) =>
                zones.has(v.regionZone) ? v : RegionSnapshot.#placeholderVillage(v),
            ),
            sleeping: Object.fromEntries(
                Object.entries(e.sleeping)
                    .map(([key, units]) => [key, units.filter(keep).sort(RegionSnapshot.#byId)])
                    .filter(([, u]) => u.length),
            ),
            dormantVillages: e.dormantVillages
                .filter((entry) => keep(entry.village))
                .map((entry) => ({ ...entry, units: entry.units.filter(keep).sort(RegionSnapshot.#byId) }))
                .sort((a, b) => a.village.id - b.village.id),
            dormantProjectiles: e.dormantProjectiles.filter(keep).sort(RegionSnapshot.#byId),
            ...(e.encountersByOwner && {
                encountersByOwner: Object.fromEntries(
                    Object.entries(e.encountersByOwner)
                        .filter(([zone]) => zones.has(Number(zone)))
                        .map(([zone, lease]) => [
                            zone,
                            lease.encounter?.until <= now ? { encounterCursor: lease.encounterCursor } : lease,
                        ]),
                ),
            }),
        };
        return result;
    }
    static project(snapshot, group, zones, initializedBoards) {
        if (
            !RegionGrid.valid(zones) ||
            !zones.length ||
            !Number.isSafeInteger(group.epoch) ||
            group.epoch < 1 ||
            !Number.isSafeInteger(group.epoch * REGION_ID_STRIDE)
        )
            throw new Error('Invalid region assignment');
        const state = RegionSnapshot.#clone(snapshot.state),
            playerSet = new Set(group.players),
            owned = new Set(zones);
        state.multiplayer.players = state.multiplayer.players.filter((p) => playerSet.has(p.id));
        if (state.multiplayer.players.length !== playerSet.size) throw new Error('Missing player during projection');
        state.multiplayer.region = {
            id: group.id,
            epoch: group.epoch,
            zones: [...zones].sort((a, b) => a - b),
            initializedBoards: [...initializedBoards],
        };
        state.multiplayer.deferredCommands = (state.multiplayer.deferredCommands ?? []).filter((c) =>
            playerSet.has(c.command.playerId),
        );
        state.multiplayer.held = false;
        state.nextId = Math.max(state.nextId, group.epoch * REGION_ID_STRIDE);
        state.openWorld.boards = state.openWorld.boards.map((board, id) =>
            board && RegionGrid.board(id).some((z) => owned.has(z))
                ? RegionSnapshot.#projectBoard(board, owned, playerSet, state.elapsedMs)
                : null,
        );
        const primary = state.multiplayer.players[0].villageId;
        const board = state.openWorld.boards.find((b) => b?.villages.some((v) => v.id === primary));
        if (!board) throw new Error('Projection lost primary village');
        state.openWorld.currentBoardId = board.boardId;
        return { state, travels: snapshot.travels.filter((t) => playerSet.has(t.id)) };
    }
    // No active player exists in an abandoned shard. A replacement is initialized
    // from the shared world seed only when a live group needs its authority.
    static abandoned(snapshot, zones, epoch, initializedBoards) {
        const state = RegionSnapshot.#clone(snapshot.state),
            owned = new Set(zones),
            players = new Set();
        state.multiplayer.players = [];
        state.multiplayer.deferredCommands = [];
        state.multiplayer.held = false;
        state.multiplayer.region = {
            id: 'abandoned-' + epoch,
            epoch,
            zones: [...zones],
            initializedBoards: [...initializedBoards],
        };
        state.openWorld.boards = state.openWorld.boards.map((board, id) =>
            board && initializedBoards.includes(id) && RegionGrid.board(id).some((z) => owned.has(z))
                ? RegionSnapshot.#projectBoard(board, owned, players, state.elapsedMs)
                : null,
        );
        state.openedRegions = state.openWorld.boards.flatMap((b, i) => (b ? [i] : []));
        return { state, travels: [] };
    }
    static #unique(items, key = 'id') {
        const set = new Set();
        for (const item of items) {
            if (set.has(item[key])) throw new Error('Duplicate region entity ' + item[key]);
            set.add(item[key]);
        }
        return items;
    }
    static #mergeBoard(boards) {
        const board = { ...boards[0] };
        for (const key of ['villages', 'units', 'nodes', 'projectiles', 'effects'])
            board[key] = RegionSnapshot.#unique(boards.flatMap((b) => b[key])).sort(RegionSnapshot.#byId);
        board.combatAlerts = {};
        for (const b of boards)
            for (const [key, alert] of Object.entries(b.combatAlerts)) {
                if (Object.hasOwn(board.combatAlerts, key)) throw new Error('Duplicate combat alert ' + key);
                board.combatAlerts[key] = alert;
            }
        const first = boards[0].ecology;
        function slots(key) {
            return first[key].map((fallback, i) => {
                const actual = boards.map((b) => b.ecology[key][i]).filter((s) => !s.regionAbsent);
                if (actual.length > 1) throw new Error('Duplicate ecology slot ' + key + ':' + i);
                return actual[0] ?? fallback;
            });
        }
        const encountersByOwner = {};
        for (const b of boards)
            for (const [zone, lease] of Object.entries(b.ecology.encountersByOwner ?? {})) {
                if (Object.hasOwn(encountersByOwner, zone))
                    throw new Error('Duplicate regional encounter lease ' + zone);
                encountersByOwner[zone] = lease;
            }
        const sleeping = {};
        for (const b of boards)
            for (const [key, units] of Object.entries(b.ecology.sleeping)) (sleeping[key] ??= []).push(...units);
        for (const units of Object.values(sleeping)) RegionSnapshot.#unique(units).sort(RegionSnapshot.#byId);
        board.ecology = {
            ...first,
            encountersByOwner,
            habitats: slots('habitats'),
            villageSlots: slots('villageSlots'),
            sleeping,
            dormantVillages: RegionSnapshot.#unique(
                boards.flatMap((b) => b.ecology.dormantVillages).map((e) => ({ ...e, id: e.village.id })),
            )
                .sort(RegionSnapshot.#byId)
                .map(({ id, ...e }) => e),
            dormantProjectiles: RegionSnapshot.#unique(boards.flatMap((b) => b.ecology.dormantProjectiles)).sort(
                RegionSnapshot.#byId,
            ),
            discovered: first.discovered.map((n, i) => boards.reduce((v, b) => v | b.ecology.discovered[i], n) >>> 0),
        };
        return board;
    }
    // All source snapshots are already sparse, disjoint authority partitions.
    static compose(snapshots) {
        if (!snapshots.length) throw new Error('Missing source checkpoint');
        if (snapshots.length === 1) return RegionSnapshot.#clone(snapshots[0]);
        const sources = [...snapshots].sort(
            (a, b) => a.state.multiplayer.region.epoch - b.state.multiplayer.region.epoch,
        );
        const state = RegionSnapshot.#clone(sources[0].state);
        const zones = sources.flatMap((s) => s.state.multiplayer.region.zones);
        if (!RegionGrid.valid(zones) || sources.some((s) => s.state.tick !== state.tick || s.state.seed !== state.seed))
            throw new Error('Invalid region composition boundary');
        state.multiplayer.players = RegionSnapshot.#unique(sources.flatMap((s) => s.state.multiplayer.players));
        state.multiplayer.region = {
            ...state.multiplayer.region,
            zones: zones.sort((a, b) => a - b),
            initializedBoards: [...new Set(sources.flatMap((s) => s.state.multiplayer.region.initializedBoards))].sort(
                (a, b) => a - b,
            ),
        };
        state.multiplayer.deferredCommands = sources
            .flatMap((s) => s.state.multiplayer.deferredCommands ?? [])
            .sort((a, b) => a.tick - b.tick || a.epoch - b.epoch || a.index - b.index);
        state.multiplayer.held = false;
        state.openWorld.boards = Array.from({ length: BOARD_COUNT }, (_, i) => {
            const boards = sources.map((s) => s.state.openWorld.boards[i]).filter(Boolean);
            return boards.length ? RegionSnapshot.#mergeBoard(boards) : null;
        });
        state.openedRegions = [...new Set(sources.flatMap((s) => s.state.openedRegions))].sort((a, b) => a - b);
        state.clearedRegions = [...new Set(sources.flatMap((s) => s.state.clearedRegions))].sort((a, b) => a - b);
        state.nextId = Math.max(...sources.map((s) => s.state.nextId));
        state.revision = Math.max(...sources.map((s) => s.state.revision)) + 1;
        return { state, travels: sources.flatMap((s) => s.travels) };
    }
}
