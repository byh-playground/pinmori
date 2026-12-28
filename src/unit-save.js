import { CONFIG, FP, TIME, IMPACT_REMAINDER_SCALE } from './expedition-config.js';
import { UnitGrowth } from './unit-growth.js';
import { GIANTS, GIANT_SIZE } from './giants.js';
import { ArticulatedBody } from './articulated-body.js';
import { unitBodyScale } from './campaign-encounters.js';
import { SaveNumbers } from './save-numbers.js';
import { ActorMotion } from './actor-motion.js';
import { UnitImpactModel } from './unit-impact.js';
import { UnitDefinition } from './unit-definition.js';

export class UnitSave {
    static #giantRadius(unit) {
        return ArticulatedBody.spec(unit)?.radius ?? GIANTS[unit.giant].radius * UnitGrowth.size(unit.level);
    }
    // Both earlier giant sizes shipped with schema 30. Match the complete
    // radius/maximum HP pair, including the per-species rounding before level growth.
    static outdatedGiantScale(unit) {
        const giant = GIANTS[unit.giant];
        if (!giant || giant.role !== unit.type || !UnitGrowth.isValidLevel(unit.level)) return null;
        const radius = UnitSave.#giantRadius(unit) / GIANT_SIZE.body;
        const hp = giant.hp / GIANT_SIZE.hp;
        const power = UnitGrowth.power(unit.level);
        if (unit.radius === radius && unit.maxHp === hp * power) return 1;
        if (unit.radius === radius * 2 && unit.maxHp === Math.round(hp * 1.75) * power) return 2;
        return null;
    }
    static level(unit) {
        if (!Object.hasOwn(CONFIG.units, unit.type) || !UnitGrowth.isValidLevel(unit.level)) return false;
        if (unit.boss) return GIANTS[unit.giant]?.role === unit.type &&
            unit.radius === UnitSave.#giantRadius(unit) &&
            unit.maxHp === GIANTS[unit.giant].hp * UnitGrowth.power(unit.level);
        return unit.giant === undefined &&
            unit.radius === CONFIG.units[unit.type].radius * unitBodyScale(unit.level);
    }
    static altitude(unit) {
        const z = unit.z === undefined ? 0 : unit.z;
        SaveNumbers.finite(z, 'unit.z', 0, Number.MAX_SAFE_INTEGER / FP);
        if (Math.abs(z * FP - Math.round(z * FP)) > 1e-6)
            throw new Error('저장된 공중 높이가 잘못되었습니다.');
        const vzFP = unit.impact?.vzFP;
        if (vzFP !== undefined) {
            const knockbackLift = CONFIG.impact.launch.maxSpeed * CONFIG.impact.launch.liftRatio;
            const leapDistance = unit.fuseEntryLeap ? CONFIG.units[unit.type]?.special?.leap?.maxDistance : 0;
            const leapLift = ActorMotion.launchSpeed(ActorMotion.jumpHeight(leapDistance ?? 0));
            const maxLift = Math.round(FP * Math.max(knockbackLift, leapLift));
            SaveNumbers.finite(vzFP, 'impact.vzFP', Number.MIN_SAFE_INTEGER, maxLift);
            if (!Number.isSafeInteger(vzFP) || (z === 0 && vzFP <= 0))
                throw new Error('저장된 수직 속도가 잘못되었습니다.');
        } else if (z > 0) {
            throw new Error('저장된 공중 병력의 충격 상태가 없습니다.');
        }
    }
    static action(unit, nextId, maxX = CONFIG.worldWidth, maxY = 1500) {
        UnitSave.altitude(unit);
        const profile = CONFIG.units[unit.type].special;
        const action = unit.special;
        if (unit.deployment !== undefined) {
            const d = unit.deployment;
            if (!d || unit.villageId == null || unit.buildingId == null || unit.type === 'worker' ||
                !UnitImpactModel.isAirborne(unit) || unit.fuseEntryLeap || action) throw new Error('저장된 병영 출격 상태가 잘못되었습니다.');
            for (const key of ['x', 'landX']) SaveNumbers.finite(d[key], 'launch.' + key, 0, maxX);
            for (const key of ['y', 'landY']) SaveNumbers.finite(d[key], 'launch.' + key, 0, maxY);
            SaveNumbers.finite(d.z, 'launch.z', 0, 500);
            SaveNumbers.finite(d.startedMs, 'launch.startedMs', 0, Number.MAX_SAFE_INTEGER);
        }
        if (unit.fuseEntryLeap !== undefined &&
            (unit.fuseEntryLeap !== true || !profile?.leap || action || !UnitImpactModel.isAirborne(unit) || unit.rewarded))
            throw new Error('저장된 자폭 도약 상태가 잘못되었습니다.');
        if (unit.fuseQueued !== undefined) {
            if (unit.fuseQueued !== true || profile?.kind !== 'fuse' || action || unit.rewarded)
                throw new Error('저장된 퓨즈 예고가 잘못되었습니다.');
        }
        if (unit.specialCooldown !== undefined) {
            if (!profile?.cooldownMs) throw new Error('저장된 특수 공격 장전이 잘못되었습니다.');
            SaveNumbers.remaining(unit.specialCooldown, 'specialCooldown', profile.cooldownMs);
        }
        if (action !== undefined) {
            if (!profile || !action || action.kind !== profile.kind)
                throw new Error('저장된 특수 공격이 잘못되었습니다.');
            const durations = {
                warning: [profile.tellMs, profile.chainTellMs, profile.leap?.tellMs],
                charge: [profile.chargeMs],
                recover: [profile.recoverMs],
            }[action.phase];
            if (
                !durations?.filter(Number.isFinite).includes(action.durationMs) ||
                (unit.hp <= 0 && (profile.kind !== 'fuse' || action.phase !== 'warning')) ||
                action.radius !== (profile.blastRadius ?? 0) ||
                action.width !== (profile.width ?? 0) ||
                unit.rewarded
            )
                throw new Error('저장된 특수 공격 단계가 잘못되었습니다.');
            for (const key of ['originX', 'targetX'])
                SaveNumbers.finite(action[key], key, 0, maxX);
            for (const key of ['originY', 'targetY']) SaveNumbers.finite(action[key], key, 0, maxY);
            SaveNumbers.finite(action.angle, 'special.angle', -100, 100);
            SaveNumbers.remaining(action.remaining, 'special.remaining', action.durationMs, 1);
            if (action.remainingMs !== TIME.remainingMs(action.remaining))
                throw new Error('저장된 특수 공격 시간이 잘못되었습니다.');
            if (action.phase === 'charge') {
                if (action.motorStarted !== undefined && action.motorStarted !== true)
                    throw new Error('저장된 돌진 모터 상태가 잘못되었습니다.');
                if (!action.motorStarted) {
                    SaveNumbers.finite(action.lastX, 'special.lastX', 0, maxX);
                    SaveNumbers.finite(action.lastY, 'special.lastY', 0, maxY);
                }
                if (
                    !Array.isArray(action.hitIds) ||
                    new Set(action.hitIds).size !== action.hitIds.length ||
                    action.hitIds.some((id) => !Number.isSafeInteger(id) || id < 0 || id > nextId)
                )
                    throw new Error('저장된 돌진 충돌 기록이 잘못되었습니다.');
            }
        }
        for (const key of ['hitStopMs', 'hitStopCooldownMs'])
            if (unit[key] !== undefined)
                SaveNumbers.finite(unit[key], key, 0, CONFIG.impact[key]);
        const impact = unit.impact;
        if (impact !== undefined) {
            if (
                !impact ||
                ![CONFIG.impact.durationMs, CONFIG.impact.contactMs].includes(impact.durationMs)
            )
                throw new Error('저장된 충격 상태가 잘못되었습니다.');
            const speed = UnitImpactModel.isAirborne(unit) ? CONFIG.impact.launch.maxSpeed
                : action?.phase === 'charge' ? UnitDefinition.chargeSpeed() : CONFIG.impact.maxSpeed;
            const maximum = speed * FP;
            for (const axis of ['vxFP', 'vyFP']) {
                SaveNumbers.finite(impact[axis], axis, -maximum, maximum);
                if (!Number.isInteger(impact[axis]))
                    throw new Error('저장된 충격 속도가 잘못되었습니다.');
            }
            for (const axis of ['remainderX', 'remainderY']) {
                SaveNumbers.finite(impact[axis], axis, -IMPACT_REMAINDER_SCALE, IMPACT_REMAINDER_SCALE);
                if (!Number.isInteger(impact[axis]))
                    throw new Error('저장된 충격 잔차가 잘못되었습니다.');
            }
            SaveNumbers.remaining(impact.remaining, 'impact.remaining', impact.durationMs, 1);
            if (impact.remainingMs !== TIME.remainingMs(impact.remaining))
                throw new Error('저장된 충격 시간이 잘못되었습니다.');
        }
    }
}
