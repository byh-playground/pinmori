import { createSimulationHost, workerUrl, runtimeModuleUrl } from '../pwa/expedition/index.js';
import { ExpeditionReadModel } from './expedition-read-model.js';
import { EXPEDITION_POSE_BYTES, ExpeditionPoseCodec } from './expedition-poses.js';

export class ExpeditionClient {
    static async warmAssets() {
        await Promise.all(
            [workerUrl, runtimeModuleUrl].map(async (url) => {
                const response = await fetch(url);
                if (!response.ok) throw Error('Could not make expedition asset available offline');
                await response.arrayBuffer();
            }),
        );
    }
    #url;
    #partySeat;
    #profile;
    #save;
    #soloProfile;
    #initiallyHidden;
    #onWorld;
    #onStatus;
    #onError;
    #onEffects;
    #onLanded;
    #onReplay;
    #host;
    #closed;
    #staged;
    #stagedType;
    #model;
    #status;
    #details;
    #fault;
    #serial;
    #lastTickReceivedAt;
    #pending;
    #saves;
    #caches;
    #effects;
    #finishHost;
    #ready;
    constructor({
        url,
        partySeat,
        profile,
        save,
        soloProfile,
        initiallyHidden,
        onWorld,
        onStatus,
        onError,
        onEffects,
        onLanded = () => {},
        onReplay = null,
    }) {
        this.#url = url;
        this.#partySeat = partySeat;
        this.#profile = profile;
        this.#save = save;
        this.#initiallyHidden = initiallyHidden;
        this.#onLanded = onLanded;
        this.#onEffects = onEffects;
        this.#onStatus = onStatus;
        this.#onError = onError;
        this.#onReplay = onReplay;
        this.#onWorld = onWorld;
        this.#soloProfile = soloProfile;
        this.#closed = false;
        this.#staged = null;
        this.#stagedType = null;
        this.#model = null;
        this.#status = 'connecting';
        this.#details = {};
        this.#fault = null;
        this.#serial = 0;
        this.#lastTickReceivedAt = null;
        this.#pending = new Map();
        this.#saves = new Map();
        this.#caches = new Map();
        this.#effects = [];
        this.#ready = (async () => {
            const soloUnlocks = !this.#url && this.#soloProfile ? await this.#soloProfile.read() : undefined;
            if (this.#closed) return;
            const active = await createSimulationHost({
                workerUrl,
                runtimeModuleUrl,
                frameBytes: EXPEDITION_POSE_BYTES,
                init: {
                    endpoint: this.#url,
                    partySeat: this.#partySeat,
                    profile: this.#profile,
                    save: this.#save,
                    soloUnlocks,
                    recordReplay: Boolean(this.#onReplay),
                    hidden: this.#initiallyHidden,
                },
                onEvent: this.#onEvent,
                onError: this.#reject,
            });
            if (this.#closed) return active.close();
            this.#host = active;
        })().catch(this.#reject);
    }
    #reject = (error) => {
        if (this.#closed) return;
        this.#fault = error;
        (0, this.#onError)(error);
    };
    #deliver(event) {
        if (!this.#onReplay) return;
        try {
            Promise.resolve((0, this.#onReplay)(event)).catch(() => console.warn('원정 기록 전달 실패'));
        } catch {
            console.warn('원정 기록 전달 실패');
        }
    }
    #onEvent = (event) => {
        // The simulation emits its last confirmed segment before acknowledging shutdown.
        if (event.type === 'expedition-ended') return this.#finishHost?.();
        if (event.type === 'region-start' || event.type === 'region-replay') return this.#deliver(event);
        if (this.#closed) return;
        switch (event.type) {
            case 'playable':
            case 'portal':
            case 'rebuild':
                this.#pending.clear();
                this.#caches.clear();
                // Use a new read-model identity at scene boundaries. Old scene
                // remains visible until the first sample of this revision arrives.
                this.#staged = new ExpeditionReadModel(event);
                this.#stagedType = event.type;
                this.#staged.updateView(event.view);
                if (!this.#url) this.#soloProfile?.observe(this.#staged);
                break;
            case 'landed':
                (0, this.#onLanded)(event);
                break;
            case 'save': {
                const entry = this.#saves.get(event.requestId);
                if (!entry) break;
                this.#saves.delete(event.requestId);
                clearTimeout(entry.timer);
                entry.done(event.save);
                break;
            }
            case 'effects':
                this.#effects.push(event);
                break;
            case 'view': {
                const target = this.#staged?.sceneRevision === event.revision ? this.#staged : this.#model;
                if (target?.sceneRevision === event.revision) {
                    target.updateView(event.view);
                    if (!this.#url) this.#soloProfile?.observe(target);
                }
                break;
            }
            case 'connection':
                this.#details = event;
                break;
            case 'status':
                this.#status = event.status;
                (0, this.#onStatus)(this.#status);
                break;
            case 'observation': {
                const entry = this.#pending.get(event.requestId);
                if (!entry || event.revision !== this.#model?.sceneRevision) return;
                this.#pending.delete(event.requestId);
                this.#caches.set(entry.key, { tick: event.tick, value: event.value });
                break;
            }
            case 'error':
                this.#reject(new Error(event.message));
                break;
        }
    };
    get mode() {
        return this.#host?.mode;
    }
    get player() {
        return this.#model;
    }
    get boardMetrics() {
        return this.#details.boardMetrics ?? [];
    }
    get id() {
        return this.#details.id;
    }
    get group() {
        return this.#details.group;
    }
    get error() {
        return this.#fault;
    }
    get connected() {
        return this.#status === 'playing' && !this.#closed;
    }
    get transitioning() {
        return !!this.#staged || this.#status !== 'playing' || !!this.#details.transitioning;
    }
    get confirmedBacklog() {
        return this.#details.confirmedBacklog ?? 0;
    }
    get returning() {
        return !!this.#details.returning;
    }
    get returnProgress() {
        return this.#details.returnProgress;
    }
    get observing() {
        return this.#status === 'observing';
    }
    get lastTickReceivedAt() {
        return this.#lastTickReceivedAt;
    }
    badgeMetrics = () => {
        return this.#details.badges ?? {};
    };
    diagnostics = () => {
        return this.#details.diagnostics ?? null;
    };
    profileForPlayer = (id) => {
        return this.#model?.multiplayer.players.find((p) => p.id === id)?.profile;
    };
    setHidden = (hidden) => {
        void this.#ready.then(() => this.#host?.send({ type: 'visibility', hidden }));
    };
    noteMoveBlocked = (reason) => {
        this.#host?.send({ type: 'move-blocked', reason });
    };
    setLocalControl = (control) => {
        if (this.#url || this.#closed) return;
        void this.#ready.then(() => this.#host?.send({ type: 'control', ...control }));
    };
    snapshot = async () => {
        await this.#ready;
        if (this.#url || !this.#host || this.#closed) throw Error('Local expedition save is unavailable');
        const requestId = ++this.#serial;
        return new Promise((done, fail) => {
            const timer = setTimeout(() => {
                this.#saves.delete(requestId);
                fail(Error('Local expedition save timed out'));
            }, 10000);
            this.#saves.set(requestId, { done, fail, timer });
            this.#host.send({ type: 'save', requestId });
        });
    };
    command = (command) => {
        return !this.transitioning && this.#host?.send({ type: 'input', command });
    };
    observe = (kind, args = {}) => {
        if (!this.#model || this.#closed || !this.#host) return null;
        const key = JSON.stringify([kind, args]);
        const cached = this.#caches.get(key);
        if (cached?.tick >= this.#model.tick - 1) return cached.value;
        if (
            !this.transitioning &&
            this.#pending.size < 128 &&
            ![...this.#pending.values()].some((entry) => entry.key === key)
        ) {
            const requestId = ++this.#serial;
            this.#pending.set(requestId, { key, tick: this.#model.tick });
            this.#host.send({
                type: 'observe',
                requestId,
                kind,
                revision: this.#model.sceneRevision,
                ...args,
            });
        }
        return cached?.value ?? null;
    };
    read = (visit) => {
        const read = this.#host?.readFrame((bytes) => {
            const frame = ExpeditionPoseCodec.read(bytes);
            const target = this.#staged?.sceneRevision === frame.revision ? this.#staged : this.#model;
            if (!target?.updatePoses(frame)) return;
            if (target === this.#staged) {
                this.#model = this.#staged;
                this.#staged = null;
                (0, this.#onWorld)(this, this.#stagedType);
                this.#stagedType = null;
            }
            this.#lastTickReceivedAt = Number.isFinite(frame.sealedAt) ? frame.sealedAt - performance.timeOrigin : null;
            for (const [id, entry] of this.#pending) {
                if (entry.tick < this.#model.tick - 20) this.#pending.delete(id);
            }
            visit(this.#model, frame, this);
        });
        if (this.#model) {
            while (
                this.#effects.length &&
                this.#effects[0].revision <= this.#model.sceneRevision &&
                this.#effects[0].tick <= this.#model.tick
            ) {
                const effect = this.#effects.shift();
                if (effect.revision === this.#model.sceneRevision) (0, this.#onEffects)(this.#model, effect.events);
            }
        }
        return read;
    };
    close = () => {
        if (this.#closed) return;
        this.#closed = true;
        for (const entry of this.#saves.values()) {
            clearTimeout(entry.timer);
            entry.fail(Error('Expedition host closed during save'));
        }
        this.#saves.clear();
        const active = this.#host;
        this.#host = null;
        if (!active || !this.#onReplay) {
            this.#deliver({ type: 'expedition-ended' });
            void active?.close();
            return;
        }
        const timeout = setTimeout(() => this.#finishHost?.(), 1500);
        this.#finishHost = () => {
            clearTimeout(timeout);
            this.#finishHost = null;
            void active.close();
            this.#deliver({ type: 'expedition-ended' });
        };
        try {
            active.send({ type: 'end-expedition' });
        } catch {
            this.#finishHost?.();
        }
    };
}
