import { ExpeditionLobbyEntry } from './client-lifecycle.js';

// Page-lifetime connection owner. The GameKit adapter remains responsible for
// the transport and simulation; this class owns admission/cancellation and
// the connection, guest profile, and party reservation that belong to that
// UI session.
export class MultiplayerJoinSession {
    #entry = new ExpeditionLobbyEntry();
    #connection = null;
    #guestProfile;
    #party;

    get entry() { return this.#entry; }
    get connection() { return this.#connection; }

    close() {
        const closing = this.#connection;
        this.#connection = null;
        this.#entry.close(closing);
        closing?.close();
    }
    releaseTransport() {
        // Page unload already owns teardown; do not publish another lobby transition.
        this.#connection?.close();
    }
    closeParty() {
        this.#party?.close();
    }
    async join({
        environment, status, availabilityLabel, failure, close, captions,
        createGuest, openParty, createClient, onWorld, onLanded, onEffects, onStatus,
        replay, protocol,
    }) {
        const initial = environment();
        const entry = this.#entry;
        if (entry.pending || this.#connection || !entry.availability || initial.screen !== 'main' || initial.hidden) {
            if (initial.community) failure();
            return;
        }
        if (!initial.community && initial.lobbyHidden && !entry.availability.state.canJoin) return;
        const attempt = entry.begin();
        status('checking');
        const result = await entry.availability.check();
        if (!entry.isCurrent(attempt)) return;
        const checked = environment();
        if (checked.hidden || checked.screen !== 'main') {
            if (checked.community) return failure();
            close();
            return;
        }
        if (!result.canJoin) {
            if (checked.community) return failure();
            entry.reject();
            status('unavailable', availabilityLabel(result.status));
            return;
        }
        const messages = captions();
        try {
            this.#guestProfile ??= createGuest();
            let partySeat;
            const community = environment().community;
            if (community?.party) {
                this.#party = await openParty({
                    healthUrl: entry.endpoint,
                    party: community.party,
                    protocol,
                    signal: community.signal,
                    onAbort: failure,
                });
                partySeat = await this.#party.reserve();
                if (!entry.isCurrent(attempt) || environment().community.signal.aborted) return;
            }
            this.#connection = createClient({
                url: entry.endpoint,
                partySeat,
                onReplay: replay(),
                profile: this.#guestProfile.get(),
                initiallyHidden: environment().hidden,
                onWorld: active => {
                    const joining = entry.pending;
                    onWorld(active);
                    const community = environment().community;
                    if (!community || !joining) return;
                    if (!this.#party) community.ready();
                    else void this.#party.admitted().then(() => {
                        if (this.#connection === active && !environment().community.signal.aborted) environment().community.ready();
                    }, failure);
                },
                onLanded,
                onEffects,
                onStatus: value => { if (messages[value]) onStatus(messages[value]); },
                onError: failure,
            });
        } catch (error) {
            failure(error);
        }
    }
}
