import { GuideActions } from './guide-actions.js';
import { GuideLessonContent } from './guide-lesson-content.js';
import { FieldSightPanel } from './field-sight-panel.js';
import { GuidePanelView } from './guide-panel-view.js';
import { DeckPlacementInput } from './deck-placement-input.js';
import { FacilityPlanningPanel } from './facility-planning-panel.js';
import { CampaignSavePanel } from './campaign-save-panel.js';
import { GuideTargeting } from './guide-targeting.js';
import { VillageHud } from './village-hud.js';
import { ExpeditionObjectiveView } from './expedition-objective-view.js';
import { FieldInputController } from './field-input-controller.js';
import { MinimapPanel } from './minimap-panel.js';
import { DiagnosticStateView } from './diagnostic-state-view.js';
import { CampaignRecordTransfer } from './campaign-record-transfer.js';
import { FieldEventPresentation } from './field-event-presentation.js';
import { ToastTray, BootFailureView } from './player-notices.js';
import { GamePerformanceReport } from './game-performance-report.js';
import { playerEvents } from './player-events.js';
import { LocalizedGameCopy } from './localized-game-copy.js';
import { ApplicationScenes, WindowActivation } from './application-scenes.js';
import { MusicBedSession } from './music-bed-session.js';
import { FacilityCatalogView } from './facility-catalog-view.js';
import { FieldObjectives } from './field-objectives.js';
import { PlayerSettings } from './player-settings.js';
import { WorldLabelView, HudPulseView } from './world-label-view.js';
import { MinimapView } from './minimap-view.js';
import { PreviewCommands, PreviewSession } from './preview-session.js';
import { FacilityPlanningSession } from './facility-interaction.js';
import { FieldPointers } from './field-pointers.js';
import { GameFrameWindow, ConfirmationChoice, PresentationFrames, FieldCameraSession } from './client-lifecycle.js';
import { BattleView } from './battle-view.js';
import { ResourcePanel } from './resource-panel.js';
import { SoloClientSession } from './solo-client-session.js';
import { MultiplayerJoinSession } from './multiplayer-join-session.js';
import { ScreenSession } from './screen-session.js';
import { GameLocaleView } from './game-locale-view.js';
import { DomValue, GameIcons } from './game-dom.js';
import { ChallengePanel } from './challenge-ui.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { GIANTS } from './giants.js';
import { DebugPanel } from './debug-panel.js';
import { ChallengeProfile } from './challenge-profile.js';
import { RectPicker } from './rect-picker.js';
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
    getRectPreview,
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
    battleReports,
    getCombatAlert,
    snapshotGame,
    restoreGame,
    OUTDATED_SAVE,
    isOutdatedCampaignSave,
    getWorldMap,
    getCampaignBoard,
    getWorldPortals,
    getPortalTravel,
} from '@game/sim';
import { OPEN_WORLD, EcologyGrid } from '@game/world-ecology';
import { CombatHud } from './combat-hud.js';
import { CampaignBoards, CampaignNeighborhood } from '@game/board-runtime';
import { SalvageSite } from '@game/salvage';
import { ExpeditionMetrics } from './expedition-metrics.js';
import { ExpeditionClient } from './expedition-client.js';
import { openParty } from './community/community.generated.js';
import { bindShowcasePause } from './community/bridge.js';
import { MULTIPLAYER_PROTOCOL, EXPEDITION_MANAGEMENT_COMMANDS } from './multiplayer-protocol.js';
import { pinmoriMultiplayer } from './multiplayer-controller.js';
import { createMultiplayerAvailability, createHttpMultiplayerProbe, createGuestProfile } from '@gamekit/transport';
import { VillageFrame } from '@game/village-footprint';
import { IC_COLLAPSE, PORTAL, WORLD_ROSTERS } from '@game/content';
import { GameRenderer } from '@game/renderer';
import { MinimapSpace } from '@game/minimap-projection';
import { menuPictures } from '@game/art';
import { rulesOf } from './mode-rules.js';
import { ExplorationContacts } from './exploration.js';
import { ExpeditionGoal } from './expedition-goal.js';
import { RadarForecastController } from './radar-forecast.js';
import { BATTLE_HORIZON_MS } from './battle-forecast.js';
import { SETTLEMENT_STYLES } from './settlement-profile.js';
import { VillageIdentity } from './village-identity.js';
import { VillageNewsText, VillageIntelligence } from './village-news.js';
import { GUIDE_STEPS } from '@game/guide';
import { FieldCommandSelection, FieldGuideSession } from './field-guide-session.js';

import { createLoop } from '@gamekit/simloop';
import { ActionState, createDOMInput } from '@gamekit/input';
import { indexedDbAdapter, memoryAdapter } from '@gamekit/save';
import { CampaignSlot } from './campaign-slot.js';
import { AudioPlayer } from '@gamekit/audio';
import { ExpeditionCueTrack } from './expedition-cues.js';
import { createNavigation } from '@gamekit/navigation';
import { createScenario } from '@gamekit/scenario';
import { FrameMetrics, copyDiagnostic, installDebugHost } from '@gamekit/debug-tools';
import { PINMORI_GAMEKIT } from './gamekit-release.js';

const facilityPlanningPanel = new FacilityPlanningPanel({
    get element() { return $; },
    get appScenes() { return appScenes; },
    get buildConstructionUI() { return buildConstructionUI; },
    get challengeUI() { return challengeUI; },
    get clearRectangle() { return clearRectangle; },
    get descFor() { return descFor; },
    get facilityCatalog() { return facilityCatalog; },
    get facilityEffect() { return facilityEffect; },
    get fieldGuide() { return fieldGuide; },
    get fieldPointers() { return fieldPointers; },
    get fillPictures() { return fillPictures; },
    get getVillageExpansion() { return getVillageExpansion; },
    get guideTargets() { return guideTargets; },
    get highlightPatterns() { return highlightPatterns; },
    get isBarracks() { return isBarracks; },
    get localized() { return localized; },
    get nameFor() { return nameFor; },
    get planning() { return planning; },
    get previewCell() { return previewCell; },
    get previewCommands() { return previewCommands; },
    get rectPicker() { return rectPicker; },
    get renderer() { return renderer; },
    get screenSession() { return screenSession; },
    get settings() { return settings; },
    get socketLabel() { return socketLabel; },
    get squadBenefit() { return squadBenefit; },
    get tabTypes() { return tabTypes; },
    get tr() { return tr; },
    get turretStatsText() { return turretStatsText; },
    get unitName() { return unitName; },
    get updatePatternList() { return updatePatternList; },
    get utilityStatus() { return utilityStatus; },
});
const updateVillageExpansion = facilityPlanningPanel.updateVillageExpansion.bind(facilityPlanningPanel);
const updateFacilityBrowser = facilityPlanningPanel.updateFacilityBrowser.bind(facilityPlanningPanel);
const updateFacilityMode = facilityPlanningPanel.updateFacilityMode.bind(facilityPlanningPanel);
const updateFacilityPlanning = facilityPlanningPanel.updateFacilityPlanning.bind(facilityPlanningPanel);
const buildCheckReason = facilityPlanningPanel.buildCheckReason.bind(facilityPlanningPanel);
const rectangleMessage = facilityPlanningPanel.rectangleMessage.bind(facilityPlanningPanel);
const showRectangle = facilityPlanningPanel.showRectangle.bind(facilityPlanningPanel);

const deckPlacement = new DeckPlacementInput({
    get element() { return $; },
    get acceptFieldTap() { return acceptFieldTap; },
    get appScenes() { return appScenes; },
    get battleView() { return battleView; },
    get blockOf() { return blockOf; },
    get buildCheckReason() { return buildCheckReason; },
    get challengeUI() { return challengeUI; },
    get facilityCatalog() { return facilityCatalog; },
    get fieldCamera() { return fieldCamera; },
    get fieldGuide() { return fieldGuide; },
    get fieldPointers() { return fieldPointers; },
    get issue() { return issue; },
    get navigation() { return navigation; },
    get planning() { return planning; },
    get presentationFrames() { return presentationFrames; },
    get rectPicker() { return rectPicker; },
    get renderer() { return renderer; },
    get resourcePanel() { return resourcePanel; },
    get screenSession() { return screenSession; },
    get tabTypes() { return tabTypes; },
    get toast() { return toast; },
    get tr() { return tr; },
});
const openConstructionCell = deckPlacement.openConstructionCell.bind(deckPlacement);
const enterPlacement = deckPlacement.enterPlacement.bind(deckPlacement);
const inspectBuilding = deckPlacement.inspectBuilding.bind(deckPlacement);
const previewCell = deckPlacement.previewCell.bind(deckPlacement);
const scheduleVillageFrame = deckPlacement.scheduleVillageFrame.bind(deckPlacement);
const focusVillage = deckPlacement.focusVillage.bind(deckPlacement);
const manageOnVillage = deckPlacement.manageOnVillage.bind(deckPlacement);
const placeOnVillage = deckPlacement.placeOnVillage.bind(deckPlacement);
const clearRectangle = deckPlacement.clearRectangle.bind(deckPlacement);
const sampleRectangle = deckPlacement.sampleRectangle.bind(deckPlacement);
const confirmRectangle = deckPlacement.confirmRectangle.bind(deckPlacement);


const campaignSavePanel = new CampaignSavePanel({
    get campaignPending() { return !!soloSession.pending; },
    get element() { return $; },
    get appScenes() { return appScenes; },
    get campaignSaveRecord() { return campaignSaveRecord; },
    get confirmAction() { return confirmAction; },
    get frameMetrics() { return frameMetrics; },
    get frameWindow() { return frameWindow; },
    get settings() { return settings; },
    get slot() { return slot; },
    get syncContinueButton() { return syncContinueButton; },
    get toast() { return toast; },
    get tr() { return tr; },
});
const outdatedCampaignMessage = campaignSavePanel.outdatedCampaignMessage.bind(campaignSavePanel);
const syncSaveNotice = campaignSavePanel.syncSaveNotice.bind(campaignSavePanel);
const saveError = campaignSavePanel.saveError.bind(campaignSavePanel);
const askToRemoveOutdatedCampaign = campaignSavePanel.askToRemoveOutdatedCampaign.bind(campaignSavePanel);
const saveGame = campaignSavePanel.saveGame.bind(campaignSavePanel);


const fieldInput = new FieldInputController({
    get element() { return $; },
    get appScenes() { return appScenes; },
    get closeResourceDetails() { return closeResourceDetails; },
    get defeatCinematic() { return defeatCinematic; },
    get expeditionMode() { return expeditionMode; },
    get fieldCamera() { return fieldCamera; },
    get fieldCommands() { return fieldCommands; },
    get fieldPointers() { return fieldPointers; },
    get fieldRoutes() { return fieldRoutes; },
    focusGuideHunt: (...args) => guideActions.focusGuideHunt(...args),
    get hudPulses() { return hudPulses; },
    get issue() { return issue; },
    get minimapPanel() { return minimapPanel; },
    get multiplayerMode() { return multiplayerMode; },
    get multiplayerSession() { return multiplayerSession; },
    get openConstructionCell() { return openConstructionCell; },
    get renderer() { return renderer; },
    get resourcePanel() { return resourcePanel; },
    get scenePaused() { return scenePaused; },
    get screenSession() { return screenSession; },
    get session() { return session; },
    get toast() { return toast; },
    get tr() { return tr; },
});
const selectCommand = fieldInput.selectCommand.bind(fieldInput);
const updateCommandBar = fieldInput.updateCommandBar.bind(fieldInput);
const acceptFieldTap = fieldInput.acceptFieldTap.bind(fieldInput);
const pointCommand = fieldInput.pointCommand.bind(fieldInput);
const fieldJumpAllowed = fieldInput.fieldJumpAllowed.bind(fieldInput);

const objectiveView = new ExpeditionObjectiveView({
    get element() { return $; },
    get appScenes() { return appScenes; },
    get boardName() { return boardName; },
    get closeResourceDetails() { return closeResourceDetails; },
    get fieldCamera() { return fieldCamera; },
    get fieldGuide() { return fieldGuide; },
    get fieldObjectives() { return fieldObjectives; },
    get focusVillage() { return focusVillage; },
    get issue() { return issue; },
    get joinStatus() { return joinStatus; },
    get minimapPanel() { return minimapPanel; },
    get renderGuide() { return renderGuide; },
    get renderer() { return renderer; },
    get resourcePanel() { return resourcePanel; },
    get scenePaused() { return scenePaused; },
    get guideTargets() { return guideTargets; },
    get screenSession() { return screenSession; },
    get sees() { return sees; },
    get selectCommand() { return selectCommand; },
    get setMapOpen() { return setMapOpen; },
    get settings() { return settings; },
    get toast() { return toast; },
    get tr() { return tr; },
    get usesBoardMinimap() { return usesBoardMinimap; },
    get watchBattle() { return watchBattle; },
});
const sendScout = objectiveView.sendScout.bind(objectiveView);
const expeditionGoal = objectiveView.expeditionGoal.bind(objectiveView);
const trackExpeditionGoal = objectiveView.trackExpeditionGoal.bind(objectiveView);
const goalDirection = objectiveView.goalDirection.bind(objectiveView);
const movingToGoal = objectiveView.movingToGoal.bind(objectiveView);
const expeditionGoalContent = objectiveView.expeditionGoalContent.bind(objectiveView);
const locateResource = objectiveView.locateResource.bind(objectiveView);

const villageHud = new VillageHud({
    get element() { return $; },
    get appScenes() { return appScenes; },
    get battleView() { return battleView; },
    get boardName() { return boardName; },
    get challengeUI() { return challengeUI; },
    get combatHud() { return combatHud; },
    get defeatCinematic() { return defeatCinematic; },
    get diagnosticStateView() { return diagnosticStateView; },
    get diagnosticsEnabled() { return diagnosticsEnabled; },
    get encounterName() { return encounterName; },
    get expeditionMode() { return expeditionMode; },
    get fieldCamera() { return fieldCamera; },
    get fieldGuide() { return fieldGuide; },
    get issue() { return issue; },
    get minimapPanel() { return minimapPanel; },
    get planning() { return planning; },
    get renderer() { return renderer; },
    get resourcePanel() { return resourcePanel; },
    get scenePaused() { return scenePaused; },
    get screenSession() { return screenSession; },
    get sees() { return sees; },
    get settings() { return settings; },
    get showResult() { return showResult; },
    get tr() { return tr; },
    get updateDefeatCinematic() { return updateDefeatCinematic; },
    get updateFacilityBrowser() { return updateFacilityBrowser; },
    get updateFacilityPlanning() { return updateFacilityPlanning; },
    updateFieldSights: () => sightPanel.updateFieldSights(),
    get updateResourceUI() { return updateResourceUI; },
    get usesBoardMinimap() { return usesBoardMinimap; },
});
const watchBattle = villageHud.watchBattle.bind(villageHud);
const updateBattleView = villageHud.updateBattleView.bind(villageHud);
const updateHUD = villageHud.updateHUD.bind(villageHud);

const SDK_VERSION = PINMORI_GAMEKIT.pin;

// Pinmori entry module. Game-specific rules and art are loaded from source modules.
for (const element of document.querySelectorAll('[data-product-version]')) {
    element.textContent = 'v' + CONFIG.version;
}
for (const element of document.querySelectorAll('[data-version-note]')) {
    element.textContent = 'Pinmori ' + CONFIG.version + ' · BLOOM GameKit ' + SDK_VERSION;
}
const $ = (id) => document.getElementById(id);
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
    heroDescription: 'Drag a rectangle to build squads, facilities and machines.',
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
const combatHud = new CombatHud(document);
const radarForecasts = new RadarForecastController();
const gameLocale = new GameLocaleView(EN);
const settings = new PlayerSettings(matchMedia('(prefers-reduced-motion: reduce)').matches);
const localized = new LocalizedGameCopy(settings);
const unitName = localized.unitName.bind(localized);
const nameFor = localized.nameFor.bind(localized);
const descFor = localized.descFor.bind(localized);
const squadBenefit = localized.squadBenefit.bind(localized);
const slotLabel = localized.slotLabel.bind(localized);
const turretStatsText = localized.turretStatsText.bind(localized);
const eventEnglish = localized.eventEnglish.bind(localized);
const boardName = localized.boardName.bind(localized);
const gateReward = localized.gateReward.bind(localized);
const battleSource = localized.battleSource.bind(localized);
const tr = localized.tr.bind(localized);
const socketLabel = localized.socketLabel.bind(localized);
const blockLabel = localized.blockLabel.bind(localized);
const { isBarracks, blockOf, joinStatus } = LocalizedGameCopy;


function translate() {
    gameLocale.render(document, settings.language, Boolean(community), tr);
    $('lang-ko').classList.toggle('active', settings.language === 'ko');
    $('lang-en').classList.toggle('active', settings.language === 'en');
    syncSaveNotice();
    renderMultiplayerEntry();
    syncSettings();
    setMapOpen(document.body.classList.contains('map-open'));
    $('demo-badge').textContent = tr('전투 체험 · 저장 안 함', 'Battle demo · not saved');
    $('parts-info').setAttribute('aria-label', tr('부품 획득 경로 보기', 'Show parts sources'));
    $('energy-info').setAttribute('aria-label', tr('전류 수급 보기', 'Show power balance'));
    DomValue.setAttribute($('cmd-attack'), 'aria-label', tr('진격', EN.attack));
    DomValue.setAttribute(
        $('cmd-attack'),
        'title',
        tr('전투 유닛을 먼저 보냅니다 (1)', 'Send combat units ahead (1)'),
    );
    DomValue.setAttribute($('cmd-move'), 'aria-label', tr('마을 이동', 'Move village'));
    DomValue.setAttribute($('cmd-move'), 'title', tr('마을 직접 이동 (2)', 'Move village directly (2)'));
    DomValue.setAttribute($('cmd-recall'), 'aria-label', tr('집결', 'Rally'));
    DomValue.setAttribute($('sheet-recall'), 'aria-label', tr('집결', 'Rally'));
    DomValue.setAttribute($('sheet-recall'), 'title', tr('집결', 'Rally'));
    DomValue.setAttribute(
        $('cmd-recall'),
        'title',
        tr('유닛을 마을로 불러옵니다 (3)', 'Recall units to the village (3)'),
    );
    buildConstructionUI();
    DomValue.setAttribute($('growth-button'), 'aria-label', tr('건설', 'Build'));
    updateHelp();
    updateHUD();
    updatePause();
}
const notices = new ToastTray(document, $('toasts'), (callback, ms) => setTimeout(callback, ms));
const toast = notices.show.bind(notices);
const fatalView = new BootFailureView({
    log: error => console.error(error), element: $, tr,
    get community() { return community; }, get loop() { return loop; }, disposeAudio: () => audio.dispose(),
});
const fail = fatalView.show.bind(fatalView);
const query = new URLSearchParams(location.search);
const debugMode = query.get('debug') === '1';
const showcaseDemo = query.get('showcaseDemo') === '1';
const buildDebug = !showcaseDemo && window.top === window && query.get('debug') === 'build';
let debugPanel;
const windowActivation = new WindowActivation();
const memoryOnly = buildDebug || showcaseDemo || debugMode || query.get('save') === 'memory';
const diagnosticStateView = new DiagnosticStateView(document);
const diagnosticsEnabled = debugMode || query.get('diagnostics') === '1';
// Numeric, fixed-capacity SDK rings. Formatting and copying happen only on request.
const renderCounters = GamePerformanceReport.counters;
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
const frameWindow = new GameFrameWindow(frameMetrics, callback => requestAnimationFrame(callback));

const diagnosticsReport = new GamePerformanceReport(frameMetrics, frameWindow, () => ({
    state: appScenes.state, client: activeExpeditionClient(), renderer, screen: screenSession.screen,
    version: CONFIG.version, sdk: SDK_VERSION, paused: scenePaused(), speed: session.speed,
    viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
    connection: multiplayerSession.connection, lastNetwork: lobbyEntry.lastNetwork,
}));
const performanceReport = diagnosticsReport.snapshot.bind(diagnosticsReport);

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
let renderer, loop;
const appScenes = new ApplicationScenes();
const multiplayerSession = new MultiplayerJoinSession();
const soloSession = new SoloClientSession();
const activeExpeditionClient = () => multiplayerSession.connection ?? soloSession.active;
const multiplayerMode = appScenes.multiplayerMode.bind(appScenes);
const expeditionMode = appScenes.expeditionMode.bind(appScenes);
const usesBoardMinimap = appScenes.usesBoardMinimap.bind(appScenes);
const minimapBoardId = () => appScenes.minimapBoard(getCampaignBoard);
const displayedWorld = () => appScenes.displayedWorld(renderer);
function getSalvageApproach(current, node) {
    if (!current.expeditionDisplay) return getLocalSalvageApproach(current, node);
    const { id, x, y, parts, force } = node;
    return activeExpeditionClient()?.observe('salvage', { nodeId: id, point: { id, x, y, parts, force } });
}

const sees = point => appScenes.sees(point, (view, candidate) => CampaignNeighborhood.visible(view, candidate), getCampaignBoard);
const fieldCommands = new FieldCommandSelection();
const fieldGuide = new FieldGuideSession();
const screenSession = new ScreenSession();
const fieldCamera = new FieldCameraSession();
const defeatCinematic = new DefeatCinematic(IC_COLLAPSE.durationMs);
const systemReducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const resourcePanel = new ResourcePanel(document, $);
const presentationFrames = new PresentationFrames(callback => requestAnimationFrame(callback), id => cancelAnimationFrame(id));
const planning = new FacilityPlanningSession();
const fieldRoutes = ['play', 'showcase', 'build'];
const managementCommands = EXPEDITION_MANAGEMENT_COMMANDS;
const worldLabels = new WorldLabelView(document, () => $('world-labels'), {
    tr, strongholdLabel: (...args) => minimapPanel.strongholdLabel(...args), unitName, boardName: (id) => boardName(CONFIG.boards[id]), powerRate,
});
const hudPulses = new HudPulseView($, (selector) => visibleElement(selector),
    () => settings.reducedMotion, () => matchMedia('(prefers-reduced-motion: reduce)').matches);
const battleView = new BattleView(IC_COLLAPSE.durationMs, DMath.hypot);
const rectPicker = new RectPicker(confirmRectangle, clearRectangle);
window.addEventListener('blur', () => { if (planning.gesture.drag) clearRectangle(); });
window.addEventListener('resize', () => {
    if (planning.gesture.drag) clearRectangle();
    else if (planning.gesture.release && planning.gesture.footprint)
        rectPicker.position(renderer.buildRectBounds(appScenes.state, planning.gesture.footprint), planning.gesture.release);
});
document.addEventListener('pointerdown', event => {
    if (!rectPicker.panel.hidden && !rectPicker.panel.contains(event.target)) clearRectangle();
}, true);
const minimap = new MinimapView();
const minimapPanel = new MinimapPanel(minimap, radarForecasts, {
    element: $,
    get EN() { return EN; },
    boardName: (...args) => boardName(...args),
    get campaign() { return appScenes.campaign; },
    displayForce: (...args) => displayForce(...args),
    displayedWorld: (...args) => displayedWorld(...args),
    expeditionGoal: (...args) => expeditionGoal(...args),
    expeditionMode: (...args) => expeditionMode(...args),
    get fieldObjectives() { return fieldObjectives; },
    focusVillage: (...args) => focusVillage(...args),
    gateReward: (...args) => gateReward(...args),
    getSalvageApproach: (...args) => getSalvageApproach(...args),
    issue: (...args) => issue(...args),
    minimapBoardId: (...args) => minimapBoardId(...args),
    multiplayerMode: (...args) => multiplayerMode(...args),
    get renderer() { return renderer; },
    scenePaused: (...args) => scenePaused(...args),
    get screenSession() { return screenSession; },
    sees: (...args) => sees(...args),
    selectCommand: (...args) => selectCommand(...args),
    setMapOpen: (...args) => setMapOpen(...args),
    get settings() { return settings; },
    socketLabel: (...args) => socketLabel(...args),
    get state() { return appScenes.state; },
    toast: (...args) => toast(...args),
    tr: (...args) => tr(...args),
    trackExpeditionGoal: (...args) => trackExpeditionGoal(...args),
    unitName: (...args) => unitName(...args),
    usesBoardMinimap: (...args) => usesBoardMinimap(...args),
    watchBattle: (...args) => watchBattle(...args),
    manualCamera: () => fieldCamera.manual(),
    resumeCamera: () => fieldCamera.resume(),
    get following() { return fieldCamera.following; },
});

const HUD_INTERVAL_MS = CONFIG.timing.hudIntervalMs;
const SVG_NS = 'http://www.w3.org/2000/svg';
// Incompatible records are removed only after confirmation.
const previewCommands = new PreviewCommands(managementCommands);


const playerStore = memoryOnly
    ? memoryAdapter()
    : indexedDbAdapter({ database: 'pin-village-01', store: 'records' });
// The challenge ledger is independent of the manual campaign slot and
// its optimistic revision. Test scenes have no access to this ledger.
const soloProfile = buildDebug || debugMode || showcaseDemo ? null : new ChallengeProfile(playerStore, () => {
    toast(tr('도전 과제를 저장할 수 없어요. 기록을 파일로 내보내세요.',
        'Cannot store challenges. Export the expedition to keep them.'), true);
});
const slot = new CampaignSlot(playerStore, () => settings.snapshot());
const storage = slot.store;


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
const music = new MusicBedSession(audio, makeScore);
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
    music.sync({
        stopped: screenSession.screen === 'main' || !appScenes.state || appScenes.state.status !== 'playing' || screenSession.paused || screenSession.modalOpen,
        debug: debugMode, hidden: document.hidden, muted: settings.muted, volume: settings.musicVolume,
    });
}
// A debug URL describes a fresh campaign. A stale route may reference a
// facility that does not exist yet, including after reloading in management.
if (buildDebug && location.hash) history.replaceState(null, '', location.pathname + location.search);
const navigation = createNavigation({
    normalize: ({ screen, item, query }) => {
        if (!['main', 'play', 'showcase', 'build', 'settings', 'help'].includes(screen))
            return { screen: 'main' };
        if (screen === 'build') {
            query.delete('mode');
            if (!['barracks','socket'].includes(item)) item = 'barracks';
        }
        return { screen, item, query };
    },
});
screenSession.useNavigation(navigation, () => planning.type);
function scenePaused() {
    return screenSession.isPaused({
        online: multiplayerMode(), hidden: document.hidden, status: appScenes.state?.status, connection: multiplayerSession.connection,
    });
}
function releaseControls() {
    fieldPointers.clearHover();
    fieldJump.reset();
    device.releaseAll();
    actions.consume();
}
function releaseWorldInput() {
    previewCommands.releaseWorld();
    releaseControls();
}
function resetInput() {
    previewCommands.reset();
    releaseControls();
    loop?.resetTiming();
}
function setMapOpen(open) {
    if (open && fieldGuide.inspected) focusVillage();
    if (open) minimapPanel.resetPan();
    if (open) fieldJump.reset();
    document.body.classList.toggle('map-open', open);
    $('map-portal-controls').hidden = !open || !appScenes.state?.openWorld;
    if (!open) {
        radarForecasts.reset();
        $('board-news').open = false;
        $('gate-layout').hidden = true;
        $('victory-layout').hidden = true;
    } else if (rulesOf(appScenes.state).localRadar) {
        // The map replaces the preceding location/clear banner, not new command feedback.
        notices.clearMilestones();
    }
    if (minimap.source === appScenes.state) minimapPanel.updateMinimap();
    if (open && appScenes.state?.openWorld) minimapPanel.updateMapPortalControls();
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
function setRoute(route) {
    const old = screenSession.screen;
    if (community && route.screen === 'main' && old !== 'main') {
        void community.requestReturn();
        return;
    }
    clearRectangle();
    const wasPlanning = planning.active;
    screenSession.enterRoute(route, () => {
        if (appScenes.state && screenSession.screen === 'main') challengeUI.sync(appScenes.state, 'main', settings.language);
        if (screenSession.screen === 'main' && multiplayerSession.connection) closeMultiplayer();
        const stage = route.query.get('stage');
        planning.enterRoute(screenSession.screen, stage, route.item);
    });
    if (screenSession.screen === 'build') {
        if (old !== 'build') facilityCatalog.select(planning.type);
    }
    if (wasPlanning && !planning.active && planning.returnView && renderer && appScenes.state) {
        fieldCamera.resume();
        renderer.focusAtZoom(appScenes.state.base.x + (renderer.narrow ? 112 : 240), appScenes.state.base.y - 10, planning.returnView.zoom);
        planning.forgetFrame();
    }
    planning.clearInspection();
    document.body.classList.toggle('placement-mode', planning.active);
    closeResourceDetails();
    setMapOpen(false);
    const campaignRoute =
        screenSession.screen === 'play' || (old === 'main' && screenSession.screen === 'build');
    if (campaignRoute && !expeditionMode()) {
        resumeCampaign();
    } else if (screenSession.screen === 'showcase' && !appScenes.preview?.playable) {
        beginPreview(true, appScenes.previewSize);
    } else if (!appScenes.state || (screenSession.screen === 'main' && appScenes.preview?.playable !== false)) {
        beginPreview(false);
    }
    if ((planning.mode === 'manage' || planning.mode === 'move') && route.query.has('building')) {
        const id = Number(route.query.get('building'));
        planning.inspect(appScenes.state.buildings, id);
    }
    $('home').hidden = screenSession.screen !== 'main';
    syncMultiplayerEntry();
    $('hud').hidden = screenSession.screen === 'main';
    document.body.classList.toggle('board-map', usesBoardMinimap() && screenSession.screen === 'play');
    const growth = screenSession.screen === 'build';
    document.body.classList.toggle('growth-open', growth);
    $('growth-panel').hidden = !growth;
    $('growth-panel').dataset.screen = screenSession.screen;
    $('settings-overlay').hidden = screenSession.screen !== 'settings';
    $('help-overlay').hidden = screenSession.screen !== 'help';
    $('demo-badge').hidden = screenSession.screen === 'main' || appScenes.state?.mode !== 'showcase';
    $('demo-size').hidden = screenSession.screen === 'main' || appScenes.state?.mode !== 'showcase';
    $('multiplayer-hud').hidden = !multiplayerMode() || screenSession.screen === 'main';
    $('speed-button').hidden = multiplayerMode();
    $('pause-button').hidden = multiplayerMode();
    $('sheet-pause').hidden = multiplayerMode();
    $('expedition-settings').hidden = multiplayerMode() || buildDebug;

    $('facility-browser').hidden = planning.mode === 'move';
    $('village-expansion').hidden = planning.mode !== 'manage';
    $('block-patterns').hidden = planning.mode === 'manage' || planning.mode === 'move';
    $('facility-detail').hidden = planning.mode === 'manage' || planning.mode === 'move';
    $('build-placement').hidden = !planning.active;
    if (screenSession.screen === 'build') updateFacilityMode();
    if (screenSession.screen === 'settings') syncSettings();
    releaseControls();
    syncLocalExpeditionControl();
    updateHUD();
    updatePause();
    if (planning.active && !wasPlanning) {
        planning.rememberFrame(renderer.camera, fieldCamera.following);
        fieldCamera.resume();
    }
    if (growth) scheduleVillageFrame();
    if (old === 'build' && screenSession.screen === 'play') {
        renderGuide();
        guideActions.frameFirstHuntOnReturn();
    }
}
function beginPreview(playable = false, size = 100) {
    resetDefeatCinematic();
    battleView.clear();
    planning.resetView();
    appScenes.preparePreview(size);
    $('demo-size').textContent = `${size} × ${size}`;
    appScenes.disposePreview();
    screenSession.clearResult();
    screenSession.resume();
    session.setSpeed(1);
    fieldCommands.reset();
    fieldCamera.manual();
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
            appScenes.display(isolated);
            return {
                step: () => {
                    stepGame(isolated, previewCommands.drain());
                    handleEvents(isolated);
                },
                render: () => {},
                isComplete: () => isolated.status !== 'playing',
                dispose: () => {},
            };
        },
    });
    appScenes.installPreview(scenario, playable);
    scenario.play({ automatic: false });
    if (renderer) {
        renderer.focus(playable ? 950 : 650, 820, true);
        if (innerWidth < 760) renderer.focus(playable ? 940 : 670, 810, true);
    }
    resetInput();
    updateCommandBar();
    updateHUD();
}
const fieldObjectives = new FieldObjectives({ state: () => appScenes.state, sees, movingToGoal });
function beginCampaign(next, guideCompleted = false) {
    resetDefeatCinematic();
    fieldGuide.observe(next, guideCompleted);
    fieldObjectives.reset();
    notices.clear();
    battleView.clear();
    frameWindow.restart();
    appScenes.discardPreview();
    planning.resetView();
    appScenes.activateCampaign(next, current => renderer?.setWorld(current));
    syncContinueButton();
    screenSession.clearResult();
    screenSession.resume();
    session.setSpeed(1);
    fieldCommands.reset();
    fieldCamera.resume();
    renderer?.focus(appScenes.state.base.x + (innerWidth < 760 ? 110 : 200), appScenes.state.base.y - 10, true);
    resetInput();
    buildConstructionUI();
    updateCommandBar();
    updateHUD();
}
function launchCampaign(save, completed = false, scene = null) {
    if (soloSession.pending) {
        toast(tr('원정을 여는 중이에요. 잠시 후 다시 시도하세요.', 'An expedition is loading. Try again shortly.'), true);
        return false;
    }
    const next = new ExpeditionClient({
        save,
        soloProfile,
        initiallyHidden: document.hidden,
        onStatus() {},
        onLanded() {
            if (soloSession.active === next && fieldGuide.observes(appScenes.state)) fieldGuide.active.markJumped();
        },
        onEffects: handleEvents,
        onError(error) {
            soloSession.fail(next);
            console.error(error);
            toast(tr('원정을 열 수 없어요. 다시 시도하세요.', 'Could not load the expedition. Please try again.'), true);
            if (community) return community.fail(tr('원정을 열 수 없어요.', 'Could not load the expedition.'));
            if (!soloSession.active && screenSession.screen !== 'main') screenSession.navigate('main');
        },
        onWorld(client, cause) {
            const view = client.player;
            if (soloSession.promote(client)) {
                minimap.beginCampaign(Boolean(save));
                beginCampaign(view, completed);
                if (scene) {
                    screenSession.restorePause(scene.paused ?? true);
                    navigation.replace({ screen: 'play' });
                    if (scene.camera) {
                        renderer.focusAtZoom(scene.camera.x, scene.camera.y, scene.camera.zoom);
                        fieldCamera.restore(scene.follow);
                    }
                    if (scene.build) enterPlacement();
                    syncLocalExpeditionControl();
                    updatePause();
                } else if (screenSession.screen === 'main') screenSession.navigate('play');
                community?.ready();
            } else if (soloSession.active === client) {
                fieldGuide.inheritView(appScenes.state, view);
                appScenes.receiveCampaign(view);
                if (cause === 'rebuild') {
                    $('result-overlay').hidden = true;
                    screenSession.closeModal();
                    screenSession.clearResult();
                    screenSession.closeToPlay(appScenes.state?.mode);
                    focusVillage();
                }
            }
        },
    });
    return soloSession.launch(next);
}
async function startNew() {
    await audio.unlock();
    if (soloSession.pending) return;
    if (appScenes.campaign || slot.campaign) {
        const okay = await confirmAction(
            tr('새 원정을 시작할까요?', 'Start a new expedition?'),
            tr(
                '현재 원정이 새 원정으로 바뀝니다. 브라우저 기록은 설정에서 지금 저장을 누를 때 바뀝니다.',
                'This replaces your current expedition. Your browser save changes when you select Save now in Settings.',
            ),
        );
        if (!okay) return;
    }
    if (debugPanel) debugPanel.start();
    else launchCampaign(null);
}
function resumeCampaign() {
    if (buildDebug && !soloSession.active) return;
    if (soloSession.active?.player) beginCampaign(soloSession.active.player);
    else if (!soloSession.pending)
        launchCampaign(slot.campaign, storage.data?.firstExpeditionGuideComplete);
}
async function continueGame() {
    await audio.unlock();
    if (!appScenes.campaign && !slot.campaign) return startNew();
    if (soloSession.active?.player) {
        resumeCampaign();
        screenSession.navigate('play');
    } else if (!soloSession.pending) {
        launchCampaign(slot.campaign, storage.data?.firstExpeditionGuideComplete);
    }
}
function syncContinueButton() {
    const exists = Boolean(appScenes.campaign || slot.campaign);
    $('continue-button').hidden = !exists;
    $('start-button').className = exists ? 'secondary' : 'primary';
    $('multiplayer-button').className = exists ? 'secondary' : 'primary';
}
function issue(command) {
    if (
        !appScenes.state ||
        screenSession.screen === 'main' ||
        appScenes.state.status !== 'playing' ||
        screenSession.modalOpen ||
        document.hidden
    )
        return;
    if (['recall', 'move', 'portal', 'attack'].includes(command.type)) {
        battleView.clear();
        if (fieldGuide.inspected) {
            fieldGuide.leaveInspection();
            fieldCamera.resume();
        }
        fieldObjectives.issue(command);
    }
    if (fieldGuide.observes(appScenes.state) && !settings.guideOff && !scenePaused()) fieldGuide.active.noteHuntOrder(appScenes.state, command);
    if (appScenes.state.expeditionDisplay) {
        if (!multiplayerMode() || !scenePaused()) activeExpeditionClient()?.command(command);
        return;
    }
    if (screenSession.paused) {
        if (screenSession.paused && !managementCommands.has(command.type)) return;
        applyCommand(appScenes.state, command);
        handleEvents(appScenes.state);
        updateHUD();
    } else {
        previewCommands.submit(command);
    }
}
// Keep activity in the map log. A single field notice may surface between
// combat and management actions, with rival news first.
const worldCues = new ExpeditionCueTrack(audio, CONFIG.timing.simulationStepMs);


const fieldJump = new VillageJumpInput(
    (x, y) => {
        if (!fieldJumpAllowed(x, y)) return;
        const point = renderer.screenToWorld(x, y);
        issue({ type: 'village-jump-aim', ...point });
    },
    heldMs => {
        if (screenSession.screen !== 'play' || scenePaused()) return;
        fieldCamera.resume();
        issue({ type: 'village-jump', heldMs });
    },
    () => {
        previewCommands.cancelAim();
        if (appScenes.state?.base?.jumpAim && rulesOf(appScenes.state).villageJump) {
            if (appScenes.state.expeditionDisplay) activeExpeditionClient()?.command({ type: 'village-jump-cancel' });
            else applyCommand(appScenes.state, { type: 'village-jump-cancel' });
        }
    },
);
const actions = new ActionState();
const keySample = {};
const POINTER_DRAG_SLOP = 10;
const fieldPointers = new FieldPointers((x,y)=>DMath.hypot(x,y), POINTER_DRAG_SLOP);
const fieldEvents = new FieldEventPresentation({
    screen: screenSession, debugMode, audio, hudPulses, battleView, fieldCamera, fieldPointers,
    fieldObjectives, notices, planning, resourcePanel, presentationFrames, settings, navigation, element: $, tr,
    get renderer() { return renderer; }, get challengeUI() { return challengeUI; },
    mapOpen: () => document.body.classList.contains('map-open'),
    boardName: board => boardName(board), eventEnglish: event => eventEnglish(event),
    scheduleVillageFrame: () => scheduleVillageFrame(), inspectBuilding: building => inspectBuilding(building),
});
const handleEvents = fieldEvents.deliver.bind(fieldEvents);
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
        if (event.code === 'Space' && ['play', 'build', 'showcase'].includes(screenSession.screen) && !screenSession.modalOpen)
            return false;
        return Boolean(
            target?.closest?.('input,textarea,select,button,a,[contenteditable],[data-gamekit-ui]'),
        );
    },
    gestures: { tap: 'point', tapMs: 500, dragSlop: POINTER_DRAG_SLOP },
    onGesture: (event) => {
        if (fieldPointers.consumeSuppressed(event.pointerId)) return;
        if (planning.mode === 'place') return;
        if (planning.mode === 'move') placeOnVillage(event.x, event.y);
        else if (planning.mode === 'manage') manageOnVillage(event.x, event.y);
        else pointCommand(event.x, event.y, true);
    },
    onPointer: (event) => {
        const { type, pointerId, x, y } = event;
        if (type === 'down') {
            fieldPointers.begin(pointerId, x, y, event.originalEvent.button);
            audio.unlock();
            if (fieldPointers.size > 1) {
                fieldJump.reset();
                fieldPointers.markPinch();
                clearRectangle();
            } else if (planning.mode === 'place' && event.originalEvent.button === 0 &&
                !screenSession.modalOpen && document.elementFromPoint(x,y) === $('world')) {
                const first = renderer.screenToBuildCell(x,y,appScenes.state);
                if (first.inBounds) {
                    planning.gesture.begin(pointerId, first);
                    sampleRectangle(x,y);
                }
            } else if (event.originalEvent.button === 0 && fieldJumpAllowed(x, y))
                fieldJump.begin(pointerId, { x, y, timeStamp: event.originalEvent.timeStamp });
        }
        if (type === 'down' || type === 'move') {
            if (planning.mode === 'move' && renderer && appScenes.state) {
                const cell = renderer.screenToBuildCell(x, y, appScenes.state);
                fieldPointers.hover(cell.inBounds ? cell : null);
                if (cell.inBounds) previewCell(cell.col, cell.row);
                else fieldPointers.clearCell();
            } else if (type === 'move' && planning.mode !== 'manage') fieldPointers.hover(renderer?.screenToWorld(x, y));
        }
        if (type === 'move') {
            const old = fieldPointers.move(pointerId, x, y);
            if (!old) return;
            const {dx,dy} = old;
            if (!fieldRoutes.includes(screenSession.screen) || screenSession.modalOpen || defeatCinematic.active) return;
            if (planning.gesture.drag?.pointerId === pointerId) {
                sampleRectangle(x,y);
                return;
            }
            if (fieldPointers.size === 1 && fieldJump.move(pointerId, x, y, old.dragged)) return;
            // Construction keeps the village framing fixed; the build panel
            // has no village-view button to recover a panned camera.
            if (screenSession.screen === 'build') return;
            if (fieldPointers.size === 2) {
                fieldGuide.leaveInspection();
                fieldPointers.projectPinch(renderer);
                fieldCamera.manual();
            } else if (old.dragged) {
                fieldGuide.leaveInspection();
                renderer.pan(dx, dy);
                fieldCamera.manual();
            }
        }
        if (type === 'up' || type === 'cancel') {
            const old = fieldPointers.get(pointerId);
            if (planning.gesture.drag?.pointerId === pointerId) {
                fieldPointers.suppress(pointerId);
                if (type === 'up' && !screenSession.modalOpen && !document.hidden && planning.mode === 'place') {
                    sampleRectangle(x,y);
                    planning.gesture.finish(x, y);
                    if (planning.gesture.footprint?.valid) showRectangle();
                    else {
                        if (planning.gesture.footprint) toast(rectangleMessage(), true);
                        clearRectangle();
                    }
                } else clearRectangle();
            }
            if (old?.pinched) fieldPointers.suppress(pointerId);
            if (fieldJump.finish(pointerId, event.originalEvent, type !== 'up' || !fieldJumpAllowed(x, y)))
                fieldPointers.suppress(pointerId);
            if (type === 'up' && old?.button === 2 && !old.dragged && screenSession.screen !== 'build')
                pointCommand(x, y);
            fieldPointers.end(pointerId);
        }
    },
    onRelease: () => {
        if (planning.gesture.drag) clearRectangle();
        fieldJump.reset();
        fieldPointers.release();
    },
});
for (const type of ['keydown', 'keyup'])
    document.addEventListener(type, (event) => {
        if (event.code !== 'Space' || screenSession.modalOpen) return;
        if (!['play', 'build', 'showcase'].includes(screenSession.screen)) return;
        if (event.target?.closest?.('button,a,input,textarea,select,[contenteditable]'))
            event.preventDefault();
    }, true);
$('world').addEventListener(
    'wheel',
    (event) => {
        if (fieldRoutes.includes(screenSession.screen) && !screenSession.modalOpen && !defeatCinematic.active) {
            event.preventDefault();
            if (screenSession.screen === 'build') return;
            fieldGuide.leaveInspection();
            renderer.zoomBy(DMath.exp(-event.deltaY * 0.001), event.clientX, event.clientY);
            fieldCamera.manual();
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
            if (screenSession.modalOpen) {
                if (!$('confirm-overlay').hidden) $('confirm-no').click();
                else if (!$('multiplayer-lobby').hidden) $('multiplayer-close').click();

            } else if (resourcePanel.focus) {
                closeResourceDetails();
            } else if (document.body.classList.contains('map-open')) closeMapToField();
            else if (planning.mode === 'manage' && planning.id !== null)
                navigation.replace({ screen: 'build', item: planning.type, query: { stage: 'manage' } });
            else if (planning.gesture.footprint) clearRectangle();
            else if (planning.active) screenSession.closeToPlay(appScenes.state?.mode);
            else if (screenSession.screen === 'settings' || screenSession.screen === 'help') screenSession.returnToPriorRoute();
            else if (screenSession.screen === 'build') screenSession.closeToPlay(appScenes.state?.mode);
            else if (screenSession.screen !== 'main') togglePause();
        } else if (screenSession.screen !== 'main' && !screenSession.modalOpen) {
            if (['move', 'attack', 'recall'].includes(name) && !scenePaused()) selectCommand(name);
            if (name === 'focus') focusVillage();
            if (name === 'growth') openGuidedGrowth();
            if (name === 'build') screenSession.navigate('build');
            if (name === 'pause') togglePause();
        }
    }
    actions.consume();
    return {};
}
function togglePause() {
    if (!screenSession.togglePause({ online: multiplayerMode(), hidden: document.hidden, status: appScenes.state?.status }))
        return;
    releaseControls();
    loop?.resetTiming();
    if (screenSession.paused && !appScenes.state.expeditionDisplay) {
        // The showcase keeps its in-window clock; active expedition control is worker-owned.
        for (const command of previewCommands.drain())
            if (managementCommands.has(command.type)) applyCommand(appScenes.state, command);
        handleEvents(appScenes.state);
    }
    syncLocalExpeditionControl();
    updatePause();
    updateHUD();
}
function updatePause() {
    $('pause-indicator').hidden =
        !screenSession.paused || !['play', 'showcase'].includes(screenSession.screen) || screenSession.modalOpen;
    const label = screenSession.paused
        ? tr('원정 계속', 'Resume expedition')
        : tr('일시정지', 'Pause expedition');
    for (const id of ['pause-button', 'sheet-pause']) {
        GameIcons.set($(id), screenSession.paused ? 'play' : 'pause');
        $(id).title = label;
        $(id).setAttribute('aria-label', label);
    }
}


// Manual pan/zoom hands control back to the player. The focus button resumes
// tracking without issuing another order or changing the player's zoom.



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
        now,connection:multiplayerSession.connection,visible:multiplayerMode() && screenSession.screen !== 'main',
        hidden:document.hidden,locale:settings.language,
    });
}

function closeResourceDetails() { resourcePanel.close(); }
function toggleResourceDetails(kind) {
    if (resourcePanel.toggle(kind)) updateResourceUI(getView(appScenes.state));
}
function powerRate(rate) { return ResourcePanel.rate(rate, tr); }
const displayForce = ResourcePanel.displayForce;
function updateResourceUI(view) {
    const state = appScenes.state;
    const power = state.openWorld && rulesOf(state).localRadar ? ExplorationContacts.observe(state).power : null;
    resourcePanel.render(view, {
        state, power, paused: screenSession.paused, language: settings.language, tr, unitName, socketLabel,
        latestEncounter: () => battleReports.read(state)?.latest,
        renderEncounter: (element, recent) => combatHud.renderEncounter(element, recent, tr, encounterName, battleSource, (...args) => minimapPanel.villageRecord(...args)),
        refresh: () => updateResourceUI(getView(appScenes.state)),
        linked: () => hasFacility(state, 'magnet'),
        workerCapacity: CONFIG.buildings.core.workers.capacity,
    });
}


// ---- 첫 원정 안내: 단계 판단은 guide.js, 여기서는 문구와 가리킬 곳을 고른다.
async function campaignSaveRecord() {
    const save = appScenes.campaign ? await soloSession.active.snapshot() : structuredClone(slot.campaign);
    return {
        campaign: soloProfile ? await soloProfile.includeIn(save) : save,
        firstExpeditionGuideComplete: appScenes.campaign
            ? fieldGuide.completed(appScenes.campaign)
            : storage.data?.firstExpeditionGuideComplete === true,
    };
}

function openGuidedGrowth() {
    enterPlacement(fieldGuide.growthFacility);
}

const guideTargets = new GuideTargeting({
    state: () => appScenes.state, renderer: () => renderer, displayed: displayedWorld,
    planning, guide: fieldGuide, guideOff: () => settings.guideOff,
    usesBoardMinimap, screenWidth: () => innerWidth, screenHeight: () => innerHeight,
    onWorld: (x, y) => document.elementFromPoint(x, y) === $('world'),
    sees, tabTypes: (w, h) => tabTypes(w, h), getSalvageApproach,
});
const visibleElement = (selector) => {
    const el = document.querySelector(selector);
    return el?.checkVisibility({ visibilityProperty: true }) ? el : null;
};
const guideActions = new GuideActions({
    fieldGuide, screenSession, appScenes, document, scenePaused, settings, guideTargets, fieldCommands,
    setMapOpen: open => setMapOpen(open), fieldCamera, $, get innerWidth() { return innerWidth; },
    get innerHeight() { return innerHeight; }, get renderer() { return renderer; }, renderGuide,
    toast: (...args) => toast(...args), tr, selectCommand, fieldObjectives, movingToGoal: goal => movingToGoal(goal),
    sendScout: (...args) => sendScout(...args), issue, sees,
});
const guideLesson = new GuideLessonContent({
    appScenes, tr, screenSession, fieldGuide, guideTargets, fieldCommands, document, $, socketLabel, unitName,
    planning, get facilityCatalog() { return facilityCatalog; }, goalDirection: (...args) => goalDirection(...args),
    guideActions, fieldObjectives, movingToGoal: goal => movingToGoal(goal), isBarracks, blockLabel, displayedWorld,
    presentationFrames, get renderer() { return renderer; }, get navigation() { return navigation; }, EN,
});
const sightPanel = new FieldSightPanel({
    tr, settings, joinStatus, displayedWorld, scenePaused, screenSession, appScenes, sees, fieldGuide,
    battleView, fieldCamera, get renderer() { return renderer; }, $, renderGuide,
    focusVillage: (...args) => focusVillage(...args), moveToDeposit: point => minimapPanel.moveToDeposit(point),
    fieldCommands, updateCommandBar, issue, resourcePanel, defeatCinematic, document,
    get innerWidth() { return innerWidth; }, get innerHeight() { return innerHeight; },
});

const guidePanel = new GuidePanelView({
    guide:fieldGuide, element:$, body:document.body, tr, attackLabel:EN.attack,
    focusGuideHunt:guideActions.focusGuideHunt.bind(guideActions),focusGuideParts:guideActions.focusGuideParts.bind(guideActions),focusVillage,visibleElement,
    selectCommand,sightContent:sightPanel.sightContent.bind(sightPanel),guideContent:guideLesson.guideContent.bind(guideLesson),expeditionGoalContent,battleReport:state=>battleReports.read(state),
});
function renderGuide(){
    guidePanel.render({state:appScenes.state,campaign:appScenes.campaign,screen:screenSession.screen,modalOpen:screenSession.modalOpen,resourceFocus:resourcePanel.focus,guideOff:settings.guideOff});
}

// Portal buttons are a view of the existing command and actual travel state, not a second routing system.
// 병사·건물 그림은 한 번 만들어 두고, 화면을 다시 그릴 때마다 같은 것을 붙인다.
const facilityCatalog = new FacilityCatalogView(menuPictures, document);
const fillPictures = () => facilityCatalog.populate();


function facilityEffect(type) { return localized.facilityEffect(type, rulesOf(appScenes.state).localRadar); }

function utilityStatus(building) { return localized.utilityStatus(building, appScenes.state, screenSession.paused, minimapBoardId); }

const challengeUI = new ChallengePanel({
    tr, fillPictures,
    category: () => screenSession.screen === 'build' ? facilityCatalog.tab : 'all',
    describe(type) {
        const def = CONFIG.buildings[type];
        return {
            label: def.squad ? unitName(def.squad.type) : socketLabel(type),
            art: def.squad ? 'units:' + def.squad.type : 'buildings:' + type,
            tab: FacilityCatalogView.category(type),
        };
    },
    hold() {
        clearRectangle();
        if (multiplayerMode() || screenSession.paused || screenSession.modalOpen) return;
        togglePause();
        return () => { if (screenSession.paused) togglePause(); };
    },
});


const highlightPatterns = facilityCatalog.highlightPatterns.bind(facilityCatalog);
const tabTypes = facilityCatalog.tabTypes.bind(facilityCatalog);
function updatePatternList() {
    facilityCatalog.renderPatterns(appScenes.state, { tr, unitName, socketLabel, facilityEffect, slotLabel, challengeUI });
}
function buildConstructionUI() {
    facilityCatalog.localize(settings.language);
}

function getVillageExpansion(current) {
    return current.expeditionDisplay ? activeExpeditionClient()?.observe('expand') : getLocalVillageExpansion(current);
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
            [tr('사각형 건설', 'Build'), tr('빈칸에서 드래그하고 놓은 뒤 원하는 시설을 고르세요. 한 칸은 누르기만 해도 돼요.', 'Drag a rectangle and choose a facility. Tap for one cell.')],
            [tr('기계', 'Machines'), tr('기계 한 칸은 일반 2×2예요. 전면·후면·외곽에 하나씩 설치할 수 있어요.', 'Each machine tile covers 2×2 cells. Fit one per mount.')],
        ]],
        ['flag', tr('탐험', 'Exploration'), [
            [tr('레이더', 'Radar'), tr('2×2를 그려 레이더를 고르면 지도에 주변 마을·광맥·포털이 나타나요.', 'Choose Radar in a 2×2 area. It reveals nearby villages, deposits and portals on the map.')],
            [tr('부품', 'Parts'), tr('광맥은 일꾼이 캐요. 전자석은 주변 전리품을 끌어와요.', 'Workers mine deposits. A magnet draws in nearby loot.')],
            [tr('재건', 'Rebuild'), tr('코어가 파괴돼도 시설과 탐험 기록은 남아요.', 'Your facilities and exploration progress survive the loss of your core.')],
        ]],
    ];
    $('help-content').innerHTML = groups.map(([glyph, title, rows]) =>
        `<details class="help-section" name="pinmori-help"><summary>${GameIcons.svg(glyph)} ${title}</summary><dl>${rows.map(([action, hint]) => `<dt>${action}</dt><dd>${hint}</dd>`).join('')}</dl></details>`
    ).join('');
}
function syncSettings() {
    $('volume').value = settings.volume;
    $('music-volume').value = settings.musicVolume;
    $('motion-toggle').checked = settings.reducedMotion;
    $('guide-toggle').checked = !settings.guideOff;
    GameIcons.set($('mute-button'), settings.muted ? 'mute' : 'volume');
    $('mute-button').setAttribute(
        'aria-label',
        settings.muted
            ? tr('전체 소리 켜기', 'Unmute all sound')
            : tr('전체 소리 끄기', 'Mute all sound'),
    );
    DomValue.setAttribute($('mute-button'), 'aria-pressed', settings.muted);
}
function syncAudio() {
    for (const [name, category] of Object.entries(soundCategories))
        audio.setCategoryVolume(name, (category.volume * settings.volume) / 100);
    audio.setCategoryVolume('music', settings.musicVolume / 100);
    audio.setMuted(settings.muted);
    syncSettings();
    syncMusic();
}
const confirmation = new ConfirmationChoice();
function confirmAction(title, description) {
    screenSession.openModal();
    resetInput();
    $('confirm-title').textContent = title;
    $('confirm-description').textContent = description;
    $('confirm-overlay').hidden = false;
    $('confirm-yes').focus();
    updatePause();
    return confirmation.wait();
}
function finishConfirm(value) {
    $('confirm-overlay').hidden = true;
    screenSession.closeModal();
    confirmation.finish(value, () => {
        resetInput();
        updatePause();
        // Resume the local worker before a confirmed management command is sent.
        syncLocalExpeditionControl();
    });
}
class BattleResultPresenter {
    #reports;
    #screen;
    constructor(reports, screen) {
        this.#reports = reports;
        this.#screen = screen;
    }

    encounterName(fight) {
        if (fight.identity) return minimapPanel.compactVillageName(fight);
        if (!fight.style) return tr('적 마을', 'Enemy village');
        return fight.stronghold ? minimapPanel.strongholdLabel(fight) : minimapPanel.styleName(fight);
    }

    #battleHighlights(current) {
        const report = this.#reports.read(current);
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
    #updateBattleReport() {
        const local = appScenes.state.openWorld && !multiplayerMode();
        $('result-report').hidden = $('result-download').hidden = !local;
        if (!local) return;
        const report = this.#reports.read(appScenes.state);
        const board = boardName(CONFIG.boards[getCampaignBoard(appScenes.state)]);
        const last = report?.lastHit;
        const portal = minimapPanel.chooseMapPortal(ExplorationContacts.observe(appScenes.state).portals);
        const distance = portal && minimapPanel.worldDirection(portal).distance.toLocaleString(settings.language);
        const rival = appScenes.state.defeatedBy;
        const attacker = rival && minimapPanel.compactVillageName({ identity: rival });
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
        const highlights = this.#battleHighlights(appScenes.state);
        const score = highlights.length ? tr('이번 접속 · ', 'Session · ') + highlights.join(' · ') : '';
        DomValue.setText($('result-kicker'), route);
        DomValue.setText($('result-cause'), cause);
        DomValue.setText($('result-tip'), tip);
        DomValue.setText($('result-highlights'), score);
        DomValue.setText($('result-download'), tr('전적 내려받기', 'Save report'));
        const totals = [
            tr('누적 처치 ', 'Total kills ') + appScenes.state.stats.kills,
            tr('부대 충원 ', 'Reinforcements ') + appScenes.state.stats.produced,
            tr('회수 부품 ', 'Parts collected ') + appScenes.state.stats.partsCollected,
            tr('거점 격파 ', 'Strongholds ') + appScenes.state.clearedRegions.length,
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
    showResult() {
        this.#screen.markResultShown();
        notices.clear();
        this.#screen.openModal();
        resetInput();
        GameIcons.set($('result-symbol'), 'chip');
        $('result-kicker').textContent = tr('재건', 'REBUILD');
        $('result-title').textContent = tr('마을 코어가 파괴됐어요', 'Your core was destroyed');
        this.#updateBattleReport();
        $('result-description').textContent = tr(
            '시설과 탐험 기록을 유지해요. 자원은 일부 잃고 각 부대는 절반부터 다시 충원돼요.',
            'Keep your facilities and exploration progress. Lose some resources and rebuild with half of each squad.',
        );
        const cleared = appScenes.state.clearedRegions.length;
        $('result-stats').innerHTML =
            `<div><strong>${appScenes.state.stats.kills}</strong><small>${tr('누적 처치', 'Total kills')}</small></div><div><strong>${appScenes.state.stats.produced}</strong><small>${tr('누적 충원', 'Reinforcements')}</small></div><div><strong>${cleared}</strong><small>${tr('거점 격파', 'Strongholds')}</small></div>`;
        $('result-primary').hidden = false;
        $('result-primary').disabled = false;
        $('result-primary').textContent = tr('안전한 곳에서 재건', 'Rebuild at a safe site');
        $('result-primary').onclick = () => {
            if (appScenes.state.expeditionDisplay) { activeExpeditionClient()?.command({ type:'rebuild' }); return; }
            applyCommand(appScenes.state, { type: 'rebuild' });
            if (appScenes.state.status !== 'playing') return;
            $('result-overlay').hidden = true;
            this.#screen.closeModal();
            this.#screen.clearResult();
            resetInput();
            handleEvents(appScenes.state);
            this.#screen.closeToPlay(appScenes.state?.mode);
            focusVillage();
            updateHUD();
        };
        $('result-overlay').hidden = false;
        $('result-primary').focus();
    }
}
const battleResultPresenter = new BattleResultPresenter(battleReports, screenSession);
const encounterName = battleResultPresenter.encounterName.bind(battleResultPresenter);
const showResult = battleResultPresenter.showResult.bind(battleResultPresenter);

function resetDefeatCinematic() {
    defeatCinematic.reset();
    $('hud').inert = false;
}

function updateDefeatCinematic(now) {
    if (!appScenes.state?.base || screenSession.screen === 'main' || !expeditionMode()) return null;
    const owner = multiplayerSession.connection ?? soloSession.active ?? appScenes.state;
    const { base } = appScenes.state;
    const begin = defeatCinematic.update(owner, appScenes.state.id ?? base.id ?? 0, appScenes.state.status, now,
        !settings.reducedMotion && !systemReducedMotion.matches && !document.hidden);
    if (begin) {
        const { x, y, halfWidth, halfHeight } = VillageFrame.shape(base);
        defeatCinematic.beginEffect({ id: base.id ?? 0, type: 'ic-collapse', x, y, dir: VillageFrame.heading(base),
            radius: halfWidth, halfHeight, durationMs: IC_COLLAPSE.durationMs, ageMs: 0 });
        if (confirmation.pending) finishConfirm(false);
        if (resourcePanel.focus) closeResourceDetails();
        setMapOpen(false);
        notices.clear();
        $('hud').inert = true;
        resetInput();
        battleView.clear();
        if (screenSession.screen !== 'play') screenSession.closeToPlay(appScenes.state?.mode);
        if (!debugMode) audio.play('collapse', 0.68);
    }
    if (!defeatCinematic.active) {
        if (defeatCinematic.clearEffect()) $('hud').inert = false;
        return null;
    }
    return defeatCinematic.effectFrame();
}

const lobbyEntry = multiplayerSession.entry;

class MultiplayerEntryPresenter {
    #session;
    #screen;
    #entry;
    constructor(session, screen) {
        this.#session = session;
        this.#screen = screen;
        this.#entry = session.entry;
    }

    configureMultiplayerEntry() {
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
            this.#entry.configure(endpoint.href, createMultiplayerAvailability({
                protocol: pinmoriMultiplayer.settings.protocol,
                probe: createHttpMultiplayerProbe({ url: health }),
            }), this.renderMultiplayerEntry.bind(this));
        } catch {
            // Missing or invalid deployment configuration leaves the entry disabled.
        }
    }
    #multiplayerAvailabilityLabel(status) {
        if (status === 'incompatible')
            return tr('게임을 새로고침해 주세요. 서버 버전이 달라요.', 'Refresh the game. Server version differs.');
        if (status === 'checking' || status === 'idle')
            return tr('멀티 서버 확인 중…', 'Checking multiplayer server…');
        return tr('지금은 멀티플레이에 접속할 수 없어요.', 'Multiplayer is unavailable right now.');
    }
    renderMultiplayerEntry() {
        const availability = this.#entry.availability?.state;
        const button = $('multiplayer-button');
        const notice = $('multiplayer-entry-status');
        if (buildDebug) { button.hidden = notice.hidden = true; return; }
        button.disabled = !availability?.canJoin || this.#entry.pending;
        notice.hidden = !!availability?.canJoin;
        DomValue.setText(notice, notice.hidden ? '' : this.#multiplayerAvailabilityLabel(availability?.status));
    }
    syncMultiplayerEntry() {
        if (!community && this.#screen.screen === 'main' && !document.hidden && $('multiplayer-lobby').hidden && !debugMode)
            this.#entry.availability?.start();
        else this.#entry.availability?.stop();
        this.renderMultiplayerEntry();
    }
    #showMultiplayerJoinStatus(message, retry = false) {
        const opening = $('multiplayer-lobby').hidden;
        this.#screen.openModal();
        $('home').inert = true;
        $('world').inert = true;
        $('multiplayer-lobby').hidden = false;
        DomValue.setText($('multiplayer-title'), tr('멀티 원정', 'Multiplayer expedition'));
        DomValue.setText($('multiplayer-status'), message);
        DomValue.setText($('multiplayer-retry'), tr('다시 시도', 'Try again'));
        DomValue.setText($('multiplayer-close'), retry ? tr('닫기', 'Close') : tr('취소', 'Cancel'));
        $('multiplayer-retry').hidden = !retry;
        if (opening || retry) $(retry ? 'multiplayer-retry' : 'multiplayer-close').focus();
        this.syncMultiplayerEntry();
    }
    closeMultiplayer() {
        this.#session.close();
        $('multiplayer-lobby').hidden=true; $('multiplayer-hud').hidden=true; $('home').inert=false;$('world').inert=false;
        this.#screen.closeModal();
        appScenes.closeMultiplayer();
        this.syncMultiplayerReturnOverlay();
        this.syncMultiplayerEntry();
    }
    syncMultiplayerReturnOverlay() {
        const dialog = $('multiplayer-return');
        const progress = multiplayerMode() ? this.#session.connection?.returnProgress : null;
        if (!progress || document.hidden) {
            if (dialog.open) dialog.close();
            return;
        }
        if (!dialog.open) {
            DomValue.setText($('multiplayer-return-mode'), tr('멀티 원정', 'Multiplayer expedition'));
            DomValue.setText($('multiplayer-return-title'), tr('현재 시점으로 복귀 중', 'Returning to the live world'));
            dialog.showModal();
        }
        const captions = {
            reconnecting: tr('같은 마을로 다시 연결 중이에요.', 'Reconnecting to your village.'),
            checking: tr('최신 상태를 확인하고 있어요.', 'Checking the live world.'),
            checkpoint: tr('최신 월드 상태를 불러오고 있어요.', 'Loading the latest world state.'),
            applying: tr('최근 변경사항을 적용하고 있어요.', 'Applying recent changes.'),
            finalizing: tr('복귀를 마무리하고 있어요.', 'Finishing synchronization.'),
        };
        DomValue.setText($('multiplayer-return-phase'), captions[progress.phase]);
        const meter = $('multiplayer-return-progress');
        const label = $('multiplayer-return-percent');
        label.hidden = progress.percent === null;
        if (progress.percent === null) meter.removeAttribute('value');
        else {
            if (meter.getAttribute('value') !== String(progress.percent)) meter.value = progress.percent;
            DomValue.setText(label, progress.percent + '%');
        }
    }

    #beginMultiplayer(active) {
        resetDefeatCinematic();
        battleView.clear();
        const first=!multiplayerMode();
        appScenes.discardPreview();
        appScenes.display(active.player);
        renderer.invalidatePresentation();renderer.setWorld(appScenes.state);
        if(first) {
            this.#entry.admitted();
            planning.resetView();this.#screen.clearResult();
            this.#screen.resume();session.setSpeed(1);fieldCamera.resume();fieldCommands.reset();
            $('multiplayer-lobby').hidden=true;$('home').inert=false;$('world').inert=false;this.#screen.closeModal();
            $('result-overlay').hidden=true;resetInput();buildConstructionUI();
            renderer.focus(appScenes.state.base.x,appScenes.state.base.y,true);this.#screen.navigate('play');
        }
        loop?.resetTiming();updateCommandBar();updateHUD();
    }
    #multiplayerJoinFailure(error) {
        if (community) {
            this.closeMultiplayer();
            if (community.party) return void community.requestReturn();
            community.fail(tr('멀티 원정에 연결하지 못했어요.', 'Could not join the expedition.'));
            return;
        }
        const wasPlaying = multiplayerMode();
        this.closeMultiplayer();
        if (wasPlaying) this.#screen.navigate('main');
        const messages = {
            'No live checkpoint for this village': tr('이전 멀티 마을을 복구할 수 없어요.', 'The multiplayer village can no longer be recovered.'),
            'Multiplayer recovery timed out': tr('멀티 마을 재연결 시간을 넘겼어요.', 'Reconnecting to your village timed out.'),
            'No free starting position': tr('빈 시작 자리가 없어요. 잠시 뒤 다시 시도해 주세요.', 'No free starting position. Try again shortly.'),
            'Multiplayer catch-up timed out': tr('월드를 따라잡지 못했어요. 다시 시도해 주세요.', 'Could not catch up. Try again.'),
        };
        this.#showMultiplayerJoinStatus(Object.hasOwn(messages,error.message) ? messages[error.message] :
            tr('멀티 서버에 연결하지 못했어요.', 'Could not connect to multiplayer.'), true);
    }
    joinMultiplayerUI() {
        return this.#session.join({
            environment: () => ({
                community, screen: this.#screen.screen, hidden: document.hidden,
                lobbyHidden: $('multiplayer-lobby').hidden,
            }),
            status: (event, message) => {
                if (event === 'checking')
                    this.#showMultiplayerJoinStatus(tr('서버 확인 후 바로 입장해요.', 'Checking the server, then joining.'));
                else this.#showMultiplayerJoinStatus(message, true);
            },
            availabilityLabel: this.#multiplayerAvailabilityLabel.bind(this),
            failure: this.#multiplayerJoinFailure.bind(this),
            close: this.closeMultiplayer.bind(this),
            captions: () => ({
                connecting: tr('서버에 연결 중…', 'Connecting to the server…'),
                waiting: tr('월드 입장 대기 중…', 'Waiting to enter the world…'),
                observing: tr('월드를 따라잡는 중…', 'Catching up to the world…'),
                joining: tr('마을 합류 준비 중…', 'Preparing your village…'),
                synchronizing: tr('월드 동기화 중…', 'Synchronizing the world…'),
            }),
            createGuest: () => createGuestProfile({ gameCode: 'pinmori', locale: settings.language }),
            openParty,
            createClient: options => new ExpeditionClient(options),
            protocol: MULTIPLAYER_PROTOCOL,
            replay: () => ExpeditionMetrics.start({
                version: CONFIG.version, locale: settings.language,
                isolated: memoryOnly || diagnosticsEnabled || showcaseDemo || this.#screen.screen === 'showcase',
            }),
            onWorld: this.#beginMultiplayer.bind(this),
            onLanded: () => {
                if (this.#session.connection?.player === appScenes.state && fieldGuide.observes(appScenes.state)) fieldGuide.active.markJumped();
            },
            onEffects: handleEvents,
            onStatus: message => DomValue.setText($('multiplayer-status'), message),
        });
    }
}
const multiplayerEntryPresenter = new MultiplayerEntryPresenter(multiplayerSession, screenSession);
const configureMultiplayerEntry = multiplayerEntryPresenter.configureMultiplayerEntry.bind(multiplayerEntryPresenter);
const renderMultiplayerEntry = multiplayerEntryPresenter.renderMultiplayerEntry.bind(multiplayerEntryPresenter);
const syncMultiplayerEntry = multiplayerEntryPresenter.syncMultiplayerEntry.bind(multiplayerEntryPresenter);
const closeMultiplayer = multiplayerEntryPresenter.closeMultiplayer.bind(multiplayerEntryPresenter);
const syncMultiplayerReturnOverlay = multiplayerEntryPresenter.syncMultiplayerReturnOverlay.bind(multiplayerEntryPresenter);
const joinMultiplayerUI = multiplayerEntryPresenter.joinMultiplayerUI.bind(multiplayerEntryPresenter);

const recordTransfer = new CampaignRecordTransfer(document, {
    get campaignPending() { return !!soloSession.pending; },
    element: $,
    source: () => appScenes.campaign || slot.campaign,
    campaignSaveRecord,
    toast,
    tr,
    outdatedCampaignMessage,
    confirmAction,
    launchCampaign,
});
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
        screenSession.screen === 'settings' ? screenSession.returnToPriorRoute() : screenSession.navigate('settings');
    $('help-button').onclick = $('settings-help').onclick = () => {
        updateHelp();
        screenSession.navigate('help');
    };
    $('close-settings').onclick = () => screenSession.returnToPriorRoute();
    $('close-help').onclick = () => screenSession.returnToPriorRoute();
    $('growth-button').onclick = openGuidedGrowth;
    $('close-growth').onclick = () => screenSession.closeToPlay(appScenes.state?.mode);
    $('village-expand').onclick = () => {
        if (planning.mode !== 'manage') return;
        const level = Number($('village-expand').dataset.level);
        const plan = getVillageExpansion(appScenes.state);
        if (plan?.ok && level === plan.level) issue({ type: 'expand-village', level });
        if (planning.mode === 'manage') updateVillageExpansion();
    };
    $('facility-mode-manage').onclick = () => {
        if (planning.mode === 'manage') return;
        navigation.navigate({ screen: 'build', item: planning.type, query: { stage: 'manage' } });
    };
    $('facility-manage-selection').onclick = () => {
        if (planning.mode !== 'manage') return;
        navigation.replace({ screen: 'build', item: planning.type, query: { stage: 'manage' } });
    };
    function chooseCategory(item) {
        clearRectangle();
        facilityCatalog.select(item);
        if (planning.mode !== 'place') {
            navigation.replace({ screen: 'build', item: planning.type, query: 'stage=place' });
            return;
        }
        updateFacilityMode();
        updatePatternList();
    }
    $('facility-mode-build').onclick = () => chooseCategory('barracks');
    $('facility-mode-utility').onclick = () => chooseCategory('socket');
    $('facility-mode-machine').onclick = () => chooseCategory('machine');
    $('move-facility').onclick = () => {
        if (planning.mode !== 'manage' || planning.id == null) return;
        navigation.navigate({ screen: 'build', item: planning.type,
            query: { stage: 'move', building: String(planning.id) } });
    };
    $('demolish-building').onclick = () => {
        if (planning.mode !== 'manage' || planning.id === null || screenSession.modalOpen) return;
        const buildingId = planning.id;
        if (!getDemolitionPreview(appScenes.state, buildingId).ok) return;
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
        beginPreview(true, appScenes.previewSize === 100 ? MAX_VILLAGE_UNITS : 100);
        screenSession.navigate('showcase');
    };
    $('focus-button').onclick = focusVillage;
    $('sheet-pause').onclick = $('pause-button').onclick = $('resume-button').onclick = togglePause;
    $('speed-button').onclick = () => {
        if (multiplayerMode()) return;
        session.toggleSpeed();
        loop.resetTiming();
        updateCommandBar();
    };
    $('minimap-toggle').onclick = () => {
        const opening = !document.body.classList.contains('map-open');
        setMapOpen(opening);
        renderGuide();
        if (opening) $('map-close').focus({ preventScroll: true });
    };
    $('map-stronghold').onclick = (...args) => minimapPanel.previewStronghold(...args);
    $('last-victory').onclick = () => {
        const { lastVictory } = ExplorationContacts.observe(appScenes.state);
        if (!lastVictory) return;
        const layout = $('victory-layout');
        layout.hidden = !layout.hidden;
        if (!layout.hidden) {
            minimapPanel.renderLayout(layout, lastVictory);
            layout.scrollIntoView({ block: 'nearest' });
        }
        DomValue.setAttribute($('last-victory'), 'aria-expanded', !layout.hidden);
    };
    $('battle-focus').onclick = () => {
        const target = ExplorationContacts.target(appScenes.state);
        if (target) {
            watchBattle(target);
            updateBattleView();
        }
    };
    $('map-advance').onclick = (...args) => minimapPanel.advanceOnGate(...args);
    $('contact-list').onclick = (...args) => minimapPanel.activateMapContact(...args);
    $('board-news').ontoggle = () => {
        if (!$('board-news').open) $('board-news').lastElementChild.scrollTop = 0;
    };
    $('contact-more').onclick = () => {
        minimap.radar.toggleList();
        minimapPanel.updateContactList(minimap.radar);
    };
    $('map-home').onclick = () => minimapPanel.home();
    $('map-portal-list').onclick = (event) => {
        const preview = event.target.closest('[data-portal-preview]');
        const go = event.target.closest('[data-portal-go]');
        if (preview) minimapPanel.previewMapPortal(Number(preview.dataset.portalPreview));
        else if (go && !go.disabled) minimapPanel.travelToPortal(Number(go.dataset.portalGo));
    };
    $('map-close').onclick = closeMapToField;
    $('guide-action').onclick = () => fieldGuide.activate();
    $('guide-skip').onclick = () => {
        if (fieldGuide.inspected) {
            focusVillage();
            renderGuide();
            return;
        }
        settings.setGuideOff(true);
        renderGuide();
        if (!$('guide-action').hidden) $('guide-action').focus({ preventScroll: true });
        toast(tr('안내를 껐어요. 설정에서 다시 켤 수 있어요.', 'Guide off. Turn it back on in Settings.'));
    };
    $('guide-toggle').onchange = ({ target }) => {
        settings.setGuideOff(!target.checked);
        renderGuide();
    };
    minimapPanel.bindInput();
    $('volume').oninput = () => {
        settings.setVolume(+$('volume').value);
        syncAudio();
    };
    $('music-volume').oninput = () => {
        settings.setMusicVolume(+$('music-volume').value);
        syncAudio();
    };
    $('mute-button').onclick = () => {
        settings.toggleMute();
        audio.unlock();
        syncAudio();
    };
    $('motion-toggle').onchange = () => {
        settings.setReducedMotion($('motion-toggle').checked);
    };
    ['ko', 'en'].forEach(
        (lang) =>
            ($('lang-' + lang).onclick = () => {
                settings.selectLanguage(lang);
                translate();
            }),
    );
    $('save-button').onclick = () => {
        if (!$('save-button').disabled) windowActivation.saveRequested(saveGame());
    };
    $('performance-copy').onclick = copyPerformanceReport;
    $('menu-button').onclick = () => {
        if (community) return void leaveCommunity();
        screenSession.resume();
        screenSession.closeModal();
        $('result-overlay').hidden = true;
        screenSession.navigate('main');
    };
    $('result-menu').onclick = () => {
        if (community) return void leaveCommunity();
        screenSession.closeModal();
        $('result-overlay').hidden = true;
        screenSession.navigate('main');
    };
    $('confirm-no').onclick = () => finishConfirm(false);
    $('confirm-yes').onclick = () => finishConfirm(true);
    recordTransfer.bind();
    document
        .querySelectorAll('button')
        .forEach((button) => button.addEventListener('click', () => audio.play('click', 0.5)));
}
const session = new PreviewSession(CONFIG, {
    state: () => appScenes.state, preview: () => appScenes.preview, now: () => performance.now(),
    commands: previewCommands, metrics: frameMetrics, profile: simulationProfile,
    releaseWorldInput, stepGame, handleEvents,
    landed: current => { if (fieldGuide.observes(current)) fieldGuide.active.markJumped(); },
});
function render(frameTimeMs) {
    if (!appScenes.state || !renderer || multiplayerSession.connection?.returning) return;
    syncMusic();
    const defeatCollapse = updateDefeatCinematic(frameTimeMs);
    const frameDeltaMs = presentationFrames.renderDelta(frameTimeMs, CONFIG.timing.maxRenderDeltaMs, CONFIG.timing.renderFrameMs);
    let started = performance.now();
    const previousStats = renderer.stats;
    const presented = renderer.draw(appScenes.state, {
        jumpHeldMs: fieldJump.previewMs(frameTimeMs),
        selectedCommand: fieldCommands.selected,
        firstScan: appScenes.state === appScenes.campaign && screenSession.screen === 'play' && !settings.reducedMotion &&
            minimap.firstScan?.startedMs != null && appScenes.state.exploration?.reading?.boardId === minimap.firstScan.boardId
            ? minimap.firstScan : null,
        buildType: planning.mode === 'move' ? appScenes.state.buildings.find(b => b.id === planning.id)?.type
            : planning.placing ? planning.type : null,
        rectBuild: planning.mode === 'place' ? planning.gesture.footprint ?? (planning.gesture.drag ? null : guideTargets.guideRect()) : null,
        movingBuildingId: planning.mode === 'move' ? planning.id : null,
        inspectedBuildingId: planning.mode === 'manage' ? planning.id : null,
        hoverWorld: planning.mode === 'manage' ? null : fieldPointers.renderHover,
        frameTimeMs: frameDeltaMs,
        frameNowMs: frameTimeMs,
        multiplayerConnection:multiplayerSession.connection,
        hidden:document.hidden,
        paused: scenePaused(),
        speed: session.speed,
        planning: planning.active,
        growthOpen: screenSession.screen === 'build',
        resourceFocus: resourcePanel.focus,
        defeatCollapse,
        follow: !defeatCollapse && fieldCamera.following && screenSession.screen !== 'main' && !(battleView.tracking && screenSession.screen === 'play'),
        showcase: appScenes.state.mode === 'showcase',
        title: screenSession.screen === 'main',
        reducedMotion: settings.reducedMotion,
    });
    debugPanel?.frame($('world'));
    frameMetrics.stage('draw', performance.now() - started);
    if (presented) {
        worldCues.present(appScenes.state, renderer.displayState, presented, multiplayerSession.connection ?? appScenes.state, screenSession.screen !== 'main' && !debugMode && !document.hidden);
        const poseStarted = performance.now();
        minimapPanel.updateMinimapPose(renderer.displayState);
        frameMetrics.stage('minimapPose', performance.now() - poseStarted);
    }
    if (renderer.stats !== previousStats) {
        frameMetrics.count('renderedFrames');
        if (multiplayerMode() && presented && screenSession.screen !== 'main' && !document.hidden) {
            pinmoriMultiplayer.noteRendered({
                now:frameTimeMs,frame:presented,appliedTick:appScenes.state.tick,
                elapsedMs:appScenes.state.elapsedMs,connection:multiplayerSession.connection,
            });
        }
        for (const name of renderCounters) {
            const value = renderer.stats?.[name];
            if (Number.isFinite(value)) frameMetrics.count(name, value);
        }
    }
    started = performance.now();
    worldLabels.update(
        !screenSession.modalOpen && !defeatCinematic.active && fieldRoutes.includes(screenSession.screen),
        planning.mode === 'manage' && planning.id !== null ? `energy:${planning.id}` : null,
        settings.language,
        () => renderer.resourceMarkers(appScenes.state, multiplayerSession.connection?.profileForPlayer),
    );
    renderGuide();
    frameMetrics.stage('labels', performance.now() - started);
    if (presentationFrames.hudDue(frameTimeMs, HUD_INTERVAL_MS)) {
        started = performance.now();
        updateHUD();
        frameMetrics.stage('hud', performance.now() - started);
        started = performance.now();
        minimapPanel.updateMinimap();
        frameMetrics.stage('minimap', performance.now() - started);
    }
}
function syncLocalExpeditionControl() {
    if (!soloSession.active) return;
    const playing = appScenes.state?.mode === 'campaign' && appScenes.state.expeditionDisplay && !screenSession.modalOpen && !screenSession.soloOverlayOpen && screenSession.screen !== 'main' && !multiplayerSession.connection;
    soloSession.control(playing, screenSession.paused, session.speed);
}
// Only read and present here. The chosen GameKit adapter owns multiplayer ticks.
function readExpeditionFrame(frameTimeMs) {
    const before = appScenes.state;
    const beforeTick = appScenes.state?.tick;
    const client = multiplayerSession.connection ?? soloSession.pending ?? (screenSession.screen !== 'main' ? soloSession.active : null);
    client?.read((model, packet, connection) => {
        if (before === model && packet.mode !== 'reset') frameMetrics.count('ticks', model.tick - beforeTick);
        appScenes.receiveFrame(model);
        if (screenSession.resultShown && appScenes.state.status === 'playing') {
            $('result-overlay').hidden = true;
            screenSession.closeModal();
            screenSession.clearResult();
            focusVillage();
        }
        const captureStarted = performance.now();
        renderer.captureExpedition(appScenes.state, packet, frameTimeMs, connection);
        frameMetrics.stage('capture', performance.now() - captureStarted);
    });
}
function createGameLoop() {
    return createLoop({
        session,
        frame: { minHz: 1000 / CONFIG.timing.renderFrameMs },
        requestFrame: callback => frameWindow.request(callback),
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
        canAdvance: () => Boolean(appScenes.state) && !appScenes.state.expeditionDisplay && !multiplayerSession.connection?.observing && !scenePaused(),
        onAdvance: (result, submission, tickTimeMs) => {
            if (result.status !== 'advanced' || !appScenes.state) return;
            const started = performance.now();
            renderer.capture(appScenes.state, tickTimeMs);
            frameMetrics.stage('capture', performance.now() - started);
        },
        onBacklogDrop: ({ droppedMs }) => {
            if (!multiplayerMode()) frameMetrics.count('droppedMs', droppedMs);
        },
        onError: fail,
        render: ({ frameTimeMs }) => render(frameTimeMs ?? 0),
    });
}

let community;

async function leaveCommunity() {
    if (soloSession.active && !(await confirmAction(
        tr('대기방으로 돌아갈까요?', 'Return to the hall?'),
        tr('저장하지 않은 진행은 사라집니다. 계속하려면 설정에서 먼저 저장하세요.',
            'Unsaved progress will be lost. Save in Settings first to resume later.'),
    ))) return;
    await community.requestReturn();
}

async function enterCommunity() {
    if (community.signal.aborted) return;
    if (community.action === 'expedition') return joinMultiplayerUI();
    if (slot.outdated) {
        community.ready();
        if (!(await askToRemoveOutdatedCampaign()) || community.action === 'continue')
            return community.requestReturn();
    }
    if (community.action === 'continue' && !slot.campaign) {
        community.fail(slot.outdated ? outdatedCampaignMessage() :
            tr('이어 할 저장 기록이 없어요. 새 원정 장판으로 시작하세요.',
                'No expedition saved. Use the New expedition pad.'));
        return;
    }
    if (community.action === 'new' && slot.campaign) {
        community.ready();
        if (!(await confirmAction(
            tr('새 원정을 시작할까요?', 'Start a new expedition?'),
            tr('설정에서 직접 저장하기 전까지 기존 기록은 유지됩니다.',
                'Your existing record is kept until you manually save in Settings.'),
        ))) return community.requestReturn();
    }
    launchCampaign(community.action === 'continue' ? slot.campaign : null,
        community.action === 'continue' && storage.data?.firstExpeditionGuideComplete);
}

function frameShowcase() {
    // Both armies should be visible together even in the narrow hall panel.
    // The hall prepares the demo while its panel is hidden, so this can run
    // at 0×0: keep the current zoom then and let the resize handler reframe
    // once the panel is revealed with a real size.
    if (innerWidth > 0 && innerHeight > 0)
        renderer.focusAtZoom(875, 750, Math.min(0.82, innerWidth / 800, innerHeight / 500));
    else renderer.focus(875, 750, true);
}

async function boot() {
    GameIcons.hydrate();
    try {
        await slot.load();
        soloProfile?.observeSave(slot.campaign);
        settings.restore(storage.data.settings);
    } catch (error) {
        saveError(error);
    }
    storage.onExternalChange(() => saveError({ code: 'conflict' }));
    renderer = new GameRenderer($('world'), buildDebug);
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
    if (slot.outdated) syncSaveNotice();
    window.addEventListener('resize', () => {
        renderer.resize();
        if (showcaseDemo) frameShowcase();
        scheduleVillageFrame();
    });
    const panelObserver = new ResizeObserver(scheduleVillageFrame);
    panelObserver.observe($('growth-panel'));
    panelObserver.observe(document.querySelector('.resourcebar'));
    minimapPanel.observeMinimap();
    window.addEventListener('blur', releaseWorldInput);
    window.addEventListener('pagehide', ({ persisted }) => {
        radarForecasts.reset();
        if (!persisted) { lobbyEntry.availability?.close(); multiplayerSession.releaseTransport(); soloSession.active?.close(); soloSession.pending?.close(); void audio.dispose(); }
    });
    $('multiplayer-return').addEventListener('cancel', (event) => event.preventDefault());
    document.addEventListener('visibilitychange', () => {
        multiplayerSession.connection?.setHidden(document.hidden);
        soloSession.setHidden(document.hidden);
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
                    windowActivation.pauseShowcase();
                    loop.stop();
                },
                resume: () => {
                    if (!windowActivation.resumeShowcase()) return;
                    presentationFrames.resetRenderClock();
                    frameMetrics.skipInterval();
                    loop.start();
                },
            });
        }
        if (!windowActivation.showcasePaused) loop.start();
        // Lightweight ready flag for the showcase host (src/entry.js); the
        // host polls this instead of building the full diagnostics object.
        if (showcaseDemo) document.documentElement.dataset.showcaseReady = '1';
        if (buildDebug && !community) {
            settings.setGuideOff(true);
            debugPanel = new DebugPanel({
                giantPreview: renderer.art.giantPreview,
                available: () => !!soloSession.active && !soloSession.pending && appScenes.state?.status === 'playing' &&
                    !screenSession.modalOpen && !multiplayerSession.connection && ['play', 'build'].includes(screenSession.screen),
                paused: () => screenSession.paused,
                setPaused(value) { if (screenSession.paused !== value) togglePause(); },
                state: () => appScenes.state,
                snapshot: () => soloSession.active.snapshot(),
                view: () => ({camera: {...renderer.camera}, follow: fieldCamera.following, build: screenSession.screen === 'build'}),
                load: scene => launchCampaign(scene.save, true, scene),
            }, query);
            debugPanel.start();
        } else if (!showcaseDemo) {
            configureMultiplayerEntry();
            syncMultiplayerEntry();
        }
        if (community) await enterCommunity();
        else if (slot.outdated) await askToRemoveOutdatedCampaign();
    }
    // Read-only diagnostics; gameplay remains controlled through the actual UI/command path.
    window.__pinVillage = {
        snapshot: () => appScenes.state?.expeditionDisplay ? (multiplayerMode() ? {mode:'multiplayer',tick:appScenes.state.tick,players:appScenes.state.multiplayer.players.length} : soloSession.active.snapshot()) : appScenes.state ? snapshotGame(appScenes.state) : null,
        diagnostics: () => ({
            sdk: SDK_VERSION,
            renderer: renderer.stats,
            graphicsRecovery: renderer.graphicsRecovery(),
            camera: {...renderer.camera},
            campaignBoard: appScenes.state?.openWorld ? getCampaignBoard(appScenes.state) : null,
            portalTravel: appScenes.state?.openWorld ? getPortalTravel(appScenes.state) : null,
            basePosition: appScenes.state?.base ? {x:appScenes.state.base.x,y:appScenes.state.base.y,heading:VillageFrame.heading(appScenes.state.base)} : null,
            audio: audio.snapshot(),
            mode: appScenes.state.mode,
            multiplayerPlayers: appScenes.state?.multiplayer?.players.length ?? 0,
            multiplayerGroup: multiplayerSession.connection?.group?.id ?? null,
            multiplayerRegionZones: appScenes.state?.multiplayer?.region?.zones.length ?? 0,
            multiplayerLocalId: multiplayerSession.connection?.id ?? null,
            multiplayerTransitioning: multiplayerSession.connection?.transitioning ?? false,
            multiplayerNetwork: multiplayerSession.connection?.diagnostics() ?? lobbyEntry.lastNetwork,
            multiplayerSimulationAdapter: multiplayerSession.connection?.mode ?? null,
            expeditionSimulationAdapter: appScenes.state?.expeditionDisplay ? activeExpeditionClient()?.mode ?? null : null,
            presentationBuffer: renderer?.presentation.pacing ?? null,
            headroomFeedback: renderer?.presentation.headroomFeedback ?? null,
            facilities: appScenes.state.buildings.map(b => b.type),
            freeBuildPair: planning.mode === 'place' ? guideTargets.freeCellPoint('range', 2) : null,
            freeBuildCell: planning.placing ? guideTargets.freeCellPoint(planning.type) : null,
            tick: appScenes.state.tick,
            saveBlocked: Boolean(slot.issue),
            showcasePaused: windowActivation.showcasePaused,
        }),
        performance: performanceReport,
        connection: () => ({ connected: multiplayerSession.connection?.connected ?? false, transitioning: multiplayerSession.connection?.transitioning ?? false, error: multiplayerSession.connection?.error?.message ?? null }),
        config: CONFIG,
    };
}
function makeDebugScene(mode, seed, size) {
    appScenes.discardPreview();
    const scenario = createScenario({
        definition: {
            seed,
            tickRate: CONFIG.tickRate,
            endTick: 1000000,
            loop: false,
            timeline: [],
        },
        createRun: () => {
            appScenes.display(createGame({ mode, seed, armySize: size }));
            return {
                step: () => {
                    stepGame(appScenes.state, []);
                    // Debug capture does not present gameplay events.
                    playerEvents.clear(appScenes.state);
                },
                render: () => {},
                dispose: () => {},
            };
        },
    });
    scenario.play({ automatic: false });
    screenSession.showCaptureScreen(mode);
    $('home').hidden = true;
    $('hud').hidden = false;
    $('demo-badge').hidden = mode !== 'showcase';
    fieldCamera.manual();
    renderer.focus(mode === 'showcase' ? 950 : 600, 820, true);
    return {
        step: () => scenario.step(),
        render: () => {
            render(appScenes.state.elapsedMs);
            updateHUD();
        },
        state: () => ({
            tick: appScenes.state.tick,
            mode: appScenes.state.mode,
            status: appScenes.state.status,
            stats: appScenes.state.stats,
            view: getView(appScenes.state),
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
        .then(({ PwaInstallLifecycle }) => PwaInstallLifecycle.mount({
            tr, notice: toast, warmExpeditionAssets: ExpeditionClient.warmAssets,
            safeToReload: () => screenSession.screen === 'main' && !lobbyEntry.pending && !multiplayerSession.connection && !screenSession.modalOpen && !appScenes.campaign && !soloSession.pending && navigator.onLine,
        }))
        .catch((error) => console.warn('[Pinmori PWA]', error));
}
export async function startPinmori(connection) {
    community = connection;
    community?.onDeactivate(async () => {
        await windowActivation.pendingSave;
        await soloProfile?.flush();
        multiplayerSession.closeParty();
        closeMultiplayer();
        soloSession.pending?.close();
        soloSession.active?.close();
        lobbyEntry.availability?.close();
        loop?.stop();
        storage.dispose();
        await audio.dispose();
    });
    await boot().catch(fail);
}
