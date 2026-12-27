import {
    createSimulationHost,
    workerUrl,
    runtimeModuleUrl,
} from '../pwa/expedition/index.js';
import { ExpeditionReadModel } from './expedition-read-model.js';
import {
    EXPEDITION_POSE_BYTES,
    readExpeditionPoses,
} from './expedition-poses.js';

export async function warmExpeditionAssets() {
    await Promise.all(
        [workerUrl, runtimeModuleUrl].map(async (url) => {
            const response = await fetch(url);
            if (!response.ok)
                throw Error(
                    'Could not make expedition asset available offline',
                );
            await response.arrayBuffer();
        }),
    );
}

export function openExpeditionClient({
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
    let host;
    let closed = false;
    let staged = null;
    let stagedType = null;
    let model = null;
    let status = 'connecting';
    let details = {};
    let fault = null;
    let serial = 0;
    let lastTickReceivedAt = null;
    const pending = new Map();
    const saves = new Map();
    const caches = new Map();
    const effects = [];
    const reject = (error) => {
        if (closed) return;
        fault = error;
        onError(error);
    };
    // Replay delivery is ancillary. A failed uploader must not fail a simulation event.
    function deliver(event) {
        if (!onReplay) return;
        try {
            Promise.resolve(onReplay(event)).catch(() => console.warn('원정 기록 전달 실패'));
        } catch { console.warn('원정 기록 전달 실패'); }
    }
    let finishHost;
    const onEvent = (event) => {
        // The simulation emits its last confirmed segment before acknowledging shutdown.
        if (event.type === 'expedition-ended') return finishHost?.();
        if (event.type === 'region-start' || event.type === 'region-replay') return deliver(event);
        if (closed) return;
        switch (event.type) {
            case 'playable':
            case 'portal':
            case 'rebuild':
                pending.clear();
                caches.clear();
                // Use a new read-model identity at scene boundaries. Old scene
                // remains visible until the first sample of this revision arrives.
                staged = new ExpeditionReadModel(event);
                stagedType = event.type;
                staged.updateView(event.view);
                if (!url) soloProfile?.observe(staged);
                break;
            case 'landed':
                onLanded(event);
                break;
            case 'save': {
                const entry = saves.get(event.requestId);
                if (!entry) break;
                saves.delete(event.requestId);
                clearTimeout(entry.timer);
                entry.done(event.save);
                break;
            }
            case 'effects':
                effects.push(event);
                break;
            case 'view': {
                const target =
                    staged?.sceneRevision === event.revision ? staged : model;
                if (target?.sceneRevision === event.revision) {
                    target.updateView(event.view);
                    if (!url) soloProfile?.observe(target);
                }
                break;
            }
            case 'connection':
                details = event;
                break;
            case 'status':
                status = event.status;
                onStatus(status);
                break;
            case 'observation': {
                const entry = pending.get(event.requestId);
                if (!entry || event.revision !== model?.sceneRevision) return;
                pending.delete(event.requestId);
                caches.set(entry.key, { tick: event.tick, value: event.value });
                break;
            }
            case 'error':
                reject(new Error(event.message));
                break;
        }
    };
    const ready = (async () => {
        const soloUnlocks = !url && soloProfile ? await soloProfile.read() : undefined;
        if (closed) return;
        const active = await createSimulationHost({
            workerUrl,
            runtimeModuleUrl,
            frameBytes: EXPEDITION_POSE_BYTES,
            init: { endpoint: url, partySeat, profile, save, soloUnlocks, recordReplay: Boolean(onReplay), hidden: initiallyHidden },
            onEvent,
            onError: reject,
        });
        if (closed) return active.close();
        host = active;
    })().catch(reject);

    const api = {
        get mode() {
            return host?.mode;
        },
        get player() {
            return model;
        },
        get boardMetrics() {
            return details.boardMetrics ?? [];
        },
        get id() {
            return details.id;
        },
        get group() {
            return details.group;
        },
        get error() {
            return fault;
        },
        get connected() {
            return status === 'playing' && !closed;
        },
        get transitioning() {
            return !!staged || status !== 'playing' || !!details.transitioning;
        },
        get confirmedBacklog() {
            return details.confirmedBacklog ?? 0;
        },
        get returning() {
            return !!details.returning;
        },
        get returnProgress() {
            return details.returnProgress;
        },
        get observing() {
            return status === 'observing';
        },
        get lastTickReceivedAt() {
            return lastTickReceivedAt;
        },
        badgeMetrics() {
            return details.badges ?? {};
        },
        diagnostics() {
            return details.diagnostics ?? null;
        },
        profileForPlayer(id) {
            return model?.multiplayer.players.find((p) => p.id === id)?.profile;
        },
        setHidden(hidden) {
            void ready.then(() => host?.send({ type: 'visibility', hidden }));
        },
        noteMoveBlocked(reason) {
            host?.send({ type: 'move-blocked', reason });
        },
        setLocalControl(control) {
            if (url || closed) return;
            void ready.then(() => host?.send({ type: 'control', ...control }));
        },
        async snapshot() {
            await ready;
            if (url || !host || closed)
                throw Error('Local expedition save is unavailable');
            const requestId = ++serial;
            return new Promise((done, fail) => {
                const timer = setTimeout(() => {
                    saves.delete(requestId);
                    fail(Error('Local expedition save timed out'));
                }, 10000);
                saves.set(requestId, { done, fail, timer });
                host.send({ type: 'save', requestId });
            });
        },
        command(command) {
            return !api.transitioning && host?.send({ type: 'input', command });
        },
        observe(kind, args = {}) {
            if (!model || closed || !host) return null;
            const key = JSON.stringify([kind, args]);
            const cached = caches.get(key);
            if (cached?.tick >= model.tick - 1) return cached.value;
            if (
                !api.transitioning &&
                pending.size < 128 &&
                ![...pending.values()].some((entry) => entry.key === key)
            ) {
                const requestId = ++serial;
                pending.set(requestId, { key, tick: model.tick });
                host.send({
                    type: 'observe',
                    requestId,
                    kind,
                    revision: model.sceneRevision,
                    ...args,
                });
            }
            return cached?.value ?? null;
        },
        read(visit) {
            const read = host?.readFrame((bytes) => {
                const frame = readExpeditionPoses(bytes);
                const target =
                    staged?.sceneRevision === frame.revision ? staged : model;
                if (!target?.updatePoses(frame)) return;
                if (target === staged) {
                    model = staged;
                    staged = null;
                    onWorld(api, stagedType);
                    stagedType = null;
                }
                lastTickReceivedAt = Number.isFinite(frame.sealedAt)
                    ? frame.sealedAt - performance.timeOrigin
                    : null;
                for (const [id, entry] of pending) {
                    if (entry.tick < model.tick - 20) pending.delete(id);
                }
                visit(model, frame, api);
            });
            if (model) {
                while (
                    effects.length &&
                    effects[0].revision <= model.sceneRevision &&
                    effects[0].tick <= model.tick
                ) {
                    const effect = effects.shift();
                    if (effect.revision === model.sceneRevision)
                        onEffects(model, effect.events);
                }
            }
            return read;
        },
        close() {
            if (closed) return;
            closed = true;
            for (const entry of saves.values()) {
                clearTimeout(entry.timer);
                entry.fail(Error('Expedition host closed during save'));
            }
            saves.clear();
            const active = host;
            host = null;
            if (!active || !onReplay) {
                deliver({ type: 'expedition-ended' });
                void active?.close();
                return;
            }
            const timeout = setTimeout(() => finishHost?.(), 1500);
            finishHost = () => {
                clearTimeout(timeout);
                finishHost = null;
                void active.close();
                deliver({ type: 'expedition-ended' });
            };
            try { active.send({ type: 'end-expedition' }); }
            catch { finishHost?.(); }
        },
    };
    return api;
}
