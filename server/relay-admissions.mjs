export class RelayAdmissions {
    #tickets = new Map();
    #privateSize = 0;
    #now;
    #ttl;
    #capacity;

    constructor(now, ttl, capacity) {
        this.#now = now;
        this.#ttl = ttl;
        this.#capacity = capacity;
    }

    get privateSize() {
        return this.#privateSize;
    }

    reserveParty(size, closed, peers) {
        if (closed || this.#privateSize || peers.size || !Number.isInteger(size) || size < 2 || size > this.#capacity)
            return null;
        const tickets = new Set(Array.from({ length: size }, () => crypto.randomUUID()));
        if (tickets.size !== size) return null;
        const expiresAt = this.#now() + this.#ttl;
        for (const ticket of tickets) this.#tickets.set(ticket, expiresAt);
        this.#privateSize = size;
        return { tickets: [...tickets], expiresAt };
    }

    clear() {
        this.#tickets.clear();
    }
    take(ticket) {
        return this.#tickets.delete(ticket);
    }

    prune() {
        const at = this.#now();
        for (const [ticket, expiresAt] of this.#tickets) if (expiresAt <= at) this.#tickets.delete(ticket);
    }

    count(peers, except = null) {
        this.prune();
        return (
            this.#tickets.size +
            [...peers.values()].filter(
                (p) => p !== except && (p.hello || p.holdUntil > this.#now() || (p.socket && p.reservedAdmission)),
            ).length
        );
    }

    reserve(closed, peers) {
        if (closed || this.#privateSize || this.count(peers) >= this.#capacity) return null;
        const ticket = crypto.randomUUID(),
            expiresAt = this.#now() + this.#ttl;
        this.#tickets.set(ticket, expiresAt);
        return { ticket, expiresAt };
    }
}
