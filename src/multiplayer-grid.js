// Shared spatial control contract. The relay only knows zone IDs and group membership.
export const BOARD_SIZE = 40000;
export const ECOLOGY_ZONE_SIZE = 5000;
export const BOARD_COUNT = 6;
export const ZONE_COLUMNS = BOARD_SIZE / ECOLOGY_ZONE_SIZE;
export const ZONES_PER_BOARD = ZONE_COLUMNS ** 2;
export const ZONE_COUNT = BOARD_COUNT * ZONES_PER_BOARD;
export const ALL_ZONES = Object.freeze(Array.from({ length: ZONE_COUNT }, (_, id) => id));

export class RegionConnectivity {
    #parent = ALL_ZONES.slice();
    constructor(links = []) {
        for (const link of links) this.connect(link);
    }
    root(z) {
        while (this.#parent[z] !== z) {
            this.#parent[z] = this.#parent[this.#parent[z]];
            z = this.#parent[z];
        }
        return z;
    }
    connect(zones) {
        if (!zones.length) return;
        const first = this.root(zones[0]);
        for (const zone of zones) {
            const other = this.root(zone);
            if (other !== first) this.#parent[other] = first;
        }
    }
    components() {
        const result = new Map();
        for (const z of ALL_ZONES) {
            const r = this.root(z);
            if (!result.has(r)) result.set(r, []);
            result.get(r).push(z);
        }
        return [...result.values()];
    }
}

export class RegionGrid {
    static #clamp(n, lo, hi) {
        return Math.max(lo, Math.min(hi, n));
    }
    static at(boardId, x, y) {
        return (
            boardId * ZONES_PER_BOARD +
            RegionGrid.#clamp(Math.floor(y / ECOLOGY_ZONE_SIZE), 0, ZONE_COLUMNS - 1) * ZONE_COLUMNS +
            RegionGrid.#clamp(Math.floor(x / ECOLOGY_ZONE_SIZE), 0, ZONE_COLUMNS - 1)
        );
    }
    static board(boardId) {
        return ALL_ZONES.slice(boardId * ZONES_PER_BOARD, (boardId + 1) * ZONES_PER_BOARD);
    }
    static around(boardId, point, radius) {
        const start = RegionGrid.at(boardId, point.x - radius, point.y - radius);
        const end = RegionGrid.at(boardId, point.x + radius, point.y + radius);
        const result = [];
        for (let row = Math.floor(start / ZONE_COLUMNS); row <= Math.floor(end / ZONE_COLUMNS); row++)
            for (let col = start % ZONE_COLUMNS; col <= end % ZONE_COLUMNS; col++)
                result.push(row * ZONE_COLUMNS + col);
        return result;
    }
    static valid(zones) {
        return (
            Array.isArray(zones) &&
            zones.length <= ZONE_COUNT &&
            new Set(zones).size === zones.length &&
            zones.every((z) => Number.isInteger(z) && z >= 0 && z < ZONE_COUNT)
        );
    }
    static expand(zones, components) {
        const set = new Set(zones);
        for (const component of components)
            if (component.some((z) => set.has(z))) for (const z of component) set.add(z);
        return [...set].sort((a, b) => a - b);
    }
    static #distance(a, b) {
        if (Math.floor(a / ZONES_PER_BOARD) !== Math.floor(b / ZONES_PER_BOARD)) return ZONE_COLUMNS * 4;
        return (
            Math.abs((a % ZONE_COLUMNS) - (b % ZONE_COLUMNS)) +
            Math.abs(Math.floor(a / ZONE_COLUMNS) - Math.floor(b / ZONE_COLUMNS))
        );
    }
    // Split only into groups with disjoint expanded influence and assign each coupled
    // zone component as a whole. No game data or unit calculation enters the relay.
    static partitions(players, zones, links, initializedBoards) {
        if (!players.length || !RegionGrid.valid(zones)) throw new Error('Invalid partition input');
        const owned = new Set(zones);
        const graph = new RegionConnectivity(links);
        for (let board = 0; board < BOARD_COUNT; board++)
            if (!initializedBoards.includes(board)) graph.connect(RegionGrid.board(board));
        const components = graph.components();
        const rows = players.map((p) => ({ id: p.id, zones: RegionGrid.expand(p.zones, components) }));
        if (rows.some((p) => p.zones.some((z) => !owned.has(z))))
            throw new Error('Partition requires additional source zones');
        const groups = [];
        for (const p of rows.sort((a, b) => a.id.localeCompare(b.id))) {
            const overlapping = groups.filter((g) => p.zones.some((z) => g.required.has(z)));
            const group = { players: [p.id], required: new Set(p.zones), zones: [] };
            for (const old of overlapping) {
                group.players.push(...old.players);
                for (const z of old.required) group.required.add(z);
                groups.splice(groups.indexOf(old), 1);
            }
            groups.push(group);
        }
        groups.sort((a, b) => a.players.sort()[0].localeCompare(b.players.sort()[0]));
        for (const component of components) {
            const part = component.filter((z) => owned.has(z));
            if (!part.length) continue;
            if (part.length !== component.length) throw new Error('Coupled zones cross ownership');
            let best = null,
                bestDistance = Infinity;
            for (const group of groups) {
                let d = Infinity;
                for (const z of part) for (const r of group.required) d = Math.min(d, RegionGrid.#distance(z, r));
                if (d < bestDistance || best === null) {
                    best = group;
                    bestDistance = d;
                }
            }
            best.zones.push(...part);
        }
        return groups.map((g) => ({ players: g.players.sort(), zones: g.zones.sort((a, b) => a - b) }));
    }
}
