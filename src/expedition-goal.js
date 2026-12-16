// Presentation only: never emits a command or reads unrevealed map state.
export class ExpeditionGoal {
    static resolve(view, opened, tracked, travel) {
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
        if (stronghold && !stronghold.cleared) return { kind: 'gate', point: stronghold };
        const next = portals.find(p => !p.locked && !opened.includes(p.to));
        return next ? { kind: 'portal', point: next } : { kind: 'explore' };
    }
}
