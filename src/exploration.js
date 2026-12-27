import { FactionRelations } from './content.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import {
    CONFIG, SALVAGE, battleReports, getCampaignBoard, getChargingPad, getRegionalStronghold, getWorldPortals, villageLoot,
} from '@game/sim';
import { ExpeditionValuation } from './expedition-value.js';
import { CombatPower } from './combat-power.js';
import { CampaignBoards, CampaignNeighborhood } from '@game/board-runtime';
import { EcologyGrid, OPEN_WORLD } from '@game/world-ecology';
import { STARTER_ROUTE } from '@game/content';
import { rulesOf } from './mode-rules.js';
import { RadarSurvey } from './radar.js';

// A view owns its contact history and cannot disclose a later live state through a saved scan.
export class ExplorationContacts {
    static #owners = new WeakMap();
    static #surveyedDesigns = new WeakMap(); // keyed by the paid, immutable signal itself
    #state; #last;
    constructor(state) { this.#state = state; }
    static for(state) {
        let view = this.#owners.get(state);
        if (!view) { view = new ExplorationContacts(state); this.#owners.set(state, view); }
        return view;
    }
    static observe(state) { return this.for(state).read(); }
    static target(state) { return state ? this.for(state).battleTarget() : null; }
    static #keyOf(p) { return p.x + ':' + p.y; }
    static #distance(a, b) { return DMath.hypot(a.x - b.x, a.y - b.y); }
    static objective(state, view, avoid) {
        const { boardId, stronghold, portals, villages, deposits, power } = view;
        if (portals.some(p => !p.locked && !state.openedRegions.includes(p.to))) return { kind: 'portal' };
        const staffed = power.roles.some(role => role.currentCount > 0);
        const ready = point => staffed && (point?.risk === 'favored' || point?.risk === 'even') && !avoid?.(point);
        const canBuild = state.resources.parts >= CONFIG.buildings.barracks.cost.parts;
        let best = 0;
        let objective = canBuild ? { kind: 'build' } : {};
        for (const point of deposits) {
            if (point.lowStock || ExplorationContacts.#distance(state.base, point) <= SALVAGE.villageRadius) continue;
            const value = point.value;
            if (value > best) {
                best = value;
                objective = { kind: 'deposit', point };
            }
        }
        // A usable gate is the route objective. It still has to beat harvesting
        // and pass the same risk and worker-forecast checks as a roaming rival.
        if (ready(stronghold) && stronghold.value > best) return { kind: 'gate' };
        for (const point of villages) {
            if (!ready(point) || point.value <= best) continue;
            return { kind: 'village', point };
        }
        if (canBuild && state.resources.parts >= STARTER_ROUTE.mineParts) return { kind: 'build' };
        return objective;
    }
    static #design(layout) {
        const counts = new Map();
        for (const { type } of layout) {
            if (type === 'core' || CONFIG.buildings[type].squad) continue;
            counts.set(type, (counts.get(type) ?? 0) + 1);
        }
        const armed = entry => Number(!!CONFIG.buildings[entry.type].weapon);
        return Array.from(counts, ([type, count]) => ({ type, count }))
            .sort((a,b) => armed(b) - armed(a) || b.count - a.count);
    }
    static #approaching(previous, reading) {
        if (previous?.reading === reading) return previous?.closing;
        if (!reading || previous?.boardId !== reading.boardId || !previous.reading ||
            (reading.tick - previous.reading.tick) * CONFIG.timing.simulationStepMs !==
                CONFIG.buildings.radar.scanIntervalMs) return;
        const earlier = new Map(previous.reading.villages.map(v => [v.id, v]));
        const closing = new Map();
        for (const signal of reading.villages) {
            const last = earlier.get(signal.id);
            if (!last) continue;
            const from = ExplorationContacts.#distance(previous.reading, last);
            const to = ExplorationContacts.#distance(reading, signal);
            if (Math.min(from, ExplorationContacts.#distance(reading, last)) - to >= 100)
                closing.set(signal.id, { from: Math.round(from), to: Math.round(to) });
        }
        return closing;
    }
    #survey(reading, own, visible, closing, fresh) {
        const state = this.#state;
        const result = { villages: [], stronghold: null };
        if (!reading?.villages.length) return result;
        // A distant defeat must not update a contact through fog before the next pulse.
        const villages = new Map();
        for (const v of state.villages) if (v.base.hp > 0 && visible(v.base)) villages.set(v.id, v.base);
        const activeRoles = own.roles.filter(role => role.currentCount > 0);
        const onlyRanged = activeRoles.length === 1 && activeRoles[0].type === 'ranged';
        const sites = CampaignBoards.definition(state).villages;
        for (const signal of reading.villages) {
            const live = villages.get(signal.id);
            if (!live && (visible(signal) || battleReports.lastDesign(state)?.id === signal.id)) continue;
            const { x, y } = live ?? signal;
            const { layout, cols, rows, style, villageSlot } = signal;
            // A paid signal is immutable. Changes in our units can affect risk
            // between pulses but cannot reveal a new design or its bonus.
            if (!ExplorationContacts.#surveyedDesigns.has(signal)) {
                const power = CombatPower.ofVillage({ buildings: layout }, []);
                ExplorationContacts.#surveyedDesigns.set(signal, {
                    power,
                    loot: villageLoot(state, { boardId: reading.boardId, villageSlot }, layout, power.full),
                    facilities: ExplorationContacts.#design(layout),
                });
            }
            const { power, loot, facilities } = ExplorationContacts.#surveyedDesigns.get(signal);
            const point = {
                id: signal.id, x, y, visible: Boolean(live), power, loot, facilities, style, cols, rows, layout,
                identity: signal.identity,
                approach: fresh ? closing?.get(signal.id) : undefined,
                fighting: fresh && signal.fighting === true,
                artilleryWarning: onlyRanged && power.roles.some(role => role.type === 'artillery'),
                risk: CombatPower.riskBand(own.current, power.full),
            };
            if (villageSlot == null) result.stronghold = point;
            else {
                point.rank = sites[villageSlot].rank;
                result.villages.push(point);
                if (point.approach && point.risk !== 'favored' && point.approach.to <= OPEN_WORLD.activeRadius * 2 &&
                    (!result.incoming || point.approach.to < result.incoming.approach.to))
                    result.incoming = point;
            }
        }
        return result;
    }
    battleTarget() {
        const state = this.#state;
        if (state?.expeditionDisplay) return state.battleTarget;
        if (!state?.openWorld || !rulesOf(state).localRadar || state.status !== 'playing') return null;
        const { chunks } = this.read();
        const order = state.order.type === 'attack' ? state.order : null;
        let target, best = Infinity;
        for (const v of state.villages) {
            if (!v.style || !FactionRelations.opponents(state.base, v.base) || v.base.hp <= 0 || !chunks.has(EcologyGrid.chunk(v.base.x, v.base.y))) continue;
            const alert = (state.world ?? state).combatAlerts?.['village:' + v.id];
            const engaged = alert?.factionId === state.base.factionId && alert.expiresMs > state.elapsedMs;
            const gap = ExplorationContacts.#distance(state.base, v.base);
            const selected = order && (order.targetId === v.id || ExplorationContacts.#distance(order, v.base) <= v.base.radius + 300);
            if (!selected && !engaged && gap > v.base.radius + state.base.radius + 500) continue;
            const score = selected ? 0 : engaged ? 1 : gap;
            if (score >= best) continue;
            best = score;
            const { x, y, hp, maxHp } = v.base;
            target = { id: v.id, x, y, hp, maxHp, style: v.style, name: v.name, identity: v.identity,
                boardId: v.boardId, stronghold: Boolean(v.stronghold) };
        }
        return target ?? null;
    }
    read() {
        const state = this.#state;
        if (state.expeditionDisplay) return state.exploration;
        if (!rulesOf(state).localRadar || !state.openWorld) {
            return { portals: getWorldPortals(state), stronghold: getRegionalStronghold(state) };
        }
        const boardId = getCampaignBoard(state);
        const radar = state.base.hp > 0 && state.buildings.find(b => b.type === 'radar' && b.progress >= 1);
        const reading = radar?.scan?.boardId === boardId ? radar.scan : null;
        const cached = this.#last;
        if (cached?.tick === state.tick && cached.revision === state.revision && cached.boardId === boardId && cached.reading === reading)
            return cached;

        const owner = state.id ?? 0;
        const chunks = CampaignNeighborhood.playerNeighborhood(state.base, state.units, owner);
        const visible = point => chunks.has(EcologyGrid.chunk(point.x, point.y));
        const known = point => visible(point) || (reading && RadarSurvey.contains(reading, point));
        const gate = getRegionalStronghold(state);
        const pad = getChargingPad(state);
        const definition = CampaignBoards.definition(state);
        const deposits = new Map();
        for (const point of reading?.deposits ?? []) deposits.set(ExplorationContacts.#keyOf(point), point);
        // Current sight supersedes a stock estimate from the last paid pulse.
        for (const node of state.nodes) {
            if (node.deposit == null || !visible(node)) continue;
            const { x, y, parts } = node;
            deposits.set(x + ':' + y, { x, y, parts });
        }
        const large = new Set(definition.deposits.filter(p => p.max >= STARTER_ROUTE.mineParts).map(ExplorationContacts.#keyOf));
        const threats = new Map();
        const threatKey = signal => signal.boss ? 'habitat:' + signal.habitat : ExplorationContacts.#keyOf(signal);
        // Giant habitats are map landmarks: always shown, radar or not, so the
        // hunt targets are findable. A live sighting below replaces the home
        // marker with the boss's actual position. generation > 0 with no entity
        // means the boss died and is waiting to respawn at the same home.
        const ecology = CampaignBoards.record(state, boardId)?.ecology;
        for (const site of definition.habitats ?? []) {
            const slot = ecology?.habitats?.[site.id];
            threats.set('habitat:' + site.id, {
                x: site.home.x, y: site.home.y, boss: true, giant: site.giant, habitat: site.id,
                ...(slot && slot.generation > 0 && slot.entityId == null && { dormant: true }),
            });
        }
        for (const signal of reading?.threats ?? []) {
            if (!visible(signal)) threats.set(threatKey(signal), signal);
        }
        for (const signal of RadarSurvey.signals(state, state.units, visible)) {
            threats.set(threatKey(signal), signal);
        }
        const power = CombatPower.ofVillage(state, state.units.filter(u => u.villageId === owner && u.hp > 0));
        const fresh = reading && (state.tick - reading.tick) * CONFIG.timing.simulationStepMs <
            CONFIG.buildings.radar.scanIntervalMs;
        const closing = fresh ? ExplorationContacts.#approaching(cached, reading) : undefined;
        const survey = this.#survey(reading, power, visible, closing, fresh);
        const design = battleReports.lastDesign(state);
        const result = {
            power, villages: survey.villages, closing, incoming: survey.incoming,
            lastVictory: design && {
                ...design, power: CombatPower.ofVillage({buildings: design.layout}, []),
                facilities: ExplorationContacts.#design(design.layout),
            },
            tick: state.tick, revision: state.revision, boardId, reading, chunks,
            deposits: Array.from(deposits, ([key, point]) => ({
                ...point, large: large.has(key), lowStock: point.parts < CONFIG.buildings.barracks.cost.parts,
            }))
                .filter(point => point.parts > 0),
            threats: Array.from(threats.values()),
            pads: pad && known(pad) ? [pad] : [],
            // The gate stronghold is the board objective landmark: always on the
            // map. Scouting only adds its design/power details via the survey.
            stronghold: gate ? { ...gate, ...survey.stronghold } : null,
            portals: getWorldPortals(state).filter(known),
        };
        const rivals = result.stronghold?.power ? [...result.villages, result.stronghold] : result.villages;
        const plan = new ExpeditionValuation({
            base: state.base, power, rivals, deposits: result.deposits, parts: state.resources.parts,
        });
        for (const point of result.deposits) point.value = plan.gather(point);
        for (const point of rivals) {
            const danger = plan.interception(point);
            point.value = plan.attack(point, danger);
            point.interception = fresh && danger >= 0.5;
        }
        survey.villages.sort((a, b) => b.value - a.value || a.id - b.id);
        this.#last = result;
        return result;
    }
}
