import { boardRecord, campaignVisible, savedBoardVillages } from './board-runtime.js';
import { identityName, isChampion, validIdentity } from './village-identity.js';
import { villageFaction } from './content.js';
import { combatPower, riskBand } from './combat-power.js';
import { CONFIG } from './sim.js';
import { inScanRange } from './radar.js';

const limit = 12;
const kinds = new Set([
    'battle', 'rise', 'growth', 'defeat', 'rival', 'revenge', 'victory', 'arrival', 'lost', 'record', 'threat',
]);
const prominent = new Set(['rise', 'arrival', 'revenge']);
export function villageNews(state) {
    return state?.openWorld && !state.multiplayer ? (boardRecord(state)?.news ?? []) : [];
}

export function newsText(item, lang = 'ko') {
    const a = identityName(item.subject, lang);
    const b = item.other && identityName(item.other, lang);
    const tr = (ko, en) => lang === 'en' ? en : ko;
    switch (item.kind) {
        case 'threat': return tr('강한 마을 포착 · ' + a + ' · 전력 ', 'Major threat · ' + a + ' · STR ') + item.to;
        case 'battle': return tr(a + ' ↔ ' + b + ' 교전', a + ' vs ' + b + ' · Battle');
        case 'rise': return tr('강자 등장 · ' + a + ' · ' + item.subject.wins + '승', a + ' rises · ' + item.subject.wins + ' wins');
        case 'growth': return tr(a + ' 성장 · 전투력 ', a + ' grew · STR ') + item.from + ' → ' + item.to;
        case 'defeat': return tr(a + ' 승리 · ' + b + ' 멸망', a + ' defeated ' + b);
        case 'rival': return tr(a + '에게 패배 · ' + item.subject.rivalry + '회', 'Lost to ' + a + ' ×' + item.subject.rivalry);
        case 'revenge': return tr('복수 성공 · ' + a + ' 격파', 'Revenge · ' + a + ' defeated');
        case 'victory': return tr(a + ' 격파', 'Defeated ' + a);
        case 'arrival': return tr('숙적 재발견 · ' + a, 'Rival spotted · ' + a);
        case 'lost': return tr(a + ' 멸망 확인', a + ' · Destruction confirmed');
        case 'record': return tr(a + ' · 마을 ' + item.subject.wins + '곳 격파', a + ' · Villages defeated ' + item.subject.wins);
    }
}

function publish(state, notify, kind, subject, details = {}) {
    const record = boardRecord(state);
    const news = record.news ??= [];
    const entry = { tick: state.tick, kind, subject: { ...subject }, ...details };
    news.unshift(entry);
    if (news.length > limit) news.length = limit;
    if (prominent.has(kind)) notify(state, 'villageNews', '', { news: entry });
}

// The observation ledger is bounded by board slots. A contact leaving sensor
// range is not a death. Only a witnessed defeat or the next generation proves it.
export function noteVillageScan(state, scan, notify) {
    const board = boardRecord(state);
    const known = board.sightings ??= [];
    const interval = CONFIG.buildings.radar.scanIntervalMs / CONFIG.timing.simulationStepMs;
    const seen = new Map();
    const pairs = new Set();
    for (const v of scan.villages) {
        if (v.identity) seen.set(villageFaction(v.villageSlot), v);
    }
    // A previously identified core crate is direct evidence. Missing a ping
    // alone never confirms destruction and never reveals a hidden attacker.
    for (const node of board.nodes) {
        if (!node.coreLoot || !node.fallenId || !node.parts || !inScanRange(scan, node)) continue;
        const entry = known.find(s => s?.id === node.fallenId);
        if (entry && !entry.gone) {
            publish(state, notify, 'lost', entry.identity);
            entry.gone = true;
        }
    }
    if (!seen.size) return;
    const own = combatPower(state, []).full;
    for (const v of seen.values()) {
        const who = v.identity;
        const slot = v.villageSlot;
        const previous = known[slot];
        const prior = previous?.id === v.id ? previous : null;
        if (previous && !prior && !previous.gone)
            publish(state, notify, 'lost', previous.identity);
        const power = Math.round(combatPower({ buildings: v.layout }, []).full);
        const from = Math.min(prior?.power ?? power, power);
        const growth = power - from >= Math.max(8, from * 0.25);
        if (growth) publish(state, notify, 'growth', who, { from, to: power });
        if (isChampion(who) && !isChampion(prior?.identity)) publish(state, notify, 'rise', who);
        else if (who.wins > (prior?.identity.wins ?? 0)) publish(state, notify, 'record', who);
        else if (!prior && !who.rivalry && riskBand(own, power) === 'extreme')
            publish(state, notify, 'threat', who, { to: power });
        if (who.rivalry && (!prior || prior.identity.rivalry < who.rivalry || state.tick - prior.tick > 2 * interval))
            publish(state, notify, 'arrival', who);
        const alert = board.combatAlerts?.['village:' + v.id];
        const enemy = v.fighting && seen.get(alert?.factionId);
        if (enemy && enemy.id !== v.id) {
            const pair = [v.id, enemy.id].sort((a,b) => a-b).join('/');
            const other = known[enemy.villageSlot];
            const linked = (a, b) => a?.opponent === b.id && state.tick - a.tick <= interval;
            if (!pairs.has(pair) && !linked(prior, enemy) && !linked(other, v))
                publish(state, notify, 'battle', who, { other: { ...enemy.identity } });
            pairs.add(pair);
        }
        known[slot] = { id: v.id, tick: state.tick, identity: { ...who }, power: growth ? power : from,
            ...(enemy && { opponent: enemy.id }) };
    }
}

export function noteRival(state, notify) {
    const killer = savedBoardVillages(boardRecord(state)).find(v => v.identity && v.factionId === state.base.lastHitFaction);
    if (!killer) return;
    killer.identity = { ...killer.identity, rivalry: killer.identity.rivalry + 1 };
    state.defeatedBy = { ...killer.identity };
    publish(state, notify, 'rival', killer.identity);
}

export function noteVillageDefeat(state, victim, notify) {
    if (!victim.identity) return;
    const board = boardRecord(state);
    const actor = savedBoardVillages(board).find(v => v.factionId === victim.base.lastHitFaction);
    const personal = victim.base.lastHitFaction === state.base.factionId;
    const witnessed = personal || campaignVisible(state, victim.base);
    if (actor?.identity && actor !== victim) {
        actor.identity = { ...actor.identity, wins: actor.identity.wins + 1 };
    }
    if (!witnessed) return;
    const known = board.sightings ??= [];
    const identified = actor?.identity && campaignVisible(state, actor.base);
    if (identified) {
        const winner = known[actor.villageSlot];
        if (winner?.id === actor.id) {
            winner.identity = { ...actor.identity };
            if (actor.identity.wins === 2) publish(state, notify, 'rise', actor.identity);
        }
    }
    known[victim.villageSlot] = { id: victim.id, tick: state.tick, identity: { ...victim.identity }, gone: true };
    if (personal) publish(state, notify, victim.identity.rivalry ? 'revenge' : 'victory', victim.identity);
    else if (identified)
        publish(state, notify, 'defeat', actor.identity, { other: { ...victim.identity } });
    else publish(state, notify, 'lost', victim.identity);
}

export function validVillageNews(board, tick) {
    const validTick = n => Number.isSafeInteger(n) && n >= 0 && n <= tick;
    const news = board.news ?? [];
    const known = board.sightings ?? [];
    const natural = n => Number.isSafeInteger(n) && n >= 0;
    return Array.isArray(news) && news.length <= limit && news.every(item =>
        item && validTick(item.tick) && kinds.has(item.kind) && validIdentity(item.subject) &&
        (['battle','defeat'].includes(item.kind) ? validIdentity(item.other) : item.other === undefined) &&
        (item.kind !== 'threat' || natural(item.to)) &&
        (item.kind !== 'growth' || (natural(item.from) && natural(item.to)))) &&
        Array.isArray(known) && known.length <= board.ecology.villageSlots.length &&
        known.every(point => point == null || (natural(point.id) && validTick(point.tick) &&
            validIdentity(point.identity) && (point.gone === true || natural(point.power)) &&
            (point.opponent === undefined || natural(point.opponent))));
}
