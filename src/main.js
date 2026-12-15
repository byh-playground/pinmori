import {
    CONFIG,
    MAX_VILLAGE_UNITS,
    createGame,
    stepGame,
    applyCommand,
    getView,
    getBuildPreview,
    getRangedHousingStatus,
    getSalvageApproach,
    getExpansionCapacity,
    getVillageExpansion,
    getRegionalStronghold,
    getCircuitLane,
    getCircuitEffect,
    getRegionStrongholdName,
    getBuildingAtCell,
    getBuildingPosition,
    getFacilityUpgradeGroups,
    getFacilityUpgradePlan,
    getFacilityLevelValue,
    getDemolitionPreview,
    getTurretStatus,
    canResearch,
    getUnitProgress,
    getFusionGroups,
    getFusionPlan,
    getBattleReport,
    snapshotGame,
    restoreGame,
    OUTDATED_SAVE,
    isOutdatedCampaignSave,
    getWorldMap,
    getCampaignBoard,
    getWorldPortals,
    getPortalTravel,
    campaignVisible, campaignDiscovered,
} from '@game/sim';
import { OPEN_WORLD, chunkAt } from '@game/world-ecology';
import { updateCombatHUD } from './combat-hud.js';
import { hasBoardEcology, simulationChunks } from '@game/board-runtime';
import { hasSalvage, presentSalvage } from '@game/salvage';
import { connectMultiplayer } from './multiplayer-net.js';
import { pinmoriMultiplayer } from './multiplayer-controller.js';
import { createMultiplayerAvailability, createHttpMultiplayerProbe, createGuestProfile } from '@gamekit/transport';
import { villageHeading } from '@game/village-footprint';
import { BASIC_TYPES, RECIPES, TECH_FOR, PORTAL, WORLD_ROSTERS, WORLD_LINKS, TUNING_STEP } from '@game/content';
import { unitTrainingId, trainingDescription, chipChanceLabel, UNIT_LEVEL } from '@game/unit-growth';
import { GameRenderer } from '@game/renderer';
import { createMinimapSpace, minimapViewBox } from '@game/minimap-projection';
import { menuPictures } from '@game/art';
import { GUIDE_STEPS, advanceGuide, createGuide, hasRangedUnit } from '@game/guide';
import { createLoop } from '@gamekit/simloop';
import { ActionState, createDOMInput } from '@gamekit/input';
import { createSave, indexedDbAdapter, memoryAdapter, SaveError } from '@gamekit/save';
import { AudioPlayer } from '@gamekit/audio';
import { PresentationEventQueue } from '@gamekit/presentation-events';
import { createNavigation } from '@gamekit/navigation';
import { createTechTree } from '@gamekit/tech-tree';
import { researchTreeLayout } from './research-tree-layout.js';
import { createScenario } from '@gamekit/scenario';
import { FrameMetrics, copyDiagnostic, installDebugHost } from '@gamekit/debug-tools';

// Pinmori entry module. Game-specific rules and art are loaded from source modules.
// External SDK is pinned to BLOOM GameKit 0.67.57 / dist 25cbd14d03860cb0a84610b9347502e06904c1f6.
const SDK_VERSION = '0.67.57';
for (const element of document.querySelectorAll('[data-product-version]')) {
    element.textContent = 'v' + CONFIG.version;
}
for (const element of document.querySelectorAll('[data-version-note]')) {
    element.textContent = 'Pinmori ' + CONFIG.version + ' · BLOOM GameKit ' + SDK_VERSION;
}
const $ = (id) => document.getElementById(id);
function setText(element, value) {
    const text = String(value);
    if (element.textContent !== text) element.textContent = text;
}
function setAttribute(element, name, value) {
    const text = String(value);
    if (element.getAttribute(name) !== text) element.setAttribute(name, text);
}
const ICONS = {
    map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15"/>',
    chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4"/><path d="M10 10h4v4h-4z"/>',
    swarm: '<rect x="8" y="3" width="8" height="8" rx="2"/><path d="M10.5 6h.01M13.5 6h.01"/><rect x="2" y="13" width="8" height="8" rx="2"/><rect x="14" y="13" width="8" height="8" rx="2"/><path d="M4.5 16h.01M7.5 16h.01m9 0h.01m3 0h.01"/>',
    parts: '<path d="m12 2 3 2v3l3 2 3-1 1 4-3 2v3l-3 3-3-1-3 2-3-3v-3l-4-1 1-4 3-1 1-4 4-3Z"/><circle cx="12" cy="12" r="3"/>',
    energy: '<path d="m14 2-9 12h6l-1 8 9-13h-6l1-7Z"/>',
    sprout: '<path d="M12 21v-9M12 15C4 15 3 9 3 5c7 0 10 4 9 10ZM12 12c0-7 4-9 9-9 0 6-3 9-9 9Z"/>',
    sword: '<path d="m5 19 3-3M4 15l5 5M8 16l10-10 3-3-1 7L10 18M6 18l-3 3"/>',
    move: '<path d="m12 3 7 17-7-4-7 4L12 3Z"/><path d="M12 9v7"/>',
    return: '<path d="M5 10h10a6 6 0 0 1 0 12M5 10l5-5M5 10l5 5" transform="translate(0 -3)"/>',
    arrow: '<path d="M4 12h15m-5-5 5 5-5 5"/>',
    focus: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><circle cx="12" cy="12" r="4"/>',
    threat: '<path d="M10.4 4.3 2.9 18a1.8 1.8 0 0 0 1.6 2.7h15a1.8 1.8 0 0 0 1.6-2.7L13.6 4.3a1.8 1.8 0 0 0-3.2 0Z"/><path d="M12 9v4m0 3h.01"/>',
    research:
        '<path d="M9 3h6m-5 0v6l-6 10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2L14 9V3M7 15h10"/><path d="M10 18h.01m4-1h.01"/>',
    build: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 17.5h7m-3.5-3.5v7"/>',
    factory: '<path d="M3 21V9l6 4V9l6 4V5h4l2 16H3Z"/><path d="M7 17h1m4 0h1m4 0h1"/>',
    housing: '<path d="m3 10 9-7 9 7v11H3V10Z"/><path d="M9 21v-7h6v7M7 10h.01m10 0h.01"/>',
    repair: '<path d="M14 3a6 6 0 0 0-7 7l-4 4a3 3 0 1 0 4 4l4-4a6 6 0 0 0 7-7l-4 4-3-3 3-5Z"/>',
    rapid: '<path d="M3 20h18M7 16V8h3v8m4 0V8h3v8M8.5 5V3m7 2V3M5 16h14v4H5z"/>',
    capacitor: '<path d="M3 19h18M5 16h14v3H5zM7 16V8c0-4 10-4 10 0v8M7 8a5 2 0 0 0 10 0m-6 4h2"/>',
    coil: '<path d="M5 21h14M12 18V7m-4 9h8M7 12h10M8 8h8"/><circle cx="12" cy="4" r="2"/>',
    shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z"/><path d="m8 12 3 3 5-6"/>',
    pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
    play: '<path d="m8 4 13 8-13 8V4Z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    chevron: '<path d="m8 10 4 4 4-4"/>',
    settings:
        '<path d="m9 3-1 3-3 1v4l3 1 1 3h4l1-3 3-1V7l-3-1-1-3H9Z" transform="translate(1 3)"/><circle cx="12" cy="12" r="3"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9 8a3 3 0 1 1 5 3c-2 1-2 2-2 3m0 3h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
    pointer: '<path d="m5 3 3 18 4-7 7-3L5 3Z"/><path d="m13 15 4 5"/>',
    volume: '<path d="M3 9h4l5-5v16l-5-5H3V9Zm13-2a7 7 0 0 1 0 10m3-13a11 11 0 0 1 0 16"/>',
    mute: '<path d="M3 9h4l5-5v16l-5-5H3V9Zm13-1 6 8m0-8-6 8"/>',
    home: '<path d="m3 11 9-8 9 8M5 9v12h14V9M9 21v-7h6v7"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
    flag: '<path d="M5 22V3c5-4 9 4 14 0v12c-5 4-9-4-14 0"/>',
    lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4m-4 5v2"/>',
};
function icon(name) {
    return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.chip}</svg>`;
}
function hydrateIcons(root = document) {
    root.querySelectorAll('[data-icon]').forEach((el) => {
        el.innerHTML = icon(el.dataset.icon);
    });
}
function setIcon(id, name) {
    $(id).innerHTML = icon(name);
}
const EN = {
    multiplayer: 'Multiplayer',
    battlefield: 'Circuit board battlefield',
    battleSize: 'Change battle size',
    controlsHelp: 'How to play',
    populationSummary: 'Living units / maximum capacity',
    coreRepair: 'Repair core',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    focusVillage: 'Find village',
    focusVillageShortcut: 'Find village (F)',
    closeMap: 'Close map',
    worldMinimap: 'World minimap',
    dismissGuide: 'Dismiss guide',
    gameSpeed: 'Game speed',
    closeResources: 'Close resource details',
    villageGrowth: 'Village growth',
    closeGrowth: 'Close growth panel',
    backToBattlefield: 'Return to battlefield',
    closeSettings: 'Close settings',
    closeHelp: 'Close help',
    heroDescription: 'Grow a walking chip village and fuse units.',
    continue: 'Continue expedition',
    newGame: 'New expedition',
    installApp: 'Install app',
    homeHint: 'Desktop · mouse & keyboard / Mobile · touch',
    population: 'Units',
    parts: 'Parts',
    energy: 'Power',
    villageCore: 'Village core',
    worldMap: 'Circuit map',
    mapHint: 'Tap to look around',
    move: 'Move',
    attack: 'Advance',
    recall: 'Rally',
    growth: 'Grow',
    paused: 'A little breather',
    resume: 'Keep exploring',
    mapToggle: 'Map',
    army: 'Units',
    build: 'Facilities',
    research: 'Research',
    exploration: 'Explore',
    showVillage: 'Find village',
    settings: 'Settings',
    music: 'Music',
    sound: 'Sound effects',
    allSound: 'All sound',
    language: 'Language',
    reducedMotion: 'Reduce screen motion',
    firstGuide: 'First expedition guide',
    saveProgress: 'Expedition',
    saveNow: 'Save now',
    export: 'Export progress',
    import: 'Import progress',
    backMenu: 'Back to main menu',
    performanceTitle: 'Stutter diagnostics',
    performanceHint:
        'Keeps a small, fixed record of recent frames and slow moments. Copy it after a stutter.',
    performanceCopy: 'Copy diagnostic report',
    guideTitle: 'Small steps. Big adventures.',
    gotIt: 'Got it. Let’s go!',
    cancel: 'Cancel',
    confirm: 'Confirm',
};
const originalText = new Map();
const translatedAttributes = [
    { selector: '[data-aria-key]', key: 'ariaKey', name: 'aria-label', original: new WeakMap() },
    { selector: '[data-title-key]', key: 'titleKey', name: 'title', original: new WeakMap() },
];
let settings = {
    volume: 45,
    musicVolume: 30,
    muted: false,
    language: 'ko',
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    guideOff: false,
};
const englishNames = {
    worker: 'Worker',
    melee: 'Melee',
    ranged: 'Ranged',
    shield: 'Shield unit',
    artillery: 'Artillery',
    piercer: 'Piercer',
    charger: 'Charger',
    electric: 'Shock unit',
    bomber: 'Bomber',
    repairUnit: 'Repair unit',
    core: 'Village core',
    generator: 'Capacitor station',
    factory: 'Production socket',
    housing: 'Memory homes',
    lab: 'Transistor lab',
    repair: 'Repair hub',
    rapidTurret: 'Diode gun',
    capacitorTurret: 'Capacitor cannon',
    coilTurret: 'Induction tower',
    rangedTech: 'Pulse fire',
    shields: 'Frontline shields',
    overclock: 'Combat overclock',
    durability: 'Light alloy',
    reinforcedArmor: 'Composite armor',
    focusedFire: 'Focused fire',
    expansion: 'Capacity',
    industry: 'Parallel production',
    logistics: 'High-speed bus',
    supportWeapons: 'Support weapons',
    megacity: 'High-density IC',
    attackTuning: 'Attack tuning',
    hullTuning: 'Hull tuning',
    gridTuning: 'Grid tuning',
    serviceTuning: 'Service tuning',
};
const englishDescriptions = {
    worker: 'Brings parts back to your village.',
    melee: 'Closes in to hold the frontline.',
    ranged: 'Supports the frontline with ranged pulses.',
    shield: 'Absorbs heavy hits on the frontline.',
    artillery: 'Lobs a shell that pushes units away from the marked impact.',
    piercer: 'Takes aim and fires through a line of enemies.',
    charger: 'Charges into contact and pushes back the enemy frontline.',
    bomber: 'Lights its fuse next to enemies and explodes. The blast pushes both sides.',
    electric: 'Chains a shock between nearby enemies.',
    repairUnit: 'Uses power to repair damaged allies and the core.',
    factory: '+1 simultaneous production slot',
    housing: `+25 population capacity (max ${MAX_VILLAGE_UNITS})`,
    lab: 'Unlock new units and combat technology.',
    repair: 'Uses power to repair the core and a limited number of nearby units.',
    rapidTurret: 'Rapid single-target fire',
    capacitorTurret: 'Long-range splash damage',
    coilTurret: 'Chain lightning slows enemies',
    supportWeapons: 'Unlock the capacitor cannon and induction tower.',
    expansion: '100 base population · +1,000 core HP',
    industry: 'Production time reduced by 50%.',
    logistics: '+50% worker speed · double carrying capacity',
    megacity: `${MAX_VILLAGE_UNITS} base population · +2,000 core HP`,
    shields: 'Unlock the shield unit recipe.',
    rangedTech: 'Unlock Ranged production to support the frontline from a distance.',
    attackTuning: `Base damage +${Math.round(TUNING_STEP * 100)}%.`,
    hullTuning: `Base durability +${Math.round(TUNING_STEP * 100)}%.`,
    gridTuning: `Power generation +${Math.round(TUNING_STEP * 100)}%.`,
    serviceTuning: `Carrying and repair capacity +${Math.round(TUNING_STEP * 100)}%.`,
};
const tr = (ko, en) => (settings.language === 'en' ? en : ko);
function unitName(type) {
    const names = { melee: '근거리' };
    return tr(
        names[type] ?? CONFIG.units[type].name,
        englishNames[type === 'repair' ? 'repairUnit' : type],
    );
}
function nameFor(id, def, tech = false) {
    return settings.language === 'en'
        ? englishNames[tech && id === 'ranged' ? 'rangedTech' : id] || def.name
        : def.name;
}
function descFor(id, def, tech = false) {
    if (settings.language !== 'en') return def.description;
    if (id === 'generator')
        return `+${def.levels[0].powerPerSecond} power/s · +${def.storageCapacity} storage`;
    if (tech && def.combatBonus) {
        const { hp, damage } = def.combatBonus;
        return hp
            ? `All fighters: +${Math.round(hp * 100)}% base max HP. Current HP percentage stays the same.`
            : `All fighters: +${Math.round(damage * 100)}% base damage.`;
    }
    return englishDescriptions[tech && id === 'ranged' ? 'rangedTech' : id] || def.description;
}
function translate() {
    document.documentElement.lang = settings.language;
    document.querySelectorAll('[data-t]').forEach((el) => {
        if (!originalText.has(el)) originalText.set(el, el.innerHTML);
        el.innerHTML =
            settings.language === 'en'
                ? EN[el.dataset.t] || originalText.get(el)
                : originalText.get(el);
    });
    for (const { selector, key, name, original } of translatedAttributes) {
        for (const element of document.querySelectorAll(selector)) {
            if (!original.has(element)) original.set(element, element.getAttribute(name));
            setAttribute(element, name, tr(original.get(element), EN[element.dataset[key]]));
        }
    }
    $('lang-ko').classList.toggle('active', settings.language === 'ko');
    $('lang-en').classList.toggle('active', settings.language === 'en');
    syncSaveNotice();
    renderMultiplayerEntry();
    syncSettings();
    setMapOpen(document.body.classList.contains('map-open'));
    syncMissionToggle();
    $('demo-badge').textContent = tr('전투 체험 · 저장 안 함', 'Battle demo · not saved');
    $('parts-info').setAttribute('aria-label', tr('부품 획득 경로 보기', 'Show parts sources'));
    $('energy-info').setAttribute('aria-label', tr('전류 수급 보기', 'Show power balance'));
    setAttribute($('cmd-attack'), 'aria-label', tr('진격', 'Advance'));
    setAttribute(
        $('cmd-attack'),
        'title',
        tr('전투 유닛을 먼저 보냅니다 (1)', 'Send combat units ahead (1)'),
    );
    setAttribute($('cmd-move'), 'aria-label', tr('마을 이동', 'Move village'));
    setAttribute($('cmd-move'), 'title', tr('마을 직접 이동 (2)', 'Move village directly (2)'));
    setAttribute($('cmd-recall'), 'aria-label', tr('집결', 'Rally'));
    setAttribute($('sheet-recall'), 'aria-label', tr('집결', 'Rally'));
    setAttribute($('sheet-recall'), 'title', tr('집결', 'Rally'));
    setAttribute(
        $('cmd-recall'),
        'title',
        tr('유닛을 마을로 불러옵니다 (3)', 'Recall units to the village (3)'),
    );
    buildArmyUI();
    buildConstructionUI();
    rebuildTree();
    updateHelp();
    updateHUD();
    updatePause();
}
function toast(text, warning = false, highlight = false) {
    if (!text) return;
    const wrap = $('toasts');
    if ([...wrap.children].some((el) => el.textContent === text)) return;
    const el = document.createElement('div');
    el.className = `toast${warning ? ' warning' : highlight ? ' milestone' : ''}`;
    el.textContent = text;
    wrap.append(el);
    while (wrap.children.length > 3) wrap.firstChild.remove();
    setTimeout(
        () => {
            el.classList.add('leaving');
            setTimeout(() => el.remove(), 300);
        },
        warning || highlight ? 4800 : 3000,
    );
}
function fail(error) {
    console.error(error);
    $('boot').hidden = true;
    $('fatal').hidden = false;
    $('fatal-message').textContent = String(error?.message).startsWith('WebGL 2 required')
        ? tr(
              '이 브라우저에서는 WebGL 2 화면을 열 수 없어요. 그래픽 가속을 사용할 수 있는 최신 Chrome 또는 Edge에서 이 HTML을 열어주세요.',
              'WebGL 2 is not available in this browser. Open this HTML in a recent Chrome or Edge with graphics acceleration available.',
          )
        : tr(
              '게임 실행 중 문제가 생겼어요. 페이지를 새로고침해 주세요. 기존 저장은 유지됩니다. 오류: ',
              'An error occurred while running the game. Reload the page to try again. Existing saves are preserved. Error: ',
          ) + (error?.message || String(error));
    loop?.stop();
    void audio.dispose();
}
const query = new URLSearchParams(location.search);
const debugMode = query.get('debug') === '1';
const memoryOnly = debugMode || query.get('save') === 'memory';
const diagnosticsEnabled = debugMode || query.get('diagnostics') === '1';
// Numeric, fixed-capacity SDK rings. Formatting and copying happen only on request.
const renderCounters = ['drawCalls', 'vertices', 'uploadedBytes', 'textureUploads', 'vectorSubmissions', 'visibleUnits'];
const frameMetrics = new FrameMetrics({
    capacity: 360,
    stages: [
        'input', 'simulation', 'capture', 'draw', 'labels', 'hud', 'minimap', 'minimapPose',
        'simWake', 'simTimers', 'simEconomy', 'simSpatial', 'simAI', 'simMovement', 'simCombat', 'simCleanup',
    ],
    counters: ['ticks', 'renderedFrames', ...renderCounters, 'sceneStarts', 'manualSave', 'droppedMs'],
});
const simulationProfile = {
    now: () => performance.now(),
    stage: (name, ms) => frameMetrics.stage(name, ms),
};
let resetPerformanceWindow = false;
let manualSaveRequests = 0;
let manualSaveCommits = 0;

function requestGameFrame(callback) {
    return requestAnimationFrame((timestamp) => {
        if (resetPerformanceWindow) {
            frameMetrics.clear();
            resetPerformanceWindow = false;
        }
        frameMetrics.beginFrame(timestamp);
        try {
            callback(timestamp);
        } finally {
            frameMetrics.endFrame();
        }
    });
}

function performanceReport() {
    const timing = frameMetrics.snapshot({ limit: frameMetrics.capacity });
    const completed = timing.frames.filter((frame) => frame.intervalMs > 0);
    const total = (name) => completed.reduce((sum, frame) => sum + (frame.counts[name] ?? 0), 0);
    const ticks = total('ticks');
    const renderedFrames = total('renderedFrames');
    const rate = (count) => timing.windowMs > 0 ? count * 1000 / timing.windowMs : null;
    const simulationMs = completed.reduce((sum, frame) => sum + frame.stagesMs.simulation, 0);
    const percentile99 = (values) => {
        if (!values.length) return null;
        values.sort((a, b) => a - b);
        return Math.round(values[Math.ceil(values.length * 0.99) - 1] * 10) / 10;
    };
    const boards = state?.openWorld?.boards?.flatMap((record, boardId) => record ? [{
        boardId,
        activeUnits: record.units.length,
        sleepingUnits: Object.values(record.ecology.sleeping).reduce((sum, units) => sum + units.length, 0) +
            record.ecology.dormantVillages.reduce((sum, entry) => sum + entry.units.length, 0),
        villages: record.villages.length,
        sleepingVillages: record.ecology.dormantVillages.length,
        projectiles: record.projectiles.length,
        sleepingProjectiles: record.ecology.dormantProjectiles.length,
        activeChunks: boardId === state.openWorld.currentBoardId ? simulationChunks(state).size : 0,
    }] : []) ?? [];
    const renderingFrames = completed.filter((frame) => frame.counts.renderedFrames > 0);
    const renderStats = Object.fromEntries(renderCounters.map((name) => {
        const available = Number.isFinite(renderer?.stats?.[name]);
        if (!available || !renderingFrames.length) return [name, null];
        const values = renderingFrames.map((frame) => frame.counts[name] ?? 0);
        return [name, {
            mean: values.reduce((sum, value) => sum + value, 0) / values.length,
            max: Math.max(...values),
        }];
    }));
    timing.frames = [];
    return {
        game: 'Pinmori',
        version: CONFIG.version,
        sdk: SDK_VERSION,
        screen: activeScreen,
        mode: state?.mode,
        tick: state?.tick,
        entities: state?.units.length,
        campaignBoard: state?.openWorld ? getCampaignBoard(state) : null,
        boards,
        speed,
        paused: scenePaused(),
        rates: {
            rafFPS: timing.fps,
            renderedFPS: rate(renderedFrames),
            TPS: rate(ticks),
            ticks,
            renderedFrames,
            simulationMsPerTick: ticks > 0 ? simulationMs / ticks : null,
            frameIntervalP99Ms: percentile99(completed.map((frame) => frame.intervalMs)),
            drawCpuP99Ms: percentile99(renderingFrames.map((frame) => frame.stagesMs.draw)),
        },
        viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
        drawCountersAvailable: Number.isFinite(renderer?.stats?.drawCalls),
        rendering: {
            renderedFrameSamples: renderingFrames.length,
            counters: renderStats,
            latest: renderer?.stats ?? null,
        },
        graphicsRecovery: renderer?.graphicsRecovery() ?? null,
        multiplayerNetwork: multiplayer?.diagnostics() ?? lastMultiplayerNetwork,
        presentationBuffer: renderer?.presentation.pacing ?? null,
        headroomFeedback: renderer?.presentation.headroomFeedback ?? null,
        storage: { policy: 'manual-only', manualSaveRequests, manualSaveCommits },
        timing,
        meaning:
            'FPS/TPS use completed RAF intervals only. renderedFPS counts successful draw submissions, not GPU completion. sim* stages are inside simulation (not additive with it) and local campaign only. simulation includes gameplay events and demo restart. DOM event callbacks and ResizeObserver work are outside measured stages. No heap-leak verdict.',
    };
}

async function copyPerformanceReport() {
    const text = JSON.stringify(performanceReport(), null, 2);
    const textarea = $('performance-report');
    textarea.value = text;
    const result = await copyDiagnostic(text, {
        clipboard: navigator.clipboard,
        textarea: {
            set value(value) {
                textarea.value = value;
            },
            focus() {
                textarea.hidden = false;
                textarea.focus();
            },
            select() {
                textarea.select();
            },
        },
    });
    $('performance-status').textContent = result.copied
        ? tr(
              '진단 내용을 복사했어요. 채팅에 붙여넣어 주세요.',
              'Report copied. Paste it into the chat.',
          )
        : tr(
              '아래 진단 내용이 선택됐어요. 길게 눌러 복사해 주세요.',
              'Report selected below. Copy the selected text.',
          );
}
let state,
    campaign = null,
    savedCampaign = null,
    renderer,
    loop,
    tree,
    preview;
let multiplayer = null;
const multiplayerMode = () => state?.mode === 'multiplayer';
const expeditionMode = () => state?.mode === 'campaign' || multiplayerMode();
const usesBoardMinimap = () => Boolean(state?.openWorld);
const minimapBoardId = () => expeditionMode() ? getCampaignBoard(state) : state.unlockedBoard;
const displayedWorld = () => renderer?.displaySource === state ? renderer.displayState : null;
const sees = point => state?.openWorld ? campaignVisible(state,point) :
    state?.mode !== 'campaign' || getCampaignBoard(state, point.x) === getCampaignBoard(state);
const DEFAULT_COMMAND = 'attack';
let activeScreen = 'main',
    priorRoute = { screen: 'main' },
    selectedCommand = DEFAULT_COMMAND,
    selectedBuilding = 'generator',
    inspectedBuildingId = null,
    follow = true;
let previewSize = 100;
let paused = false,
    modalOpen = false,
    speed = 1,
    hoverWorld = null,
    hoveredCell = null,
    resultShown = false;
const facilityUpgrade = { level: null, group: null, individual: null };
let armyMode = 'production', selectedMerge = null;
const fusionUI = { rank: null, plan: null, locked: false };
const rankLabel = (rank) => 'Lv.' + rank;
let resourceFocus = null,
    facilityMode = null,
    guidedBuildComplete = null,
    selectedBuildCell = null,
    buildReturnView = null,
    frameLayout = 0;
const facilityPlanning = () => facilityMode === 'place' || facilityMode === 'manage';
const upgradingFacilities = () => facilityMode === 'upgrade';
const placingFacility = () => facilityMode === 'place' && !guidedBuildComplete;
const growthRoutes = ['army', 'build', 'tech', 'expedition'];
const fieldRoutes = ['play', 'showcase', ...growthRoutes];
const managementCommands = new Set([
    'build',
    'demolish',
    'upgrade-facilities',
    'expand-village',
    'research',
    'ratios',
    'repair',
    'production',
    'budget',
    'merge',
]);
const worldLabels = { elements: new Map(), frame: 0 };
const minimap = {
    visible: false,
    board: null,
    language: null,
    resources: null,
    knownResources: new WeakMap(),
    enemyGroup: null,
    village: null,
    camera: null,
    space: null,
    source: null,
    selectedTo: null,
    portalKey: null,
    pointer: null,
};
const research = { owner: null, language: null, view: null };
const HUD_INTERVAL_MS = CONFIG.timing.hudIntervalMs;
const SVG_NS = 'http://www.w3.org/2000/svg';
let saveIssue = null;
// 이어 할 수 없는 이전 형식의 원정이 남아 있다. 새 원정을 저장하면 덮어쓴다.
let outdatedSave = false;
let savedAt = null;
let lastHUDMs = 0,
    lastFrame = 0,
    armyKey = '',
    resourceDetailsKey = null;
const pending = [];
const techIds = Object.keys(CONFIG.techs);
const placeable = (type) =>
    type !== 'core' && Object.hasOwn(CONFIG.buildings, type) && !CONFIG.buildings[type].enemyOnly;
const BUILD_ICONS = {
    core: 'chip',
    generator: 'energy',
    factory: 'factory',
    housing: 'housing',
    lab: 'research',
    repair: 'repair',
    rapidTurret: 'rapid',
    capacitorTurret: 'capacitor',
    coilTurret: 'coil',
};
const TECH_ICONS = {
    ranged: 'sword',
    shields: 'shield',
    overclock: 'energy',
    durability: 'shield',
    reinforcedArmor: 'repair',
    focusedFire: 'focus',
    expansion: 'chip',
    industry: 'factory',
    logistics: 'move',
    supportWeapons: 'coil',
    megacity: 'build',
    artillery: 'capacitor',
    piercer: 'rapid',
    charger: 'move',
    electric: 'energy',
    repair: 'repair',
    bomber: 'focus',
    attackTuning: 'sword',
    hullTuning: 'shield',
    gridTuning: 'energy',
    serviceTuning: 'repair',
};
const TECH_SHORT_NAMES = {
    ko: {
        supportWeapons: '지원 화기',
        shields: '방패병',
        overclock: '오버클록',
        durability: '경량 합금',
        reinforcedArmor: '복합 장갑',
        focusedFire: '집중 사격',
        industry: '병렬 생산',
        logistics: '연결 버스',
        megacity: '고밀도',
        artillery: '곡사포병',
        piercer: '관통포병',
        charger: '돌파병',
        electric: '전격병',
        repair: '수리병',
        bomber: '자폭병',
        attackTuning: '신호 증폭',
        hullTuning: '적층 장갑',
        gridTuning: '전력 최적화',
        serviceTuning: '정밀 공구',
    },
    en: {
        supportWeapons: 'Turrets',
        shields: 'Shields',
        overclock: 'Boost',
        durability: 'Alloy',
        reinforcedArmor: 'Armor',
        focusedFire: 'Focus',
        industry: 'Parallel',
        logistics: 'Haul',
        megacity: 'Density',
        artillery: 'Mortar',
        piercer: 'Pierce',
        charger: 'Charge',
        electric: 'Shock',
        repair: 'Repair',
        bomber: 'Bomb',
        attackTuning: 'Attack',
        hullTuning: 'Hull',
        gridTuning: 'Power',
        serviceTuning: 'Tools',
    },
};
function validateRecord(record) {
    if (!record || typeof record !== 'object') throw new Error('Invalid save record');
    if (record.savedAt != null && (!Number.isFinite(record.savedAt) || record.savedAt < 0))
        throw new Error('Invalid save timestamp');
    // 이전 형식의 원정은 읽지 않고 새 원정을 안내한다. 설정은 그대로 쓴다.
    if (record.campaign !== null && !isOutdatedCampaignSave(record.campaign)) {
        const restored = restoreGame(record.campaign);
        if (restored.mode !== 'campaign') throw new Error('Campaign data only');
    }
    if (
        !record.settings ||
        !['ko', 'en'].includes(record.settings.language) ||
        !Number.isFinite(record.settings.volume) ||
        record.settings.volume < 0 ||
        record.settings.volume > 100 ||
        (record.settings.musicVolume !== undefined &&
            (!Number.isFinite(record.settings.musicVolume) ||
                record.settings.musicVolume < 0 ||
                record.settings.musicVolume > 100)) ||
        typeof record.settings.muted !== 'boolean'
    )
        throw new Error('Invalid settings');
}
const SAVE_SCHEMA = 1;
const defaultSave = () => ({ campaign: null, settings: { ...settings } });
const playerStore = memoryOnly
    ? memoryAdapter()
    : indexedDbAdapter({ database: 'pin-village-01', store: 'records' });
let savedRecordPresent;
const storage = createSave({
    adapter: {
        ...playerStore,
        async transact(key, operation) {
            let persisted;
            const record = await playerStore.transact(key, (stored) => {
                const present = stored !== undefined;
                if (savedRecordPresent !== undefined && savedRecordPresent !== present)
                    throw new SaveError('conflict', 'saved record changed elsewhere');
                // A fresh read uses a virtual record. The first explicit update writes it atomically.
                const current = present
                    ? stored
                    : { ...defaultSave(), schema: SAVE_SCHEMA, revision: 0 };
                const transaction = operation(current);
                persisted = present || transaction.write;
                return transaction;
            });
            savedRecordPresent = persisted;
            return record;
        },
    },
    key: 'player',
    version: SAVE_SCHEMA,
    create: defaultSave,
    validate: validateRecord,
});
function syncSaveNotice() {
    let message = '';
    if (saveIssue === 'conflict')
        message = tr(
            '다른 탭에서 기록이 바뀌었어요. 새로고침해 최신 기록을 불러오세요.',
            'Progress changed in another tab. Reload to use the latest save.',
        );
    else if (saveIssue === 'unreadable')
        message = tr(
            '기존 기록을 읽을 수 없어 보존해 두었어요. 현재 원정은 설정에서 내보낼 수 있습니다.',
            'Your unreadable save was preserved. You can export your current expedition in Settings.',
        );
    else if (saveIssue)
        message = tr(
            '저장할 수 없어요. 설정에서 원정 기록을 내보낼 수 있습니다.',
            'Saving is unavailable. You can export your expedition in Settings.',
        );
    else if (outdatedSave)
        message = tr(OUTDATED_SAVE, 'Saves from an earlier version cannot be continued. Start a new expedition.');
    $('save-notice').hidden = !message;
    $('save-notice').textContent = message;
    $('storage-note').textContent =
        message ||
        (savedAt
            ? tr(
                  `마지막 저장 ${new Date(savedAt).toLocaleString('ko-KR')}`,
                  `Last saved ${new Date(savedAt).toLocaleString('en-US')}`,
              )
            : tr(
                  '지금 저장을 누르면 원정 기록과 설정을 이 브라우저에 보관합니다.',
                  'Select Save now to keep your expedition and settings in this browser.',
              ));
    return message;
}
function saveError(error) {
    saveIssue = error?.code || error?.kind || 'storage';
    const message = syncSaveNotice();
    if (window.__pinVillageReady) toast(message, true);
}
async function saveGame() {
    if (saveIssue) {
        toast(syncSaveNotice(), true);
        return;
    }
    const button = $('save-button');
    if (button.disabled) return;
    button.disabled = true;
    manualSaveRequests++;
    frameMetrics.count('manualSave');
    try {
        const snapshot = campaign ? snapshotGame(campaign) : null;
        const currentSettings = { ...settings };
        await storage.update((draft) => {
            if (snapshot) {
                draft.campaign = snapshot;
                draft.savedAt = Date.now();
            }
            draft.settings = currentSettings;
        });
        savedCampaign = isOutdatedCampaignSave(storage.data.campaign) ? null : storage.data.campaign;
        savedAt = savedCampaign ? storage.data.savedAt : null;
        if (snapshot) outdatedSave = false;
        syncSaveNotice();
        manualSaveCommits++;
        toast(
            snapshot
                ? tr('원정 기록을 저장했어요.', 'Expedition saved.')
                : tr('설정을 저장했어요.', 'Settings saved.'),
        );
    } catch (error) {
        saveError(error);
    } finally {
        button.disabled = false;
    }
}
const soundCategories = {
    ui: { volume: 0.8, max: 2, gapMs: 70, priority: 3 },
    combat: { volume: 0.65, max: 5, gapMs: 85, priority: 1 },
    reward: { volume: 0.8, max: 3, gapMs: 160, priority: 2 },
    movement: { volume: 0.56, max: 1, gapMs: 200, priority: 1 },
};
// Original procedural oscillators, percussion and score. No third-party audio or recorded samples.
const audio = new AudioPlayer({
    volume: 1,
    maxVoices: 10,
    headroom: 0.18,
    categories: {
        ...soundCategories,
        music: { volume: 0.3, max: 1, gapMs: 0, priority: 0 },
    },
    beds: {
        score: { category: 'music', layers: [{ kind: 'buffer', bufferId: 'score', gain: 0.85 }] },
    },
    sounds: {
        click: {
            category: 'ui',
            layers: [{ kind: 'tone', type: 'sine', hz: 620, end: 480, ms: 70, gain: 0.4 }],
        },
        command: {
            category: 'ui',
            layers: [{ kind: 'tone', type: 'triangle', hz: 440, end: 660, ms: 90, gain: 0.3 }],
        },
        hit: {
            category: 'combat',
            layers: [
                { kind: 'noise', hz: 1800, ms: 40, gain: 0.22 },
                { kind: 'tone', type: 'triangle', hz: 150, end: 60, ms: 70, gain: 0.4 },
            ],
        },
        shoot: {
            category: 'combat',
            layers: [{ kind: 'tone', type: 'sine', hz: 780, end: 180, ms: 95, gain: 0.2 }],
        },
        kill: {
            category: 'combat',
            layers: [
                { kind: 'noise', hz: 1100, ms: 90, gain: 0.28 },
                { kind: 'tone', type: 'triangle', hz: 200, end: 45, ms: 130, gain: 0.3 },
            ],
        },
        deposit: {
            category: 'reward',
            layers: [
                { kind: 'tone', type: 'sine', hz: 740, end: 740, ms: 85, gain: 0.2 },
                { kind: 'tone', type: 'sine', hz: 980, end: 980, ms: 130, gain: 0.18, delay: 65 },
            ],
        },
        produce: {
            category: 'reward',
            layers: [
                { kind: 'tone', type: 'triangle', hz: 440, end: 520, ms: 80, gain: 0.22 },
                { kind: 'tone', type: 'sine', hz: 660, end: 740, ms: 140, gain: 0.18, delay: 70 },
            ],
        },
        research: {
            category: 'reward',
            priority: 4,
            layers: [
                { kind: 'tone', type: 'sine', hz: 440, end: 440, ms: 120, gain: 0.3 },
                { kind: 'tone', type: 'sine', hz: 550, end: 550, ms: 140, gain: 0.3, delay: 100 },
                { kind: 'tone', type: 'sine', hz: 880, end: 880, ms: 320, gain: 0.25, delay: 210 },
            ],
        },
        merge: {
            category: 'reward',
            priority: 4,
            layers: [
                { kind: 'tone', type: 'triangle', hz: 220, end: 460, ms: 150, gain: 0.25 },
                { kind: 'tone', type: 'sine', hz: 920, end: 880, ms: 125, gain: 0.25, delay: 100 },
            ],
        },
        unlock: {
            category: 'reward',
            priority: 5,
            layers: [
                { kind: 'tone', type: 'triangle', hz: 392, end: 392, ms: 130, gain: 0.28 },
                {
                    kind: 'tone',
                    type: 'triangle',
                    hz: 523,
                    end: 523,
                    ms: 160,
                    gain: 0.24,
                    delay: 95,
                },
                { kind: 'tone', type: 'sine', hz: 784, end: 784, ms: 240, gain: 0.23, delay: 190 },
            ],
        },
        step: {
            category: 'movement',
            layers: [
                { kind: 'noise', hz: 1650, ms: 32, gain: 0.18 },
                { kind: 'tone', type: 'triangle', hz: 215, end: 120, ms: 45, gain: 0.24 },
            ],
        },
        arc: {
            category: 'combat',
            layers: [
                { kind: 'noise', hz: 3100, ms: 85, gain: 0.22 },
                { kind: 'tone', type: 'square', hz: 610, end: 190, ms: 95, gain: 0.08 },
            ],
        },
        warning: {
            category: 'ui',
            layers: [{ kind: 'tone', type: 'triangle', hz: 330, end: 280, ms: 170, gain: 0.3 }],
        },
    },
});
const music = { ready: false, bed: null };
function makeScore(context) {
    const sampleRate = 16000;
    const beat = 0.49;
    const frequency = (note) => 440 * 2 ** ((note - 69) / 12);
    const buffer = context.createBuffer(1, Math.round(16 * beat * sampleRate), sampleRate);
    const samples = buffer.getChannelData(0);
    const melody = [72, 76, 79, 76, 74, 77, 81, 77, 72, 74, 76, 79, 77, 76, 74, 71];
    const bass = [48, 50, 45, 43];
    const add = (startBeat, length, hz, gain, slide = 0) => {
        const start = Math.round(startBeat * beat * sampleRate);
        for (let i = 0; i < length * sampleRate && start + i < samples.length; i++) {
            const t = i / sampleRate;
            const envelope = Math.min(t / 0.012, 1) * (1 - t / length) ** 2;
            const phase = 2 * Math.PI * (hz * t + slide * t * t);
            samples[start + i] += (Math.sin(phase) + 0.18 * Math.sin(phase * 2)) * envelope * gain;
        }
    };
    for (const [i, note] of melody.entries()) {
        add(i, 0.31, frequency(note), 0.23);
        add(i + 0.5, 0.16, frequency(note + 12), 0.085);
        if (i % 2 === 0) {
            add(i, 0.39, frequency(bass[Math.floor(i / 4)]), 0.18);
            add(i, 0.13, 136, 0.16, -470);
        } else add(i, 0.07, 560, 0.09, -920);
    }
    return buffer;
}
function syncMusic() {
    if (activeScreen === 'main' || !state || state.status !== 'playing' || paused || modalOpen) {
        music.bed?.stop(0);
        music.bed = null;
        return;
    }
    const context = audio.context;
    if (
        music.bed ||
        debugMode ||
        document.hidden ||
        settings.muted ||
        !settings.musicVolume ||
        context?.state !== 'running'
    )
        return;
    if (!music.ready) {
        audio.setBuffer('score', makeScore(context));
        music.ready = true;
    }
    music.bed = audio.startBed('score', { fadeMs: 250 });
}
const navigation = createNavigation({
    normalize: ({ screen, item, query }) => {
        if (!['main', 'play', 'showcase', ...growthRoutes, 'settings', 'help'].includes(screen))
            return { screen: 'main' };
        if (screen === 'build' && !placeable(item)) item = 'generator';
        if (screen === 'tech' && !Object.hasOwn(CONFIG.techs, item)) item = undefined;
        if (screen === 'army' && query.get('mode') === 'merge' && !Object.hasOwn(RECIPES, item)) item = undefined;
        return { screen, item, query };
    },
});
function scenePaused() {
    if (multiplayerMode()) return modalOpen || document.hidden || state.status !== 'playing' || multiplayer?.transitioning || !multiplayer?.connected;
    return paused || modalOpen || document.hidden || state?.status !== 'playing';
}
function releaseControls() {
    hoveredCell = null;
    hoverWorld = null;
    device.releaseAll();
    actions.consume();
}
function releaseWorldInput() {
    for (let i = pending.length - 1; i >= 0; i--)
        if (!managementCommands.has(pending[i].type)) pending.splice(i, 1);
    releaseControls();
}
function resetInput() {
    pending.length = 0;
    releaseControls();
    loop?.resetTiming();
}
function setMapOpen(open) {
    document.body.classList.toggle('map-open', open);
    $('map-portal-controls').hidden = !open || !state?.openWorld;
    if (!open) $('map-scout-goal').hidden = true;
    if (usesBoardMinimap() && minimap.source === state) updateMinimap();
    if (open && state?.openWorld) updateMapPortalControls();
    updateStrongholdControls();
    const button = $('minimap-toggle');
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute(
        'aria-label',
        open ? tr('회로 지도 닫기', 'Close circuit map') : tr('회로 지도 열기', 'Open circuit map'),
    );
}
function navigate(screen, item) {
    if (screen === 'build') item ??= selectedBuilding;
    navigation.navigate({ screen, item });
}
function closeToPlay() {
    navigate(state?.mode === 'showcase' ? 'showcase' : 'play');
}
function setRoute(route) {
    const old = activeScreen;
    const wasPlanning = facilityPlanning();
    const wasUpgrading = upgradingFacilities();
    const previousBuilding = selectedBuilding;
    const previousMerge = selectedMerge;
    const previousArmyMode = armyMode;
    activeScreen = route.screen;
    if (activeScreen === 'main' && multiplayer) closeMultiplayer();
    armyMode = activeScreen === 'army' && route.query.get('mode') === 'merge' ? 'merge' : 'production';
    if (armyMode === 'merge' && !settings.guideOff && GUIDE_STEPS[guide.step]?.id === 'fusion') {
        // Use the exposed part of the battlefield for the birth animation.
        if (guide.overview?.zoom === renderer.camera.zoom) renderer.camera.zoom = guide.overview.previous;
        guide.overview = null;
        follow = true;
    }
    const stage = route.query.get('stage');
    facilityMode = activeScreen !== 'build'
        ? null
        : ['place', 'manage'].includes(stage)
          ? stage
          : route.query.get('mode') === 'upgrade' ? 'upgrade' : 'build';
    guidedBuildComplete = null;
    $('guided-build-complete').hidden = true;
    const cell = facilityMode === 'build' && /^(\d{1,2}),(\d{1,2})$/.exec(route.query.get('cell'));
    selectedBuildCell = cell ? { col: Number(cell[1]), row: Number(cell[2]) } : null;
    if (!['settings', 'help'].includes(activeScreen)) priorRoute = route;
    if (old === 'tech' && activeScreen === 'tech' && !$('growth-panel').hidden) {
        updateResearch();
        return;
    }
    if (activeScreen === 'build') selectedBuilding = route.item;
    if (!upgradingFacilities() || !wasUpgrading || previousBuilding !== selectedBuilding)
        facilityUpgrade.level = null;
    if (old === 'build' && activeScreen === 'build' && !wasPlanning && !facilityPlanning()) {
        updateFacilityBrowser();
        scheduleVillageFrame();
        return;
    }
    if (wasPlanning && !facilityPlanning() && buildReturnView && renderer && state) {
        renderer.camera.zoom = buildReturnView.zoom;
        follow = buildReturnView.follow;
        if (follow)
            renderer.focus(state.base.x + (renderer.narrow ? 112 : 240), state.base.y - 10, true);
        else renderer.focus(buildReturnView.x, buildReturnView.y, true);
        buildReturnView = null;
    }
    inspectedBuildingId = null;
    document.body.classList.toggle('placement-mode', facilityPlanning());
    closeResourceDetails();
    setMapOpen(false);
    const campaignRoute =
        activeScreen === 'play' || (old === 'main' && growthRoutes.includes(activeScreen));
    if (campaignRoute && !expeditionMode()) {
        beginCampaign(campaign || (savedCampaign ? restoreGame(savedCampaign) : createGame()));
    } else if (activeScreen === 'showcase' && !preview?.playable) {
        beginPreview(true, previewSize);
    } else if (!state || (activeScreen === 'main' && preview?.playable !== false)) {
        beginPreview(false);
    }
    if (armyMode === 'merge') selectedMerge = route.item || preferredFusion();
    if (old !== 'army' || previousArmyMode !== armyMode || previousMerge !== selectedMerge) fusionUI.rank = null;
    if (facilityMode === 'manage' && route.query.has('building')) {
        const id = Number(route.query.get('building'));
        inspectedBuildingId = state.buildings.find((building) => building.id === id)?.id ?? null;
    }
    $('home').hidden = activeScreen !== 'main';
    syncMultiplayerEntry();
    $('hud').hidden = activeScreen === 'main';
    document.body.classList.toggle('board-map', usesBoardMinimap() && activeScreen === 'play');
    const growth = growthRoutes.includes(activeScreen);
    document.body.classList.toggle('growth-open', growth);
    $('growth-panel').hidden = !growth;
    $('growth-panel').dataset.screen = activeScreen;
    $('settings-overlay').hidden = activeScreen !== 'settings';
    $('help-overlay').hidden = activeScreen !== 'help';
    $('demo-badge').hidden = activeScreen === 'main' || state?.mode !== 'showcase';
    $('demo-size').hidden = activeScreen === 'main' || state?.mode !== 'showcase';
    $('multiplayer-hud').hidden = !multiplayerMode() || activeScreen === 'main';
    $('speed-button').hidden = multiplayerMode();
    $('pause-button').hidden = multiplayerMode();
    $('sheet-pause').hidden = multiplayerMode();
    $('expedition-settings').hidden = multiplayerMode();

    document.querySelectorAll('[data-tab]').forEach((el) => {
        const selected = el.dataset.tab === activeScreen;
        el.classList.toggle('active', selected);
        setAttribute(el, 'aria-current', selected ? 'page' : 'false');
    });
    growthRoutes.forEach((id) => ($(id + '-tab').hidden = activeScreen !== id));
    $('facility-browser').hidden = facilityPlanning();
    $('build-placement').hidden = !facilityPlanning();
    if (activeScreen === 'build') updateFacilityMode();
    if (activeScreen === 'army') buildArmyUI();
    if (activeScreen === 'tech') {
        rebuildTree();
        if (route.item) tree.locate(route.item, { write: false });
        else tree.fit();
    }
    if (activeScreen === 'settings') syncSettings();
    releaseControls();
    updateHUD();
    updatePause();
    if (facilityPlanning() && !wasPlanning) {
        buildReturnView = { ...renderer.camera, follow };
        follow = true;
    }
    if (growth) scheduleVillageFrame();
}
function beginPreview(playable = false, size = 100) {
    buildReturnView = null;
    inspectedBuildingId = null;
    previewSize = size;
    $('demo-size').textContent = `${size} × ${size}`;
    preview?.scenario.dispose();
    resultShown = false;
    paused = false;
    speed = 1;
    session.pace = 1;
    selectedCommand = DEFAULT_COMMAND;
    follow = false;
    const scenario = createScenario({
        definition: {
            seed: CONFIG.seed,
            tickRate: CONFIG.tickRate,
            endTick: Math.ceil(CONFIG.timing.showcaseDurationMs / CONFIG.timing.simulationStepMs),
            loop: true,
            timeline: [],
        },
        createRun: () => {
            frameMetrics.count('sceneStarts');
            const isolated = createGame({ mode: 'showcase', seed: CONFIG.seed, armySize: size });
            state = isolated;
            return {
                step: () => {
                    stepGame(isolated, pending.splice(0));
                    handleEvents(isolated);
                },
                render: () => {},
                isComplete: () => isolated.status !== 'playing',
                dispose: () => {},
            };
        },
    });
    preview = { scenario, playable };
    scenario.play({ automatic: false });
    if (renderer) {
        renderer.focus(playable ? 950 : 650, 820, true);
        if (innerWidth < 760) renderer.focus(playable ? 940 : 670, 810, true);
    }
    resetInput();
    updateCommandBar();
    updateHUD();
}
function beginCampaign(next) {
    resetPerformanceWindow = true;
    preview?.scenario.dispose();
    preview = null;
    buildReturnView = null;
    inspectedBuildingId = null;
    state = next;
    renderer?.setWorld(state);
    campaign = next;
    syncContinueButton();
    resultShown = false;
    paused = false;
    speed = 1;
    session.pace = 1;
    selectedCommand = DEFAULT_COMMAND;
    follow = true;
    renderer?.focus(state.base.x + (innerWidth < 760 ? 110 : 200), state.base.y - 10, true);
    resetInput();
    buildArmyUI();
    buildConstructionUI();
    rebuildTree();
    updateCommandBar();
    updateHUD();
}
async function startNew() {
    await audio.unlock();
    if (campaign || savedCampaign) {
        const okay = await confirmAction(
            tr('새 원정을 시작할까요?', 'Start a new expedition?'),
            tr(
                '현재 원정이 새 원정으로 바뀝니다. 브라우저 기록은 설정에서 지금 저장을 누를 때 바뀝니다.',
                'This replaces your current expedition. Your browser save changes when you select Save now in Settings.',
            ),
        );
        if (!okay) return;
    }
    beginCampaign(createGame({ mode: 'campaign' }));
    navigate('play');
}
async function continueGame() {
    await audio.unlock();
    if (campaign) beginCampaign(campaign);
    else if (savedCampaign) {
        try {
            beginCampaign(restoreGame(savedCampaign));
        } catch (e) {
            saveError(e);
            return;
        }
    } else return startNew();
    navigate('play');
}
function syncContinueButton() {
    const exists = Boolean(campaign || savedCampaign);
    $('continue-button').hidden = !exists;
    $('start-button').className = exists ? 'secondary' : 'primary';
    $('multiplayer-button').className = exists ? 'secondary' : 'primary';
}
function issue(command) {
    if (
        !state ||
        activeScreen === 'main' ||
        state.status !== 'playing' ||
        modalOpen ||
        document.hidden
    )
        return;
    if (multiplayerMode()) {
        if (!scenePaused()) multiplayer?.command(command);
        return;
    }
    if (paused) {
        if (paused && !managementCommands.has(command.type)) return;
        applyCommand(state, command);
        handleEvents(state);
        updateHUD();
    } else {
        if (
            command.type === 'research' &&
            pending.some((next) => next.type === 'research' && next.id === command.id)
        )
            return;
        if (command.type === 'repair' && pending.some((next) => next.type === 'repair')) return;
        if (
            command.type === 'demolish' &&
            pending.some(
                (next) => next.type === command.type && next.buildingId === command.buildingId,
            )
        )
            return;
        if (['upgrade-facilities', 'expand-village', 'merge'].includes(command.type) &&
            pending.some((next) => next.type === command.type)) return;
        pending.push(command);
    }
}
function presentResearch(event) {
    if (activeScreen === 'main' || document.hidden) return;
    if (activeScreen === 'tech' && tree) {
        updateResearch();
        tree.notifyPurchase(event.researchId, event.level);
    }
    if (!debugMode) audio.play('research', 0.7);
    toast(settings.language === 'en' ? eventEnglish(event) : event.text);
}
const fusionDebuts = new WeakMap();
function handleEvents(current, { confirmedResearch = true } = {}) {
    const events = current.events.splice(0).filter((event) =>
        current.mode !== 'multiplayer' || event.villageId === current.id);
    const audible = activeScreen !== 'main' && !debugMode;
    for (const event of events) {
        if (event.type === 'research') {
            if (confirmedResearch) presentResearch(event);
            continue;
        }
        if (event.type === 'command' && event.command) {
            if (activeScreen !== 'main') pulseCommand(event.command);
        }
        if (audible && !['energy', 'hit', 'kill', 'pulse'].includes(event.type))
            audio.play(
                {
                    build: 'produce',
                    demolish: 'produce',
                    repair: 'produce',
                    unlock: 'unlock',
                    portal: 'unlock',
                    chip: 'produce',
                    'chip-unlock': 'unlock',
                    'chip-level': 'unlock',
                    rebuild: 'produce',
                }[event.type] ?? event.type,
                0.7,
            );
        if (activeScreen !== 'main' && event.type === 'deposit') pulseResource('parts');
        if (activeScreen !== 'main' && event.type === 'energy') pulseResource('energy');
        if (activeScreen === 'main') continue;
        if (event.type === 'portal' || event.type === 'rebuild') {
            renderer.invalidatePresentation();
            renderer.setWorld(current);
            if (event.type === 'portal' && current.base.compactGrid) renderer.focusPortalArrival(current.base);
            else renderer.focus(current.base.x, current.base.y, true);
            follow = true;
            hoverWorld = null;
            if (event.type === 'portal' && !current.multiplayer) {
                const name = boardName(CONFIG.boards[event.board]);
                const roster = WORLD_ROSTERS[event.board].map(unitName).join(' · ');
                $('toasts').replaceChildren();
                toast(tr(`${name} 도착`, `Arrived in ${name}`) + '\n' + roster, false, true);
                continue;
            }
        }
        if (event.type === 'build' && event.villageExpanded) {
            pulseResource('parts');
            hoveredCell = null;
            hoverWorld = null;
            scheduleVillageFrame();
        }
        if (event.type === 'merge') {
            if (event.unitType === selectedMerge) fusionUI.rank = null;
            if (current === guideState) guide.fused = true;
            lastHUDMs = 0;
            if (!event.unitLevel && current.openWorld && !current.multiplayer) {
                if (!fusionDebuts.has(current)) fusionDebuts.set(current, new Set());
                const seen = fusionDebuts.get(current);
                if (!seen.has(event.unitType)) {
                    seen.add(event.unitType);
                    const squad = unitName(event.unitType) + ' ×' + event.count;
                    toast(tr(squad + ' 출격!', squad + ' deployed!') + '\n' +
                        fusionRole(event.unitType) + ' · ' + populationChange(event.freed), false, true);
                    continue;
                }
            }
        }
        if (event.regionCleared && current.openWorld && !current.multiplayer) {
            const leader = battleHighlights(current)[0];
            toast(tr('거점 격파!', 'Stronghold cleared!') + ' · ' +
                current.clearedRegions.length + '/' + CONFIG.boards.length +
                (leader ? '\n' + tr('이번 접속 · ', 'Session · ') + leader : ''), false, true);
            continue;
        }
        if (event.type === 'build' && event.upgrade) {
            facilityUpgrade.level = null;
            pulseResource('parts');
        }
        if (event.type === 'build' && facilityPlanning()) {
            hoveredCell = null;
            hoverWorld = null;
        }
        if (event.type === 'build' && !event.upgrade && facilityMode === 'build' && selectedBuildCell)
            navigation.replace({ screen: 'build', item: selectedBuilding });
        if (event.type === 'demolish') {
            if (event.refund.parts > 0) pulseResource('parts');
            if (event.refund.energy > 0) pulseResource('energy');
            if (facilityMode === 'manage' && inspectedBuildingId === event.buildingId) {
                navigation.replace({
                    screen: 'build',
                    item: selectedBuilding,
                    query: { stage: 'manage' },
                });
                $('build-focus').focus();
            }
        }
        if (
            [
                'warning',
                'move-recovery',
                'build',
                'demolish',
                'unlock',
                'portal',
                'repair',
                'merge',
                'chip',
                'chip-unlock',
                'chip-level',
                'rebuild',
            ].includes(event.type)
        )
            toast(
                settings.language === 'en' ? eventEnglish(event) : event.text,
                event.type === 'warning',
            );
    }
}
const EFFECT_SOUND = {
    'turret-arc': 'arc',
    'turret-fire': 'shoot',
    'turret-impact': 'hit',
    'special-launch': 'shoot',
    'special-impact': 'hit',
    'shield-block': 'hit',
    pierce: 'shoot',
    pulse: 'hit',
    hit: 'hit',
    kill: 'kill',
};
let cueOwner = null, cueQueue = null, cueStepPhase = -1;
function playWorldCues(current, shown, frame) {
    if (activeScreen === 'main' || debugMode || document.hidden) {
        cueQueue?.setPresentationActive(false);
        return;
    }
    const owner = multiplayer ?? current;
    const stepMs = CONFIG.timing.simulationStepMs;
    if (owner !== cueOwner || !cueQueue) {
        cueQueue?.dispose();
        cueOwner = owner;
        cueStepPhase = -1;
        cueQueue = new PresentationEventQueue({
            display: { stepMs, maxLatenessMs: stepMs * 2 },
            adapters: { sound: { start: (event) => audio.play(event.payload.sound, 0.68) } },
        });
    }
    cueQueue.setPresentationActive(true);
    const confirmed = current.tick;
    // Only visible, confirmed effects enter the one-shot journal. Predicted sounds cannot be unplayed.
    if (confirmed >= 0) {
        for (const effect of shown.effects) {
            const sound = EFFECT_SOUND[effect.type];
            if (!sound || effect.ageMs > stepMs * 2) continue;
            const tick = Math.max(0, Math.round((frame.timeMs - effect.ageMs) / stepMs));
            if (tick > confirmed) continue;
            cueQueue.emit({
                tick, sequence: 0, entityId: effect.id, generation: 0,
                kind: 'sound', payload: { sound }, durationMs: 0,
            });
        }
        cueQueue.confirmThrough(Math.max(confirmed, cueQueue.confirmedTick));
        cueQueue.present(frame);
    }
    // Footsteps are continuous cosmetic feedback, using the same displayed stride phase as the pins.
    const phase = Math.floor(frame.timeMs / (109 * Math.PI) + 0.5);
    if (shown.base.moving && phase !== cueStepPhase) audio.play('step', 0.52);
    cueStepPhase = phase;
}
function eventEnglish(event) {
    if (event.type === 'move-recovery') return 'Making room to turn.';
    if (event.code === 'move-route-blocked' && event.turnRecoveryExhausted)
        return 'No way out. Choose a different destination.';
    if (event.type === 'research') return 'Research complete.';
    if (event.type === 'build' && event.villageExpanded)
        return `Village Lv.${event.level} · +${event.addedCells} cells`;
    if (event.type === 'build')
        return event.upgrade
            ? `${event.count} facilities upgraded · -${event.parts} parts`
            : 'Construction started.';
    if (event.type === 'demolish')
        return nameFor(event.buildingType, CONFIG.buildings[event.buildingType]) +
            ' demolished · +' + event.refund.parts + ' parts';
    if (event.type === 'repair') return 'Core repaired: +500 HP.';
    if (event.type === 'portal') return 'Arrived in ' + boardName(CONFIG.boards[event.board]);
    if (event.type === 'unlock' && event.worldOpened) return 'Training complete. Explore the world through portals!';
    if (event.type === 'unlock')
        return event.regionCleared ? 'Regional stronghold defeated.' : 'A new circuit is open!';
    if (event.type === 'merge') return event.unitLevel
        ? `${unitName(event.unitType)} ${rankLabel(event.unitLevel)} ×${event.count} fused · ${event.freed} population freed.`
        : `${unitName(event.unitType)} ×${event.count} fused.`;
    if (event.type === 'chip') return unitName(event.unitType) + ' chip +1';
    if (event.type === 'chip-unlock') return 'New unit discovered · ' + unitName(event.unitType);
    if (event.type === 'chip-level') return unitName(event.unitType) + ' Lv.' + event.level + '!';
    if (event.type === 'rebuild') return 'Village rebuilt.';
    if (event.type === 'warning' && event.text?.startsWith('충격 압착기'))
        return 'Stamp tower is about to strike. Pull your units back!';
    if (event.type === 'warning' && event.text?.startsWith('일꾼이 없어'))
        return 'No workers left. A new worker is on the way.';
    return event.text;
}
function selectCommand(command) {
    if (command === 'recall') {
        issue({ type: 'recall' });
        selectedCommand = DEFAULT_COMMAND;
    } else selectedCommand = command;
    updateCommandBar();
    if (command === 'move' && !multiplayerMode()) focusGuideHunt();
}
function updateCommandBar() {
    document.querySelectorAll('[data-command]').forEach((el) => {
        const selected = el.dataset.command === selectedCommand;
        el.classList.toggle('selected', selected);
        if (el.dataset.command !== 'recall') setAttribute(el, 'aria-pressed', selected);
    });
    setText($('speed-button'), `${speed}×`);
}
function acceptFieldTap(x, y) {
    if (modalOpen || document.hidden || document.elementFromPoint(x, y) !== $('world'))
        return false;
    if (resourceFocus) {
        closeResourceDetails();
        return false;
    }
    return true;
}
function pointCommand(x, y, selectDeck = false) {
    if (!fieldRoutes.includes(activeScreen) || activeScreen === 'build') return;
    if (!acceptFieldTap(x,y) || scenePaused()) {
        if (multiplayerMode() && selectedCommand === 'move')
            multiplayer?.noteMoveBlocked(scenePaused() ? 'scene-paused' : 'tap-not-on-field');
        return;
    }
    if (selectDeck && selectedCommand === 'attack' && openConstructionCell(x, y)) return;
    const point = renderer.screenToWorld(x, y);
    hoverWorld = point;
    const portal = getWorldPortals(state).find((p) => Math.hypot(point.x - p.x, point.y - p.y) <= PORTAL.radius);
    if (portal) {
        issue({ type: 'portal', to: portal.to });
        follow = true;
        return;
    }
    if (selectedCommand === 'attack') {
        const nearest = renderer.pickHostile(state, x, y);
        issue(
            nearest
                ? { type: 'attack', x: nearest.x, y: nearest.y, targetId: nearest.id }
                : { type: 'attack', x: point.x, y: point.y },
        );
    } else {
        issue({ type: 'move', x: point.x, y: point.y });
    }
}
const actions = new ActionState();
const points = new Map();
let pinchDistance = 0,
    pinchCenter = null;
const keySample = {};
const device = createDOMInput({
    target: $('world'),
    state: actions,
    keys: {
        Digit1: 'attack',
        Digit2: 'move',
        Digit3: 'recall',
        KeyF: 'focus',
        KeyG: 'growth',
        KeyB: 'build',
        KeyT: 'tech',
        Space: 'pause',
        Escape: 'escape',
    },
    pointerButtons: { 0: 'point', 1: 'pan', 2: 'context' },
    touchAction: 'none',
    excludeTarget: (target, event) => {
        if (event.code === 'Escape') return false;
        return Boolean(
            target?.closest?.('input,textarea,select,button,a,[contenteditable],[data-gamekit-ui]'),
        );
    },
    gestures: { tap: 'point', tapMs: 500, dragSlop: 10 },
    onGesture: (event) => {
        if (placingFacility()) placeOnVillage(event.x, event.y);
        else if (facilityMode === 'manage') manageOnVillage(event.x, event.y);
        else pointCommand(event.x, event.y, true);
    },
    onPointer: (event) => {
        const { type, pointerId, x, y } = event;
        if (type === 'down') {
            points.set(pointerId, {
                x,
                y,
                startX: x,
                startY: y,
                button: event.originalEvent.button,
                dragged: false,
            });
            pinchDistance = 0;
            pinchCenter = null;
            audio.unlock();
        }
        if (type === 'move') {
            if (placingFacility() && renderer && state) {
                const cell = renderer.screenToBuildCell(x, y, state);
                hoverWorld = cell.inBounds ? cell : null;
                if (cell.inBounds) previewCell(cell.col, cell.row);
                else hoveredCell = null;
            } else if (facilityMode !== 'manage') hoverWorld = renderer?.screenToWorld(x, y);
            const old = points.get(pointerId);
            if (!old) return;
            const dx = x - old.x,
                dy = y - old.y;
            old.x = x;
            old.y = y;
            if (Math.hypot(x - old.startX, y - old.startY) > 10) old.dragged = true;
            if (!fieldRoutes.includes(activeScreen) || modalOpen) return;
            if (points.size === 2) {
                const [a, b] = [...points.values()];
                const distance = Math.hypot(a.x - b.x, a.y - b.y);
                const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
                if (pinchDistance > 0)
                    renderer.zoomBy(distance / pinchDistance, center.x, center.y);
                if (pinchCenter) renderer.pan(center.x - pinchCenter.x, center.y - pinchCenter.y);
                pinchDistance = distance;
                pinchCenter = center;
                follow = false;
            } else if (old.dragged) {
                renderer.pan(dx, dy);
                follow = false;
            }
        }
        if (type === 'up' || type === 'cancel') {
            const old = points.get(pointerId);
            if (type === 'up' && old?.button === 2 && !old.dragged && activeScreen !== 'build')
                pointCommand(x, y);
            points.delete(pointerId);
            pinchDistance = 0;
            pinchCenter = null;
        }
    },
    onRelease: () => {
        points.clear();
        pinchDistance = 0;
        pinchCenter = null;
    },
});
$('world').addEventListener(
    'wheel',
    (event) => {
        if (fieldRoutes.includes(activeScreen) && !modalOpen) {
            event.preventDefault();
            renderer.zoomBy(Math.exp(-event.deltaY * 0.001), event.clientX, event.clientY);
            follow = false;
        }
    },
    { passive: false },
);
function collectInput() {
    for (const name of [
        'move',
        'attack',
        'recall',
        'focus',
        'growth',
        'build',
        'tech',
        'pause',
        'escape',
    ]) {
        actions.sampleInto(name, keySample);
        if (!keySample.pressed) continue;
        if (name === 'escape') {
            if (modalOpen) {
                if (!$('confirm-overlay').hidden) $('confirm-no').click();
                else if (!$('multiplayer-lobby').hidden) $('multiplayer-close').click();

            } else if (resourceFocus) {
                closeResourceDetails();
            } else if (document.body.classList.contains('map-open')) setMapOpen(false);
            else if (facilityMode === 'manage' && inspectedBuildingId !== null)
                navigation.replace({ screen: 'build', item: selectedBuilding, query: { stage: 'manage' } });
            else if (facilityPlanning()) navigate('build');
            else if ([...growthRoutes, 'settings', 'help'].includes(activeScreen)) closeToPlay();
            else if (activeScreen !== 'main') togglePause();
        } else if (activeScreen !== 'main' && !modalOpen) {
            if (['move', 'attack', 'recall'].includes(name) && !scenePaused()) selectCommand(name);
            if (name === 'focus') focusVillage();
            if (name === 'growth') openGuidedGrowth();
            if (name === 'build') navigate('build');
            if (name === 'tech') navigate('tech');
            if (name === 'pause') togglePause();
        }
    }
    actions.consume();
    return {};
}
function togglePause() {
    if (multiplayerMode()) return;
    if (activeScreen === 'main' || modalOpen || document.hidden || state?.status !== 'playing')
        return;
    paused = !paused;
    releaseControls();
    loop?.resetTiming();
    if (paused) {
        // Commit management taps already accepted before the pause without advancing time.
        for (const command of pending.splice(0))
            if (managementCommands.has(command.type)) applyCommand(state, command);
        handleEvents(state);
    }
    updatePause();
    updateHUD();
}
function updatePause() {
    $('pause-indicator').hidden =
        !paused || !['play', 'showcase'].includes(activeScreen) || modalOpen;
    const label = paused
        ? tr('원정 계속', 'Resume expedition')
        : tr('일시정지', 'Pause expedition');
    for (const id of ['pause-button', 'sheet-pause']) {
        setIcon(id, paused ? 'play' : 'pause');
        $(id).title = label;
        $(id).setAttribute('aria-label', label);
    }
}
const EN_BOARD_NAMES = [
    'Emerald circuits',
    'Memory gardens',
    'Golden processor',
    'Copper plains',
    'Capacitor field',
    'Power district',
];
function boardName(board) {
    return tr(board.name, EN_BOARD_NAMES[board.id]);
}
function gateReward(target) {
    return target.loot > 0
        ? tr(`부품 ${target.loot} 드롭`, `Drops ${target.loot} parts`)
        : tr('지역 목표', 'Regional goal');
}
function laneHint(lane) {
    const speed = Math.round((lane.speedMultiplier - 1) * 100);
    const power = lane.station.powerPerSecond;
    return tr(`금빛 화살표 속도 +${speed}% · 청록 패드 전류 +${power}/초`,
        `Gold arrows +${speed}% speed · Cyan pad +${power} power/s`);
}
function travellingHint(travel, lane) {
    if (travel.held) return tr('위험 감지 · 집결하거나 계속 이동하세요', 'Danger · Rally or resume travel');
    if (travel.waiting) return tr('도착 지점을 찾고 있어요', 'Finding a landing spot');
    const active = getCircuitEffect(state);
    if (active?.powerPerSecond) return tr(`충전 중 · 전류 +${active.powerPerSecond}/초`, `Charging · +${active.powerPerSecond} power/s`);
    if (active?.speedMultiplier > 1) return tr(`가속 회로 ×${active.speedMultiplier} · 집결로 정지`, `Boost ×${active.speedMultiplier} · Rally to stop`);
    return lane ? laneHint(lane) : tr('집결을 누르면 멈춰요', 'Rally to stop');
}
function updateMission(view) {
    $('route-dots').hidden = expeditionMode();
    const board = state.openWorld ? CONFIG.boards[getCampaignBoard(state)] :
        CONFIG.boards.find((b) => state.base.x >= b.x && state.base.x <= b.x + b.w) || CONFIG.boards[state.unlockedBoard];
    const campRemaining = view.centralCamp?.remaining;
    const expandFirst = state.unlockedBoard === 0 && state.stats.kills > 0 && !state.research.expansion;
    const scoutCamp =
        !expandFirst && state.unlockedBoard === 0 && state.stats.kills > 0 && campRemaining > 0;
    const stage = expeditionMode() ? getCampaignBoard(state) : state.unlockedBoard;
    const headings = [
        tr('첫 전리품을 회수하세요', 'Recover your first salvage'),
        tr('기본 유닛을 생산하고 합성하세요', 'Produce and fuse your first units'),
        tr('연구와 시설로 전투력을 키우세요', 'Build facilities and research upgrades'),
        tr('구리 배선 평원을 정찰하세요', 'Scout the Copper plains'),
        tr('축전 거대 IC를 공략하세요', 'Defeat the giant Capacitor IC'),
        tr('전원부 공업지대에 진격하세요', 'Advance into the Power district'),
    ];
    const stronghold = getRegionalStronghold(state);
    const early = state.openWorld && stage === 0 && !state.research.expansion;
    const heading =
        early ? tr('마을을 움직여 사냥하고 병력을 합성하세요', 'Move, hunt and fuse units') :
        state.mode === 'showcase'
            ? tr(`100기와 ${MAX_VILLAGE_UNITS}기의 대규모 전투`, `Large battles with 100 or ${MAX_VILLAGE_UNITS} units`)
            : expeditionMode() && state.unlockedBoard > 0
              ? stronghold && !stronghold.cleared
                  ? tr(`${stronghold.name} 격파`, `Defeat the ${boardName(board)} stronghold`)
                  : tr(`${boardName(board)} 탐험`, `Explore ${boardName(board)}`)
              : expandFirst
                ? tr('병력 정원 확장을 연구하세요', 'Research population expansion')
                : scoutCamp
                  ? tr('중앙 방어대를 정찰하세요', 'Scout the central guard')
                  : headings[stage];
    const detail = early ? tr(view.objective, 'Build a diode gun, hunt small groups, collect parts, then grow.') : scoutCamp
        ? tr(
              `방어 병력 ${campRemaining}기 · 벅차면 집결한 뒤 병력과 연구를 갖춰 돌아오세요.`,
              `${campRemaining} defenders. Rally if outmatched, then train units and research upgrades.`,
          )
        : tr(
              view.objective,
              expeditionMode() && state.unlockedBoard > 0
                  ? 'Explore freely, collect parts and unit chips, and travel through portals.'
                  : 'Grow your village and explore freely through the portals.',
          );
    setText($('region'), boardName(board));
    const travel = getPortalTravel(state);
    const lane = getCircuitLane(state);
    const next = lane && stronghold?.cleared && !state.openedRegions.includes(lane.destination);
    const destination = travel && getWorldPortals(state).find(p => p.to === travel.to);
    const mission = destination
        ? boardName(CONFIG.boards[destination.to]) + ' · ' + worldDirection(destination).distance.toLocaleString()
        : next ? tr('메모리 정원으로 이동하세요', 'Travel to Memory gardens')
        : lane && !early && stronghold && !stronghold.cleared ? '◆ ' + strongholdLabel(stronghold) : heading;
    setText($('objective'), mission);
    const objectiveDetail = !early && stronghold
        ? stronghold.cleared
            ? tr('거점 격파 완료 · 자유롭게 탐험하세요.', 'Stronghold defeated · explore freely.')
            : tr('◆ 지도에 표시된 거점의 코어를 파괴하세요.', 'Destroy the core at the ◆ map marker.')
        : detail;
    const hint = travel ? travellingHint(travel, lane)
        : next ? laneHint(lane)
        : !early && stronghold && !stronghold.cleared ? objectiveDetail + ' · ' + gateReward(stronghold)
        : objectiveDetail;
    setText($('objective-detail'), hint);
    const dots = $('route-dots');
    if (!dots.childElementCount) {
        dots.innerHTML = CONFIG.boards
            .map((item) => `<span>${String(item.id + 1).padStart(2, '0')}</span>`)
            .join('');
    }
    document.querySelectorAll('.route-dots span').forEach((el, i) => {
        el.classList.toggle('active', i === stage);
        el.classList.toggle('complete', state.clearedRegions.includes(i));
        if (i === stage) setAttribute(el, 'aria-current', 'step');
        else el.removeAttribute('aria-current');
    });
    setText($('map-region'), boardName(board));
    if (activeScreen === 'expedition') updateExpedition(mission, hint);
}
function updateExpedition(heading, detail) {
    setText($('expedition-goal'), heading);
    setText($('expedition-goal-detail'), detail);
    const worldPanel = $('world-portals');
    worldPanel.hidden = !expeditionMode();
    const lane = getCircuitLane(state);
    $('field-actions').hidden = !state.openWorld || multiplayerMode();
    $('field-station').hidden = !lane;
    setText($('field-mine'), tr('근처 부품 찾기', 'Find nearby parts'));
    if (lane) setText($('field-station'), tr('충전 패드로 이동', 'Move to charging pad'));
    if (!worldPanel.hidden) {
        const portals = getWorldPortals(state);
        const key = [getCampaignBoard(state), state.unlockedBoard, settings.language].join('/');
        if (worldPanel.dataset.key !== key) {
            worldPanel.dataset.key = key;
            setText($('portal-heading'), tr('연결된 세계', 'Connected worlds'));
            $('portal-list').replaceChildren(...portals.map((portal) => {
                const button = document.createElement('button');
                button.className = 'portal-route';
                button.disabled = portal.locked;
                button.dataset.worldTo = portal.to;
                const name = document.createElement('b');
                name.textContent = boardName(CONFIG.boards[portal.to]);
                const roster = document.createElement('small');
                roster.textContent = portal.locked
                    ? tr('6단계 기초 원정 완료 필요', 'Complete training to unlock')
                    : tr('이동 → ', 'Travel → ') + WORLD_ROSTERS[portal.to].map(unitName).join(' · ');
                button.append(name, roster);
                return button;
            }));
        }
    }
}
function updateVillageStatus() {
    const hp = Math.max(0, state.base.hp / state.base.maxHp),
        health = Math.ceil(hp * 100) + '%';
    const critical = hp < 0.3;
    const hpLabel = $('core-hp');
    setText(hpLabel, critical ? '! ' + health : health);
    setAttribute(hpLabel, 'aria-label', critical ? tr('위험 · ', 'Danger · ') + health : health);
    const bar = $('core-bar').style;
    const width = hp * 100 + '%';
    const background = critical ? 'var(--danger)' : 'var(--success)';
    if (bar.width !== width) bar.width = width;
    if (bar.backgroundColor !== background) bar.backgroundColor = background;
    // 수리 버튼은 코어가 다쳤을 때만 보인다.
    if ($('repair-button').hidden !== hp >= 1) $('repair-button').hidden = hp >= 1;
    setAttribute(
        $('repair-button'),
        'title',
        tr('부품 25 · 전류 10 → 코어 체력 +500', '25 parts · 10 power → +500 core HP'),
    );
}
function readResearchView() {
    return new Map(
        Object.entries(CONFIG.techs).map(([id, tech]) => [
            id,
            {
                level: tech.repeatable
                    ? (state.upgrades[id] ?? 0)
                    : Number(Boolean(state.research[id])),
                check: canResearch(state, id),
                buildingReady: !tech.building || Boolean(completedFacility(tech.building)),
                boardReady: tech.board == null || state.clearedRegions.includes(tech.board),
                progressKey: tech.chipUnlock || tech.unitTraining
                    ? JSON.stringify(getUnitProgress(state, tech.chipUnlock ?? tech.unitTraining))
                    : '',
            },
        ]),
    );
}
function updateResearch() {
    let anyAvailable;
    if (activeScreen === 'tech' && tree) {
        // SDK redraws during selection and layout also read this presentation snapshot.
        const view = readResearchView();
        anyAvailable = techIds.some((id) => view.get(id).check.ok);
        const changed = techIds.some((id) => {
            const next = view.get(id),
                prev = research.view.get(id);
            return (
                next.level !== prev.level ||
                next.check.ok !== prev.check.ok ||
                next.check.reason !== prev.check.reason ||
                next.check.cost.parts !== prev.check.cost.parts ||
                next.buildingReady !== prev.buildingReady ||
                next.boardReady !== prev.boardReady ||
                next.progressKey !== prev.progressKey
            );
        });
        if (changed) {
            research.view = view;
            const scrollLeft = $('tech-root').querySelector('.tt-ready-list').scrollLeft;
            tree.refresh();
            positionResearchChoices(scrollLeft);
        }
        updateResearchDetail();
    } else anyAvailable = techIds.some((id) => canResearch(state, id).ok);
    const dot = $('growth-button').querySelector('.available-dot');
    if (dot.hidden === anyAvailable) dot.hidden = !anyAvailable;
    updateGrowthAction(guidedGrowthRoute);
}
pinmoriMultiplayer.mountBadge($('multiplayer-hud'));
const badgeGuide = document.querySelector('.guide-pill');
const badgeGuideObserver = new ResizeObserver(() => {
    document.body.style.setProperty('--badge-guide-edge', Math.ceil(badgeGuide.getBoundingClientRect().bottom + 8) + 'px');
});
badgeGuideObserver.observe(badgeGuide);

function updateMultiplayerBadge(now) {
    pinmoriMultiplayer.updateBadge({
        now,connection:multiplayer,visible:multiplayerMode() && activeScreen !== 'main',
        hidden:document.hidden,locale:settings.language,
    });
}
function updateHUD() {
    if (!state || (activeScreen === 'main' && !diagnosticsEnabled)) return;
    const view = getView(state);
    if (diagnosticsEnabled) updateDiagnostics(view);
    if (activeScreen === 'main') return;
    syncGuide(state);
    guide.view = view;
    document.body.classList.toggle('board-map', usesBoardMinimap() && activeScreen === 'play');
    updateMapPortalControls();
    updateStrongholdControls();
    discoverMapResources();

    setText($('population'), view.population);
    setText($('population-cap'), ` / ${view.cap}`);
    setText($('parts'), Math.floor(state.resources.parts).toLocaleString());
    if (activeScreen === 'tech')
        setText($('research-parts'), Math.floor(state.resources.parts).toLocaleString());
    setText($('energy'), Math.floor(state.resources.energy).toLocaleString());
    setText($('energy-cap'), ` / ${state.energyCap}`);
    updateResourceUI(view);
    updateMission(view);
    updateVillageStatus();
    updateCombatHUD(state, activeScreen === 'play' && !document.body.classList.contains('map-open'),
        issue, tr, worldDirection, scenePaused());
    updateResearch();
    if (activeScreen === 'army') updateArmy(view);
    if (facilityPlanning()) updateFacilityPlanning();
    else if (activeScreen === 'build') updateFacilityBrowser();
    if (expeditionMode() && state.status !== 'playing' && !resultShown) showResult();

}
function closeResourceDetails() {
    resourceFocus = null;
    document.body.classList.remove('resource-open');
    $('resource-details').hidden = true;
    $('parts-info').setAttribute('aria-expanded', 'false');
    $('energy-info').setAttribute('aria-expanded', 'false');
}
function toggleResourceDetails(kind) {
    if (resourceFocus === kind) {
        closeResourceDetails();
        return;
    }
    resourceFocus = kind;
    document.body.classList.add('resource-open');
    $('resource-details').hidden = false;
    $('parts-info').setAttribute('aria-expanded', String(kind === 'parts'));
    $('energy-info').setAttribute('aria-expanded', String(kind === 'energy'));
    updateResourceUI(getView(state));
}
function powerRate(rate) {
    // Retain the exact internal rate. Fractional per-second values are easier to read per minute.
    const rounded = Math.round(rate);
    if (Math.abs(rate - rounded) < 1e-9) return `${rounded}/${tr('초', 's')}`;
    const perMinute = rate * 60;
    const magnitude = Math.abs(perMinute);
    const value = Math.round(magnitude);
    const text = value === 0 ? '<1' : Math.abs(magnitude - value) < 1e-9 ? String(value) : '≈' + value;
    return `${rate < 0 ? '−' : ''}${text}/${tr('분', 'min')}`;
}
function productionMessage(view) {
    if (paused) return tr('원정 일시정지', 'Expedition paused');
    const { waitingCode, nextUnit, partsShort, energyShort, reserveParts } = view.economy;
    const name = nextUnit ? unitName(nextUnit) : '';
    const shortage = [];
    if (partsShort > 0)
        shortage.push(tr(`부품 ${Math.ceil(partsShort)}`, `${Math.ceil(partsShort)} parts`));
    if (energyShort > 0)
        shortage.push(tr(`전류 ${Math.ceil(energyShort)}`, `${Math.ceil(energyShort)} power`));
    switch (waitingCode) {
        case 'paused':
            return view.reserved
                ? tr(
                      '새 생산 중지 · 예약된 병력은 완성돼요',
                      'Auto-production paused · orders in progress will finish',
                  )
                : tr('자동 생산 일시정지', 'Auto-production paused');
        case 'no-factory':
            return tr('완성된 생산 소켓이 필요해요', 'A completed production socket is required');
        case 'active':
            return tr('빈 생산 소켓 대기 중', 'Waiting for a free production slot');
        case 'exit':
            return tr(
                '출구가 막혀 완성된 유닛이 대기 중이에요',
                'Built units are waiting for a clear exit',
            );
        case 'full':
            return tr(
                view.population > view.cap ? '정원 초과 · 추가 생산 대기' : '정원 도달 · 생산 예약 포함',
                view.population > view.cap ? 'Over capacity · production waiting' : 'Population at capacity, including queued units',
            );
        case 'no-request':
            return tr(
                '현재 병력과 생산 예약이 목표를 충족해요',
                'Living and queued units meet your targets',
            );
        case 'growth-reserve':
            return tr(`부품 ${reserveParts}개 예약 · 생산 대기`, `${reserveParts} parts reserved · waiting`);
        case 'parts':
        case 'energy':
        case 'parts-and-energy':
            return tr(
                `${name} 대기 · ${shortage.join(' · ')} 부족`,
                `${name} needs ${shortage.join(' and ')} more`,
            );
        default:
            return tr(`${name} 생산 준비 완료`, `${name} ready to queue`);
    }
}
function updateResourceUI(view) {
    const economy = view.economy;
    const full = state.resources.energy >= state.energyCap;
    setText(
        $('workers-source'),
        tr(`일꾼 ${economy.workersTotal}기`, `${economy.workersTotal} workers`),
    );
    setText(
        $('parts-source'),
        tr(`일꾼 운반 ${economy.partsInTransit}`, `${economy.partsInTransit} in transit`),
    );
    setText(
        $('energy-source'),
        full
            ? tr('저장 가득 참', 'Storage full')
            : paused
              ? tr('일시정지', 'Paused')
              : tr(
                    `공급 +${powerRate(economy.powerPerSecond)}`,
                    `+${powerRate(economy.powerPerSecond)} supply`,
                ),
    );
    $('energy-info').classList.toggle('full', full);
    if (!resourceFocus) return;

    const key = `${resourceFocus}:${settings.language}:${economy.repair !== undefined}`;
    if (resourceDetailsKey !== key) {
        resourceDetailsKey = key;
        buildResourceDetails(resourceFocus, economy);
    }
    if (resourceFocus === 'parts') {
        setText($('detail-parts-in-transit'), economy.partsInTransit);
        setText($('detail-working-workers'), `${economy.workingWorkers} / ${economy.workersTotal}`);
        const reserve = $('reserve-repair');
        if (reserve) {
            const { repair, repairCost, research, reserveParts } = economy;
            const researchName = research && researchShortName({ ...CONFIG.techs[research], id: research });
            const purpose = [
                repair && tr('수리', 'Repair'),
                researchName || (reserveParts > (repair ? repairCost : 0) && tr('초기 성장', 'Growth')),
            ].filter(Boolean).join(' + ');
            setText($('reserve-summary'), reserveParts
                ? tr(`${purpose} · 자동 생산은 부품 ${reserveParts}개를 남겨요`, `${purpose} · Production leaves ${reserveParts} parts`)
                : tr('자동 생산에 모든 부품을 써요', 'Production can use all parts'));
            setText(reserve, tr(`수리비 ${repairCost}개 ${repair ? '예약 중 ✓' : '남기기'}`,
                `Keep ${repairCost} for repairs${repair ? ' ✓' : ''}`));
            setAttribute(reserve, 'aria-pressed', repair);
            $('release-research').hidden = !research;
        }
    } else {
        const recent = economy.recentRates;
        const production = paused ? 0 : economy.productionDemandPerSecond;
        const repair = paused ? 0 : economy.repairDemandPerSecond;
        const turrets = paused ? 0 : economy.turretDemandPerSecond;
        const windowSeconds = economy.recentEnergyWindowMs / 1000;
        setText($('detail-power-total'), powerRate(economy.powerPerSecond));
        setText($('detail-power-spent'), powerRate(economy.recentEnergySpentPerSecond));
        setText($('detail-power-window'), tr(`최근 ${windowSeconds}초`, `Last ${windowSeconds}s`));
        setText($('detail-power-net'), `${recent.net >= 0 ? '+' : ''}${powerRate(recent.net)}`);
        setText(
            $('detail-power-generation'),
            tr(
                `실제 충전 ${powerRate(recent.generation)}`,
                `Added ${powerRate(recent.generation)}`,
            ),
        );
        setText(
            $('detail-actual-sources'),
            tr(
                `생산 ${powerRate(recent.production)} · 수리 ${powerRate(recent.repair)} · 포탑 ${powerRate(recent.turret)}`,
                `Production ${powerRate(recent.production)} · Repair ${powerRate(recent.repair)} · Turrets ${powerRate(recent.turret)}`,
            ),
        );
        setText($('detail-power-demand'), powerRate(paused ? 0 : economy.demandPerSecond));
        setText(
            $('detail-power-sources'),
            tr(
                `코어 ${powerRate(economy.corePowerPerSecond)} · 발전소 ${economy.generatorCount}개 ${powerRate(economy.generatorPowerPerSecond)}` +
                    (economy.padPowerPerSecond ? ' · 패드 +' + powerRate(economy.padPowerPerSecond) : ''),
                `Core ${powerRate(economy.corePowerPerSecond)} · Stations (${economy.generatorCount}) ${powerRate(economy.generatorPowerPerSecond)}` +
                    (economy.padPowerPerSecond ? ' · Pad +' + powerRate(economy.padPowerPerSecond) : ''),
            ),
        );
        setText(
            $('detail-demand-sources'),
            tr(
                `생산 ${powerRate(production)} · 수리 ${powerRate(repair)} · 포탑 ${powerRate(turrets)}`,
                `Production ${powerRate(production)} · Repair ${powerRate(repair)} · Turrets ${powerRate(turrets)}`,
            ),
        );
        const capacity = $('detail-turret-capacity');
        setText(
            capacity,
            tr(
                `완공된 포탑 ${economy.turretCount}기 · 최대 ${powerRate(economy.turretCapacityPerSecond)}`,
                `${economy.turretCount} built turrets · Up to ${powerRate(economy.turretCapacityPerSecond)}`,
            ),
        );
        capacity.hidden = economy.turretCount === 0;
        setText($('detail-power-status'), productionMessage(view));
    }
}
function buildResourceDetails(kind, economy) {
    const parts = kind === 'parts';
    setText(
        $('resource-title'),
        parts
            ? tr('부품은 일꾼이 가져와요', 'Workers bring parts home')
            : tr('전류 수급', 'Power balance'),
    );
    setText(
        $('locate-resource'),
        parts
            ? tr('가까운 부품 보기', 'Show nearby salvage')
            : tr('마을 공급원 보기', 'Show power sources'),
    );
    setText($('resource-production'), tr('자동 생산 보기', 'View production'));
    $('resource-body').innerHTML = parts
        ? `
        <div class="resource-flow"><span>${icon('parts')}<b>${tr('필드 부품', 'Salvage')}</b></span><i>›</i><span>${icon('swarm')}<b>${tr('일꾼 운반', 'Hauling')}</b></span><i>›</i><span>${icon('chip')}<b>${tr('마을 입고', 'Delivery')}</b></span></div>
        <div class="resource-facts"><span>${tr('운반 중', 'In transit')}<b id="detail-parts-in-transit"></b></span><span>${tr('회수 중인 일꾼', 'Working workers')}<b id="detail-working-workers"></b></span></div>
        ${economy.repair !== undefined ? `<p id="reserve-summary"></p>
        <div class="budget-actions"><button type="button" id="reserve-repair"></button>
        <button type="button" id="release-research" hidden>${tr('연구 예약 해제', 'Release research')}</button></div>` : ''}
        <p class="resource-note">${tr('청록 고리 광맥은 다시 차올라요. 금빛 전리품은 마을에 도착하면 입고돼요. 큰 부품은 일꾼 10기가 필요해요.', 'Teal deposits refill. Gold loot must reach the village. Heavy loads need 10 workers.')}</p>`
        : `
        <dl class="power-breakdown">
            <div><dt>${tr('공급', 'Supply')}<small id="detail-power-sources"></small></dt><dd id="detail-power-total"></dd></div>
            <div><dt>${tr('실제 소비', 'Actual use')}<small id="detail-power-window"></small><small id="detail-actual-sources"></small></dt><dd id="detail-power-spent"></dd></div>
            <div><dt>${tr('순증감', 'Net change')}<small id="detail-power-generation"></small></dt><dd id="detail-power-net"></dd></div>
            <div><dt>${tr('요청량', 'Requested')}<small id="detail-demand-sources"></small><small id="detail-turret-capacity" hidden></small></dt><dd id="detail-power-demand"></dd></div>
        </dl>
        <p id="detail-power-status"></p>`;
    const reserve = $('reserve-repair');
    if (reserve) {
        reserve.onclick = () => issue({ type: 'budget', repair: reserve.getAttribute('aria-pressed') !== 'true' });
        $('release-research').onclick = () => issue({ type: 'budget', research: null });
    }
}
function nearbySalvage() {
    const board = usesBoardMinimap() ? null : getWorldMap(state).boards[state.unlockedBoard];
    return state.nodes
        .filter((node) => hasSalvage(node) && (!board || node.x <= board.x + board.w) && sees(node))
        .sort(
            (a, b) =>
                Math.hypot(a.x - state.base.x, a.y - state.base.y) -
                Math.hypot(b.x - state.base.x, b.y - state.base.y),
        );
}
function locateResource() {
    if (resourceFocus === 'parts') {
        const [node] = nearbySalvage();
        if (node) {
            renderer.focus(node.x, node.y, true);
            follow = false;
        } else
            toast(
                tr(
                    '열린 기판에 남은 부품이 없어요. 적을 처치하면 전리품이 생깁니다.',
                    'No salvage remains on the open circuits. Defeat enemies for more loot.',
                ),
            );
    } else if (growthRoutes.includes(activeScreen)) focusVillage();
    else {
        renderer.focusVillage(state);
        follow = false;
    }
    closeResourceDetails();
}
// ---- 첫 원정 안내: 단계 판단은 guide.js, 여기서는 문구와 가리킬 곳을 고른다.
let guide = createGuide();
let guideState = null;
let guidedGrowthRoute = null;
let guideFocus = null;

function syncGuide(current) {
    if (current === guideState) return;
    guideState = current;
    guide = createGuide();
}

function openGuidedGrowth() {
    const id = GUIDE_STEPS[guide.step]?.id;
    if (guidedGrowthRoute === 'fusion') return openFusion('shield');
    const item = guidedGrowthRoute === 'build' ? ({ turret: 'rapidTurret', lab: 'lab', ranged: 'housing', fusion: 'housing' })[id] : undefined;
    if (item === 'rapidTurret' && !multiplayerMode()) return enterPlacement(item);
    navigate(guidedGrowthRoute ?? 'army', item);
}

function updateGrowthAction(route) {
    guidedGrowthRoute = route ?? null;
    const button = $('growth-button');
    const labels = {
        tech: tr('연구', 'Research'),
        build: tr('건설', 'Build'),
        army: tr('유닛', 'Units'),
        fusion: tr('합성', 'Fusion'),
    };
    const label = labels[route] ?? tr('성장', 'Growth');
    setAttribute(button, 'data-guide-route', guidedGrowthRoute ?? '');
    const ready =
        (route == null || route === 'tech') && !button.querySelector('.available-dot').hidden;
    setText(button.querySelector('[data-t="growth"]'), label);
    setAttribute(
        button,
        'aria-label',
        ready ? label + tr(' · 연구 가능', ' · Research available') : label,
    );
}
const visibleElement = (selector) => {
    const el = document.querySelector(selector);
    return el?.checkVisibility({ visibilityProperty: true }) ? el : null;
};
// 성장 패널을 거치는 일: 지금 화면에서 다음에 눌러야 할 것 하나.
function panelTarget(tab, inside) {
    if (!growthRoutes.includes(activeScreen)) return { target: '#growth-button', growthRoute: tab };
    if (activeScreen !== tab) return { target: `[data-tab="${tab}"]` };
    if (tab === 'army' && armyMode !== 'production') return { target: '#army-mode-production' };
    return { target: inside };
}
function researchTarget(id) {
    const node = `#tech-root .tt-node[data-id="${id}"]`;
    const ready = `#tech-root .tt-ready-item[data-id="${id}"]`;
    const buy = '#tech-root .tt-buy:enabled';
    if (document.querySelector(node)?.getAttribute('aria-pressed') === 'true' && visibleElement(buy))
        return panelTarget('tech', buy);
    return panelTarget('tech', visibleElement(ready) ? ready : node);
}
function screenPoint(x, y, z = 20) {
    const point = renderer.worldToScreen(x, y, z);
    const inside =
        point.x > 30 && point.x < innerWidth - 30 && point.y > 130 && point.y < innerHeight - 90;
    return inside ? { x: point.x, y: point.y } : null;
}
function freeCellPoint(type) {
    const shown = displayedWorld();
    if (!shown?.base) return null;
    const def = CONFIG.buildings[type];
    for (let row = state.base.rows - def.h; row >= 0; row--)
        for (let col = 0; col + def.w <= state.base.cols; col++) {
            if (!getBuildPreview(state, type, col, row).ok) continue;
            // Placement uses the tapped cell as the top-left anchor, not the footprint center.
            const spot = getBuildingPosition(shown.base, { col, row, w: 1, h: 1 });
            const point = screenPoint(spot.x, spot.y, renderer.getDeckHeight(shown));
            if (point && document.elementFromPoint(point.x, point.y) === $('world')) return point;
        }
    return null;
}
function guideHuntTarget() {
    const shown = displayedWorld(), base = shown?.base ?? state.base;
    const groups = state.openWorld?.boards?.[getCampaignBoard(state)]?.ecology.groups;
    const lane = getCircuitLane(state);
    const mine = lane && nearbySalvage().find(node => node.deposit != null && node.force === 1);
    let camp = null, distance = Infinity, starterFound = false, best = Infinity;
    for (const u of shown?.units ?? []) {
        if (u.side !== 1 || u.hp <= 0 || (state.openWorld && !campaignVisible(state, u))) continue;
        const d = Math.hypot(u.x - base.x, u.y - base.y);
        if (u.id === guide.huntUnitId) {
            camp = u;
            distance = d;
            break;
        }
        const starter = groups?.[u.spawnOrigin?.groupId]?.classId === OPEN_WORLD.starter.classId;
        const score = mine && starter ? Math.hypot(u.x - mine.x, u.y - mine.y) : d;
        if ((starter && !starterFound) || (starter === starterFound && score < best)) {
            camp = u; distance = d; starterFound = starter; best = score;
        }
    }
    guide.huntUnitId = camp?.id ?? null;
    if (!camp) return null;
    const range = CONFIG.buildings.rapidTurret.weapon.range;
    // Pick exposed ground along the approach, without treating decoration as collision.
    let approach = null;
    if (distance > range * .65) {
        // Keep the opening mine within reach even if the nearest patrol is on its far side.
        const origin = mine ?? base;
        const span = Math.hypot(origin.x - camp.x, origin.y - camp.y);
        for (const fraction of [.75, .8, .65]) {
            const offset = Math.min(range * fraction / Math.max(1, span), .85);
            approach = { x: camp.x + (origin.x - camp.x) * offset, y: camp.y + (origin.y - camp.y) * offset };
            if (!renderer.surfaceDetails?.visibleItems?.some(p => Math.hypot(p.x - approach.x, p.y - approach.y) < 90)) break;
        }
    }
    return { camp, approach };
}
function focusGuideHunt() {
    if (GUIDE_STEPS[guide.step]?.id !== 'hunt' || selectedCommand !== 'move' ||
        activeScreen !== 'play' || scenePaused() || settings.guideOff) return;
    const hunt = guideHuntTarget();
    if (!hunt?.approach) return;
    frameGuidePoints([hunt.approach, hunt.camp]);
}
function frameGuidePoints(targets) {
    setMapOpen(false);
    follow = false;
    const top = Math.max(130, $('guide').getBoundingClientRect().bottom + 8);
    const area = { left: 28, top, width: innerWidth - 56, height: innerHeight - 90 - top };
    const previous = guide.overview?.zoom === renderer.camera.zoom ? guide.overview.previous : renderer.camera.zoom;
    renderer.focusVillage(state, {
        area: area.width > 40 && area.height > 40 ? area : undefined,
        targets,
    });
    guide.overview = { previous, zoom: renderer.camera.zoom };
    renderGuide();
}
function focusGuideParts(includeLoot = false) {
    if (growthRoutes.includes(activeScreen)) closeToPlay();
    let target = null;
    for (const node of nearbySalvage()) {
        if ((!includeLoot && node.deposit == null) || node.force !== 1) continue;
        target = getSalvageApproach(state, node);
        if (target) break;
    }
    if (!target) {
        setMapOpen(true);
        toast(tr('회로 지도에서 광맥이나 적 무리를 찾아요.', 'Look for a deposit or enemy group on the circuit map.'));
        return;
    }
    guide.salvage = { id: target.node.id, tick: state.tick, target };
    frameGuidePoints(target.point ? [target.point, target.node] : [target.node]);
    if (includeLoot) {
        selectCommand('move');
        toast(target.point
            ? tr('부품 옆 빈 땅을 눌러 마을을 옮기세요.', 'Tap the ground near the parts to move there.')
            : tr('일꾼이 회수할 수 있는 거리예요.', 'Workers are within collecting range.'));
    }
}
function guideSalvage() {
    const saved = guide.salvage;
    if (!saved) return null;
    if (saved.tick !== state.tick) {
        const node = state.nodes.find((item) => item.id === saved.id);
        saved.target = node && sees(node) ? getSalvageApproach(state, node) : null;
        saved.tick = state.tick;
    }
    return saved.target;
}
function gatheringGuide(title, cost) {
    const parts = Math.floor(state.resources.parts);
    const balance = tr(`부품 ${parts}/${cost}`, `Parts ${parts}/${cost}`);
    const controls = { title, detail: balance, focusParts: true };
    if (activeScreen !== 'play' || !guide.salvage) return controls;
    if (state.base.target && state.order.type === 'follow') return {
        title: tr('마을이 이동 중이에요', 'Village on the move'),
        detail: balance,
    };
    const salvage = guideSalvage();
    if (!salvage) return controls;
    if (!salvage.point) return {
        title: tr('일꾼이 광맥에서 부품을 회수해요', 'Workers collect parts from the deposit'),
        detail: balance,
    };
    if (selectedCommand !== 'move') return {
        title: tr('마을 이동을 선택하세요', 'Select Village Move'),
        detail: balance,
        target: '#cmd-move',
    };
    const point = screenPoint(salvage.point.x, salvage.point.y, 0);
    return point && document.elementFromPoint(point.x, point.y) === $('world') ? {
        title: tr('광맥 옆 표시로 이동하세요', 'Move to the marker by the deposit'),
        detail: balance + ' · ' + tr('일꾼이 자동으로 회수해요', 'Workers collect automatically'),
        point,
    } : controls;
}
function guideScoutPortal() {
    if (!state.openWorld || getCampaignBoard(state) !== 0 ||
        document.body.classList.contains('map-open') || getPortalTravel(state)) return null;
    return getWorldPortals(state).find(
        (portal) => !portal.locked && !state.openedRegions.includes(portal.to),
    ) ?? null;
}
function showGuideScout() {
    const portal = guideScoutPortal();
    if (!portal) return;
    setMapOpen(true);
    minimap.selectedTo = portal.to;
    updateMapPortalControls();
    const goal = $('map-scout-goal');
    setText(goal, tr('이동하면 만날 병종 · ', 'On arrival · ') + WORLD_ROSTERS[portal.to].map(unitName).join(' / '));
    goal.hidden = false;
}
function setGuidedBuildComplete(kind) {
    guidedBuildComplete = kind;
    const complete = Boolean(kind);
    hoveredCell = null;
    hoverWorld = null;
    $('build-placement').hidden = complete;
    $('guided-build-complete').hidden = !complete;
    if (complete) setText($('guided-build-return'), tr('전장으로', 'Return to battlefield'));
    scheduleVillageFrame();
}
function firstFusionGuide(buildingGuide) {
    const view = guide.view;
    const plan = view?.merges.find(p => p.type === 'shield');
    const gained = Math.max(0, state.stats.partsCollected - guide.harvestStart);
    const victory = gained > 0
        ? tr(`방패병 칩 발견 · 부품 회수 +${gained}`, `Shield chip · +${gained} parts collected`)
        : tr('첫 처치! 방패병 칩 발견', 'First kill! Shield chip found');
    if (!plan?.unlocked) return { title: victory, detail: tr('일꾼이 부품을 회수해요', 'Workers are collecting parts') };
    const needed = plan.recipe.melee;
    const progress = tr(`근거리 ${plan.ready.melee}/${needed} → 방패병 ${plan.count}기`,
        `Melee ${plan.ready.melee}/${needed} → ${plan.count} shields`);
    if (plan.ok) {
        const target = !growthRoutes.includes(activeScreen) ? panelTarget('fusion')
            : activeScreen !== 'army' ? { target: '[data-tab="army"]' }
            : armyMode !== 'merge' ? { target: '#army-mode-merge' }
            : selectedMerge !== plan.type ? { target: '#merge-shield' }
            : { target: '#merge-purchase' };
        return { title: tr('방패병을 합성하세요', 'Fuse shield units'),
            detail: armyMode === 'merge' ? progress : victory,
            ...target };
    }
    if (plan.ownedMaterials.melee >= needed) {
        const rally = visibleElement('#merge-rally') || visibleElement('#sheet-recall') || $('cmd-recall');
        return {
            title: state.recallRemaining > 0 ? tr('복귀한 병력부터 합성할 수 있어요', 'Fuse when units are idle')
                : tr('집결하면 전투 중인 병력이 돌아와요', 'Rally troops for fusion'),
            detail: progress,
            target: '#' + rally.id,
        };
    }
    const { economy } = view;
    if (state.productionPaused) return {
        title: tr('자동 생산을 재개하세요', 'Resume auto-production'), detail: progress,
        ...panelTarget('army', '#production-toggle'),
    };
    if (economy.waitingCode === 'full') {
        const cost = CONFIG.buildings.housing.cost.parts;
        if (state.buildings.some(b => b.type === 'housing' && b.progress < 1))
            return { title: tr('주거동을 짓는 중이에요', 'Building housing'), detail: progress };
        if (state.resources.parts < cost) return gatheringGuide(progress, cost);
        return buildingGuide('housing', tr('주거동으로 정원을 늘리세요', 'Build housing to raise capacity'), progress);
    }
    if (view.targets.find(t => t.type === 'melee')?.count < needed) return {
        title: tr('근거리 생산 비율을 올리세요', 'Raise the melee share'), detail: progress,
        ...panelTarget('army', '#share-melee'),
    };
    if (economy.partsShort > 0 && !view.queue.length && !economy.partsInTransit)
        return gatheringGuide(progress, Math.ceil(state.resources.parts + economy.partsShort));
    return { title: victory, detail: progress };
}
function guideContent(id) {
    if (guidedBuildComplete === 'rapidTurret') return {
        title: tr('속사포 완성', 'Diode gun built'),
        detail: tr('전장에 나가 적 무리를 사냥해요', 'Return to the battlefield to hunt a small group'),
        target: '#guided-build-return',
    };
    const parts = Math.floor(state.resources.parts);
    const gathering = (cost, title = tr('부품이 더 필요해요', 'More parts needed')) => gatheringGuide(title, cost);
    const buildingGuide = (type, title, detail) => {
        const placing = facilityMode === 'place' && selectedBuilding === type;
        return {
            title: placing ? tr('마을의 빈 칸을 누르세요', 'Tap an empty cell in your village') : title,
            detail,
            ...(placing
                ? { target: null }
                : activeScreen === 'build' && facilityMode !== 'build'
                  ? { target: '#facility-mode-build' }
                  : panelTarget('build', selectedBuilding === type ? '#facility-place' : `[data-building="${type}"]`)),
            point: placing && !selectedBuildCell ? freeCellPoint(type) : null,
        };
    };
    if (id === 'turret' || id === 'lab') {
        const type = id === 'turret' ? 'rapidTurret' : 'lab';
        const def = CONFIG.buildings[type];
        const title = id === 'turret' ? tr('속사포를 지으세요', 'Build a diode gun') : tr('연구소를 지으세요', 'Build a lab');
        const detail = id === 'turret' ? tr('부품 100 · 마을에서 자동 공격', '100 parts · automatically attacks from your village')
            : tr('새 병종과 강화를 열어요', 'It unlocks new units and upgrades');
        if (state.buildings.some(b => b.type === type))
            return { title: tr('시설을 짓는 중이에요', 'Construction in progress'), detail };
        if (parts < def.cost.parts) return gathering(def.cost.parts);
        return buildingGuide(type, title, detail);
    }
    if (id === 'hunt') {
        if (growthRoutes.includes(activeScreen)) return {
            title: tr('전장으로 돌아가세요', 'Return to the battlefield'),
            detail: tr('속사포로 작은 적 무리를 사냥해요', 'Hunt a small group with your diode gun'), target: '#close-growth',
        };
        if (selectedCommand !== 'move') return {
            title: tr('마을 이동을 선택하세요', 'Select Village Move'),
            detail: tr('공격타워를 적 무리 가까이 이동해요', 'Move your turret-equipped village toward enemies'), target: '#cmd-move',
        };
        if (state.base.target && state.order.type === 'follow') return {
            title: tr('마을이 이동 중이에요', 'Village on the move'),
            detail: tr('속사포는 사거리 안의 적을 자동 공격해요', 'The diode gun automatically attacks enemies in range'),
        };
        const hunt = guideHuntTarget();
        const point = hunt?.approach && screenPoint(hunt.approach.x, hunt.approach.y, 0);
        const direction = hunt && worldDirection(hunt.camp);
        if (hunt && !hunt.approach) return {
            title: tr('속사포로 적을 사냥하세요', 'Hunt enemies with your diode gun'),
            detail: tr('사거리 안의 적을 자동 공격해요', 'Enemies in range are attacked automatically'),
        };
        return {
            title: tr('작은 적 무리 가까이 이동하세요', 'Move toward a small enemy group'),
            detail: point ? tr('표시된 땅을 누르면 마을이 이동해요', 'Tap the marked ground to move your village')
                : direction ? tr(`${direction.label} · ${direction.distance} · 사냥터 위치 보기`, `${direction.label} · ${direction.distance} · view hunting spot`)
                  : tr('지도에서 주황색 적 표시를 찾아요', 'Find an orange enemy marker on the map'),
            target: !hunt && !document.body.classList.contains('map-open') ? '#minimap-toggle' : null,
            point,
            enemyPoint: point && screenPoint(hunt.camp.x, hunt.camp.y),
            focusHunt: Boolean(hunt?.approach && !point),
        };
    }
    if (id === 'fusion') return firstFusionGuide(buildingGuide);
    if (id === 'expand') {
        const cost = CONFIG.techs.expansion.cost.parts;
        if (parts < cost) return gathering(cost, tr('정원 확장 자동 저축 중 · 광맥을 찾으세요', 'Saving for capacity · find a deposit'));
        const { cap, nextCap } = getExpansionCapacity(state);
        return {
            title: tr('정원 확장을 연구하세요', 'Research population expansion'),
            detail: tr(`병력 상한 ${cap} → ${nextCap} · 부품 ${cost}`, `Unit cap ${cap} → ${nextCap} · ${cost} parts`),
            ...researchTarget('expansion'),
        };
    }
    if (id === 'pulse') {
        const cost = CONFIG.techs.ranged.cost.parts;
        if (parts < cost) return gathering(cost, tr('펄스 사격 연구에 부품이 필요해요', 'Gather parts for Pulse Fire'));
        return {
            title: tr('펄스 사격을 연구하세요', 'Research Pulse Fire'),
            detail: tr(`원거리 생산 해금 · 부품 ${cost}`, `Unlock ranged units · ${cost} parts`),
            ...researchTarget('ranged'),
        };
    }
    if (id === 'ranged') {
        const housing = getRangedHousingStatus(state);
        const occupied = housing.population + housing.reserved;
        if (housing.code === 'building') return {
            title: tr('주거동을 짓는 중이에요', 'Building housing'),
            detail: tr(`완성되면 정원 ${housing.cap} → ${housing.nextCap}`, `Capacity after construction: ${housing.cap} → ${housing.nextCap}`),
            target: growthRoutes.includes(activeScreen) ? '#close-growth' : null,
        };
        if (housing.code === 'limit') return {
            title: tr('병력 정원을 비우세요', 'Free up unit capacity'),
            detail: tr(`정원 ${housing.cap} · 병종 합성으로 자리를 만들어요`, `Capacity ${housing.cap} · fuse units to make room`),
            ...panelTarget('army', '#share-ranged'),
        };
        if (housing.code === 'no-space') {
            const expansion = getVillageExpansion(state);
            if (expansion.code === 'parts')
                return gathering(expansion.cost.parts, tr('마을을 넓힐 부품이 필요해요', 'Gather parts to expand the grid'));
            return {
                title: tr('주거동을 지을 자리가 필요해요', 'Make room for housing'),
                detail: expansion.code === 'space'
                    ? tr('장애물과 마을에서 떨어진 뒤 확장하세요.', 'Move away from obstacles before expanding.')
                    : tr('시설 → 건설에서 마을 격자를 확장하세요.', 'Expand the grid under Facilities → Build.'),
                ...panelTarget('build', facilityMode === 'build' ? '#village-expand' : '#facility-mode-build'),
            };
        }
        if (housing.code === 'housing') {
            if (parts < housing.cost) return gathering(housing.cost, tr('주거동에 부품이 필요해요', 'Gather parts for housing'));
            return buildingGuide('housing',
                tr('주거동을 지으세요', 'Build housing'),
                tr(`정원 ${occupied}/${housing.cap} → ${housing.nextCap} · 부품 ${housing.cost}`,
                    `Capacity ${occupied}/${housing.cap} → ${housing.nextCap} · ${housing.cost} parts`));
        }
        if (housing.rangedQueued)
            return { title: tr('원거리 병사를 생산 중이에요', 'Producing your first ranged unit'), detail: '' };
        if (!state.ratios.ranged)
            return {
                title: tr('원거리 비율을 올리세요', 'Raise the ranged share'),
                detail: tr('다음 생산부터 섞여 나와요', 'New orders include them'),
                ...panelTarget('army', '#share-ranged'),
            };
        if (state.productionPaused) return {
            title: tr('자동 생산을 재개하세요', 'Resume auto-production'),
            detail: tr('빈 정원에서 원거리 병사를 생산해요', 'Use the open capacity to recruit ranged units'),
            ...panelTarget('army', '#production-toggle'),
        };
        const rangedCost = CONFIG.units.ranged.cost.parts;
        if (parts < rangedCost) return gathering(rangedCost, tr('원거리 생산에 부품이 필요해요', 'Gather parts to train ranged units'));
        return { title: tr('원거리 병사를 기다려요', 'Your first ranged unit is coming'), detail: '' };
    }
    return { title: '', detail: '' };
}
function renderGuide() {
    const root = $('guide');
    syncGuide(state);
    const active =
        expeditionMode() &&
        state.status === 'playing' &&
        fieldRoutes.includes(activeScreen) &&
        !modalOpen &&
        !resourceFocus &&
        !settings.guideOff;
    const previous = GUIDE_STEPS[guide.step]?.id;
    const step = active ? advanceGuide(guide, state) : GUIDE_STEPS.length;
    const id = GUIDE_STEPS[step]?.id;
    const finishedBuild = previous === 'turret' ? 'rapidTurret' : previous === 'lab' ? 'lab' : null;
    if (finishedBuild && id && id !== previous && placingFacility() && selectedBuilding === finishedBuild)
        setGuidedBuildComplete(finishedBuild);
    if (guidedBuildComplete && settings.guideOff) setGuidedBuildComplete(null);
    const scout = active && step === GUIDE_STEPS.length && guide.stronghold && activeScreen === 'play'
        ? guideScoutPortal() : null;
    const shown = step < GUIDE_STEPS.length || Boolean(scout);
    const huntFocus = $('guide-hunt-focus');
    const scoutButton = $('guide-scout');
    const advance = $('guide-advance');
    advance.hidden = !scout || guide.stronghold.cleared || !getCircuitLane(state);
    const advancing = !advance.hidden && state.order.type === 'attack' &&
        state.order.x === guide.stronghold.x && state.order.y === guide.stronghold.y;
    if (!advance.hidden) {
        advance.disabled = advancing;
        setText(advance, advancing ? tr('진격 중', 'Advancing') : tr('거점으로 진격', 'Attack gate'));
    }
    scoutButton.hidden = !scout || activeScreen !== 'play';
    if (scout) {
        const name = boardName(CONFIG.boards[scout.to]);
        setText(scoutButton, tr(name + ' 포털', name + ' portal'));
    }
    if (root.hidden === shown) root.hidden = !shown;
    document.body.classList.toggle('guiding', shown);
    if (!shown) {
        guideFocus = null;
        huntFocus.hidden = true;
        if (guidedGrowthRoute !== null) updateGrowthAction(null);
        return;
    }
    const { title, detail, target, point, enemyPoint, growthRoute, focusHunt, focusParts } = id ? guideContent(id) : {
        title: guide.stronghold.cleared
            ? tr('거점 격파! 다음 기판으로 떠나요', 'Gate down! Explore the next board')
            : tr(`◆ ${strongholdLabel(guide.stronghold)} · ${gateReward(guide.stronghold)}`, '◆ Gate · ' + gateReward(guide.stronghold)),
        detail: guide.stronghold.cleared
            ? tr('일꾼이 전리품을 회수하면 출발하세요', 'Let workers collect the loot before leaving')
            : advancing ? tr('호위대가 마을을 지켜요 · 집결로 정지', 'Guards stay behind · Rally to stop')
            : tr('적 코어를 파괴하거나 포털로 바로 갈 수 있어요', 'Break the enemy core or go straight to the portal'),
        target: guide.stronghold.cleared ? '#guide-scout' : advancing ? null :
            advance.hidden ? '#stronghold-direction' : '#guide-advance',
    };
    guideFocus = focusHunt ? focusGuideHunt : focusParts ? focusGuideParts : null;
    huntFocus.hidden = !guideFocus;
    if (focusHunt) setText(huntFocus, tr('사냥터 보기', 'View hunting spot'));
    if (focusParts) setText(huntFocus, tr('부품 획득처 보기', 'Show parts source'));
    if (guidedGrowthRoute !== (growthRoute ?? null)) updateGrowthAction(growthRoute);
    setText($('guide-title'), title);
    setText($('guide-detail'), detail);
    $('guide-count').hidden = !id;
    if (id) setText($('guide-count'), `${step + 1}/${GUIDE_STEPS.length}`);
    setText($('guide-skip'), tr('건너뛰기', 'Skip'));
    const enemyLabel = $('guide-enemy');
    enemyLabel.hidden = !enemyPoint;
    if (enemyPoint) {
        setText(enemyLabel.lastElementChild, tr('적 무리', 'Enemy group'));
        const x = Math.round(enemyPoint.x);
        const y = Math.round(enemyPoint.y - 8);
        enemyLabel.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
    }
    const element = target && visibleElement(target);
    const box = element
        ? element.getBoundingClientRect()
        : point && { x: point.x - 28, y: point.y - 28, width: 56, height: 56 };
    const ring = $('guide-ring');
    ring.hidden = !box;
    if (!box) return;
    ring.style.transform = `translate(${Math.round(box.x - 5)}px, ${Math.round(box.y - 5)}px)`;
    ring.style.width = `${Math.round(box.width + 10)}px`;
    ring.style.height = `${Math.round(box.height + 10)}px`;
}

let multiplayerGuestProfile;
function updateWorldLabels() {
    const root = $('world-labels');
    const visible = !modalOpen && fieldRoutes.includes(activeScreen);
    if (root.hidden === visible) root.hidden = !visible;
    if (!visible) return;

    const frame = ++worldLabels.frame;
    const selectedMarker =
        facilityMode === 'manage' && inspectedBuildingId !== null ? `energy:${inspectedBuildingId}` : null;
    for (const marker of renderer.resourceMarkers(state, multiplayer?.profileForPlayer)) {
        if (!Number.isFinite(marker.x) || !Number.isFinite(marker.y)) continue;
        let label = worldLabels.elements.get(marker.id);
        if (!label) {
            const element = document.createElement('span');
            element.className = `world-label ${marker.kind}`;
            if (marker.kind === 'player-tag') {
                element.classList.toggle('is-self', marker.self);
                const name = document.createElement('bdi');
                name.dir = 'auto';
                element.append(name, document.createElement('b'));
                name.hidden = !marker.profile.nickname;
            } else element.innerHTML = icon(marker.kind === 'stronghold' ? 'flag' : marker.kind === 'portal' ? 'focus' : marker.kind === 'enemy-level' ? 'sword' : marker.kind === 'energy' ? 'energy' : 'parts') + '<b></b>';
            label = { element, text: element.lastElementChild };
            worldLabels.elements.set(marker.id, label);
            root.append(element);
        }
        label.frame = frame;
        if (label.x !== marker.x || label.y !== marker.y) {
            label.x = marker.x;
            label.y = marker.y;
            label.element.style.transform = `translate(${marker.x}px,${marker.y}px) translate(-50%,-100%)`;
        }
        if (marker.kind === 'player-tag') {
            const name = label.element.firstElementChild;
            name.hidden = !marker.profile.nickname;
            setText(name, marker.profile.nickname);
            setText(label.text, marker.profile.tag);
            continue;
        }
        const text = marker.kind === 'stronghold' ? strongholdLabel(marker) : marker.kind === 'enemy-level' ? unitName(marker.type)+' · Lv.'+marker.level : marker.kind === 'portal'
            ? `${boardName(CONFIG.boards[marker.to])}${marker.locked ? tr(' · 잠김', ' · Locked') : ''}`
            : marker.kind === 'energy'
                ? marker.full
                    ? tr('완충', 'Full')
                    : `+${powerRate(marker.rate)}`
                : marker.kind === 'deposit'
                  ? `+${marker.amount}`
                  : marker.kind === 'carry'
                    ? tr(`운반 ${marker.amount}`, `Hauling ${marker.amount}`)
                    : String(marker.amount);
        setText(label.text, text);
        const full = Boolean(marker.full);
        if (label.full !== full) {
            label.full = full;
            label.element.classList.toggle('full', full);
        }
        const selected = marker.id === selectedMarker;
        if (label.selected !== selected) {
            label.selected = selected;
            label.element.classList.toggle('selected', selected);
        }
    }
    for (const [id, label] of worldLabels.elements) {
        if (label.frame === frame) continue;
        label.element.remove();
        worldLabels.elements.delete(id);
    }
}
let activeCommandPulse = null;
function pulseCommand(command) {
    if (settings.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const button =
        (command === 'recall' && visibleElement('#sheet-recall')) ||
        visibleElement('#cmd-' + command);
    const glyph = button?.querySelector('svg');
    if (!glyph) return;
    activeCommandPulse?.cancel();
    activeCommandPulse = glyph.animate?.(
        [{ transform: 'scale(1)' }, { transform: 'scale(1.2)' }, { transform: 'scale(1)' }],
        { duration: 180, easing: 'ease-out' },
    );
}
function pulseResource(kind) {
    if (settings.reducedMotion) return;
    const el = $(kind === 'parts' ? 'parts-info' : 'energy-info');
    el.animate?.(
        [
              { backgroundColor: kind === 'parts' ? '#ffedbb' : '#ccf6eb' },
              { backgroundColor: 'var(--surface)' },
        ],
        {
            duration: 650,
            easing: 'ease-out',
        },
    );
}
// Portal buttons are a view of the existing command and actual travel state, not a second routing system.
function chooseMapPortal(portals) {
    const travel = getPortalTravel(state);
    const chosen = portals.find((p) => p.to === (travel?.to ?? minimap.selectedTo));
    if (chosen) return chosen;
    const rank = (p) => state.openedRegions.includes(p.to) ? 1 : 0;
    return [...portals].sort((a,b) => rank(a)-rank(b) ||
        Math.hypot(a.x-state.base.x,a.y-state.base.y)-Math.hypot(b.x-state.base.x,b.y-state.base.y) || a.to-b.to)[0];
}
function worldDirection(portal) {
    const from = renderer.worldToScreen(state.base.x, state.base.y);
    const to = renderer.worldToScreen(portal.x, portal.y);
    const dx = to.x-from.x, dy = to.y-from.y;
    const degrees = Math.atan2(dx,-dy)*180/Math.PI;
    const labels = settings.language === 'en'
        ? ['N','NE','E','SE','S','SW','W','NW'] : ['↑ 북','↗ 북동','→ 동','↘ 남동','↓ 남','↙ 남서','← 서','↖ 북서'];
    return { degrees, label: labels[(Math.round(degrees/45)+8)%8],
        distance: Math.round(Math.hypot(portal.x-state.base.x,portal.y-state.base.y)) };
}
function strongholdLabel(target) {
    return tr(target.name, boardName(CONFIG.boards[target.boardId]) + ' stronghold');
}
function updateStrongholdControls() {
    const target = state && getRegionalStronghold(state);
    guide.stronghold = target;
    const compass = $('stronghold-direction');
    const button = $('map-stronghold');
    const campaignPlay = activeScreen === 'play' && Boolean(target);
    compass.hidden = !campaignPlay || target.cleared;
    button.hidden = !campaignPlay;
    const advance = $('map-advance');
    advance.hidden = !campaignPlay || target.cleared || !getCircuitLane(state);
    if (!advance.hidden) setText(advance, tr('진격', 'Attack'));
    if (!campaignPlay || !renderer) return;
    const name = strongholdLabel(target);
    const direction = worldDirection(target);
    const status = target.cleared ? tr('격파 완료', 'Defeated') : direction.label + ' · ' + direction.distance.toLocaleString();
    setText($('map-stronghold-name'), '◆ ' + name);
    setText($('map-stronghold-status'), target.cleared ? status : status + ' · ' + gateReward(target));
    setAttribute(button, 'data-cleared', target.cleared);
    if (!target.cleared) {
        $('stronghold-direction-arrow').style.transform = `rotate(${direction.degrees}deg)`;
        setText($('stronghold-direction-label'), tr('거점', 'Goal'));
        compass.title = name + ' · ' + status;
        setAttribute(compass, 'aria-label', compass.title);
    }
}
function advanceOnGate() {
    const target = getRegionalStronghold(state);
    if (!target || target.cleared || !getCircuitLane(state)) return;
    if (scenePaused()) return toast(tr('원정을 계속한 뒤 진격하세요.', 'Resume first to advance.'), true);
    if (!state.units.some(u => u.villageId === 0 && u.hp > 0 && u.type !== 'worker'))
        return toast(tr('먼저 전투 유닛을 생산하세요.', 'Train combat units first.'), true);
    setMapOpen(false);
    selectCommand('attack');
    follow = true;
    issue({ type: 'attack', x: target.x, y: target.y, targetId: target.id });
}
function previewStronghold() {
    const target = getRegionalStronghold(state);
    if (!target) return;
    follow = false;
    if (campaignDiscovered(state, target.x, target.y)) renderer.focus(target.x, target.y, true);
    else {
        focusVillage();
        setText($('map-scout-goal'), tr('◆ 미탐사 지역 · 거점 방향은 지도에 표시돼요.', '◆ Unexplored · Follow the marker on the map.'));
        $('map-scout-goal').hidden = false;
    }
    updateMinimapPose(displayedWorld(), true);
}
function openStrongholdGuide(boardId) {
    if (!state?.openWorld) return;
    if (activeScreen !== 'play') closeToPlay();
    setMapOpen(true);
    const from = getCampaignBoard(state);
    if (from === boardId) {
        previewStronghold();
        return;
    }
    const queue = [{ board: from, next: null }];
    const seen = new Set([from]);
    for (let i = 0; i < queue.length; i++) {
        const { board, next } = queue[i];
        if (board === boardId && next !== null) {
            previewMapPortal(next);
            setText($('map-scout-goal'), tr(`${boardName(CONFIG.boards[boardId])}의 ◆ 거점을 찾아 코어를 파괴하세요.`,
                `Travel to ${boardName(CONFIG.boards[boardId])} and destroy its ◆ stronghold core.`));
            $('map-scout-goal').hidden = false;
            return;
        }
        for (const [a, b] of WORLD_LINKS) {
            const to = a === board ? b : b === board ? a : null;
            if (to === null || seen.has(to)) continue;
            seen.add(to);
            queue.push({ board: to, next: next ?? to });
        }
    }
}
function previewMapPortal(to) {
    const portal = getWorldPortals(state).find((p) => p.to === to);
    if (!portal) return;
    minimap.selectedTo = to;
    follow = false;
    if (campaignDiscovered(state, portal.x, portal.y)) renderer.focus(portal.x, portal.y, true);
    else focusVillage();
    setText($('map-scout-goal'), boardName(CONFIG.boards[to]) + ' · ' + WORLD_ROSTERS[to].map(unitName).join(' / '));
    $('map-scout-goal').hidden = false;
    updateMinimapPose(displayedWorld(), true);
    updateMapPortalControls();
}
function travelToPortal(to) {
    if (!state?.openWorld || !getWorldPortals(state).some((p) => p.to === to && !p.locked)) return;
    if (scenePaused()) {
        toast(tr('원정을 계속한 뒤 이동하세요.', 'Resume the expedition before travelling.'), true);
        return;
    }
    if (activeScreen !== 'play') closeToPlay();
    setMapOpen(false);
    follow = true;
    issue({type:'portal',to});
}
function updateMapPortalControls() {
    const compass = $('map-direction');
    const campaignPlay = !!state?.openWorld && activeScreen === 'play';
    compass.hidden = !campaignPlay;
    if (!campaignPlay || !renderer) return;
    const portals = getWorldPortals(state);
    const travel = getPortalTravel(state);
    if (minimap.portalSource !== state || minimap.portalBoard !== getCampaignBoard(state)) {
        minimap.portalSource = state;
        minimap.portalBoard = getCampaignBoard(state);
        minimap.selectedTo = null;
        minimap.portalKey = null;
    }
    const selected = chooseMapPortal(portals);
    compass.hidden = !selected;
    if (!selected) return;
    const direction = worldDirection(selected);
    $('map-direction-arrow').style.transform = 'rotate('+direction.degrees+'deg)';
    setText($('map-direction-number'), String(selected.to+1).padStart(2,'0'));
    const label = boardName(CONFIG.boards[selected.to])+' · '+direction.label+' · '+direction.distance.toLocaleString();
    setAttribute(compass,'aria-label',tr('포털 지도: ','Portal map: ')+label);
    compass.title = label;
    if (!document.body.classList.contains('map-open')) return;
    const panel = $('map-portal-controls');
    panel.hidden = false;
    for (const [id,value] of [['map-legend-self',tr('아군','Allies')],['map-legend-portal',tr('포털','Portal')],['map-legend-enemy',tr('적 병력·마을','Enemy forces')],['map-legend-resource',tr('광맥','Deposit')],['map-connected-heading',tr('연결된 기판','Connected boards')],['map-home',tr('내 위치','My location')]]) setText($(id),value);
    const key = [minimap.portalBoard,settings.language,portals.map(p=>p.to+':'+p.locked).join(',')].join('/');
    const list = $('map-portal-list');
    if (minimap.portalKey !== key) {
        minimap.portalKey = key;
        list.replaceChildren(...portals.map((p) => {
            const row = document.createElement('div');
            row.className = 'map-portal-row';
            row.dataset.to = p.to;
            const preview = document.createElement('button');
            preview.className = 'map-portal-preview';
            preview.dataset.portalPreview = p.to;
            const name = document.createElement('b');
            name.textContent = boardName(CONFIG.boards[p.to]);
            const details = document.createElement('small');
            preview.append(name,details);
            const go = document.createElement('button');
            go.className = 'map-portal-go';
            go.dataset.portalGo = p.to;
            row.append(preview,go);
            return row;
        }));
    }
    for (const row of list.children) {
        const portal = portals.find((p)=>p.to===Number(row.dataset.to));
        if (!portal) continue;
        const d = worldDirection(portal);
        const moving = travel?.to === portal.to;
        row.dataset.selected = String(selected.to===portal.to);
        setText(row.firstElementChild.lastElementChild, d.label+' · '+d.distance.toLocaleString()+
            (state.openedRegions.includes(portal.to)?' · '+tr('방문','Visited'):''));
        const go = row.lastElementChild;
        setText(go, moving && travel.held ? tr('계속 이동', 'Resume') :
            moving ? (travel.waiting?tr('대기 중','Waiting'):tr('이동 중','Travelling')) : tr('이동','Go'));
        go.disabled = portal.locked || (moving && !travel.held);
        setAttribute(go,'aria-label',boardName(CONFIG.boards[portal.to])+' '+go.textContent);
    }
    for (const marker of $('minimap').querySelectorAll('[data-portal-to]')) {
        const chosen = Number(marker.dataset.portalTo)===selected.to;
        setAttribute(marker,'stroke',chosen?'#fff1aa':'#edfaff');
        setAttribute(marker,'stroke-width',chosen?'1.4':'.7');
    }
}
function buildMinimap(map) {
    let terrain = '';
    const worldMap = getWorldMap(state);
    const boardMap = usesBoardMinimap();
    const scale = (minimap.scale = boardMap ? OPEN_WORLD.fogCell : 20);
    const local = boardMap ? worldMap.boards[0] :
        expeditionMode() ? CONFIG.boards[getCampaignBoard(state)] : null;
    const bounds = local ?? { x: 0, y: 0, w: worldMap.width, h: worldMap.height };
    const space = (minimap.space = createMinimapSpace(renderer.viewport.projection, scale, {
        x: bounds.x, y: bounds.y ?? 0, w: bounds.w, h: bounds.h,
    }));
    setAttribute(map, 'viewBox', minimapViewBox(space.full));
    const markerScale = (minimap.markerScale = Math.max(1, Math.max(space.full.width, space.full.height) / (Math.max(bounds.w, bounds.h) / scale)));
    let labels = '';
    for (const board of local ? [local] : worldMap.boards) {
        const open = board.id <= state.unlockedBoard;
        terrain += `<rect x="${board.x / scale}" y="${(board.y ?? 0) / scale}" width="${board.w / scale}" height="${board.h / scale}" fill="${state.openWorld ? '#182f32' : open ? board.palette ?? '#416b50' : '#2b4d42'}" stroke="${open ? '#9cbf79' : '#56735a'}" stroke-width=".8"/>`;
        if (!boardMap) {
            const p = space.point(board.x + board.w / 2, (board.y ?? 0) + board.h / 2);
            labels += `<text x="${p.x}" y="${p.y}" fill="#c2d4a8" opacity=".45" font-size="6" text-anchor="middle" font-family="sans-serif">0${board.id + 1}</text>`;
        }
    }
    for (const bridge of local ? [] : worldMap.bridges) {
        terrain += `<rect x="${bridge.x / scale}" y="${bridge.y / scale}" width="${bridge.w / scale}" height="${bridge.h / scale}" fill="${bridge.id < state.unlockedBoard ? '#d6b465' : '#68775a'}"/>`;
    }
    if (state.openWorld) {
        terrain += '<path id="minimap-discovered-ground" data-map-discovered fill="' + (local.palette ?? '#416b50') + '"/>';
        if (worldMap.terrainWalls?.length || worldMap.landmarks.some((item) => item.terrainKind)) {
            const walls = worldMap.terrainWalls.map(({ x, y, w, h }) =>
                `<rect x="${x / scale}" y="${y / scale}" width="${w / scale}" height="${h / scale}"/>`);
            const rounds = worldMap.landmarks.filter((item) => item.terrainKind).map(({ x, y, r }) =>
                `<circle cx="${x / scale}" cy="${y / scale}" r="${r / scale}"/>`);
            terrain += '<clipPath id="minimap-terrain-fog"><use href="#minimap-discovered-ground"/></clipPath>' +
                '<g clip-path="url(#minimap-terrain-fog)" fill="#253640" stroke="#a3b4bb" stroke-width=".35">' +
                walls.join('') + rounds.join('') + '</g>';
        }
    }
    let portalMarks = '';
    for (const portal of getWorldPortals(state)) {
        const p = space.point(portal.x, portal.y);
        portalMarks += `<circle data-portal-to="${portal.to}" cx="${p.x}" cy="${p.y}" r="${(state.openWorld ? 3.5 : 3.4) * markerScale}" fill="${portal.locked ? '#7b8c91' : '#b0ecff'}" stroke="#edfaff" stroke-width=".8"/>`;
    }
    // World geometry transforms together. Point markers remain round and upright.
    map.innerHTML = `<g data-map-ground transform="matrix(${space.matrix.join(' ')})">${terrain}</g>
        <g data-map-labels>${labels}</g><g data-map-resources></g><g data-map-enemies></g>
        <g data-map-village><circle r="${(state.openWorld ? 4.5 : 5) * markerScale}" fill="#d8f8b6" opacity=".28"/><circle r="${2.5 * markerScale}" fill="#e7f8c9" stroke="#4a725c" stroke-width=".8"/><path d="M0 -1 L1 0 L0 1Z" fill="#ffd477" data-map-heading/></g>
        <polygon data-map-camera fill="#ebeedb" fill-opacity=".08" stroke="#ebeedb" stroke-opacity=".95" stroke-width="1.2" vector-effect="non-scaling-stroke"/>
        <g data-map-portals>${portalMarks}</g>
        <g data-map-stronghold visibility="hidden"><path d="M0 -1 L1 0 L0 1 L-1 0Z" stroke="#fff1aa" stroke-width=".35" fill="#b86b22"/><path data-stronghold-check d="M-.48 0 L-.13 .4 L.5 -.4" stroke="#fff" stroke-width=".22" fill="none" visibility="hidden"/><title></title></g>`;
    minimap.source = state;
    minimap.board = minimapBoardId();
    minimap.map = worldMap;
    minimap.unlock = state.unlockedBoard;
    minimap.mode = state.mode;
    minimap.discovered = map.querySelector('[data-map-discovered]');
    minimap.discoveryKey = null;
    minimap.language = settings.language;
    minimap.enemyGroup = map.querySelector('[data-map-enemies]');
    minimap.resources = map.querySelector('[data-map-resources]');
    minimap.village = map.querySelector('[data-map-village]');
    minimap.camera = map.querySelector('[data-map-camera]');
    minimap.stronghold = map.querySelector('[data-map-stronghold]');
}
const RESOURCE_DISCOVERY_RADIUS = 850;
function discoverMapResources(shown = displayedWorld()) {
    if (!shown?.base || state.openWorld) return;
    const previous = minimap.knownResources.get(state);
    const known = new Set();
    // Preserve exploration across boards; keep delayed removals until their displayed end.
    for (const node of state.nodes)
        if (previous?.has(node.id) && presentSalvage(node)) known.add(node.id);
    for (const node of shown.nodes) {
        if (!presentSalvage(node)) continue;
        if (previous?.has(node.id) ||
            (shown.base.x - node.x) ** 2 + (shown.base.y - node.y) ** 2 <= RESOURCE_DISCOVERY_RADIUS ** 2)
            known.add(node.id);
    }
    minimap.knownResources.set(state, known);
}
function drawMinimapResources(shown) {
    const known = minimap.knownResources.get(state);
    const group = minimap.resources;
    const local = usesBoardMinimap() && !document.body.classList.contains('map-open');
    let index = 0;
    const nodes=state.openWorld?[...shown.nodes.filter(n=>n.deposit===undefined),...state.nodes.filter(n=>n.deposit!==undefined&&campaignDiscovered(state,n.x,n.y))]:shown.nodes;
    for (const node of nodes) {
        const deposit = node.deposit !== undefined;
        if (!presentSalvage(node) || (!state.openWorld && !known?.has(node.id))) continue;
        let mark = group.children[index++];
        if (!mark) {
            mark = document.createElementNS(SVG_NS, 'rect');
            group.append(mark);
        }
        const size = (node.force > 1 || deposit ? 4 : 2.5) * (local ? .4 : 1) * minimap.markerScale;
        const p = minimap.space.point(node.x, node.y);
        setAttribute(mark, 'x', p.x - size / 2);
        setAttribute(mark, 'y', p.y - size / 2);
        setAttribute(mark, 'width', size);
        setAttribute(mark, 'height', size);
        setAttribute(mark, 'fill', deposit ? '#7ff0d6' : '#ebdba5');
    }
    while (group.children.length > index) group.lastElementChild.remove();
}
function updateMinimap() {
    if (!minimap.visible || !state || activeScreen === 'main') return;
    const shown = displayedWorld();
    if (!shown?.base) return;
    const onlinePlayers = multiplayerMode() ? new Set(state.multiplayer.players.map(p=>p.villageId)) : null;
    if (minimap.source !== state || minimap.board !== minimapBoardId() || minimap.unlock !== state.unlockedBoard || minimap.mode !== state.mode || minimap.language !== settings.language)
        buildMinimap($('minimap'));
    if(state.openWorld&&minimap.discovered){
        const words=state.openWorld.boards[getCampaignBoard(state)].ecology.discovered;
        const key=words.join(',');
        if(key!==minimap.discoveryKey){
            minimap.discoveryKey=key;
            const n=OPEN_WORLD.boardSize/OPEN_WORLD.fogCell, segments=[];
            for(let y=0;y<n;y++){
                let start=-1;
                for(let x=0;x<=n;x++){
                    const bit=y*n+x, visited=x<n&&!!(words[bit>>>5]&(1<<(bit&31)));
                    if(visited&&start<0)start=x;
                    if(!visited&&start>=0){segments.push('M'+start+' '+y+'h'+(x-start)+'v1h-'+(x-start)+'z');start=-1;}
                }
            }
            setAttribute(minimap.discovered,'d',segments.join(''));
        }
    }
    discoverMapResources(shown);
    drawMinimapResources(shown);
    const group = minimap.enemyGroup;
    const local = usesBoardMinimap() && !document.body.classList.contains('map-open');
    let index = 0;
    const markEnemy = (x, y, radius, fill, opacity) => {
        let dot = group.children[index++];
        if (!dot) {
            dot = document.createElementNS(SVG_NS, 'circle');
            group.append(dot);
        }
        const p = minimap.space.point(x, y);
        setAttribute(dot, 'cx', p.x);
        setAttribute(dot, 'cy', p.y);
        setAttribute(dot, 'r', radius * minimap.markerScale * (local ? .4 : 1));
        setAttribute(dot, 'fill', fill);
        setAttribute(dot, 'opacity', opacity);
    };
    const hostileChunks = hasBoardEcology(state) ? new Map() : null;
    for (const unit of shown.units) {
        if (unit.hp <= 0 || unit.board > state.unlockedBoard) continue;
        if (onlinePlayers?.has(unit.villageId)) {
            const fill = unit.villageId === shown.localVillageId ? '#a7dcf5' : '#dd8f85';
            markEnemy(unit.x, unit.y, 1, fill, 0.8);
        } else if (unit.side === 1 && hostileChunks) {
            const key = chunkAt(unit.x, unit.y);
            const entry = hostileChunks.get(key) ?? { x: 0, y: 0, count: 0 };
            entry.x += unit.x;
            entry.y += unit.y;
            entry.count++;
            hostileChunks.set(key, entry);
        } else if (unit.side === 1) {
            markEnemy(unit.x, unit.y, 1, '#dd8f85', 0.8);
        }
    }
    if (hostileChunks) for (const entry of hostileChunks.values())
        markEnemy(entry.x / entry.count, entry.y / entry.count, 1.5, '#dd8f85', 0.8);
    const discovered = state.openWorld ? null
        : new Set(state.villages.filter((v) => v.discovered).map((v) => v.id));
    const stronghold = getRegionalStronghold(state);
    for (const village of shown.villages) {
        if (village.id === stronghold?.id || village.id === shown.localVillageId || village.base.hp <= 0 ||
            (discovered && !discovered.has(village.id))) continue;
        const fill = onlinePlayers?.has(village.id) ? '#dd8f85' : '#f0a279';
        markEnemy(village.base.x, village.base.y, 4, fill, 1);
    }
    if (state.openWorld) for (const {village} of state.openWorld.boards[getCampaignBoard(state)].ecology.dormantVillages) {
        if (village.id !== stronghold?.id && village.discovered && village.base.hp > 0)
            markEnemy(village.base.x,village.base.y,4,'#f0a279',.55);
    }
    while (group.children.length > index) group.lastElementChild.remove();
    updateMinimapPose(shown, true);
}
function updateStrongholdMarker(box, expanded) {
    const marker = minimap.stronghold;
    if (!marker) return;
    const target = getRegionalStronghold(state);
    if (!target) {
        setAttribute(marker, 'visibility', 'hidden');
        return;
    }
    const point = minimap.space.point(target.x, target.y);
    const scale = (expanded ? 4 : 2.5) * minimap.markerScale;
    const margin = scale * 1.4;
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const dx = point.x - cx, dy = point.y - cy;
    const t = Math.min(1, Math.max(0, box.width / 2 - margin) / Math.abs(dx),
        Math.max(0, box.height / 2 - margin) / Math.abs(dy));
    const outside = t < 1;
    if (target.cleared && outside && !expanded) {
        setAttribute(marker, 'visibility', 'hidden');
        return;
    }
    const x = cx + dx * t, y = cy + dy * t;
    setAttribute(marker, 'visibility', 'visible');
    setAttribute(marker, 'transform', `translate(${x} ${y}) scale(${scale})`);
    setAttribute(marker, 'data-offscreen', outside);
    setAttribute(marker, 'data-cleared', target.cleared);
    setAttribute(marker.firstElementChild, 'fill', target.cleared ? '#278b65' : '#b86b22');
    setAttribute(marker.children[1], 'visibility', target.cleared ? 'visible' : 'hidden');
    setText(marker.lastElementChild, strongholdLabel(target) + (target.cleared ? tr(' · 격파 완료', ' · Defeated') : ''));
}
function updateMinimapPose(shown, updateView = false) {
    if (!minimap.visible || activeScreen === 'main' || !shown?.base) return;
    // The first visible presentation can arrive after the resize callback
    // but before the next throttled HUD refresh, including a portal transfer.
    if (!minimap.space || minimap.source !== state || minimap.board !== minimapBoardId()) {
        if (!updateView) updateMinimap();
        return;
    }
    const space = minimap.space;
    const p = space.point(shown.base.x, shown.base.y);
    setAttribute(minimap.village, 'transform', `translate(${p.x.toFixed(4)} ${p.y.toFixed(4)})`);
    const heading=villageHeading(shown.base);
    const q=space.point(shown.base.x+Math.cos(heading)*100,shown.base.y+Math.sin(heading)*100);
    const angle=Math.atan2(q.y-p.y,q.x-p.x)*180/Math.PI;
    const markerSize=(document.body.classList.contains('map-open')?4.5:2)*minimap.markerScale;
    setAttribute(minimap.village.children[2],'transform',`rotate(${angle}) translate(${markerSize} 0) scale(${markerSize*.75})`);
    const expanded = document.body.classList.contains('map-open');
    if (updateView && usesBoardMinimap()) {
        // Fit the existing 8,000-world-unit neighborhood without distorting its projection.
        const center = follow ? shown.base : renderer.camera;
        const box = expanded ? space.full : space.compact(center, OPEN_WORLD.activeRadius * 4);
        setAttribute($('minimap'), 'viewBox', minimapViewBox(box));
        updateStrongholdMarker(box, expanded);
        for (const portal of $('minimap').querySelectorAll('[data-portal-to]'))
            setAttribute(portal, 'r', (expanded ? 3.5 : 1.25) * minimap.markerScale);
        const marker = minimap.village.children;
        setAttribute(marker[0], 'r', (expanded ? 4.5 : 2) * minimap.markerScale);
        setAttribute(marker[1], 'r', (expanded ? 2.5 : 1.15) * minimap.markerScale);
    }
    const points = space.cameraPoints(renderer.viewport);
    setAttribute(minimap.camera, 'points', points.map(({ x, y }) => x.toFixed(4) + ',' + y.toFixed(4)).join(' '));
}
function observeMinimap() {
    // The stylesheet controls when the map is visible. The HUD never queries layout.
    const observer = new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect;
        const visible = width > 0 && height > 0;
        if (visible === minimap.visible) return;
        minimap.visible = visible;
        // The SVG already has its CSS size here. Populate it before the first
        // paint instead of waiting for a second animation frame.
        if (visible) updateMinimap();
    });
    observer.observe($('minimap'));
}
// 병사·건물 그림은 한 번 만들어 두고, 화면을 다시 그릴 때마다 같은 것을 붙인다.
let pictures = null;
function fillPictures() {
    pictures ??= menuPictures();
    pictures.then((made) => {
        for (const image of document.querySelectorAll('img[data-art]')) {
            const [group, type] = image.dataset.art.split(':');
            if (image.getAttribute('src') !== made[group][type]) image.src = made[group][type];
        }
    });
}
const UNIT_TYPES = [...BASIC_TYPES].sort();

function buildArmyUI() {
    if (armyKey === settings.language) return;
    armyKey = settings.language;
    $('ratio-rows').innerHTML = UNIT_TYPES.map(
        (type) => `<div class="unit-row" id="unit-${type}">
            <button class="unit-art" data-about="${type}" aria-label="${unitName(type)}"><img data-art="units:${type}" alt=""></button>
            <label for="share-${type}">${unitName(type)}<small class="unit-level" id="progress-${type}"></small></label>
            <input id="share-${type}" type="range" min="0" max="100" value="0" data-unit="${type}" aria-describedby="count-${type}">
            <output id="ratio-${type}" for="share-${type}">0%</output>
            <span class="unit-count" id="count-${type}"></span>
        </div>`,
    ).join('');
    $('merge-cards').innerHTML = Object.keys(RECIPES)
        .map(
            (type) => `<button class="merge-tile" id="merge-${type}" data-merge="${type}" aria-describedby="materials-${type}">
            <b class="merge-owned" id="owned-${type}"></b>
            <span class="merge-level" id="progress-${type}"></span>
            <img data-art="units:${type}" alt="">
            <span class="merge-name">${unitName(type)}</span>
            <small id="materials-${type}"></small>
        </button>`,
        )
        .join('') + '<div id="merge-contribution" hidden></div>';
    setText($('merge-hint'), '');
    fillPictures();
}
function unitDescription(type) {
    return descFor(type === 'repair' ? 'repairUnit' : type, CONFIG.units[type]);
}
function changeUnitShare(type, value) {
    const { unlockedTypes, workforceMinRatio } = getView(state);
    if (!unlockedTypes.includes(type)) return;
    const current =
        pending.findLast((command) => command.type === 'ratios')?.values ?? state.ratios;
    const others = unlockedTypes.filter((key) => key !== type);
    if (!others.length) return;
    const minimums = { melee: 0, ranged: 0, worker: workforceMinRatio };
    const otherTotal = others.reduce(
        (sum, key) => sum + Math.max(0, current[key] - minimums[key]),
        0,
    );
    const otherMinimum = others.reduce((sum, key) => sum + minimums[key], 0);
    const available = 100 - value - otherMinimum;
    let remaining = available;
    const values = Object.fromEntries(
        others.map((key, index) => {
            const ratio = otherTotal
                ? Math.max(0, current[key] - minimums[key]) / otherTotal
                : 1 / others.length;
            const share = index === others.length - 1 ? remaining : Math.round(available * ratio);
            remaining -= share;
            return [key, minimums[key] + share];
        }),
    );
    values[type] = Math.max(minimums[type], value);
    const queued = pending.findLast((command) => command.type === 'ratios');
    if (queued) queued.values = values;
    else issue({ type: 'ratios', values });
    for (const key of unlockedTypes) {
        const ratio = Math.round(values[key]);
        $('share-' + key).value = ratio;
        setText($('ratio-' + key), ratio + '%');
    }
    lastHUDMs = 0;
}
function unitProgressText(type) {
    const p = getUnitProgress(state, type);
    return p.unlocked ? 'Lv.' + p.level + ' ' + p.xp + '/' + p.next : tr('미발견', 'Undiscovered');
}
function canPromote(group) {
    return group.ready >= UNIT_LEVEL.fusionMaterials && group.rank < UNIT_LEVEL.maxLevel;
}
// Choose only on entry. Live production must never switch a recipe under the pointer.
function preferredFusion() {
    const { merges } = getView(state);
    const discovered = merges.filter(merge => merge.unlocked);
    const ready = discovered.find(merge => merge.ok || getFusionGroups(state, merge.type).some(canPromote));
    return (ready ?? discovered[0] ?? merges[0]).type;
}
function openFusion(type = preferredFusion()) {
    navigation.navigate({ screen: 'army', item: type, query: { mode: 'merge' } });
}
const fusionRoles = {
    artillery: ['범위 밀쳐내기', 'Area knockback'],
    piercer: ['일직선 관통', 'Pierces lines'],
    charger: ['돌진 밀쳐내기', 'Charge knockback'],
    electric: ['연쇄 전격', 'Chain lightning'],
    repair: ['아군·코어 수리', 'Unit and core repair'],
    bomber: ['연쇄 폭발', 'Chain explosions'],
};
function fusionRole(type) {
    return type === 'shield'
        ? trainingDescription(type, state.upgrades[unitTrainingId(type)] ?? 0, settings.language)
        : tr(...fusionRoles[type]);
}
function mergeMaterials(merge) {
    return Object.entries(merge.recipe).map(([type, required]) => {
        const ready = merge.ready[type] ?? 0;
        const owned = merge.ownedMaterials[type] ?? ready;
        const total = owned !== ready ? tr(' (보유 ' + owned + ')', ' (own ' + owned + ')') : '';
        return unitName(type) + ' ' + ready + '/' + required + total;
    }).join(' · ');
}
function fusionHint(merge) {
    if (merge.populationBlocked) return tr('인구 공간을 먼저 확보하세요', 'Free up population first');
    const needs = Object.entries(merge.recipe);
    const short = needs.find(([type, n]) => merge.ownedMaterials[type] < n);
    if (short) {
        const [type, n] = short;
        const count = n - merge.ownedMaterials[type];
        return tr(unitName(type) + ' ' + count + '기 더 생산하세요', 'Train ' + count + ' more ' + unitName(type));
    }
    if (merge.recipe.worker && merge.ownedMaterials.worker - merge.recipe.worker < merge.workerFloor)
        return tr('필수 일꾼 ' + merge.workerFloor + '기 유지 · 일꾼을 더 생산하세요',
            'Keep ' + merge.workerFloor + ' workers · train more');
    return tr('전투·작업 중 제외 · 집결하면 이동을 멈춰요', 'Busy units excluded · rally stops travel');
}
function populationChange(freed) {
    return freed >= 0 ? tr('인구 ' + freed + '칸 확보', freed + ' population freed')
        : tr('인구 ' + (-freed) + '기 사용', (-freed) + ' population used');
}
function updateMergeCards(merges, distribution) {
    for (const merge of merges) {
        const { type, unlocked, owned, ok } = merge;
        const tile = $('merge-' + type);
        const ready = distribution.get(type).some(canPromote);
        tile.classList.toggle('locked', !unlocked);
        tile.classList.toggle('ready', unlocked && (ok || ready));
        setAttribute(tile, 'aria-pressed', type === selectedMerge);
        setText($('owned-' + type), String(owned));
        setText($('progress-' + type), unlocked ? rankLabel(getUnitProgress(state, type).level) : '?');
        setText($('materials-' + type), !unlocked ? tr('미발견', 'Locked') : ready ? tr('승급 가능', 'Promote') : ok ? tr('생성 가능', 'Create') : '');
        setAttribute(tile, 'aria-label', unitName(type) + ' · ' + unitProgressText(type) + ' · ' + owned);
    }
}
function updateFusionContribution(type) {
    const el = $('merge-contribution');
    const report = getBattleReport(state);
    const support = type === 'shield' ? report?.blocked : type === 'repair' ? report?.healed : 0;
    const value = support || report?.damage.get(type);
    el.hidden = !value;
    if (!value) return;
    const metric = !support ? tr('피해', 'Damage') :
        type === 'shield' ? tr('차단', 'Blocked') : tr('회복', 'Restored');
    setText(el, tr('이번 접속 ', 'Session ') + metric + '\n' +
        Math.round(value).toLocaleString(settings.language));
}
function updateFusionPanel(merges) {
    const distribution = new Map(merges.map(merge => [merge.type, getFusionGroups(state, merge.type)]));
    updateMergeCards(merges, distribution);
    const merge = merges.find(p => p.type === selectedMerge);
    if (!merge) return;
    updateFusionContribution(selectedMerge);
    const groups = distribution.get(selectedMerge);
    const { unlocked, owned } = merge;
    const eligible = groups.find(canPromote);
    if (fusionUI.rank === null || (fusionUI.rank > 0 && !groups.some(g => g.rank === fusionUI.rank)))
        fusionUI.rank = merge.ok ? 0 : eligible?.rank ?? 0;
    const rank = fusionUI.rank;
    const plan = rank > 0 ? getFusionPlan(state, selectedMerge, rank) : null;
    fusionUI.plan = plan;
    fusionUI.locked = !unlocked;
    setText($('merge-name'), unitName(selectedMerge) + ' · ' +
        (unlocked ? tr('칩 ', 'Chip ') : '') + unitProgressText(selectedMerge) + ' · ' + tr('보유 ', 'Owned ') + owned);
    // Lv.0 represents complete recipe batches, not an owned unit rank.
    const batches = tr(merge.possible + '회', merge.possible === 1 ? '1 batch' : merge.possible + ' batches');
    const levels = [{ level: 0, count: merge.possible, quantity: batches },
        ...groups.map(g => ({ level: g.rank, count: g.count, quantity: tr(g.count + '기', '×' + g.count) }))];
    refreshLevelDistribution(levels, rank, 'merge-level-bar',
        level => level ? rankLabel(level) : tr('기본 합성', 'Fuse'), selectedMerge);
    const pendingMerge = pending.some(command => command.type === 'merge');
    const buy = $('merge-purchase');
    const rally = $('merge-rally');
    const canRally = plan
        ? plan.code === 'short' && groups.find(g => g.rank === rank)?.count >= UNIT_LEVEL.fusionMaterials
        : !merge.ok && !merge.populationBlocked && Object.entries(merge.recipe).every(([type, need]) =>
            merge.ownedMaterials[type] >= need + (type === 'worker' ? merge.workerFloor : 0));
    rally.hidden = !unlocked || !canRally;
    rally.disabled = scenePaused() || state.recallRemaining > 0;
    setText(rally, state.recallRemaining > 0 ? tr('집결 중', 'Rallying') : tr('집결', 'Rally'));
    let effect = '', note = '', action = '', result = '';
    if (!unlocked) {
        effect = unitDescription(selectedMerge);
        note = tr('적 처치 보상으로 병종 칩을 발견하세요.', 'Discover this unit chip by defeating enemies.');
        action = tr('발견 조건 보기', 'View discovery');
        buy.disabled = false;
    } else if (rank === 0) {
        const materials = Object.values(merge.recipe).reduce((n, v) => n + v, 0);
        effect = tr('가용 ', 'Ready ') + mergeMaterials(merge);
        note = merge.ok
            ? fusionRole(selectedMerge) + ' · ' + tr('평균 최대 HP ', 'Avg max HP ') +
                Math.round(merge.inputHp / materials) + '→' + Math.round(merge.outputHp)
            : fusionHint(merge);
        action = tr(merge.count + '기 합성', 'Fuse ' + merge.count);
        result = merge.ok ? populationChange(materials - merge.count) : fusionRole(selectedMerge);
        buy.disabled = pendingMerge || !merge.ok;
    } else {
        const stat = selectedMerge === 'repair' ? tr('수리', 'Heal') : CONFIG.units[selectedMerge].special
            ? tr('주력 피해', 'Main damage') : tr('공격력', 'Damage');
        const n = v => v.toLocaleString(settings.language, { maximumFractionDigits: 2 });
        if (plan.before && plan.after)
            effect = tr('기당 HP ', 'Per unit HP ') + n(plan.before.hp) + '→' + n(plan.after.hp) +
                ' · ' + stat + ' ' + n(plan.before.value) + '→' + n(plan.after.value) +
                tr(' · 크기 ×', ' · Size ×') + plan.before.size + '→×' + plan.after.size;
        note = plan.ok ? populationChange(plan.freed) + ' · ' + tr('합성 부대 최대 HP 합계 ', 'Total max HP ') +
                n(plan.before.hp * plan.consumed) + '→' + n(plan.after.hp * plan.count)
            : plan.code === 'limit' ? tr('수치 안전 상한', 'Rank limit')
            : tr('합성 가능 ', 'Ready ') + plan.ready + '/' + UNIT_LEVEL.fusionMaterials + ' · ' +
                tr('보유 ', 'Owned ') + (groups.find(g => g.rank === rank)?.count ?? 0) + ' · ' +
                tr('전투·작업 중 제외', 'Busy units excluded');
        action = plan.ok ? tr(plan.count + '기로 합성', 'Fuse into ' + plan.count) : tr('합성 불가', 'Unavailable');
        result = plan.ok ? rankLabel(rank) + ' ×' + plan.consumed + ' → ' + rankLabel(rank + 1) + ' ×' + plan.count : rankLabel(rank) + ' → ' + rankLabel(rank + 1);
        buy.disabled = pendingMerge || !plan.ok;
    }
    setText($('merge-effect'), effect);
    setText($('merge-hint'), note);
    setText($('merge-action'), action);
    setText($('merge-result'), result);
}
function updateArmy(view) {
    buildArmyUI();
    $('army-production').hidden = armyMode !== 'production';
    $('army-merge').hidden = armyMode !== 'merge';
    setText($('army-mode-production'), tr('생산', 'Production'));
    setText($('army-mode-merge'), tr('합성', 'Fusion') + ' ' +
        view.merges.filter(merge => merge.unlocked).length + '/' + view.merges.length);
    setAttribute($('army-mode-production'), 'aria-pressed', armyMode === 'production');
    setAttribute($('army-mode-merge'), 'aria-pressed', armyMode === 'merge');
    if (armyMode === 'merge') {
        updateFusionPanel(view.merges);
        return;
    }
    const pendingRatios = pending.findLast((command) => command.type === 'ratios')?.values;
    for (const type of UNIT_TYPES) {
        const input = $('share-' + type);
        const ratio = Math.round(pendingRatios?.[type] ?? state.ratios[type]);
        input.min = type === 'worker' ? view.workforceMinRatio : 0;
        input.max = type === 'worker' ? 100 : 100 - view.workforceMinRatio;
        const open = view.unlockedTypes.includes(type);
        input.disabled = !open;
        if (Number(input.value) !== ratio) input.value = ratio;
        setText($('ratio-' + type), ratio + '%');
        setText($('progress-' + type), unitProgressText(type));
        const target = view.targets.find((item) => item.type === type)?.count ?? 0;
        setText(
            $('count-' + type),
            open ? `${view.counts[type]}→${target}` : tr('연구 필요', 'Research'),
        );
        setAttribute(input, 'aria-valuetext', tr(
            `${ratio}% · 현재 ${view.counts[type]}기, 목표 ${target}기`,
            `${ratio}% · ${view.counts[type]} now, target ${target}`,
        ));
    }
    setText($('production-note'), tr(
        '현재 → 목표 · 초과 병력은 그대로 유지돼요',
        'Now → target · surplus units stay',
    ));
    const productionAction = state.productionPaused
        ? tr('생산 재개', 'Resume')
        : tr('생산 중지', 'Pause');
    setText($('production-action'), productionAction);
    const productionIcon = $('production-icon');
    const actionIcon = state.productionPaused ? 'play' : 'pause';
    if (productionIcon.dataset.icon !== actionIcon) {
        productionIcon.dataset.icon = actionIcon;
        setIcon('production-icon', actionIcon);
    }
    const q = view.queue[0];
    setText(
        $('production-status'),
        q && !state.productionPaused
            ? tr(`${unitName(q.type)} 생산 중`, `Producing ${unitName(q.type)}`)
            : productionMessage(view),
    );
    const width = q ? `${Math.min(100, (1 - q.remainingMs / q.durationMs) * 100)}%` : '0%';
    const progress = $('queue-progress').style;
    if (progress.width !== width) progress.width = width;
}
// 건물이 하는 일을 글 대신 그림 기호로 먼저 알아보게 한다.
const FX_ICON = (body) =>
    `<svg viewBox="0 0 34 20" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const fxMan = (x) =>
    `<circle cx="${x}" cy="6" r="3.6" fill="#2f6fb5"/><path d="M${x - 5} 18c0-8 10-8 10 0z" fill="#2f6fb5"/>`;
const fxFoe = (x, y) => `<circle cx="${x}" cy="${y}" r="3" fill="#c8434f"/>`;
const fxPlus = (x) => `<path d="M${x} 6v8M${x - 4} 10h8" stroke="#2c7a4b" stroke-width="2.6"/>`;
const FACILITY_FX = {
    generator: {
        icon: FX_ICON('<path d="M14 2 8 11h5l-2 7 7-10h-5z" fill="#f2b32c"/>' + fxPlus(26)),
        tag: ['+5/초', '+5/s'],
        about: ['전류를 만들고 저장 상한이 늘어요', 'Makes power and raises storage'],
    },
    factory: {
        icon: FX_ICON(fxMan(7) + '<path d="M14 11h6m-3-3 3 3-3 3" stroke="#44594c"/>' + fxMan(27)),
        tag: ['+1 동시', '+1 line'],
        about: ['병사를 하나 더 동시에 뽑아요', 'Builds one more unit at a time'],
    },
    housing: {
        icon: FX_ICON(fxMan(7) + fxMan(17) + fxPlus(29)),
        tag: ['+25명', '+25'],
        about: ['거느릴 수 있는 병력이 늘어요', 'More units can follow you'],
    },
    lab: {
        icon: FX_ICON(
            '<path d="M13 2h8M15 2v6l-5 8c-1 1 0 2 1 2h12c1 0 2-1 1-2l-5-8V2" stroke="#3d6c9c"/><path d="M12.5 14h9l2 3h-13z" fill="#7fc3e8"/>',
        ),
        tag: ['연구', 'Research'],
        about: ['새 병종과 강화를 열어요', 'Unlocks units and upgrades'],
    },
    repair: {
        icon: FX_ICON(
            '<path d="M17 18C7 12 8 3 13 3c2 0 4 2 4 4 0-2 2-4 4-4 5 0 6 9-4 15z" fill="#e4707a"/><path d="M17 7v7M13.5 10.5h7" stroke="#fff"/>',
        ),
        tag: ['수리', 'Repair'],
        about: ['가까운 코어와 병사를 고쳐요', 'Repairs the core and nearby units'],
    },
    rapidTurret: {
        icon: FX_ICON('<path d="M2 6h9M2 10h15M2 14h9" stroke="#44594c"/>' + fxFoe(26, 10)),
        tag: ['한 명', 'Single'],
        about: ['적 한 명씩 빠르게 쏴요', 'Fires fast at one enemy'],
    },
    capacitorTurret: {
        icon: FX_ICON(
            '<path d="M2 15C7 3 14 3 19 8" stroke="#44594c"/><circle cx="24" cy="11" r="8.5" stroke="#d9822b" stroke-dasharray="3 3"/>' +
                fxFoe(21, 9) +
                fxFoe(27, 10) +
                fxFoe(24, 15),
        ),
        tag: ['범위', 'Area'],
        about: ['멀리 있는 무리를 한꺼번에 때려요', 'Shells a distant group'],
    },
    coilTurret: {
        icon: FX_ICON(
            '<path d="m2 9 7-5 3 9 9-7 1 8 8-3" stroke="#6a55d8"/>' +
                fxFoe(12, 13) +
                fxFoe(22, 15) +
                fxFoe(31, 11),
        ),
        tag: ['연쇄·감속', 'Chain'],
        about: ['번개가 옮겨 가며 느리게 해요', 'Lightning jumps and slows'],
    },
};
const FACILITY_ORDER = Object.keys(FACILITY_FX);
let facilityLanguage = null;

function buildConstructionUI() {
    if (facilityLanguage === settings.language) return;
    facilityLanguage = settings.language;
    $('building-options').innerHTML = FACILITY_ORDER.map((type) => {
        const def = CONFIG.buildings[type];
        return `<button class="building-option" data-building="${type}" aria-pressed="false">
            <span class="building-cost">${icon('parts')}${def.cost.parts}</span>
            <span class="facility-owned"></span>
            ${def.tech ? `<span class="facility-lock" aria-label="${tr('잠김', 'Locked')}" hidden>${icon('lock')}</span>` : ''}
            <img data-art="buildings:${type}" alt="">
            <b>${nameFor(type, def)}</b>
            <span class="fx">${FACILITY_FX[type].icon}${tr(...FACILITY_FX[type].tag)}</span>
        </button>`;
    }).join('');
    fillPictures();
}
function completedFacility(type) {
    return state.buildings.find((item) => item.type === type && item.progress >= 1);
}
function updateVillageExpansion() {
    const plan = getVillageExpansion(state);
    const button = $('village-expand');
    const added = plan.nextCells - plan.cells;
    setText($('village-grid-level'), tr(`마을 Lv.${plan.level}`, `Village Lv.${plan.level}`));
    setText($('village-grid-usage'), tr(`${plan.cols}×${plan.rows} · ${plan.used}/${plan.cells}칸`,
        `${plan.cols}×${plan.rows} · ${plan.used}/${plan.cells} cells`));
    const price = plan.cost.parts.toLocaleString(settings.language);
    const unavailable = plan.code === 'limit' || plan.code === 'inactive';
    button.disabled = !plan.ok || pending.some((command) => command.type === 'expand-village');
    button.dataset.level = String(plan.level);
    setText($('village-expand-label'), unavailable ? tr('확장 한계', 'Grid limit') :
        tr(`확장 +${added}칸`, `Expand +${added}`));
    setText($('village-expand-cost'), unavailable ? '—' : tr(`부품 ${price}`, `${price} parts`));
    const note = plan.code === 'space'
        ? tr('주변 장애물과 마을에서 떨어지세요.', 'Move away from obstacles.')
        : plan.code === 'parts'
          ? tr(`부품 ${Math.max(0, plan.cost.parts - Math.floor(state.resources.parts)).toLocaleString()} 부족`,
                `${Math.max(0, plan.cost.parts - Math.floor(state.resources.parts)).toLocaleString()} parts short`)
          : '';
    $('village-expand-note').hidden = !note;
    setText($('village-expand-note'), note);
}

function updateFacilityBrowser() {
    buildConstructionUI();
    updateFacilityMode();
    if (upgradingFacilities()) {
        updateFacilityUpgradePanel();
        return;
    }
    updateVillageExpansion();
    const def = CONFIG.buildings[selectedBuilding];
    const locked = Boolean(def.tech && !state.research[def.tech]);
    const required = locked ? nameFor(def.tech, CONFIG.techs[def.tech], true) : '';
    const partsShort = Math.max(0, Math.ceil(def.cost.parts - state.resources.parts));
    $('building-options')
        .querySelectorAll('.building-option')
        .forEach((el) => {
            const type = el.dataset.building;
            const tech = CONFIG.buildings[type].tech;
            const locked = Boolean(tech && !state.research[tech]);
            setAttribute(el, 'aria-pressed', type === selectedBuilding);
            el.classList.toggle('locked', locked);
            const lock = el.querySelector('.facility-lock');
            if (lock) lock.hidden = !locked;
        });
    const picture = $('facility-picture');
    if (picture.dataset.art !== 'buildings:' + selectedBuilding) {
        picture.dataset.art = 'buildings:' + selectedBuilding;
        fillPictures();
    }
    setText($('facility-name'), nameFor(selectedBuilding, def));
    const about = tr(...FACILITY_FX[selectedBuilding].about);
    setText(
        $('facility-description'),
        `${about} · ${tr(`${def.w}×${def.h}칸`, `${def.w}×${def.h}`)}`,
    );
    const status = $('facility-status');
    const cell = selectedBuildCell;
    const check = cell && getBuildPreview(state, selectedBuilding, cell.col, cell.row);
    const reason = check
        ? check.ok
            ? check.linked ? powerLinkLabel() : tr('배치 가능', 'Ready to build')
            : buildCheckReason(check)
        : locked
          ? tr(`${required} 연구 필요`, `Requires ${required}`)
          : partsShort
            ? tr(`부품 ${partsShort} 부족`, `Need ${partsShort} more parts`)
            : def.weapon
              ? turretStatsText(def.weapon)
              : '';
    setText(
        status,
        cell
            ? `${tr('선택 셀', 'Selected cell')} ${cell.col + 1}, ${cell.row + 1} · ${reason}`
            : reason,
    );
    status.hidden = !reason;
    // 잠긴 시설의 버튼은 필요한 연구로 보낸다.
    const place = $('facility-place');
    place.disabled = Boolean(cell && !check.ok);
    place.dataset.locked = String(locked && !cell);
    setText(
        place,
        cell
            ? tr('여기 건설', 'Build here')
            : locked
              ? tr('연구 보기', 'Research')
              : tr('배치', 'Place'),
    );
}
function openConstructionCell(x, y) {
    const cell = renderer.screenToBuildCell(x, y, state);
    if (!cell.inBounds) return false;
    const { col, row } = cell;
    const building = getBuildingAtCell(state, col, row);
    if (building) {
        inspectBuilding(building);
        return true;
    }
    navigation.navigate({
        screen: 'build',
        item: selectedBuilding,
        query: { cell: `${col},${row}` },
    });
    return true;
}
function enterPlacement(item = selectedBuilding) {
    navigation.navigate({ screen: 'build', item, query: 'stage=place' });
}
function inspectBuilding(building) {
    if (facilityMode === 'place') return;
    const route = {
        screen: 'build',
        item: building.type === 'core' ? selectedBuilding : building.type,
        query: { stage: 'manage', building: String(building.id) },
    };
    if (facilityMode === 'manage') navigation.replace(route);
    else navigation.navigate(route);
}
function updateFacilityMode() {
    const browser = $('facility-browser');
    const upgrading = upgradingFacilities();
    const managing = facilityMode === 'manage';
    const placing = facilityMode === 'place';
    $('growth-panel').dataset.facilityMode = facilityMode;
    browser.dataset.mode = upgrading ? 'upgrade' : 'build';
    $('facility-detail').hidden = upgrading;
    $('village-expansion').hidden = upgrading;
    $('facility-upgrade-panel').hidden = !upgrading;
    setText($('facility-mode-build'), placing ? tr('‹ 시설 선택', '‹ Select type') : tr('건설', 'Build'));
    setText($('facility-mode-upgrade'), tr('일괄 강화', 'Batch upgrade'));
    setText($('facility-mode-manage'), tr('시설 관리', 'Manage'));
    setAttribute($('facility-mode-build'), 'aria-pressed', !upgrading && !managing);
    setAttribute($('facility-mode-upgrade'), 'aria-pressed', upgrading);
    setAttribute($('facility-mode-manage'), 'aria-pressed', managing);
    for (const el of $('building-options').querySelectorAll('.building-option')) {
        const type = el.dataset.building;
        const def = CONFIG.buildings[type];
        const count = upgradingFacilities() ? state.buildings.filter((b) => b.type === type).length : 0;
        el.hidden = upgradingFacilities() && (!def.upgrade || (!count && type !== selectedBuilding));
        setAttribute(el, 'aria-pressed', type === selectedBuilding);
        if (upgradingFacilities()) {
            const lock = el.querySelector('.facility-lock');
            if (lock) lock.hidden = true;
            el.classList.remove('locked');
            setText(el.querySelector('.facility-owned'), count);
        }
    }
}

function facilityValueText(type, level) {
    const value = getFacilityLevelValue(state, type, level);
    const number = value?.toLocaleString(settings.language, { maximumFractionDigits: 2 });
    const stat = CONFIG.buildings[type]?.upgrade;
    switch (stat) {
        case 'power': return tr(`전류 ${powerRate(value)}`, `Power ${powerRate(value)}`);
        case 'slots': return tr(`동시 생산 ${number}기`, `${number} production slots`);
        case 'capacity': return tr(`정원 +${number}`, `Capacity +${number}`);
        case 'repair': return tr(`수리 ${powerRate(value)}`, `Repair ${powerRate(value)}`);
        case 'damage': return tr(`피해 ${number}`, `Damage ${number}`);
        default: return '';
    }
}

function upgradePending() {
    return pending.some((command) => command.type === 'upgrade-facilities');
}

function refreshLevelDistribution(groups, selected, barId = 'facility-level-bar',
    labelFor = level => 'Lv.' + level, keyPrefix = selectedBuilding,
    emptyText = tr('강화할 시설 없음', 'No completed facilities')) {
    const bar = $(barId);
    // The same continuous distribution control is used for facilities and unit ranks.
    const key = JSON.stringify([keyPrefix, settings.language, groups]);
    if (key !== bar.dataset.key) {
        bar.dataset.key = key;
        bar.replaceChildren(...groups.map(({ level, count, quantity: label }) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.level = level;
            button.style.flexGrow = Math.max(1, count);
            const rank = document.createElement('b');
            rank.textContent = labelFor(level);
            const quantity = document.createElement('span');
            quantity.textContent = label ?? tr(count + '개', '×' + count);
            button.append(rank, quantity);
            return button;
        }));
        if (!groups.length) {
            const empty = document.createElement('span');
            empty.className = 'facility-level-empty';
            empty.textContent = emptyText;
            bar.append(empty);
        }
    }
    bar.hidden = false;
    for (const el of bar.querySelectorAll('button[data-level]'))
        setAttribute(el, 'aria-pressed', Number(el.dataset.level) === selected);
}

function updateFacilityUpgradePanel() {
    const { groups, constructing } = getFacilityUpgradeGroups(state, selectedBuilding);
    const selected = groups.find((group) => group.level === facilityUpgrade.level) ?? groups[0];
    if (!selected || selected.level !== facilityUpgrade.level) facilityUpgrade.level = null;
    refreshLevelDistribution(groups, selected?.level);
    const total = groups.reduce((sum, group) => sum + group.count, 0);
    const name = nameFor(selectedBuilding, CONFIG.buildings[selectedBuilding]);
    const range = groups.length > 1
        ? `Lv.${groups[0].level}–${groups.at(-1).level}`
        : groups.length ? `Lv.${groups[0].level}` : '';
    setText($('facility-upgrade-name'), [name, total ? '×' + total : '', range].filter(Boolean).join(' · '));
    const plan = selected
        ? getFacilityUpgradePlan(state, { buildingType: selectedBuilding, level: selected.level })
        : null;
    facilityUpgrade.group = plan;
    const effect = selected
        ? `Lv.${selected.level} → ${selected.level + 1} · ${facilityValueText(selectedBuilding, selected.level)} → ${facilityValueText(selectedBuilding, selected.level + 1)}`
        : constructing
          ? tr('완공 후 강화할 수 있어요.', 'Upgrade after construction.')
          : total
            ? CONFIG.buildings[selectedBuilding].upgrade === 'capacity'
              ? tr('병력 정원 상한에 도달했어요.', 'Population limit reached.')
              : tr('최대 레벨', 'Maximum level')
            : tr('보유한 시설이 없어요.', 'No facilities owned.');
    setText($('facility-upgrade-effect'), effect);
    const stock = Math.floor(state.resources.parts);
    const fullCost = plan?.requiredCost.parts ?? 0;
    const short = Math.max(0, fullCost - stock);
    const note = plan?.code === 'capacity'
        ? tr('병력 정원 상한 · 개별 강화는 시설 관리에서', 'Population limit · individual upgrades in facility management')
        : plan?.code === 'limit'
          ? tr('최대 레벨', 'Maximum level')
          : plan?.code === 'short'
            ? tr(`부품 ${short.toLocaleString()} 부족`, `${short.toLocaleString()} more parts needed`)
            : constructing
              ? tr(`건설 중 ${constructing}개`, `${constructing} building`)
              : '';
    setText($('facility-upgrade-note'), note);
    setText($('facility-upgrade-stock'), tr(`부품 ${stock.toLocaleString()}`, `${stock.toLocaleString()} parts`));
    const buy = $('facility-group-purchase');
    buy.disabled = upgradePending() || !plan?.count || state.status !== 'playing';
    setText($('facility-group-action'), selected
        ? tr(`${selected.count}개 모두 강화`, `Upgrade all ${selected.count}`)
        : tr('강화할 시설 없음', 'No facilities to upgrade'));
    setText($('facility-group-cost'), plan?.eligibleCount
        ? tr(`부품 ${fullCost.toLocaleString()}`, `${fullCost.toLocaleString()} parts`)
        : '—');
}

function purchaseFacilities(plan) {
    if (!plan?.count || upgradePending()) return;
    issue({ type: 'upgrade-facilities', ...plan.selection, targets: plan.targets });
    if (upgradingFacilities()) updateFacilityUpgradePanel();
    else if (facilityPlanning()) updateFacilityPlanning();
}

function updateIndividualUpgrade(building) {
    const level = building.level ?? 1;
    const plan = getFacilityUpgradePlan(state, { buildingId: building.id });
    facilityUpgrade.individual = plan;
    const label = $('build-selection').children[1];
    setText(label, `Lv.${level} · ${label.textContent}`);
    const button = $('facility-purchase');
    button.hidden = false;
    button.disabled = upgradePending() || !plan.count;
    const value = facilityValueText(building.type, level);
    const note = building.progress < 1
        ? tr('완공 후 강화', 'Upgrade after completion')
        : plan.code === 'capacity'
          ? tr('병력 정원 상한', 'Population limit')
          : plan.eligibleCount
            ? `${value} → ${facilityValueText(building.type, level + 1)}`
            : tr('최대 레벨', 'Maximum level');
    setText($('build-upgrade-note'), note);
    $('build-upgrade-note').hidden = false;
    setText(button, plan.eligibleCount
        ? tr(`강화 · 부품 ${plan.requiredCost.parts.toLocaleString()}`, `Upgrade · ${plan.requiredCost.parts.toLocaleString()} parts`)
        : tr('강화 불가', 'Unavailable'));
    if (plan.code === 'short') {
        const short = Math.max(0, plan.requiredCost.parts - Math.floor(state.resources.parts));
        setText($('build-upgrade-note'), `${note} · ${tr(`부품 ${short.toLocaleString()} 부족`, `${short.toLocaleString()} parts short`)}`);
    }
}
function turretStatsText(weapon) {
    const range = weapon.minRange ? `${weapon.minRange}–${weapon.range}` : weapon.range;
    const damage = weapon.damage.toLocaleString(settings.language, { maximumFractionDigits: 2 });
    const interval = weapon.intervalMs % 1000 === 0
        ? `${weapon.intervalMs / 1000}${tr('초', 's')}`
        : `${weapon.intervalMs}ms`;
    return tr(
        `사거리 ${range} · 피해 ${damage} · ${interval} 간격 · 발당 전류 ${weapon.energy}`,
        `Range ${range} · ${damage} dmg · ${interval} · ${weapon.energy} power/shot`,
    );
}
function powerLinkLabel() {
    const saving = guide.view.economy.linkSaving * 100;
    return tr(`⚡ 발전소 연결 · 발당 전류 −${saving}%`, `⚡ Linked · −${saving}% power per shot`);
}
function updateTurretDetails(building) {
    const { code, weapon } = getTurretStatus(state, building.id);
    const status =
        code === 'building'
            ? tr('건설 중', 'Under construction')
            : paused
              ? tr('일시정지', 'Paused')
              : {
                    idle: tr('적 접근 대기', 'Waiting for enemies'),
                    charging: tr('재충전 중', 'Recharging'),
                    'no-power': tr('전류 부족', 'Low power'),
                    active: tr('교전 중', 'Engaged'),
                }[code];
    setText($('build-selection').children[1], status);
    const description = descFor(building.type, CONFIG.buildings[building.type]);
    setText(
        $('build-reason'),
        code === 'building'
            ? `${Math.floor(building.progress * 100)}% · ${description}`
            : weapon.energy < CONFIG.buildings[building.type].weapon.energy
              ? powerLinkLabel()
            : description,
    );
    $('build-reason').classList.remove('invalid');
    $('build-selection').classList.toggle('power-shortage', code === 'no-power' && !paused);
}
function updateFacilityPlanning() {
    if (guidedBuildComplete) return;
    const managing = facilityMode === 'manage';
    const inspected = managing
        ? state.buildings.find((building) => building.id === inspectedBuildingId)
        : null;
    const type = inspected?.type ?? selectedBuilding;
    const def = CONFIG.buildings[type];
    const selection = $('build-selection');
    setText(selection.children[0], nameFor(type, def));
    if (!inspected || !def.weapon) selection.classList.remove('power-shortage');
    $('build-focus').hidden = Boolean(inspected);
    $('facility-manage-selection').hidden = !managing || !inspected;
    setText($('facility-manage-selection'), tr('선택 해제', 'Deselect'));
    $('facility-purchase').hidden = true;
    facilityUpgrade.individual = null;
    const demolish = $('demolish-building');
    demolish.hidden = !inspected;
    if (inspected) {
        const preview = getDemolitionPreview(state, inspected.id);
        demolish.disabled = !preview.ok;
        setText(
            demolish,
            preview.ok
                ? tr(`철거 +${preview.refund.parts}`, `Remove +${preview.refund.parts}`)
                : tr('철거 불가', 'Protected'),
        );
        setAttribute(
            demolish,
            'aria-label',
            preview.ok
                ? tr(`철거 · 부품 ${preview.refund.parts} 반환`, `Demolish · refund ${preview.refund.parts} parts`)
                : tr('코어 철거 불가', 'Core cannot be demolished'),
        );
    }
    $('build-upgrade-note').hidden = true;
    const stats = $('build-turret-stats');
    stats.hidden = !(inspected && def.weapon);
    if (managing && !inspected) {
        setText(selection.children[0], tr('시설 관리', 'Manage facilities'));
        setText(selection.children[1], tr('선택 없음', 'No selection'));
        $('build-reason').classList.remove('invalid');
        setText($('build-reason'), tr('마을에서 관리할 시설을 직접 누르세요.', 'Select a facility on your village.'));
        return;
    }
    if (inspected) {
        if (def.weapon) {
            setText(stats, turretStatsText(getTurretStatus(state, inspected.id).weapon));
            updateTurretDetails(inspected);
        } else {
            setText(
                selection.children[1],
                inspected.progress >= 1
                    ? tr('설치 완료', 'Built')
                    : tr(`건설 중 ${Math.floor(inspected.progress * 100)}%`, `Building ${Math.floor(inspected.progress * 100)}%`),
            );
            $('build-reason').classList.remove('invalid');
            setText(
                $('build-reason'),
                inspected.type === 'core'
                    ? tr('마을 코어는 철거할 수 없어요.', 'The village core cannot be demolished.')
                    : descFor(type, def),
            );
        }
        if (def.upgrade) updateIndividualUpgrade(inspected);
        return;
    }
    setText(
        selection.children[1],
        tr(
            `부품 ${def.cost.parts} · ${def.w}×${def.h}`,
            `${def.cost.parts} parts · ${def.w}×${def.h}`,
        ),
    );
    if (!settings.guideOff && placingFacility() && ['turret', 'lab', 'ranged'].includes(GUIDE_STEPS[guide.step]?.id) &&
        state.buildings.some(b => b.type === type && b.progress < 1)) {
        $('build-reason').classList.remove('invalid');
        setText($('build-reason'), tr('건설 중이에요. 완성되면 자동으로 작동해요.', 'Building · activates when complete.'));
        return;
    }
    if (hoveredCell) {
        previewCell(hoveredCell.col, hoveredCell.row);
        return;
    }
    const required =
        def.tech && !state.research[def.tech]
            ? nameFor(def.tech, CONFIG.techs[def.tech], true)
            : '';
    const reason = $('build-reason');
    reason.classList.toggle('invalid', Boolean(required));
    setText(
        reason,
        required
            ? tr(`${required} 연구가 필요해요.`, `Research ${required} first.`)
            : guide.view?.economy.linkSaving && (def.storageCapacity || def.weapon)
              ? tr('포탑과 발전소를 나란히 놓으면 전류를 아껴요.', 'Place turrets beside generators to save power.')
              : tr('빈 칸을 누르세요. 이어서 더 지을 수 있어요.', 'Tap empty cells to build in sequence.'),
    );
}
function buildCheckReason(check) {
    if (settings.language === 'ko') return check.reason;
    switch (check.code) {
        case 'bounds':
            return 'The entire facility needs to fit on the grid.';
        case 'occupied':
            return 'This space overlaps another facility.';
        case 'parts':
            return `Construction needs ${check.cost.parts} parts.`;
        case 'tech': {
            const id = CONFIG.buildings[selectedBuilding].tech;
            return `Research ${nameFor(id, CONFIG.techs[id], true)} first.`;
        }
        default:
            return 'This facility cannot be placed.';
    }
}
function previewCell(col, row) {
    if (facilityMode !== 'place') return;
    hoveredCell = { col, row };
    const check = getBuildPreview(state, selectedBuilding, col, row);
    $('build-reason').classList.toggle('invalid', !check.ok);
    setText(
        $('build-reason'),
        check.ok
            ? check.linked ? powerLinkLabel() : paused
                ? tr('여기에 배치 · 일시정지 중', 'Place here · expedition paused')
                : tr(
                      '누르면 여기서 바로 건설을 시작해요.',
                      'Tap here to start construction immediately.',
                  )
            : buildCheckReason(check),
    );
    return check;
}
function frameVillageInPanel() {
    if (!renderer || !state || !follow || !growthRoutes.includes(activeScreen)) return;
    const panel = $('growth-panel').getBoundingClientRect();
    const bar = document.querySelector('.resourcebar').getBoundingClientRect();
    const controls = document.querySelector('.commandbar').getBoundingClientRect();
    const below = panel.left < innerWidth * 0.1 && panel.right > innerWidth * 0.9;
    const top = bar.bottom + 8;
    const right = below ? innerWidth : panel.left;
    const bottom = below ? panel.top : controls.height ? controls.top : innerHeight;
    const area = {
        left: 8,
        top,
        width: Math.max(1, right - 16),
        height: Math.max(1, bottom - top - 8),
    };
    if (area.width >= 140 && area.height >= 100)
        renderer.focusVillage(state, { planning: facilityPlanning(), area });
}
function scheduleVillageFrame() {
    if (frameLayout) cancelAnimationFrame(frameLayout);
    frameLayout = requestAnimationFrame(() => {
        frameLayout = 0;
        if (activeScreen === 'build' && !facilityPlanning()) {
            const height = $('growth-panel').getBoundingClientRect().height;
            document.body.style.setProperty('--facility-panel-height', `${height}px`);
        }
        frameVillageInPanel();
    });
}
function focusVillage() {
    follow = true;
    if (growthRoutes.includes(activeScreen)) frameVillageInPanel();
    else renderer.focus(state.base.x + (renderer.narrow ? 112 : 240), state.base.y - 10, true);
}
function manageOnVillage(x, y) {
    if (facilityMode !== 'manage' || state?.status !== 'playing' || !acceptFieldTap(x, y)) return;
    const cell = renderer.screenToBuildCell(x, y, state);
    const building = cell.inBounds ? getBuildingAtCell(state, cell.col, cell.row) : null;
    if (building) inspectBuilding(building);
    else if (inspectedBuildingId !== null)
        navigation.replace({ screen: 'build', item: selectedBuilding, query: { stage: 'manage' } });
}
function placeOnVillage(x, y) {
    if (!placingFacility() || state?.status !== 'playing' || !acceptFieldTap(x, y)) return;
    const cell = renderer.screenToBuildCell(x, y, state);
    hoverWorld = cell.inBounds ? cell : null;
    if (!cell.inBounds) {
        hoveredCell = null;
        toast(tr('마을 위의 격자를 눌러주세요.', 'Tap a grid cell on the village.'), true);
        return;
    }
    const check = previewCell(cell.col, cell.row);
    if (!check.ok) {
        toast(buildCheckReason(check), true);
        return;
    }
    requestConstruction(cell);
}
function requestConstruction({ col, row }) {
    if (facilityMode !== 'build' && facilityMode !== 'place') return;
    if (pending.some((c) => c.type === 'build' && c.col === col && c.row === row)) return;
    issue({ type: 'build', buildingType: selectedBuilding, col, row });
}
function researchName(node) {
    if (node.chipUnlock)
        return tr(unitName(node.chipUnlock) + ' 발견', 'Discover ' + unitName(node.chipUnlock));
    if (node.unitTraining)
        return tr(unitName(node.unitTraining) + ' 특화', unitName(node.unitTraining) + ' training');
    return nameFor(node.id, node, true);
}
// Each parts threshold adds or removes a suffix. An affordable choice never
// takes the place of another one when automatic production spends parts.
function positionResearchChoices(scrollLeft = 0) {
    const list = $('tech-root').querySelector('.tt-ready-list');
    let last = null;
    for (const button of list.querySelectorAll('.tt-ready-item')) {
        const { cost } = research.view.get(button.dataset.id).check;
        // Keep the tutorial's capacity shortcut first among equally priced choices.
        const order = cost.parts * 2 + Number(button.dataset.id !== 'expansion');
        button.style.order = order;
        button.style.marginInlineEnd = '';
        if (!last || order >= Number(last.style.order)) last = button;
    }
    // A shrinking scroll area otherwise snaps every remaining shortcut to the right.
    if (!last || !scrollLeft) return;
    const end = last.getBoundingClientRect().right - list.getBoundingClientRect().right;
    const lost = scrollLeft - list.scrollLeft - end;
    if (lost > 0) last.style.marginInlineEnd = `${lost}px`;
    list.scrollLeft = scrollLeft;
}
function rebuildTree() {
    if (!state) return;
    const owner = multiplayer ?? state;
    if (tree && research.owner === owner && research.language === settings.language) return;
    tree?.dispose();
    research.owner = owner;
    research.language = settings.language;
    research.view = readResearchView();
    tree = createTechTree({
        root: $('tech-root'),
        navigation,
        screen: 'tech',
        initialView: 'fit',
        explorer: {
            layout: researchTreeLayout(tr),
            renderIcon: renderResearchIcon,
            onCue: (kind) => {
                if (kind === 'focus' && activeScreen === 'tech' && !debugMode)
                    audio.play('click', 0.5);
            },
        },
        nodes: Object.entries(CONFIG.techs).map(([id, def]) => ({
            ...def,
            id,
            max: def.repeatable ? Number.MAX_SAFE_INTEGER : 1,
            category: def.chipUnlock ? '합성' : def.branch,
            branch: 'all',
        })),
        level: (id) => research.view.get(id).level,
        canBuy: (node) => research.view.get(node.id).check,
        onBuy: (id) => {
            if (canResearch(state, id).ok) issue({ type: 'research', id });
        },
        renderNode: (node, el) => {
            el.title = researchName(node);
            const name = document.createElement('span');
            name.className = 'research-node-name';
            name.textContent = researchShortName(node);
            el.append(name);
        },
        renderDetail: (node, el) => {
            el.innerHTML = '<p id="tech-effect"></p><p id="tech-gates"></p><button type="button" id="tech-reserve" class="small-button" hidden></button><button type="button" id="tech-stronghold-guide" class="small-button" hidden></button>';
            $('tech-reserve').onclick = () => issue({
                type: 'budget', research: state.reserveResearch === node.id ? null : node.id,
            });
            $('tech-stronghold-guide').onclick = () => openStrongholdGuide(node.board);
            renderResearchDetail(node);
        },
        text: {
            branch: () => tr('전체 기술', 'All research'),
            name: researchName,
            shortName: researchShortName,
            ready: (count) => tr(`지금 가능한 연구 ${count}`, `${count} available research options`),
            readyEmpty: () => tr('가능한 연구가 없어요', 'No research available'),
            closeDetail: () => tr('연구 상세 닫기', 'Close research details'),
            fit: () => tr('전체 보기', 'Fit research tree'),
            miniMap: () => tr('연구 미니맵 · 전체 보기', 'Research minimap · Fit tree'),
            cost: (_node, check) => researchPrice(check),
            state: (status, node, level) =>
                node.repeatable && level > 0
                    ? `Lv. ${level}`
                    : {
                          owned: tr('완료', 'Done'),
                          locked: tr('잠김', 'Locked'),
                          available: tr('가능', 'Ready'),
                          waiting: tr('대기', 'Wait'),
                      }[status],
            buy: (status, node, check) => {
                if (status === 'available') {
                    const action = node.repeatable ? tr('강화하기', 'Upgrade') : tr('연구하기', 'Research');
                    return `${action} · ${researchPrice(check)}`;
                }
                return {
                    owned: tr('연구 완료', 'Research complete'),
                    locked: tr('선행 필요', 'Prerequisites'),
                    waiting: tr('조건 미충족', 'Requirement missing'),
                }[status];
            },
            reason: (status, node, check) => {
                if (status === 'owned') return '';
                const requirement =
                    node.requires.length > 1
                        ? `${node.requires.filter((id) => research.view.get(id).level > 0).length}/${node.requires.length}`
                        : '';
                if (check?.code === 'parts') return tr('부품 부족', 'Not enough parts');
                if (check?.code === 'chip') return tr('칩 발견 필요', 'Discover chip');
                if (check?.code === 'unit-level')
                    return 'Lv.' + (getUnitProgress(state, node.unitTraining).researchRank + 2);
                return requirement
                    ? tr(`선행 ${requirement} 충족`, `${requirement} prerequisites met`)
                    : '';
            },
            prerequisite: (node, met) =>
                `${met ? '✓' : '○'} ${researchShortName(node)}`,
            level: (node, level) => (node.repeatable ? `Lv. ${level}` : level ? '✓' : ''),
            map: () => tr('기술 연구 지도', 'Research map'),
        },
    });
    positionResearchChoices();
}
function researchPrice(check) {
    const parts = check.cost.parts.toLocaleString(settings.language);
    return tr(`${parts} 부품`, `${parts} parts`);
}
function researchShortName(node) {
    if (node.unitTraining) {
        const name = unitName(node.unitTraining);
        return tr(`${name.replace(/포병$/, '')} 특화`, `${name} training`);
    }
    return TECH_SHORT_NAMES[settings.language][node.id] ?? researchName(node);
}
function renderResearchIcon(node) {
    const mark = document.createElement('span');
    mark.className = 'research-icon';
    mark.dataset.branch = node.category;
    const type = node.unitTraining;
    const name = type ? TECH_ICONS[TECH_FOR[type]] ?? (type === 'worker' ? 'parts' : 'sword')
        : TECH_ICONS[node.id];
    mark.innerHTML = icon(name);
    if (type) mark.dataset.training = '';
    return mark;
}
function updateResearchDetail() {
    const id = $('tech-root').querySelector('.tt-node[aria-pressed="true"]')?.dataset.id;
    if (id) renderResearchDetail({ ...CONFIG.techs[id], id });
}
function renderResearchDetail(node) {
    const effectElement = $('tech-effect');
    const gatesElement = $('tech-gates');
    if (!effectElement || !gatesElement) return;
    const { check, level, boardReady, buildingReady } = research.view.get(node.id);
    const format = (amount) => amount.toLocaleString(settings.language);
    const { cost } = check;
    const type = node.chipUnlock ?? node.unitTraining;
    const progress = type ? getUnitProgress(state, type) : null;
    const effect = node.unitTraining
        ? tr('다음 단계 · ', 'Next level · ') +
          trainingDescription(type, level + 1, settings.language)
        : node.chipUnlock
          ? unitDescription(type)
          : node.repeatable
            ? tr(`다음 단계 · ${check.nextEffect}`, `Next level · ${descFor(node.id, node, true)}`)
            : descFor(node.id, node, true);
    const price =
        !check.ok && !node.chipUnlock && (node.repeatable || !level)
            ? tr(`부품 ${format(cost.parts)}`, `${format(cost.parts)} parts`)
            : '';
    setText(effectElement, [effect, price].filter(Boolean).join(' · '));
    const gates = [];
    if (node.repeatable || !level) {
        if (!buildingReady) gates.push(tr('연구소 완공 필요', 'Completed lab required'));
        if (!boardReady)
            gates.push(
                tr(
                    `${getRegionStrongholdName(node.board) ?? boardName(CONFIG.boards[node.board])} 코어 파괴 필요`,
                    `Destroy the ${boardName(CONFIG.boards[node.board])} stronghold core`,
                ),
            );
    }
    if (progress) {
        const bonus = Math.round((progress.multiplier - 1) * 100);
        gates.push(
            progress.unlocked
                ? tr(`Lv.${progress.level} · 칩 ${progress.xp}/${progress.next} · 기본 +${bonus}%`, `Lv.${progress.level} · chips ${progress.xp}/${progress.next} · base +${bonus}%`)
                : tr(`적 처치당 ${chipChanceLabel(type)} 확률 · 첫 칩 즉시 발견`, `${chipChanceLabel(type)} chance per kill · first chip unlocks`),
        );
        if (node.unitTraining && progress.level < level + 2)
            gates.push(tr(`다음 연구: 병종 Lv.${level + 2}`, `Next research: unit Lv.${level + 2}`));
    }
    const guide = $('tech-stronghold-guide');
    const reserve = $('tech-reserve');
    const saving = state.reserveResearch === node.id;
    reserve.hidden = !state.openWorld || multiplayerMode() || (!saving && check.code !== 'parts');
    if (!reserve.hidden) {
        setAttribute(reserve, 'aria-pressed', saving);
        setText(reserve, saving ? tr('부품 예약 해제', 'Release parts') :
            tr(`생산보다 먼저 ${format(cost.parts)}개 모으기`, `Reserve ${format(cost.parts)} before production`));
    }
    guide.hidden = boardReady || node.board == null || !state.openWorld || (!node.repeatable && level > 0);
    setText(guide, tr('◆ 거점 위치 보기', '◆ Find stronghold'));
    gatesElement.hidden = gates.length === 0;
    setText(gatesElement, gates.join(' · '));
}
function updateHelp() {
    const data = [
        [
            'sword',
            tr('유닛이 앞장서고 마을이 따라와요', 'Your units lead and the village follows.'),
            tr(
                '빈 땅을 누르면 전투 유닛이 진격하고, 적을 누르면 그 적을 겨냥해요. 전투 유닛이 충분히 앞서면 마을이 뒤따라요. 마을 이동을 선택하면 누른 곳으로 마을이 직접 이동해요. 집결은 유닛을 마을 둘레로 펼쳐서 불러와요.',
                'Tap empty ground to advance, or tap an enemy to target it. The village follows once your combat units are far enough ahead. Select Move to send the village directly to the spot you tap. Rally calls your units back to the village.',
            ),
        ],
        [
            'parts',
            tr('전리품은 집에 도착해야 우리 것', 'Loot is yours when it gets home.'),
            tr(
                '일꾼은 근처 부품을 자동 회수해요. 큰 전리품은 일꾼 10기가 함께 운반해요. 생산에 쓸 자원이 없다면 마을을 부품 가까이 옮겨보세요.',
                'Workers automatically collect nearby parts. Heavy loot needs 10 workers together. Move the village close to resources when you run low.',
            ),
        ],
        [
            'sprout',
            tr('기본 유닛을 모아 특수 유닛으로', 'Fuse basic units into special units'),
            tr(
                '근거리·원거리·일꾼만 비율에 따라 생산해요. 마을 가까이에서 싸우지 않는 재료 유닛을 합성할 수 있어요. 한 번 누르면 표시된 부대 수만큼 합성합니다.',
                'Only melee, ranged and worker units use production ratios. Fuse idle units near your village. Tap once to fuse the displayed squad.',
            ),
        ],
        [
            'flag',
            tr('새 기판을 자유롭게 탐험하세요', 'Explore connected circuits freely'),
            tr(
                '모든 포털은 처음부터 열려 있어요. 적을 처치하면 어느 지역에서든 병종 칩을 얻을 수 있고, 첫 칩은 병종을 열고 중복 칩은 레벨을 올려요. 포털로 이전 기판에도 돌아갈 수 있어요.',
                'All portals are open from the start. Unit chips can drop from enemies anywhere: discover units, level them up and unlock training. Return to earlier circuits through portals.',
            ),
        ],
        [
            'energy',
            tr('첫 원정의 가속 회로와 방전', 'Speed lane and pulse'),
            tr('새싹 회로에서 금빛 화살표 위를 걸으면 빨라지고 청록 패드에서 전류가 충전돼요. 적이 붙으면 방전으로 밀어내며 주변 부품을 회수하세요. 집결은 이동을 멈춰요.',
                'In the first circuit, follow gold arrows for speed and recharge on the cyan pad. Pulse pushes nearby foes back and retrieves loose parts. Rally stops travel.'),
        ],
        [
            'chip',
            tr(
                '코어가 파괴되면 안전한 곳에서 재건해요',
                'Rebuild somewhere safe if your core falls',
            ),
            tr(
                '패배하면 유닛과 일부 자원을 잃습니다. 시설·연구·병종 레벨·세계 진행은 이어집니다. 브라우저 기록은 설정의 지금 저장으로 남겨요.',
                'Defeat costs your units and some resources. Rebuild with your facilities, research, unit levels, and world progress. Select Save now in Settings to keep a browser save.',
            ),
        ],
        [
            'threat',
            tr('적의 공격 예고를 읽어요', 'Watch for enemy attack warnings.'),
            tr(
                '돌파병의 직선, 곡사포병과 충격 압착기의 표적 원을 피하세요. 적 무리 속 자폭병은 멀리서 공격하세요. 폭발은 자폭병과 다른 편에만 피해와 밀림을 주고, 그 편의 자폭병을 점화해요.',
                'Step out of a charger’s lane and the target circles of artillery and stamp towers. Attack bombers inside enemy packs from a distance. A blast only damages and knocks back the bomber’s enemies. It can also light the fuses of enemy bombers.',
            ),
        ],
    ];
    $('help-content').innerHTML =
        data
            .map(
                ([ic, title, text]) =>
                    `<div class="help-item"><i>${icon(ic)}</i><div><b>${title}</b><p>${text}</p></div></div>`,
            )
            .join('') +
        `<div class="help-keys">${tr('드래그로 화면 이동 · 휠 / 두 손가락으로 확대·축소<br>1 진격 · 2 마을 이동 · 3 집결 · F 마을 보기 · G 성장 · Space 일시정지', 'Drag to pan · Scroll or pinch to zoom<br>1 Advance · 2 Move village · 3 Rally · F Focus · G Grow · Space Pause')}</div>`;
}
function syncSettings() {
    $('volume').value = settings.volume;
    $('music-volume').value = settings.musicVolume;
    $('motion-toggle').checked = settings.reducedMotion;
    $('guide-toggle').checked = !settings.guideOff;
    setIcon('mute-button', settings.muted ? 'mute' : 'volume');
    $('mute-button').setAttribute(
        'aria-label',
        settings.muted
            ? tr('전체 소리 켜기', 'Unmute all sound')
            : tr('전체 소리 끄기', 'Mute all sound'),
    );
    setAttribute($('mute-button'), 'aria-pressed', settings.muted);
}
function syncAudio() {
    for (const [name, category] of Object.entries(soundCategories))
        audio.setCategoryVolume(name, (category.volume * settings.volume) / 100);
    audio.setCategoryVolume('music', settings.musicVolume / 100);
    audio.setMuted(settings.muted);
    syncSettings();
    syncMusic();
}
let confirmResolve = null;
function confirmAction(title, description) {
    modalOpen = true;
    resetInput();
    $('confirm-title').textContent = title;
    $('confirm-description').textContent = description;
    $('confirm-overlay').hidden = false;
    $('confirm-yes').focus();
    updatePause();
    return new Promise((resolve) => {
        confirmResolve = resolve;
    });
}
function finishConfirm(value) {
    $('confirm-overlay').hidden = true;
    modalOpen = false;
    const resolve = confirmResolve;
    confirmResolve = null;
    resetInput();
    updatePause();
    resolve?.(value);
}
function battleSource(type) {
    if (Object.hasOwn(CONFIG.units, type)) return unitName(type);
    if (Object.hasOwn(CONFIG.buildings, type)) return nameFor(type, CONFIG.buildings[type]);
    return tr('적 시설', 'Enemy facility');
}
function battleHighlights(current) {
    const report = getBattleReport(current);
    if (!report) return [];
    const leader = [...report.damage].sort((a, b) => b[1] - a[1])[0];
    const number = value => Math.round(value).toLocaleString(settings.language);
    return [
        leader && battleSource(leader[0]) + tr(' 피해 ', ' damage ') + number(leader[1]),
        report.blocked && tr('방패로 차단 ', 'Blocked ') + number(report.blocked),
        report.healed && tr('수리병 회복 ', 'Restored ') + number(report.healed),
        report.chain > 1 && tr('최대 연쇄 ', 'Best chain ') + report.chain,
    ].filter(Boolean);
}
function updateBattleReport() {
    const local = state.openWorld && !multiplayerMode();
    $('result-report').hidden = $('result-download').hidden = !local;
    if (!local) return;
    const report = getBattleReport(state);
    const board = boardName(CONFIG.boards[getCampaignBoard(state)]);
    const last = report?.lastHit;
    const portal = chooseMapPortal(getWorldPortals(state));
    const distance = portal && worldDirection(portal).distance.toLocaleString(settings.language);
    const cause = last ? tr('마지막 공격 · ', 'Final hit · ') + battleSource(last) : board;
    const tip = CONFIG.units[last]?.range > CONFIG.units.melee.range
        ? tr('방패병을 앞세워 원거리 공격을 막아 보세요.', 'Put shields in front to intercept ranged fire.')
        : tr('적이 붙기 전에 집결하고 포탑으로 추격대를 끊어 보세요.',
            'Rally early and let your turrets cover the retreat.');
    const route = portal ? board + ' → ' + boardName(CONFIG.boards[portal.to]) +
        tr('까지 ', ' · ') + distance + tr(' 남음', ' left') : board;
    const highlights = battleHighlights(state);
    const score = highlights.length ? tr('이번 접속 · ', 'Session · ') + highlights.join(' · ') : '';
    setText($('result-kicker'), route);
    setText($('result-cause'), cause);
    setText($('result-tip'), tip);
    setText($('result-highlights'), score);
    setText($('result-download'), tr('전적 내려받기', 'Save report'));
    const totals = [
        tr('누적 처치 ', 'Total kills ') + state.stats.kills,
        tr('유닛 생산 ', 'Produced ') + state.stats.produced,
        tr('회수 부품 ', 'Parts collected ') + state.stats.partsCollected,
        tr('거점 격파 ', 'Strongholds ') + state.clearedRegions.length,
    ].join(' · ');
    const lines = ['PINMORI v' + CONFIG.version, route, totals, score, cause];
    $('result-download').onclick = () => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=UTF-8' }));
        link.download = 'pinmori-report.txt';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    };
}
function showResult() {
    resultShown = true;
    $('toasts').replaceChildren();
    modalOpen = true;
    resetInput();
    setIcon('result-symbol', 'chip');
    $('result-kicker').textContent = tr('재건', 'REBUILD');
    $('result-title').textContent = tr('마을 코어가 파괴됐어요', 'Your core was destroyed');
    updateBattleReport();
    $('result-description').textContent = tr(
        '기본 병력으로 재건해요. 자원은 일부 잃지만 시설·연구·병종 레벨과 탐험 기록은 유지돼요.',
        'Rebuild with a basic crew and fewer resources. Keep your facilities, research, unit levels and exploration progress.',
    );
    const cleared = state.clearedRegions.length;
    $('result-stats').innerHTML =
        `<div><strong>${state.stats.kills}</strong><small>${tr('누적 처치', 'Total kills')}</small></div><div><strong>${state.stats.produced}</strong><small>${tr('누적 생산', 'Units built')}</small></div><div><strong>${cleared}</strong><small>${tr('거점 격파', 'Strongholds')}</small></div>`;
    $('result-primary').hidden = false;
    $('result-primary').disabled = false;
    $('result-primary').textContent = tr('안전한 곳에서 재건', 'Rebuild at a safe site');
    $('result-primary').onclick = () => {
        if (multiplayerMode()) { multiplayer?.command({type:'rebuild'}); return; }
        applyCommand(state, { type: 'rebuild' });
        if (state.status !== 'playing') return;
        $('result-overlay').hidden = true;
        modalOpen = false;
        resultShown = false;
        resetInput();
        handleEvents(state);
        closeToPlay();
        focusVillage();
        updateHUD();
    };
    $('result-overlay').hidden = false;
    $('result-primary').focus();
}
function syncMissionToggle() {
    const button = $('collapse-mission');
    const collapsed = button.closest('.mission-card').classList.contains('collapsed');
    setAttribute(button, 'aria-expanded', !collapsed);
    setAttribute(
        button,
        'aria-label',
        collapsed ? tr('목표 펼치기', 'Expand objective') : tr('목표 접기', 'Collapse objective'),
    );
}
let multiplayerAvailability = null;
let multiplayerEndpoint = null;
let joinAttempt = 0;
let joinPending = false;

function configureMultiplayerEntry() {
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    const configured = local
        ? query.get('relay') || location.origin.replace(/^http/, 'ws') + '/multiplayer'
        : document.querySelector('meta[name="pinmori-multiplayer-endpoint"]')?.content;
    try {
        const endpoint = new URL(configured);
        if (!['wss:', 'ws:'].includes(endpoint.protocol) || endpoint.username || endpoint.password ||
            (!local && endpoint.protocol !== 'wss:')) return;
        const health = new URL(endpoint);
        health.protocol = endpoint.protocol === 'wss:' ? 'https:' : 'http:';
        health.pathname = '/health';
        health.search = '';
        health.hash = '';
        multiplayerEndpoint = endpoint.href;
        multiplayerAvailability = createMultiplayerAvailability({
            protocol: pinmoriMultiplayer.settings.protocol,
            probe: createHttpMultiplayerProbe({ url: health }),
        });
        multiplayerAvailability.subscribe(renderMultiplayerEntry);
    } catch {
        // Missing or invalid deployment configuration leaves the entry disabled.
    }
}
function multiplayerAvailabilityLabel(status) {
    if (status === 'incompatible')
        return tr('게임을 새로고침해 주세요. 서버 버전이 달라요.', 'Refresh the game. Server version differs.');
    if (status === 'checking' || status === 'idle')
        return tr('멀티 서버 확인 중…', 'Checking multiplayer server…');
    return tr('지금은 멀티플레이에 접속할 수 없어요.', 'Multiplayer is unavailable right now.');
}
function renderMultiplayerEntry() {
    const availability = multiplayerAvailability?.state;
    const button = $('multiplayer-button');
    const notice = $('multiplayer-entry-status');
    button.disabled = !availability?.canJoin || joinPending;
    notice.hidden = !!availability?.canJoin;
    setText(notice, notice.hidden ? '' : multiplayerAvailabilityLabel(availability?.status));
}
function syncMultiplayerEntry() {
    if (activeScreen === 'main' && !document.hidden && $('multiplayer-lobby').hidden && !debugMode)
        multiplayerAvailability?.start();
    else multiplayerAvailability?.stop();
    renderMultiplayerEntry();
}
function showMultiplayerJoinStatus(message, retry = false) {
    const opening = $('multiplayer-lobby').hidden;
    modalOpen = true;
    $('home').inert = true;
    $('world').inert = true;
    $('multiplayer-lobby').hidden = false;
    setText($('multiplayer-title'), tr('멀티 원정', 'Multiplayer expedition'));
    setText($('multiplayer-status'), message);
    setText($('multiplayer-retry'), tr('다시 시도', 'Try again'));
    setText($('multiplayer-close'), retry ? tr('닫기', 'Close') : tr('취소', 'Cancel'));
    $('multiplayer-retry').hidden = !retry;
    if (opening || retry) $(retry ? 'multiplayer-retry' : 'multiplayer-close').focus();
    syncMultiplayerEntry();
}
function closeMultiplayer() {
    ++joinAttempt;
    joinPending = false;
    const closing=multiplayer;multiplayer=null;
    if(closing)lastMultiplayerNetwork=closing.diagnostics();
    closing?.close();
    $('multiplayer-lobby').hidden=true; $('multiplayer-hud').hidden=true; $('home').inert=false;$('world').inert=false;
    modalOpen=false;
    if(multiplayerMode())state=null;
    syncMultiplayerReturnOverlay();
    syncMultiplayerEntry();
}
function syncMultiplayerReturnOverlay() {
    const dialog = $('multiplayer-return');
    const progress = multiplayerMode() ? multiplayer?.returnProgress : null;
    if (!progress || document.hidden) {
        if (dialog.open) dialog.close();
        return;
    }
    if (!dialog.open) {
        setText($('multiplayer-return-mode'), tr('멀티 원정', 'Multiplayer expedition'));
        setText($('multiplayer-return-title'), tr('현재 시점으로 복귀 중', 'Returning to the live world'));
        dialog.showModal();
    }
    const captions = {
        reconnecting: tr('같은 마을로 다시 연결 중이에요.', 'Reconnecting to your village.'),
        checking: tr('최신 상태를 확인하고 있어요.', 'Checking the live world.'),
        checkpoint: tr('최신 월드 상태를 불러오고 있어요.', 'Loading the latest world state.'),
        applying: tr('최근 변경사항을 적용하고 있어요.', 'Applying recent changes.'),
        finalizing: tr('복귀를 마무리하고 있어요.', 'Finishing synchronization.'),
    };
    setText($('multiplayer-return-phase'), captions[progress.phase]);
    const meter = $('multiplayer-return-progress');
    const label = $('multiplayer-return-percent');
    label.hidden = progress.percent === null;
    if (progress.percent === null) meter.removeAttribute('value');
    else {
        if (meter.getAttribute('value') !== String(progress.percent)) meter.value = progress.percent;
        setText(label, progress.percent + '%');
    }
}
let lastMultiplayerNetwork=null;
function beginMultiplayer(active) {
    const first=!multiplayerMode();
    preview?.scenario.dispose();preview=null;
    state=active.player;
    renderer.invalidatePresentation();renderer.setWorld(state);
    if(first) {
        lastMultiplayerNetwork=null;
        joinPending = false;
        buildReturnView=null;inspectedBuildingId=null;resultShown=false;
        paused=false;speed=1;session.pace=1;follow=true;selectedCommand=DEFAULT_COMMAND;
        $('multiplayer-lobby').hidden=true;$('home').inert=false;$('world').inert=false;modalOpen=false;
        $('result-overlay').hidden=true;resetInput();buildArmyUI();buildConstructionUI();rebuildTree();
        renderer.focus(state.base.x,state.base.y,true);navigate('play');
    }
    loop?.resetTiming();updateCommandBar();updateHUD();
}
function multiplayerJoinFailure(error) {
    const wasPlaying = multiplayerMode();
    closeMultiplayer();
    if (wasPlaying) navigate('main');
    const messages = {
        'No live checkpoint for this village': tr('이전 멀티 마을을 복구할 수 없어요.', 'The multiplayer village can no longer be recovered.'),
        'Multiplayer recovery timed out': tr('멀티 마을 재연결 시간을 넘겼어요.', 'Reconnecting to your village timed out.'),
        'No free starting position': tr('빈 시작 자리가 없어요. 잠시 뒤 다시 시도해 주세요.', 'No free starting position. Try again shortly.'),
        'Multiplayer catch-up timed out': tr('월드를 따라잡지 못했어요. 다시 시도해 주세요.', 'Could not catch up. Try again.'),
    };
    showMultiplayerJoinStatus(Object.hasOwn(messages,error.message) ? messages[error.message] :
        tr('멀티 서버에 연결하지 못했어요.', 'Could not connect to multiplayer.'), true);
}
async function joinMultiplayerUI() {
    if (joinPending || multiplayer || !multiplayerAvailability || activeScreen !== 'main' || document.hidden) return;
    if ($('multiplayer-lobby').hidden && !multiplayerAvailability.state.canJoin) return;
    joinPending = true;
    const attempt = ++joinAttempt;
    showMultiplayerJoinStatus(tr('서버 확인 후 바로 입장해요.', 'Checking the server, then joining.'));
    const result = await multiplayerAvailability.check();
    if (attempt !== joinAttempt) return;
    if (document.hidden || activeScreen !== 'main') {
        closeMultiplayer();
        return;
    }
    if (!result.canJoin) {
        joinPending = false;
        showMultiplayerJoinStatus(multiplayerAvailabilityLabel(result.status), true);
        return;
    }
    const captions = {
        connecting: tr('서버에 연결 중…', 'Connecting to the server…'),
        waiting: tr('월드 입장 대기 중…', 'Waiting to enter the world…'),
        observing: tr('월드를 따라잡는 중…', 'Catching up to the world…'),
        joining: tr('마을 합류 준비 중…', 'Preparing your village…'),
        synchronizing: tr('월드 동기화 중…', 'Synchronizing the world…'),
    };
    try {
        multiplayerGuestProfile ??= createGuestProfile({ gameCode: 'pinmori', locale: settings.language });
        multiplayer = connectMultiplayer({
            url: multiplayerEndpoint,
            profile: multiplayerGuestProfile.get(),
            onWorld: beginMultiplayer,
            onStatus: value => { if (captions[value]) setText($('multiplayer-status'), captions[value]); },
            onError: multiplayerJoinFailure,
        });
    } catch (error) {
        multiplayerJoinFailure(error);
    }
}
function bindButtons() {
    $('multiplayer-button').onclick = joinMultiplayerUI;
    $('multiplayer-retry').onclick = joinMultiplayerUI;
    $('multiplayer-close').onclick = () => {
        closeMultiplayer();
        ($('multiplayer-button').disabled ? $('start-button') : $('multiplayer-button')).focus();
    };
    $('start-button').onclick = startNew;
    $('continue-button').onclick = continueGame;
    const returnToPriorRoute = () => navigation.navigate(priorRoute);
    $('settings-button').onclick = () =>
        activeScreen === 'settings' ? returnToPriorRoute() : navigate('settings');
    $('help-button').onclick = $('settings-help').onclick = () => {
        updateHelp();
        navigate('help');
    };
    $('close-settings').onclick = returnToPriorRoute;
    $('close-help').onclick = $('help-done').onclick = returnToPriorRoute;
    $('growth-button').onclick = openGuidedGrowth;
    $('close-growth').onclick = $('guided-build-return').onclick = closeToPlay;
    $('building-options').onclick = ({ target }) => {
        const button = target.closest('button');
        if (button) navigation.replace({ ...navigation.snapshot(), item: button.dataset.building });
    };
    $('facility-place').onclick = () => {
        if (selectedBuildCell) {
            requestConstruction(selectedBuildCell);
            return;
        }
        if ($('facility-place').dataset.locked === 'true') {
            navigate('tech', CONFIG.buildings[selectedBuilding].tech);
            return;
        }
        enterPlacement();
        $('facility-mode-build').focus();
    };
    $('village-expand').onclick = () => {
        if (facilityMode !== 'build') return;
        const level = Number($('village-expand').dataset.level);
        const plan = getVillageExpansion(state);
        if (plan.ok && level === plan.level) issue({ type: 'expand-village', level });
        if (facilityMode === 'build') updateVillageExpansion();
    };
    $('facility-mode-manage').onclick = () => {
        if (facilityMode === 'manage') return;
        navigation.navigate({ screen: 'build', item: selectedBuilding, query: { stage: 'manage' } });
    };
    $('facility-manage-selection').onclick = () => {
        if (facilityMode !== 'manage') return;
        navigation.replace({ screen: 'build', item: selectedBuilding, query: { stage: 'manage' } });
    };
    $('facility-mode-build').onclick = () => {
        if (facilityMode !== 'build') navigate('build', selectedBuilding);
    };
    $('facility-mode-upgrade').onclick = () => {
        if (upgradingFacilities()) return;
        const hasFacility = (type) => CONFIG.buildings[type]?.upgrade &&
            state.buildings.some((building) => building.type === type);
        const item = hasFacility(selectedBuilding)
            ? selectedBuilding
            : FACILITY_ORDER.find(hasFacility) ?? 'generator';
        navigation.navigate({ screen: 'build', item, query: { mode: 'upgrade' } });
    };
    $('facility-level-bar').onclick = ({ target }) => {
        const button = target.closest('button[data-level]');
        if (!button || button.disabled || !upgradingFacilities()) return;
        facilityUpgrade.level = Number(button.dataset.level);
        updateFacilityUpgradePanel();
    };
    $('facility-group-purchase').onclick = () => purchaseFacilities(facilityUpgrade.group);
    $('facility-purchase').onclick = () => {
        if (facilityMode === 'manage' && inspectedBuildingId !== null)
            purchaseFacilities(facilityUpgrade.individual);
    };
    $('demolish-building').onclick = () => {
        if (facilityMode !== 'manage' || inspectedBuildingId === null || modalOpen) return;
        const buildingId = inspectedBuildingId;
        if (!getDemolitionPreview(state, buildingId).ok) return;
        issue({ type: 'demolish', buildingId });
    };
    $('build-focus').onclick = focusVillage;
    $('parts-info').onclick = () => toggleResourceDetails('parts');
    $('energy-info').onclick = () => toggleResourceDetails('energy');
    $('close-resource').onclick = closeResourceDetails;
    $('locate-resource').onclick = locateResource;
    $('resource-production').onclick = () => {
        closeResourceDetails();
        navigate('army');
    };
    document.querySelectorAll('[data-tab]').forEach(
        (el) =>
            (el.onclick = () => navigate(el.dataset.tab)),
    );
    document.querySelectorAll('[data-command]').forEach(
        (el) =>
            (el.onclick = () => {
                if (!scenePaused()) selectCommand(el.dataset.command);
            }),
    );
    $('repair-button').onclick = () => issue({ type: 'repair' });
    $('sheet-recall').onclick = () => {
        if (!scenePaused()) selectCommand('recall');
    };
    $('ratio-rows').onclick = ({ target }) => {
        const type = target.closest('[data-about]')?.dataset.about;
        if (!type) return;
        navigate('tech', unitTrainingId(type));
    };
    $('ratio-rows').oninput = ({ target }) => {
        if (target.dataset.unit) changeUnitShare(target.dataset.unit, Number(target.value));
    };
    $('army-mode-production').onclick = () => navigate('army');
    $('army-mode-merge').onclick = () => openFusion();
    $('merge-cards').onclick = (event) => {
        const type = event.target.closest('[data-merge]')?.dataset.merge;
        if (type) openFusion(type);
    };
    $('merge-level-bar').onclick = (event) => {
        const button = event.target.closest('[data-level]');
        if (!button) return;
        fusionUI.rank = Number(button.dataset.level);
        updateArmy(getView(state));
    };
    $('merge-rally').onclick = () => {
        if (!scenePaused()) selectCommand('recall');
    };
    $('merge-purchase').onclick = () => {
        if (fusionUI.locked) return navigate('tech', TECH_FOR[selectedMerge]);
        if (resourceFocus) return;
        const p = fusionUI.plan;
        if (fusionUI.rank > 0) {
            if (p?.ok) issue({ type: 'merge', unitType: selectedMerge, rank: p.rank, targets: p.targets });
        } else issue({ type: 'merge', unitType: selectedMerge });
        if (armyMode === 'merge') updateArmy(getView(state));
    };
    $('world-progress').onclick = () => navigate('expedition');
    $('production-toggle').onclick = () => {
        const current = pending.findLast((command) => command.type === 'production');
        issue({ type: 'production', paused: !(current?.paused ?? state.productionPaused) });
        lastHUDMs = 0;
    };
    $('demo-size').onclick = () => {
        beginPreview(true, previewSize === 100 ? MAX_VILLAGE_UNITS : 100);
        navigate('showcase');
    };
    $('focus-button').onclick = focusVillage;
    $('sheet-pause').onclick = $('pause-button').onclick = $('resume-button').onclick = togglePause;
    $('speed-button').onclick = () => {
        if (multiplayerMode()) return;
        speed = speed === 1 ? 2 : 1;
        session.pace = 1 / speed;
        loop.resetTiming();
        updateCommandBar();
    };
    $('collapse-mission').onclick = () => {
        $('collapse-mission').closest('.mission-card').classList.toggle('collapsed');
        syncMissionToggle();
    };
    $('minimap-toggle').onclick = () => setMapOpen(!document.body.classList.contains('map-open'));
    $('map-direction').onclick = () => setMapOpen(true);
    $('stronghold-direction').onclick = () => { setMapOpen(true); previewStronghold(); };
    $('map-stronghold').onclick = previewStronghold;
    $('map-advance').onclick = $('guide-advance').onclick = advanceOnGate;
    $('field-mine').onclick = () => focusGuideParts(true);
    $('field-station').onclick = () => {
        const lane = getCircuitLane(state);
        if (!lane) return;
        if (scenePaused()) return toast(tr('원정을 계속한 뒤 이동하세요.', 'Resume first to move.'), true);
        closeToPlay();
        selectCommand('move');
        follow = true;
        issue({ type: 'move', x: lane.station.x, y: lane.station.y });
        toast(laneHint(lane));
    };
    $('map-home').onclick = () => focusVillage();
    $('map-portal-list').onclick = (event) => {
        const preview = event.target.closest('[data-portal-preview]');
        const go = event.target.closest('[data-portal-go]');
        if (preview) previewMapPortal(Number(preview.dataset.portalPreview));
        else if (go && !go.disabled) travelToPortal(Number(go.dataset.portalGo));
    };
    $('map-close').onclick = () => {
        setMapOpen(false);
        $('minimap-toggle').focus();
    };
    $('portal-list').onclick = (event) => {
        const button = event.target.closest('button[data-world-to]');
        if (!button || button.disabled) return;
        travelToPortal(Number(button.dataset.worldTo));
    };
    $('guide-hunt-focus').onclick = () => guideFocus?.();
    $('guide-scout').onclick = showGuideScout;
    $('guide-skip').onclick = () => {
        settings.guideOff = true;
        renderGuide();
        toast(tr('안내를 껐어요. 설정에서 다시 켤 수 있어요.', 'Guide off. Turn it back on in Settings.'));
    };
    $('guide-toggle').onchange = ({ target }) => {
        settings.guideOff = !target.checked;
        guide = createGuide();
    };
    const mapElement = $('minimap');
    const panMap = (event) => {
        const matrix = mapElement.getScreenCTM();
        if (!matrix || !minimap.space || minimap.source !== state ||
            minimap.board !== minimapBoardId()) return;
        const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
        const box = mapElement.viewBox.baseVal;
        // Letterboxed margins and the empty corners of the projected board are not world positions.
        if (point.x < box.x || point.x > box.x + box.width ||
            point.y < box.y || point.y > box.y + box.height) return;
        const world = minimap.space.world(point.x, point.y);
        if (!minimap.space.contains(world)) return;
        const map = getWorldMap(state);
        renderer.focus(Math.min(map.width, Math.max(0, world.x)),
            Math.min(map.height, Math.max(0, world.y)), true);
        follow = false;
        updateMinimapPose(displayedWorld(), true);
    };
    mapElement.onclick = (event) => {
        const portal = event.target.closest('[data-portal-to]');
        if (state.openWorld && event.target.closest('[data-map-stronghold]')) previewStronghold();
        else if (state.openWorld && portal) previewMapPortal(Number(portal.dataset.portalTo));
        else panMap(event);
    };
    mapElement.onpointerdown = (event) => {
        if (!usesBoardMinimap() || event.button !== 0 || event.target.closest('[data-portal-to], [data-map-stronghold]')) return;
        minimap.pointer = event.pointerId;
        mapElement.setPointerCapture(event.pointerId);
    };
    mapElement.onpointermove = (event) => {
        if (minimap.pointer === event.pointerId) panMap(event);
    };
    mapElement.onpointerup = mapElement.onpointercancel = () => { minimap.pointer = null; };
    $('volume').oninput = () => {
        settings.volume = +$('volume').value;
        syncAudio();
    };
    $('music-volume').oninput = () => {
        settings.musicVolume = +$('music-volume').value;
        syncAudio();
    };
    $('mute-button').onclick = () => {
        settings.muted = !settings.muted;
        audio.unlock();
        syncAudio();
    };
    $('motion-toggle').onchange = () => {
        settings.reducedMotion = $('motion-toggle').checked;
    };
    ['ko', 'en'].forEach(
        (lang) =>
            ($('lang-' + lang).onclick = () => {
                settings.language = lang;
                armyKey = '';
                translate();
            }),
    );
    $('save-button').onclick = saveGame;
    $('performance-copy').onclick = copyPerformanceReport;
    $('menu-button').onclick = () => {
        paused = false;
        modalOpen = false;
        $('result-overlay').hidden = true;
        navigate('main');
    };
    $('result-menu').onclick = () => {
        modalOpen = false;
        $('result-overlay').hidden = true;
        navigate('main');
    };
    $('confirm-no').onclick = () => finishConfirm(false);
    $('confirm-yes').onclick = () => finishConfirm(true);
    $('export-button').onclick = () => {
        const source = campaign || savedCampaign;
        if (!source) {
            toast(tr('아직 저장할 원정이 없어요.', 'There is no expedition to export.'), true);
            return;
        }
        const data = {
            game: 'pin-village',
            version: 1,
            campaign: campaign ? snapshotGame(campaign) : savedCampaign,
        };
        const link = document.createElement('a');
        const url = URL.createObjectURL(
            new Blob([JSON.stringify(data)], { type: 'application/json' }),
        );
        link.href = url;
        link.download = 'pinmori-save.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast(tr('원정 기록을 내보냈어요.', 'Expedition exported.'));
    };
    $('import-button').onclick = () => $('import-file').click();
    $('import-file').onchange = async () => {
        const file = $('import-file').files[0];
        $('import-file').value = '';
        if (!file) return;
        try {
            if (file.size > 5000000)
                throw new Error(tr('기록 파일이 너무 큽니다.', 'Save file is too large.'));
            const data = JSON.parse(await file.text());
            if (data.game !== 'pin-village' || data.version !== 1)
                throw new Error(tr('핀모리 기록 파일이 아닙니다.', 'This is not a Pinmori save.'));
            const restored = restoreGame(data.campaign);
            if (restored.mode !== 'campaign') throw new Error('Not a campaign');
            if (
                !(await confirmAction(
                    tr('이 기록을 불러올까요?', 'Import this expedition?'),
                    tr(
                        '현재 원정이 가져온 기록으로 바뀝니다. 브라우저에 보관하려면 설정에서 지금 저장을 누르세요.',
                        'This replaces your current expedition. Select Save now in Settings to keep it in this browser.',
                    ),
                ))
            )
                return;
            $('result-overlay').hidden = true;
            beginCampaign(restored);
            navigate('play');
            toast(tr('원정 기록을 불러왔어요.', 'Expedition imported.'));
        } catch (error) {
            toast(error.message, true);
        }
    };
    document
        .querySelectorAll('button')
        .forEach((button) => button.addEventListener('click', () => audio.play('click', 0.5)));
}
const session = {
    profile: {
        tickRate: CONFIG.tickRate,
        maxCatchupSteps: Math.ceil(CONFIG.timing.maxCatchupMs / CONFIG.timing.simulationStepMs),
    },
    pace: 1,
    poll() {},
    releaseInput() {
        releaseWorldInput();
    },
    advance() {
        const started = performance.now();
        const previousTick = state?.tick;
        if (state?.mode === 'showcase' && preview) preview.scenario.step();
        else if (state) {
            stepGame(state, pending.splice(0), CONFIG.timing.simulationStepMs,
                state.openWorld ? simulationProfile : null);
            handleEvents(state);
        }
        frameMetrics.stage('simulation', performance.now() - started);
        if (state?.tick !== previousTick) frameMetrics.count('ticks');
        return { status: 'advanced' };
    },
};
function render(frameTimeMs) {
    if (!state || !renderer || multiplayer?.returning) return;
    syncMusic();
    const frameDeltaMs = lastFrame
        ? Math.min(CONFIG.timing.maxRenderDeltaMs, Math.max(0, frameTimeMs - lastFrame))
        : CONFIG.timing.renderFrameMs;
    lastFrame = frameTimeMs;
    let started = performance.now();
    const previousStats = renderer.stats;
    const presented = renderer.draw(state, {
        selectedCommand,
        buildType: placingFacility() || selectedBuildCell ? selectedBuilding : null,
        inspectedBuildingId: facilityMode === 'manage' ? inspectedBuildingId : null,
        hoverWorld: facilityMode === 'manage' ? null : selectedBuildCell || hoveredCell || hoverWorld,
        frameTimeMs: frameDeltaMs,
        frameNowMs: frameTimeMs,
        multiplayerConnection:multiplayer,
        hidden:document.hidden,
        paused: scenePaused(),
        speed,
        planning: facilityPlanning() && !guidedBuildComplete,
        growthOpen: growthRoutes.includes(activeScreen),
        resourceFocus,
        follow: activeScreen === 'main' ? false : follow,
        showcase: state.mode === 'showcase',
        title: activeScreen === 'main',
        reducedMotion: settings.reducedMotion,
    });
    frameMetrics.stage('draw', performance.now() - started);
    if (presented) {
        playWorldCues(state, renderer.displayState, presented);
        const poseStarted = performance.now();
        updateMinimapPose(renderer.displayState);
        frameMetrics.stage('minimapPose', performance.now() - poseStarted);
    }
    if (renderer.stats !== previousStats) {
        frameMetrics.count('renderedFrames');
        if (multiplayerMode() && presented && activeScreen !== 'main' && !document.hidden) {
            pinmoriMultiplayer.noteRendered({
                now:frameTimeMs,frame:presented,appliedTick:state.tick,
                elapsedMs:state.elapsedMs,connection:multiplayer,
            });
        }
        for (const name of renderCounters) {
            const value = renderer.stats?.[name];
            if (Number.isFinite(value)) frameMetrics.count(name, value);
        }
    }
    started = performance.now();
    updateWorldLabels();
    renderGuide();
    frameMetrics.stage('labels', performance.now() - started);
    if (frameTimeMs - lastHUDMs > HUD_INTERVAL_MS) {
        lastHUDMs = frameTimeMs;
        started = performance.now();
        updateHUD();
        frameMetrics.stage('hud', performance.now() - started);
        started = performance.now();
        updateMinimap();
        frameMetrics.stage('minimap', performance.now() - started);
    }
}
function updateDiagnostics(view) {
    let el = $('diagnostic-state');
    if (!el) {
        el = document.createElement('pre');
        el.id = 'diagnostic-state';
        el.style.cssText =
            'position:fixed;left:8px;bottom:8px;z-index:99;background:#102d27dd;color:#d6efb1;font:10px monospace;padding:8px;pointer-events:none;max-width:320px;white-space:pre-wrap';
        document.body.append(el);
    }
    setText(
        el,
        JSON.stringify(
            {
                version: CONFIG.version,
                seed: state.seed,
                tick: state.tick,
                mode: state.mode,
                status: state.status,
                base: { x: Math.round(state.base.x), y: Math.round(state.base.y), heading: villageHeading(state.base) },
                order: state.order.type,
                parts: state.resources.parts,
                population: view.population,
                cap: view.cap,
                kills: state.stats.kills,
                unlockedBoard: state.unlockedBoard,
                drawCalls: renderer.stats?.drawCalls,
                visibleUnits: renderer.stats?.visibleUnits,
            },
            null,
            2,
        ),
    );
}
// Pinmori owns the world/events; GameKit owns the confirmed-tick budget.
function advanceMultiplayerFrame(frameTimeMs) {
    const net = multiplayer;
    if (!net) return;
    if (net.returning) {
        // Do not repeat old world effects while restoring a tab.
        pinmoriMultiplayer.advanceFrame({
            now:frameTimeMs, hidden:document.hidden, recovering:true,
            advance:()=>net.returning && net.advance(),
        });
        return;
    }
    let stepStarted = 0;
    pinmoriMultiplayer.advanceFrame({
        now:frameTimeMs, hidden:document.hidden, readyTicks:net.confirmedBacklog,
        advance() {
            if (multiplayer !== net || !multiplayerMode()) return false;
            stepStarted = performance.now();
            return net.advance();
        },
        onApplied() {
            frameMetrics.count('ticks');
            state = net.player;
            handleEvents(state);
            if (resultShown && state.status === 'playing') {
                $('result-overlay').hidden = true;
                modalOpen = false;
                resultShown = false;
                focusVillage();
            }
            const captureStarted = performance.now();
            frameMetrics.stage('simulation', captureStarted - stepStarted);
            renderer.capture(state, frameTimeMs, false, net);
            frameMetrics.stage('capture', performance.now() - captureStarted);
        },
    });
}
function createGameLoop() {
    return createLoop({
        session,
        frame: { minHz: 1000 / CONFIG.timing.renderFrameMs },
        requestFrame: requestGameFrame,
        cancelFrame: id => cancelAnimationFrame(id),
        beforeFrame: (timestamp) => {
            const started = performance.now();
            if(!multiplayerMode()&&multiplayer?.observing)multiplayer.advance(pinmoriMultiplayer.settings.playout.maxSteps);
            collectInput();
            frameMetrics.stage('input', performance.now() - started);
            if (multiplayerMode()) advanceMultiplayerFrame(timestamp);
            syncMultiplayerReturnOverlay();
            updateMultiplayerBadge(performance.now());
        },
        getInput: () => ({}),
        canAdvance: () => !multiplayerMode() && Boolean(state) && !multiplayer?.observing && !scenePaused(),
        onAdvance: (result, submission, tickTimeMs) => {
            if (result.status !== 'advanced' || !state) return;
            const started = performance.now();
            renderer.capture(state, tickTimeMs);
            frameMetrics.stage('capture', performance.now() - started);
        },
        onBacklogDrop: ({ droppedMs }) => {
            if (!multiplayerMode()) frameMetrics.count('droppedMs', droppedMs);
        },
        onError: fail,
        render: ({ frameTimeMs }) => render(frameTimeMs ?? 0),
    });
}

async function boot() {
    hydrateIcons();
    try {
        await storage.load();
        outdatedSave = isOutdatedCampaignSave(storage.data.campaign);
        savedCampaign = outdatedSave ? null : storage.data.campaign;
        savedAt = outdatedSave ? null : storage.data.savedAt;
        settings = { ...settings, ...storage.data.settings };
    } catch (error) {
        saveError(error);
    }
    storage.onExternalChange(() => saveError({ code: 'conflict' }));
    renderer = new GameRenderer($('world'));
    await renderer.ready;
    syncAudio();
    syncContinueButton();
    setRoute(navigation.snapshot());
    translate();
    bindButtons();
    if (outdatedSave) syncSaveNotice();
    window.addEventListener('resize', () => {
        renderer.resize();
        scheduleVillageFrame();
    });
    const panelObserver = new ResizeObserver(scheduleVillageFrame);
    panelObserver.observe($('growth-panel'));
    panelObserver.observe(document.querySelector('.resourcebar'));
    observeMinimap();
    window.addEventListener('blur', releaseWorldInput);
    window.addEventListener('pagehide', ({ persisted }) => {
        if (!persisted) { multiplayerAvailability?.close(); multiplayer?.close(); void audio.dispose(); }
    });
    $('multiplayer-return').addEventListener('cancel', (event) => event.preventDefault());
    document.addEventListener('visibilitychange', () => {
        pinmoriMultiplayer.resetDiagnostics();
        syncMultiplayerEntry();
        if (!document.hidden && multiplayerMode()) renderer?.invalidatePresentation();
        frameMetrics.skipInterval();
        releaseWorldInput();
        loop?.resetTiming();
    });
    loop = createGameLoop();
    navigation.subscribe(setRoute);
    $('boot').hidden = true;
    window.__pinVillageReady = true;
    if (debugMode) {
        const paramsSeed = Number(query.get('seed')) || CONFIG.seed;
        const scenes = {
            battle: () => makeDebugScene('showcase', paramsSeed, Number(query.get('units')) || 100),
            campaign: () => makeDebugScene('campaign', paramsSeed, 5),
        };
        const debug = installDebugHost({ scenes });
        await debug.done;
    } else {
        loop.start();
        configureMultiplayerEntry();
        syncMultiplayerEntry();
    }
    // Read-only diagnostics; gameplay remains controlled through the actual UI/command path.
    window.__pinVillage = {
        snapshot: () => multiplayerMode() ? {mode:'multiplayer',tick:state.tick,players:state.multiplayer.players.length} : state ? snapshotGame(state) : null,
        diagnostics: () => ({
            sdk: SDK_VERSION,
            renderer: renderer.stats,
            graphicsRecovery: renderer.graphicsRecovery(),
            camera: {...renderer.camera},
            campaignBoard: state?.openWorld ? getCampaignBoard(state) : null,
            portalTravel: state?.openWorld ? getPortalTravel(state) : null,
            basePosition: state?.base ? {x:state.base.x,y:state.base.y,heading:villageHeading(state.base)} : null,
            audio: audio.snapshot(),
            mode: state.mode,
            multiplayerPlayers: state?.multiplayer?.players.length ?? 0,
            multiplayerGroup: multiplayer?.group?.id ?? null,
            multiplayerRegionZones: state?.multiplayer?.region?.zones.length ?? 0,
            multiplayerLocalId: multiplayer?.id ?? null,
            multiplayerTransitioning: multiplayer?.transitioning ?? false,
            multiplayerNetwork: multiplayer?.diagnostics() ?? lastMultiplayerNetwork,
            presentationBuffer: renderer?.presentation.pacing ?? null,
            headroomFeedback: renderer?.presentation.headroomFeedback ?? null,
            productionPaused: state?.productionPaused ?? null,
            tick: state.tick,
            saveBlocked: Boolean(saveIssue),
        }),
        performance: performanceReport,
        connection: () => ({ connected: multiplayer?.connected ?? false, transitioning: multiplayer?.transitioning ?? false, error: multiplayer?.error?.message ?? null }),
        config: CONFIG,
    };
}
function makeDebugScene(mode, seed, size) {
    preview?.scenario.dispose();
    preview = null;
    const scenario = createScenario({
        definition: {
            seed,
            tickRate: CONFIG.tickRate,
            endTick: 1000000,
            loop: false,
            timeline: [],
        },
        createRun: () => {
            state = createGame({ mode, seed, armySize: size });
            return {
                step: () => {
                    stepGame(state, []);
                    // Debug capture does not present gameplay events.
                    state.events.length = 0;
                },
                render: () => {},
                dispose: () => {},
            };
        },
    });
    scenario.play({ automatic: false });
    activeScreen = mode === 'showcase' ? 'showcase' : 'play';
    $('home').hidden = true;
    $('hud').hidden = false;
    $('demo-badge').hidden = mode !== 'showcase';
    follow = false;
    renderer.focus(mode === 'showcase' ? 950 : 600, 820, true);
    return {
        step: () => scenario.step(),
        render: () => {
            render(state.elapsedMs);
            updateHUD();
        },
        state: () => ({
            tick: state.tick,
            mode: state.mode,
            status: state.status,
            stats: state.stats,
            view: getView(state),
            renderer: renderer.stats,
        }),
        dispose: () => scenario.dispose(),
    };
}
// PWA is optional: the standalone HTML and isolated debug scenes still start without it.
if (
    window.self === window.top &&
    !query.has('debug') &&
    !query.has('showcase') &&
    window.isSecureContext &&
    /^https?:$/.test(location.protocol) &&
    document.querySelector('link[rel="manifest"]')
) {
    void import('@game/pwa')
        .then(({ setupPwa }) => setupPwa({ tr, notice: toast }))
        .catch((error) => console.warn('[Pinmori PWA]', error));
}
boot().catch(fail);
