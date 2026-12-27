// Saved brains remain plain structured-cloneable records. Each restored record
// acquires its own owner and never shares speculative state with the source.
export class VillageMind {
    static #owners = new WeakMap();
    #brain;
    constructor(record) {
        this.#brain = record;
        this.budget = new VillageBudgetIntent(record);
        this.combat = new VillageCombatMemory(record);
    }
    static of(record) {
        let owner = VillageMind.#owners.get(record);
        if (!owner) {
            owner = new VillageMind(record);
            VillageMind.#owners.set(record, owner);
        }
        return owner;
    }
    static record(style, seed, limit = Infinity) {
        return { style, seed, limit, turn: 0 };
    }
    nextTurn() {
        this.#brain.turn++;
    }
}

class VillageBudgetIntent {
    #brain;
    constructor(record) {
        this.#brain = record;
    }
    clear() {
        delete this.#brain.plan;
        delete this.#brain.savingLevel;
        delete this.#brain.savingParts;
        delete this.#brain.savingSinceMs;
    }
    track(parts, nowMs) {
        if (this.#brain.savingParts === undefined || parts > this.#brain.savingParts) this.#brain.savingSinceMs = nowMs;
        this.#brain.savingParts = parts;
    }
    reserveExpansion(level, parts, nowMs) {
        this.#brain.savingLevel = level;
        this.track(parts, nowMs);
    }
    reserveFacility(command, parts, nowMs) {
        this.#brain.plan = command;
        this.track(parts, nowMs);
    }
    startBuild(command) {
        this.clear();
        return command;
    }
    repairAfter(deadline) {
        this.#brain.repairAtMs = deadline;
    }
}

class VillageCombatMemory {
    #brain;
    constructor(record) {
        this.#brain = record;
    }
    commitTactic(intent, targetId, point, untilMs) {
        this.#brain.tactics = { intent, targetId, x: point.x, y: point.y, untilMs };
    }
    finishJumpAgainst(targetId) {
        this.#brain.finishJumpTargetId = targetId;
    }
    assignRaid(targetId, untilMs) {
        this.#brain.pressureRaid = { targetId, untilMs };
    }
    retireRaid() {
        delete this.#brain.pressureRaid;
    }
    beginStudy(record) {
        this.#brain.study = record;
    }
    retireStudy() {
        delete this.#brain.study;
    }
}
