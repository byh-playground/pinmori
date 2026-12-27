// Local output is a property of an isolated world, never a game mode or a
// serialized rule. Two branches can run interleaved without changing the live UI.
import { CampaignBoards } from './board-runtime.js';
import { rulesOf } from './mode-rules.js';
import { SETTLEMENT_STYLES } from './settlement-profile.js';
import { EncounterReport } from './encounters.js';

import { hasOutput } from './player-events.js';
export { hasOutput, suppressOutput } from './player-events.js';

// Presentation samples belong to the completed tick, not to gameplay snapshots.
// An object may finish between two live snapshots; its actual endpoints must survive that tick.
const NO_PRESENTATION_ENDS = Object.freeze([]);
export class PresentationTimelines {
    #ends = new WeakMap();
    begin(state) {
        if (!hasOutput(state)) return;
        const world = state.world ?? state;
        const key = CampaignBoards.runtimeKey(world);
        let record = this.#ends.get(key);
        if (!record) {
            record = { tick: world.tick, samples: [] };
            this.#ends.set(key, record);
        }
        record.tick = world.tick;
        record.samples.length = 0;
    }
    record(state, kind, source, initialSource, initialTimeMs, endTimeMs) {
        if (!hasOutput(state)) return;
        const world = state.world ?? state;
        const record = this.#ends.get(CampaignBoards.runtimeKey(state));
        if (!record || record.tick !== world.tick || initialTimeMs >= endTimeMs)
            throw new Error('Invalid presentation lifetime');
        record.samples.push({ kind, source, initialSource, initialTimeMs, endTimeMs });
    }
    read(state) {
        const record = this.#ends.get(CampaignBoards.runtimeKey(state));
        return record?.tick === state.tick ? record.samples : NO_PRESENTATION_ENDS;
    }
}
export const presentationTimelines = new PresentationTimelines();

export function advanceEffects(state, dtMs) {
    if (!state.effects.length) return;
    for (const fx of state.effects) {
        const ageMs = fx.ageMs;
        fx.ageMs += dtMs;
        if (fx.ageMs >= fx.durationMs && ageMs < fx.durationMs) {
            presentationTimelines.record(
                state,
                'effect',
                { ...fx, ageMs: fx.durationMs },
                { ...fx, ageMs },
                state.elapsedMs - dtMs,
                state.elapsedMs - dtMs + fx.durationMs - ageMs,
            );
        }
    }
    state.effects = state.effects.filter((fx) => fx.ageMs < fx.durationMs);
}

// Local presentation data only. A load starts a new session. No actor references,
// new projectile fields, replay inputs or changes to the campaign save format.
export class BattleReportSessions {
    #reports = new WeakMap();
    #shooters = new WeakMap();
    #designs = new WeakMap();
    static #owner(state, faction) {
        if (!Number.isInteger(faction)) return undefined;
        const players = CampaignBoards.playerIds(state);
        return state.villages.find((v) => v.factionId === faction && players.includes(v.id));
    }
    static #key(state) {
        return state.multiplayer
            ? state.world
                ? state
                : BattleReportSessions.#owner(state, state.base?.factionId)
            : (state.world ?? state);
    }
    forFaction(state, faction) {
        if (!hasOutput(state) || !rulesOf(state).villageEscort) return null;
        const player = BattleReportSessions.#owner(state, faction);
        return player ? this.#acquire(player) : null;
    }
    read(state) {
        if (state.expeditionDisplay) return state.battleReport;
        return this.#reports.get(BattleReportSessions.#key(state))?.view;
    }
    #acquire(state) {
        const key = BattleReportSessions.#key(state);
        if (!key || !hasOutput(state) || !rulesOf(state).villageEscort) return null;
        if (!this.#reports.has(key)) this.#reports.set(key, new EncounterReport());
        return this.#reports.get(key);
    }
    strike(state, target, source, actual, blocked, turret) {
        if (!source || !hasOutput(state) || !rulesOf(state).villageEscort) return;
        const shooter = this.#shooters.get(source);
        const attacker = BattleReportSessions.#owner(state, source.factionId ?? source.side);
        const defender = BattleReportSessions.#owner(state, target.factionId ?? target.side);
        if (!attacker && !defender) return;
        const mounted = turret ?? source.turret;
        const type = mounted ?? source.type ?? shooter?.type;
        const attack = attacker && this.#acquire(attacker);
        const defense = defender && this.#acquire(defender);
        if (attack) {
            attack.villageHit(attacker, target, target.villageId, type, actual, mounted, false);
            attack.dealt(type, actual);
        }
        if (defense) {
            const sourceId = source.villageId ?? shooter?.villageId ?? (mounted ? source.sourceId : null);
            defense.villageHit(defender, target, sourceId, type, actual, mounted, true);
            defense.defended(blocked, target.isCore, type);
        }
    }

    shooter(world, source, shot) {
        if (source.type && hasOutput(world) && rulesOf(world).villageEscort)
            this.#shooters.set(shot, { type: source.type, villageId: source.villageId });
    }

    drop(state, v, parts) {
        const player = BattleReportSessions.#owner(state, v.base.lastHitFaction);
        if (player) this.#reports.get(BattleReportSessions.#key(player))?.drop(v, parts);
    }
    finish(state) {
        this.#reports.get(BattleReportSessions.#key(state))?.finish(state);
    }
    lastDesign(state) {
        return this.#designs.get(BattleReportSessions.#key(state)) ?? null;
    }
    clearDesign(state) {
        return this.#designs.delete(BattleReportSessions.#key(state));
    }

    recordDesign(state, v) {
        const player = BattleReportSessions.#owner(state, v.base.lastHitFaction);
        if (player && hasOutput(state) && rulesOf(state).localRadar) {
            const radar = player.buildings.find((b) => b.type === 'radar' && b.progress === 1);
            const contact = radar?.scan?.villages.find((point) => point.id === v.id);
            if (contact) {
                this.#designs.set(BattleReportSessions.#key(player), {
                    ...contact,
                    name: v.stronghold || v.identity ? v.name : SETTLEMENT_STYLES[contact.style].label[0],
                    ...(v.identity && { identity: { ...v.identity } }),
                    stronghold: !!v.stronghold,
                    boardId: v.boardId,
                    visible: false,
                });
            }
        }
    }
}
export const battleReports = new BattleReportSessions();
