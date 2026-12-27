import { ChallengeLedger } from './challenges.js';
import { CombatChallengeTracker, CombatTargetMarks } from './challenge-combat.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { horizontal, vertical, clawMount, rotorRate } from './machine-mounts.js';
import { machinePlans } from './rect-build.js';
import { VillageHull, VillageFrame } from './village-footprint.js';

// Reach starts at the hull, so expanding the deck never buries a front weapon.
class MachineSpec {
    static profile(name, description, reach, intervalMs, mass, speed, hits, durationMs, options = {}) {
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
    static rotor(name, description, reach, hits, options = {}) {
        return MachineSpec.profile(name, description, reach, null, 2, 0, hits, 200, { rotor: true, ...options });
    }
}
const nose = 113;
const saw = horizontal({});
const drum = { x: 160, r: 38, halfWidth: 90 };
const bar = { x: 165, r: DMath.hypot(115, 18) };
const hammerCenter = 133;
const equipment = {
    ram: MachineSpec.profile('충각', '마을이 전진할 때 앞에 닿은 적을 들이받습니다.', 63, null, null, 0, 3, 240),
    boost: MachineSpec.profile('추진기', '목적지를 향해 전진할 때 짧게 가속합니다.', 0, 2000, 0, 0, 0, 500),
    saw: MachineSpec.rotor(
        '수평 톱날',
        '양쪽 톱날이 적을 회전 방향으로 튕겨냅니다.',
        DMath.hypot(saw.x - nose, saw.offset) + saw.r,
        4,
    ),
    vertical: MachineSpec.rotor(
        '수직 톱날',
        '정면에서 충돌한 적을 위로 쳐올립니다.',
        DMath.hypot(vertical.x - nose + vertical.r, vertical.halfWidth),
        2,
        { launch: true },
    ),
    flip: MachineSpec.profile('플리퍼', '앞줄의 병사들을 퍼 올려 뒤로 날립니다.', 107, 1250, 3, 260, 5, 480, {
        launch: true,
    }),
    wire: MachineSpec.profile(
        '견인 와이어',
        '병사를 끌어당깁니다. 마을에 걸리면 내 마을이 다가갑니다.',
        380,
        1500,
        1,
        300,
        1,
        450,
    ),
    bar: MachineSpec.rotor('회전 막대', '끝에 가까울수록 더 세게 튕겨냅니다.', bar.x - nose + bar.r, 7),
    drum: MachineSpec.rotor(
        '수직 드럼',
        '드럼에 부딪힌 적을 위로 날립니다.',
        DMath.hypot(drum.x - nose + drum.r, drum.halfWidth),
        4,
        { launch: true },
    ),
    hammer: MachineSpec.profile(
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
    claw: MachineSpec.profile('집게', '양옆에서 병사들을 한꺼번에 조입니다.', 128, 1000, 5, 220, 5, 460, {
        windupMs: 200,
        halfWidth: clawMount.h,
    }),
    crusher: MachineSpec.profile('압쇄기', '턱 사이의 적 하나를 강하게 깨뭅니다.', 105, 1250, 14, 420, 1, 480, {
        halfWidth: 55,
        windupMs: 300,
    }),
    arm: MachineSpec.profile('다관절 팔', '긴 팔을 뻗어 주먹으로 적 무리를 내리칩니다.', 270, 1250, 8, 180, 6, 540, {
        splash: 67,
        windupMs: 300,
    }),
    ring: MachineSpec.rotor('회전체', '회전하는 외곽에 부딪힌 적을 밀어냅니다.', 77, 12),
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

export class MachineGeometry {
    static mount(base, type) {
        const extent = type === 'ring' ? 0 : VillageFrame.shape(base).halfWidth * (type === 'boost' ? -1 : 1);
        return { ...VillageFrame.toWorld(base, extent, 0), dir: VillageFrame.heading(base) };
    }

    static hitAngle(type, origin, point, first) {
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
}

// One transient broad/narrow-phase query owns its ordered contact set.
class MachineContactQuery {
    #context;
    #visited = [];
    #first;
    #geometry;
    constructor(state, rt, hooks, type, origin) {
        this.#context = { state, rt, hooks, type, origin };
        const { base } = state;
        const spec = equipment[type].machine;
        const c = DMath.cos(origin.dir),
            s = DMath.sin(origin.dir);
        const ring = type === 'ring';
        const { halfWidth, halfHeight } = VillageFrame.shape(base);
        const inner = DMath.hypot(halfWidth, halfHeight);
        const outer = (inner * 175) / 132;
        // Ram reach is measured to the target centre, so a giant body
        // touching the hull sits further out than the reach itself.
        const radius =
            (ring ? outer : spec.reach) +
            (spec.rotor || type === 'hammer' || type === 'ram' ? hooks.actorRadiusLimit(state) : 0);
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
        this.#geometry = { base, spec, c, s, ring, inner, outer, radius, pair, roller, head };
    }
    static #gap(enemy, center) {
        return enemy.isCore
            ? VillageHull.distance(enemy, center)
            : DMath.hypot(enemy.x - center.x, enemy.y - center.y) - enemy.radius;
    }
    #contact(enemy) {
        return enemy.isCore ? VillageHull.exterior(enemy, this.#context.origin) : enemy;
    }
    #ringAccepts(enemy) {
        const { origin } = this.#context,
            { base, outer, inner } = this.#geometry;
        const distance = MachineContactQuery.#gap(enemy, origin);
        if (distance > outer) return false;
        if (!enemy.isCore) return distance + 2 * enemy.radius >= inner;
        const far = VillageFrame.toLocal(enemy, base.x, base.y);
        const size = VillageFrame.shape(enemy);
        return DMath.hypot(Math.abs(far.x) + size.halfWidth, Math.abs(far.y) + size.halfHeight) >= inner;
    }
    #rollerAccepts(enemy) {
        const { head, roller, c, s } = this.#geometry;
        if (enemy.isCore && VillageHull.distance(enemy, head) === 0) return true;
        const point = enemy.isCore ? VillageHull.exterior(enemy, head) : enemy;
        const x = point.x - head.x,
            y = point.y - head.y;
        const forward = Math.max(0, Math.abs(x * c + y * s) - roller.r);
        const lateral = Math.max(0, Math.abs(y * c - x * s) - roller.halfWidth);
        return DMath.hypot(forward, lateral) <= (enemy.isCore ? 0 : enemy.radius);
    }
    #forwardAccepts(enemy) {
        const { origin } = this.#context,
            { c, s, spec } = this.#geometry;
        const point = this.#contact(enemy);
        const dx = point.x - origin.x,
            dy = point.y - origin.y;
        if (dx * c + dy * s < -1 || Math.abs(dy * c - dx * s) > (spec.halfWidth ?? spec.reach)) return false;
        // The broad phase now includes the target radius; the ram itself
        // only reaches spec.reach past the hull surface.
        if (this.#context.type === 'ram' && dx * c + dy * s > spec.reach + (enemy.isCore ? 0 : enemy.radius ?? 0))
            return false;
        if (this.#first && spec.splash && DMath.hypot(point.x - this.#first.x, point.y - this.#first.y) > spec.splash)
            return false;
        return true;
    }
    #accepts(enemy) {
        const { type } = this.#context,
            { spec, ring, pair, head, roller } = this.#geometry;
        if (enemy.jump || enemy.z > (spec.launch ? 64 : 35)) return false;
        if (type === 'flip' && enemy.isCore) return false;
        // The broad phase includes the body's radius. Narrow it to the
        // actual swept blade, never the entire half-disc ahead of the hull.
        if (ring) return this.#ringAccepts(enemy);
        if (pair)
            return (
                MachineContactQuery.#gap(enemy, pair[0]) <= saw.r || MachineContactQuery.#gap(enemy, pair[1]) <= saw.r
            );
        if (type === 'bar') return MachineContactQuery.#gap(enemy, head) <= bar.r;
        if (type === 'hammer') return MachineContactQuery.#gap(enemy, head) <= spec.splash;
        if (roller) return this.#rollerAccepts(enemy);
        return this.#forwardAccepts(enemy);
    }
    #radius(target, distance) {
        const { pair, roller, ring, inner } = this.#geometry;
        if (roller) return roller.r;
        if (pair) return saw.r;
        if (ring) return inner;
        return Math.min(bar.r, distance + (target.isCore ? 0 : target.radius));
    }
    #blades(target) {
        const { pair } = this.#geometry;
        if (!pair || target.isCore) return 0;
        return (
            (MachineContactQuery.#gap(target, pair[0]) <= saw.r ? 1 : 0) |
            (MachineContactQuery.#gap(target, pair[1]) <= saw.r ? 2 : 0)
        );
    }
    #rotorStrike(target, point) {
        const { origin, type } = this.#context,
            { pair, head, roller, ring } = this.#geometry;
        // At equal depth the two opposite tangents cancel. A single
        // body receives only one impulse even if both blades hit it.
        const side = pair
            ? Math.sign(MachineContactQuery.#gap(target, pair[1]) - MachineContactQuery.#gap(target, pair[0]))
            : 1;
        const hub = pair ? pair[side < 0 ? 1 : 0] : (head ?? origin);
        const edge = target.isCore ? VillageHull.exterior(target, hub) : point;
        const x = edge.x - hub.x,
            y = edge.y - hub.y;
        const distance = DMath.hypot(x, y);
        const radius = this.#radius(target, distance);
        const speed = rotorRate[type] * radius;
        // The rim drives along its tangent, while the advancing hull
        // pushes outward. Rollers lift along Z instead of sideways.
        const tangent = distance ? (side * Math.min(1, distance / radius)) / distance : 0;
        const normal = ring ? DMath.atan2(y, x) : origin.dir;
        const sweep = type === 'bar' ? 1.5 : 0.8;
        const angle = roller
            ? normal
            : DMath.atan2(DMath.sin(normal) + x * tangent * sweep, DMath.cos(normal) - y * tangent * sweep);
        return { speed, angle };
    }
    scan(visit) {
        const { state, rt, hooks, origin } = this.#context,
            { spec, radius } = this.#geometry;
        const accepts = (enemy) => this.#accepts(enemy);
        for (let i = 0; i < spec.hits; i++) {
            const target = hooks.turretEnemy(state, rt, origin, radius, 0, this.#visited, state, null, 0, accepts);
            if (!target) break;
            const point = this.#contact(target);
            this.#first ??= { x: point.x, y: point.y };
            if (!visit) return this.#first;
            const blades = this.#blades(target);
            const strike = spec.rotor ? this.#rotorStrike(target, point) : undefined;
            visit(target, point, this.#first, blades, strike);
            this.#visited.push(target);
        }
        return this.#first;
    }
}

// Building.contacts remains the only serialized contact history. The owner
// binds the living building record and does not keep transitory hit state.
class MountedMachine {
    #state;
    #hooks;
    #building;
    constructor(state, hooks, building) {
        this.#state = state;
        this.#hooks = hooks;
        this.#building = building;
    }
    #clearContacts() {
        delete this.#building.contacts;
    }
    #commitContacts(touching) {
        if (touching.length) this.#building.contacts = touching;
        else if (this.#building.contacts) this.#clearContacts();
    }
    #signal(origin, point, ageMs = 0) {
        const state = this.#state,
            hooks = this.#hooks,
            building = this.#building;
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

    #phase() {
        const state = this.#state,
            hooks = this.#hooks,
            building = this.#building;
        const { intervalMs } = equipment[building.type].machine;
        return hooks.TIME.tickToMs(state.tick + (building.id % 31)) % intervalMs;
    }

    assist(rt, dx, dy, length, dtMs) {
        const state = this.#state,
            hooks = this.#hooks,
            b = this.#building,
            { base } = state;
        const age = this.#phase();
        if (age >= equipment[b.type].machine.durationMs) return { speedGain: 0, boosted: false };
        const mount = MachineGeometry.mount(base, b.type);
        let speedGain = 0,
            boosted = false;
        if (b.type === 'boost') {
            speedGain += 125;
            boosted = true;
            if (age < dtMs) this.#signal(mount, base);
        } else {
            new MachineContactQuery(state, rt, hooks, b.type, mount).scan((target, point) => {
                if (!target.isCore) return;
                const ux = point.x - mount.x,
                    uy = point.y - mount.y;
                if (dx * ux + dy * uy < length * DMath.hypot(ux, uy) * 0.8) return;
                speedGain += 160;
            });
        }
        return { speedGain, boosted };
    }

    advance(rt) {
        const state = this.#state,
            hooks = this.#hooks,
            building = this.#building,
            { base } = state;
        const { type } = building;
        const spec = equipment[type]?.machine;
        if (!spec || building.progress < 1 || type === 'boost') return;
        if (base.jump) {
            this.#clearContacts();
            return;
        }
        const continuous = spec.rotor || type === 'ram';
        const tick = state.tick + (building.id % 31);
        const windup =
            spec.windupMs && hooks.periodDue(state, spec.intervalMs, tick + spec.windupMs / hooks.TIME.stepMs);
        if (!continuous && !windup && !hooks.periodDue(state, spec.intervalMs, tick)) return;
        const mount = MachineGeometry.mount(base, type);
        if (windup) {
            // Telegraph the next cycle. Retest from scratch at impact so an
            // enemy can dodge, and quiet simulations never need an FX record.
            const aim = new MachineContactQuery(state, rt, hooks, type, mount).scan(null);
            if (aim) this.#signal(mount, aim);
            return;
        }
        this.#strikeBatch(rt, mount, type, spec, continuous);
    }
    #strikeBatch(rt, mount, type, spec, continuous) {
        const state = this.#state,
            hooks = this.#hooks,
            { base } = state;
        const source = { ...mount, side: base.side, factionId: state.factionId, sourceId: base.villageId };
        const tracked = ChallengeLedger.view(state);
        const batch = { unitsHit: 0, bladeMask: 0, touching: [], struck: false };
        const context = { continuous, type, source, mount, spec, tracked };
        const first = new MachineContactQuery(state, rt, hooks, type, mount).scan(
            (target, point, center, blades, strike) =>
                this.#hit(rt, target, point, center, blades, strike, context, batch),
        );
        this.#commitContacts(batch.touching);
        this.#award(batch.unitsHit, batch.bladeMask, type);
        if (first && batch.struck) this.#signal(mount, first, spec.windupMs);
    }
    #hit(rt, target, point, center, blades, strike, context, batch) {
        const building = this.#building;
        const { continuous, type, source, mount, spec, tracked } = context;
        if (continuous && building.contacts?.includes(target.id)) {
            batch.touching.push(target.id);
            return;
        }
        // Harpooning another village assists our drive; it never hits their core.
        if (type === 'wire' && target.isCore) {
            batch.struck = true;
            return;
        }
        const { hp, grounded } = this.#damage(rt, target, source, mount, point, center, strike, spec, type);
        if (target.hp >= hp) return;
        if (continuous) batch.touching.push(target.id);
        batch.struck = true;
        this.#trackHit(tracked, target, grounded, blades, batch, type);
    }
    #damage(rt, target, source, mount, point, center, strike, spec, type) {
        const state = this.#state,
            hooks = this.#hooks,
            { base } = state;
        const hp = target.hp;
        const grounded = !(target.z > 0 || (target.link?.vz ?? target.impact?.vzFP) > 0);
        hooks.impact(state, rt, target, source, {
            mass: spec.mass ?? base.cols * base.rows,
            kind: spec.launch ? 'burst' : type === 'ram' ? 'charge' : 'area',
            speed: strike?.speed ?? spec.speed,
            impulseAngle: strike?.angle ?? MachineGeometry.hitAngle(type, mount, point, center),
            lift: spec.launch ? 1 : spec.rotor || spec.splash || type === 'ram' ? 0.65 : 0,
            turret: type,
        });

        return { hp, grounded };
    }
    #trackHit(tracked, target, grounded, blades, batch, type) {
        const state = this.#state;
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
        batch.unitsHit++;
        batch.bladeMask |= blades;
    }
    #award(unitsHit, bladeMask, type) {
        const state = this.#state;
        if (unitsHit) {
            if (type === 'ram') ChallengeLedger.of(state).progress('saw', unitsHit);
            if (type === 'vertical') ChallengeLedger.of(state).progress('drum', unitsHit);
            if (type === 'claw') ChallengeLedger.of(state).progress('crusher', unitsHit);
            // One body spanning both blades still counts as one victim.
            if (type === 'saw') ChallengeLedger.of(state).progress('bar', bladeMask === 3 && unitsHit >= 2 ? 2 : 1);
        }
    }
}

// Per-village registry mirrors the arsenal port, without adding snapshot data.
export class MountedMachineRegistry {
    #owners = new WeakMap();
    #hooks;
    constructor(hooks) {
        this.#hooks = hooks;
    }
    for(state) {
        let owner = this.#owners.get(state);
        if (!owner) {
            owner = new MountedMachines(state, this.#hooks);
            this.#owners.set(state, owner);
        }
        return owner;
    }
}
class MountedMachines {
    #state;
    #hooks;
    #machines = new WeakMap();
    constructor(state, hooks) {
        this.#state = state;
        this.#hooks = hooks;
    }
    #mount(building) {
        let machine = this.#machines.get(building);
        if (!machine) {
            machine = new MountedMachine(this.#state, this.#hooks, building);
            this.#machines.set(building, machine);
        }
        return machine;
    }
    advance(rt) {
        for (const building of this.#state.buildings)
            if (equipment[building.type]?.machine) this.#mount(building).advance(rt);
    }
    // Apply assist to the requested step before terrain and hull sweeps. The hook
    // never writes the rival's velocity or locks either player's steering or jump.
    drive(rt, desired, dtMs) {
        const state = this.#state;
        const { base } = state;
        if (base.jump || base.jumpAim || !base.target || !base.moving) return desired;
        const dx = desired.x - base.x,
            dy = desired.y - base.y;
        const length = DMath.hypot(dx, dy);
        const heading = VillageFrame.heading(base);
        if (!length || dx * DMath.cos(heading) + dy * DMath.sin(heading) < length * 0.8) return desired;
        let speedGain = 0,
            boosted = false;
        for (const b of state.buildings) {
            if (b.progress < 1 || (b.type !== 'boost' && b.type !== 'wire')) continue;
            const assist = this.#mount(b).assist(rt, dx, dy, length, dtMs);
            speedGain += assist.speedGain;
            boosted ||= assist.boosted;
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
}
