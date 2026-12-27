import { LIVE_JOIN_WINDOW_MS, LIVE_JOIN_CAPTURE_MS, MULTIPLAYER_LIMITS } from '../src/multiplayer-protocol.js';
import { RegionGrid } from '../src/multiplayer-grid.js';

export class RegionRoster {
    static get transitionLead() {
        return 3;
    }
    static #factions = Object.freeze([0, 5, 6, 7, 8, 9, 10, 11]);
    static get factions() {
        return RegionRoster.#factions;
    }
    static same(a, b) {
        return a.length === b.length && a.every((x, i) => x === b[i]);
    }
}

// Owns the observer-to-live handoff: donor, snapshot tail, reserved epoch,
// activation and departure advance together at sealed ticks.
export class LiveRegionMembership {
    #room;
    constructor(room) {
        this.#room = room;
    }
    resetObserver(g, restart = false) {
        const o = g.observer;
        if (!o) return;
        g.observer = null;
        if (o.peer.observer === g) o.peer.observer = null;
        if (o.peer.hello) {
            if (o.returning) {
                o.peer.tabReturn = null;
                this.#room.peers.control(o.peer, { type: 'tab-resume-keep', id: o.id });
            } else this.#room.peers.control(o.peer, { type: 'observe-reset', id: o.id });
            if (restart) this.#room.counters.restart();
        }
    }
    observe() {
        for (const p of this.#room.peers.active()) {
            if (p.groupId || this.#room.transition()?.joins.includes(p.id)) continue;
            if ((0, this.#room.now)() - p.joinStartedAt > LIVE_JOIN_WINDOW_MS) {
                if (p.observer?.activation?.phase === 'published') continue;
                if (p.observer) this.resetObserver(p.observer);
                this.#room.peers.kick(
                    p,
                    p.retryAfter.size ? 'No free starting position' : 'Multiplayer catch-up timed out',
                );
            }
        }
        for (const g of this.#room.groups.values()) {
            const o = g.observer;
            if (!o || g.activation) continue;
            if (!o.peer.hello || !this.#room.peers.live(o.donor)) this.resetObserver(g, true);
            else if (o.returning && (0, this.#room.now)() > o.captureDeadline) this.resetObserver(g);
            else if (!o.forward && (0, this.#room.now)() > o.captureDeadline) this.rejectDonor(g, o);
        }
        if (!this.#room.entryZones() || this.#room.transition()) return;
        const p = this.#room.peers.active().find((peer) => !peer.groupId && !peer.observer);
        if (!p) return;
        const sources = [...this.#room.groups.values()]
            .map((g) => ({ g, overlap: this.#room.entryZones().filter((z) => g.zoneSet.has(z)).length }))
            .filter((source) => source.overlap > 0)
            .sort((a, b) => b.overlap - a.overlap || a.g.group.epoch - b.g.group.epoch);
        if (!sources.length && this.#room.entryZones().every((z) => this.#room.orphanZones.has(z))) {
            const used = this.#room.usedFactions();
            const faction = RegionRoster.factions.find((id) => !used.has(id));
            if (faction === undefined) return;
            // No incumbent owns these starting zones. Create a separate seeded group.
            p.factionId = faction;
            this.#room.startTransition({
                sources: [],
                partitions: [{ players: [p.id], zones: RegionGrid.board(0).filter((z) => this.#room.orphanZones.has(z)) }],
                joins: [p.id],
                kind: 'cold-entry',
                initialTick: this.#room.clock(),
            });
            return;
        }
        const g = sources.find(
            ({ g }) =>
                !g.observer &&
                !g.activation &&
                !g.departure &&
                g.reportTick >= g.lastMembershipTick &&
                (p.retryAfter.get(g.group.epoch) ?? 0) <= (0, this.#room.now)(),
        )?.g;
        if (!g) return;
        if (g.wireGroup.players.length + g.admissions.length >= MULTIPLAYER_LIMITS.maxPlayers) {
            // The wire indices never change within an epoch. Reclaim them using
            // the existing checkpoint path only when another admission needs space.
            this.#room.startTransition({
                sources: [g],
                partitions: [{ players: this.#room.peers.retained(g), zones: g.zones }],
                kind: 'wire-renew',
            });
            return;
        }
        const donor = this.#room.peers
            .livePlayers(g)
            .find(
                (id) =>
                    !this.#room.peers.get(id).hidden &&
                    (this.#room.peers.get(id)?.appliedTick ?? -1) >= g.lastMembershipTick &&
                    (g.donorCooldown.get(id) ?? 0) <= (0, this.#room.now)(),
            );
        if (!donor) return;
        const o = {
            id: this.#room.nextSerial(),
            peer: p,
            donor,
            minTick: g.lastMembershipTick,
            forward: false,
            captureDeadline: (0, this.#room.now)() + LIVE_JOIN_CAPTURE_MS,
        };
        g.observer = o;
        p.observer = g;
        this.#room.peers.control(p, { type: 'observe-start', id: o.id, epoch: g.group.epoch });
        this.#room.peers.control(this.#room.peers.get(donor), {
            type: 'observe-capture',
            id: o.id,
            epoch: g.group.epoch,
            minTick: o.minTick,
        });
    }
    rejectDonor(g, o) {
        g.donorCooldown.set(o.donor, (0, this.#room.now)() + LIVE_JOIN_WINDOW_MS);
        this.resetObserver(g, true);
    }
    sendObservedSnapshot(donor, bytes, id, epoch) {
        const g = this.#room.sourceForPlayer(donor.id),
            o = g?.observer;
        if (!o || o.id !== id || o.donor !== donor.id || g.group.epoch !== epoch || o.forward) return false;
        if (o.snapshotTick === undefined) return true;
        const tail = g.journal.readFrom(o.snapshotTick);
        if (!tail) {
            this.rejectDonor(g, o);
            return true;
        }
        if (o.returning) o.peer.streamFrom = null;
        const meta = {
            type: 'observe-snapshot',
            id,
            epoch,
            tick: o.snapshotTick,
            group: g.wireGroup,
            admissions: g.admissions.filter((a) => a.tick <= o.snapshotTick),
            members: g.group.players,
        };
        if (!this.#room.peers.control(o.peer, meta) || !this.#room.peers.send(o.peer, bytes)) {
            this.resetObserver(g);
            return true;
        }
        this.#room.counters.checkpoint(bytes.length);
        for (const batch of tail)
            if (!this.#room.peers.send(o.peer, batch)) {
                this.resetObserver(g);
                return true;
            }
        o.forward = true;
        if (o.returning) this.#room.peers.control(o.peer, { type: 'tab-resume-ready', id: o.id });
        return true;
    }
    scheduleObserver(p, m) {
        const g = p.observer,
            o = g?.observer;
        if (
            !o ||
            o.id !== m.id ||
            o.peer !== p ||
            !o.forward ||
            m.epoch !== g.group.epoch ||
            g.activation ||
            g.departure ||
            this.#room.transition() ||
            !Number.isSafeInteger(m.tick) ||
            m.tick < o.snapshotTick ||
            m.tick > g.host.nextTick ||
            g.host.nextTick - m.tick > 3
        )
            return;
        const used = this.#room.usedFactions();
        const faction = RegionRoster.factions.find((id) => !used.has(id));
        if (faction === undefined) return;
        g.activation = { tick: g.host.nextTick + RegionRoster.transitionLead, phase: 'scheduled', peer: p, faction };
        this.#room.peers.control(p, { type: 'observe-scheduled', id: o.id, tick: g.activation.tick });
    }
    publishActivation(g, target) {
        const a = g.activation;
        if (!a || a.phase !== 'scheduled' || target <= a.tick) return;
        if (!a.peer.hello) {
            g.activation = null;
            this.resetObserver(g);
            return;
        }
        const notice = {
            type: 'activate-at',
            epoch: g.group.epoch,
            tick: a.tick,
            playerId: a.peer.id,
            faction: a.faction,
        };
        a.phase = 'published';
        for (const id of g.group.players) this.#room.peers.control(this.#room.peers.get(id), notice);
        this.#room.peers.control(a.peer, notice);
    }
    confirmActivation(g, m) {
        const a = g.activation;
        if (a?.phase !== 'published' || m.tick <= a.tick) return;
        const ids = m.report?.players?.map((x) => x.id).sort();
        if (!ids) return;
        const expected = [...g.group.players, a.peer.id].sort();
        if (!RegionRoster.same(ids, expected) && !RegionRoster.same(ids, g.group.players)) return;
        const p = a.peer;
        g.activation = null;
        if (!RegionRoster.same(ids, expected)) {
            p.retryAfter.set(g.group.epoch, (0, this.#room.now)() + 2500);
            this.resetObserver(g, true);
            return;
        }
        // Authorize input only once a playing replica has actually created the new village.
        const tick = g.host.nextTick;
        g.host.authorizePlayerAt(p.id, tick);
        g.admissions.push({ playerId: p.id, tick });
        g.lastMembershipTick = tick;
        g.group = { ...g.group, players: expected };
        p.groupId = g.group.id;
        p.factionId = a.faction;
        p.appliedTick = a.tick + 1;
        const notice = {
            type: 'member-ready',
            epoch: g.group.epoch,
            tick,
            playerId: p.id,
            profiles: this.#room.peers.profiles(expected),
        };
        for (const id of expected) this.#room.peers.control(this.#room.peers.get(id) ?? {}, notice);
        if (p.hello) this.#room.attachInput(g, p);
        g.observer = null;
        p.observer = null;
        this.#room.counters.join();
    }
    publishDeparture(g, target) {
        const d = g.departure;
        if (!d || target <= d.tick) return;
        const notice = { type: 'depart-at', epoch: g.group.epoch, tick: d.tick, players: d.leaves };
        for (const id of d.players) this.#room.peers.control(this.#room.peers.get(id), notice);
        g.group = { ...g.group, players: d.players };
        g.lastMembershipTick = d.tick + 1;
        g.report = null;
        g.departure = null;
        for (const id of d.leaves) g.donorCooldown.delete(id);
        this.#room.counters.depart(d.leaves.length);
    }
}
