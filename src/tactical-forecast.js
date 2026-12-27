import { VillageMind } from './village-mind.js';
import { CONFIG } from './sim.js';
import { ForecastBattle, DeckObservation } from './battle-forecast.js';
import { UnitGrowth } from './unit-growth.js';

// Policy decisions cannot consume a worker result based on wall time. One
// short trial advances one real engine tick per world tick on the active board.
// Only the observations and cursor are authoritative. Rebuild derived scratch
// after a fork/restore by replaying the same bounded prefix.
const horizon = 36;
const lifetimeMs = 8000;
const maxActors = 140;

export class TacticalStudies {
    static #withinBudget({ a, b }) {
        let actors = 0;
        for (const side of [a, b]) {
            for (const cell of side.buildings) {
                const def = CONFIG.buildings[cell.type];
                actors += (def.squad ?? def.workers)?.capacity ?? 0;
            }
        }
        return actors <= maxActors;
    }
    // A 3.6 s trial cannot reliably bring two decks from the radar forecast's
    // 750-unit opening to melee range. Test a frontal encounter instead, using
    // the engine's safe minimum separation. Keep the ordinary ranged trial intact.
    static beginBattle(scenario) {
        const melee = [scenario.a, scenario.b].some((deck) =>
            deck.buildings.some((b) => CONFIG.buildings[b.type].machine && b.type !== 'boost' && b.type !== 'wire'),
        );
        return new ForecastBattle(melee ? { ...scenario, distance: 0 } : scenario);
    }
    // Only visible completed installations influence the key. Do not poll
    // private reserves, production queues or individual health between trials.
    static #loadout(village) {
        let key = village.base.cols + 'x' + village.base.rows;
        for (const b of village.buildings) {
            if (b.progress !== 1) continue;
            key += '/' + b.type + ':' + b.col + ',' + b.row;
            // The same anchor can hold a horizontal or vertical footprint.
            const corner = b.cells?.at(-1);
            if (corner) key += ':' + corner.col + ',' + corner.row;
        }
        return key;
    }
    static advance(brain, now) {
        const study = brain?.study;
        if (!study) return;
        if (study.expires <= now) {
            VillageMind.of(brain).combat.retireStudy();
            return;
        }
        if (!study.scenario) return;
        TacticalTrial.of(study).advance();
    }
    static advanceBoard(state) {
        // Orders for a village that went to sleep must not consume another
        // village's simulation budget when both wake on the same tick.
        let busy = false;
        for (const v of state.villages) {
            const study = v.brain?.study;
            if (!study) continue;
            if (busy && study.scenario) {
                VillageMind.of(v.brain).combat.retireStudy();
                continue;
            }
            if (study.scenario) busy = true;
            TacticalStudies.advance(v.brain, state.elapsedMs);
        }
    }
    // The actor knows its own reserves. Rivals contribute only the visible core,
    // exposed layout and fighters in this village's own field of view.
    static consider(v, brain, view) {
        const current = brain.study;
        if (current) {
            const contact = view.cores.find((c) => c.target.id === current.targetId);
            const seen =
                contact &&
                view.allowed(contact.target) &&
                current.expires > v.elapsedMs &&
                v.villages.find((other) => other.id === current.targetId);
            if (seen && current.loadout === TacticalStudies.#loadout(v) + '|' + TacticalStudies.#loadout(seen)) {
                if (current.verdict === 'unfavorable') contact.caution = true;
                return;
            }
            VillageMind.of(brain).combat.retireStudy();
        }
        if (!view.power.current || !view.cores.length) return;
        if (v.villages.some((other) => other.brain?.study?.scenario)) return;
        let rival;
        for (const contact of view.cores) {
            if (
                contact.gap > 1500 ||
                !view.allowed(contact.target) ||
                contact.strength < view.power.current * 0.55 ||
                contact.strength > view.power.current * 1.6
            )
                continue;
            if (!rival || contact.gap < rival.gap) rival = contact;
        }
        if (!rival) return;
        const other = v.villages.find((enemy) => enemy.id === rival.target.id);
        const scenario = { a: DeckObservation.observed(v, view.allies, true), b: DeckObservation.observed(other, view.enemies) };
        if (!TacticalStudies.#withinBudget(scenario)) return;
        VillageMind.of(brain).combat.beginStudy({
            targetId: other.id,
            expires: v.elapsedMs + lifetimeMs,
            cursor: 0,
            scenario,
            loadout: TacticalStudies.#loadout(v) + '|' + TacticalStudies.#loadout(other),
        });
    }
    static isValid(study, world, checkLayout) {
        if (study === undefined) return true;
        if (
            !study ||
            !Number.isSafeInteger(study.targetId) ||
            study.targetId < 0 ||
            !Number.isSafeInteger(study.cursor) ||
            study.cursor < 0 ||
            study.cursor > horizon ||
            !Number.isSafeInteger(study.expires) ||
            study.expires < 0 ||
            study.expires > world.elapsedMs + lifetimeMs
        )
            return false;
        if (typeof study.loadout !== 'string' || !study.loadout.length || study.loadout.length > 65536) return false;
        if (study.scenario === undefined) return ['favorable', 'uncertain', 'unfavorable'].includes(study.verdict);
        if (
            study.cursor >= horizon ||
            study.verdict !== undefined ||
            !study.scenario ||
            study.scenario.distance !== undefined
        )
            return false;
        for (const deck of [study.scenario.a, study.scenario.b]) {
            if (
                !deck ||
                !Array.isArray(deck.buildings) ||
                deck.buildings.length > 1000 ||
                !(deck.hp > 0 && deck.hp <= deck.maxHp && Number.isFinite(deck.maxHp)) ||
                (deck.energy !== undefined && !(deck.energy >= 0 && Number.isFinite(deck.energy)))
            )
                return false;
            for (const b of deck.buildings) {
                if (!b || !Object.hasOwn(CONFIG.buildings, b.type)) return false;
                const def = CONFIG.buildings[b.type];
                const group = def.squad ?? def.workers;
                if (
                    group &&
                    (!Number.isInteger(b.count) ||
                        b.count < 0 ||
                        b.count > group.capacity ||
                        (b.count && (!UnitGrowth.isValidLevel(b.level) || !(b.hpRatio > 0 && b.hpRatio <= 1))))
                )
                    return false;
            }
            checkLayout(deck);
        }
        return TacticalStudies.#withinBudget(study.scenario);
    }
}

// One live scratch world per active persisted trial. Cloning a save creates a
// new study identity; the next tick rebuilds that same bounded prefix.
class TacticalTrial {
    static #trials = new WeakMap();
    #study;
    #trial;
    constructor(study) {
        this.#study = study;
        this.#trial = TacticalStudies.beginBattle(study.scenario);
    }
    static of(study) {
        let owner = TacticalTrial.#trials.get(study);
        if (!owner) {
            owner = new TacticalTrial(study);
            TacticalTrial.#trials.set(study, owner);
        }
        return owner;
    }
    advance() {
        const study = this.#study;
        const world = this.#trial.world;
        study.cursor++;
        while (world.status === 'playing' && world.tick < study.cursor) this.#trial.step();
        if (study.cursor >= horizon || world.status !== 'playing') {
            study.verdict = this.#trial.result().verdict;
            delete study.scenario;
            TacticalTrial.#trials.delete(study);
        }
    }
}
