import { BuildStroke } from './build-stroke.js';
import { buildPatternPlan } from './build-pattern-plan.js';
import { VillageJumpInput } from './village-jump-input.js';
import { VillageJump } from './village-jump.js';
import { DefeatCinematic } from './defeat-cinematic.js';
import {
    CONFIG,
    MAX_VILLAGE_UNITS,
    CORE_REPAIR_COST,
    CORE_REPAIR_HP,
    createGame,
    stepGame,
    applyCommand,
    getView,
    hasFacility,
    engineActive,
    getBuildPreview,
    getSquadStatus,
    getMovePreview,
    getSalvageApproach as getLocalSalvageApproach,
    salvageStagingPoint,
    getVillageExpansion as getLocalVillageExpansion,
    getRegionalStronghold,
    getCircuitLane,
    getCircuitEffect,
    getBuildingAtCell,
    getBuildingPosition,
    getDemolitionPreview,
    getTurretStatus,
    getBattleReport,
    getCombatAlert,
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
import { updateCombatHUD, renderEncounter } from './combat-hud.js';
import { boardRecord, hasBoardEcology, simulationChunks } from '@game/board-runtime';
import { hasSalvage, presentSalvage } from '@game/salvage';
import { openExpeditionClient, warmExpeditionAssets } from './expedition-client.js';
import { openParty } from './community/community.generated.js';
import { bindShowcasePause } from './community/bridge.js';
import { MULTIPLAYER_PROTOCOL, EXPEDITION_MANAGEMENT_COMMANDS } from './multiplayer-protocol.js';
import { pinmoriMultiplayer } from './multiplayer-controller.js';
import { createMultiplayerAvailability, createHttpMultiplayerProbe, createGuestProfile } from '@gamekit/transport';
import { hullFarthestDistance, villageHeading, villageShape } from '@game/village-footprint';
import { IC_COLLAPSE, PORTAL, WORLD_ROSTERS } from '@game/content';
import { GameRenderer } from '@game/renderer';
import { createMinimapSpace, minimapViewBox } from '@game/minimap-projection';
import { menuPictures } from '@game/art';
import { rulesOf } from './mode-rules.js';
import { exploration, battleTarget, mapObjective } from './exploration.js';
import { fieldSights, edgeSights } from './field-sights.js';
import { ExpeditionGoal } from './expedition-goal.js';
import { radarForecast, pruneRadarForecast, resetRadarForecast } from './radar-forecast.js';
import { BATTLE_HORIZON_MS } from './battle-forecast.js';
import { SETTLEMENT_STYLES } from './settlement-profile.js';
import { identityName, insignia, isChampion } from './village-identity.js';
import { newsText, villageNews } from './village-news.js';
import {
    GUIDE_STEPS,
    advanceGuide,
    noteHuntOrder,
    huntAdvancing,
    squadInAction,
    createGuide,
    radarPlan,
    allowsRadarPlacement,
    scoutRecommendation,
    scoutOrderMatches,
    observedPatrols,
} from '@game/guide';
import { BARRACKS_SHAPES, canExtendBarracks } from './barracks.js';
import { SOCKET_SHAPES, canExtendSocket } from './sockets.js';
import { createLoop } from '@gamekit/simloop';
import { ActionState, createDOMInput } from '@gamekit/input';
import { createSave, indexedDbAdapter, memoryAdapter, SaveError } from '@gamekit/save';
import { AudioPlayer } from '@gamekit/audio';
import { PresentationEventQueue } from '@gamekit/presentation-events';
import { createNavigation } from '@gamekit/navigation';
import { createScenario } from '@gamekit/scenario';
import { FrameMetrics, copyDiagnostic, installDebugHost } from '@gamekit/debug-tools';
import { VERSION as SDK_VERSION } from '@gamekit/rollback';

// Pinmori entry module. Game-specific rules and art are loaded from source modules.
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
    build: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 17.5h7m-3.5-3.5v7"/>',
    repair: '<path d="M14 3a6 6 0 0 0-7 7l-4 4a3 3 0 1 0 4 4l4-4a6 6 0 0 0 7-7l-4 4-3-3 3-5Z"/>',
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
    populationSummary: 'Current units / total squad capacity',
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
    villageGrowth: 'Village construction',
    closeGrowth: 'Close construction panel',
    backToBattlefield: 'Return to battlefield',
    closeSettings: 'Close settings',
    closeHelp: 'Close help',
    heroDescription: 'Connect barracks for squads and sockets for facilities.',
    continue: 'Continue expedition',
    newGame: 'New expedition',
    installApp: 'Install app',
    population: 'Units',
    parts: 'Parts',
    energy: 'Power',
    villageCore: 'Village core',
    worldMap: 'Circuit map',
    move: 'Move',
    attack: 'Advance',
    recall: 'Rally',
    growth: 'Build',
    paused: 'A little breather',
    resume: 'Keep exploring',
    mapToggle: 'Map',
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
    guideTitle: 'Field guide',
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
    barracks: 'Barracks',
    shieldHall: 'Shield barracks',
    range: 'Range',
    piercerHall: 'Piercer range',
    socket: 'Diode',
    repairHall: 'Medics',
    artilleryHall: 'Mortars',
    electricHall: 'Shock hall',
    chargerHall: 'Chargers',
    bomberHall: 'Bombers',
    orbit: 'Orbital rotor',
    capacitorTurret: 'Mortar',
    missileTurret: 'Homing missiles',
    coilTurret: 'Coil tower',
    engine: 'Overclock engine',
    radar: 'Radar',
    magnet: 'Magnetic collector',
};
const englishDescriptions = {
    socket: 'Targets enemies with the least HP left.',
    worker: 'Mines parts and brings them back to the village.',
    melee: 'Closes in to hold the frontline.',
    ranged: 'Supports the frontline with ranged pulses.',
    shield: 'Absorbs heavy hits on the frontline.',
    artillery: 'Lobs a shell that pushes units away from the marked impact.',
    piercer: 'Takes aim and fires through a line of enemies.',
    charger: 'Charges into contact and pushes back the enemy frontline.',
    bomber: 'Leaps into the fight and ignites on landing. Explosions damage enemies and push nearby units.',
    electric: 'Chains a shock between nearby enemies.',
    repairUnit: 'Uses power to repair damaged allies and the core.',
    orbit: 'Orbiting orbs knock back nearby enemies.',
    capacitorTurret: 'Marks a crowd and fires at the ground. Moving enemies can dodge.',
    missileTurret: 'Homing missiles split between enemies and burst on impact.',
    coilTurret: 'Chain lightning slows enemies.',
};
const tr = (ko, en) => (settings.language === 'en' ? en : ko);
function unitName(type) {
    return tr(
        CONFIG.units[type].name,
        englishNames[type === 'repair' ? 'repairUnit' : type],
    );
}
function nameFor(id, def) {
    return tr(def.name, englishNames[id] || def.name);
}
function descFor(id, def) {
    if (id === 'generator')
        return tr(`전류 +${def.powerPerSecond}/초 · 최대 전류 +${def.storageCapacity}`,
            `+${def.powerPerSecond} power/s · +${def.storageCapacity} storage`);
    if (id === 'engine')
        return tr(`연속 이동 ${def.rampMs / 1000}초에 ×${def.speedMultiplier} · 최대 전류 ${def.energyPerSecond}/초`,
            `Reach ×${def.speedMultiplier} in ${def.rampMs / 1000}s · Up to ${def.energyPerSecond} power/s while moving`);
    if (def.squad && settings.language === 'en') {
        const { type, capacity } = def.squad;
        return `${unitName(type)} · Up to ${capacity} · ${squadBenefit(def.squad)}`;
    }
    return tr(def.description, englishDescriptions[id] || def.description);
}
function translate() {
    document.documentElement.lang = settings.language;
    document.querySelectorAll('[data-t]').forEach((el) => {
        if (community && el.dataset.t === 'backMenu') {
            el.textContent = tr('대기방으로', 'Return to hall');
            return;
        }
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
    $('demo-badge').textContent = tr('전투 체험 · 저장 안 함', 'Battle demo · not saved');
    $('parts-info').setAttribute('aria-label', tr('부품 획득 경로 보기', 'Show parts sources'));
    $('energy-info').setAttribute('aria-label', tr('전류 수급 보기', 'Show power balance'));
    setAttribute($('cmd-attack'), 'aria-label', tr('진격', EN.attack));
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
    buildConstructionUI();
    setAttribute($('growth-button'), 'aria-label', tr('건설', 'Build'));
    updateHelp();
    updateHUD();
    updatePause();
}
function toast(text, warning = false, highlight = false, construction = false) {
    if (!text) return;
    const wrap = $('toasts');
    if (construction) wrap.querySelector('.construction')?.remove();
    // 같은 사유로 반복 거부돼도 매번 피드백이 보이도록 기존 토스트를 교체한다.
    [...wrap.children].find((el) => el.textContent === text)?.remove();
    const el = document.createElement('div');
    el.className = `toast${warning ? ' warning' : highlight ? ' milestone' : ''}`;
    if (construction) el.classList.add('construction');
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
    return el;
}
function fail(error) {
    console.error(error);
    community?.fail('핀모리를 실행하지 못했어요.');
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
const showcaseDemo = query.get('showcaseDemo') === '1';
let showcasePaused = false;
const memoryOnly = showcaseDemo || debugMode || query.get('save') === 'memory';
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
    const hosted = state?.expeditionDisplay;
    const boards = hosted ? activeExpeditionClient()?.boardMetrics ?? [] : state?.openWorld?.boards?.flatMap((record, boardId) => record ? [{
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
            simulationMsPerTick: ticks > 0 && !hosted ? simulationMs / ticks : null,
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
        multiplayerSimulationAdapter: multiplayer?.mode ?? null,
        expeditionSimulationAdapter: hosted ? activeExpeditionClient()?.mode ?? null : null,
        presentationBuffer: renderer?.presentation.pacing ?? null,
        headroomFeedback: renderer?.presentation.headroomFeedback ?? null,
        storage: { policy: 'manual-only', manualSaveRequests, manualSaveCommits },
        timing,
        meaning:
            'FPS/TPS use completed RAF intervals only; for multiplayer TPS counts confirmed ticks visible to this window, see multiplayerNetwork for worker simulation timing. renderedFPS counts successful draw submissions, not GPU completion. sim* stages are inside simulation (not additive with it) and local campaign only. simulation includes gameplay events and demo restart. DOM event callbacks and ResizeObserver work are outside measured stages. No heap-leak verdict.',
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
    preview;
let multiplayer = null;
let campaignClient = null;
let startingCampaign = null;
let sentLocalControl = null;
const activeExpeditionClient = () => multiplayer ?? campaignClient;
const multiplayerMode = () => state?.mode === 'multiplayer';
const expeditionMode = () => state?.mode === 'campaign' || multiplayerMode();
const usesBoardMinimap = () => Boolean(state?.openWorld);
const minimapBoardId = () => expeditionMode() ? getCampaignBoard(state) : state.duel?.boardId ?? state.unlockedBoard;
const displayedWorld = () => renderer?.displaySource === state ? renderer.displayState : null;
function getSalvageApproach(current, node) {
    if (!current.expeditionDisplay) return getLocalSalvageApproach(current, node);
    const { id, x, y, parts, force } = node;
    return activeExpeditionClient()?.observe('salvage', { nodeId: id, point: { id, x, y, parts, force } });
}

const sees = point => state?.openWorld ? campaignVisible(state,point) :
    state?.mode !== 'campaign' || getCampaignBoard(state, point.x) === getCampaignBoard(state);
const DEFAULT_COMMAND = 'attack';
let activeScreen = 'main',
    priorRoute = { screen: 'main' },
    selectedCommand = DEFAULT_COMMAND,
    selectedBuilding = 'barracks',
    inspectedBuildingId = null,
    follow = true;
const defeatCinematic = new DefeatCinematic(IC_COLLAPSE.durationMs);
const systemReducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let localCollapse = null;
let previewSize = 100;
let paused = false,
    modalOpen = false,
    speed = 1,
    hoverWorld = null,
    hoveredCell = null,
    guidedBuildPreview = null,
    resultShown = false;
let resourceFocus = null,
    facilityMode = null,
    selectedBuildCell = null,
    buildReturnView = null,
    frameLayout = 0;
const facilityPlanning = () => ['place', 'manage', 'move'].includes(facilityMode);
const placingFacility = () => facilityMode === 'place' || facilityMode === 'move';
const fieldRoutes = ['play', 'showcase', 'build'];
const managementCommands = EXPEDITION_MANAGEMENT_COMMANDS;
const worldLabels = { elements: new Map(), frame: 0 };
let raidView = null;
let buildStroke = null;
let guidedDemolition = null;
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
const HUD_INTERVAL_MS = CONFIG.timing.hudIntervalMs;
const SVG_NS = 'http://www.w3.org/2000/svg';
let saveIssue = null;
// 이어 할 수 없는 이전 형식의 원정이 남아 있다. 새 원정을 저장하면 덮어쓴다.
let outdatedSave = false;
let savedAt = null;
let lastHUDMs = 0,
    lastFrame = 0,
    resourceDetailsKey = null;
const pending = [];
const BLOCKS = {
    barracks: { shapes: BARRACKS_SHAPES, canExtend: canExtendBarracks },
    socket: { shapes: SOCKET_SHAPES, canExtend: canExtendSocket },
};
const CORE_WORKER_CAPACITY = CONFIG.buildings.core.workers.capacity;
const isBarracks = type => Object.hasOwn(BARRACKS_SHAPES, type);
const blockOf = type => isBarracks(type) ? 'barracks' : 'socket';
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
function outdatedCampaignMessage() {
    return tr(OUTDATED_SAVE, 'Saves from an earlier version cannot be continued. Start a new expedition.');
}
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
        message = outdatedCampaignMessage();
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
                  '원정은 자동 저장되지 않아요.',
                  'Expeditions are saved manually.',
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
        const snapshot = campaign ? await campaignSaveRecord() : null;
        const currentSettings = { ...settings };
        await storage.update((draft) => {
            if (snapshot) Object.assign(draft, snapshot, { savedAt: Date.now() });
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
    launches: { volume: 0.52, max: 3, gapMs: 45, priority: 2 },
    blasts: { volume: 0.68, max: 4, gapMs: 42, priority: 3 },
    collapse: { volume: 0.7, max: 1, gapMs: 350, priority: 4 },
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
        rotorContact: {
            category: 'combat',
            layers: [
                { kind: 'noise', hz: 3400, ms: 58, gain: 0.17 },
                { kind: 'tone', type: 'triangle', hz: 820, end: 190, ms: 90, gain: 0.23 },
            ],
        },
        spark: {
            category: 'combat',
            layers: [{ kind: 'tone', type: 'sine', hz: 1270, end: 450, ms: 68, gain: 0.12 }],
        },
        ignition: {
            category: 'launches',
            layers: [
                { kind: 'noise', hz: 2100, ms: 110, gain: 0.20 },
                { kind: 'tone', type: 'sine', hz: 210, end: 810, ms: 130, gain: 0.14 },
            ],
        },
        detonation: {
            category: 'blasts',
            layers: [
                { kind: 'noise', hz: 2400, ms: 60, gain: 0.3 },
                { kind: 'tone', type: 'triangle', hz: 250, end: 55, ms: 145, gain: 0.48 },
                { kind: 'noise', hz: 690, ms: 135, gain: 0.22, delay: 15 },
            ],
        },
        bombardment: {
            category: 'blasts',
            gapMs: 110,
            layers: [
                { kind: 'noise', hz: 1300, ms: 145, gain: 0.36 },
                { kind: 'tone', type: 'sine', hz: 154, end: 44, ms: 270, gain: 0.62 },
            ],
        },
        collapse: {
            category: 'collapse',
            layers: [
                { kind: 'tone', type: 'triangle', hz: 760, end: 88, ms: 245, gain: 0.25 },
                { kind: 'noise', hz: 3800, ms: 75, gain: 0.36 },
                { kind: 'noise', hz: 970, ms: 355, gain: 0.52, delay: IC_COLLAPSE.burstMs },
                { kind: 'tone', type: 'sine', hz: 155, end: 42, ms: 405, gain: 0.75, delay: IC_COLLAPSE.burstMs },
                { kind: 'noise', hz: 2100, ms: 145, gain: 0.21, delay: IC_COLLAPSE.burstMs + 175 },
            ],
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
        evolve: {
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
        if (!['main', 'play', 'showcase', 'build', 'settings', 'help'].includes(screen))
            return { screen: 'main' };
        if (screen === 'build') {
            query.delete('mode');
            if (!Object.hasOwn(BLOCKS, item)) item = 'barracks';
        }
        return { screen, item, query };
    },
});
function soloOverlayOpen() {
    return activeScreen === 'settings' || activeScreen === 'help';
}
function scenePaused() {
    if (multiplayerMode()) return modalOpen || document.hidden || state.status !== 'playing' || multiplayer?.transitioning || !multiplayer?.connected;
    return paused || modalOpen || soloOverlayOpen() || document.hidden || state?.status !== 'playing';
}
function releaseControls() {
    hoveredCell = null;
    hoverWorld = null;
    fieldJump.reset();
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
    if (open && inspectedSite) focusVillage();
    if (open) fieldJump.reset();
    document.body.classList.toggle('map-open', open);
    $('map-portal-controls').hidden = !open || !state?.openWorld;
    if (!open) {
        resetRadarForecast();
        $('board-news').open = false;
        $('gate-layout').hidden = true;
        $('victory-layout').hidden = true;
    } else if (rulesOf(state).localRadar) {
        // The map replaces the preceding location/clear banner, not new command feedback.
        $('toasts').querySelectorAll('.milestone').forEach(el => el.remove());
    }
    if (minimap.source === state) updateMinimap();
    if (open && state?.openWorld) updateMapPortalControls();
    const button = $('minimap-toggle');
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute(
        'aria-label',
        open ? tr('회로 지도 닫기', 'Close circuit map') : tr('회로 지도 열기', 'Open circuit map'),
    );
}
function closeMapToField() {
    setMapOpen(false);
    renderGuide();
    $('minimap-toggle').focus({ preventScroll: true });
}
function navigate(screen, item) {
    if (screen === 'build') item ??= selectedBuilding;
    navigation.navigate({ screen, item });
}
function closeToPlay() {
    navigate(state?.mode === 'showcase' ? 'showcase' : 'play');
}
function returnToPriorRoute() {
    navigation.navigate(priorRoute);
}
function setRoute(route) {
    const old = activeScreen;
    if (community && route.screen === 'main' && old !== 'main') {
        void community.requestReturn();
        return;
    }
    const wasPlanning = facilityPlanning();
    activeScreen = route.screen;
    if (activeScreen === 'main' && multiplayer) closeMultiplayer();
    const stage = route.query.get('stage');
    facilityMode = activeScreen !== 'build'
        ? null
        : ['place', 'manage', 'move'].includes(stage)
          ? stage
          : 'build';
    const cell = facilityMode === 'build' && /^(\d{1,2}),(\d{1,2})$/.exec(route.query.get('cell'));
    selectedBuildCell = cell ? { col: Number(cell[1]), row: Number(cell[2]) } : null;
    if (!['settings', 'help'].includes(activeScreen)) priorRoute = route;
    if (activeScreen === 'build') selectedBuilding = route.item;
    if (facilityMode !== 'place' || selectedBuilding !== 'barracks') selectedRecipe = null;
    if (old === 'build' && activeScreen === 'build' && !wasPlanning && !facilityPlanning()) {
        updateFacilityBrowser();
        scheduleVillageFrame();
        return;
    }
    if (wasPlanning && !facilityPlanning() && buildReturnView && renderer && state) {
        renderer.camera.zoom = buildReturnView.zoom;
        follow = true;
        renderer.focus(state.base.x + (renderer.narrow ? 112 : 240), state.base.y - 10, true);
        buildReturnView = null;
    }
    inspectedBuildingId = null;
    if (facilityMode !== 'manage') guidedDemolition = null;
    document.body.classList.toggle('placement-mode', facilityPlanning());
    closeResourceDetails();
    setMapOpen(false);
    const campaignRoute =
        activeScreen === 'play' || (old === 'main' && activeScreen === 'build');
    if (campaignRoute && !expeditionMode()) {
        resumeCampaign();
    } else if (activeScreen === 'showcase' && !preview?.playable) {
        beginPreview(true, previewSize);
    } else if (!state || (activeScreen === 'main' && preview?.playable !== false)) {
        beginPreview(false);
    }
    if ((facilityMode === 'manage' || facilityMode === 'move') && route.query.has('building')) {
        const id = Number(route.query.get('building'));
        inspectedBuildingId = state.buildings.find((building) => building.id === id)?.id ?? null;
    }
    $('home').hidden = activeScreen !== 'main';
    syncMultiplayerEntry();
    $('hud').hidden = activeScreen === 'main';
    document.body.classList.toggle('board-map', usesBoardMinimap() && activeScreen === 'play');
    const growth = activeScreen === 'build';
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

    $('facility-browser').hidden = facilityMode === 'move';
    $('village-expansion').hidden = facilityMode !== 'manage';
    $('block-patterns').hidden = facilityMode === 'manage' || facilityMode === 'move';
    $('facility-detail').hidden = facilityMode === 'manage' || facilityMode === 'move';
    $('build-placement').hidden = !facilityPlanning();
    if (activeScreen === 'build') updateFacilityMode();
    if (activeScreen === 'settings') syncSettings();
    releaseControls();
    syncLocalExpeditionControl();
    updateHUD();
    updatePause();
    if (facilityPlanning() && !wasPlanning) {
        buildReturnView = { ...renderer.camera, follow };
        follow = true;
    }
    if (growth) scheduleVillageFrame();
    if (old === 'build' && activeScreen === 'play') {
        renderGuide();
        frameFirstHuntOnReturn();
    }
}
function beginPreview(playable = false, size = 100) {
    resetDefeatCinematic();
    raidView = null;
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
let trackedObjective = null;
let expeditionRecommendation = null;
function beginCampaign(next, guideCompleted = false) {
    resetDefeatCinematic();
    syncGuide(next, guideCompleted);
    trackedObjective = null;
    expeditionRecommendation = null;
    $('toasts').replaceChildren();
    raidView = null;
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
    buildConstructionUI();
    updateCommandBar();
    updateHUD();
}
function launchCampaign(save, completed = false) {
    if (startingCampaign) return;
    const previous = campaignClient;
    const next = openExpeditionClient({
        save,
        initiallyHidden: document.hidden,
        onStatus() {},
        onLanded() {
            if (campaignClient === next && guideState === state) guide.jumped = true;
        },
        onEffects: handleEvents,
        onError(error) {
            if (startingCampaign === next) startingCampaign = null;
            if (campaignClient === next) campaignClient = null;
            next.close();
            saveError(error);
            if (community) return community.fail(tr('원정을 열 수 없어요.', 'Could not load the expedition.'));
            if (!campaignClient && activeScreen !== 'main') navigate('main');
        },
        onWorld(client, cause) {
            const view = client.player;
            if (startingCampaign === client) {
                startingCampaign = null;
                campaignClient = client;
                previous?.close();
                sentLocalControl = null;
                minimap.firstScan = save ? null : { startedMs: null };
                beginCampaign(view, completed);
                if (activeScreen === 'main') navigate('play');
                community?.ready();
            } else if (campaignClient === client) {
                if (guideState === state) guidesByState.set(view, guide);
                state = view;
                campaign = view;
                if (cause === 'rebuild') {
                    $('result-overlay').hidden = true;
                    modalOpen = false;
                    resultShown = false;
                    closeToPlay();
                    focusVillage();
                }
            }
        },
    });
    startingCampaign = next;
}
async function startNew() {
    await audio.unlock();
    if (startingCampaign) return;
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
    launchCampaign(null);
}
function resumeCampaign() {
    if (campaignClient?.player) beginCampaign(campaignClient.player);
    else if (!startingCampaign)
        launchCampaign(savedCampaign, storage.data?.firstExpeditionGuideComplete);
}
async function continueGame() {
    await audio.unlock();
    if (!campaign && !savedCampaign) return startNew();
    if (campaignClient?.player) {
        resumeCampaign();
        navigate('play');
    } else if (!startingCampaign) {
        launchCampaign(savedCampaign, storage.data?.firstExpeditionGuideComplete);
    }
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
    if (['recall', 'move', 'portal', 'attack'].includes(command.type)) {
        raidView = null;
        if (inspectedSite) {
            inspectedSite = null;
            follow = true;
        }
        if (trackedObjective?.kind === 'deposit' && (command.type !== 'move' ||
            command.x !== trackedObjective.moveX || command.y !== trackedObjective.moveY)) trackedObjective = null;
    }
    if (guideState === state && !settings.guideOff && !scenePaused()) noteHuntOrder(guide, state, command);
    if (state.expeditionDisplay) {
        if (!multiplayerMode() || !scenePaused()) activeExpeditionClient()?.command(command);
        return;
    }
    if (paused) {
        if (paused && !managementCommands.has(command.type)) return;
        applyCommand(state, command);
        handleEvents(state);
        updateHUD();
    } else {
        if (command.type === 'repair' && pending.some((next) => next.type === 'repair')) return;
        if (
            command.type === 'demolish' &&
            pending.some(
                (next) => next.type === command.type && next.buildingId === command.buildingId,
            )
        )
            return;
        if (['expand-village', 'moveFacility'].includes(command.type) &&
            pending.some((next) => next.type === command.type)) return;
        if (command.type === 'village-jump-aim') {
            const last = pending.at(-1);
            if (last?.type === command.type) { pending[pending.length - 1] = command; return; }
        }
        pending.push(command);
    }
}
// Keep activity in the map log. A single field notice may surface between
// combat and management actions, with rival news first.
const newsPriority = { rise: 1, arrival: 2, revenge: 3 };
function notifyVillage(current, news) {
    if (current.status !== 'playing' || activeScreen !== 'play' || modalOpen || resourceFocus ||
        document.body.classList.contains('map-open')) return;
    const report = getBattleReport(current);
    // A revenge kill already has a named, actionable encounter result.
    if (news.kind === 'revenge' && report?.latest?.endMs === current.elapsedMs &&
        report.latest.drop && report.latest.identity?.rivalry) return;
    if (news.kind === 'rise' && (report?.fights.size || !$('battle-hud').hidden)) return;
    const wrap = $('toasts');
    if (wrap.querySelector('.warning, .milestone')) return;
    const notice = toast(newsText(news, settings.language), news.kind === 'arrival', news.kind !== 'arrival');
    notice?.classList.add('village-news');
}
function handleEvents(current, events = current.events.splice(0)) {
    const audible = activeScreen !== 'main' && !debugMode;
    let bulletin;
    for (const event of events) {
        if (event.type === 'villageNews') {
            if (newsPriority[event.news.kind] > (newsPriority[bulletin?.kind] ?? 0))
                bulletin = event.news;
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
                    fieldVictory: 'unlock',
                    portal: 'unlock',
                    moveFacility: 'produce',
                    transform: 'evolve',
                    rebuild: 'produce',
                }[event.type] ?? event.type,
                0.7,
            );
        if (activeScreen !== 'main' && event.type === 'deposit') pulseResource('parts');
        if (activeScreen !== 'main' && event.type === 'energy') pulseResource('energy');
        if (activeScreen === 'main') continue;
        if (event.type === 'portal' || event.type === 'rebuild') {
            raidView = null;
            renderer.invalidatePresentation();
            renderer.setWorld(current);
            if (event.type === 'portal' && current.base.compactGrid) renderer.focusPortalArrival(current.base);
            else renderer.focus(current.base.x, current.base.y, true);
            follow = true;
            hoverWorld = null;
            if (event.type === 'portal' && !current.multiplayer) {
                trackedObjective = null;
                expeditionRecommendation = null;
                $('toasts').replaceChildren();
                const name = boardName(CONFIG.boards[event.board]);
                toast(tr(`${name} 도착`, `Arrived in ${name}`), false, true);
                continue;
            }
        }
        if (event.type === 'build' && event.villageExpanded) {
            pulseResource('parts');
            hoveredCell = null;
            hoverWorld = null;
            scheduleVillageFrame();
        }
        if (event.type === 'moveFacility') {
            const facility = current.buildings.find((b) => b.id === event.buildingId);
            if (facility && inspectedBuildingId === event.buildingId) inspectBuilding(facility);
            lastHUDMs = 0;
        }
        if (event.regionCleared && current.openWorld && !current.multiplayer) {
            $('toasts').replaceChildren();
            toast(tr('거점 격파!', 'Stronghold cleared!') + ' · ' +
                current.clearedRegions.length + '/' + CONFIG.boards.length, false, true);
            continue;
        }
        const placed = event.type === 'evolve' || event.type === 'transform' || event.type === 'build';
        if (placed && facilityPlanning()) {
            hoveredCell = null;
            hoverWorld = null;
            if (selectedRecipe && event.buildingType === selectedRecipe.type)
                selectedRecipe = null;
        }
        if (placed && facilityMode === 'build' && selectedBuildCell)
            navigation.replace({ screen: 'build', item: selectedBuilding });
        if (event.type === 'demolish') {
            if (event.refund.parts > 0) pulseResource('parts');
            if (event.refund.energy > 0) pulseResource('energy');
            if (facilityMode === 'manage' && inspectedBuildingId === event.buildingId &&
                guidedDemolition?.buildingId === event.buildingId) {
                const { type } = guidedDemolition;
                guidedDemolition = null;
                navigation.replace({ screen: 'build', item: type, query: 'stage=place' });
            } else if (facilityMode === 'manage' && inspectedBuildingId === event.buildingId) {
                navigation.replace({
                    screen: 'build',
                    item: selectedBuilding,
                    query: { stage: 'manage' },
                });
                $('facility-mode-manage').focus();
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
                'evolve',
                'transform',
                'moveFacility',
                'rebuild',
            ].includes(event.type)
        )
            toast(
                settings.language === 'en' ? eventEnglish(event) : event.text,
                event.type === 'warning',
                false,
                (placed && !event.villageExpanded) || event.type === 'demolish',
            );
    }
    if (bulletin) notifyVillage(current, bulletin);
}
const EFFECT_SOUND = {
    'turret-arc': 'arc',
    'turret-fire': 'shoot',
    'turret-impact': 'spark',
    'special-launch': 'shoot',
    'special-impact': 'hit',
    'shield-block': 'hit',
    pierce: 'shoot',
    'ic-collapse': 'collapse',
    'orbit-hit': 'rotorContact',
    hit: 'hit',
    kill: 'kill',
};
function effectSound(effect) {
    if (effect.type === 'turret-fire' && effect.turret === 'missileTurret') return 'ignition';
    if (effect.type === 'special-impact') {
        if (effect.attackKind === 'missile') return 'detonation';
        if (effect.attackKind === 'artillery') return 'bombardment';
    }
    return EFFECT_SOUND[effect.type];
}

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
            const sound = effectSound(effect);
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
    if (event.code === 'repair-cost') return `Repair needs ${CORE_REPAIR_COST.parts} parts and ${CORE_REPAIR_COST.energy} power.`;
    if (event.code === 'unique') return 'Only one ' + socketLabel(event.buildingType) + ' per village.';
    if (event.type === 'move-recovery') return 'Making room to turn.';
    if (event.code === 'move-route-blocked' && event.turnRecoveryExhausted)
        return 'No way out. Choose a different destination.';
    if (event.type === 'build' && event.villageExpanded)
        return `Village Lv.${event.level} · +${event.addedCells} cells`;
    if (event.type === 'build')
        return nameFor(event.buildingType, CONFIG.buildings[event.buildingType]) +
            (event.complete ? ' · Complete' : ' · Building');
    if (event.type === 'demolish')
        return nameFor(event.buildingType, CONFIG.buildings[event.buildingType]) +
            ' demolished · +' + event.refund.parts + ' parts';
    if (event.type === 'repair') return 'Core repaired.';
    if (event.type === 'portal') return 'Arrived in ' + boardName(CONFIG.boards[event.board]);
    if (event.type === 'unlock' && event.worldOpened) return 'Training complete. Explore the world through portals!';
    if (event.type === 'unlock')
        return event.regionCleared ? 'Regional stronghold defeated.' : 'A new circuit is open!';
    if (event.type === 'evolve') return unitName(event.unitType) + (event.complete ? ' · Complete' : ' · Linked');
    if (event.type === 'transform')
        return socketLabel(event.previousType) + ' → ' + socketLabel(event.buildingType);
    if (event.type === 'moveFacility') return 'Facility repositioned.';
    if (event.type === 'rebuild')
        return event.protectionSeconds
            ? `Village rebuilt · Core protected for ${event.protectionSeconds}s`
            : 'Village rebuilt.';
    if (event.type === 'warning' && event.text?.startsWith('일꾼이 없어'))
        return 'No workers left. A new worker is on the way.';
    return event.text;
}
function selectCommand(command) {
    if (command === 'recall') {
        issue({ type: 'recall' });
        selectedCommand = DEFAULT_COMMAND;
        pulseCommand('recall');
        toast(tr('집결 명령을 내렸어요.', 'Rally ordered.'));
    } else selectedCommand = command;
    updateCommandBar();
    if (command === 'attack' && expeditionMode()) focusGuideHunt();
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
    if (defeatCinematic.active || modalOpen || document.hidden || document.elementFromPoint(x, y) !== $('world'))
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
    const portal = exploration(state).portals.find((p) => Math.hypot(point.x - p.x, point.y - p.y) <= PORTAL.radius);
    if (portal) {
        issue({ type: 'portal', to: portal.to });
        follow = true;
        return;
    }
    if (selectedCommand === 'attack') {
        const nearest = renderer.pickHostile(state, x, y);
        if (nearest?.isCore && rulesOf(state).localRadar)
            return advanceOnVillage(nearest, true);
        issue(
            nearest
                ? { type: 'attack', x: nearest.x, y: nearest.y, targetId: nearest.id }
                : { type: 'attack', x: point.x, y: point.y },
        );
    } else {
        issue({ type: 'move', x: point.x, y: point.y });
    }
}
function fieldJumpAllowed(x, y) {
    return Boolean(activeScreen === 'play' && state?.openWorld && rulesOf(state).villageJump &&
        !resourceFocus && !document.body.classList.contains('map-open') && !scenePaused() &&
        document.elementFromPoint(x, y) === $('world') && VillageJump.ready(state.base, state.elapsedMs));
}
const fieldJump = new VillageJumpInput(
    (x, y) => {
        if (!fieldJumpAllowed(x, y)) return;
        const point = renderer.screenToWorld(x, y);
        issue({ type: 'village-jump-aim', ...point });
    },
    heldMs => {
        if (activeScreen !== 'play' || scenePaused()) return;
        follow = true;
        issue({ type: 'village-jump', heldMs });
    },
    () => {
        for (let i = pending.length - 1; i >= 0; i--)
            if (pending[i].type === 'village-jump-aim') pending.splice(i, 1);
        if (state?.base?.jumpAim && rulesOf(state).villageJump) {
            if (state.expeditionDisplay) activeExpeditionClient()?.command({ type: 'village-jump-cancel' });
            else applyCommand(state, { type: 'village-jump-cancel' });
        }
    },
);
const actions = new ActionState();
const points = new Map();
let suppressTap = null;
let pinchDistance = 0,
    pinchCenter = null;
const keySample = {};
const POINTER_DRAG_SLOP = 10;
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
        Space: 'pause',
        Escape: 'escape',
    },
    pointerButtons: { 0: 'point', 1: 'pan', 2: 'context' },
    touchAction: 'none',
    excludeTarget: (target, event) => {
        if (event.code === 'Escape') return false;
        // Space는 포커스된 버튼을 실행하지 않고 일시정지/재개로 고정한다.
        if (event.code === 'Space' && ['play', 'build', 'showcase'].includes(activeScreen) && !modalOpen)
            return false;
        return Boolean(
            target?.closest?.('input,textarea,select,button,a,[contenteditable],[data-gamekit-ui]'),
        );
    },
    gestures: { tap: 'point', tapMs: 500, dragSlop: POINTER_DRAG_SLOP },
    onGesture: (event) => {
        if (suppressTap === event.pointerId) { suppressTap = null; return; }
        if (placingFacility()) placeOnVillage(event.x, event.y);
        else if (facilityMode === 'manage') manageOnVillage(event.x, event.y);
        else pointCommand(event.x, event.y, true);
    },
    onPointer: (event) => {
        const { type, pointerId, x, y } = event;
        if (type === 'down') {
            suppressTap = null;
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
            if (points.size > 1) {
                fieldJump.reset();
                for (const point of points.values()) point.pinched = true;
                buildStroke = null;
            } else if (facilityMode === 'place' && event.originalEvent.button === 0 &&
                document.elementFromPoint(x, y) === $('world') &&
                renderer.screenToBuildCell(x, y, state).inBounds) {
                const first = renderer.screenToBuildCell(x, y, state);
                const radar = activeRadarPlacement();
                if (!radar || (radar.square && allowsRadarPlacement(state, radar, first.col, first.row)))
                    buildStroke = new BuildStroke(pointerId, selectedBuilding, POINTER_DRAG_SLOP);
                buildStroke?.samplePointer(event, buildStrokeCell);
            } else if (event.originalEvent.button === 0 && fieldJumpAllowed(x, y))
                fieldJump.begin(pointerId, { x, y, timeStamp: event.originalEvent.timeStamp });
        }
        // GameKit cancels the tap after 500 ms. Touch-and-hold lets players
        // inspect the exact cell price without committing the placement.
        if (type === 'down' || type === 'move') {
            if (placingFacility() && renderer && state) {
                const cell = renderer.screenToBuildCell(x, y, state);
                hoverWorld = cell.inBounds ? cell : null;
                if (cell.inBounds && !buildStroke?.dragged) previewCell(cell.col, cell.row);
                else hoveredCell = null;
            } else if (type === 'move' && facilityMode !== 'manage') hoverWorld = renderer?.screenToWorld(x, y);
        }
        if (type === 'move') {
            const old = points.get(pointerId);
            if (!old) return;
            const dx = x - old.x,
                dy = y - old.y;
            old.x = x;
            old.y = y;
            if (Math.hypot(x - old.startX, y - old.startY) > POINTER_DRAG_SLOP) old.dragged = true;
            if (!fieldRoutes.includes(activeScreen) || modalOpen || defeatCinematic.active) return;
            if (buildStroke?.pointerId === pointerId) {
                buildStroke.samplePointer(event, buildStrokeCell);
                if (buildStroke.dragged) refreshBuildStroke();
                return;
            }
            if (points.size === 1 && fieldJump.move(pointerId, x, y, old.dragged)) return;
            // Construction keeps the village framing fixed; the build panel
            // has no village-view button to recover a panned camera.
            if (activeScreen === 'build') return;
            if (points.size === 2) {
                inspectedSite = null;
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
                inspectedSite = null;
                renderer.pan(dx, dy);
                follow = false;
            }
        }
        if (type === 'up' || type === 'cancel') {
            const old = points.get(pointerId);
            if (buildStroke?.pointerId === pointerId) {
                if (type === 'up') {
                    buildStroke.samplePointer(event, buildStrokeCell);
                    if (buildStroke.dragged) {
                        suppressTap = pointerId;
                        // No cancel gesture: releasing anywhere, including over
                        // the build panel, builds the previewed combination.
                        // A mistaken building is removed with demolition.
                        if (facilityMode === 'place' && buildStroke.buildingType === selectedBuilding &&
                            !modalOpen && !document.hidden) {
                            refreshBuildStroke();
                            for (const cell of buildStroke.accepted) requestConstruction(cell);
                        }
                    }
                }
                buildStroke = null;
            }
            if (old?.pinched) suppressTap = pointerId;
            if (fieldJump.finish(pointerId, event.originalEvent, type !== 'up' || !fieldJumpAllowed(x, y)))
                suppressTap = pointerId;
            if (type === 'up' && old?.button === 2 && !old.dragged && activeScreen !== 'build')
                pointCommand(x, y);
            points.delete(pointerId);
            pinchDistance = 0;
            pinchCenter = null;
        }
    },
    onRelease: () => {
        buildStroke = null;
        fieldJump.reset();
        points.clear();
        pinchDistance = 0;
        pinchCenter = null;
    },
});
for (const type of ['keydown', 'keyup'])
    document.addEventListener(type, (event) => {
        if (event.code !== 'Space' || modalOpen) return;
        if (!['play', 'build', 'showcase'].includes(activeScreen)) return;
        if (event.target?.closest?.('button,a,input,textarea,select,[contenteditable]'))
            event.preventDefault();
    }, true);
$('world').addEventListener(
    'wheel',
    (event) => {
        if (fieldRoutes.includes(activeScreen) && !modalOpen && !defeatCinematic.active) {
            event.preventDefault();
            if (activeScreen === 'build') return;
            inspectedSite = null;
            renderer.zoomBy(Math.exp(-event.deltaY * 0.001), event.clientX, event.clientY);
            follow = false;
        }
    },
    { passive: false },
);
function collectInput() {
    if (defeatCinematic.active) return;
    for (const name of [
        'move',
        'attack',
        'recall',
        'focus',
        'growth',
        'build',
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
            } else if (document.body.classList.contains('map-open')) closeMapToField();
            else if (facilityMode === 'manage' && inspectedBuildingId !== null)
                navigation.replace({ screen: 'build', item: selectedBuilding, query: { stage: 'manage' } });
            else if (facilityPlanning()) navigate('build');
            else if (activeScreen === 'settings' || activeScreen === 'help') returnToPriorRoute();
            else if (activeScreen === 'build') closeToPlay();
            else if (activeScreen !== 'main') togglePause();
        } else if (activeScreen !== 'main' && !modalOpen) {
            if (['move', 'attack', 'recall'].includes(name) && !scenePaused()) selectCommand(name);
            if (name === 'focus') focusVillage();
            if (name === 'growth') openGuidedGrowth();
            if (name === 'build') navigate('build');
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
    if (paused && !state.expeditionDisplay) {
        // The showcase keeps its in-window clock; active expedition control is worker-owned.
        for (const command of pending.splice(0))
            if (managementCommands.has(command.type)) applyCommand(state, command);
        handleEvents(state);
    }
    syncLocalExpeditionControl();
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
function observedChallenges(view) {
    const rivals = view.villages.filter(point => !point.fighting && !point.interception);
    if (view.stronghold?.power && !view.stronghold.cleared && !view.stronghold.interception)
        rivals.push({ ...view.stronghold, kind: 'gate' });
    return observedPatrols(state, view).concat(rivals.map(point => ({
        ...point, kind: point.kind ?? 'village', strength: point.power.full,
    })));
}

function refreshChallenge(target, view, observed) {
    if (!target) return null;
    const contact = observed.find(point => point.kind === target.kind && point.id === target.id &&
        point.generation === target.generation);
    if (contact) {
        const { x, y, unitId } = contact;
        Object.assign(target, { x, y, unitId });
        target.strength = Math.max(target.strength, contact.strength);
    }
    if (!target.order && scoutOrderMatches(state, target)) target.order = { x: state.order.x, y: state.order.y };
    const atLastPosition = sees(target);
    if (target.kind === 'patrol') {
        if (!atLastPosition && !target.order) return target;
        const group = boardRecord(state).ecology.groups[target.id];
        const gone = group?.generation !== target.generation || !group.members.some(member => member.entityId != null);
        return gone ? null : target;
    }
    if (target.kind === 'gate') return state.clearedRegions.includes(view.boardId) ? null : target;
    if (view.lastVictory?.id === target.id || (atLastPosition && !view.villages.some(point => point.id === target.id)))
        return null;
    return target;
}

function clearGroundPoint(map, point, gap) {
    const { x, y } = point;
    return x > gap && y > gap && x < map.width - gap && y < map.height - gap &&
        !map.terrainWalls?.some(wall => x > wall.x - gap && x < wall.x + wall.w + gap &&
            y > wall.y - gap && y < wall.y + wall.h + gap) &&
        !map.landmarks.some(rock => Math.hypot(rock.x - x, rock.y - y) < rock.r + gap);
}

function reconPoint(view, rejected) {
    const map = getWorldMap(state);
    const { width, height } = map;
    const gap = Math.max(hullFarthestDistance(state.base, state.base) + 16, 160);
    const { activeRadius, simulationChunk } = OPEN_WORLD;
    const dangers = [...view.villages, view.stronghold].filter(enemy => enemy && !enemy.cleared &&
        enemy.power && enemy.power.full > view.power.troops * 1.2);
    const safe = point => clearGroundPoint(map, point, gap) &&
        !rejected.has(chunkAt(point.x, point.y)) &&
        !dangers.some(enemy => Math.hypot(enemy.x - point.x, enemy.y - point.y) < simulationChunk);
    const unknown = point => !view.chunks.has(chunkAt(point.x, point.y)) && safe(point);
    const signals = (view.reading?.threats ?? []).filter(point => !point.boss && unknown(point));
    if (signals.length) return signals.reduce((best, p) =>
        Math.hypot(p.x - state.base.x, p.y - state.base.y) < Math.hypot(best.x - state.base.x, best.y - state.base.y) ? p : best);
    // Choose the nearest unmapped lane rather than sending the player to a random compass heading.
    let best = null, nearest = Infinity;
    for (let y = simulationChunk / 2; y < height; y += simulationChunk) {
        for (let x = simulationChunk / 2; x < width; x += simulationChunk) {
            const distance = Math.hypot(x - state.base.x, y - state.base.y);
            if (distance < activeRadius || distance >= nearest ||
                campaignDiscovered(state, x, y) || !unknown({ x, y })) continue;
            best = { x, y };
            nearest = distance;
        }
    }
    return best;
}

function recommendationVisit(view) {
    if (!expeditionRecommendation || expeditionRecommendation.board !== view.boardId)
        expeditionRecommendation = { board: view.boardId, target: null, recon: null, rejected: new Set(), lastScoutSearch: null, view: null };
    return expeditionRecommendation;
}

function scoutingDestination(view, visit) {
    if (visit.recon) {
        const point = visit.recon;
        const busy = movingToGoal({ kind: 'scout', point }) || state.base.jump;
        const settling = point.issued != null && view.tick <= point.issued + 10;
        if (!busy && !settling) {
            if (sees(point)) visit.recon = null;
            else if (point.issued != null && !state.base.target) {
                visit.rejected.add(chunkAt(point.x, point.y));
                visit.recon = null;
            }
        }
    }
    const search = `${chunkAt(state.base.x, state.base.y)}:${view.chunks.size}:${view.reading?.tick}:${visit.rejected.size}`;
    if (!visit.recon && search !== visit.lastScoutSearch) {
        visit.lastScoutSearch = search;
        visit.recon = reconPoint(view, visit.rejected);
    }
    return visit.recon;
}

function sendScout(view, point) {
    if (scenePaused())
        return toast(tr('원정을 계속한 뒤 이동하세요.', 'Resume before moving.'), true);
    if (state.base.jump || getPortalTravel(state) || view.power.troops <= 0) return;
    const visit = recommendationVisit(view);
    if (visit.recon?.issued != null && view.tick <= visit.recon.issued + 10) return;
    visit.recon = { ...point, issued: view.tick };
    goToFieldPoint('move', point);
}

function recommendationFor(view) {
    const visit = recommendationVisit(view);
    if (visit.view === view) return visit.goal;
    const observed = observedChallenges(view);
    const current = refreshChallenge(visit.target, view, observed);
    const combat = getCombatAlert(state);
    const choice = ExpeditionGoal.challenge(observed, state.base, view.power.troops, current,
        Boolean(current?.order || combat?.count));
    visit.view = view;
    visit.target = choice === current ? current : { ...choice, order: null, selectedStrength: view.power.troops };
    if (choice) {
        visit.lastScoutSearch = null;
        visit.recon = null;
        return visit.goal = { kind: 'fight', point: visit.target };
    }
    if (!(view.power.troops > 0)) return visit.goal = { kind: 'reinforce' };
    const point = scoutingDestination(view, visit);
    if (point) return visit.goal = { kind: 'scout', point };
    // If we have no more unscouted ground, a safe regional gate still opens the next board.
    const gate = observed.find(point => point.kind === 'gate' && point.strength <= view.power.troops);
    if (gate) {
        visit.target = { ...gate, routeGate: true, order: null, selectedStrength: view.power.troops };
        return visit.goal = { kind: 'fight', point: visit.target };
    }
    return visit.goal = { kind: 'explore' };
}

function expeditionGoal(view = exploration(state)) {
    const ready = settings.guideOff || guide.step >= GUIDE_STEPS.length;
    const travel = getPortalTravel(state);
    return ExpeditionGoal.resolve(view, state.openedRegions, trackedObjective, travel,
        ready && !travel ? recommendationFor(view) : undefined, state.clearedRegions.includes(view.boardId));
}

function trackExpeditionGoal(kind, point) {
    if (!state.openWorld || !rulesOf(state).localRadar) return;
    trackedObjective = { kind, boardId: getCampaignBoard(state), to: point.to, x: point.x, y: point.y };
}

const joinStatus = (...items) => items.filter(Boolean).join(' · ');
function goalMarker(point) {
    const marker = point && screenPoint(point.x, point.y);
    return marker && document.elementFromPoint(marker.x, marker.y) === $('world') ? marker : null;
}
function goalDirection(point, visibleMarker) {
    if (!point || visibleMarker) return '';
    const { label, distance } = worldDirection(point);
    return `${label} · ${distance.toLocaleString(settings.language)}`;
}

function movingToGoal(goal) {
    const { kind, point } = goal;
    const order = state.order;
    if (kind === 'fight') return scoutOrderMatches(state, point);
    if (kind === 'scout') return Boolean(state.base.target && order.type === 'follow' &&
        order.x === point.x && order.y === point.y);
    if (kind === 'gate') return order.type === 'attack' && order.x === point.x && order.y === point.y;
    const track = trackedObjective;
    return kind === 'deposit' && track?.kind === 'deposit' && track.x === point.x && track.y === point.y &&
        Boolean(state.base.target && order.type === 'follow' && order.x === track.moveX && order.y === track.moveY);
}

function expeditionGoalContent() {
    const view = exploration(state);
    const goal = expeditionGoal(view);
    const moving = movingToGoal(goal);
    const action = goal.kind === 'fight' && !(view.power.troops > 0) ? null : ExpeditionGoal.action(goal, moving);
    const use = action && (() => useExpeditionGoal(goal, action));
    const position = goalDirection(goal.point);
    if (goal.kind === 'portal') {
        const name = boardName(CONFIG.boards[goal.point.to]);
        return {
            title: goal.travel?.held ? tr(`${name} 이동 중단`, `${name}: travel paused`)
                : goal.travel ? tr(`${name} 이동 중`, `Travelling to ${name}`) : tr(`${name} 포털`, `${name} portal`),
            detail: joinStatus(position,
                goal.travel?.held && tr('⚠ 경로에 적이 있어요', '⚠ Enemies on the route'),
                goal.travel?.waiting && tr('도착 지점 찾는 중', 'Finding a landing spot')),
            action, use,
        };
    }
    if (goal.kind === 'deposit') return {
        title: moving ? tr('광맥으로 이동 중', 'Travelling to deposit') : tr('광맥에서 부품 모으기', 'Gather parts from a deposit'),
        detail: joinStatus(position, goal.point.parts ? tr('부품 ', 'Parts ') + Math.floor(goal.point.parts).toLocaleString() : ''),
        action, use,
    };
    if (goal.kind === 'fight') {
        const target = goal.point;
        const name = target.kind === 'patrol' ? tr('적 순찰대', 'Enemy patrol')
            : target.kind === 'gate' ? strongholdLabel(target) : compactVillageName(target, false);
        const warning = !(view.power.troops > 0) ? tr('병력 충원 중', 'Replenishing squads')
            : target.order && target.strength > view.power.troops * 1.2 ? tr('⚠ 병력 감소', '⚠ Reduced forces')
                : target.routeGate ? tr('다음 기판 개방', 'Opens the next board') : '';
        const marker = goalMarker(target);
        return { title: moving ? tr(`${name} 진격 중`, `Advancing on ${name}`) : name,
            detail: joinStatus(marker ? '' : position, warning), action, use, enemyPoint: marker };
    }
    if (goal.kind === 'scout') return {
        title: moving ? tr('정찰 중', 'Scouting') : tr('다음 적을 찾아 정찰', 'Scout for the next enemy'),
        detail: position, action, use,
    };
    if (goal.kind === 'reinforce') return {
        title: tr('병력 충원 중', 'Replenishing squads'),
    };
    if (goal.kind === 'gate') {
        const board = boardName(CONFIG.boards[view.boardId]);
        const danger = ['danger', 'extreme'].includes(goal.point.risk) || goal.point.interception;
        return { title: moving ? tr(`${board} 거점으로 진격 중`, `Advancing on the ${board} stronghold`)
            : tr(`${board} 거점 격파`, `Defeat the ${board} stronghold`),
        detail: joinStatus(position, danger ? tr('⚠ 위험', '⚠ Danger')
            : !goal.point.power ? tr('정찰 전', 'Unscouted') : ''), action, use };
    }
    return { title: tr('주변 기판 탐험하기', 'Explore nearby circuits'),
        actionLabel: tr('지도', 'Map'), use: () => setMapOpen(true) };
}

function useExpeditionGoal(presented, action) {
    const current = expeditionGoal();
    if (!ExpeditionGoal.same(presented, current) || ExpeditionGoal.action(current, movingToGoal(current)) !== action) {
        renderGuide();
        return;
    }
    if (current.kind === 'portal') return travelToPortal(current.point.to);
    if (current.kind === 'fight') {
        if (scenePaused()) return toast(tr('원정을 계속한 뒤 진격하세요.', 'Resume first to advance.'), true);
        if (exploration(state).power.troops <= 0) return toast(tr('병력이 충원되는 중이에요.', 'Waiting for reinforcements.'), true);
        const { point } = current;
        point.order = { x: point.x, y: point.y };
        const id = point.kind === 'patrol' ? point.unitId : point.id;
        selectCommand('attack');
        follow = true;
        issue({ type: 'attack', ...point.order, targetId: sees(point) ? id : null });
        if (point.kind !== 'patrol') watchBattle(point);
        return;
    }
    if (current.kind === 'scout') return sendScout(exploration(state), current.point);
    if (current.kind === 'gate') return advanceOnGate();
    if (current.kind === 'deposit') return moveToDeposit(current.point);
}
// Manual pan/zoom hands control back to the player. The focus button resumes
// tracking without issuing another order or changing the player's zoom.
function watchBattle(point) {
    follow = true;
    raidView = { id: point.id, x: point.x, y: point.y };
}
function updateBattleView() {
    const hud = $('battle-hud');
    const playing = activeScreen === 'play' && rulesOf(state).localRadar &&
        state.openWorld && state.status === 'playing';
    if (!follow) raidView = null;
    const target = playing && battleTarget(state);
    hud.hidden = !target || document.body.classList.contains('map-open') || Boolean(resourceFocus);
    if (!hud.hidden) {
        const name = encounterName(target);
        const label = $('battle-name');
        setText(label, name);
        const description = target.identity ? name + ' · ' + villageRecord(target) : name;
        setAttribute(label, 'title', description);
        setAttribute(label, 'aria-label', description);
        label.style.color = target.identity ? insignia(target.identity).color : '';
        setText($('battle-health'), Math.ceil(target.hp).toLocaleString() + ' / ' + target.maxHp.toLocaleString());
        $('battle-bar').style.width = Math.max(0, 100 * target.hp / target.maxHp) + '%';
        setText($('battle-focus'), tr('전투 보기', 'View fight'));
    }
    if (!playing || !raidView) return;
    if (target?.id === raidView.id) {
        raidView.x = target.x;
        raidView.y = target.y;
    } else if (sees(raidView) && !state.villages.some(v => v.id === raidView.id && v.base.hp > 0)) {
        // Hold the last visible impact in frame while the IC powers down.
        raidView.releaseMs ??= state.elapsedMs + IC_COLLAPSE.durationMs;
        if (state.elapsedMs < raidView.releaseMs) renderer.focus(raidView.x, raidView.y);
        else raidView = null;
        return;
    }
    const margin = Math.min(renderer.viewport.width, renderer.viewport.height) /
        (4 * renderer.camera.zoom);
    // Frame the approach and the encounter, never a single unit whose death changes ownership.
    const dx = state.base.x - raidView.x, dy = state.base.y - raidView.y;
    const ratio = Math.min(0.5, margin / Math.max(1, Math.hypot(dx, dy)));
    renderer.focus(raidView.x + dx * ratio, raidView.y + dy * ratio);
}
function updateVillageStatus() {
    const hp = Math.max(0, state.base.hp / state.base.maxHp),
        health = Math.ceil(hp * 100) + '%';
    const surge = state.elapsedMs < getBattleReport(state)?.warningUntilMs;
    const critical = hp < 0.3 || surge;
    document.querySelector('.village-status').classList.toggle('core-surge', surge);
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
        tr(`부품 ${CORE_REPAIR_COST.parts} · 전류 ${CORE_REPAIR_COST.energy} → 체력 최대 +${CORE_REPAIR_HP}`,
            `${CORE_REPAIR_COST.parts} parts · ${CORE_REPAIR_COST.energy} power → up to +${CORE_REPAIR_HP} HP`),
    );
}
pinmoriMultiplayer.mountBadge($('multiplayer-hud'));
const navigationPanels = [document.querySelector('.guide-pill'), document.querySelector('.minimap-wrap')];
const battleBadge = $('battle-hud');
const hudClearance = new ResizeObserver(() => {
    const navigationBottom = Math.max(...navigationPanels.map(panel => panel.getBoundingClientRect().bottom));
    document.body.style.setProperty('--navigation-bottom', Math.ceil(navigationBottom + 8) + 'px');
    document.body.style.setProperty('--battle-badge-bottom',
        Math.ceil(battleBadge.getBoundingClientRect().bottom + 8) + 'px');
});
for (const panel of [...navigationPanels, battleBadge]) hudClearance.observe(panel);

function updateMultiplayerBadge(now) {
    pinmoriMultiplayer.updateBadge({
        now,connection:multiplayer,visible:multiplayerMode() && activeScreen !== 'main',
        hidden:document.hidden,locale:settings.language,
    });
}
function updateHUD() {
    updateFieldSights();
    updateDefeatCinematic(performance.now());
    if (!state || (activeScreen === 'main' && !diagnosticsEnabled)) return;
    const view = getView(state);
    if (diagnosticsEnabled) updateDiagnostics(view);
    if (activeScreen === 'main') return;
    syncGuide(state);
    guide.view = view;
    document.body.classList.toggle('board-map', usesBoardMinimap() && activeScreen === 'play');
    updateMapPortalControls();
    discoverMapResources();

    setText($('population'), view.population);
    setText($('population-cap'), ` / ${view.cap}`);
    setText($('parts'), Math.floor(state.resources.parts).toLocaleString());
    setText($('energy'), Math.floor(state.resources.energy).toLocaleString());
    setText($('energy-cap'), ` / ${state.energyCap}`);
    updateResourceUI(view);
    const board = state.openWorld ? getCampaignBoard(state) : state.unlockedBoard;
    setText($('map-region'), boardName(CONFIG.boards[board]));
    updateVillageStatus();
    updateBattleView();
    const incoming = state.openWorld && rulesOf(state).localRadar && exploration(state).incoming;
    updateCombatHUD(state, activeScreen === 'play' && !document.body.classList.contains('map-open'),
        issue, tr, worldDirection, scenePaused(), encounterName, incoming);
    if (facilityPlanning()) updateFacilityPlanning();
    else if (activeScreen === 'build') updateFacilityBrowser();
    if (expeditionMode() && state.status !== 'playing' && !resultShown && !defeatCinematic.active) showResult();

}
function closeResourceDetails() {
    resourceFocus = null;
    document.body.classList.remove('resource-open');
    $('resource-details').hidden = true;
    $('combat-info').setAttribute('aria-expanded', 'false');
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
    $('combat-info').setAttribute('aria-expanded', String(kind === 'combat'));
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
function powerBySource({ turret, orbit, engine, magnet, radar, repair }) {
    const breakdown = [
        [tr('포탑', 'Turrets'), turret],
        [socketLabel('orbit'), orbit],
        [tr('엔진', 'Engine'), engine],
        [tr('회수기', 'Magnet'), magnet],
        [tr('레이더', 'Radar'), radar],
        [tr('수리', 'Repair'), repair],
    ];
    return breakdown.filter(([, rate]) => rate > 0)
        .map(([name, rate]) => name + ' ' + powerRate(rate)).join(' · ') || tr('소비 없음', 'No consumption');
}
const displayForce = value => Math.round(value).toLocaleString();
function updateCombatPower(power) {
    const button = $('combat-info');
    if (button.hidden === Boolean(power)) button.hidden = !power;
    if (!power) return;
    const current = displayForce(power.current);
    setText($('combat-value'), current);
    setAttribute(button, 'aria-label', tr(`전투력 ${current} · 부대 구성 보기`, `Strength ${current} · Show squads`));
    setAttribute(button, 'title', tr('마을 전투력 보기', 'Show combat strength'));
}

function updateResourceUI(view) {
    const power = state.openWorld && rulesOf(state).localRadar ? exploration(state).power : null;
    updateCombatPower(power);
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

    const recent = resourceFocus === 'combat' && getBattleReport(state)?.latest;
    const key = `${resourceFocus}:${settings.language}:${recent?.endMs ?? ''}`;
    if (resourceDetailsKey !== key) {
        resourceDetailsKey = key;
        buildResourceDetails(resourceFocus);
        if (recent) renderEncounter($('resource-body'), recent, tr, encounterName, battleSource, villageRecord);
    }
    if (resourceFocus === 'combat') {
        if (!power) return closeResourceDetails();
        setText($('detail-combat-current'), displayForce(power.current));
        setText($('detail-combat-full'), displayForce(power.full));
        setText($('detail-combat-roles'), power.roles.map(({ type, currentCount, count }) =>
            unitName(type) + ' ' + currentCount + '/' + count,
        ).join(' · ') || tr('전투 부대 없음', 'No combat squads'));
    } else if (resourceFocus === 'parts') {
        setText($('detail-parts-in-transit'), economy.partsInTransit);
        const linked = hasFacility(state, 'magnet');
        setText($('detail-hauling'), linked ? tr('전자석 회수', 'Magnet') : tr('일꾼 운반', 'Hauling'));
        setText($('detail-mining'), linked
            ? tr('회수 범위 안에서는 일꾼이 계속 채굴해요. 전류가 부족하거나 범위를 벗어나면 직접 운반해요.',
                'Workers keep mining while the magnet collects. Out of power or out of range, workers haul the parts home.')
            : tr('코어에서 일꾼을 ' + CORE_WORKER_CAPACITY + '명까지 충원해요. 일꾼은 광맥에서 부품을 캐고 마을에 가져와요.',
                'The core provides up to ' + CORE_WORKER_CAPACITY + ' workers. They mine the deposits and haul parts home.'));

        setText($('detail-working-workers'), `${economy.workingWorkers} / ${economy.workersTotal}`);
    } else {
        const status = full ? tr('저장 가득 참', 'Storage full')
            : paused ? tr('일시정지', 'Paused')
            : tr(`저장 ${Math.floor(state.resources.energy)}/${state.energyCap}`,
                `Stored ${Math.floor(state.resources.energy)}/${state.energyCap}`);
        setText($('detail-power-status'), status);
        setText($('detail-power-supply'), powerRate(economy.powerPerSecond));
        if (!$('resource-power-diagnostics').open) return;
        const recent = economy.recentRates;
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
        setText($('detail-actual-sources'), powerBySource(recent));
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
        setText($('detail-demand-sources'), paused ? tr('일시정지', 'Paused') : powerBySource({
            ...recent,
            turret: economy.turretDemandPerSecond,
            orbit: economy.orbitDemandPerSecond,
            engine: economy.engineDemandPerSecond,
        }));
        const capacity = $('detail-turret-capacity');
        setText(
            capacity,
            tr(
                `완공된 포탑 ${economy.turretCount}기 · 최대 ${powerRate(economy.turretCapacityPerSecond)}`,
                `${economy.turretCount} built turrets · Up to ${powerRate(economy.turretCapacityPerSecond)}`,
            ),
        );
        capacity.hidden = economy.turretCount === 0;
    }
}
function buildResourceDetails(kind) {
    $('locate-resource').parentElement.hidden = kind === 'combat';
    if (kind === 'combat') {
        setText($('resource-title'), tr('마을 전투력', 'Combat strength'));
        $('resource-body').innerHTML = `
            <div class="resource-facts">
                <span>${tr('현재 전투력', 'Current strength')}<b id="detail-combat-current"></b></span>
                <span>${tr('완편 시', 'Full strength')}<b id="detail-combat-full"></b></span>
            </div>
            <p><b>${tr('병력 / 정원', 'Units / capacity')}</b><br><span id="detail-combat-roles"></span></p>
            <details><summary>${tr('전투력 계산 기준', 'How strength is estimated')}</summary>
            <p class="resource-note">${tr(
                '병력과 전투 시설을 합친 추정치예요. 레이더는 현재 전투력을 필드 IC의 완편 전투력과 비교해요. 병종 상성과 범위 공격에 따라 결과가 달라져요.',
                'Estimated from squads and combat facilities. Radar compares your current strength with a field IC at full strength. Unit matchups and area attacks can change the outcome.',
            )}</p></details>`;
        return;
    }
    const parts = kind === 'parts';
    setText(
        $('resource-title'),
        parts
            ? tr('부품 채굴과 회수', 'Mining and collection')
            : tr('전류 수급', 'Power balance'),
    );
    setText(
        $('locate-resource'),
        parts
            ? tr('가까운 부품 보기', 'Show nearby salvage')
            : tr('마을 공급원 보기', 'Show power sources'),
    );
    $('resource-body').innerHTML = parts
        ? `
        <div class="resource-flow"><span>${icon('parts')}<b>${tr('채굴·전리품', 'Mine & loot')}</b></span><i>›</i><span>${icon('swarm')}<b id="detail-hauling"></b></span><i>›</i><span>${icon('chip')}<b>${tr('마을 입고', 'Delivery')}</b></span></div>
        <div class="resource-facts"><span>${tr('운반 중', 'In transit')}<b id="detail-parts-in-transit"></b></span><span>${tr('회수 중인 일꾼', 'Working workers')}<b id="detail-working-workers"></b></span></div>
        <details><summary>${tr('일꾼·회수 방식', 'Workers and collection')}</summary>
        <p id="detail-mining" class="resource-note"></p></details>`
        : `
        <div class="resource-facts">
            <span>${tr('전류 상태', 'Power status')}<b id="detail-power-status"></b></span>
            <span>${tr('공급', 'Supply')}<b id="detail-power-supply"></b></span>
        </div>
        <details id="resource-power-diagnostics">
        <summary>${tr('공급·소비 상세', 'Supply and usage details')}</summary>
        <dl class="power-breakdown">
            <div><dt>${tr('공급원', 'Supply sources')}<small id="detail-power-sources"></small></dt><dd id="detail-power-total"></dd></div>
            <div><dt>${tr('실제 소비', 'Actual use')}<small id="detail-power-window"></small><small id="detail-actual-sources"></small></dt><dd id="detail-power-spent"></dd></div>
            <div><dt>${tr('순증감', 'Net change')}<small id="detail-power-generation"></small></dt><dd id="detail-power-net"></dd></div>
            <div><dt>${tr('예상 소비', 'Est. use')}<small id="detail-demand-sources"></small><small id="detail-turret-capacity" hidden></small></dt><dd id="detail-power-demand"></dd></div>
        </dl></details>`;
    if (!parts) $('resource-power-diagnostics').ontoggle = () => {
        if (resourceFocus === 'energy') updateResourceUI(getView(state));
    };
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
                    '시야 안에 부품이 없어요. 지도를 열어 주변을 탐색하세요.',
                    'No parts in sight. Open the map to explore nearby.',
                ),
            );
    } else if (activeScreen === 'build') focusVillage();
    else {
        renderer.focusVillage(state);
        follow = false;
    }
    closeResourceDetails();
}
// ---- 첫 원정 안내: 단계 판단은 guide.js, 여기서는 문구와 가리킬 곳을 고른다.
const guidesByState = new WeakMap();
let guide = createGuide();
let guideState = null;
let guidedGrowthRoute = null;
let guideFocus = null;

function syncGuide(current, completed = false) {
    if (current === guideState || !current) return;
    guideState = current;
    if (!guidesByState.has(current)) guidesByState.set(current, createGuide(completed));
    guide = guidesByState.get(current);
}

async function campaignSaveRecord() {
    if (!campaign) {
        return {
            campaign: savedCampaign,
            firstExpeditionGuideComplete: storage.data?.firstExpeditionGuideComplete === true,
        };
    }
    return {
        campaign: await campaignClient.snapshot(),
        firstExpeditionGuideComplete: guidesByState.get(campaign)?.step === GUIDE_STEPS.length,
    };
}

function openGuidedGrowth() {
    if (guidedGrowthRoute === 'build') return enterPlacement('barracks');
    if (guidedGrowthRoute === 'radar') return enterPlacement('socket');
    enterPlacement('barracks');
}

const visibleElement = (selector) => {
    const el = document.querySelector(selector);
    return el?.checkVisibility({ visibilityProperty: true }) ? el : null;
};
function screenPoint(x, y, z = 20) {
    const point = renderer.worldToScreen(x, y, z);
    const inside =
        point.x > 30 && point.x < innerWidth - 30 && point.y > 130 && point.y < innerHeight - 90;
    return inside ? { x: point.x, y: point.y } : null;
}
function freeCellPoint(type) {
    const shown = displayedWorld();
    // A pending HUD resize is not a missing cell. Round-trip the projection
    // against this frame's picking coordinates, including while the bar resizes.
    if (!shown?.base) return null;
    const def = CONFIG.buildings[type];
    const block = BLOCKS[type];
    const extend = facilityMode !== 'move' && block &&
        (type === 'socket' || settings.guideOff || GUIDE_STEPS[guide.step]?.id !== 'separate');
    const pointAt = (col, row, requireExtension) => {
        const preview = facilityMode === 'move' ? getMovePreview(state, inspectedBuildingId, col, row)
            : getBuildPreview(state, type, col, row);
        if (!preview.ok || (preview.chain && (preview.chain.buildingId != null) !== requireExtension)) return null;
        const spot = getBuildingPosition(shown.base, { col, row, w: 1, h: 1 });
        const point = screenPoint(spot.x, spot.y, renderer.getDeckHeight(shown));
        if (!point || document.elementFromPoint(point.x, point.y) !== $('world')) return null;
        const pick = renderer.screenToBuildCell(point.x, point.y, state);
        return pick.col === col && pick.row === row ? { ...point, buildPreview: preview } : null;
    };
    if (extend) {
        for (const group of state.buildings) {
            if (!block.canExtend(group)) continue;
            for (const cell of group.cells) {
                for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0], [0, -1]]) {
                    const point = pointAt(group.col + cell.col + dx, group.row + cell.row + dy, true);
                    if (point) return point;
                }
            }
        }
    }
    for (let row = state.base.rows - def.h; row >= 0; row--)
        for (let col = state.base.cols - def.w; col >= 0; col--) {
            const point = pointAt(col, row, false);
            if (point) return point;
        }
    return null;
}
function guideHuntTarget() {
    const shown = displayedWorld(), base = shown?.base ?? state.base;
    if (state.stats.kills && !huntAdvancing(state, guide)) {
        const drop = nearbySalvage().find(node => node.deposit == null && node.force === 1);
        if (drop) return { x: drop.x, y: drop.y, loot: true };
    }
    const groups = state.openWorld?.boards?.[getCampaignBoard(state)]?.ecology.groups;
    const lane = getCircuitLane(state);
    const mine = lane && nearbySalvage().find(node => node.deposit != null && node.force === 1);
    let camp = null, starterFound = false, best = Infinity;
    for (const u of shown?.units ?? []) {
        if (u.side !== 1 || u.hp <= 0 || (state.openWorld && !campaignVisible(state, u))) continue;
        const d = Math.hypot(u.x - base.x, u.y - base.y);
        if (u.id === guide.huntUnitId) {
            camp = u;
            break;
        }
        const starter = groups?.[u.spawnOrigin?.groupId]?.classId === OPEN_WORLD.starter.classId;
        const score = mine && starter ? Math.hypot(u.x - mine.x, u.y - mine.y) : d;
        if ((starter && !starterFound) || (starter === starterFound && score < best)) {
            camp = u; starterFound = starter; best = score;
        }
    }
    guide.huntUnitId = camp?.id ?? null;
    return camp;
}
function focusGuideHunt({ allowPaused = false } = {}) {
    if (
        GUIDE_STEPS[guide.step]?.id !== 'hunt' ||
        activeScreen !== 'play' ||
        state.status !== 'playing' ||
        modalOpen ||
        document.hidden ||
        (!allowPaused && scenePaused()) ||
        settings.guideOff
    )
        return false;
    const hunt = guideHuntTarget();
    if (!hunt) return false;
    // Leave room above the projected ground point for the raised enemy label.
    frameGuidePoints([hunt], 64);
    return true;
}
function frameFirstHuntOnReturn() {
    if (guide.huntFramed || state.order.type === 'attack' || selectedCommand !== 'attack' ||
        !rulesOf(state).localRadar || !state.openWorld) return;
    guide.huntFramed = focusGuideHunt({ allowPaused: true });
}
function frameGuidePoints(targets, headroom = 0) {
    setMapOpen(false);
    follow = false;
    const top = Math.max(130, $('guide').getBoundingClientRect().bottom + 8) + headroom;
    const area = { left: 28, top, width: innerWidth - 56, height: innerHeight - 90 - top };
    renderer.focusVillage(state, {
        area: area.width > 40 && area.height > 40 ? area : undefined,
        targets,
    });
    renderGuide();
}
function focusGuideParts(includeLoot = false) {
    if (activeScreen === 'build') closeToPlay();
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
function radarGuide() {
    const plan = radarPlan(state, guide);
    if (!plan) return {
        title: tr('레이더를 놓을 자리를 만드세요', 'Make room for the radar'),
        detail: tr('시설을 옮겨 2×2칸을 비우거나 마을을 확장하세요', 'Clear a 2×2 space or expand your village'),
        target: activeScreen === 'build' ? '#facility-mode-manage' : '#growth-button',
    };
    if (plan.facility) return demolitionGuide('socket', plan.facility, plan.cost);
    if (plan.radar) return {
        title: tr('레이더 건설 중', 'Building radar'),
        radarGrid: { square: plan.radar.cells, filled: plan.radar.cells },
    };
    if (state.resources.parts < plan.cost)
        return gatheringGuide(tr('레이더에 쓸 부품을 모으세요', 'Gather parts for the radar'), plan.cost);
    const placing = facilityMode === 'place' && selectedBuilding === 'socket';
    const target = placing ? null : activeScreen !== 'build' ? '#growth-button'
        : facilityMode === 'place' ? '#pattern-list'
        : selectedBuilding === 'socket' ? '[data-pattern="radar"]'
        : '#facility-mode-utility';
    const { col, row } = plan.cell;
    let point = null;
    const shown = placing && displayedWorld();
    const check = placing && getBuildPreview(state, 'socket', col, row);
    if (shown?.base && check?.ok && check.chain?.buildingId === plan.buildingId) {
        const spot = getBuildingPosition(shown.base, { col, row, w: 1, h: 1 });
        const projected = screenPoint(spot.x, spot.y, renderer.getDeckHeight(shown));
        if (projected && document.elementFromPoint(projected.x, projected.y) === $('world')) {
            const picked = renderer.screenToBuildCell(projected.x, projected.y, state);
            if (picked.inBounds && picked.col === col && picked.row === row) point = projected;
        }
    }
    return {
        title: placing ? (plan.count ? tr('레이더 칸 이어 놓기', 'Connect the radar cells')
            : tr('표시된 칸에 첫 소켓 놓기', 'Place the first socket on the marker'))
            : tr('레이더 만들기', 'Build the radar'),
        detail: tr(`부품 ${plan.cost}`, `${plan.cost} parts`),
        radarGrid: { square: plan.square,
            filled: state.buildings.find(building => building.id === plan.buildingId)?.cells ?? [],
            next: plan.cell },
        point, target, focusCell: placing, growthRoute: 'radar',
    };
}

function scoutFightContent() {
    if (activeScreen === 'build') return {
        title: tr('전장으로 돌아가세요', 'Return to the battlefield'),
        detail: tr('레이더로 찾은 적을 확인할 차례예요', 'See what the radar has found'),
        target: '#close-growth',
    };
    const view = guide.scoutView ?? exploration(state);
    if (!view.reading) return {
        title: tr('레이더 탐지 대기', 'Waiting for radar'),
        detail: tr(`탐지에 전류 ${CONFIG.buildings.radar.energyPerScan} 필요`,
            `Needs ${CONFIG.buildings.radar.energyPerScan} power per scan`),
    };
    const target = scoutRecommendation(state, guide, view);
    if (!target) return scoutSearchContent(view);
    const name = target.kind === 'village'
        ? tr('정찰한 적 마을', 'Scouted village')
        : tr('정찰한 적 무리', 'Scouted enemy group');
    const advancing = scoutOrderMatches(state, target);
    const marker = goalMarker(target);
    return {
        title: advancing ? tr(`${name}로 진격 중`, 'Advancing to the scouted enemy') : tr(`${name} 공략`, `Attack: ${name}`),
        detail: goalDirection(target, marker),
        enemyPoint: marker,
        point: marker,
        action: advancing ? null : 'advance',
        use: advancing ? null : () => advanceScoutFight(target),
    };
}

function scoutSearchContent(view) {
    if (!(view.power.troops > 0)) return {
        title: tr('병력 충원 중', 'Replenishing squads'),
    };
    const point = scoutingDestination(view, recommendationVisit(view));
    if (!point) return {
        title: tr('주변에 싸울 만한 적이 없어요', 'No suitable enemies nearby'),
        detail: tr('미니맵에서 다음 구역을 살펴보세요', 'Check the map for another area'),
    };
    const moving = movingToGoal({ kind: 'scout', point });
    const canScout = !moving && !state.base.jump;
    return {
        title: moving ? tr('정찰 중', 'Scouting') : tr('싸울 만한 적을 찾아보세요', 'Find a fight your squad can take'),
        detail: goalDirection(point),
        action: canScout ? 'scout' : null,
        use: canScout ? () => advanceScoutSearch(point) : null,
    };
}

function advanceScoutSearch(presented) {
    if (activeScreen !== 'play' || settings.guideOff || GUIDE_STEPS[guide.step]?.id !== 'scout-fight') return;
    const view = exploration(state);
    if (!view.reading || scoutRecommendation(state, guide, view) ||
        !(view.power.troops > 0) || getPortalTravel(state)) return renderGuide();
    const point = scoutingDestination(view, recommendationVisit(view));
    if (point !== presented || movingToGoal({ kind: 'scout', point })) return renderGuide();
    sendScout(view, point);
}

function advanceScoutFight(presented) {
    if (scenePaused()) return toast(tr('원정을 계속한 뒤 진격하세요.', 'Resume first to advance.'), true);
    if (GUIDE_STEPS[guide.step]?.id !== 'scout-fight' || settings.guideOff) return;
    const view = exploration(state);
    const target = scoutRecommendation(state, guide, view);
    if (!target || target !== presented) return renderGuide();
    if (view.power.troops <= 0) return toast(tr('병영에서 충원 중이에요.', 'Waiting for reinforcements.'), true);
    const id = target.kind === 'patrol' ? target.unitId : target.id;
    const point = { x: target.x, y: target.y };
    if (!target.order) target.kills = state.stats.kills;
    target.order = point;
    selectCommand('attack');
    follow = true;
    issue({ type: 'attack', ...point, targetId: sees(point) ? id : null });
}

function jumpPracticePoint() {
    const base = state.base;
    const onField = (point) => {
        const screen = screenPoint(point.x, point.y, 0);
        return screen && document.elementFromPoint(screen.x, screen.y) === $('world') ? screen : null;
    };
    const previous = guide.jumpPoint;
    // Keep one place to aim until the player moves away or the camera loses it.
    if (previous && Math.hypot(base.x - previous.originX, base.y - previous.originY) < 60) {
        const screen = onField(previous);
        if (screen) return screen;
    }
    const map = getWorldMap(state);
    const gap = hullFarthestDistance(base, base) + 30;
    const portals = getWorldPortals(state);
    for (const angle of [0, -Math.PI / 4, Math.PI / 4, -Math.PI / 2, Math.PI / 2, Math.PI]) {
        const direction = villageHeading(base) + angle;
        const distance = gap + 150;
        const point = { x: base.x + Math.cos(direction) * distance, y: base.y + Math.sin(direction) * distance };
        if (!clearGroundPoint(map, point, gap) || portals.some(p =>
            Math.hypot(p.x - point.x, p.y - point.y) < PORTAL.radius + gap)) continue;
        const screen = onField(point);
        if (screen) {
            guide.jumpPoint = { ...point, originX: base.x, originY: base.y };
            return screen;
        }
    }
    return null;
}

function jumpGuideContent() {
    if (activeScreen === 'build') return {
        title: tr('전장으로 돌아가세요', 'Return to the battlefield'), target: '#close-growth',
    };
    if (state.base.jump) return {
        title: tr('마을이 뛰는 중', 'Village in the air'),
    };
    if (state.base.jumpAim) return {
        title: tr('놓으면 점프', 'Release to jump'),
    };
    const point = jumpPracticePoint();
    return {
        title: point ? tr('꾹 눌러 점프 조준', 'Hold to aim your jump')
            : tr('마을 앞 빈 바닥을 꾹 누르기', 'Hold the ground in front of your village'),
        point,
    };
}

function fullDeckGuide(type) {
    const cells = state.base.cols * state.base.rows;
    if (state.buildings.reduce((used, item) => used + (item.cells?.length ?? item.w * item.h), 0) < cells) return null;
    // Protect the only trained squad where possible and choose the smallest investment.
    const candidates = state.buildings.filter((item) => getDemolitionPreview(state, item.id).ok);
    const spare = candidates.filter((item) => !isBarracks(item.type));
    const chosen = (spare.length ? spare : candidates).sort(
        (a, b) => a.invested.parts - b.invested.parts || a.id - b.id,
    )[0];
    return chosen ? demolitionGuide(type, chosen) : null;
}
function demolitionGuide(type, chosen, remainingCost) {
    const label = isBarracks(chosen.type) ? blockLabel('barracks') : socketLabel(chosen.type);
    const refund = getDemolitionPreview(state, chosen.id).refund.parts;
    const shown = displayedWorld();
    const target = shown && !frameLayout ? getBuildingPosition(shown.base, chosen) : null;
    const point = target ? screenPoint(target.x, target.y, renderer.getDeckHeight(shown)) : null;
    return {
        title: remainingCost == null ? tr('빈 칸을 하나 만드세요', 'Make a free cell')
            : tr('레이더를 놓을 자리를 만드세요', 'Make room for the radar'),
        detail: label + (remainingCost == null
            ? tr(' · 철거 후 다시 배치', ' · Remove it, then place again')
            : tr(` · 철거 시 +${refund} 부품 · 레이더 ${remainingCost}`,
                ` · Remove for +${refund} parts · Radar ${remainingCost}`)),
        point: facilityMode === 'manage' && point &&
            document.elementFromPoint(point.x, point.y) === $('world') ? point : null,
        actionLabel: tr('철거할 시설 보기', 'Show facility'),
        use: () => {
            guidedDemolition = { buildingId: chosen.id, type };
            navigation.navigate({ screen: 'build', item: type,
                query: { stage: 'manage', building: String(chosen.id) } });
            requestAnimationFrame(() => $('demolish-building').focus({ preventScroll: true }));
        },
    };
}
function guideContent(id) {
    if (id === 'jump') return jumpGuideContent();
    if (id === 'radar') return radarGuide();
    if (id === 'scout-fight') return scoutFightContent();
    if (id === 'connect' || id === 'separate') {
        const full = fullDeckGuide('barracks');
        if (full) return full;
        const cost = CONFIG.buildings.barracks.cost.parts;
        if (state.resources.parts < cost)
            return gatheringGuide(tr('병영을 지을 부품을 모으세요', 'Gather parts for barracks'), cost);
        const hasGroup = state.buildings.some(b => isBarracks(b.type));
        const placing = facilityMode === 'place' && selectedBuilding === 'barracks';
        const target = placing ? null : activeScreen !== 'build' ? '#growth-button'
            : facilityMode === 'place' ? '#pattern-list'
            : selectedBuilding === 'barracks' ? '[data-pattern="barracks"]'
            : '#facility-mode-build';
        const separating = id === 'separate';
        return {
            title: !hasGroup ? tr('빈 칸에 병영을 지으세요', 'Start a barracks')
                : separating ? tr('한 칸 띄워 새 부대를 만드세요', 'Leave a gap for another squad')
                : tr('병영을 한 칸 더 지으세요', 'Add a barracks cell'),
            point: placing ? freeCellPoint('barracks') : null,
            target,
            growthRoute: 'build',
        };
    }
    if (id === 'hunt') {
        if (activeScreen === 'build') return {
            title: tr('전장으로 돌아가세요', 'Return to the battlefield'),
            detail: tr('새 부대를 진격시켜 보세요', 'Try advancing your squad'), target: '#close-growth',
        };
        if (selectedCommand !== 'attack') return {
            title: tr('진격을 선택하세요', `Select ${EN.attack}`),
            detail: tr('부대가 앞장서고 마을이 따라와요', 'Squads lead, the village follows'), target: '#cmd-attack',
        };
        const hunt = guideHuntTarget();
        const point = goalMarker(hunt);
        if (huntAdvancing(state, guide) && (state.base.moving || squadInAction(state))) return {
            title: tr('부대가 진격 중이에요', 'Squads advancing'),
            detail: tr('부대가 앞장서고 마을이 따라와요', 'Squads lead, the village follows'),
        };
        if (!hunt) return {
            title: tr('빈 땅을 눌러 진격하세요', 'Tap open ground to advance'),
            detail: tr('부대가 앞장서고 마을이 따라와요', 'Squads lead, the village follows'),
        };
        return {
            title: hunt.loot ? tr('떨어진 부품 쪽으로 진격하세요', 'Advance toward the dropped parts')
                : tr('작은 적 무리를 누르세요', 'Tap a small group of enemies'),
            detail: goalDirection(hunt, point),
            point, enemyPoint: hunt.loot ? null : point,
            focusHunt: !point,
            actionLabel: hunt.loot && !point ? tr('부품 위치', 'Find parts') : null,
        };
    }
}
const trackerActions = {
    advance: ['진격', EN.attack], move: ['이동', 'Move'], resume: ['이동 재개', 'Resume'],
    scout: ['정찰', 'Scout'],
};

function renderTrackerAction(button, content) {
    const { use, action, target, focusHunt, focusParts, focusCell } = content;
    let label = content.actionLabel ?? (action ? tr(...trackerActions[action]) : '');
    guideFocus = use ?? null;
    if (!use && (focusHunt || focusParts || focusCell)) {
        label ||= focusHunt ? tr('사냥터', 'Hunt site') : focusParts ? tr('부품 위치', 'Find parts') : tr('자리 보기', 'Show cell');
        guideFocus = focusHunt ? focusGuideHunt : focusParts ? focusGuideParts : focusVillage;
    }
    if (!guideFocus && target) {
        const labels = { '#cmd-attack': tr('진격 선택', `Select ${EN.attack}`), '#cmd-move': tr('이동 선택', 'Select Move'),
            '#close-growth': tr('전장', 'Field'),
            '#growth-button': tr('건설', 'Build') };
        label = labels[target] ?? (target.startsWith('[data-pattern')
            ? tr('배치', 'Place')
            : content.growthRoute === 'radar' && target !== '#facility-mode-manage'
              ? tr('건물', 'Buildings') : target === '#facility-mode-manage' ? tr('시설 관리', 'Facilities')
                : tr('병종', 'Units'));
        guideFocus = () => visibleElement(target)?.click();
    }
    button.hidden = !guideFocus;
    setText(button, label);
    setAttribute(button, 'data-action', action ?? '');
    if (label) setAttribute(button, 'aria-label', label + ' · ' + content.title);
}

function renderRadarGrid(anchor, grid) {
    let diagram = $('guide-radar-grid');
    if (!grid?.square?.length) {
        if (diagram) diagram.hidden = true;
        return;
    }
    if (!diagram) {
        diagram = document.createElement('span');
        diagram.id = 'guide-radar-grid';
        diagram.className = 'guide-radar-grid';
        diagram.setAttribute('role', 'img');
        anchor.after(diagram);
    }
    diagram.hidden = false;
    const { square, filled, next } = grid;
    const label = tr(`레이더: ${square.length}칸 중 ${filled.length}칸 배치`,
        `Radar: ${filled.length} of ${square.length} cells placed`);
    setAttribute(diagram, 'aria-label', label);
    const sameCell = (a, b) => b && a.col === b.col && a.row === b.row;
    const left = Math.min(...square.map(c => c.col));
    const top = Math.min(...square.map(c => c.row));
    let signature = '';
    for (const cell of square) signature += filled.some(b => sameCell(cell, b)) ? 'F'
        : sameCell(cell, next) ? 'N' : 'O';
    if (diagram.dataset.layout === signature) return;
    diagram.dataset.layout = signature;
    const cells = square.map(cell => {
        const x = 1 + (cell.col - left) * 11;
        const y = 1 + (cell.row - top) * 11;
        const fill = filled.some(b => sameCell(cell, b)) ? 'currentColor' : 'none';
        const stroke = sameCell(cell, next) ? 'currentColor' : '#75829a';
        return `<rect x="${x}" y="${y}" width="8" height="8" rx="1" fill="${fill}" stroke="${stroke}"/>`;
    }).join('');
    const image = `<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">${cells}</svg>`;
    diagram.innerHTML = image;
}

let inspectedSite = null;
function sightName(site) {
    if (site.kind === 'mine') return tr('광맥', 'Deposit') + ' · ' + Math.floor(site.point.parts);
    if (site.kind === 'patrol')
        return Array.from(site.roles, ([type, count]) => unitName(type) + ' ×' + count).join(' · ');
    const name = site.identity ? identityName(site.identity, settings.language) : tr('다른 마을', 'Rival');
    return joinStatus(name, site.kind === 'fight' ? tr('교전 중', 'Fighting') : tr('운반 중', 'Hauling'));
}

function liveSight(key) {
    const shown = displayedWorld();
    if (!shown?.base || scenePaused() || activeScreen !== 'play' || state !== campaign) return null;
    return fieldSights(shown).find(item => item.key === key && sees(item.point));
}

function inspectSite(key) {
    const site = liveSight(key);
    if (!site) return;
    // A peek moves only the camera. Leave the order, zoom and tutorial intact.
    inspectedSite = site;
    raidView = null;
    follow = false;
    const other = site.guard?.point ?? site.point;
    renderer.focus((site.point.x + other.x) / 2, (site.point.y + other.y) / 2, true);
    $('field-sights').hidden = true;
    renderGuide();
}

function sightContent(site) {
    const mine = site.kind === 'mine';
    const patrol = site.kind === 'patrol';
    return {
        title: sightName(site),
        detail: site.guard ? sightName(site.guard) : '',
        action: mine ? 'move' : patrol ? 'advance' : null,
        use: !mine && !patrol ? null : () => {
            if (scenePaused() || inspectedSite?.key !== site.key) return;
            const current = liveSight(site.key);
            if (!current) return focusVillage();
            if (mine) return moveToDeposit(current.point);
            const { id, x, y } = current.point;
            const view = exploration(state);
            const origin = current.point.spawnOrigin;
            const patrol = observedPatrols(state, view).find(p =>
                p.id === origin.groupId && p.generation === origin.generation);
            if (patrol) {
                const visit = recommendationVisit(view);
                visit.view = null;
                visit.target = { ...patrol, x, y, unitId: id, order: { x, y }, selectedStrength: view.power.troops };
                if (view.reading && !settings.guideOff && GUIDE_STEPS[guide.step]?.id === 'scout-fight')
                    guide.scout = { ...visit.target, kills: state.stats.kills };
            }
            selectedCommand = 'attack';
            updateCommandBar();
            issue({ type: 'attack', x, y, targetId: id });
        },
    };
}

function updateFieldSights() {
    const root = $('field-sights');
    const shown = displayedWorld();
    const visible = state && state === campaign && activeScreen === 'play' && shown?.base &&
        !resourceFocus && !scenePaused() && !defeatCinematic.active && !document.body.classList.contains('map-open');
    if (!visible) {
        root.hidden = true;
        if (activeScreen !== 'play' || state !== campaign || state?.status !== 'playing') inspectedSite = null;
        return;
    }
    if (getCombatAlert(state)?.danger || getBattleReport(state)?.warningUntilMs > state.elapsedMs ||
        shown.base.jump || shown.base.jumpAim || getPortalTravel(state)) {
        root.hidden = true;
        if (inspectedSite) focusVillage();
        return;
    }
    if (raidView || !follow) {
        root.hidden = true;
        if (inspectedSite) {
            const current = liveSight(inspectedSite.key);
            if (!current) return focusVillage();
            inspectedSite = current;
        }
        return;
    }
    const choices = edgeSights(fieldSights(shown), p => renderer.worldToScreen(p.x, p.y), innerWidth, innerHeight);
    for (const button of Array.from(root.children)) {
        if (!choices.some(site => site.key === button.dataset.key)) button.remove();
    }
    for (const site of choices) {
        const { key, kind, edge, point, guard } = site;
        let button = Array.from(root.children).find(item => item.dataset.key === key);
        if (!button) {
            button = document.createElement('button');
            button.type = 'button';
            button.dataset.key = key;
            button.onclick = () => inspectSite(key);
            root.append(button);
        }
        const tag = kind + ':' + Boolean(guard);
        if (button.dataset.tag !== tag) {
            button.dataset.tag = tag;
            button.dataset.kind = kind;
            button.innerHTML = '<span>' + icon(kind === 'mine' || kind === 'haul' ? 'parts' : 'sword') +
                '<b></b>' + (guard ? icon('threat') : '') + '</span>' + icon('arrow');
        }
        const title = joinStatus(sightName(site), guard && sightName(guard));
        setAttribute(button, 'aria-label', tr('둘러보기 · ', 'Look at ') + title);
        setAttribute(button, 'title', title);
        setText(button.querySelector('b'), kind === 'mine' ? Math.floor(point.parts)
            : kind === 'patrol' ? site.count : site.crest?.mark ?? tr('마을', 'IC'));
        const transform = `translate(${edge.x}px,${edge.y}px) translate(-50%,-50%)`;
        if (button.style.transform !== transform) button.style.transform = transform;
        const bearing = edge.angle.toFixed(2) + 'rad';
        if (button.style.getPropertyValue('--bearing') !== bearing) button.style.setProperty('--bearing', bearing);
    }
    root.hidden = !choices.length;
}

function renderGuide() {
    const root = $('guide');
    syncGuide(state);
    const expedition = rulesOf(state).localRadar;
    const active = state.openWorld && state.status === 'playing' && expedition &&
        (activeScreen === 'play' || activeScreen === 'build') && !modalOpen && !resourceFocus;
    const wasScoutFight = GUIDE_STEPS[guide.step]?.id === 'scout-fight';
    if (active && expedition && !settings.guideOff && wasScoutFight) guide.scoutView = exploration(state);
    const step = active && expedition && !settings.guideOff ? advanceGuide(guide, state) : GUIDE_STEPS.length;
    const id = GUIDE_STEPS[step]?.id;
    const open = document.body.classList.contains('map-open');
    const looking = inspectedSite && activeScreen === 'play' && state === campaign;
    const teaching = !looking && Boolean(id) && !getPortalTravel(state);
    // Rally and a distant scout objective must not compete for the same tap.
    const defending = active && activeScreen === 'play' && id === 'scout-fight' &&
        (getCombatAlert(state)?.danger || getBattleReport(state)?.warningUntilMs > state.elapsedMs);
    const shown = active && !open && !selectedRecipe && !defending && (teaching || activeScreen === 'play');
    if (shown && teaching && id === 'jump' && activeScreen === 'play' && !guide.jumpLessonShown) {
        guide.jumpLessonShown = true;
        if (state.order.type !== 'attack') selectCommand('move');
    }
    let content = {};
    if (shown) content = looking ? sightContent(inspectedSite) : teaching ? guideContent(id) : expeditionGoalContent();
    // The visible ring and the panel share the same approved placement, not a synthetic hover.
    const previousPreview = guidedBuildPreview;
    guidedBuildPreview = teaching && (id === 'connect' || id === 'separate')
        ? content.point?.buildPreview ?? null : null;
    if (guidedBuildPreview && !hoveredCell && !buildStroke &&
        previousPreview?.chain?.type !== guidedBuildPreview.chain?.type)
        renderCellPreview(guidedBuildPreview);
    if (shown && wasScoutFight && guide.scout?.won && step === GUIDE_STEPS.length)
        guide.scout.announced = true;
    if (shown && !teaching && !looking && guide.scout?.announced && content.action === 'advance') {
        const advance = content.use;
        content.use = () => { guide.scout.announced = false; advance(); };
    }
    const locate = $('guide-action');
    if (root.hidden === shown) root.hidden = !shown;
    document.body.classList.toggle('objective-visible', shown);
    if (!shown) {
        guideFocus = null;
        locate.hidden = true;
        guidedGrowthRoute = null;
        return;
    }
    const { title, detail, target, point, enemyPoint, growthRoute, radarGrid } = content;
    guidedGrowthRoute = growthRoute ?? null;
    renderTrackerAction(locate, content);
    setText($('guide-title'), title);
    const guideDetail = $('guide-detail');
    setText(guideDetail, detail ?? '');
    guideDetail.hidden = !detail;
    renderRadarGrid(guideDetail, radarGrid);
    const count = $('guide-count');
    count.hidden = !teaching;
    if (teaching) {
        setText(count, `${step + 1}/${GUIDE_STEPS.length}`);
        setAttribute(count, 'aria-label', tr(`튜토리얼 ${GUIDE_STEPS.length}단계 중 ${step + 1}단계`,
            `Tutorial step ${step + 1} of ${GUIDE_STEPS.length}`));
    }
    $('guide-skip').hidden = !teaching && !looking;
    setText($('guide-skip'), looking ? tr('복귀', 'Back') : tr('건너뛰기', 'Skip'));
    setAttribute($('guide-skip'), 'aria-label', looking ? tr('내 마을로 복귀', 'Back to village') : tr('튜토리얼 건너뛰기', 'Skip tutorial'));
    const enemyLabel = $('guide-enemy');
    enemyLabel.hidden = !enemyPoint;
    if (enemyPoint) {
        setText(enemyLabel.lastElementChild, teaching && id !== 'scout-fight' ? tr('적 무리', 'Enemy group') : '');
        const x = Math.round(enemyPoint.x);
        const y = Math.round(enemyPoint.y - 8);
        enemyLabel.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
    }
    const element = target && visibleElement(target);
    const box = element
        ? element.getBoundingClientRect()
        : point && { x: point.x - 28, y: point.y - 28, width: 56, height: 56 };
    const ring = $('guide-ring');
    const aim = id === 'jump' && Boolean(point);
    if (ring.classList.contains('jump-aim') !== aim) {
        ring.classList.toggle('jump-aim', aim);
        ring.innerHTML = aim ? icon('pointer') : '';
    }
    ring.hidden = !box;
    if (!box) return;
    ring.style.transform = `translate(${Math.round(box.x - 5)}px, ${Math.round(box.y - 5)}px)`;
    ring.style.width = `${Math.round(box.width + 10)}px`;
    ring.style.height = `${Math.round(box.height + 10)}px`;
}

let multiplayerGuestProfile;
function updateWorldLabels() {
    const root = $('world-labels');
    const visible = !modalOpen && !defeatCinematic.active && fieldRoutes.includes(activeScreen);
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
            if (marker.kind === 'ic-tag') {
                element.append(document.createElement('i'), document.createElement('b'), document.createElement('span'));
            } else if (marker.kind === 'player-tag') {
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
        if (marker.kind === 'ic-tag') {
            const { identity, crest } = marker;
            const title = identity.rivalry ? tr('숙적', 'Rival') : isChampion(identity) ? tr('강자', 'Champion') : '';
            const count = identity.wins ? tr(`${identity.wins}승`, `${identity.wins}W`) : '';
            const [mark, name] = label.element.children;
            if (label.color !== crest.color) {
                label.color = crest.color;
                label.element.style.setProperty('--crest', crest.color);
            }
            setText(mark, crest.mark);
            setText(name, identityName(identity, settings.language));
            setText(label.text, [title, count].filter(Boolean).join(' '));
            label.element.classList.toggle('rival', identity.rivalry > 0);
            continue;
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
    const target = state && exploration(state).stronghold;
    const button = $('map-stronghold');
    const campaignPlay = activeScreen === 'play' && Boolean(target);
    button.hidden = !campaignPlay;
    const advance = $('map-advance');
    advance.hidden = !campaignPlay || target.cleared || !rulesOf(state).localRadar;
    if (!advance.hidden) setText(advance, tr('진격', EN.attack));
    if (!campaignPlay || !renderer) {
        $('gate-layout').hidden = true;
        return;
    }
    const name = strongholdLabel(target);
    const analysis = $('map-stronghold-info');
    const layout = $('gate-layout');
    analysis.hidden = !target.power;
    if (target.power) {
        const summary = [fieldICName(target), squadSummary(target.power), facilitySummary(target), contactActivity(target),
            target.interception && tr('⚠ 다른 마을 개입 주의', '⚠ Other villages nearby')];
        setText(analysis, summary.filter(Boolean).join(' · '));
    }
    showForecast($('gate-forecast'), target.power && minimap.radar?.forecasts.get(target));
    if (!target.layout || layout.dataset.village !== String(target.id)) layout.hidden = true;
    if (!layout.hidden) renderLayout(layout, target);
    setAttribute(button, 'aria-expanded', !layout.hidden);
    const direction = worldDirection(target);
    const status = target.cleared ? tr('격파 완료', 'Defeated') : direction.label + ' · ' + direction.distance.toLocaleString();
    const inspect = target.layout ? layout.hidden ? tr(' · 배치 보기', ' · Layout') : tr(' · 접기', ' · Hide') : '';
    const tracked = rulesOf(state).localRadar && expeditionGoal().kind === 'gate';
    setAttribute(button, 'data-tracked', tracked);
    if (minimap.stronghold) setAttribute(minimap.stronghold, 'data-tracked', tracked);
    setText($('map-stronghold-name'), '◆ ' + name + inspect);
    setText($('map-stronghold-status'), target.cleared ? status : status + ' · ' + gateReward(target));
    setAttribute(button, 'data-cleared', target.cleared);
}
function advanceOnGate() {
    const target = exploration(state).stronghold;
    if (!target || target.cleared || !rulesOf(state).localRadar) return;
    advanceOnVillage(target, sees(target));
}
function advanceOnVillage(target, visible) {
    if (scenePaused()) return toast(tr('원정을 계속한 뒤 진격하세요.', 'Resume first to advance.'), true);
    if (!state.units.some(u => u.villageId === (state.id ?? 0) && u.hp > 0 && u.type !== 'worker'))
        return toast(tr('병영을 짓고 충원을 기다리세요.', 'Build barracks and wait for reinforcements.'), true);
    setMapOpen(false);
    selectCommand('attack');
    issue({ type: 'attack', x: target.x, y: target.y, targetId: visible ? target.id : null });
    watchBattle(target);
}
function previewStronghold() {
    const target = exploration(state).stronghold;
    if (!target) return;
    if (!target.cleared) trackExpeditionGoal('gate', target);
    if (target.layout) {
        const panel = $('gate-layout');
        panel.hidden = !panel.hidden;
        if (!panel.hidden) {
            minimap.radar.selectedKey = null;
            renderLayout(panel, target);
        }
        updateMinimap();
        if (!panel.hidden) panel.scrollIntoView({ block: 'nearest' });
        return;
    }
    follow = false;
    if (campaignDiscovered(state, target.x, target.y)) renderer.focus(target.x, target.y, true);
    else focusVillage();
    updateMinimapPose(displayedWorld(), true);
}
function previewMapPortal(to) {
    const portal = exploration(state).portals.find((p) => p.to === to);
    if (!portal) return;
    minimap.selectedTo = to;
    if (!portal.locked) trackExpeditionGoal('portal', portal);
    follow = false;
    if (campaignDiscovered(state, portal.x, portal.y)) renderer.focus(portal.x, portal.y, true);
    else focusVillage();
    updateMinimapPose(displayedWorld(), true);
    updateMapPortalControls();
}
function travelToPortal(to) {
    if (!state?.openWorld || !exploration(state).portals.some((p) => p.to === to && !p.locked)) return;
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
    if (!state?.openWorld || activeScreen !== 'play' || !renderer ||
        !document.body.classList.contains('map-open')) return;
    const { portals, lastVictory } = exploration(state);
    const archive = $('last-victory');
    const layout = $('victory-layout');
    archive.hidden = !lastVictory;
    if (!lastVictory || layout.dataset.village !== String(lastVictory.id)) layout.hidden = true;
    if (lastVictory) {
        const label = lastVictory.stronghold ? strongholdLabel(lastVictory) : compactVillageName(lastVictory);
        setText(archive, tr('최근 격파 설계도 · ', 'Last defeated · ') + label);
        setAttribute(archive, 'aria-expanded', !layout.hidden);
        if (!layout.hidden) renderLayout(layout, lastVictory);
    }
    const travel = getPortalTravel(state);
    if (minimap.portalSource !== state || minimap.portalBoard !== getCampaignBoard(state)) {
        minimap.portalSource = state;
        minimap.portalBoard = getCampaignBoard(state);
        minimap.selectedTo = null;
        minimap.portalKey = null;
    }
    const selected = chooseMapPortal(portals);
    const panel = $('map-portal-controls');
    panel.hidden = false;
    for (const [id,value] of [['map-legend-self',tr('아군','Allies')],['map-legend-portal',tr('포털','Portal')],['map-legend-enemy',tr('적 병력·마을','Enemy forces')],['map-legend-resource',tr('광맥','Deposit')],['map-connected-heading',portals.length ? tr('연결된 기판','Connected boards') : tr('주변에 포털 없음','No portal in range')],['map-home',tr('내 위치','My location')]]) setText($(id),value);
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
        const chosen = selected?.to === portal.to;
        row.dataset.selected = String(chosen);
        const roster = portal.to === minimap.selectedTo ? ' · ' + WORLD_ROSTERS[portal.to].map(unitName).join(' / ') : '';
        setText(row.firstElementChild.lastElementChild, d.label+' · '+d.distance.toLocaleString()+
            (state.openedRegions.includes(portal.to)?' · '+tr('방문','Visited'):'') + roster);
        const go = row.lastElementChild;
        setText(go, moving && travel.held ? tr('계속 이동', 'Resume') :
            moving ? (travel.waiting?tr('대기 중','Waiting'):tr('이동 중','Travelling')) : tr('이동','Go'));
        go.disabled = portal.locked || (moving && !travel.held);
        setAttribute(go,'aria-label',boardName(CONFIG.boards[portal.to])+' '+go.textContent);
    }
    for (const marker of $('minimap').querySelectorAll('[data-portal-to]')) {
        const chosen = Number(marker.dataset.portalTo)===selected?.to;
        setAttribute(marker,'stroke',chosen?'#fff1aa':'#edfaff');
        setAttribute(marker,'stroke-width',chosen?'1.4':'.7');
    }
}
function buildMinimap(map) {
    resetRadarForecast();
    if (minimap.source !== state || minimap.board !== minimapBoardId()) $('board-news').open = false;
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
    minimap.markerKey = null;
    // World geometry transforms together. Point markers remain round and upright.
    map.innerHTML = `<g data-map-ground transform="matrix(${space.matrix.join(' ')})">${terrain}</g>
        <g data-map-labels>${labels}</g>
        <g data-radar visibility="hidden">
            <g transform="matrix(${space.matrix.join(' ')})" fill="none" stroke="#70efd4">
                <circle data-scan-range stroke-dasharray="3 3" stroke-width="1" vector-effect="non-scaling-stroke" opacity=".45"/>
                <circle data-scan-wave stroke-width="2" vector-effect="non-scaling-stroke"/>
            </g>
            <path data-scan-deposits fill="#7ff0d6"/>
            <path data-scan-rich fill="#7ff0d6" stroke="#ffe49a" stroke-width="1.25" vector-effect="non-scaling-stroke"/>
            <path data-scan-pads fill="#ffe185"/>
            <path data-scan-villages fill="#f0a279"/>
            <path data-scan-alerts fill="#ff665e" stroke="#ffd6b1" stroke-width=".6" vector-effect="non-scaling-stroke"/>
            <path data-scan-bosses fill="#fc6ea7" stroke="#fff" stroke-width=".9" vector-effect="non-scaling-stroke"/>
            <circle data-scan-selected fill="none" stroke="#fff7ad" stroke-width="1.8" vector-effect="non-scaling-stroke"/>
        </g>
        <g data-map-resources></g><g data-map-enemies></g>
        <g data-map-village><circle r="${(state.openWorld ? 4.5 : 5) * markerScale}" fill="#d8f8b6" opacity=".28"/><circle r="${2.5 * markerScale}" fill="#e7f8c9" stroke="#4a725c" stroke-width=".8" vector-effect="non-scaling-stroke"/><path d="M0 -1 L1 0 L0 1Z" fill="#ffd477" data-map-heading/></g>
        <polygon data-map-camera fill="#ebeedb" fill-opacity=".08" stroke="#ebeedb" stroke-opacity=".95" stroke-width="1.2" vector-effect="non-scaling-stroke"/>
        <g data-field-villages></g>
        <g data-map-portals></g>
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
    minimap.radar = {
        layer: map.querySelector('[data-radar]'),
        range: map.querySelector('[data-scan-range]'),
        wave: map.querySelector('[data-scan-wave]'),
        selected: map.querySelector('[data-scan-selected]'),
        villages: map.querySelector('[data-field-villages]'),
        forecasts: new Map(),
        contacts: [],
    };
    $('map-radar').hidden = true;
}
// Radar contacts never reveal terrain or affect live visibility.
function currentRadar() {
    if (!hasBoardEcology(state) || state.base.hp <= 0) return null;
    return state.buildings.find(b => b.type === 'radar' && b.progress >= 1);
}
function radarReading(building = currentRadar()) {
    const scan = state.expeditionDisplay ? state.exploration?.reading : building?.scan;
    return scan?.boardId === minimapBoardId() ? scan : null;
}
const RISK_LABELS = {
    favored: ['우세', 'Advantage'],
    even: ['접전', 'Even'],
    danger: ['위험', 'Danger'],
    extreme: ['매우 위험', 'Extreme'],
};
function styleName(point) {
    return tr(...SETTLEMENT_STYLES[point.style].label);
}
function compactVillageName(point, withMark = true) {
    const { identity } = point;
    if (!identity) return styleName(point);
    const title = identity.rivalry ? tr('숙적 ', 'Rival ') : isChampion(identity) ? tr('강자 ', 'Champion ') : '';
    return title + (withMark ? insignia(identity).mark + ' ' : '') + identityName(identity, settings.language);
}
function villageRecord(point) {
    const { identity } = point;
    if (!identity) return '';
    const { wins, rivalry, stage } = identity;
    return [
        styleName(point),
        wins && tr(`마을 ${wins}곳 격파`, `${wins} village${wins === 1 ? '' : 's'} defeated`),
        rivalry && tr(`나를 ${rivalry}번 격파`, `Beat me ×${rivalry}`),
        stage && tr(`확장 ${stage}회`, `Expanded ×${stage}`),
    ].filter(Boolean).join(' · ');
}
function fieldICName(point, withMark = true) {
    return compactVillageName(point, withMark) + tr(' · 전력 ', ' · STR ') + displayForce(point.power.full) +
        ' · ' + tr(...RISK_LABELS[point.risk]);
}
function squadSummary(power) {
    const visible = power.roles.slice(0, 2).map(({ type, count }) => unitName(type) + ' ' + count);
    const remaining = power.roles.length - visible.length;
    return visible.join(' · ') + (remaining ? tr(` 외 ${remaining}종`, ` +${remaining}`) : '');
}
function facilitySummary(point) {
    return point.facilities.slice(0, 2).map(({type, count}) => socketLabel(type) + ' ×' + count)
        .join(' · ');
}

// One number per facility type links the scanner's rotated tiles to its legend.
// Render only after selection. Map updates must not move focus during inspection.
function renderLayout(panel, point) {
    const key = [point.id, settings.language, point.identity?.rivalry, point.identity?.wins,
        point.cols, point.rows, ...point.layout.map(b => b.type)].join('/');
    if (panel.dataset.layout !== key) {
        panel.dataset.layout = key;
        panel.dataset.village = point.id;
        const grid = document.createElement('div');
        grid.className = 'ic-grid';
        grid.style.setProperty('--cols', point.cols);
        grid.style.setProperty('--rows', point.rows);
        const legend = document.createElement('div');
        legend.className = 'ic-legend';
        const types = new Map();
        for (const building of point.layout) {
            const { type, col, row, cells, w, h } = building;
            const def = CONFIG.buildings[type];
            if (!types.has(type)) {
                const name = type === 'core' ? tr('코어', 'Core') :
                    def.squad ? unitName(def.squad.type) : socketLabel(type);
                const key = document.createElement('span');
                const code = String(types.size + 1);
                const badge = document.createElement('b');
                badge.textContent = code;
                badge.style.backgroundColor = def.color;
                key.append(badge, name);
                legend.append(key);
                types.set(type, code);
            }
            for (const tile of cells ?? [{ col: 0, row: 0 }]) {
                const block = document.createElement('span');
                block.style.gridColumn = (col + tile.col + 1) + ' / span ' + (cells ? 1 : w);
                block.style.gridRow = (row + tile.row + 1) + ' / span ' + (cells ? 1 : h);
                block.style.backgroundColor = def.color;
                block.textContent = types.get(type);
                grid.append(block);
            }
        }
        const title = document.createElement('b');
        title.textContent = (point.identity ? compactVillageName(point) : tr('마을 배치', 'Village layout')) +
            ' · ' + point.cols + '×' + point.rows;
        const inspect = document.createElement('button');
        inspect.type = 'button';
        inspect.textContent = tr('전장에서 보기', 'View on field');
        inspect.onclick = () => {
            const { stronghold, villages } = exploration(state);
            const current = stronghold?.id === point.id ? stronghold : villages.find(v => v.id === point.id);
            if (!current?.visible) return;
            setMapOpen(false);
            follow = false;
            renderer.focus(current.x, current.y, true);
        };
        panel.replaceChildren(title, grid, legend, inspect);
    }
    panel.lastElementChild.hidden = !point.visible;
}
function contactActivity(point) {
    const motion = point.approach;
    return [
        motion && tr('접근 중 ', 'Closing ') + motion.from.toLocaleString() + ' → ' + motion.to.toLocaleString(),
        point.fighting && tr('최근 교전', 'Recent combat'),
    ].filter(Boolean).join(' · ');
}
// Keep the actual signal location on the board. When symbols overlap, move
// only the label and connect it to the signal. Commands still use world x/y.
const labelPositions = new WeakMap();
const labelPosition = p => labelPositions.get(p) ?? minimap.space.point(p.x, p.y);
function drawFieldVillages(layer, villages, expanded) {
    const size = minimap.dotScale * (expanded ? 1 : 0.4);
    const used = [];
    const box = expanded && minimap.space.compact(state.base, minimap.span);
    const sorted = expanded ? [...villages].sort((a, b) => a.id - b.id) : villages;
    sorted.forEach((point, i) => {
        let marker = layer.children[i];
        if (!marker) {
            marker = document.createElementNS(SVG_NS, 'g');
            marker.innerHTML = `
                <title></title>
                <path fill="var(--signal)" stroke="#123c40" stroke-width=".8"/>
                <text text-anchor="middle" font-size="9" font-weight="900" fill="#fff" stroke="#781f32" stroke-width="2.5" paint-order="stroke"></text>
                <text text-anchor="middle" x="-9" y="-4" font-size="8" font-weight="900" stroke="#102f35" stroke-width="2.5" paint-order="stroke"></text>
                <text text-anchor="middle" y="3.75" fill="#102f35" font-size="7.5" font-weight="800"></text>
                <path stroke="#fff" stroke-width="0.9" fill="none" pointer-events="none"/>`;
            layer.append(marker);
        }
        const origin = minimap.space.point(point.x, point.y);
        let pos = origin;
        if (expanded) {
            const clear = (x, y) => x > box.x + 14*size && x < box.x + box.width - 14*size &&
                y > box.y + 11*size && y < box.y + box.height - 10*size &&
                used.every(p => Math.abs(p.x - x) >= 27*size || Math.abs(p.y - y) >= 21*size);
            if (!clear(pos.x, pos.y)) {
                // Find the smallest readable offset. Stable ID order prevents
                // the two icons swapping places when recommendation order changes.
                search: for (let r = 6; r <= 60; r += 6) for (let k = 0; k < 12; k++) {
                    const angle = k * Math.PI / 6;
                    const x = origin.x + r * size * Math.cos(angle);
                    const y = origin.y + r * size * Math.sin(angle);
                    if (clear(x, y)) { pos = { x, y }; break search; }
                }
            }
            used.push(pos);
        }
        labelPositions.set(point, pos);
        const dx = (origin.x - pos.x) / size, dy = (origin.y - pos.y) / size;
        const length = Math.hypot(dx, dy);
        setAttribute(marker.children[5], 'd', length > 10
            ? `M${dx * 10 / length} ${dy * 10 / length}L${dx} ${dy}` : '');
        setAttribute(marker, 'transform', `translate(${pos.x} ${pos.y}) scale(${size})`);
        setAttribute(marker, 'data-field-ic', point.id);
        setAttribute(marker, 'data-risk', point.risk);
        setText(marker.firstElementChild, [fieldICName(point), villageRecord(point), contactActivity(point)].filter(Boolean).join(' · '));
        const crest = expanded && point.identity && insignia(point.identity);
        setText(marker.children[3], crest ? crest.mark : '');
        if (crest) setAttribute(marker.children[3], 'fill', crest.color);
        const badge = marker.children[2];
        setAttribute(badge, 'x', expanded ? 10 : 5);
        setAttribute(badge, 'y', expanded ? -4 : -1);
        setText(badge, point.approach ? '!' : point.fighting ? '×' : '');
        setAttribute(marker.children[1], 'd', expanded
            ? 'M-10 -4 L0 -9 L10 -4 V7 H-10 Z'
            : 'M-4 -1 L0 -5 L4 -1 V4 H-4 Z');
        setText(marker.children[4], expanded ? Math.round(point.power.full) : '');
    });
    while (layer.children.length > villages.length) layer.lastElementChild.remove();
}
function drawRadarSignals(radar, snapshot, reading, expanded) {
    const { space, scale, dotScale } = minimap;
    const size = dotScale * (expanded ? 1 : 0.4);
    const radii = { vein: 1.9, rich: 2.6, pad: 3, village: 3, threat: 2.1, boss: 3.4 };
    const symbol = ({ x, y }, marker) => {
        const point = space.point(x, y);
        const r = radii[marker] * size;
        if (marker === 'pad')
            return `M${point.x} ${point.y}m${-r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
        if (marker === 'vein' || marker === 'rich')
            return `M${point.x - r} ${point.y - r}h${2 * r}v${2 * r}h${-2 * r}Z`;
        if (marker === 'village')
            return `M${point.x} ${point.y - r}l${r} ${r}v${r}h${-2 * r}v${-r}Z`;
        return `M${point.x} ${point.y - r}l${r} ${2 * r}h${-2 * r}Z`;
    };
    const path = (tag, points, marker) => setAttribute(
        radar.layer.querySelector('[data-scan-' + tag + ']'),
        'd', points.map(point => symbol(point, marker)).join(''),
    );
    radar.reading = reading;
    radar.expanded = expanded;
    if (!snapshot && !reading) return;
    const { deposits, threats } = snapshot ?? reading;
    path('deposits', deposits.filter(p => !p.large && p.parts !== 0), 'vein');
    path('rich', deposits.filter(p => p.large && p.parts !== 0), 'rich');
    path('pads', snapshot?.pads ?? [], 'pad');
    path('villages', snapshot ? [] : reading?.villages ?? [], 'village');
    if (snapshot) drawFieldVillages(radar.villages, snapshot.villages, expanded);
    path('alerts', threats.filter(t => !t.boss), 'threat');
    path('bosses', threats.filter(t => t.boss), 'boss');
    if (!reading) return;
    for (const ring of [radar.range, radar.wave]) {
        setAttribute(ring, 'cx', reading.x / scale);
        setAttribute(ring, 'cy', reading.y / scale);
    }
    setAttribute(radar.range, 'r', CONFIG.buildings.radar.scanRadius / scale);
}
function contactKey(kind, point) {
    if (kind === 'village') return kind + '/' + point.id;
    return kind + '/' + point.x + '/' + point.y;
}
function mapContacts(snapshot, reading, objective) {
    const contacts = [];
    const add = (kind, points) => {
        for (const point of points) {
            if (point.parts === 0) continue;
            const { label, distance } = worldDirection(point);
            contacts.push({ kind, point, key: contactKey(kind, point), label, distance,
                recommended: point === objective?.point });
        }
    };
    add('deposit', snapshot ? snapshot.deposits : reading?.deposits ?? []);
    // The shared map never offers a command targeting a radar-only multiplayer contact.
    if (snapshot) {
        add('pad', snapshot.pads);
        add('threat', snapshot.threats);
        add('village', snapshot.villages);
    }
    // Villages already arrive in scouting priority order. Don't bury a
    // productive deposit behind a few leftover parts from a nearer one.
    const order = { village: 0, deposit: 1, pad: 2, threat: 3 };
    const low = c => Number(Boolean(c.point.lowStock));
    return contacts.sort((a, b) => Number(b.recommended) - Number(a.recommended) ||
        order[a.kind] - order[b.kind] || low(a) - low(b) ||
        (a.kind === 'village' ? 0 : a.distance - b.distance));
}
function contactName({ kind, point }) {
    if (kind === 'village') return fieldICName(point, false);
    if (kind === 'pad') return tr('ϟ 충전소', 'ϟ Charger');
    if (kind === 'threat') return point.boss ? tr('▲ 보스', '▲ Boss') : tr('▲ 적 무리', '▲ Enemies');
    const name = point.large ? tr('■ 대형 광맥', '■ Rich deposit') : tr('■ 광맥', '■ Deposit');
    return name + (point.parts == null ? '' : ' · ' + Math.floor(point.parts).toLocaleString());
}

// Compare paid readings the player actually inspected, not two automatic
// pulses five seconds apart. These notes belong to this map and radar only.
function updateScoutNotes(radar, snapshot, facility) {
    if (radar.facility !== facility) {
        resetRadarForecast();
        radar.facility = facility;
        radar.notes = new Map();
        radar.baseline = new Map();
    } else if (!radar.expanded) radar.baseline = new Map(radar.notes);
    if (!snapshot?.reading || (radar.expanded && snapshot.reading === radar.reading)) return;
    for (const point of snapshot.villages) {
        if (!radar.baseline.has(point.id)) radar.baseline.set(point.id, point);
        radar.notes.set(point.id, point);
    }
}
function scoutingChange(point, before) {
    if (!before || before.layout === point.layout) return '';
    const delta = Math.round(point.power.full) - Math.round(before.power.full);
    const change = delta ? tr('전력 ', 'STR ') + (delta > 0 ? '▲' : '▼') + displayForce(Math.abs(delta)) : '';
    const added = (now, old, label) => {
        for (const { type, count } of now) {
            const gain = count - (old.find(item => item.type === type)?.count ?? 0);
            if (gain > 0) return label(type) + ' +' + gain;
        }
    };
    const squad = added(point.power.roles, before.power.roles, unitName);
    const facility = added(point.facilities, before.facilities, socketLabel);
    return [change, squad, facility].filter(Boolean).join(' · ');
}
// The map is a reader of the board's recorded observations. Never infer
// a defeat from a contact disappearing from range or losing radar power.
function showBoardNews(radar, snapshot) {
    const panel = $('board-news');
    const events = snapshot && villageNews(state);
    panel.hidden = !events?.length;
    if (panel.hidden) {
        panel.open = false;
        radar.latestNews = null;
        return;
    }
    if (radar.latestNews === events[0]) return;
    radar.latestNews = events[0];
    const [summary, list] = panel.children;
    setText(summary.firstElementChild, tr('기판 소식', 'Board news') + ' ' + events.length);
    setText(summary.lastElementChild, newsText(events[0], settings.language));
    setAttribute(list, 'aria-label', tr('최근 소식부터', 'Most recent first'));
    list.replaceChildren(...events.map(event => {
        const item = document.createElement('li');
        const symbol = document.createElement('b');
        const crest = insignia(event.subject);
        symbol.textContent = crest.mark;
        symbol.style.color = crest.color;
        item.append(symbol, newsText(event, settings.language));
        return item;
    }));
}
// Query the original top choice even after a warning disqualifies it. Otherwise
// each response would schedule another simulation and reorder a held target.
function forecastObjective(radar, snapshot, stale) {
    if (stale || !snapshot.reading || state.status !== 'playing') {
        pruneRadarForecast([]);
        return mapObjective(state, snapshot, () => true);
    }
    const primary = mapObjective(state, snapshot);
    const gate = snapshot.stronghold;
    const selected = !$('gate-layout').hidden ? gate :
        snapshot.villages.find(point => contactKey('village', point) === radar.selectedKey);
    const top = primary.kind === 'gate' ? gate : primary.point;
    const targets = [selected, top].filter((point, index, all) =>
        point?.layout && !point.cleared && all.indexOf(point) === index);
    pruneRadarForecast(targets.map(point => point.id));
    for (const point of targets) {
        const result = radarForecast(state, point);
        if (result) radar.forecasts.set(point, result);
    }
    if (radar.forecasts.get(top)?.verdict !== 'unfavorable') return primary;
    // A recently inspected alternative may already carry its own warning.
    // Keep that warning after closing its layout, without starting a third job.
    return mapObjective(state, snapshot, point => {
        const result = radar.forecasts.get(point) ?? radarForecast(state, point, { cachedOnly: true });
        if (result?.verdict !== 'unfavorable') return false;
        radar.forecasts.set(point, result);
        return true;
    });
}
const forecastLabels = {
    running: ['계산 중…', 'Running…'],
    unavailable: ['계산 불가', 'Unavailable'],
    favorable: ['유리', 'Favorable'],
    uncertain: ['판단 보류', 'Inconclusive'],
    unfavorable: ['불리', 'Unfavorable'],
};
function showForecast(element, result) {
    element.hidden = !result;
    if (!result) {
        element.removeAttribute('data-forecast');
        setText(element, '');
        return;
    }
    const code = result.status === 'ready' ? result.verdict : result.status;
    setAttribute(element, 'data-forecast', code);
    setText(element, tr('단기 모의전 · ', 'Opening simulation · ') + tr(...forecastLabels[code]));
}
function contactRow(contact) {
    const row = document.createElement('div');
    row.className = 'map-contact';
    row.dataset.kind = contact.kind;
    row.dataset.key = contact.key;
    const preview = document.createElement('button');
    preview.type = 'button';
    preview.append(document.createElement('b'));
    if (contact.kind === 'village') {
        preview.append(document.createElement('span'), document.createElement('span'),
            document.createElement('em'), document.createElement('em'), document.createElement('span'),
            document.createElement('em'), document.createElement('span'));
        preview.lastElementChild.className = 'ic-record';
    }
    preview.append(document.createElement('small'));
    const go = document.createElement('button');
    go.type = 'button';
    go.dataset.contactGo = contact.kind;
    if (contact.kind === 'village') {
        const actions = document.createElement('div');
        const inspect = document.createElement('button');
        inspect.type = 'button';
        inspect.className = 'ic-preview';
        const layout = document.createElement('div');
        layout.className = 'ic-layout';
        layout.hidden = true;
        actions.append(go, inspect);
        row.append(preview, actions, layout);
    } else row.append(preview, go);
    return row;
}
function updateContactList(radar) {
    const list = $('contact-list');
    const selected = radar.contacts.find(c => c.key === radar.selectedKey);
    const recommended = radar.contacts.find(c => c.recommended);
    // Keep one option per budget band, plus any specific map selection.
    const choices = new Set();
    const featured = radar.contacts.filter(c => {
        const key = c.kind === 'village' ? 'village/' + c.point.rank : c.kind;
        if (choices.has(key)) return c === selected || c === recommended || c.point.approach ||
            c.point.fighting || c.point.identity?.rivalry || isChampion(c.point.identity);
        choices.add(key);
        return true;
    });
    const more = $('contact-more');
    const extra = radar.contacts.length - featured.length;
    more.hidden = !extra;
    setText(more, radar.showAll ? tr('접기', 'Show less') : tr('더 보기', 'Show more') + '  +' + extra);
    setAttribute(more, 'aria-expanded', Boolean(radar.showAll));
    const visible = radar.showAll ? radar.contacts : featured;
    // Reuse buttons while distance and stock change. Never retarget a held tap.
    const rows = new Map(Array.from(list.children, row => [row.dataset.key, row]));
    visible.forEach((contact, index) => {
        const row = rows.get(contact.key) ?? contactRow(contact);
        const preview = row.firstElementChild;
        const go = row.querySelector('[data-contact-go]');
        const name = contactName(contact);
        const direction = contact.label + ' · ' + contact.distance.toLocaleString();
        const village = contact.kind === 'village';
        let detail = direction;
        if (village) {
            const { power, loot, risk, identity } = contact.point;
            setAttribute(row, 'data-risk', risk);
            const record = preview.children[7];
            record.hidden = !identity;
            if (identity) {
                const { color, mark, tier } = insignia(identity);
                setAttribute(preview.firstElementChild, 'data-mark', mark);
                preview.style.setProperty('--crest-color', color);
                setAttribute(preview, 'data-tier', tier);
                setText(record, villageRecord(contact.point));
            }
            setText(preview.children[1], squadSummary(power) || tr('수비대 없음', 'No squads'));
            setText(preview.children[2], facilitySummary(contact.point));
            preview.children[2].hidden = !contact.point.facilities.length;
            const change = preview.children[3];
            const summary = scoutingChange(contact.point, radar.baseline.get(contact.point.id));
            change.hidden = !summary;
            if (summary) setText(change, summary);
            showForecast(preview.children[5], radar.forecasts.get(contact.point));
            const activity = preview.children[6];
            const pulse = contactActivity(contact.point);
            activity.hidden = !pulse;
            if (pulse) setText(activity, pulse);
            const warning = preview.children[4];
            const panel = row.lastElementChild;
            panel.hidden = contact !== selected;
            if (!panel.hidden) renderLayout(panel, contact.point);
            const inspect = row.querySelector('.ic-preview');
            setText(inspect, panel.hidden ? tr('배치 보기', 'Layout') : tr('접기', 'Hide'));
            setAttribute(inspect, 'aria-expanded', !panel.hidden);
            const warnings = [
                contact.point.interception && tr('다른 마을 개입 주의', 'Other villages nearby'),
                contact.point.artilleryWarning && tr('곡사포에 취약', 'Vulnerable to artillery'),
            ].filter(Boolean);
            warning.hidden = !warnings.length;
            if (!warning.hidden) setText(warning, '⚠ ' + warnings.join(' · '));
            detail += ' · ' + tr('부품 ', 'Parts ') + loot.toLocaleString();
        }
        setText(preview.firstElementChild, name);
        setText(preview.lastElementChild, detail);
        setAttribute(preview, 'aria-pressed', contact === selected);
        setText(go, village || contact.kind === 'threat' ? tr('진격', EN.attack) : tr('이동', 'Move'));
        setAttribute(go, 'aria-label', name + ' ' + detail + ' ' + go.textContent);
        go.disabled = scenePaused();
        if (list.children[index] !== row) list.insertBefore(row, list.children[index] ?? null);
    });
    while (list.children.length > visible.length) list.lastElementChild.remove();
    if (!selected) radar.selectedKey = null;
    const highlighted = selected ?? recommended;
    setAttribute(radar.selected, 'visibility', highlighted ? 'visible' : 'hidden');
    if (!highlighted) return;
    const pos = labelPosition(highlighted.point);
    setAttribute(radar.selected, 'cx', pos.x);
    setAttribute(radar.selected, 'cy', pos.y);
    setAttribute(radar.selected, 'r', (highlighted.kind === 'village' ? 13 : 5) * minimap.dotScale);
}
function updateRadar(snapshot, expanded) {
    const radar = minimap.radar;
    const facility = currentRadar();
    const reading = snapshot ? snapshot.reading : radarReading(facility);
    if (expanded && !radar.expanded) $('map-details').scrollTop = 0;
    if (expanded && snapshot) updateScoutNotes(radar, snapshot, facility);
    $('map-radar').hidden = !expanded || (!snapshot && !facility);
    const stale = reading && (state.tick - reading.tick) * CONFIG.timing.simulationStepMs >=
        CONFIG.buildings.radar.scanIntervalMs;
    // Placement hides the map. Present the first paid return when the player can
    // actually see both surfaces, even if construction finished several scans ago.
    const first = minimap.firstScan;
    if (first && state === campaign && activeScreen === 'play' && minimap.visible) {
        if (first.startedMs == null && facility && reading && !stale) {
            first.startedMs = state.elapsedMs;
            first.boardId = reading.boardId;
            first.x = reading.x;
            first.y = reading.y;
        }
        if (first.startedMs != null && (!facility || !reading || first.boardId !== reading.boardId ||
            state.elapsedMs - first.startedMs >= CONFIG.buildings.radar.scanIntervalMs / 2)) {
            minimap.firstScan = null;
        }
    }
    $('minimap').classList.toggle('first-scan', state === campaign && minimap.firstScan?.startedMs != null);
    setAttribute(radar.layer, 'visibility', snapshot || reading ? 'visible' : 'hidden');
    setAttribute(radar.layer, 'opacity', stale ? 0.55 : 1);
    setAttribute(radar.villages, 'opacity', stale ? 0.55 : 1);
    setAttribute(radar.range, 'visibility', reading ? 'visible' : 'hidden');
    if (!reading) setAttribute(radar.wave, 'visibility', 'hidden');
    if (snapshot || reading !== radar.reading || expanded !== radar.expanded) {
        drawRadarSignals(radar, snapshot, reading, expanded);
    }
    radar.forecasts.clear();
    if ($('map-radar').hidden) {
        radar.contacts = [];
        radar.objective = null;
        radar.showAll = false;
        radar.selectedKey = null;
        setAttribute(radar.selected, 'visibility', 'hidden');
        return;
    }
    // Preserve order while the map is open, even as the village and enemies move.
    showBoardNews(radar, snapshot);
    radar.objective = snapshot && forecastObjective(radar, snapshot, stale);
    const goal = radar.objective?.kind;
    setAttribute($('map-details'), 'data-goal', goal ?? '');
    const comparison = $('radar-comparison');
    comparison.hidden = !snapshot || (!snapshot.villages.length && !snapshot.stronghold?.power && goal !== 'build');
    if (!comparison.hidden) {
        const own = displayForce(snapshot.power.current);
        const message = tr(`내 전투력 ${own} · 적은 충원 완료 기준`,
            `My strength ${own} · Enemies at full strength`);
        const seconds = BATTLE_HORIZON_MS / 1000;
        const caveat = radar.forecasts.size
            ? tr(`\n평지 최대 ${seconds}초 · 추가 건설·수리 명령 제외`,
                `\nUp to ${seconds}s on open ground · no build or repair orders`) : '';
        setText(comparison, message + caveat);
    }
    const previous = new Map(radar.contacts.map((c, i) => [c.key, i]));
    const rank = c => previous.get(c.key) ?? previous.size;
    radar.contacts = mapContacts(snapshot, reading, radar.objective).sort((a, b) => rank(a) - rank(b));
    const status = !facility ? tr('현재 시야', 'In sight')
        : !reading ? tr('탐지 대기', 'Waiting')
        : stale ? tr('지난 탐지', 'Last scan') : tr('레이더', 'Radar');
    setText($('radar-radius'), status + ' · ' + radar.contacts.length);
    setText($('radar-threat'), !facility ? tr('레이더 미설치', 'No radar installed')
        : !reading ? tr('필요 전류 ', 'Power needed ') + CONFIG.buildings.radar.energyPerScan
        : stale ? tr('전류 부족', 'Low power')
        : !snapshot && reading.threats.length ? tr('적 신호 ', 'Threats ') + reading.threats.length
        : snapshot?.villages.some(v => v.approach || v.fighting)
            ? tr('! 접근 중 · × 최근 교전', '! Closing · × Recent combat')
            : tr('지도에서 선택', 'Tap a marker'));
    updateContactList(radar);
}
function drawRadarWave(shown) {
    const radar = minimap.radar;
    if (!radar?.reading) return;
    const period = CONFIG.buildings.radar.scanIntervalMs;
    const start = state === campaign ? minimap.firstScan?.startedMs : null;
    const age = shown.elapsedMs - (start ?? radar.reading.tick * CONFIG.timing.simulationStepMs);
    const progress = age / (period / 2);
    if (settings.reducedMotion || progress < 0 || progress >= 1) {
        setAttribute(radar.wave, 'visibility', 'hidden');
        return;
    }
    setAttribute(radar.wave, 'visibility', 'visible');
    setAttribute(radar.wave, 'r', progress * CONFIG.buildings.radar.scanRadius / minimap.scale);
    setAttribute(radar.wave, 'opacity', 1 - progress);
}
function selectMapContact(event) {
    const radar = minimap.radar;
    if (!radar || !document.body.classList.contains('map-open')) return false;
    const matrix = $('minimap').getScreenCTM();
    if (!matrix) return false;
    const ic = event.target.closest('[data-field-ic]');
    let closest = 12;
    let selected = null;
    for (const contact of radar.contacts) {
        if (ic) {
            if (contact.key !== 'village/' + ic.dataset.fieldIc) continue;
            selected = contact;
            break;
        }
        const pos = labelPosition(contact.point);
        const p = new DOMPoint(pos.x, pos.y).matrixTransform(matrix);
        const gap = Math.hypot(p.x - event.clientX, p.y - event.clientY);
        if (gap < closest) { closest = gap; selected = contact; }
    }
    if (!selected) return false;
    radar.selectedKey = selected.key;
    if (selected.kind === 'deposit') trackExpeditionGoal('deposit', selected.point);
    radar.showAll = false;
    $('gate-layout').hidden = true;
    updateMinimap();
    $('contact-list').querySelector('button[aria-pressed="true"]')
        ?.closest('.map-contact').scrollIntoView({ block: 'nearest' });
    return true;
}
function activateMapContact(event) {
    const row = event.target.closest('.map-contact');
    const radar = minimap.radar;
    if (!row || !radar || event.target.closest('.ic-layout') ||
        minimap.source !== state || minimap.board !== minimapBoardId()) return;
    // Re-check the live view: a radar can be dismantled and contacts can leave sight mid-tap.
    const snapshot = state.openWorld && rulesOf(state).localRadar ? exploration(state) : null;
    const contact = mapContacts(snapshot, radarReading()).find(c => c.key === row.dataset.key);
    if (!contact) return updateMinimap();
    if (!event.target.closest('[data-contact-go]')) {
        radar.selectedKey = radar.selectedKey === contact.key ? null : contact.key;
        if (contact.kind === 'deposit' && radar.selectedKey) trackExpeditionGoal('deposit', contact.point);
        $('gate-layout').hidden = true;
        updateMinimap();
        if (contact.kind === 'village' && radar.selectedKey) row.scrollIntoView({ block: 'nearest' });
        return;
    }
    if (scenePaused()) return;
    const { point, kind } = contact;
    if (kind === 'village') return advanceOnVillage(point, point.visible);
    if (kind === 'deposit') return moveToDeposit(point);
    goToFieldPoint(kind === 'threat' ? 'attack' : 'move', point);
}
function goToFieldPoint(type, point) {
    setMapOpen(false);
    selectCommand(type);
    follow = true;
    issue({ type, x: point.x, y: point.y });
}
function moveToDeposit(point) {
    if (scenePaused()) return toast(tr('원정을 계속한 뒤 이동하세요.', 'Resume before moving.'), true);
    const approach = getSalvageApproach(state, { ...point, force: 1, parts: point.parts ?? 1 });
    if (approach?.point === null) return toast(tr('이미 채굴 범위 안이에요.', 'The deposit is already within reach.'));
    trackExpeditionGoal('deposit', point);
    // Worker observation may not have returned yet. Never park over the ore.
    const destination = approach?.point ?? salvageStagingPoint(state.base, point);
    if (state.openWorld && rulesOf(state).localRadar && trackedObjective?.kind === 'deposit') {
        trackedObjective.moveX = destination.x;
        trackedObjective.moveY = destination.y;
    }
    goToFieldPoint('move', destination);
}
function updateVisibleTerrain(chunks) {
    const key = Array.from(chunks).join(',');
    if (key === minimap.discoveryKey) return;
    const size = OPEN_WORLD.simulationChunk / minimap.scale;
    const width = OPEN_WORLD.boardSize / OPEN_WORLD.simulationChunk;
    let path = '';
    for (const chunk of chunks) {
        const x = (chunk % width) * size, y = Math.floor(chunk / width) * size;
        path += 'M' + x + ' ' + y + 'h' + size + 'v' + size + 'h-' + size + 'z';
    }
    minimap.discoveryKey = key;
    setAttribute(minimap.discovered, 'd', path);
}
function updatePortalMarkers(portals) {
    const key = portals.map(p => p.to + ':' + p.locked).join('/');
    if (minimap.markerKey === key) return;
    minimap.markerKey = key;
    let marks = '';
    for (const portal of portals) {
        const p = minimap.space.point(portal.x, portal.y);
        marks += `<circle data-portal-to="${portal.to}" cx="${p.x}" cy="${p.y}" r="${3.4 * minimap.markerScale}" fill="${portal.locked ? '#7b8c91' : '#b0ecff'}" stroke="#edfaff" stroke-width=".8" vector-effect="non-scaling-stroke"/>`;
    }
    $('minimap').querySelector('[data-map-portals]').innerHTML = marks;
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
function drawMinimapResources(shown, snapshot) {
    const known = minimap.knownResources.get(state);
    const group = minimap.resources;
    const local = usesBoardMinimap() && !document.body.classList.contains('map-open');
    let index = 0;
    // Expedition deposits already live in the unified contact layer.
    const nodes = snapshot ? shown.nodes.filter(node => node.deposit === undefined && sees(node))
        : state.openWorld ?[...shown.nodes.filter(n=>n.deposit===undefined),...state.nodes.filter(n=>n.deposit!==undefined&&campaignDiscovered(state,n.x,n.y))]:shown.nodes;
    for (const node of nodes) {
        const deposit = node.deposit !== undefined;
        if (!presentSalvage(node) || (!state.openWorld && !known?.has(node.id))) continue;
        let mark = group.children[index++];
        if (!mark) {
            mark = document.createElementNS(SVG_NS, 'rect');
            group.append(mark);
        }
        const size = (node.force > 1 || deposit ? 4 : 2.5) * (local ? .4 : 1) * minimap.dotScale;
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
    const snapshot = state.openWorld && rulesOf(state).localRadar ? exploration(state) : null;
    minimap.snapshot = snapshot;
    const expanded = document.body.classList.contains('map-open');
    // An isometric square spans a wider horizontal field than a circle of the same diameter.
    // Fit the pulse at ~82% width. Without radar, show the local chunk footprint instead.
    const [xx, , xy] = minimap.space.matrix;
    const projectedDiameter = 2 * CONFIG.buildings.radar.scanRadius * Math.hypot(xx, xy);
    minimap.span = snapshot?.reading
        ? projectedDiameter / ((Math.abs(xx) + Math.abs(xy)) * 0.82)
        : OPEN_WORLD.activeRadius * 3;
    minimap.dotScale = minimap.markerScale * (snapshot
        ? minimap.span / (expanded ? OPEN_WORLD.boardSize : OPEN_WORLD.activeRadius * 4)
        : 1);
    updatePortalMarkers(snapshot ? snapshot.portals : getWorldPortals(state));
    if (snapshot) updateVisibleTerrain(snapshot.chunks);
    else if(state.openWorld&&minimap.discovered){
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
    drawMinimapResources(shown, snapshot);
    updateRadar(snapshot, expanded);
    if (expanded) updateStrongholdControls();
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
        setAttribute(dot, 'r', radius * minimap.dotScale * (local ? .4 : 1));
        setAttribute(dot, 'fill', fill);
        setAttribute(dot, 'opacity', opacity);
    };
    const hostileChunks = !snapshot && hasBoardEcology(state) ? new Map() : null;
    if (!snapshot) for (const unit of shown.units) {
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
    const stronghold = snapshot ? snapshot.stronghold : getRegionalStronghold(state);
    for (const village of shown.villages) {
        if ((snapshot && (!sees(village.base) || snapshot.villages.some(v => v.id === village.id))) ||
            village.id === stronghold?.id || village.id === shown.localVillageId || village.base.hp <= 0 ||
            (discovered && !discovered.has(village.id))) continue;
        const fill = onlinePlayers?.has(village.id) ? '#dd8f85' : '#f0a279';
        markEnemy(village.base.x, village.base.y, 4, fill, 1);
    }
    if (state.openWorld && !snapshot) for (const {village} of state.openWorld.boards[getCampaignBoard(state)].ecology.dormantVillages) {
        if (village.id !== stronghold?.id && village.discovered && village.base.hp > 0)
            markEnemy(village.base.x,village.base.y,4,'#f0a279',.55);
    }
    while (group.children.length > index) group.lastElementChild.remove();
    updateMinimapPose(shown, true);
}
function updateStrongholdMarker(box, expanded) {
    const marker = minimap.stronghold;
    if (!marker) return;
    const target = minimap.snapshot ? minimap.snapshot.stronghold : getRegionalStronghold(state);
    if (!target) {
        setAttribute(marker, 'visibility', 'hidden');
        return;
    }
    const point = minimap.space.point(target.x, target.y);
    const scale = (expanded ? 4 : 2.5) * minimap.dotScale;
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
    drawRadarWave(shown);
    const space = minimap.space;
    const p = space.point(shown.base.x, shown.base.y);
    setAttribute(minimap.village, 'transform', `translate(${p.x.toFixed(4)} ${p.y.toFixed(4)})`);
    const heading=villageHeading(shown.base);
    const q=space.point(shown.base.x+Math.cos(heading)*100,shown.base.y+Math.sin(heading)*100);
    const angle=Math.atan2(q.y-p.y,q.x-p.x)*180/Math.PI;
    const markerSize=(document.body.classList.contains('map-open')?4.5:2)*minimap.dotScale;
    setAttribute(minimap.village.children[2],'transform',`rotate(${angle}) translate(${markerSize} 0) scale(${markerSize*.75})`);
    const expanded = document.body.classList.contains('map-open');
    if (updateView && usesBoardMinimap()) {
        // Focus the local search area so nearby contacts remain legible and tappable.
        const center = follow ? shown.base : renderer.camera;
        const box = minimap.snapshot
            ? space.compact(shown.base, minimap.span)
            : expanded ? space.full : space.compact(center, OPEN_WORLD.activeRadius * 4);
        setAttribute($('minimap'), 'viewBox', minimapViewBox(box));
        updateStrongholdMarker(box, expanded);
        for (const portal of $('minimap').querySelectorAll('[data-portal-to]'))
            setAttribute(portal, 'r', (expanded ? 3.5 : 1.25) * minimap.dotScale);
        const marker = minimap.village.children;
        setAttribute(marker[0], 'r', (expanded ? 4.5 : 2) * minimap.dotScale);
        setAttribute(marker[1], 'r', (expanded ? 2.5 : 1.15) * minimap.dotScale);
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
const SOCKET_LABELS = {
    socket: ['다이오드', 'Diode'],
    generator: ['발전소', 'Station'],
    capacitorTurret: ['포격포', 'Mortar'],
    missileTurret: ['미사일', 'Missiles'],
    coilTurret: ['코일탑', 'Coil'],
    radar: ['레이더', 'Radar'],
    engine: ['엔진', 'Engine'],
    magnet: ['회수기', 'Magnet'],
};
const socketLabel = (type) => {
    const labels = SOCKET_LABELS[type];
    return labels ? tr(...labels) : nameFor(type, CONFIG.buildings[type]);
};
const blockLabel = type => type === 'socket' ? tr('소켓', 'Socket') : nameFor(type, CONFIG.buildings[type]);

function facilityEffect(type) {
    const def = CONFIG.buildings[type];
    if (type === 'radar' && !rulesOf(state).localRadar)
        return tr(
            `${def.scanIntervalMs / 1000}초마다 전류 ${def.energyPerScan} · 기판의 광맥·마을과 반경 ${def.scanRadius.toLocaleString()}의 적 탐지`,
            `${def.energyPerScan} power every ${def.scanIntervalMs / 1000}s · Deposits and villages on this board, enemies within ${def.scanRadius.toLocaleString()}`,
        );
    if (type === 'radar')
        return tr(
            `${def.scanIntervalMs / 1000}초마다 전류 ${def.energyPerScan} · 반경 ${def.scanRadius.toLocaleString()}의 광맥·적·거점·충전소·포털 탐지`,
            `${def.energyPerScan} power every ${def.scanIntervalMs / 1000}s · Deposits, enemies, gates, pads and portals within ${def.scanRadius.toLocaleString()}`,
        );
    if (type === 'magnet')
        return tr(
            `반경 ${def.pickupRange} · 초당 최대 ${1000 / def.pickupIntervalMs}개 · 회수당 전류 ${def.energyPerPickup}`,
            `Range ${def.pickupRange} · Up to ${1000 / def.pickupIntervalMs}/s · ${def.energyPerPickup} power per pickup`,
        );
    return descFor(type, def);
}

function utilityStatus(building) {
    if (paused) return tr('일시정지', 'Paused');
    const def = CONFIG.buildings[building.type];
    const low = tr('전류 부족', 'Low power');
    if (building.type === 'radar') {
        if (building.scan?.boardId !== minimapBoardId()) return tr('탐지 대기', 'Awaiting scan');
        const ageMs = (state.tick - building.scan.tick) * CONFIG.timing.simulationStepMs;
        return ageMs >= def.scanIntervalMs ? tr('탐지 지연', 'Scan delayed') : tr('탐지 중', 'Scanning');
    }
    if (building.type === 'engine') {
        if (engineActive(state)) {
            const boost = 1 + (def.speedMultiplier - 1) * state.base.overclock;
            return tr('가속 중', 'Boosting') + ' ×' + boost.toFixed(2);
        }
        return state.base.moving ? low : tr('정지 중', 'Idle');
    }
    return state.resources.energy < def.energyPerPickup ? low : tr('자동 회수', 'Collecting');
}

function patternDiagram(cells) {
    const left = Math.min(...cells.map(c => c.col));
    const top = Math.min(...cells.map(c => c.row));
    const width = Math.max(...cells.map(c => c.col)) - left + 1;
    const height = Math.max(...cells.map(c => c.row)) - top + 1;
    const blocks = cells.map(({col, row}) =>
        `<rect x="${(col - left) * 10}" y="${(row - top) * 10}" width="9" height="9" rx="1.8"/>`
    ).join('');
    return `<svg viewBox="0 0 40 30" aria-hidden="true" fill="currentColor"><g transform="translate(${20 - width * 5} ${15 - height * 5})">${blocks}</g></svg>`;
}

const squadName = type => unitName(CONFIG.buildings[type].squad.type);
const SQUAD_ROLES = {
    melee: ['근접전', 'Melee'],
    ranged: ['후방 사격', 'Support'],
    piercer: ['직선 관통', 'Pierce'],
    shield: ['전면 방어', 'Guard'],
    charger: ['돌진', 'Charge'],
    repair: ['아군 수리', 'Heal'],
    artillery: ['범위 포격', 'Area hit'],
    electric: ['연쇄 공격', 'Chain'],
    bomber: ['폭발', 'Blast'],
};
function placementPrice(parts) {
    return tr(`부품 ${parts}`, `${parts} parts`);
}
function squadPlacement(result, parts, previous = null, replacesSquad = false) {
    const outcome = previous
        ? squadName(previous) + ' → ' + squadName(result)
        : tr(`새 ${squadName(result)} 부대`, `New ${squadName(result).toLowerCase()} squad`);
    return joinStatus(outcome, placementPrice(parts),
        replacesSquad && tr('기존 부대 해산', 'Old squad disbands'));
}
function chainPreviewText({ chain, linked, cost, replacesSquad }) {
    const group = state.buildings.find(b => b.id === chain.buildingId);
    if (isBarracks(chain.type)) return squadPlacement(chain.type, cost.parts, group?.type, replacesSquad);
    const outcome = group ? socketLabel(group.type) + ' → ' + socketLabel(chain.type) : socketLabel(chain.type);
    const powerLoss = group?.type === 'generator' && group.progress >= 1
        ? tr('발전 중단, 저장 −', 'Power stops, storage −') + CONFIG.buildings.generator.storageCapacity : '';
    return joinStatus(outcome, placementPrice(cost.parts), powerLoss, linked && powerLinkLabel());
}

let facilityLanguage = null;
let displayedPatterns = null;
let selectedRecipe = null;

function updateRecipe() {
    if (!selectedRecipe) return;
    const { base, buildings } = state;
    const layout = [base.cols, base.rows, ...buildings.map(b => [b.id, b.col, b.row, b.type].join(','))].join('|');
    if (selectedRecipe.layout === layout) return;
    const { type } = selectedRecipe;
    const plan = buildPatternPlan(state, 'barracks', type, BARRACKS_SHAPES[type].length, selectedRecipe.plan?.path);
    hoveredCell = hoverWorld = null;
    selectedRecipe = { type, layout, plan };
}

function choosePattern(element) {
    const block = $('pattern-list').dataset.block;
    if (facilityMode !== 'place') enterPlacement(block);
    if (block !== 'barracks') return;
    const type = element.dataset.pattern;
    selectedRecipe = selectedRecipe?.type === type ? null : { type };
    hoveredCell = hoverWorld = null;
    updateFacilityPlanning();
}

// Show the roster change before committing. Both icons come from the same
// preloaded images as the pattern table. The number is full squad capacity.
function showRoster(chain) {
    const slot = $('build-selection').children[1];
    if (!chain || !isBarracks(chain.type)) {
        setText(slot, '');
        return;
    }
    const before = state.buildings.find(b => b.id === chain.buildingId)?.type;
    const key = (before ?? '+') + ':' + chain.type;
    if (slot.firstElementChild?.dataset.roster === key) return;
    const roster = document.createElement('b');
    roster.className = 'squad-preview';
    roster.dataset.roster = key;
    roster.setAttribute('aria-hidden', 'true');
    const add = type => {
        const squad = CONFIG.buildings[type].squad;
        const image = document.createElement('img');
        image.alt = '';
        image.dataset.art = 'units:' + squad.type;
        roster.append(image, '×' + squad.capacity);
    };
    if (before) add(before);
    roster.append(before ? ' → ' : '+ ');
    add(chain.type);
    slot.replaceChildren(roster);
    fillPictures();
}
function updatePatternList(blockType) {
    if (displayedPatterns === blockType) return;
    displayedPatterns = blockType;
    const group = BLOCKS[blockType];
    const barracks = blockType === 'barracks';
    setText($('pattern-title'), barracks ? tr('병종 조합표', 'Unit shapes') : tr('건물 조합표', 'Building shapes'));
    setText($('pattern-note'), barracks
        ? tr('완성 총액·편제 · 회전/뒤집기 가능', 'Full cost and squad size · Rotate or flip')
        : tr('총비용 · ★ 1곳', 'Full cost · ★ one'));
    $('pattern-list').dataset.block = blockType;
    $('pattern-list').innerHTML = Object.entries(group.shapes).map(([type, cells]) => {
        const unit = barracks && CONFIG.buildings[type].squad.type;
        const label = barracks ? unitName(unit) : socketLabel(type);
        const def = CONFIG.buildings[type];
        const role = barracks ? tr(...SQUAD_ROLES[unit]) : facilityEffect(type);
        const roster = barracks ? tr(' · ' + def.squad.capacity + '기', ' · ' + def.squad.capacity + ' units') : '';
        const caption = icon('parts') + def.cost.parts + (barracks ? roster : def.unique ? ' ★' : '');
        const details = label + ' · ' + cells.length + tr('칸 · 총 부품 ', ' cells · Total parts ') +
            def.cost.parts + roster + ' · ' + role;
        const picture = barracks ? 'units:' + unit : 'buildings:' + type;
        return `<li data-pattern="${type}" role="button" tabindex="0" aria-label="${details}" title="${details}">
            ${patternDiagram(cells)}<img data-art="${picture}" alt=""><span>${label}<small>${caption}</small></span>
        </li>`;
    }).join('');
    $('facility-picture').dataset.art = 'buildings:' + blockType;
    fillPictures();
}

function buildConstructionUI() {
    if (facilityLanguage === settings.language) return;
    facilityLanguage = settings.language;
    displayedPatterns = null;
    fillPictures();
}
function squadBenefit(squad) {
    return tr(CONFIG.units[squad.type].description, englishDescriptions[squad.type === 'repair' ? 'repairUnit' : squad.type]);
}
function getVillageExpansion(current) {
    return current.expeditionDisplay ? activeExpeditionClient()?.observe('expand') : getLocalVillageExpansion(current);
}
function updateVillageExpansion() {
    const plan = getVillageExpansion(state);
    const button = $('village-expand');
    if (!plan) {
        button.disabled = true;
        setText($('village-expand-label'), tr('확장 확인 중', 'Checking expansion'));
        return;
    }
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
    const bonus = plan.coreHpGain ? tr(`코어 체력 +${plan.coreHpGain}`, `Core HP +${plan.coreHpGain}`) : '';
    button.title = bonus;
    const note = plan.code === 'space'
        ? tr('주변 장애물과 마을에서 떨어지세요.', 'Move away from obstacles.')
        : plan.code === 'parts'
          ? tr(`부품 ${Math.max(0, plan.cost.parts - Math.floor(state.resources.parts)).toLocaleString()} 부족`,
                `${Math.max(0, plan.cost.parts - Math.floor(state.resources.parts)).toLocaleString()} parts short`)
          : '';
    $('village-expand-note').hidden = !note && !bonus;
    $('village-expand-note').classList.toggle('bonus', !note);
    setText($('village-expand-note'), note || bonus);
}

function updateFacilityBrowser() {
    buildConstructionUI();
    updateFacilityMode();
    updateVillageExpansion();
    const def = CONFIG.buildings[selectedBuilding];
    updatePatternList(selectedBuilding);
    const cell = selectedBuildCell;
    const check = cell && getBuildPreview(state, selectedBuilding, cell.col, cell.row);
    const cost = check?.cost.parts ?? def.cost.parts;
    const partsShort = Math.max(0, Math.ceil(cost - state.resources.parts));
    const status = $('facility-status');
    for (const el of $('pattern-list').children) {
        const type = el.dataset.pattern;
        el.classList.toggle('highlighted', type === check?.chain?.type);
        if (!CONFIG.buildings[type].unique) continue;
        const owned = state.buildings.some(b => b.type === type);
        if (el.classList.contains('owned') === owned) continue;
        el.classList.toggle('owned', owned);
        el.querySelector('small').innerHTML = owned ? tr('보유 1/1', 'Owned 1/1') : icon('parts') + CONFIG.buildings[type].cost.parts + ' ★';
        setAttribute(el, 'aria-label', el.title + (owned ? tr(' · 보유 중', ' · Owned') : ''));
    }
    const price = !check?.chain && tr(`첫 칸 부품 ${cost}`, `First cell ${cost} parts`);
    setText($('facility-name'), joinStatus(blockLabel(selectedBuilding), price));
    setText($('facility-description'), '');
    let reason = '';
    if (check) reason = check.ok ? chainPreviewText(check) : buildCheckReason(check);
    else if (partsShort) reason = tr('부품 ' + partsShort + ' 부족', 'Need ' + partsShort + ' more parts');
    setText(status, reason);
    status.classList.toggle('invalid', Boolean(check && !check.ok));
    status.hidden = !reason;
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
        item: blockOf(building.type),
        query: { stage: 'manage', building: String(building.id) },
    };
    if (facilityMode === 'manage' || facilityMode === 'move') navigation.replace(route);
    else navigation.navigate(route);
}
function updateFacilityMode() {
    const editing = facilityMode === 'manage' || facilityMode === 'move';
    const barracks = selectedBuilding === 'barracks';
    $('growth-panel').dataset.facilityMode = facilityMode;
    $('facility-mode-build').innerHTML = icon('swarm') + tr('병종', 'Units');
    $('facility-mode-utility').innerHTML = icon('build') + tr('건물', 'Buildings');
    $('facility-mode-manage').innerHTML = icon('settings') + tr('관리', 'Manage');
    setAttribute($('facility-mode-build'), 'aria-pressed', !editing && barracks);
    setAttribute($('facility-mode-utility'), 'aria-pressed', !editing && !barracks);
    setAttribute($('facility-mode-manage'), 'aria-pressed', editing);
}

function turretStatsText(weapon) {
    const damage = weapon.damage.toLocaleString(settings.language, { maximumFractionDigits: 2 });
    if (weapon.kind === 'orbit')
        return tr(
            '외곽 ' + weapon.range + ' 이내 자동 추적 · 접촉 피해 ' + damage + ' · 고속 전류 ' + powerRate(weapon.energy * 1000 / weapon.intervalMs),
            'Tracks within ' + weapon.range + ' of deck · ' + damage + ' contact dmg · Boost ' + powerRate(weapon.energy * 1000 / weapon.intervalMs),
        );
    const range = weapon.minRange ? weapon.minRange + '–' + weapon.range : weapon.range;
    const interval = weapon.intervalMs % 1000 === 0
        ? (weapon.intervalMs / 1000) + tr('초', 's')
        : weapon.intervalMs + 'ms';
    const volley = weapon.kind === 'swarm';
    const hit = damage + (volley ? '×' + weapon.count : '') +
        (weapon.splashRadius ? tr(' · 반경 ', ' · Radius ') + weapon.splashRadius : '');
    return tr(
        '사거리 ' + range + ' · 피해 ' + hit + ' · ' + interval + ' 간격 · ' + (volley ? '일제' : '발당') + ' 전류 ' + weapon.energy,
        'Range ' + range + ' · ' + hit + ' dmg · ' + interval + ' · ' + weapon.energy + ' power/' + (volley ? 'volley' : 'shot'),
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
    const orbit = weapon.kind === 'orbit' && !paused && code !== 'building';
    setText($('build-selection').children[1], orbit
        ? code === 'active' ? tr('고속 회전', 'Boosted')
            : code === 'no-power' ? tr('전류 부족 · 저속', 'Low power · Idle') : tr('저속 회전', 'Slow spin')
        : status);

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
function updateSquadDetails(building) {
    const squad = getSquadStatus(state, building.id);
    if (!squad) return;
    const ready = building.progress >= 1;
    const status = !ready ? tr('공사 중', 'Building')
        : squad.count >= squad.capacity ? tr('완편', 'Full')
        : tr(`충원 ${Math.floor(squad.progress * 100)}%`, `Filling ${Math.floor(squad.progress * 100)}%`);
    setText($('build-selection').children[1], `${unitName(squad.type)} ${squad.count}/${squad.capacity} · ${status}`);
    if (building.cells) {
        const label = canExtendBarracks(building) ? tr('연결 가능', 'Can extend') : tr(`${building.cells.length}칸 완성`, 'Complete');
        setText($('build-selection').children[0], nameFor(building.type, CONFIG.buildings[building.type]) + ' · ' + label);
    }
    setText($('build-reason'), squadBenefit(squad));
}
function updateFacilityPlanning() {
    const managing = facilityMode === 'manage';
    if (managing) updateVillageExpansion();
    const inspected = managing
        ? state.buildings.find((building) => building.id === inspectedBuildingId)
        : null;
    const moving = facilityMode === 'move' ? state.buildings.find(b => b.id === inspectedBuildingId) : null;
    const type = inspected?.type ?? moving?.type ?? selectedBuilding;
    const def = CONFIG.buildings[type];
    const grouped = Boolean(inspected?.cells);
    $('build-placement').classList.toggle('group-actions', grouped);
    const selection = $('build-selection');
    setText(selection.children[0], nameFor(type, def));
    if (!inspected || !def.weapon) selection.classList.remove('power-shortage');
    if (facilityMode === 'place') {
        buildConstructionUI();
        updatePatternList(selectedBuilding);
        updateRecipe();
        for (const el of $('pattern-list').children)
            setAttribute(el, 'aria-pressed', el.dataset.pattern === selectedRecipe?.type);
    }
    $('facility-manage-selection').hidden = !inspected || grouped;
    $('move-facility').hidden = !grouped || inspected.progress < 1;
    setText($('move-facility'), tr('재배치', 'Move'));
    setText($('facility-manage-selection'), tr('선택 해제', 'Deselect'));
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
                : tr(preview.reason ?? '철거 불가', 'Protected facility'),
        );
    }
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
                    ? tr('코어에서 일꾼을 ' + CORE_WORKER_CAPACITY + '명까지 충원해요.', 'The core replenishes up to ' + CORE_WORKER_CAPACITY + ' workers.')
                    : descFor(type, def),
            );
        }
        if (def.unique) {
            if (inspected.progress >= 1) setText(selection.children[1], utilityStatus(inspected));
            setText($('build-reason'), facilityEffect(type));
        }
        if (grouped && !isBarracks(type))
            setText(selection.children[0], socketLabel(type) + tr(' · ' + inspected.cells.length + '칸', ' · ' + inspected.cells.length + ' cells'));
        if (isBarracks(type)) updateSquadDetails(inspected);
        return;
    }
    if (moving) {
        setText(selection.children[1], tr('무료 재배치', 'Free move'));
        if (hoveredCell) previewCell(hoveredCell.col, hoveredCell.row);
        else setText($('build-reason'), tr('첫 칸을 놓을 곳을 누르세요. 모양은 그대로 유지돼요.', 'Tap a destination for the first cell. The shape stays intact.'));
        return;
    }
    setText(selection.children[0], blockLabel(type));
    if (buildStroke?.dragged) return refreshBuildStroke();
    if (hoveredCell) return previewCell(hoveredCell.col, hoveredCell.row);
    if (selectedRecipe) {
        const first = selectedRecipe.plan?.path[0];
        if (first) return renderCellPreview(getBuildPreview(state, 'barracks', first.col, first.row));
        renderCellPreview({ ok: false, code: 'no-layout', reason: tr('배치 공간 또는 정원 부족', 'No room or squad capacity') });
        return;
    }
    if (type === 'barracks' && guidedBuildPreview) return renderCellPreview(guidedBuildPreview);
    setText(selection.children[1], tr('첫 칸 부품 ' + def.cost.parts, 'First cell ' + def.cost.parts));
    for (const el of $('pattern-list').querySelectorAll('.highlighted')) el.classList.remove('highlighted');
    const reason = $('build-reason');
    reason.classList.remove('invalid');
    setText(reason, tr('한 칸 누르기 · 이어서 드래그', 'Tap a cell · Drag to connect'));
}
function buildCheckReason(check) {
    if (check.code === 'unique') {
        const label = socketLabel(check.chain.type);
        return tr(label + ' 보유 중 · 공사 중 포함 1개만 가능', 'Only one ' + label + ' per village, including construction.');
    }
    if (check.code === 'parts') {
        const label = check.chain && !isBarracks(check.chain.type) ? socketLabel(check.chain.type) + ' · ' : '';
        const short = Math.max(0, Math.ceil(check.cost.parts - state.resources.parts));
        return label + tr('부품 ' + check.cost.parts + ' 필요 · ' + short + ' 부족',
            'Costs ' + check.cost.parts + ' parts · Need ' + short + ' more');
    }
    if (settings.language === 'ko') return check.reason;
    switch (check.code) {
        case 'bounds':
            return 'The entire facility needs to fit on the grid.';
        case 'occupied':
            return 'This space overlaps another facility.';
        case 'capacity': return `Troop capacity is already ${MAX_VILLAGE_UNITS} or more. Other facilities can still be built.`;
        case 'connect': return 'Separate single cells from matching groups.';
        case 'target': return 'Choose a different cell.';
        case 'no-layout':
        case 'radar-lesson': return check.reason;
        default:
            return 'This facility cannot be placed.';
    }
}
function previewCell(col, row) {
    if (!placingFacility()) return;
    hoveredCell = { col, row };
    const radar = activeRadarPlacement();
    const outsideLesson = radar && (!radar.square || !allowsRadarPlacement(state, radar, col, row));
    const check = outsideLesson ? { ok: false, code: 'radar-lesson',
        reason: tr('레이더 안내가 표시한 칸부터 연결하세요.', 'Start from the radar marker and connect the square.') }
        : facilityMode === 'move' ? getMovePreview(state, inspectedBuildingId, col, row)
        : getBuildPreview(state, selectedBuilding, col, row);
    renderCellPreview(check);
    return check;
}
function renderCellPreview(check) {
    if (facilityMode === 'place') showRoster(check.chain);
    for (const el of $('pattern-list').children)
        el.classList.toggle('highlighted', el.dataset.pattern === check.chain?.type);
    $('build-reason').classList.toggle('invalid', !check.ok);
    setText(
        $('build-reason'),
        check.ok
            ? facilityMode === 'move' ? tr('이 칸으로 재배치', 'Move to this cell')
            : chainPreviewText(check)
            : buildCheckReason(check),
    );
}
function frameVillageInPanel() {
    if (!renderer || !state || !follow || activeScreen !== 'build') return;
    const panel = $('growth-panel').getBoundingClientRect();
    const bar = document.querySelector('.resourcebar').getBoundingClientRect();
    const controls = document.querySelector('.commandbar').getBoundingClientRect();
    const below = panel.left < innerWidth * 0.1 && panel.right > innerWidth * 0.9;
    const top = bar.bottom + 8;
    const right = below ? innerWidth : panel.left;
    const panelBottom = below ? panel.top : controls.height ? controls.top : innerHeight;
    const inManagement = facilityMode === 'manage' || facilityMode === 'move';
    const bottom = inManagement
        ? Math.min(panelBottom, $('facility-world-status').getBoundingClientRect().top)
        : panelBottom;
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
        if (activeScreen === 'build') {
            const height = $('growth-panel').getBoundingClientRect().height;
            document.body.style.setProperty('--facility-panel-height', `${height}px`);
        }
        frameVillageInPanel();
    });
}
function focusVillage() {
    inspectedSite = null;
    raidView = null;
    follow = true;
    if (activeScreen === 'build') frameVillageInPanel();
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
    if (!placingFacility() || state?.status !== 'playing') return;
    if (!acceptFieldTap(x, y)) {
        if (!modalOpen && !resourceFocus)
            toast(tr('마을 위의 격자를 눌러주세요.', 'Tap a grid cell on the village.'), true);
        return;
    }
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
    if (facilityMode === 'move') issue({ type: 'moveFacility', buildingId: inspectedBuildingId, col: cell.col, row: cell.row });
    else requestConstruction(cell);
}
function activeRadarPlacement() {
    if (facilityMode !== 'place' || selectedBuilding !== 'socket' ||
        settings.guideOff || GUIDE_STEPS[guide.step]?.id !== 'radar') return null;
    const plan = radarPlan(state, guide);
    return plan?.radar ? null : plan ?? {};
}
function buildStrokeCell(x, y) {
    if (document.elementFromPoint(x, y) !== $('world')) return null;
    return renderer.screenToBuildCell(x, y, state);
}
function refreshBuildStroke() {
    const radar = activeRadarPlacement();
    let first;
    buildStroke.update(state, (draft, type, col, row) => {
        if (radar && (!radar.square || !allowsRadarPlacement(draft, radar, col, row))) return { ok: false };
        const check = getBuildPreview(draft, type, col, row);
        if (check.ok) first ??= check;
        return check;
    });
    const count = buildStroke.accepted.length;
    const cost = buildStroke.cost;
    const type = buildStroke.resultType;
    // Highlight the pattern-table row this drag shape becomes, following
    // the shape in real time as cells join or leave the preview.
    for (const el of $('pattern-list').children)
        el.classList.toggle('highlighted', el.dataset.pattern === type);
    const outcome = type && first
        ? chainPreviewText({
              chain: { type, buildingId: first.chain.buildingId }, cost: { parts: cost },
              replacesSquad: buildStroke.replacesSquad,
          })
        : '';
    showRoster(type && first ? { type, buildingId: first.chain.buildingId } : null);
    $('build-reason').classList.toggle('invalid', !count);
    setText($('build-reason'), count ? outcome
        : tr('배치할 수 있는 칸을 지나가세요.', 'Drag through a valid cell.'));
}
function requestConstruction({ col, row }) {
    if (facilityMode !== 'build' && facilityMode !== 'place') return;
    if (pending.some((c) => c.type === 'build' && c.col === col && c.row === row))
        return toast(tr('이미 건설을 시작했어요.', 'Construction already started there.'), true);
    issue({ type: 'build', buildingType: selectedBuilding, col, row });
}
function updateHelp() {
    const groups = [
        ['pointer', tr('조작', 'Controls'), [
            [tr('진격 · 집결', 'Advance · Rally'), tr('적을 누르면 부대가 공격해요. 집결하면 마을로 돌아와요.', 'Tap an enemy to send troops. Rally brings them home.')],
            [tr('이동 · 점프', 'Move · Jump'), tr('마을 이동으로 목적지를 찍어요. 땅을 길게 눌러 방향을 잡고, 놓으면 마을 정면으로 뛰어요.', 'Use Move to choose a destination. Hold the ground to turn, then release to jump forward.')],
            [tr('카메라', 'Camera'), tr('드래그로 이동 · 휠이나 두 손가락으로 확대·축소', 'Drag to pan · wheel or pinch to zoom')],
            [tr('단축키', 'Keyboard'), tr('1 진격 · 2 이동 · 3 집결 · F 마을 보기 · G/B 건설 · Space 일시정지', '1 Advance · 2 Move · 3 Rally · F Focus · G/B Build · Space Pause')],
        ]],
        ['chip', tr('건설', 'Building'), [
            [tr('칸 잇기', 'Link cells'), tr('한 칸은 누르고, 여러 칸은 한 번에 드래그하고 놓아요. 이어진 모양이 병종이나 시설을 정해요.', 'Tap for one cell. For a shape, drag across its cells and release. Its shape sets the squad or facility.')],
            [tr('병영 변경', 'Reshape a barracks'), tr('모양을 바꾸면 기존 부대가 해산하고 새 병종이 충원돼요. 비용은 부품 차액이에요.', 'Changing shape disbands the old squad and recruits the new type. Pay the difference in parts.')],
        ]],
        ['flag', tr('탐험', 'Exploration'), [
            [tr('레이더', 'Radar'), tr('소켓을 정사각형으로 이어 레이더를 지으면 지도에 주변 마을·광맥·포털이 나타나요.', 'Build a square of sockets for a radar. It reveals nearby villages, deposits and portals on the map.')],
            [tr('부품', 'Parts'), tr('광맥은 일꾼이 캐요. 전자석은 주변 전리품을 끌어와요.', 'Workers mine deposits. A magnet draws in nearby loot.')],
            [tr('재건', 'Rebuild'), tr('코어가 파괴돼도 시설과 탐험 기록은 남아요.', 'Your facilities and exploration progress survive the loss of your core.')],
        ]],
    ];
    $('help-content').innerHTML = groups.map(([glyph, title, rows]) =>
        `<details class="help-section" name="pinmori-help"><summary>${icon(glyph)} ${title}</summary><dl>${rows.map(([action, hint]) => `<dt>${action}</dt><dd>${hint}</dd>`).join('')}</dl></details>`
    ).join('');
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
    // Resume the local worker before a confirmed management command is sent.
    syncLocalExpeditionControl();
    resolve?.(value);
}
function encounterName(fight) {
    if (fight.identity) return compactVillageName(fight);
    if (!fight.style) return tr('적 마을', 'Enemy village');
    return fight.stronghold ? strongholdLabel(fight) : styleName(fight);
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
    const portal = chooseMapPortal(exploration(state).portals);
    const distance = portal && worldDirection(portal).distance.toLocaleString(settings.language);
    const rival = state.defeatedBy;
    const attacker = rival && compactVillageName({ identity: rival });
    const cause = [
        rival && attacker + tr(`에게 ${rival.rivalry}회 패배`, ` · Beat me ×${rival.rivalry}`),
        last && tr('마지막 공격 · ', 'Final hit · ') + battleSource(last),
    ].filter(Boolean).join('\n') || board;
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
        tr('부대 충원 ', 'Reinforcements ') + state.stats.produced,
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
function resetDefeatCinematic() {
    defeatCinematic.reset();
    localCollapse = null;
    $('hud').inert = false;
}

function updateDefeatCinematic(now) {
    if (!state?.base || activeScreen === 'main' || !expeditionMode()) return null;
    const owner = multiplayer ?? campaignClient ?? state;
    const { base } = state;
    const begin = defeatCinematic.update(owner, state.id ?? base.id ?? 0, state.status, now,
        !settings.reducedMotion && !systemReducedMotion.matches && !document.hidden);
    if (begin) {
        const { x, y, halfWidth, halfHeight } = villageShape(base);
        localCollapse = { id: base.id ?? 0, type: 'ic-collapse', x, y, dir: villageHeading(base),
            radius: halfWidth, halfHeight, durationMs: IC_COLLAPSE.durationMs, ageMs: 0 };
        if (confirmResolve) finishConfirm(false);
        if (resourceFocus) closeResourceDetails();
        setMapOpen(false);
        $('toasts').replaceChildren();
        $('hud').inert = true;
        resetInput();
        raidView = null;
        if (activeScreen !== 'play') closeToPlay();
        if (!debugMode) audio.play('collapse', 0.68);
    }
    if (!defeatCinematic.active) {
        if (localCollapse) {
            localCollapse = null;
            $('hud').inert = false;
        }
        return null;
    }
    localCollapse.ageMs = defeatCinematic.ageMs;
    return localCollapse;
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
        '시설과 탐험 기록을 유지해요. 자원은 일부 잃고 각 부대는 절반부터 다시 충원돼요.',
        'Keep your facilities and exploration progress. Lose some resources and rebuild with half of each squad.',
    );
    const cleared = state.clearedRegions.length;
    $('result-stats').innerHTML =
        `<div><strong>${state.stats.kills}</strong><small>${tr('누적 처치', 'Total kills')}</small></div><div><strong>${state.stats.produced}</strong><small>${tr('누적 충원', 'Reinforcements')}</small></div><div><strong>${cleared}</strong><small>${tr('거점 격파', 'Strongholds')}</small></div>`;
    $('result-primary').hidden = false;
    $('result-primary').disabled = false;
    $('result-primary').textContent = tr('안전한 곳에서 재건', 'Rebuild at a safe site');
    $('result-primary').onclick = () => {
        if (state.expeditionDisplay) { activeExpeditionClient()?.command({ type:'rebuild' }); return; }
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
    if (!community && activeScreen === 'main' && !document.hidden && $('multiplayer-lobby').hidden && !debugMode)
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
    resetDefeatCinematic();
    raidView = null;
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
        $('result-overlay').hidden=true;resetInput();buildConstructionUI();
        renderer.focus(state.base.x,state.base.y,true);navigate('play');
    }
    loop?.resetTiming();updateCommandBar();updateHUD();
}
function multiplayerJoinFailure(error) {
    if (community) {
        closeMultiplayer();
        if (community.party) return void community.requestReturn();
        community.fail(tr('멀티 원정에 연결하지 못했어요.', 'Could not join the expedition.'));
        return;
    }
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
    if (joinPending || multiplayer || !multiplayerAvailability || activeScreen !== 'main' || document.hidden) {
        if (community) multiplayerJoinFailure();
        return;
    }
    if (!community && $('multiplayer-lobby').hidden && !multiplayerAvailability.state.canJoin) return;
    joinPending = true;
    const attempt = ++joinAttempt;
    showMultiplayerJoinStatus(tr('서버 확인 후 바로 입장해요.', 'Checking the server, then joining.'));
    const result = await multiplayerAvailability.check();
    if (attempt !== joinAttempt) return;
    if (document.hidden || activeScreen !== 'main') {
        if (community) return multiplayerJoinFailure();
        closeMultiplayer();
        return;
    }
    if (!result.canJoin) {
        if (community) return multiplayerJoinFailure();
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
        let partySeat;
        if (community?.party) {
            party = await openParty({
                healthUrl: multiplayerEndpoint,
                party: community.party,
                protocol: MULTIPLAYER_PROTOCOL,
                signal: community.signal,
                onAbort: multiplayerJoinFailure,
            });
            partySeat = await party.reserve();
            if (attempt !== joinAttempt || community.signal.aborted) return;
        }
        multiplayer = openExpeditionClient({
            url: multiplayerEndpoint,
            partySeat,
            profile: multiplayerGuestProfile.get(),
            initiallyHidden: document.hidden,
            onWorld(active) {
                const joining = joinPending;
                beginMultiplayer(active);
                if (!community || !joining) return;
                if (!party) community.ready();
                else void party.admitted().then(() => {
                    if (multiplayer === active && !community.signal.aborted) community.ready();
                }, multiplayerJoinFailure);
            },
            onLanded() {
                if (multiplayer?.player === state && guideState === state) guide.jumped = true;
            },
            onEffects: handleEvents,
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
        if (community) return void community.requestReturn();
        closeMultiplayer();
        ($('multiplayer-button').disabled ? $('start-button') : $('multiplayer-button')).focus();
    };
    $('start-button').onclick = startNew;
    $('continue-button').onclick = continueGame;
    $('settings-button').onclick = () =>
        activeScreen === 'settings' ? returnToPriorRoute() : navigate('settings');
    $('help-button').onclick = $('settings-help').onclick = () => {
        updateHelp();
        navigate('help');
    };
    $('close-settings').onclick = returnToPriorRoute;
    $('close-help').onclick = returnToPriorRoute;
    $('growth-button').onclick = openGuidedGrowth;
    $('close-growth').onclick = closeToPlay;
    $('village-expand').onclick = () => {
        if (facilityMode !== 'manage') return;
        const level = Number($('village-expand').dataset.level);
        const plan = getVillageExpansion(state);
        if (plan?.ok && level === plan.level) issue({ type: 'expand-village', level });
        if (facilityMode === 'manage') updateVillageExpansion();
    };
    $('facility-mode-manage').onclick = () => {
        if (facilityMode === 'manage') return;
        navigation.navigate({ screen: 'build', item: selectedBuilding, query: { stage: 'manage' } });
    };
    $('facility-manage-selection').onclick = () => {
        if (facilityMode !== 'manage') return;
        navigation.replace({ screen: 'build', item: selectedBuilding, query: { stage: 'manage' } });
    };
    function chooseCategory(item) {
        // Tab press goes straight to placement with its table visible.
        if (facilityMode === 'place' && item === selectedBuilding) return;
        if (facilityMode === 'place' || facilityMode === 'manage' || facilityMode === 'move')
            navigation.replace({ screen: 'build', item, query: 'stage=place' });
        else enterPlacement(item);
    }
    $('facility-mode-build').onclick = () => chooseCategory('barracks');
    $('facility-mode-utility').onclick = () => chooseCategory('socket');
    $('pattern-list').onclick = ({ target }) => {
        const item = target.closest('[data-pattern]');
        if (item) choosePattern(item);
    };
    $('pattern-list').onkeydown = (event) => {
        if (!['Enter', ' '].includes(event.key)) return;
        if (!event.target.closest?.('[data-pattern]')) return;
        event.preventDefault();
        event.stopPropagation();
        choosePattern(event.target.closest('[data-pattern]'));
    };
    $('move-facility').onclick = () => {
        if (facilityMode !== 'manage' || inspectedBuildingId == null) return;
        navigation.navigate({ screen: 'build', item: selectedBuilding,
            query: { stage: 'move', building: String(inspectedBuildingId) } });
    };
    $('demolish-building').onclick = () => {
        if (facilityMode !== 'manage' || inspectedBuildingId === null || modalOpen) return;
        const buildingId = inspectedBuildingId;
        if (!getDemolitionPreview(state, buildingId).ok) return;
        issue({ type: 'demolish', buildingId });
    };
    $('combat-info').onclick = () => toggleResourceDetails('combat');
    $('parts-info').onclick = () => toggleResourceDetails('parts');
    $('energy-info').onclick = () => toggleResourceDetails('energy');
    $('close-resource').onclick = closeResourceDetails;
    $('locate-resource').onclick = locateResource;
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
    $('minimap-toggle').onclick = () => {
        const opening = !document.body.classList.contains('map-open');
        setMapOpen(opening);
        renderGuide();
        if (opening) $('map-close').focus({ preventScroll: true });
    };
    $('map-stronghold').onclick = previewStronghold;
    $('last-victory').onclick = () => {
        const { lastVictory } = exploration(state);
        if (!lastVictory) return;
        const layout = $('victory-layout');
        layout.hidden = !layout.hidden;
        if (!layout.hidden) {
            renderLayout(layout, lastVictory);
            layout.scrollIntoView({ block: 'nearest' });
        }
        setAttribute($('last-victory'), 'aria-expanded', !layout.hidden);
    };
    $('battle-focus').onclick = () => {
        const target = battleTarget(state);
        if (target) {
            watchBattle(target);
            updateBattleView();
        }
    };
    $('map-advance').onclick = advanceOnGate;
    $('contact-list').onclick = activateMapContact;
    $('board-news').ontoggle = () => {
        if (!$('board-news').open) $('board-news').lastElementChild.scrollTop = 0;
    };
    $('contact-more').onclick = () => {
        minimap.radar.showAll = !minimap.radar.showAll;
        updateContactList(minimap.radar);
    };
    $('map-home').onclick = () => focusVillage();
    $('map-portal-list').onclick = (event) => {
        const preview = event.target.closest('[data-portal-preview]');
        const go = event.target.closest('[data-portal-go]');
        if (preview) previewMapPortal(Number(preview.dataset.portalPreview));
        else if (go && !go.disabled) travelToPortal(Number(go.dataset.portalGo));
    };
    $('map-close').onclick = closeMapToField;
    $('guide-action').onclick = () => guideFocus?.();
    $('guide-skip').onclick = () => {
        if (inspectedSite) {
            focusVillage();
            renderGuide();
            return;
        }
        settings.guideOff = true;
        renderGuide();
        if (!$('guide-action').hidden) $('guide-action').focus({ preventScroll: true });
        toast(tr('안내를 껐어요. 설정에서 다시 켤 수 있어요.', 'Guide off. Turn it back on in Settings.'));
    };
    $('guide-toggle').onchange = ({ target }) => {
        settings.guideOff = !target.checked;
        renderGuide();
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
        else if (!selectMapContact(event)) panMap(event);
    };
    mapElement.onpointerdown = (event) => {
        if (!usesBoardMinimap() || event.button !== 0 || event.target.closest('[data-portal-to], [data-map-stronghold], [data-field-ic]')) return;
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
                translate();
            }),
    );
    $('save-button').onclick = () => {
        if (!$('save-button').disabled) pendingSave = saveGame();
    };
    $('performance-copy').onclick = copyPerformanceReport;
    $('menu-button').onclick = () => {
        if (community) return void leaveCommunity();
        paused = false;
        modalOpen = false;
        $('result-overlay').hidden = true;
        navigate('main');
    };
    $('result-menu').onclick = () => {
        if (community) return void leaveCommunity();
        modalOpen = false;
        $('result-overlay').hidden = true;
        navigate('main');
    };
    $('confirm-no').onclick = () => finishConfirm(false);
    $('confirm-yes').onclick = () => finishConfirm(true);
    $('export-button').onclick = async () => {
        const source = campaign || savedCampaign;
        if (!source) {
            toast(tr('아직 저장할 원정이 없어요.', 'There is no expedition to export.'), true);
            return;
        }
        const data = {
            game: 'pin-village',
            version: 1,
            ...await campaignSaveRecord(),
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
            // Six populated boards can exceed 5 MB even without expansions.
            if (file.size > 64 * 1024 * 1024)
                throw new Error(tr('기록 파일이 너무 큽니다.', 'Save file is too large.'));
            const data = JSON.parse(await file.text());
            if (data.game !== 'pin-village' || data.version !== 1)
                throw new Error(tr('핀모리 기록 파일이 아닙니다.', 'This is not a Pinmori save.'));
            if (isOutdatedCampaignSave(data.campaign))
                throw new Error(outdatedCampaignMessage());
            restoreGame(data.campaign);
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
            launchCampaign(data.campaign, data.firstExpeditionGuideComplete);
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
        if (state?.expeditionDisplay) throw Error('Window loop may not advance active expedition');
        const started = performance.now();
        const previousTick = state?.tick;
        if (state?.mode === 'showcase' && preview) preview.scenario.step();
        else if (state) {
            const base = state.base;
            const airborne = Boolean(base.jump);
            const lastRecovery = base.jumpReadyMs ?? 0;
            stepGame(state, pending.splice(0), CONFIG.timing.simulationStepMs,
                state.openWorld ? simulationProfile : null);
            if (airborne && !base.jump && state.base === base && (base.jumpReadyMs ?? 0) > lastRecovery &&
                guideState === state) guide.jumped = true;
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
    const defeatCollapse = updateDefeatCinematic(frameTimeMs);
    const frameDeltaMs = lastFrame
        ? Math.min(CONFIG.timing.maxRenderDeltaMs, Math.max(0, frameTimeMs - lastFrame))
        : CONFIG.timing.renderFrameMs;
    lastFrame = frameTimeMs;
    let started = performance.now();
    const previousStats = renderer.stats;
    const presented = renderer.draw(state, {
        jumpHeldMs: fieldJump.previewMs(frameTimeMs),
        selectedCommand,
        firstScan: state === campaign && activeScreen === 'play' && !settings.reducedMotion &&
            minimap.firstScan?.startedMs != null && state.exploration?.reading?.boardId === minimap.firstScan.boardId
            ? minimap.firstScan : null,
        buildType: facilityMode === 'move' ? state.buildings.find(b => b.id === inspectedBuildingId)?.type
            : placingFacility() || selectedBuildCell ? selectedBuilding : null,
        buildStroke: buildStroke?.dragged ? buildStroke.accepted : null,
        recipePath: selectedRecipe?.plan?.path,
        radarSquare: activeRadarPlacement()?.square,
        movingBuildingId: facilityMode === 'move' ? inspectedBuildingId : null,
        inspectedBuildingId: facilityMode === 'manage' ? inspectedBuildingId : null,
        hoverWorld: facilityMode === 'manage' ? null : selectedBuildCell || hoveredCell || hoverWorld,
        frameTimeMs: frameDeltaMs,
        frameNowMs: frameTimeMs,
        multiplayerConnection:multiplayer,
        hidden:document.hidden,
        paused: scenePaused(),
        speed,
        planning: facilityPlanning(),
        growthOpen: activeScreen === 'build',
        resourceFocus,
        defeatCollapse,
        follow: !defeatCollapse && follow && activeScreen !== 'main' && !(raidView && activeScreen === 'play'),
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
function syncLocalExpeditionControl() {
    if (!campaignClient) return;
    const playing = state?.mode === 'campaign' && state.expeditionDisplay && !modalOpen && !soloOverlayOpen() && activeScreen !== 'main' && !multiplayer;
    const key = [playing, paused, speed].join(':');
    if (sentLocalControl === key) return;
    sentLocalControl = key;
    campaignClient.setLocalControl({ playing, paused, speed });
}
// Only read and present here. The chosen GameKit adapter owns multiplayer ticks.
function readExpeditionFrame(frameTimeMs) {
    const before = state;
    const beforeTick = state?.tick;
    const client = multiplayer ?? startingCampaign ?? (activeScreen !== 'main' ? campaignClient : null);
    client?.read((model, packet, connection) => {
        if (before === model && packet.mode !== 'reset') frameMetrics.count('ticks', model.tick - beforeTick);
        state = model;
        if (model.mode === 'campaign') campaign = model;
        if (resultShown && state.status === 'playing') {
            $('result-overlay').hidden = true;
            modalOpen = false;
            resultShown = false;
            focusVillage();
        }
        const captureStarted = performance.now();
        renderer.captureExpedition(state, packet, frameTimeMs, connection);
        frameMetrics.stage('capture', performance.now() - captureStarted);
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
            readExpeditionFrame(timestamp);
            syncLocalExpeditionControl();
            collectInput();
            frameMetrics.stage('input', performance.now() - started);
            syncMultiplayerReturnOverlay();
            updateMultiplayerBadge(performance.now());
        },
        getInput: () => ({}),
        canAdvance: () => Boolean(state) && !state.expeditionDisplay && !multiplayer?.observing && !scenePaused(),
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

let community, party, pendingSave;

async function leaveCommunity() {
    if (campaignClient && !(await confirmAction(
        tr('대기방으로 돌아갈까요?', 'Return to the hall?'),
        tr('저장하지 않은 진행은 사라집니다. 계속하려면 설정에서 먼저 저장하세요.',
            'Unsaved progress will be lost. Save in Settings first to resume later.'),
    ))) return;
    await community.requestReturn();
}

async function enterCommunity() {
    if (community.signal.aborted) return;
    if (community.action === 'expedition') return joinMultiplayerUI();
    if (community.action === 'continue' && !savedCampaign) {
        community.fail(outdatedSave ? outdatedCampaignMessage() :
            tr('이어 할 저장 기록이 없어요. 새 원정 장판으로 시작하세요.',
                'No expedition saved. Use the New expedition pad.'));
        return;
    }
    if (community.action === 'new' && (savedCampaign || outdatedSave)) {
        community.ready();
        if (!(await confirmAction(
            tr('새 원정을 시작할까요?', 'Start a new expedition?'),
            tr('설정에서 직접 저장하기 전까지 기존 기록은 유지됩니다.',
                'Your existing record is kept until you manually save in Settings.'),
        ))) return community.requestReturn();
    }
    launchCampaign(community.action === 'continue' ? savedCampaign : null,
        community.action === 'continue' && storage.data?.firstExpeditionGuideComplete);
}

function frameShowcase() {
    // Both armies should be visible together even in the narrow hall panel.
    // The hall prepares the demo while its panel is hidden, so this can run
    // at 0×0: keep the current zoom then and let the resize handler reframe
    // once the panel is revealed with a real size.
    if (innerWidth > 0 && innerHeight > 0)
        renderer.camera.zoom = Math.min(0.82, innerWidth / 800, innerHeight / 500);
    renderer.focus(875, 750, true);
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
    if (showcaseDemo) {
        // Reuse the title's looping battle. The parent panel owns its controls.
        $('home').hidden = true;
        $('brandbar').hidden = true;
        document.body.inert = true;
        frameShowcase();
    } else bindButtons();
    if (outdatedSave) syncSaveNotice();
    window.addEventListener('resize', () => {
        renderer.resize();
        if (showcaseDemo) frameShowcase();
        scheduleVillageFrame();
    });
    const panelObserver = new ResizeObserver(scheduleVillageFrame);
    panelObserver.observe($('growth-panel'));
    panelObserver.observe(document.querySelector('.resourcebar'));
    observeMinimap();
    window.addEventListener('blur', releaseWorldInput);
    window.addEventListener('pagehide', ({ persisted }) => {
        resetRadarForecast();
        if (!persisted) { multiplayerAvailability?.close(); multiplayer?.close(); campaignClient?.close(); startingCampaign?.close(); void audio.dispose(); }
    });
    $('multiplayer-return').addEventListener('cancel', (event) => event.preventDefault());
    document.addEventListener('visibilitychange', () => {
        multiplayer?.setHidden(document.hidden);
        campaignClient?.setHidden(document.hidden);
        startingCampaign?.setHidden(document.hidden);
        pinmoriMultiplayer.resetDiagnostics();
        syncMultiplayerEntry();
        if (!document.hidden && multiplayerMode()) renderer?.invalidatePresentation();
        frameMetrics.skipInterval();
        releaseWorldInput();
        loop?.resetTiming();
    });
    loop = createGameLoop();
    if (!showcaseDemo) navigation.subscribe(setRoute);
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
        if (showcaseDemo) {
            // The hall panel keeps this demo document alive while closed;
            // stopping the loop halts simulation and rendering together.
            // start() resets loop timing, so resume has no dt jump. Binding
            // before start() also covers a host that is already paused.
            bindShowcasePause({
                pause: () => {
                    showcasePaused = true;
                    loop.stop();
                },
                resume: () => {
                    if (!showcasePaused) return;
                    showcasePaused = false;
                    lastFrame = 0;
                    frameMetrics.skipInterval();
                    loop.start();
                },
            });
        }
        if (!showcasePaused) loop.start();
        // Lightweight ready flag for the showcase host (src/entry.js); the
        // host polls this instead of building the full diagnostics object.
        if (showcaseDemo) document.documentElement.dataset.showcaseReady = '1';
        if (!showcaseDemo) {
            configureMultiplayerEntry();
            syncMultiplayerEntry();
        }
        if (community) await enterCommunity();
    }
    // Read-only diagnostics; gameplay remains controlled through the actual UI/command path.
    window.__pinVillage = {
        snapshot: () => state?.expeditionDisplay ? (multiplayerMode() ? {mode:'multiplayer',tick:state.tick,players:state.multiplayer.players.length} : campaignClient.snapshot()) : state ? snapshotGame(state) : null,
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
            multiplayerSimulationAdapter: multiplayer?.mode ?? null,
            expeditionSimulationAdapter: state?.expeditionDisplay ? activeExpeditionClient()?.mode ?? null : null,
            presentationBuffer: renderer?.presentation.pacing ?? null,
            headroomFeedback: renderer?.presentation.headroomFeedback ?? null,
            facilities: state.buildings.map(b => b.type),
            freeBuildCell: placingFacility() ? freeCellPoint(selectedBuilding) : null,
            tick: state.tick,
            saveBlocked: Boolean(saveIssue),
            showcasePaused,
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
    !showcaseDemo &&
    window.isSecureContext &&
    /^https?:$/.test(location.protocol) &&
    document.querySelector('link[rel="manifest"]')
) {
    void import('@game/pwa')
        .then(({ setupPwa }) => setupPwa({
            tr, notice: toast, warmExpeditionAssets,
            safeToReload: () => activeScreen === 'main' && !joinPending && !multiplayer && !modalOpen && !campaign && !startingCampaign && navigator.onLine,
        }))
        .catch((error) => console.warn('[Pinmori PWA]', error));
}
export async function startPinmori(connection) {
    community = connection;
    community?.onDeactivate(async () => {
        await pendingSave;
        party?.close();
        closeMultiplayer();
        startingCampaign?.close();
        campaignClient?.close();
        multiplayerAvailability?.close();
        loop?.stop();
        storage.dispose();
        await audio.dispose();
    });
    await boot().catch(fail);
}
