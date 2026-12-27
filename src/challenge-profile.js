import { CHALLENGES } from './challenges.js';

// Store earned technology separately from the manually saved expedition. A
// transaction unions the latest on-disk IDs with this tab's new discoveries,
// so two simultaneous runs cannot replace each other's unlocks.
const key = 'challenge-profile';

export function createChallengeProfile(adapter, onError) {
    const unlocked = new Set();
    let pending = Promise.resolve();
    const snapshot = () => ({ unlocked: [...unlocked] });

    function merge(value) {
        if (!Array.isArray(value?.unlocked)) return false;
        const size = unlocked.size;
        for (const id of value.unlocked) {
            if (typeof id === 'string' && Object.hasOwn(CHALLENGES, id)) unlocked.add(id);
        }
        return size !== unlocked.size;
    }

    function sync() {
        pending = pending.then(() => adapter.transact(key, stored => {
            merge(stored);
            const value = snapshot();
            const write = value.unlocked.some(id => !stored?.unlocked?.includes(id));
            return { value, write };
        })).catch(onError);
        return pending;
    }

    // A loaded or exported manual snapshot may be older than the profile.
    // Merge only after the normal campaign validator has accepted the record.
    function observeSave(save) {
        if (!save?.openWorld || save.mode !== 'campaign' || save.multiplayer) return;
        const board = save.openWorld.boards[save.openWorld.currentBoardId];
        const current = board.villages.find(v => v.id === 0)?.stats?.challenges;
        if (merge(current)) void sync();
        return current;
    }

    return {
        observeSave,
        async includeIn(save) {
            const current = observeSave(save);
            if (!current) return save;
            await sync();
            inheritChallenges(current, snapshot());
            return save;
        },
        // Refresh at every launch, including a new run opened in an old tab.
        async read() {
            await sync();
            return snapshot();
        },
        observe(view) {
            if (view?.mode !== 'campaign' || (view.id ?? 0) !== 0 || view.multiplayer?.players?.length) return;
            if (merge(view.stats?.challenges)) void sync();
        },
        flush: () => pending,
    };
}

// The worker runs this only for a solo expedition. Never transfer per-run
// counters, uncompleted actions, or any part of another village's state.
export function inheritChallenges(current, profile) {
    if (!profile || !current) return;
    for (const id of profile.unlocked) {
        if (Object.hasOwn(CHALLENGES, id) && !current.unlocked.includes(id)) current.unlocked.push(id);
    }
}
