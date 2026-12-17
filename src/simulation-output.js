// Local output is a property of an isolated world, never a game mode or a
// serialized rule. Two branches can run interleaved without changing the live UI.
import { boardPlayerIds, boardRuntimeKey } from './board-runtime.js';
import { rulesOf } from './mode-rules.js';
import { SETTLEMENT_STYLES } from './settlement-profile.js';
import { recordVillageHit } from './encounters.js';

const worldOf = state => state.world ?? state;
const silent = new WeakSet();
export const hasOutput = state => !silent.has(worldOf(state));
export function suppressOutput(branch) {
    silent.add(branch);
}

// Presentation samples belong to the completed tick, not to gameplay snapshots.
// An object may finish between two live snapshots; its actual endpoints must survive that tick.
const PRESENTATION_ENDS = new WeakMap();
const NO_PRESENTATION_ENDS = Object.freeze([]);
export function beginPresentationTick(state) {
    if (!hasOutput(state)) return;
    const world = worldOf(state);
    const key = boardRuntimeKey(world);
    let record = PRESENTATION_ENDS.get(key);
    if (!record) {
        record = { tick: world.tick, samples: [] };
        PRESENTATION_ENDS.set(key, record);
    }
    record.tick = world.tick;
    record.samples.length = 0;
}
export function recordPresentationEnd(state, kind, source, initialSource, initialTimeMs, endTimeMs) {
    if (!hasOutput(state)) return;
    const world = worldOf(state);
    const record = PRESENTATION_ENDS.get(boardRuntimeKey(state));
    if (!record || record.tick !== world.tick || initialTimeMs >= endTimeMs)
        throw new Error('Invalid presentation lifetime');
    record.samples.push({ kind, source, initialSource, initialTimeMs, endTimeMs });
}
export function getPresentationEnds(state) {
    const record = PRESENTATION_ENDS.get(boardRuntimeKey(state));
    return record?.tick === state.tick ? record.samples : NO_PRESENTATION_ENDS;
}

export function advanceEffects(state, dtMs) {
    if (!state.effects.length) return;
    for (const fx of state.effects) {
        const ageMs = fx.ageMs;
        fx.ageMs += dtMs;
        if (fx.ageMs >= fx.durationMs && ageMs < fx.durationMs) {
            recordPresentationEnd(
                state, 'effect', { ...fx, ageMs: fx.durationMs }, { ...fx, ageMs },
                state.elapsedMs - dtMs, state.elapsedMs - dtMs + fx.durationMs - ageMs,
            );
        }
    }
    state.effects = state.effects.filter((fx) => fx.ageMs < fx.durationMs);
}

// Local presentation data only. A load starts a new session. No actor references,
// new projectile fields, replay inputs or changes to the campaign save format.
const sessionReports = new WeakMap();
const projectileShooters = new WeakMap();
function owner(state, faction) {
    if (!Number.isInteger(faction)) return undefined;
    const players = boardPlayerIds(state);
    return state.villages.find(v => v.factionId === faction && players.includes(v.id));
}
const reportKey = (state) => state.multiplayer
    ? (state.world ? state : owner(state, state.base?.factionId))
    : worldOf(state);
export function battleReportForFaction(state, faction) {
    if (!hasOutput(state) || !rulesOf(state).villageEscort) return null;
    const player = owner(state, faction);
    return player ? battleReport(player) : null;
}
export function getBattleReport(state) {
    if (state.expeditionDisplay) return state.battleReport;
    return sessionReports.get(reportKey(state));
}
export function battleReport(state) {
    const key = reportKey(state);
    if (!key || !hasOutput(state) || !rulesOf(state).villageEscort) return null;
    if (!sessionReports.has(key)) {
        sessionReports.set(key, {
            damage: new Map(), blocked: 0, healed: 0, chain: 0, lastHit: null,
            fights: new Map(), coreHits: [],
        });
    }
    return sessionReports.get(key);
}
export function recordStrike(state, target, source, actual, blocked, turret) {
    if (!source || !hasOutput(state) || !rulesOf(state).villageEscort) return;
    const shooter = projectileShooters.get(source);
    const attacker = owner(state, source.factionId ?? source.side);
    const defender = owner(state, target.factionId ?? target.side);
    if (!attacker && !defender) return;
    const mounted = turret ?? source.turret;
    const type = mounted ?? source.type ?? shooter?.type;
    const attack = attacker && battleReport(attacker);
    const defense = defender && battleReport(defender);
    if (attack) {
        recordVillageHit(attack, attacker, target, target.villageId, type, actual, mounted, false);
        if (type) attack.damage.set(type, (attack.damage.get(type) ?? 0) + actual);
    }
    if (defense) {
        const sourceId = source.villageId ?? shooter?.villageId ?? (mounted ? source.sourceId : null);
        recordVillageHit(defense, defender, target, sourceId, type, actual, mounted, true);
        defense.blocked += blocked;
        if (target.isCore) defense.lastHit = type;
    }
}

export function recordShooter(world, source, shot) {
    if (source.type && hasOutput(world) && rulesOf(world).villageEscort)
        projectileShooters.set(shot, { type: source.type, villageId: source.villageId });
}

export function recordDrop(state, v, parts) {
    const player = owner(state, v.base.lastHitFaction);
    const fight = player && getBattleReport(player)?.fights.get(v.id);
    if (fight) {
        fight.drop = parts;
        fight.name = v.name;
        fight.style = v.style;
        if (v.identity) fight.identity = { ...v.identity };
    }
}

const recentDesign = new WeakMap();
export const lastDefeatedDesign = state => recentDesign.get(reportKey(state)) ?? null;
export const clearDefeatedDesign = state => recentDesign.delete(reportKey(state));

export function recordDefeatedDesign(state, v) {
    const player = owner(state, v.base.lastHitFaction);
    if (player && hasOutput(state) && rulesOf(state).localRadar) {
        const radar = player.buildings.find(b => b.type === 'radar' && b.progress === 1);
        const contact = radar?.scan?.villages.find(point => point.id === v.id);
        if (contact) {
            recentDesign.set(reportKey(player), {
                ...contact, name: v.stronghold || v.identity ? v.name : SETTLEMENT_STYLES[contact.style].label[0],
                ...(v.identity && { identity: { ...v.identity } }),
                stronghold: !!v.stronghold, boardId: v.boardId, visible: false,
            });
        }
    }
}
