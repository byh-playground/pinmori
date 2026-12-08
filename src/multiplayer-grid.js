// Shared spatial control contract. The relay only knows zone IDs and group membership.
export const BOARD_SIZE = 40000;
export const ECOLOGY_ZONE_SIZE = 5000;
export const BOARD_COUNT = 6;
export const ZONE_COLUMNS = BOARD_SIZE / ECOLOGY_ZONE_SIZE;
export const ZONES_PER_BOARD = ZONE_COLUMNS ** 2;
export const ZONE_COUNT = BOARD_COUNT * ZONES_PER_BOARD;
export const ALL_ZONES = Object.freeze(Array.from({ length: ZONE_COUNT }, (_, id) => id));

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export function regionZone(boardId, x, y) {
    return boardId * ZONES_PER_BOARD +
        clamp(Math.floor(y / ECOLOGY_ZONE_SIZE), 0, ZONE_COLUMNS - 1) * ZONE_COLUMNS +
        clamp(Math.floor(x / ECOLOGY_ZONE_SIZE), 0, ZONE_COLUMNS - 1);
}
export function boardZones(boardId) {
    return ALL_ZONES.slice(boardId * ZONES_PER_BOARD, (boardId + 1) * ZONES_PER_BOARD);
}
export function zonesAround(boardId, point, radius) {
    const start = regionZone(boardId, point.x - radius, point.y - radius);
    const end = regionZone(boardId, point.x + radius, point.y + radius);
    const result = [];
    for (let row = Math.floor(start / ZONE_COLUMNS); row <= Math.floor(end / ZONE_COLUMNS); row++)
        for (let col = start % ZONE_COLUMNS; col <= end % ZONE_COLUMNS; col++)
            result.push(row * ZONE_COLUMNS + col);
    return result;
}
export function validZones(zones) {
    return Array.isArray(zones) && zones.length <= ZONE_COUNT &&
        new Set(zones).size === zones.length &&
        zones.every(z => Number.isInteger(z) && z >= 0 && z < ZONE_COUNT);
}
export function zoneComponents(links = []) {
    const parent = ALL_ZONES.slice();
    function root(z) {
        while (parent[z] !== z) { parent[z] = parent[parent[z]]; z = parent[z]; }
        return z;
    }
    function connect(zones) {
        if (!zones.length) return;
        const first = root(zones[0]);
        for (const zone of zones) {
            const other = root(zone);
            if (other !== first) parent[other] = first;
        }
    }
    for (const link of links) connect(link);
    function components() {
        const result = new Map();
        for (const z of ALL_ZONES) {
            const r = root(z);
            if (!result.has(r)) result.set(r, []);
            result.get(r).push(z);
        }
        return [...result.values()];
    }
    return { root, connect, components };
}
export function expandZones(zones, components) {
    const set = new Set(zones);
    for (const component of components) if (component.some(z => set.has(z)))
        for (const z of component) set.add(z);
    return [...set].sort((a, b) => a - b);
}
function distance(a, b) {
    if (Math.floor(a / ZONES_PER_BOARD) !== Math.floor(b / ZONES_PER_BOARD)) return ZONE_COLUMNS * 4;
    return Math.abs(a % ZONE_COLUMNS - b % ZONE_COLUMNS) +
        Math.abs(Math.floor(a / ZONE_COLUMNS) - Math.floor(b / ZONE_COLUMNS));
}
// Split only into groups with disjoint expanded influence and assign each coupled
// zone component as a whole. No game data or unit calculation enters the relay.
export function planRegionPartitions(players, zones, links, initializedBoards) {
    if (!players.length || !validZones(zones)) throw new Error('Invalid partition input');
    const owned = new Set(zones);
    const graph = zoneComponents(links);
    for (let board = 0; board < BOARD_COUNT; board++)
        if (!initializedBoards.includes(board)) graph.connect(boardZones(board));
    const components = graph.components();
    const rows = players.map(p => ({ id: p.id, zones: expandZones(p.zones, components) }));
    if (rows.some(p => p.zones.some(z => !owned.has(z)))) throw new Error('Partition requires additional source zones');
    const groups = [];
    for (const p of rows.sort((a, b) => a.id.localeCompare(b.id))) {
        const overlapping = groups.filter(g => p.zones.some(z => g.required.has(z)));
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
        const part = component.filter(z => owned.has(z));
        if (!part.length) continue;
        if (part.length !== component.length) throw new Error('Coupled zones cross ownership');
        let best = null, bestDistance = Infinity;
        for (const group of groups) {
            let d = Infinity;
            for (const z of part) for (const r of group.required) d = Math.min(d, distance(z, r));
            if (d < bestDistance || best === null) { best = group; bestDistance = d; }
        }
        best.zones.push(...part);
    }
    return groups.map(g => ({ players: g.players.sort(), zones: g.zones.sort((a, b) => a - b) }));
}
