import { deterministicMath as DMath } from './simulation-sdk.js';
// Presentation only: never emits a command or reads unrevealed map state.
export class ExpeditionGoal {
    static challenge(candidates, origin, strength, current, locked = false) {
        // The normal "Even" ceiling in the shared strength scale is 120%.
        // Replacing a displayed target needs a wider threshold than selecting one.
        if (current && (locked || strength < Math.max(current.strength * 1.25,
            (current.selectedStrength ?? 0) * 1.10))) return current;
        if (!(strength > 0)) return current;
        const distance = point => DMath.hypot(origin.x - point.x, origin.y - point.y);
        const next = candidates.reduce((best, point) => {
            if (!(point.strength > strength) || point.strength > strength * 1.20) return best;
            if (!best || point.strength < best.strength ||
                (point.strength === best.strength && distance(point) < distance(best))) return point;
            return best;
        }, null);
        return next ?? current;
    }

    static resolve(view, opened, tracked, travel, recommendation = { kind: 'explore' }, boardCleared = view.stronghold?.cleared === true) {
        const { portals, stronghold, deposits, boardId } = view;
        const portalTo = to => portals.find(p => p.to === to && !p.locked);
        const moving = travel && portalTo(travel.to);
        if (moving) return { kind: 'portal', point: moving, travel };
        if (tracked?.boardId === boardId) {
            const point = tracked.kind === 'portal' ? portalTo(tracked.to)
                : tracked.kind === 'gate' ? stronghold && !stronghold.cleared && stronghold
                : deposits.find(p => p.x === tracked.x && p.y === tracked.y && p.parts !== 0);
            if (point) return { kind: tracked.kind, point };
        }
        const next = portals.find(p => !p.locked && !opened.includes(p.to));
        return boardCleared && next && (recommendation.kind !== 'fight' || !recommendation.point.order)
            ? { kind: 'portal', point: next } : recommendation;
    }
    static same(a, b) {
        if (a.kind !== b.kind) return false;
        if (a.kind === 'portal') return a.point.to === b.point.to;
        if (a.kind === 'gate') return a.point.id === b.point.id;
        if (a.kind === 'fight') return a.point.kind === b.point.kind && a.point.id === b.point.id &&
            a.point.generation === b.point.generation;
        if (a.kind === 'deposit' || a.kind === 'scout') return a.point.x === b.point.x && a.point.y === b.point.y;
        return true;
    }

    static action(goal, moving = false) {
        if (goal.kind === 'portal') return goal.travel ? goal.travel.held ? 'resume' : null : 'move';
        if (moving) return null;
        if (goal.kind === 'gate' || goal.kind === 'fight') return 'advance';
        if (goal.kind === 'scout') return 'scout';
        if (goal.kind === 'deposit') return 'move';
        return null;
    }
}
