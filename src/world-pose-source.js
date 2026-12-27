import { UnitImpactModel } from './unit-impact.js';
import { MAX_LINKS } from './body-layout.js';
import { RenderObject } from '@gamekit/multiplayer';
import { CONFIG, presentationTimelines } from '@game/sim';
import { SalvageSite } from '@game/salvage';
import { CombatLabelMotion, COMBAT_LABELS } from './combat-labels.js';

const HIT_SPARK_MS = CONFIG.timing.simulationStepMs;
const KILL_SPARK_MS = HIT_SPARK_MS * 2;
const FUSE_WAVE_MS = 360;


export class PoseVisibility {
    static unit(unit) { return unit.hp > 0 ||
    UnitImpactModel.isAirborne(unit) ||
    unit.fuseQueued ||
    (unit.special?.kind === 'fuse' && unit.special.phase === 'warning'); }
    static effectDuration(effect) {
        if (effect.type === 'hit')
            return Math.min(effect.durationMs, Number.isFinite(effect.dir) ? COMBAT_LABELS.sparkMs : HIT_SPARK_MS);
        if (effect.type === 'repair-beam') return Math.min(effect.durationMs, COMBAT_LABELS.repairBeamMs);
        if (effect.type === 'kill')
            return Math.min(effect.durationMs, KILL_SPARK_MS);
        if (effect.attackKind === 'fuse')
            return Math.min(effect.durationMs, FUSE_WAVE_MS);
        return effect.durationMs;
    }

    // Only declared presentation fields are sampled; authoritative simulation objects
    // remain untouched. Stable IDs let the SDK keep spawn/despawn and movement together.
}
export const { unit: presentUnit, effectDuration } = PoseVisibility;

class VillagePose extends RenderObject {
    static renderSchema = {
        id: this.STEP,
        villageId: this.STEP,
        identity: this.STEP,
        factionId: this.STEP,
        radius: this.STEP,
        isCore: this.STEP,
        x: this.POSITION_X,
        y: this.POSITION_Y,
        hp: this.STEP,
        hitMs: this.DECAY,
        maxHp: this.STEP,
        stage: this.STEP,
        cols: this.STEP,
        compactGrid: this.STEP,
        rows: this.STEP,
        moving: this.STEP,
        overclock: this.LINEAR,
        'jump.startedMs': this.STATE_KEY,
        'jump.distance': this.STEP,
        'jump.vertical.atMs': this.STEP,
        'jump.vertical.z': this.STEP,
        'jump.vertical.vz': this.STEP,
        'jumpAim.startedMs': this.STATE_KEY,
        jumpReadyMs: this.STEP,
        'orbit.count': this.STATE_KEY,
        'orbit.phase': this.CYCLE,
        'orbit.clearance': this.LINEAR,
        'orbit.speed': this.LINEAR,
        'orbit.fast': this.STEP,
        'orbit.powered': this.STEP,
        heading: this.ANGLE,
        target: this.STEP,
    };
}
class BuildingPose extends RenderObject {
    static renderSchema = {
        id: this.STEP,
        type: this.STEP,
        col: this.STEP,
        row: this.STEP,
        w: this.STEP,
        h: this.STEP,
        cells: this.STEP,
        progress: this.LINEAR,
        'scan.tick': this.STEP,
        'weapon.dir': this.ANGLE,
    };
}
class UnitPose extends RenderObject {
    static renderSchema = {
        buildingId: this.STEP,
        id: this.STEP,
        x: this.POSITION_X,
        y: this.POSITION_Y,
        z: this.LINEAR,
        dir: this.ANGLE,
        type: this.STEP,
        side: this.STEP,
        factionId: this.STEP,
        villageId: this.STEP,
        hp: this.STEP,
        maxHp: this.STEP,
        radius: this.STEP,
        action: this.STEP,
        board: this.STEP,
        boardId: this.STEP,
        level: this.STEP,
        carry: this.STEP,
        'spawnOrigin.habitatId': this.STEP,
        'spawnOrigin.generation': this.STEP,
        attackMs: this.DECAY,
        hitMs: this.DECAY,
        hitStopMs: this.STEP,
        'impact.vxFP': this.LINEAR,
        'impact.vyFP': this.LINEAR,
        'impact.vzFP': this.STEP,
        'impact.durationMs': this.STEP,
        'impact.remainingMs': this.COUNTDOWN_MS,
    };
}
class AbilityUnitPose extends UnitPose {
    static renderSchema = {
        ...UnitPose.renderSchema,
        'special.kind': this.STEP,
        'special.phase': this.STATE_KEY,
        'special.originX': this.LINEAR,
        'special.originY': this.LINEAR,
        'special.targetX': this.LINEAR,
        'special.targetY': this.LINEAR,
        'special.radius': this.STEP,
        'special.width': this.STEP,
        'special.angle': this.STEP,
        'special.durationMs': this.STEP,
        'special.remainingMs': this.COUNTDOWN_MS,
        fuseQueued: this.STEP,
    };
}
class BossUnitPose extends AbilityUnitPose {
    static renderSchema = {
        ...AbilityUnitPose.renderSchema,
        boss: this.STEP,
        giant: this.STEP,
        exposedMs: this.COUNTDOWN_MS,
        'bossAction.id': this.STATE_KEY,
        'bossAction.radius': this.STEP,
        'bossAction.x': this.STEP,
        'bossAction.y': this.STEP,
        'bossAction.angle': this.STEP,
        'bossAction.reach': this.STEP,
        'bossAction.durationMs': this.STEP,
        'bossAction.remainingMs': this.COUNTDOWN_MS,
    };
}
// Inline each link's scalar paths so the SDK interpolates it on the same
// tick boundaries as the head. Only the head owns POSITION_X/Y.
class ArticulatedPose extends BossUnitPose {
    static renderSchema = {
        ...BossUnitPose.renderSchema,
        ...Object.fromEntries(Array.from({ length: MAX_LINKS }, (_, i) => [
            ['chain.' + i + '.x', this.LINEAR],
            ['chain.' + i + '.y', this.LINEAR],
            ['chain.' + i + '.z', this.LINEAR],
            ['chain.' + i + '.dir', this.ANGLE],
            ['chain.' + i + '.taper', this.STEP],
        ]).flat()),
    };
}
class LootPose extends RenderObject {
    static renderSchema = {
        id: this.STEP,
        coreLoot: this.STEP,
        x: this.POSITION_X,
        y: this.POSITION_Y,
        parts: this.STEP,
        originalParts: this.STEP,
        force: this.STEP,
        carriers: this.STEP,
        delivered: this.STEP,
        deposit: this.STEP,
    };
}
class ShotPose extends RenderObject {
    static renderSchema = {
        x: this.POSITION_X,
        y: this.POSITION_Y,
        tx: this.LINEAR,
        ty: this.LINEAR,
        side: this.STEP,
        factionId: this.STEP,
        villageId: this.STEP,
        turret: this.STEP,
        'launchDeck.stage': this.STEP,
        'launchDeck.compactGrid': this.STEP,
        'launchDeck.cols': this.STEP,
        'launchDeck.moving': this.STEP,
        'launchDeck.timeMs': this.STEP,
        ageMs: this.LINEAR,
        speed: this.STEP,
        z: this.LINEAR,
        delayMs: this.STEP,
        buildingId: this.STEP,
        slot: this.STEP,
        startDistance: this.STEP,
        special: this.STEP,
        durationMs: this.STEP,
        originX: this.STEP,
        originY: this.STEP,
        blastRadius: this.STEP,
    };
}
class EffectPose extends RenderObject {
    static renderSchema = {
        halfHeight: this.STEP,
        sourceId: this.STEP,
        id: this.STEP,
        x: this.POSITION_X,
        y: this.POSITION_Y,
        z: this.LINEAR,
        type: this.STEP,
        ageMs: this.LINEAR,
        durationMs: this.STEP,
        value: this.STEP,
        impactStrength: this.STEP,
        heavyHit: this.STEP,
        targetCoreId: this.STEP,
        targetZ: this.STEP,
        targetRadius: this.STEP,
        side: this.STEP,
        factionId: this.STEP,
        villageId: this.STEP,
        command: this.STEP,
        radius: this.STEP,
        turret: this.STEP,
        'launchDeck.stage': this.STEP,
        'launchDeck.compactGrid': this.STEP,
        'launchDeck.cols': this.STEP,
        'launchDeck.moving': this.STEP,
        'launchDeck.timeMs': this.STEP,
        tx: this.STEP,
        ty: this.STEP,
        buildingId: this.STEP,
        hop: this.STEP,
        attackKind: this.STEP,
        patternId: this.STEP,
        dir: this.STEP,
    };
}

// Use the same pose declarations and lifecycle seeds in both execution environments.
// Per-capture writer for shared Worker and local renderer pose submission. Its
// callbacks and reset flag never escape the frame or become replay state.
export class WorldPoseFrame {
    #state; #reset; #onScene; #queue;
    constructor(state, reset, onScene, queue) {
        this.#state = state; this.#reset = reset; this.#onScene = onScene; this.#queue = queue;
    }
    static typeFor(unit) {
        if (unit.chain) return ArticulatedPose;
        if (unit.boss) return BossUnitPose;
        return CONFIG.units[unit.type]?.special ? AbilityUnitPose : UnitPose;
    }
    emit() {
        this.#villages();
        this.#units();
        this.#loot();
        this.#shots();
        this.#effects();
        this.#endpoints();
    }
    #villages() {
        const state = this.#state, onScene = this.#onScene, queue = this.#queue;
        const stepMs = CONFIG.timing.simulationStepMs;
        const localId = state.id ?? 0;
        for (const village of state.villages) {
            if (
                village.id !== localId &&
                (village.base.hp <= 0 || !onScene(village.base))
            )
                continue;
            // The badge travels with the delayed deck pose. It never samples a
            // newer victory or an off-screen village from the live world.
            const deck = village.identity
                ? { ...village.base, identity: village.identity }
                : village.base;
            queue(deck, VillagePose, 'village:', `village:${village.id}`);
            for (const building of village.buildings) {
                const buildMs = CONFIG.buildings[building.type].buildMs;
                const initial =
                    !this.#reset &&
                    building.progress > 0 &&
                    building.progress < 1 &&
                    building.progress <= stepMs / buildMs + 1e-9
                        ? {
                              initialSource: { ...building, progress: 0 },
                              initialTimeMs: state.elapsedMs - stepMs,
                          }
                        : undefined;
                queue(
                    building,
                    BuildingPose,
                    '',
                    `building:${village.id}:${building.id}`,
                    initial,
                );
            }
        }
    }
    #units() {
        const state = this.#state, onScene = this.#onScene, queue = this.#queue;
        const stepMs = CONFIG.timing.simulationStepMs;
        for (const unit of state.units) {
            if (!presentUnit(unit) || !onScene(unit)) continue;
            const launch = unit.deployment;
            const initial = !this.#reset && launch && state.elapsedMs - launch.startedMs <= stepMs
                ? { initialSource: { ...unit, x: launch.x, y: launch.y, z: launch.z },
                    initialTimeMs: state.elapsedMs - stepMs }
                : undefined;
            queue(unit, WorldPoseFrame.typeFor(unit), 'unit:', undefined, initial);
        }
    }
    #loot() {
        const state = this.#state, onScene = this.#onScene, queue = this.#queue;
        for (const node of state.nodes)
            if (SalvageSite.visible(node) && onScene(node))
                queue(node, LootPose, 'loot:');
    }
    #shots() {
        const state = this.#state, onScene = this.#onScene, queue = this.#queue;
        const stepMs = CONFIG.timing.simulationStepMs;
        for (const shot of state.projectiles) {
            if (!onScene(shot)) continue;
            // Straight shots advance once on their launch tick. Lobbed shots launch at the
            // completed tick boundary (age 0); they must not be backdated by a generic spawn seed.
            const initial =
                !this.#reset &&
                shot.special !== 'artillery' &&
                shot.ageMs === stepMs
                    ? {
                          initialSource: {
                              ...shot,
                              x: shot.originX,
                              y: shot.originY,
                              z: 0,
                              ageMs: 0,
                          },
                          initialTimeMs: state.elapsedMs - stepMs,
                      }
                    : undefined;
            queue(shot, ShotPose, 'shot:', undefined, initial);
        }
    }
    #effects() {
        const state = this.#state, onScene = this.#onScene, queue = this.#queue;
        const stepMs = CONFIG.timing.simulationStepMs;
        for (const fx of state.effects) {
            // Retain the last interval used to interpolate the fade, then retire the pose.
            if (fx.ageMs - stepMs >= Math.max(effectDuration(fx), CombatLabelMotion.life(fx)) || !onScene(fx)) continue;
            const initial =
                !this.#reset && fx.ageMs > 0 && fx.ageMs <= stepMs
                    ? {
                          initialSource: { ...fx, ageMs: 0 },
                          initialTimeMs: state.elapsedMs - fx.ageMs,
                      }
                    : undefined;
            queue(fx, EffectPose, 'effect:', undefined, initial);
        }
    }
    #endpoints() {
        const state = this.#state, onScene = this.#onScene, queue = this.#queue;
        if (!this.#reset) {
            for (const sample of presentationTimelines.read(state)) {
                if (!onScene(sample.source)) continue;
                const type =
                    sample.kind === 'unit'
                        ? WorldPoseFrame.typeFor(sample.source)
                        : sample.kind === 'shot'
                          ? ShotPose
                          : EffectPose;
                queue(sample.source, type, sample.kind + ':', undefined, sample);
            }
        }
    }
    static submit(state, discontinuity, onScene, queue) {
        new WorldPoseFrame(state, discontinuity, onScene, queue).emit();
    }
}
export const collectWorldPoses = WorldPoseFrame.submit;

export const worldPoseTypes = Object.freeze([
    VillagePose,
    BuildingPose,
    UnitPose,
    AbilityUnitPose,
    BossUnitPose,
    LootPose,
    ShotPose,
    EffectPose,
    ArticulatedPose,
]);
