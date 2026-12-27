import { BoardPopulation, CampaignBoards, CampaignNeighborhood } from './board-runtime.js';
import { VillageIdentity } from './village-identity.js';
import { FactionRelations } from './content.js';
import { CombatPower } from './combat-power.js';
import { CONFIG } from './expedition-config.js';
import { RadarSurvey } from './radar.js';

const limit = 12;
const kinds = new Set([
    'battle',
    'rise',
    'growth',
    'defeat',
    'rival',
    'revenge',
    'victory',
    'arrival',
    'lost',
    'record',
    'threat',
]);
const prominent = new Set(['rise', 'arrival', 'revenge']);

// The observer is the identity boundary; a transferred player can process a different
// board without changing handles. Read the active DTO every time after restore.
export class VillageIntelligence {
    static #owners = new WeakMap();
    #state;
    constructor(state) {
        this.#state = state;
    }
    static of(state) {
        let ledger = this.#owners.get(state);
        if (!ledger) {
            ledger = new VillageIntelligence(state);
            this.#owners.set(state, ledger);
        }
        return ledger;
    }
    #recordForWrite() {
        const state = this.#state;
        if (!state.multiplayer) return CampaignBoards.record(state);
        const board = CampaignBoards.processingBoard(state);
        const byBoard = (state.villageIntel ??= {});
        return (byBoard[board] ??= {});
    }
    static #record(state) {
        if (!state.multiplayer) return CampaignBoards.record(state);
        const board = CampaignBoards.processingBoard(state);
        return state.villageIntel?.[board];
    }

    static feed(state) {
        if (state?.expeditionDisplay) return state.villageNews ?? [];
        return state?.openWorld ? (VillageIntelligence.#record(state)?.news ?? []) : [];
    }

    static remembered(state, slot) {
        return VillageIntelligence.#record(state)?.sightings?.[slot];
    }

    static identity(state, identity) {
        const rivalry = state.multiplayer
            ? (VillageIntelligence.#record(state)?.rivals?.[identity.code] ?? 0)
            : identity.rivalry;
        return { ...identity, rivalry };
    }

    #publish(notify, kind, subject, details = {}) {
        const state = this.#state;
        const record = this.#recordForWrite();
        const news = (record.news ??= []);
        const entry = { tick: state.tick, kind, subject: { ...subject }, ...details };
        news.unshift(entry);
        if (news.length > limit) news.length = limit;
        if (prominent.has(kind)) notify(state, 'villageNews', '', { news: entry });
    }

    // The observation ledger is bounded by board slots. A contact leaving sensor
    // range is not a death. Only a witnessed defeat or the next generation proves it.

    scan(scan, notify) {
        const state = this.#state;
        const board = CampaignBoards.record(state);
        const known = (this.#recordForWrite().sightings ??= []);
        const interval = CONFIG.buildings.radar.scanIntervalMs / CONFIG.timing.simulationStepMs;
        const seen = new Map();
        const pairs = new Set();
        for (const v of scan.villages) {
            if (v.identity) seen.set(FactionRelations.village(v.villageSlot), v);
        }
        // A previously identified core crate is direct evidence. Missing a ping
        // alone never confirms destruction and never reveals a hidden attacker.
        for (const node of board.nodes) {
            if (!node.coreLoot || !node.fallenId || !node.parts || !RadarSurvey.contains(scan, node)) continue;
            const entry = known.find((s) => s?.id === node.fallenId);
            if (entry && !entry.gone) {
                this.#publish(notify, 'lost', entry.identity);
                entry.gone = true;
            }
        }
        if (!seen.size) return;
        const own = CombatPower.ofVillage(state, []).full;
        for (const v of seen.values()) {
            const who = v.identity;
            const slot = v.villageSlot;
            const previous = known[slot];
            const prior = previous?.id === v.id ? previous : null;
            if (previous && !prior && !previous.gone) this.#publish(notify, 'lost', previous.identity);
            const power = Math.round(CombatPower.ofVillage({ buildings: v.layout }, []).full);
            const from = Math.min(prior?.power ?? power, power);
            const growth = power - from >= Math.max(8, from * 0.25);
            if (growth) this.#publish(notify, 'growth', who, { from, to: power });
            if (VillageIdentity.isChampion(who) && !VillageIdentity.isChampion(prior?.identity))
                this.#publish(notify, 'rise', who);
            else if (who.wins > (prior?.identity.wins ?? 0)) this.#publish(notify, 'record', who);
            else if (!prior && !who.rivalry && CombatPower.riskBand(own, power) === 'extreme')
                this.#publish(notify, 'threat', who, { to: power });
            if (
                who.rivalry &&
                (!prior || prior.identity.rivalry < who.rivalry || state.tick - prior.tick > 2 * interval)
            )
                this.#publish(notify, 'arrival', who);
            const alert = board.combatAlerts?.['village:' + v.id];
            const enemy = v.fighting && seen.get(alert?.factionId);
            if (enemy && enemy.id !== v.id) {
                const pair = [v.id, enemy.id].sort((a, b) => a - b).join('/');
                const other = known[enemy.villageSlot];
                const linked = (a, b) => a?.opponent === b.id && state.tick - a.tick <= interval;
                if (!pairs.has(pair) && !linked(prior, enemy) && !linked(other, v))
                    this.#publish(notify, 'battle', who, { other: { ...enemy.identity } });
                pairs.add(pair);
            }
            known[slot] = {
                id: v.id,
                tick: state.tick,
                identity: { ...who },
                power: growth ? power : from,
                ...(enemy && { opponent: enemy.id }),
            };
        }
    }

    loss(notify) {
        const state = this.#state;
        const killer = BoardPopulation.villages(CampaignBoards.record(state)).find(
            (v) => v.identity && v.factionId === state.base.lastHitFaction,
        );
        if (!killer) return;
        if (state.multiplayer) {
            const rivals = (this.#recordForWrite().rivals ??= {});
            rivals[killer.identity.code] = (rivals[killer.identity.code] ?? 0) + 1;
        } else VillageStanding.of(killer).wonAgainstPlayer();
        state.defeatedBy = VillageIntelligence.identity(state, killer.identity);
        this.#publish(notify, 'rival', state.defeatedBy);
    }

    defeat(victim, notify) {
        const state = this.#state;
        if (!victim.identity) return;
        const board = CampaignBoards.record(state);
        const actor = BoardPopulation.villages(board).find((v) => v.factionId === victim.base.lastHitFaction);
        if (actor?.identity && actor !== victim) VillageStanding.of(actor).wonAgainstVillage();
        const players = state.multiplayer
            ? board.villages.filter((v) => CampaignBoards.playerIds(state).includes(v.id))
            : [state];
        for (const player of players) VillageIntelligence.of(player).#observeDefeat(victim, actor, notify);
    }

    #observeDefeat(victim, actor, notify) {
        const state = this.#state;
        const personal = victim.base.lastHitFaction === state.base.factionId;
        if (!personal && !CampaignNeighborhood.visible(state, victim.base)) return;
        const known = (this.#recordForWrite().sightings ??= []);
        const identified = actor?.identity && CampaignNeighborhood.visible(state, actor.base);
        if (identified) {
            const winner = known[actor.villageSlot];
            if (winner?.id === actor.id) {
                winner.identity = VillageIntelligence.identity(state, actor.identity);
                if (actor.identity.wins === 2) this.#publish(notify, 'rise', winner.identity);
            }
        }
        const identity = VillageIntelligence.identity(state, victim.identity);
        known[victim.villageSlot] = { id: victim.id, tick: state.tick, identity, gone: true };
        if (personal) this.#publish(notify, identity.rivalry ? 'revenge' : 'victory', identity);
        else if (identified)
            this.#publish(notify, 'defeat', VillageIntelligence.identity(state, actor.identity), { other: identity });
        else this.#publish(notify, 'lost', identity);
    }
}

export class VillageNewsText {
    static format(item, lang = 'ko') {
        const a = VillageIdentity.nameOf(item.subject, lang);
        const b = item.other && VillageIdentity.nameOf(item.other, lang);
        const tr = (ko, en) => (lang === 'en' ? en : ko);
        switch (item.kind) {
            case 'threat':
                return tr('강한 마을 포착 · ' + a + ' · 전력 ', 'Major threat · ' + a + ' · STR ') + item.to;
            case 'battle':
                return tr(a + ' ↔ ' + b + ' 교전', a + ' vs ' + b + ' · Battle');
            case 'rise':
                return tr(
                    '강자 등장 · ' + a + ' · ' + item.subject.wins + '승',
                    a + ' rises · ' + item.subject.wins + ' wins',
                );
            case 'growth':
                return tr(a + ' 성장 · 전투력 ', a + ' grew · STR ') + item.from + ' → ' + item.to;
            case 'defeat':
                return tr(a + ' 승리 · ' + b + ' 멸망', a + ' defeated ' + b);
            case 'rival':
                return tr(
                    a + '에게 패배 · ' + item.subject.rivalry + '회',
                    'Lost to ' + a + ' ×' + item.subject.rivalry,
                );
            case 'revenge':
                return tr('복수 성공 · ' + a + ' 격파', 'Revenge · ' + a + ' defeated');
            case 'victory':
                return tr(a + ' 격파', 'Defeated ' + a);
            case 'arrival':
                return tr('숙적 재발견 · ' + a, 'Rival spotted · ' + a);
            case 'lost':
                return tr(a + ' 멸망 확인', a + ' · Destruction confirmed');
            case 'record':
                return tr(
                    a + ' · 마을 ' + item.subject.wins + '곳 격파',
                    a + ' · Villages defeated ' + item.subject.wins,
                );
        }
    }
}

export class VillageIntelContract {
    static board(board, tick) {
        const validTick = (n) => Number.isSafeInteger(n) && n >= 0 && n <= tick;
        const news = board.news ?? [];
        const known = board.sightings ?? [];
        const natural = (n) => Number.isSafeInteger(n) && n >= 0;
        return (
            Array.isArray(news) &&
            news.length <= limit &&
            news.every(
                (item) =>
                    item &&
                    validTick(item.tick) &&
                    kinds.has(item.kind) &&
                    VillageIdentity.isValid(item.subject) &&
                    (['battle', 'defeat'].includes(item.kind)
                        ? VillageIdentity.isValid(item.other)
                        : item.other === undefined) &&
                    (item.kind !== 'threat' || natural(item.to)) &&
                    (item.kind !== 'growth' || (natural(item.from) && natural(item.to))),
            ) &&
            Array.isArray(known) &&
            known.length <= board.ecology.villageSlots.length &&
            known.every(
                (point) =>
                    point == null ||
                    (natural(point.id) &&
                        validTick(point.tick) &&
                        VillageIdentity.isValid(point.identity) &&
                        (point.gone === true || natural(point.power)) &&
                        (point.opponent === undefined || natural(point.opponent))),
            )
        );
    }

    // Intel belongs to the player seat, so checkpoint projection moves it with the
    // owner without merging duplicate observations from unrelated players.

    static player(player, world) {
        if (player.villageIntel === undefined) return true;
        if (!player.villageIntel || typeof player.villageIntel !== 'object' || Array.isArray(player.villageIntel))
            return false;
        return Object.entries(player.villageIntel).every(([index, intel]) => {
            const board = Number(index);
            if (
                index !== String(board) ||
                !Number.isInteger(board) ||
                board < 0 ||
                board >= CONFIG.boards.length ||
                !intel ||
                typeof intel !== 'object' ||
                Array.isArray(intel)
            )
                return false;
            const slots = world.openWorld.boards[board]?.ecology.villageSlots.length ?? 32;
            if (!VillageIntelContract.board({ ...intel, ecology: { villageSlots: { length: slots } } }, world.tick))
                return false;
            return (
                intel.rivals === undefined ||
                (intel.rivals &&
                    typeof intel.rivals === 'object' &&
                    !Array.isArray(intel.rivals) &&
                    Object.entries(intel.rivals).every(
                        ([code, count]) =>
                            code === String(Number(code)) &&
                            Number.isInteger(Number(code)) &&
                            Number(code) >= 0 &&
                            Number(code) < 256 &&
                            Number.isSafeInteger(count) &&
                            count > 0,
                    ))
            );
        });
    }
}

class VillageStanding {
    #village;
    constructor(village) {
        this.#village = village;
    }
    static of(village) {
        return new VillageStanding(village);
    }
    wonAgainstPlayer() {
        const prior = this.#village.identity;
        this.#village.identity = { ...prior, rivalry: prior.rivalry + 1 };
    }
    wonAgainstVillage() {
        const prior = this.#village.identity;
        this.#village.identity = { ...prior, wins: prior.wins + 1 };
    }
}
