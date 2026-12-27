import {
    MULTIPLAYER_PROTOCOL,
    MULTIPLAYER_CAPACITY,
    MULTIPLAYER_RECOVERY_GRACE_MS,
} from '../src/multiplayer-protocol.js';
export const RELAY_CONTROL_LIMIT = 64 * 1024;

// Per-room transport directory. Region transitions stay in MultiplayerRelayCore;
// only a fresh connection's callbacks retain its current seat across resume.
export class RelayPeers {
    #peers = new Map();
    #hooks;
    constructor(hooks) {
        this.#hooks = hooks;
    }
    get size() {
        return this.#peers.size;
    }
    values() {
        return this.#peers.values();
    }
    get(id) {
        return this.#peers.get(id);
    }
    delete(id) {
        return this.#peers.delete(id);
    }
    clear() {
        this.#peers.clear();
    }
    live = (id) => this.#peers.get(id)?.hello === true;
    livePlayers = (g) => g.group.players.filter((id) => this.live(id) && !this.#peers.get(id).resumePending);
    retained = (g) =>
        g.group.players.filter((id) => this.live(id) || (this.#peers.get(id)?.holdUntil ?? 0) > (0, this.#hooks.now)());
    active = () => [...this.#peers.values()].filter((p) => p.hello);
    send = (p, data) => {
        if (!p || p.socket?.readyState !== 1) return false;
        try {
            p.socket.send(data);
            return true;
        } catch {
            p.hello = false;
            try {
                p.socket.close();
            } catch {}
            return false;
        }
    };
    control = (p, m) => this.send(p, JSON.stringify(m));
    profiles = (ids) =>
        ids.flatMap((id) => {
            const profile = this.#peers.get(id)?.profile;
            return profile ? [{ id, profile }] : [];
        });
    kick = (p, message) => {
        if (!p) return;
        this.control(p, { type: 'error', message });
        p.hello = false;
        p.resumeKey = null;
        p.holdUntil = 0;
        try {
            p.socket.close(1008, 'multiplayer');
        } catch {}
    };
    connect = (socket) => {
        const owner = this;
        const admission = (0, this.#hooks.socketAdmission)(socket);
        this.#hooks.seats.prune();
        if (admission?.ticket && !this.#hooks.seats.take(admission.ticket)) {
            socket.close(1013, 'Admission expired');
            return false;
        }
        if (this.#hooks.closed() || this.#peers.size >= 2 * MULTIPLAYER_CAPACITY) {
            socket.close(1013, 'Region full');
            return false;
        }
        let p = {
            id: (0, this.#hooks.uuid)(),
            socket,
            hello: false,
            reservedAdmission: !!admission?.ticket,
            connectedAt: (0, this.#hooks.now)(),
            groupId: null,
            factionId: null,
            listeners: new Set(),
            netDiagnostics: false,
            commandStream: false,
            lastPingAt: null,
            resumeKey: null,
            resumePending: false,
            holdUntil: 0,
            observer: null,
            joinStartedAt: (0, this.#hooks.now)(),
            appliedTick: 0,
            retryAfter: new Map(),
            tabVisibility: false,
            hidden: false,
            tabReturn: null,
        };
        this.#peers.set(p.id, p);
        socket.binaryType = 'arraybuffer';
        function offline() {
            if (p.socket !== socket) return;
            const g = owner.#hooks.sourceForPlayer(p.id);
            p.socket = null;
            p.hello = false;
            p.listeners.clear();
            if (p.observer && !p.observer.activation) owner.#hooks.resetObserver(p.observer);
            if (p.observer?.activation?.peer === p) return;

            if (p.resumeKey && g?.group.players.includes(p.id) && !p.resumePending && owner.livePlayers(g).length) {
                p.holdUntil = (0, owner.#hooks.now)() + MULTIPLAYER_RECOVERY_GRACE_MS;
            } else {
                owner.#peers.delete(p.id);
            }
        }
        socket.addEventListener('message', (event) => {
            if (p.socket !== socket) return;
            if (!p.hello && typeof event.data === 'string' && event.data.length <= RELAY_CONTROL_LIMIT) {
                let m;
                try {
                    m = JSON.parse(event.data);
                } catch {
                    return this.kick(p, 'Invalid multiplayer hello');
                }
                if (m?.type === 'hello') {
                    if (m.version !== MULTIPLAYER_PROTOCOL) return this.kick(p, 'Version mismatch');
                    if (admission?.resumeOnly && m.resume === undefined)
                        return this.kick(p, 'Recovery credential required');
                    if (admission?.party) {
                        this.#hooks.seats.prune();
                        if (
                            !this.#hooks.seats.privateSize ||
                            m.resume !== undefined ||
                            !this.#hooks.seats.take(m.partyTicket)
                        )
                            return this.kick(p, 'Invalid party seat');
                        p.reservedAdmission = true;
                    } else if (m.partyTicket !== undefined || (this.#hooks.seats.privateSize && !admission?.resumeOnly))
                        return this.kick(p, 'Private expedition requires a seat');
                    if (m.resume !== undefined) {
                        const old =
                            typeof m.resume === 'string' && m.resume.length > 0
                                ? [...this.#peers.values()].find((q) => q !== p && q.resumeKey === m.resume)
                                : null;
                        const g = old && this.#hooks.sourceForPlayer(old.id);
                        if (
                            !old ||
                            !g ||
                            (!old.hello && old.holdUntil <= (0, this.#hooks.now)()) ||
                            !this.livePlayers(g).some((id) => id !== old.id)
                        ) {
                            return this.kick(p, 'No live checkpoint for this village');
                        }
                        const previous = old.socket;
                        this.#hooks.abortPending(old.id);
                        this.#peers.delete(p.id);
                        p = old;
                        p.socket = socket;
                        p.hello = true;
                        p.resumeKey = null;
                        p.resumePending = true;
                        p.listeners.clear();
                        try {
                            previous?.close();
                        } catch {}
                        p.netDiagnostics = m.netDiagnostics === 1;
                        p.commandStream = this.#hooks.qaCommandStream && m.commandStream === 1;
                        p.lastPingAt = null;
                        p.tabVisibility = m.tabVisibility === 1;
                        p.hidden = false;
                        p.tabReturn = null;
                        this.control(p, {
                            type: 'welcome',
                            id: p.id,
                            resumed: true,
                            ...(admission?.channel && { channel: admission.channel }),
                            ...(p.tabVisibility && { tabVisibility: 1 }),
                            ...(p.netDiagnostics && { netDiagnostics: 1 }),
                            ...(p.commandStream && { commandStream: 1 }),
                        });
                        return;
                    }
                    if (this.#hooks.seats.count(this.#peers, p) >= MULTIPLAYER_CAPACITY) {
                        return this.kick(p, 'Region full');
                    }
                    p.profile = (0, this.#hooks.parseGuestProfile)(m.profile);
                    p.hello = true;
                    p.joinStartedAt = (0, this.#hooks.now)();
                    p.netDiagnostics = m.netDiagnostics === 1;
                    p.commandStream = this.#hooks.qaCommandStream && m.commandStream === 1;
                    if (m.recovery === 1) p.resumeKey = crypto.randomUUID() + crypto.randomUUID();
                    p.tabVisibility = m.tabVisibility === 1;
                    this.control(p, {
                        type: 'welcome',
                        id: p.id,
                        ...(admission?.channel && { channel: admission.channel }),
                        ...(p.tabVisibility && { tabVisibility: 1 }),
                        ...(p.netDiagnostics && { netDiagnostics: 1 }),
                        ...(p.commandStream && { commandStream: 1 }),
                        ...(p.resumeKey && { resumeKey: p.resumeKey }),
                    });
                    return;
                }
            }
            this.#hooks.receive(p, event.data);
        });
        socket.addEventListener('error', () => {
            offline();
            try {
                socket.close();
            } catch {}
        });
        socket.addEventListener('close', offline);
        return true;
    };
}
