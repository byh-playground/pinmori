import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import './lib/game-imports.mjs';
const { FacilityCatalogView } = await import('../src/facility-catalog-view.js');
const { ChallengePanel } = await import('../src/challenge-ui.js');
const { FacilityRecipe, rectangleSizes } = await import('../src/rect-build.js');
const { ResourcePanel } = await import('../src/resource-panel.js');
const { LocalizedGameCopy } = await import('../src/localized-game-copy.js');
const { CONFIG, createGame, CORE_REPAIR_COST, MAX_VILLAGE_UNITS, engineActive, hasFacility } =
    await import('../src/sim.js');
const { MachineMount } = await import('../src/machine-slots.js');
const { DomValue, GameIcons } = await import('../src/game-dom.js');

const hash = createHash('sha256');
let records = 0;
function record(...a) {
    hash.update(JSON.stringify(a) + '\n');
    records++;
}
const settings = { language: 'ko' };
const copy = new LocalizedGameCopy(settings);
const tr = copy.tr.bind(copy),
    unitName = copy.unitName.bind(copy),
    socketLabel = copy.socketLabel.bind(copy);
let state = createGame({ seed: 271828 });
let localeAdapter = copy;
let runResource = (panel, view, ports) => panel.render(view, ports);
// Golden output recorded independently from the original pre-extraction main.js on a851026 (exact source of #262 + first two patches).
for (const language of ['ko', 'en']) {
    settings.language = language;
    for (const type of Object.keys(CONFIG.units)) {
        record('unit', type, localeAdapter.unitName(type), localeAdapter.squadBenefit({ type }));
    }
    for (const [type, def] of Object.entries(CONFIG.buildings)) {
        record(
            'facility',
            type,
            localeAdapter.nameFor(type, def),
            localeAdapter.descFor(type, def),
            localeAdapter.socketLabel(type),
            localeAdapter.blockLabel(type),
            localeAdapter.facilityEffect(type, true),
            localeAdapter.facilityEffect(type, false),
            localeAdapter.slotLabel(type),
        );
        if (def.weapon) record(localeAdapter.turretStatsText(def.weapon));
        if (def.unique)
            for (const paused of [false, true]) record(localeAdapter.utilityStatus({ type }, state, paused, () => 0));
    }
    CONFIG.boards.forEach((board) => record(localeAdapter.boardName(board)));
    for (const code of [
        'mount',
        'unique',
        'parts',
        'bounds',
        'occupied',
        'capacity',
        'connect',
        'target',
        'no-layout',
        'radar-lesson',
        'other',
    ])
        record(
            localeAdapter.buildCheckReason(
                { code, mounted: 'arm', chain: { type: 'radar' }, cost: { parts: 10000 }, reason: 'reason' },
                state,
            ),
        );
    for (const event of [
        { code: 'repair-cost' },
        { code: 'unique', buildingType: 'arm' },
        { type: 'move-recovery' },
        { code: 'move-route-blocked', turnRecoveryExhausted: true },
        { type: 'build', buildingType: 'radar', complete: true },
        { type: 'build', villageExpanded: true, level: 3, addedCells: 7 },
        { type: 'demolish', buildingType: 'arm', refund: { parts: 70 } },
        { type: 'repair' },
        { type: 'portal', board: 1 },
        { type: 'unlock', worldOpened: true },
        { type: 'unlock', regionCleared: true },
        { type: 'unlock' },
        { type: 'moveFacility' },
        { type: 'rebuild', protectionSeconds: 5 },
        { type: 'rebuild' },
        { type: 'warning', text: '일꾼이 없어 테스트' },
        { text: 'unchanged' },
    ])
        record(localeAdapter.eventEnglish(event));
    for (const type of Object.keys(CONFIG.buildings)) record(localeAdapter.battleSource(type));
    record(localeAdapter.gateReward({ loot: 150 }), localeAdapter.gateReward({ loot: 0 }));
}
function dom() {
    const items = new Map();
    function $(id) {
        if (!items.has(id)) {
            const attrs = new Map(),
                values = { textContent: '', hidden: false, open: false, innerHTML: '' };
            const el = new Proxy(
                {
                    ...values,
                    getAttribute(k) {
                        return attrs.get(k) ?? null;
                    },
                    setAttribute(k, v) {
                        attrs.set(k, String(v));
                        record('attr', id, k, String(v));
                    },
                    classList: {
                        toggle(k, v) {
                            record('toggle', id, k, v);
                        },
                        add(k) {
                            record('add', id, k);
                        },
                        remove(k) {
                            record('remove', id, k);
                        },
                    },
                },
                {
                    set(target, k, v) {
                        record('set', id, k, typeof v === 'function' ? 'callback' : v);
                        target[k] = v;
                        return true;
                    },
                    get(target, k) {
                        if (k === 'parentElement') return $(id + '-parent');
                        return target[k];
                    },
                },
            );
            items.set(id, el);
        }
        return items.get(id);
    }
    return { $, doc: { body: $('body') } };
}
const economy = {
    workersTotal: 5,
    partsInTransit: 25,
    powerPerSecond: 3.4,
    workingWorkers: 3,
    recentRates: { net: -0.15, generation: 3.2, turret: 1, engine: 0.2 },
    recentEnergyWindowMs: 1000,
    recentEnergySpentPerSecond: 3.6,
    demandPerSecond: 4,
    corePowerPerSecond: 1.1,
    generatorCount: 2,
    generatorPowerPerSecond: 1.8,
    padPowerPerSecond: 0.3,
    turretDemandPerSecond: 1.9,
    orbitDemandPerSecond: 0.5,
    engineDemandPerSecond: 0.6,
    turretCount: 2,
    turretCapacityPerSecond: 4.1,
};
const power = { current: 123.4, full: 145.5, roles: [{ type: 'melee', currentCount: 2, count: 4 }] };
for (const language of ['ko', 'en'])
    for (const paused of [false, true])
        for (const linked of [false, true]) {
            settings.language = language;
            const { $, doc } = dom(),
                panel = new ResourcePanel(doc, $);
            $('resource-power-diagnostics').open = true;
            state = { openWorld: true, resources: { energy: 13 }, energyCap: 20 };
            const ports = {
                state,
                power,
                paused,
                language,
                tr,
                unitName,
                socketLabel,
                latestEncounter: () => ({ endMs: 7 }),
                renderEncounter: (el, recent) => record('encounter', recent),
                refresh: () => {
                    record('refresh');
                    runResource(panel, { economy }, ports);
                },
                linked: () => linked,
                workerCapacity: CONFIG.buildings.core.workers.capacity,
                $,
            };
            for (const focus of [null, 'combat', 'parts', 'energy', 'energy']) {
                if (focus) panel.toggle(focus);
                runResource(panel, { economy }, ports);
                if (panel.focus === 'energy') $('resource-power-diagnostics').ontoggle?.();
            }
            state.resources.energy = 20;
            panel.toggle('energy');
            runResource(panel, { economy }, ports);
            panel.toggle('combat');
            runResource(panel, { economy }, { ...ports, power: null });
        }
// DOM mock retains row identity and parses only the actual catalogue's li attributes.
function catalogDom() {
    const { $, doc } = dom();
    let rows = [];
    const listTarget = $('pattern-list');
    listTarget.dataset = {};
    const list = new Proxy(listTarget, {
        get(target, key) {
            return key === 'children' ? rows : target[key];
        },
        set(target, key, value) {
            target[key] = value;
            if (key === 'innerHTML') {
                rows = [...value.matchAll(/<li data-pattern="([^"]+)" data-count="([^"]+)" data-info="([^"]+)"/g)].map(
                    (m, i) => {
                        const el = $('row' + i),
                            small = $('small' + i);
                        el.dataset = { pattern: m[1], count: m[2], info: m[3] };
                        el.querySelector = () => small;
                        el.removeAttribute = (k) => record('remove attr', m[1], k);
                        return el;
                    },
                );
            }
            return true;
        },
    });
    doc.querySelectorAll = () => [];
    doc.getElementById = (id) => (id === 'pattern-list' ? list : $(id));
    return { doc, $: doc.getElementById };
}
let runPattern = (catalog, state, ports) => catalog.renderPatterns(state, ports);
for (const language of ['ko', 'en']) {
    settings.language = language;
    const { doc, $ } = catalogDom();
    const catalog = new FacilityCatalogView(() => Promise.resolve({}), doc);
    const challengeUI = {
        name: (type) => 'challenge ' + type,
        condition: (type) => 'condition ' + type,
        meter: (type) => '2/5',
    };
    const ports = {
        tr,
        unitName,
        socketLabel,
        facilityEffect: (type) => copy.facilityEffect(type, true),
        slotLabel: (type) => copy.slotLabel(type),
        challengeUI,
        $,
    };
    const model = createGame({ seed: 271828 });
    catalog.localize(language);
    for (const tab of ['barracks', 'socket', 'machine']) {
        catalog.select(tab);
        record(
            'recipes',
            tab,
            rectangleSizes.map(([w, h]) => catalog.tabTypes(w, h)),
        );
        runPattern(catalog, model, ports);
        runPattern(catalog, model, ports);
        const unlocked = {
            ...model,
            stats: { ...model.stats, challenges: { unlocked: Object.keys(CONFIG.buildings), progress: {} } },
            buildings: [...model.buildings, { type: 'radar' }, { type: 'ram' }],
        };
        runPattern(catalog, unlocked, ports);
        catalog.highlightPatterns(['radar', 'ram', 'range']);
    }
}
const digest = hash.digest('hex');
assert.equal(records, 2118);
assert.equal(digest, '53d89b4737e5c3a8faa995ee261901804f3a3cc29d0a2465138a1f6c18dadba9');
console.log('Localized catalog and resource HUD trace', records, digest);
