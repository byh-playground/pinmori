import { UNIT_BASE } from './content.js';
import { machinePlans } from './rect-build.js';
import {
    hullDistance,
    hullExterior,
    localToWorld,
    villageHeading,
    villageShape,
} from './village-footprint.js';

// Reach starts at the hull, so expanding the deck never buries a front weapon.
function profile(name, description, reach, intervalMs, power, speed, hits, durationMs, options = {}) {
    return {
        name,
        description,
        machine: Object.freeze({
            reach,
            intervalMs,
            damage: UNIT_BASE.damage * power,
            speed,
            hits,
            durationMs,
            ...options,
        }),
    };
}
const equipment = {
    ram: profile('충각', '마을이 전진할 때 앞에 닿은 적을 들이받습니다.', 63, 500, 3, 240, 3, 240),
    boost: profile('추진기', '목적지를 향해 전진할 때 짧게 가속합니다.', 0, 2000, 0, 0, 0, 500),
    saw: profile('수평 톱날', '앞쪽 양옆을 가르며 여러 적을 연속으로 벱니다.', 95, 250, 1.5, 24, 4, 180),
    vertical: profile('수직 톱날', '정면의 적을 위로 쳐올립니다.', 88, 750, 4, 125, 2, 380, {
        launch: true,
        halfWidth: 36,
    }),
    flip: profile('플리퍼', '앞줄의 병사들을 퍼 올려 뒤로 날립니다.', 107, 1250, 3, 260, 5, 480, {
        launch: true,
    }),
    wire: profile(
        '견인 와이어',
        '병사를 끌어당깁니다. 마을에 걸리면 내 마을이 다가갑니다.',
        380,
        1500,
        1,
        300,
        1,
        450,
    ),
    bar: profile('회전 막대', '넓은 전방을 휩쓸어 적을 옆으로 쳐냅니다.', 148, 750, 3, 180, 7, 370),
    drum: profile('수직 드럼', '앞줄을 연속으로 갈아 올립니다.', 86, 250, 2, 65, 4, 200, { launch: true }),
    hammer: profile('해머', '앞쪽을 내려쳐 주변의 적까지 튕겨냅니다.', 185, 1500, 8, 175, 6, 500, {
        splash: 76,
    }),
    claw: profile('집게', '양옆에서 병사들을 한꺼번에 조입니다.', 128, 1000, 5, 80, 5, 460),
    crusher: profile('압쇄기', '턱 사이의 적 하나를 강하게 깨뭅니다.', 105, 1250, 14, 25, 1, 480, {
        halfWidth: 55,
    }),
    arm: profile('다관절 팔', '긴 팔을 뻗어 주먹으로 적 무리를 내리칩니다.', 270, 1250, 8, 180, 6, 540, {
        splash: 67,
    }),
    ring: profile('회전체', '마을을 에워싼 적들을 사방으로 밀어냅니다.', 77, 750, 4, 185, 12, 540),
};

export const MACHINE_BUILDINGS = Object.freeze(
    Object.fromEntries(
        machinePlans.flatMap(([w, h, types]) =>
            types.map((type) => [
                type,
                Object.freeze({
                    ...equipment[type],
                    w: 1,
                    h: 1,
                    unique: true,
                    patternOnly: true,
                    cost: Object.freeze({ parts: 200 * (w * 2) * (h * 2), energy: 0 }),
                    buildMs: 4000,
                    color: '#eeab42',
                }),
            ]),
        ),
    ),
);

export function machineMount(base, type) {
    const extent = type === 'ring' ? 0 : villageShape(base).halfWidth * (type === 'boost' ? -1 : 1);
    return { ...localToWorld(base, extent, 0), dir: villageHeading(base) };
}

function signal(state, hooks, building, origin, point) {
    hooks.effect(state, 'machine', origin.x, origin.y, {
        machine: building.type,
        buildingId: building.id,
        villageId: state.base.villageId,
        dir: origin.dir,
        tx: point.x,
        ty: point.y,
        durationMs: equipment[building.type].machine.durationMs,
    });
}

// Reuse the turret broad phase, hostility, terrain, visibility and stable tie break.
// A core is struck on its near face rather than at its inaccessible center.
function targets(state, rt, hooks, type, origin, visit) {
    const { base } = state;
    const spec = equipment[type].machine;
    const c = Math.cos(origin.dir),
        s = Math.sin(origin.dir);
    const ring = type === 'ring';
    const { halfWidth, halfHeight } = villageShape(base);
    const radius = spec.reach + (ring ? Math.hypot(halfWidth, halfHeight) : 0);
    const visited = [];
    let first;
    const contact = (enemy) => (enemy.isCore ? hullExterior(enemy, origin) : enemy);
    function accepts(enemy) {
        if (enemy.jump || enemy.z > (spec.launch ? 64 : 35)) return false;
        if (type === 'flip' && enemy.isCore) return false;
        const point = contact(enemy);
        if (ring) return hullDistance(base, point) <= spec.reach;
        const dx = point.x - origin.x,
            dy = point.y - origin.y;
        if (dx * c + dy * s < -1 || Math.abs(dy * c - dx * s) > (spec.halfWidth ?? spec.reach)) return false;
        if (first && spec.splash && Math.hypot(point.x - first.x, point.y - first.y) > spec.splash)
            return false;
        return true;
    }
    for (let i = 0; i < spec.hits; i++) {
        const target = hooks.turretEnemy(state, rt, origin, radius, 0, visited, state, null, 0, accepts);
        if (!target) break;
        const point = contact(target);
        first ??= { x: point.x, y: point.y };
        visit(target, point, first);
        visited.push(target);
    }
    return first;
}

// Mechanical cycles are tied to the authoritative tick, including after a fork,
// sleep, restore or move. No animation, runtime cache or wall clock drives a hit.
function phase(state, building, hooks) {
    const { intervalMs } = equipment[building.type].machine;
    return hooks.TIME.tickToMs(state.tick + (building.id % 31)) % intervalMs;
}

// Apply assist to the requested step before terrain and hull sweeps. The hook
// never writes the rival's velocity or locks either player's steering or jump.
export function machineDrive(state, rt, hooks, desired, dtMs) {
    const { base } = state;
    if (base.jump || base.jumpAim || !base.target || !base.moving) return desired;
    const dx = desired.x - base.x,
        dy = desired.y - base.y;
    const length = Math.hypot(dx, dy);
    const heading = villageHeading(base);
    if (!length || dx * Math.cos(heading) + dy * Math.sin(heading) < length * 0.8) return desired;
    let speedGain = 0;
    for (const b of state.buildings) {
        if (b.progress < 1 || (b.type !== 'boost' && b.type !== 'wire')) continue;
        const age = phase(state, b, hooks);
        if (age >= equipment[b.type].machine.durationMs) continue;
        const mount = machineMount(base, b.type);
        if (b.type === 'boost') {
            speedGain += 125;
            if (age < dtMs) signal(state, hooks, b, mount, base);
        } else {
            targets(state, rt, hooks, b.type, mount, (target, point) => {
                if (!target.isCore) return;
                const ux = point.x - mount.x,
                    uy = point.y - mount.y;
                if (dx * ux + dy * uy < length * Math.hypot(ux, uy) * 0.8) return;
                speedGain += 160;
            });
        }
    }
    if (!speedGain) return desired;
    const extra = Math.min(
        (speedGain * dtMs) / 1000,
        Math.max(0, Math.hypot(base.target.x - base.x, base.target.y - base.y) - length),
    );
    return { ...desired, x: desired.x + (dx / length) * extra, y: desired.y + (dy / length) * extra };
}

function hitAngle(type, origin, point, first) {
    const dx = point.x - origin.x,
        dy = point.y - origin.y;
    const angle = Math.atan2(dy, dx);
    if (type === 'wire') return angle + Math.PI;
    if (type === 'bar') return angle + Math.PI / 2;
    if (type === 'claw') {
        const side = dy * Math.cos(origin.dir) - dx * Math.sin(origin.dir);
        return origin.dir + ((side > 0 ? -1 : 1) * Math.PI) / 2;
    }
    if (equipment[type].machine.splash && (point.x !== first.x || point.y !== first.y))
        return Math.atan2(point.y - first.y, point.x - first.x);
    return angle;
}

export function stepMachines(state, rt, hooks) {
    const { base } = state;
    if (base.jump) return;
    for (const building of state.buildings) {
        const { type } = building;
        const spec = equipment[type]?.machine;
        if (!spec || building.progress < 1 || type === 'boost' || (type === 'ram' && !base.moving)) continue;
        if (!hooks.periodDue(state, spec.intervalMs, state.tick + (building.id % 31))) continue;
        const mount = machineMount(base, type);
        const source = { ...mount, side: base.side, factionId: state.factionId, sourceId: base.villageId };
        const first = targets(state, rt, hooks, type, mount, (target, point, center) => {
            // Harpooning another village assists our drive; it never hits their core.
            if (type === 'wire' && target.isCore) return;
            hooks.damage(state, target, spec.damage, source, {
                kind: spec.launch ? 'burst' : type === 'ram' ? 'charge' : 'area',
                speed: spec.speed,
                impulseAngle: hitAngle(type, mount, point, center),
                turret: type,
            });
        });
        if (first) signal(state, hooks, building, mount, first);
    }
}
