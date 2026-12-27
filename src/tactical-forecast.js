import { CONFIG, stepGame } from './sim.js';
import { beginBattle, battleResult, observedDeck } from './battle-forecast.js';
import { validUnitLevel } from './unit-growth.js';

// Policy decisions cannot consume a worker result based on wall time. One
// short trial advances one real engine tick per world tick on the active board.
// Only the observations and cursor are authoritative. Rebuild derived scratch
// after a fork/restore by replaying the same bounded prefix.
const horizon = 36;
const lifetimeMs = 8000;
const maxActors = 140;
const trials = new WeakMap();

function withinBudget({ a, b }) {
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
export function beginStudyBattle(scenario) {
    const melee = [scenario.a, scenario.b].some(deck =>
        deck.buildings.some(b => CONFIG.buildings[b.type].machine && b.type !== 'boost' && b.type !== 'wire'));
    return beginBattle(melee ? { ...scenario, distance: 0 } : scenario);
}

// Only visible completed installations influence the key. Do not poll
// private reserves, production queues or individual health between trials.
function loadout(village) {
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

export function stepStudy(brain, now) {
    const study = brain?.study;
    if (!study) return;
    if (study.expires <= now) {
        delete brain.study;
        return;
    }
    if (!study.scenario) return;
    let trial = trials.get(study);
    if (!trial) {
        trial = beginStudyBattle(study.scenario);
        trials.set(study, trial);
    }
    study.cursor++;
    while (trial.world.status === 'playing' && trial.world.tick < study.cursor) stepGame(trial.world);
    if (study.cursor >= horizon || trial.world.status !== 'playing') {
        study.verdict = battleResult(trial).verdict;
        delete study.scenario;
        trials.delete(study);
    }
}

export function stepFieldStudy(state) {
    // Orders for a village that went to sleep must not consume another
    // village's simulation budget when both wake on the same tick.
    let busy = false;
    for (const v of state.villages) {
        const study = v.brain?.study;
        if (!study) continue;
        if (busy && study.scenario) {
            delete v.brain.study;
            continue;
        }
        if (study.scenario) busy = true;
        stepStudy(v.brain, state.elapsedMs);
    }
}

// The actor knows its own reserves. Rivals contribute only the visible core,
// exposed layout and fighters in this village's own field of view.
export function considerRival(v, brain, view, localDuel) {
    const current = brain.study;
    if (current) {
        const contact = view.cores.find(c => c.target.id === current.targetId);
        const seen = contact && view.allowed(contact.target) && current.expires > v.elapsedMs &&
            v.villages.find(other => other.id === current.targetId);
        if (seen && current.loadout === loadout(v) + '|' + loadout(seen)) {
            if (current.verdict === 'unfavorable') contact.caution = true;
            return;
        }
        delete brain.study;
    }
    if (!view.power.current || !view.cores.length) return;
    if (!localDuel && v.villages.some(other => other.brain?.study?.scenario)) return;
    let rival;
    for (const contact of view.cores) {
        if (contact.gap > 1500 || !view.allowed(contact.target) ||
            contact.strength < view.power.current * 0.55 || contact.strength > view.power.current * 1.6) continue;
        if (!rival || contact.gap < rival.gap) rival = contact;
    }
    if (!rival) return;
    const other = v.villages.find(enemy => enemy.id === rival.target.id);
    const scenario = { a: observedDeck(v, view.allies, true), b: observedDeck(other, view.enemies) };
    if (!withinBudget(scenario)) return;
    brain.study = {
        targetId: other.id, expires: v.elapsedMs + lifetimeMs, cursor: 0, scenario,
        loadout: loadout(v) + '|' + loadout(other),
    };
}

export function validStudy(study, world, checkLayout) {
    if (study === undefined) return true;
    if (!study || !Number.isSafeInteger(study.targetId) || study.targetId < 0 ||
        !Number.isSafeInteger(study.cursor) || study.cursor < 0 || study.cursor > horizon ||
        !Number.isSafeInteger(study.expires) || study.expires < 0 ||
        study.expires > world.elapsedMs + lifetimeMs) return false;
    if (typeof study.loadout !== 'string' || !study.loadout.length || study.loadout.length > 65536) return false;
    if (study.scenario === undefined)
        return ['favorable','uncertain','unfavorable'].includes(study.verdict);
    if (study.cursor >= horizon || study.verdict !== undefined || !study.scenario ||
        study.scenario.distance !== undefined) return false;
    for (const deck of [study.scenario.a, study.scenario.b]) {
        if (!deck || !Array.isArray(deck.buildings) || deck.buildings.length > 1000 ||
            !(deck.hp > 0 && deck.hp <= deck.maxHp && Number.isFinite(deck.maxHp)) ||
            (deck.energy !== undefined && !(deck.energy >= 0 && Number.isFinite(deck.energy)))) return false;
        for (const b of deck.buildings) {
            if (!b || !Object.hasOwn(CONFIG.buildings,b.type)) return false;
            const def = CONFIG.buildings[b.type];
            const group = def.squad ?? def.workers;
            if (group && (!Number.isInteger(b.count) || b.count < 0 || b.count > group.capacity ||
                (b.count && (!validUnitLevel(b.level) || !(b.hpRatio > 0 && b.hpRatio <= 1))))) return false;
        }
        checkLayout(deck);
    }
    return withinBudget(study.scenario);
}
