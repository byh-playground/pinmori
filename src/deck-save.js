import { DeckShape } from './deck-shape.js';
import { SettlementProfile } from './settlement-profile.js';
import { VillageFrame } from './village-footprint.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { OPEN_WORLD } from './world-ecology.js';
import { TIME, VILLAGE_TURN_STALL_MS, MAX_TURN_RECOVERIES } from './expedition-config.js';
import { SaveNumbers } from './save-numbers.js';
import { validPart } from './body-layout.js';
import { VILLAGE_JUMP } from './village-jump.js';

export class DeckSave {
    static grid(base, large) {
        if (!base || ![0, 1, 2].includes(base.stage) ||
            !Number.isSafeInteger(base.cols) || !Number.isSafeInteger(base.rows)) return false;
        // A denser deck must not unlock additional grid levels.
        if (base.compactGrid && base.cols > 40) return false;
        const level = DeckShape.level(base);
        if (!Number.isSafeInteger(level) || level < 1 || base.rows !== SettlementProfile.grid(level).rows)
            return false;
        const shape = VillageFrame.shape(base);
        return DMath.hypot(shape.halfWidth, shape.halfHeight) <= DeckShape.radiusLimit(large);
    }
    static launch(deck) {
        return !!deck && [0, 1, 2].includes(deck.stage) && typeof deck.moving === 'boolean' &&
            (!deck.compactGrid || DeckSave.grid(deck, true)) &&
            Number.isSafeInteger(deck.timeMs) && deck.timeMs >= 0;
    }
    static motion({ base, order }, player) {
        for (const ms of [base.joinedAtMs, base.nextPressureRaidMs])
            if (ms !== undefined && (!Number.isSafeInteger(ms) || ms < 0))
                throw new Error('잘못된 마을 생존 공세 시간');
        const speedLimit = 2 * OPEN_WORLD.boardSize * 1000 / TIME.stepMs;
        if (base.jumpAim !== undefined) {
            const aim = base.jumpAim;
            SaveNumbers.finite(aim?.x, 'jumpAim.x', 0, OPEN_WORLD.boardSize);
            SaveNumbers.finite(aim?.y, 'jumpAim.y', 0, OPEN_WORLD.boardSize);
            SaveNumbers.finite(aim?.startedMs, 'jumpAim.startedMs', 0, Number.MAX_SAFE_INTEGER);
            if (player ? aim.heldMs !== undefined || aim.releaseAtMs !== undefined :
                !DeckSave.charge(aim.heldMs) || aim.releaseAtMs !== aim.startedMs + aim.heldMs)
                throw new Error('저장된 AI 점프 준비가 잘못되었습니다.');
        }
        for (const motion of [base.jump, base.recoil]) {
            if (motion === undefined) continue;
            SaveNumbers.finite(motion?.vx, 'base.vx', -speedLimit, speedLimit);
            SaveNumbers.finite(motion?.vy, 'base.vy', -speedLimit, speedLimit);
        }
        if (base.jump !== undefined) {
            SaveNumbers.finite(base.jump.startedMs, 'base.jump.startedMs', 0, Number.MAX_SAFE_INTEGER);
            if (base.jump.distance !== undefined)
                SaveNumbers.finite(base.jump.distance, 'base.jump.distance', 0, OPEN_WORLD.boardSize);
            if (base.jump.vertical !== undefined) {
                const { atMs, z, vz } = base.jump.vertical;
                SaveNumbers.finite(atMs, 'base.jump.vertical.atMs', base.jump.startedMs, Number.MAX_SAFE_INTEGER);
                SaveNumbers.finite(z, 'base.jump.vertical.z', 0, OPEN_WORLD.boardSize);
                SaveNumbers.finite(vz, 'base.jump.vertical.vz', -speedLimit, speedLimit);
                if (base.jump.vertical.supported !== undefined && typeof base.jump.vertical.supported !== 'boolean')
                    throw new Error('저장된 마을 지지 상태가 잘못되었습니다.');
            }
        }
        if (base.jumpReadyMs !== undefined)
            SaveNumbers.finite(base.jumpReadyMs, 'base.jumpReadyMs', 0, Number.MAX_SAFE_INTEGER);
        if (base.turnBlockedMs !== undefined)
            SaveNumbers.finite(base.turnBlockedMs, 'base.turnBlockedMs', 0, VILLAGE_TURN_STALL_MS);
        if (order.targetPart != null && !validPart(order.targetPart)) throw Error('잘못된 공격 마디입니다.');
        if (base.target?.march !== undefined && (base.target.march !== true || order.type !== 'attack'))
            throw new Error('저장된 행군 명령이 잘못되었습니다.');
        const plan = base.turnRecovery;
        if (plan === undefined) return;
        if (!base.target || !Number.isInteger(plan?.used) || plan.used < 1 || plan.used > MAX_TURN_RECOVERIES)
            throw new Error('저장된 우회 횟수가 잘못되었습니다.');
        if (plan.steps === undefined) return;
        if (!Array.isArray(plan.steps) || !Number.isInteger(plan.index) ||
            plan.index < 0 || plan.index >= plan.steps.length)
            throw new Error('저장된 우회 경로가 잘못되었습니다.');
        for (const step of plan.steps) {
            SaveNumbers.finite(step?.x, 'turn.x', 0, OPEN_WORLD.boardSize);
            SaveNumbers.finite(step?.y, 'turn.y', 0, OPEN_WORLD.boardSize);
            SaveNumbers.finite(step?.heading, 'turn.heading', -Math.PI, Math.PI);
        }
    }
    static charge(heldMs) {
        return Number.isInteger(heldMs) && heldMs >= VILLAGE_JUMP.minChargeMs && heldMs <= VILLAGE_JUMP.maxChargeMs;
    }
}
