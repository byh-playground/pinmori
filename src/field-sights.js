import { CONFIG, SALVAGE } from '@game/sim';
import { hasSalvage } from '@game/salvage';

// Only use entities in the visible presentation frame. A radar echo is not
// evidence that a fight or a delivery is still happening.
export function fieldSights(shown) {
    const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const groups = new Map();
    const events = new Map();
    const villages = new Map(shown.villages.filter(v => v.id !== shown.localVillageId && v.base.hp > 0)
        .map(v => [v.id, v]));
    for (const u of shown.units) {
        if (u.hp <= 0 || u.side !== 1) continue;
        const village = villages.get(u.villageId);
        if (village) {
            const firing = u.action === 'attack' && u.attackMs > 0 && CONFIG.units[u.type]?.damage > 0;
            const hauling = u.type === 'worker' && u.carry > 0;
            if (!firing && !hauling) continue;
            const previous = events.get(village.id);
            if (previous && (!firing || previous.kind === 'fight')) continue;
            events.set(village.id, {
                key: 'village:' + village.id, kind: firing ? 'fight' : 'haul',
                point: u, crest: village.crest, identity: village.base.identity,
            });
        } else if (u.spawnOrigin && u.villageId == null) {
            const { groupId, generation } = u.spawnOrigin;
            const key = 'patrol:' + groupId + ':' + generation;
            if (!groups.has(key)) groups.set(key, { kind: 'patrol', key, point: u, count: 0, roles: new Map() });
            const group = groups.get(key);
            group.count++;
            group.roles.set(u.type, (group.roles.get(u.type) ?? 0) + 1);
            if (group.point.type === 'melee' && u.type !== 'melee') group.point = u;
        }
    }
    const patrols = [...groups.values()];
    const mines = [];
    for (const node of shown.nodes) {
        if (node.deposit == null || !hasSalvage(node) || distance(node, shown.base) <= SALVAGE.villageRadius) continue;
        // A nearby patrol can move away. The badge is a live sighting, never a permanent mine trait.
        let guard;
        let gap = SALVAGE.searchRadius;
        for (const group of patrols) {
            const d = distance(group.point, node);
            if (d > gap) continue;
            guard = group;
            gap = d;
        }
        mines.push({ kind: 'mine', key: 'mine:' + node.id, point: node, guard });
    }
    const sites = [...mines, ...events.values(), ...patrols];
    for (const site of sites) site.distance = distance(shown.base, site.point);
    return sites.sort((a,b) => a.distance - b.distance);
}

// Clip a ray to the open field between the resource strip and the controls.
export function edgePosition(p, width, height) {
    if (p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height) return null;
    const cx = width / 2, cy = height / 2;
    const dx = p.x - cx, dy = p.y - cy;
    const halfWidth = cx - 51;
    const halfHeight = cy - (height < 520 ? 96 : 137);
    if (halfWidth <= 0 || halfHeight <= 0) return null;
    const scale = Math.max(Math.abs(dx) / halfWidth, Math.abs(dy) / halfHeight);
    const x = cx + dx / scale, y = cy + dy / scale;
    // Keep clear of map, village status and time controls in the corners.
    if (x < 146 && (y < 205 || y > height - 203)) return null;
    if (height < 520 && (y < 145 || y > height - 130)) return null;
    return { x: Math.round(x), y: Math.round(y), angle: Math.atan2(dy, dx) };
}

export function edgeSights(sites, project, width, height) {
    const options = [];
    for (const site of sites) {
        const edge = edgePosition(project(site.point), width, height);
        if (edge) options.push({ ...site, edge });
    }
    const mine = options.find(s => s.kind === 'mine');
    const choices = mine ? [mine] : [];
    const separated = s => choices.every(c =>
        Math.abs(s.edge.x - c.edge.x) >= 106 || Math.abs(s.edge.y - c.edge.y) >= 58);
    for (const kind of ['fight', 'haul', 'patrol', 'mine']) {
        if (choices.length === 2) break;
        const next = options.find(s => s.kind === kind && s.key !== mine?.guard?.key && separated(s));
        if (next) choices.push(next);
    }
    return choices;
}
