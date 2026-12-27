import { CHALLENGES } from './challenges.js';

// Per-browser technology, not expedition save state. Transactions union the newest
// persisted IDs with discoveries made since this tab read its previous snapshot.
export class ChallengeProfile {
    #store;
    #onError;
    #unlocked = new Set();
    #pending = Promise.resolve();

    constructor(store, onError) {
        this.#store = store;
        this.#onError = onError;
    }

    #snapshot() {
        return { unlocked: [...this.#unlocked] };
    }

    #merge(record) {
        if (!Array.isArray(record?.unlocked)) return false;
        const size = this.#unlocked.size;
        for (const id of record.unlocked) {
            if (typeof id === 'string' && Object.hasOwn(CHALLENGES, id)) this.#unlocked.add(id);
        }
        return size !== this.#unlocked.size;
    }

    #sync() {
        this.#pending = this.#pending.then(() =>
            this.#store.transact('challenge-profile', stored => {
                this.#merge(stored);
                const value = this.#snapshot();
                const write = value.unlocked.some(id => !stored?.unlocked?.includes(id));
                return { value, write };
            }),
        ).catch(this.#onError);
        return this.#pending;
    }

    static #soloRecord(save) {
        if (!save?.openWorld || save.mode !== 'campaign' || save.multiplayer) return;
        const board = save.openWorld.boards[save.openWorld.currentBoardId];
        return board.villages.find(v => v.id === 0)?.stats?.challenges;
    }

    observeSave(save) {
        const current = ChallengeProfile.#soloRecord(save);
        if (this.#merge(current)) void this.#sync();
        return current;
    }

    // Detached snapshots only. This pure projection does not edit an existing
    // session, transfer per-run counters, or import data from another village.
    static inheritedUnlocks(current, profile) {
        if (!profile || !current) return current?.unlocked;
        const unlocked = [...current.unlocked];
        for (const id of profile.unlocked) {
            if (Object.hasOwn(CHALLENGES, id) && !unlocked.includes(id)) unlocked.push(id);
        }
        return unlocked;
    }

    async includeIn(save) {
        const current = this.observeSave(save);
        if (!current) return save;
        await this.#sync();
        const world = save.openWorld;
        const board = world.boards[world.currentBoardId];
        const challenges = { ...current, unlocked: ChallengeProfile.inheritedUnlocks(current, this.#snapshot()) };
        const villages = board.villages.map(village => village.id === 0
            ? { ...village, stats: { ...village.stats, challenges } } : village);
        const boards = world.boards.slice();
        boards[world.currentBoardId] = { ...board, villages };
        return { ...save, openWorld: { ...world, boards } };
    }

    async read() {
        await this.#sync();
        return this.#snapshot();
    }

    observe(view) {
        if (view?.mode !== 'campaign' || (view.id ?? 0) !== 0 || view.multiplayer?.players?.length) return;
        if (this.#merge(view.stats?.challenges)) void this.#sync();
    }

    flush() {
        return this.#pending;
    }
}
