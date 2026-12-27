import { createSave, SaveError } from '@gamekit/save';
import { restoreGame, isOutdatedCampaignSave } from '@game/sim';

class CampaignPresenceAdapter {
    #storage;
    #fresh;
    #present;
    constructor(storage, fresh) { this.#storage = storage; this.#fresh = fresh; }
    get channelName() { return this.#storage.channelName; }
    close() { this.#storage.close?.(); }
    async transact(key, operation) {
        let persisted;
        const result = await this.#storage.transact(key, (stored) => {
            const present = stored !== undefined;
            if (this.#present !== undefined && this.#present !== present)
                throw new SaveError('conflict', 'saved record changed elsewhere');
            const current = present ? stored : { ...this.#fresh(), schema: 1, revision: 0 };
            const transaction = operation(current);
            persisted = present || transaction.write;
            return transaction;
        });
        this.#present = persisted;
        return result;
    }
}

export class CampaignSlot {
    #store;
    #issue = null;
    #outdated = false;
    #savedAt = null;
    #campaign = null;
    constructor(storage, readSettings) {
        const fresh = () => ({ campaign: null, settings: { ...readSettings() } });
        this.#store = createSave({
            adapter: new CampaignPresenceAdapter(storage, fresh), key: 'player', version: 1,
            create: fresh, validate: CampaignSlot.validate,
        });
    }
    get store() { return this.#store; }
    get issue() { return this.#issue; }
    get outdated() { return this.#outdated; }
    get savedAt() { return this.#savedAt; }
    get campaign() { return this.#campaign; }
    noteFailure(error) { this.#issue = error?.code || error?.kind || 'storage'; }
    async load() {
        await this.#store.load();
        const data = this.#store.data;
        this.#outdated = isOutdatedCampaignSave(data.campaign);
        this.#campaign = this.#outdated ? null : data.campaign;
        this.#savedAt = this.#outdated ? null : data.savedAt;
    }
    async write(snapshot, settings) {
        await this.#store.update(draft => {
            if (snapshot) Object.assign(draft, snapshot, { savedAt: Date.now() });
            draft.settings = settings;
        });
        const data = this.#store.data;
        this.#campaign = isOutdatedCampaignSave(data.campaign) ? null : data.campaign;
        this.#savedAt = this.#campaign ? data.savedAt : null;
        if (snapshot) this.#outdated = false;
    }
    async removeOutdated() {
        await this.#store.update(draft => {
            if (!isOutdatedCampaignSave(draft.campaign)) throw new SaveError('conflict', 'record changed');
            draft.campaign = null;
            delete draft.savedAt;
            delete draft.firstExpeditionGuideComplete;
        });
        this.#savedAt = this.#campaign = null;
        this.#outdated = false;
    }
    static validate(record) {
        if (!record || typeof record !== 'object') throw new Error('Invalid save record');
        if (record.savedAt != null && (!Number.isFinite(record.savedAt) || record.savedAt < 0))
            throw new Error('Invalid save timestamp');
        // 이전 형식의 원정은 읽지 않고 새 원정을 안내한다. 설정은 그대로 쓴다.
        if (record.campaign !== null && !isOutdatedCampaignSave(record.campaign)) {
            const restored = restoreGame(record.campaign);
            if (restored.mode !== 'campaign') throw new Error('Campaign data only');
        }
        if (
            !record.settings ||
            !['ko', 'en'].includes(record.settings.language) ||
            !Number.isFinite(record.settings.volume) ||
            record.settings.volume < 0 ||
            record.settings.volume > 100 ||
            (record.settings.musicVolume !== undefined &&
                (!Number.isFinite(record.settings.musicVolume) ||
                    record.settings.musicVolume < 0 ||
                    record.settings.musicVolume > 100)) ||
            typeof record.settings.muted !== 'boolean'
        )
            throw new Error('Invalid settings');
    }
}
