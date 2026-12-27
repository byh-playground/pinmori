import { ChallengeLedger } from './challenges.js';
import { CombatChallengeTracker, CombatTargetMarks } from './challenge-combat.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { horizontal, vertical, clawMount, rotorRate } from './machine-mounts.js';
import { machinePlans } from './rect-build.js';
import {
    VillageHull, VillageFrame,
} from './village-footprint.js';

// Reach starts at the hull, so expanding the deck never buries a front weapon.
function profile(name, description, reach, intervalMs, mass, speed, hits, durationMs, options = {}) {
    return {
        name,
        description,
        machine: Object.freeze({
            reach,
            intervalMs,
            mass,
            speed,
            hits,
            durationMs,
            ...options,
        }),
    };
}
// Rotors have no damage clock. A single contact lasts until separation.
function rotor(name, description, reach, hits, options = {}) {
    return profile(name, description, reach, null, 2, 0, hits, 200, { rotor: true, ...options });
}
const nose = 113;
const saw = horizontal({});
const drum = { x: 160, r: 38, halfWidth: 90 };
const bar = { x: 165, r: DMath.hypot(115, 18) };
const hammerCenter = 133;
const equipment = {
    ram: profile('충각', '마을이 전진할 때 앞에 닿은 적을 들이받습니다.', 63, null, null, 0, 3, 240),
    boost: profile('추진기', '목적지를 향해 전진할 때 짧게 가속합니다.', 0, 2000, 0, 0, 0, 500),
    saw: rotor(
        '수평 톱날',
        '양쪽 톱날이 적을 회전 방향으로 튕겨냅니다.',
        DMath.hypot(saw.x - nose, saw.offset) + saw.r,
        4,
    ),
    vertical: rotor(
        '수직 톱날',
        '정면에서 충돌한 적을 위로 쳐올립니다.',
        DMath.hypot(vertical.x - nose + vertical.r, vertical.halfWidth),
        2,
        { launch: true },
    ),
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
    bar: rotor(
        '회전 막대',
        '끝에 가까울수록 더 세게 튕겨냅니다.',
        bar.x - nose + bar.r,
        7,
    ),
    drum: rotor(
        '수직 드럼',
        '드럼에 부딪힌 적을 위로 날립니다.',
        DMath.hypot(drum.x - nose + drum.r, drum.halfWidth),
        4,
        { launch: true },
    ),
    hammer: profile(
        '해머',
        '앞쪽을 내려쳐 주변의 적까지 튕겨냅니다.',
        hammerCenter + 76,
        1500,
        8,
        175,
        6,
        500,
        {
            splash: 76,
            windupMs: 200,
        },
    ),
    claw: profile('집게', '양옆에서 병사들을 한꺼번에 조입니다.', 128, 1000, 5, 220, 5, 460, {
        windupMs: 200,
        halfWidth: clawMount.h,
    }),
    crusher: profile('압쇄기', '턱 사이의 적 하나를 강하게 깨뭅니다.', 105, 1250, 14, 420, 1, 480, {
        halfWidth: 55,
        windupMs: 300,
    }),
    arm: profile('다관절 팔', '긴 팔을 뻗어 주먹으로 적 무리를 내리칩니다.', 270, 1250, 8, 180, 6, 540, {
        splash: 67,
        windupMs: 300,
    }),
    ring: rotor('회전체', '회전하는 외곽에 부딪힌 적을 밀어냅니다.', 77, 12),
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
    const extent = type === 'ring' ? 0 : VillageFrame.shape(base).halfWidth * (type === 'boost' ? -1 : 1);
    return { ...VillageFrame.toWorld(base, extent, 0), dir: VillageFrame.heading(base) };
}

function signal(state, hooks, building, origin, point, ageMs = 0) {
    hooks.effect(state, 'machine', origin.x, origin.y, {
        machine: building.type,
        ageMs,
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
    const c = DMath.cos(origin.dir),
        s = DMath.sin(origin.dir);
    const ring = type === 'ring';
    const { halfWidth, halfHeight } = VillageFrame.shape(base);
    const inner = DMath.hypot(halfWidth, halfHeight);
    const outer = (inner * 175) / 132;
    const radius =
        (ring ? outer : spec.reach) + (spec.rotor || type === 'hammer' ? hooks.actorRadiusLimit(state) : 0);
    const at = (x, y = 0) => VillageFrame.toWorld(base, halfWidth + x - nose, y);
    const pair = type === 'saw' && [at(saw.x, saw.offset), at(saw.x, -saw.offset)];
    const roller = type === 'drum' ? drum : type === 'vertical' ? vertical : null;
    const head = roller
        ? at(roller.x)
        : type === 'bar'
          ? at(bar.x)
          : type === 'hammer'
            ? at(nose + hammerCenter)
            : null;
    const visited = [];
    let first;
    const contact = (enemy) => (enemy.isCore ? VillageHull.exterior(enemy, origin) : enemy);
    function gap(enemy, center) {
        return enemy.isCore
            ? VillageHull.distance(enemy, center)
            : DMath.hypot(enemy.x - center.x, enemy.y - center.y) - enemy.radius;
    }
    function accepts(enemy) {
        if (enemy.jump || enemy.z > (spec.launch ? 64 : 35)) return false;
        if (type === 'flip' && enemy.isCore) return false;
        // The broad phase includes the body's radius. Narrow it to the
        // actual swept blade, never the entire half-disc ahead of the hull.
        if (ring) {
            const distance = gap(enemy, origin);
            if (distance > outer) return false;
            if (!enemy.isCore) return distance + 2 * enemy.radius >= inner;
            const far = VillageFrame.toLocal(enemy, base.x, base.y);
            const size = VillageFrame.shape(enemy);
            return DMath.hypot(Math.abs(far.x) + size.halfWidth, Math.abs(far.y) + size.halfHeight) >= inner;
        }
        if (pair) return gap(enemy, pair[0]) <= saw.r || gap(enemy, pair[1]) <= saw.r;
        if (type === 'bar') return gap(enemy, head) <= bar.r;
        if (type === 'hammer') return gap(enemy, head) <= spec.splash;
        if (roller) {
            if (enemy.isCore && VillageHull.distance(enemy, head) === 0) return true;
            const point = enemy.isCore ? VillageHull.exterior(enemy, head) : enemy;
            const x = point.x - head.x,
                y = point.y - head.y;
            const forward = Math.max(0, Math.abs(x * c + y * s) - roller.r);
            const lateral = Math.max(0, Math.abs(y * c - x * s) - roller.halfWidth);
            return DMath.hypot(forward, lateral) <= (enemy.isCore ? 0 : enemy.radius);
        }
        const point = contact(enemy);
        const dx = point.x - origin.x,
            dy = point.y - origin.y;
        if (dx * c + dy * s < -1 || Math.abs(dy * c - dx * s) > (spec.halfWidth ?? spec.reach)) return false;
        if (first && spec.splash && DMath.hypot(point.x - first.x, point.y - first.y) > spec.splash)
            return false;
        return true;
    }
    for (let i = 0; i < spec.hits; i++) {
        const target = hooks.turretEnemy(state, rt, origin, radius, 0, visited, state, null, 0, accepts);
        if (!target) break;
        const point = contact(target);
        first ??= { x: point.x, y: point.y };
        if (!visit) return first;
        const blades = pair && !target.isCore
            ? (gap(target, pair[0]) <= saw.r ? 1 : 0) | (gap(target, pair[1]) <= saw.r ? 2 : 0)
            : 0;
        let strike;
        if (spec.rotor) {
            // At equal depth the two opposite tangents cancel. A single
            // body receives only one impulse even if both blades hit it.
            const side = pair ? Math.sign(gap(target, pair[1]) - gap(target, pair[0])) : 1;
            const hub = pair ? pair[side < 0 ? 1 : 0] : head ?? origin;
            const edge = target.isCore ? VillageHull.exterior(target, hub) : point;
            const x = edge.x - hub.x, y = edge.y - hub.y;
            const distance = DMath.hypot(x, y);
            const radius = roller ? roller.r : pair ? saw.r : ring ? inner : Math.min(bar.r, distance + (target.isCore ? 0 : target.radius));
            const speed = rotorRate[type] * radius;
            // The rim drives along its tangent, while the advancing hull
            // pushes outward. Rollers lift along Z instead of sideways.
            const tangent = distance ? side * Math.min(1, distance / radius) / distance : 0;
            const normal = ring ? DMath.atan2(y, x) : origin.dir;
            const sweep = type === 'bar' ? 1.5 : 0.8;
            const angle = roller ? normal : DMath.atan2(
                DMath.sin(normal) + x * tangent * sweep, DMath.cos(normal) - y * tangent * sweep);
            strike = { speed, angle };
        }
        visit(target, point, first, blades, strike);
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
    const length = DMath.hypot(dx, dy);
    const heading = VillageFrame.heading(base);
    if (!length || dx * DMath.cos(heading) + dy * DMath.sin(heading) < length * 0.8) return desired;
    let speedGain = 0, boosted = false;
    for (const b of state.buildings) {
        if (b.progress < 1 || (b.type !== 'boost' && b.type !== 'wire')) continue;
        const age = phase(state, b, hooks);
        if (age >= equipment[b.type].machine.durationMs) continue;
        const mount = machineMount(base, b.type);
        if (b.type === 'boost') {
            speedGain += 125;
            boosted = true;
            if (age < dtMs) signal(state, hooks, b, mount, base);
        } else {
            targets(state, rt, hooks, b.type, mount, (target, point) => {
                if (!target.isCore) return;
                const ux = point.x - mount.x,
                    uy = point.y - mount.y;
                if (dx * ux + dy * uy < length * DMath.hypot(ux, uy) * 0.8) return;
                speedGain += 160;
            });
        }
    }
    if (!speedGain) return desired;
    const extra = Math.min(
        (speedGain * dtMs) / 1000,
        Math.max(0, DMath.hypot(base.target.x - base.x, base.target.y - base.y) - length),
    );
    const tracked = boosted && extra > 0 && ChallengeLedger.view(state);
    if (tracked) ChallengeLedger.of(state).markBoost(state.tick);
    return { ...desired, x: desired.x + (dx / length) * extra, y: desired.y + (dy / length) * extra };
}

function hitAngle(type, origin, point, first) {
    const dx = point.x - origin.x,
        dy = point.y - origin.y;
    const angle = DMath.atan2(dy, dx);
    if (type === 'wire') return angle + Math.PI;
    if (type === 'ram' || type === 'flip') return origin.dir;
    if (type === 'claw') {
        const side = dy * DMath.cos(origin.dir) - dx * DMath.sin(origin.dir);
        return origin.dir + ((side > 0 ? -1 : 1) * Math.PI) / 2;
    }
    if (equipment[type].machine.splash && (point.x !== first.x || point.y !== first.y))
        return DMath.atan2(point.y - first.y, point.x - first.x);
    return angle;
}

export function stepMachines(state, rt, hooks) {
    const { base } = state;
    for (const building of state.buildings) {
        const { type } = building;
        const spec = equipment[type]?.machine;
        if (!spec || building.progress < 1 || type === 'boost') continue;
        if (base.jump) {
            delete building.contacts;
            continue;
        }
        const continuous = spec.rotor || type === 'ram';
        const tick = state.tick + (building.id % 31);
        const windup =
            spec.windupMs &&
            hooks.periodDue(state, spec.intervalMs, tick + spec.windupMs / hooks.TIME.stepMs);
        if (!continuous && !windup && !hooks.periodDue(state, spec.intervalMs, tick)) continue;
        const mount = machineMount(base, type);
        if (windup) {
            // Telegraph the next cycle. Retest from scratch at impact so an
            // enemy can dodge, and quiet simulations never need an FX record.
            const aim = targets(state, rt, hooks, type, mount, null);
            if (aim) signal(state, hooks, building, mount, aim);
            continue;
        }
        const source = { ...mount, side: base.side, factionId: state.factionId, sourceId: base.villageId };
        const tracked = ChallengeLedger.view(state);
        let unitsHit = 0, bladeMask = 0;
        const touching = [];
        let struck = false;
        const first = targets(state, rt, hooks, type, mount, (target, point, center, blades, strike) => {
            if (continuous && building.contacts?.includes(target.id)) {
                touching.push(target.id);
                return;
            }
            // Harpooning another village assists our drive; it never hits their core.
            if (type === 'wire' && target.isCore) {
                struck = true;
                return;
            }
            const hp = target.hp;
            const grounded = !(target.z > 0 || (target.link?.vz ?? target.impact?.vzFP) > 0);
            hooks.impact(state, rt, target, source, {
                mass: spec.mass ?? base.cols * base.rows,
                kind: spec.launch ? 'burst' : type === 'ram' ? 'charge' : 'area',
                speed: strike?.speed ?? spec.speed,
                impulseAngle: strike?.angle ?? hitAngle(type, mount, point, center),
                lift: spec.launch ? 1 : spec.rotor || spec.splash || type === 'ram' ? 0.65 : 0,
                turret: type,
            });
            if (target.hp >= hp) return;
            if (continuous) touching.push(target.id);
            struck = true;
            if (!tracked) return;
            if (target.isCore) {
                if (type === 'ram' && tracked.memory.boostTick === state.tick)
                    ChallengeLedger.of(state).progress('engine', 1);
                return;
            }
            if (type === 'wire' && target.hp > 0 && !tracked.unlocked.includes('claw')) {
                CombatTargetMarks.of(target.ownerUnit ?? target).wire(state.id, state.tick);
            }
            CombatChallengeTracker.of(state).bossContact(target.ownerUnit ?? target, type);
            if (type === 'vertical' && (!grounded || !((target.link?.vz ?? target.impact?.vzFP) > 0))) return;
            unitsHit++;
            bladeMask |= blades;
        });
        if (touching.length) building.contacts = touching;
        else if (building.contacts) delete building.contacts;
        if (unitsHit) {
            if (type === 'ram') ChallengeLedger.of(state).progress('saw', unitsHit);
            if (type === 'vertical') ChallengeLedger.of(state).progress('drum', unitsHit);
            if (type === 'claw') ChallengeLedger.of(state).progress('crusher', unitsHit);
            // One body spanning both blades still counts as one victim.
            if (type === 'saw') ChallengeLedger.of(state).progress('bar', bladeMask === 3 && unitsHit >= 2 ? 2 : 1);
        }
        if (first && struck) signal(state, hooks, building, mount, first, spec.windupMs);
    }
}
