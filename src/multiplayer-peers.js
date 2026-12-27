import { parseGuestProfile, formatGuestDisplayTag } from '@gamekit/transport';
import { MULTIPLAYER_CAPACITY } from './multiplayer-protocol.js';

// Display identity is scoped to one client connection, not to the active simulation.
export class MultiplayerPeerProfiles {
    #own;
    #ownLabel;
    #labels = new Map();

    constructor(profile) {
        this.#own = parseGuestProfile(profile);
        this.#ownLabel = MultiplayerPeerProfiles.#label(this.#own);
    }

    get own() {
        return this.#own;
    }

    static #label(profile) {
        const tag = profile && formatGuestDisplayTag(profile.displayId);
        return tag ? { nickname: profile.nickname, tag } : null;
    }

    update(entries) {
        if (!Array.isArray(entries) || entries.length > MULTIPLAYER_CAPACITY) return;
        this.#labels.clear();
        for (const entry of entries) {
            if (!entry || typeof entry.id !== 'string') continue;
            const label = MultiplayerPeerProfiles.#label(parseGuestProfile(entry.profile));
            if (label) this.#labels.set(entry.id, label);
        }
    }

    leave(id) {
        this.#labels.delete(id);
    }

    label(id, localId) {
        return id === localId ? this.#ownLabel : this.#labels.get(id);
    }
}

// A reconnect resets the GameKit input subscriptions without replacing the session.
export class MultiplayerPacketBus {
    #send;
    #listeners = new Set();

    constructor(send) {
        this.#send = send;
    }
    send(bytes) {
        return this.#send.call(undefined, bytes);
    }
    subscribe(listener) {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }
    deliver(bytes) {
        for (const listener of this.#listeners) listener(bytes);
    }
    clear() {
        this.#listeners.clear();
    }
}
