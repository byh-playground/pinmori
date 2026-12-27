import { BODY_LAYOUTS } from './body-layout.js';
import { machineDisplay } from './machine-display.js';
import { COMBAT_GLYPH_ADVANCE, COMBAT_LABELS, CombatLabelTracks, combatLabelLife, combatLabelPose } from './combat-labels.js';
import { VILLAGE_JUMP, VillageJump } from './village-jump.js';
import { clearance as jumpClearance } from './village-jump-policy.js';
import { createVillageTerrain, hullSeparation } from '@game/village-footprint';
import { makeTerrainPresentation, terrainTile } from './campaign-terrain-render.js';
import { distanceToTerrainRect } from './campaign-terrain.js';
import { CameraViewport, OrthographicProjection } from '@gamekit/camera';
import { PrimitivePainter, VectorContext, WebGLDevice } from '@gamekit/rendering';
import { PresentationRuntime } from '@gamekit/multiplayer';
import { collectWorldPoses, effectDuration, presentUnit } from './world-pose-source.js';
import { pinmoriMultiplayer } from './multiplayer-controller.js';
import { CONFIG, FP, getMovePreview, getBuildingPosition, getBuildingPowerPerSecond, getWorldMap, getCampaignBoard, getWorldPortals, getRegionalStronghold, campaignVisible, campaignDiscovered } from '@game/sim';
import { OPEN_WORLD } from '@game/world-ecology';
import { rulesOf } from './mode-rules.js';
import { insignia } from './village-identity.js';
import { powerConnection, getChargingPad, getCircuitLane, getVillagePath, getCombatAlert } from '@game/sim';
import { hullDistance, hullRayDistance } from '@game/village-footprint';
import { boardDefinition, isOpenCampaign } from '@game/board-runtime';
import { BoardLighting } from './board-lighting.js';
import { SurfaceDetails, surfaceDetailClearings } from '@game/world-scenery';
import { hasSalvage, presentSalvage } from '@game/salvage';
import { CampaignFrameVisibility, retainVisible, compareWorldEntries, selectNearestMarkers } from '@game/scene-presentation';
import { occupiesCell } from './grid-patterns.js';
import { ORBIT_CLEARANCE_Z, OrbitMotion, orbitGeometry } from './orbit.js';
import { DEPOSITS, IC_COLLAPSE, MULTIPLAYER_PLAYER_FACTIONS, PORTAL } from '@game/content';
import { unitLevelOf, unitLevelSize } from '@game/unit-growth';
import { villageCellSize, villageShape, villageBounds, villageHeading, villageTransform, worldToLocal, localToWorld } from '@game/village-footprint';
import { createFacePainter, projectedAxes, visibleSides } from './facility-face-probe.js';
import { unitBodyScale } from './campaign-encounters.js';
import { createGiantMotion, drawRig } from './giant-motion.js';
import { giantShadow } from './giant-shadow.js';
import { giantId } from './giants.js';
import { BOSS_PATTERN_EFFECT, bossPatternGeometry, bossPatternSpec } from './boss-patterns.js';
import {
    ART_ATLAS,
    DECK_REPEAT,
    CELL,
    FACILITY_HEIGHTS,
    FACILITY_BOUNDS,
    BASE_UNIT_ART_SCALE, SPECIAL_ART,
    ROLE_MARKS,
    TURRET_ART,
    createArt,
    project,
    PITCH_COS,
    PITCH_SIN,
    YAW_COS,
    YAW_SIN,
} from '@game/art';

const TAU = Math.PI * 2;
const facilityScale = (base) => villageCellSize(base) / CELL.width;
const CARDINAL_EDGES = [[1, 0], [0, 1], [-1, 0], [0, -1]];
function buildCell(base, point) {
    const size = villageCellSize(base);
    const local = worldToLocal(base, point.x, point.y);
    const col = Math.floor((local.x + (base.cols * size) / 2) / size);
    const row = Math.floor((local.y + (base.rows * size) / 2) / size);
    return { col, row, inBounds: col >= 0 && row >= 0 && col < base.cols && row < base.rows };
}

// sim이 공격 순간에 주는 attackMs. 이 동안 타격 전후 장면을 보인다.
const ATTACK_SHOWN_MS = 180;
const QUIET_LOOT_MS = 1000;
// Repair actions share the attack animation but do not start a fight.
export const inCombat = unit => unit.hitMs > 0 || (unit.action === 'attack' && !CONFIG.units[unit.type].heal);
function createWorldPresentation(multiplayer = false) {
    if (multiplayer) return pinmoriMultiplayer.createPresentation();
    const stepMs = CONFIG.timing.simulationStepMs;
    return new PresentationRuntime({ stepMs, delayMs:stepMs, clock:'bounded' });
}
const COLLAPSE_FADE_MS = 200;
const COLLAPSE_DECK_END_MS = IC_COLLAPSE.burstMs + COLLAPSE_FADE_MS;
const FUSE_WAVE_CELL = CONFIG.units.bomber.special.blastRadius * 0.7;
const MAX_MAGNET_TRAILS = 8;
const initialCenter = { x: 614, y: 835 };
const danger = '#ff7f8b';
const sunlight = '#ffda8b';
const cyan = '#99fbec';
const BAR_BORDER = '#23323c';
const BAR_EMPTY = '#6a5857';
const BOSS_ART = { dark: '#4f2c28', amber: '#ffad58', hot: '#fff1b8' };
const BOSS_PATTERN_ART = {
    fan: { dark: '#253b29', accent: '#d7f679', hot: '#f9ffc5', impactOutline: 0.8 },
    line: { dark: '#173b51', accent: '#71e7ff', hot: '#e2fbff' },
    mark: { dark: '#482651', accent: '#f0acff', hot: '#fff0ff' },
};
const FLOOR_YAW = Math.atan2(YAW_SIN, YAW_COS);
const HOSTILE_COLORS = ['#ff8c92', '#ffb06f', '#c1a3ff', '#85d8f0'];
const factionColor = (id = 0) => id === 0 ? '#91e6c7' : HOSTILE_COLORS[(id - 1) % HOSTILE_COLORS.length];
const mineCapacity = OPEN_WORLD.depositProfiles.at(-1).max;
const mineSwing = clock => (clock % CONFIG.economy.mineMs) / CONFIG.economy.mineMs * 8 % 4;
const UNIT_FRAME_KEYS = Object.fromEntries(Object.keys(CONFIG.units).map(type => [type,
    ['', ':enemy'].map(side => Object.fromEntries(['idle', 'hurt', 'attack', 'walk'].map(motion => [motion,
        Array.from({ length: motion === 'walk' ? 6 : 4 }, (_, i) => `unit:${type}:${motion}:${i}${side}`),
    ]))),
]));
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const orderedPart = (unit, order) => unit.chain?.[order.targetPart - 1] ?? unit;
const phaseProgress = ({ remainingMs, durationMs }) => clamp(1 - remainingMs / durationMs, 0, 1);
const airborne = (unit) => unit.z > 0 || unit.impact?.vzFP > 0;
const unitScale = (unit) => (unit.boss ? (BODY_LAYOUTS[giantId(unit)]?.scale ?? 0.86) : CONFIG.units[unit.type].renderScale ?? SPECIAL_ART[unit.type]?.scale ?? BASE_UNIT_ART_SCALE) *
    unitBodyScale(unitLevelOf(unit), unit.boss);
const groundThreat = (special) =>
    special?.phase === 'warning' && (special.kind === 'charger' || special.kind === 'fuse');
const battleUnderlay = (effect) =>
    effect.type === 'hit' || effect.type === 'kill' ||
    effect.attackKind === 'fuse' || effect.attackKind === 'charger' || effect.attackKind === BOSS_PATTERN_EFFECT;

function traceArc(ctx, radius, start, end) {
    ctx.moveTo(Math.cos(start) * radius, Math.sin(start) * radius);
    ctx.arc(0, 0, radius, start, end);
}

function strokeBossPath(ctx, { dark, accent }, width) {
    ctx.strokeStyle = dark;
    ctx.lineWidth = width + 2;
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.lineWidth = width;
    ctx.stroke();
}


const isCharging = (unit) =>
    unit.hp > 0 && !airborne(unit) && !(unit.hitStopMs > 0) && unit.special?.phase === 'charge';
const chargeTrailLength = (velocity) =>
    Math.min(37, velocity * CONFIG.timing.simulationStepMs / (FP * 1000));

class BoardProjection extends OrthographicProjection {
    constructor() {
        super({ degrees: (Math.asin(PITCH_SIN) * 180) / Math.PI });
    }

    projectInto(x, y, z, out) {
        return project(x, y, z, out);
    }

    groundInto(x, y, out, z = 0) {
        const axis = (y + z * PITCH_COS) / PITCH_SIN;
        out.x = x * YAW_COS - axis * YAW_SIN;
        out.y = x * YAW_SIN + axis * YAW_COS;
        out.z = z;
        return out;
    }
}

const scenery = [
    ['capBlue', 537, 666, 1.05],
    ['capBlue', 565, 703, 0.82],
    ['capTeal', 492, 710, 0.55],
    ['resistor', 545, 583, 0.72],
    ['ledGreen', 666, 641, 0.84],
    ['crate', 669, 596, 0.65],
    ['fixedChip', 209, 1099, 0.95],
    ['crate', 272, 1116, 0.8],
    ['spool', 140, 1073, 0.72],
    ['resistor', 190, 1241, 1.1],
    ['capBlue', 278, 1370, 1.22],
    ['capBlue', 333, 1385, 0.8],
    ['fixedChip', 250, 481, 1.13],
    ['ledAmber', 275, 435, 0.54],
    ['resistor', 156, 550, 0.66],
    ['capBlue', 259, 332, 1.16],
    ['capTeal', 308, 340, 0.85],
    ['capBlue', 301, 261, 1],
    ['capBlue', 1115, 345, 1.23],
    ['capTeal', 1156, 362, 0.79],
    ['spool', 1125, 394, 0.58],
    ['fixedChip', 1519, 381, 1.22],
    ['ledAmber', 1592, 422, 0.81],
    ['resistor', 1547, 253, 1.04],
    ['ledGreen', 798, 1326, 1.22],
    ['ledAmber', 832, 1305, 0.85],
    ['crate', 800, 1381, 0.8],
    ['capBlue', 1167, 1169, 1.28],
    ['capBlue', 1205, 1217, 1.09],
    ['capTeal', 1251, 1175, 0.84],
    ['fixedChip', 1592, 1180, 1.33],
    ['ledPink', 1640, 1099, 1.01],
    ['spool', 1508, 1217, 0.82],
    ['resistor', 345, 145, 1],
    ['spool', 400, 126, 0.88],
    ['ledGreen', 690, 228, 0.7],
    ['fixedChip', 822, 166, 0.62],
    ['capTeal', 1595, 1354, 1.27],
    ['capBlue', 1649, 1382, 1],
    ['crate', 82, 680, 0.63],
    ['crate', 110, 709, 0.71],
    ['resistor', 84, 923, 0.73],
    ['spool', 1706, 506, 0.8],
    ['capBlue', 1646, 526, 0.75],
    ['resistor', 1602, 965, 0.86],
    ['ledGreen', 669, 1044, 0.62],
    ['crate', 710, 1119, 0.85],
    ['resistor', 636, 1220, 0.92],
];

function sceneScenery() {
    return [
        ...CONFIG.boards.flatMap((board, i) =>
            scenery.map(([asset, x, y, scale]) => ({
                asset:
                    i % 3 === 1 && asset === 'capBlue'
                        ? 'capTeal'
                        : i % 3 === 2 && asset === 'capTeal'
                          ? 'capPink'
                          : asset,
                x: board.x + x,
                y: board.y + y,
                scale,
            })),
        ),
        ...(CONFIG.landmarks ?? []),
    ];
}

// Board geometry is fixed in the projection plane. Only the viewport moves.
const sceneryItems = sceneScenery().map((item) => ({
    kind: 'scenery',
    p: project(item.x, item.y),
    item,
}));

function idPhase(id) {
    if (typeof id === 'number') return id * 2.399;
    const value = String(id);
    let phase = 0;
    for (let i = 0; i < value.length; i += 1) phase += value.charCodeAt(i) * (i + 3);
    return phase * 0.47;
}

export class GameRenderer {
    constructor(canvas, debug = false) {
        this.canvas = canvas;
        let contextError = '';
        canvas.addEventListener('webglcontextcreationerror', (event) => {
            contextError = event.statusMessage;
        });
        try {
            this.device = new WebGLDevice(canvas, {
                alpha: false,
                antialias: true,
                depth: false,
                stencil: false,
                textureAtlas: ART_ATLAS,
                retainImagePixels: true,
            });
        } catch (error) {
            if (!contextError) throw error;
            throw new Error(`${error.message}: ${contextError}`, { cause: error });
        }
        this.ctx = new VectorContext(this.device, { initialVertices: 8192, maxVertices: 65536 });
        this.painter = new PrimitivePainter(this.ctx);
        this.viewport = new CameraViewport({ projection: new BoardProjection() });
        this.deckPickView = new CameraViewport({ projection: this.viewport.projection });
        this.deckPickFrame = { source: null };
        this.camera = { ...initialCenter, zoom: 1 };
        this.focusTarget = { ...initialCenter };
        this.renderList = [];
        this.giantMotion = new Map();
        this.beamTips = new Map();
        this.rolePins = [];
        this.orbitTips = [];
        this.orbitTails = [];
        this.orbitPool = [];
        this.orbitRange = [];
        this.launchedCells = new Map();
        this.overlayEffects = [];
        this.combatLabelBoxes = [];
        this.combatLabels = new CombatLabelTracks();
        this.combatLabelCandidates = [[], [], []];
        this.bossWarnings = [];
        this.fuseWaves = new Map();
        this.map = { width: CONFIG.worldWidth, height: CONFIG.boards[0].h };
        this.campaignVisibility = new CampaignFrameVisibility();
        this.mineLabelIds = new Set();
        this.carrierLabelIds = new Set();
        this.projectedPoint = {};
        this.buildingPoint = {};
        this.boardFloorGeometry = null;
        this.stationaryDeckGeometry = new WeakMap();
        this.actorDirection = {};
        this.worldTransform = null;
        this.polygonFans = [];
        this.spriteCoordinates = new WeakMap();
        this.deckTiles = new Map();
        this.spriteQuad = { localRects: new Float32Array(4) };
        this.spriteMatrix = [1, 0, 0, 1, 0, 0];
        this.reflectionQuad = { forceColor: true };
        this.silhouette = {
            forceColor: true,
            color: [0.035, 0.063, 0.14, 1],
            localRects: new Float32Array(4),
            matrix: [1, 0, 0, 1, 0, 0],
        };
        this.primitiveColors = new Map([
            [BAR_BORDER, [0x23 / 255, 0x32 / 255, 0x3c / 255]],
            [BAR_EMPTY, [0x6a / 255, 0x58 / 255, 0x57 / 255]],
        ]);
        this.primitive = { matrix: [1, 0, 0, 1, 0, 0], color: [0, 0, 0, 1], params: [0, 0, 0, 0] };
        this.lineEndPoint = {};
        this.captureEntities = [];
        this.poseRecords = new WeakMap();
        this.presentation = createWorldPresentation();
        this.multiplayerMode = false;
        this.presentationState = null;
        this.presentationEpoch = 0;
        this.presentationTick = -1;
        this.presentationRevision = -1;
        this.presentationRate = 1;
        this.displayState = null;
        this.displaySource = null;
        this.villageFrameOffset = null;
        this.displayUnits = [];
        this.displayCarriers = [];
        this.displayNodes = [];
        this.displayShots = [];
        this.displayEffects = [];
        this.displayVillages = [];
        this.villagePoses = new Map();
        this.buildingPoses = [];
        this.displayVillageById = new Map();
        this.villageViews = new WeakMap();
        this.lastFrameNowMs = null;
        this.resourceFocus = null;
        this.planning = false;
        this.stats = { drawCalls: 0, visibleUnits: 0 };
        this.art = null;
        this.lighting = new BoardLighting(this.device);
        this.showcaseBoards = CONFIG.boards.map(board => this.prepareShowcaseBoard(board));
        canvas.addEventListener('webglcontextrestored', () => {
            if (this.device.state !== 'ready') return;
            this.lighting.resize(canvas.width, canvas.height);
            this.art?.unitLighting.restore();
            this.art?.giantLighting.restore();
        });
        this.ready = createArt(this.device, debug).then((art) => {
            this.art = art;
            this.paintFacility = createFacePainter(this.ctx, art.facilityFaces, project,
                (corner, u, v, color) => this.fillFacilityFace(corner, u, v, color));
            return this;
        });
        this.resize();
    }

    queuePose(source, type, prefix, identity, interval) {
        let record = this.poseRecords.get(source);
        if (!record) {
            record = {
                id: identity ?? (prefix ? prefix + source.id : 'village'),
                generation: 0,
                type,
                source,
            };
            this.poseRecords.set(source, record);
        }
        record.initialSource = interval?.initialSource;
        record.initialTimeMs = interval?.initialTimeMs;
        record.endTimeMs = interval?.endTimeMs;
        this.captureEntities.push(record);
    }

    invalidatePresentation() {
        this.presentationState = null;
        this.displaySource = null;
    }

    setWorld(state) {
        this.map = getWorldMap(state);
        const multiplayer = state.mode === 'multiplayer';
        if (this.multiplayerMode !== multiplayer) {
            this.multiplayerMode = multiplayer;
            this.presentation = createWorldPresentation(multiplayer);
            this.presentationRate = 1;
            this.invalidatePresentation();
        }
        this.openCampaign = !!state.openWorld;
        this.showFieldWork = this.openCampaign && rulesOf(state).roamingVillages && !multiplayer;
        this.openBoard = isOpenCampaign(state) ? this.map.boards[0] : null;
        if (this.openBoard && this.sceneryMap !== this.map) {
            this.sceneryMap = this.map;
            this.terrainPresentation = makeTerrainPresentation(this.map, this.viewport.projection);
            this.boardScenery = this.map.scenery.map((item) => ({
                kind: 'scenery', item, p: project(item.x, item.y),
            }));
            const definition = boardDefinition(state);
            const reserved = [
                ...(definition.starts ?? [definition.start]).map((p) => ({ ...p, clearance: 250 })),
                ...definition.portals.map((p) => ({ ...p, clearance: PORTAL.radius + 250 })),
                ...definition.strongholds.map((p) => ({ ...p, clearance: 350 })),
                ...definition.deposits.map((p) => ({ ...p, clearance: 100 })),
            ];
            const clearings = this.openCampaign ? surfaceDetailClearings(definition) : [];
            this.surfaceDetails = new SurfaceDetails(state.seed, this.openBoard.id, this.map, reserved, clearings);
        }
        this.campaignBoard = this.openCampaign || state.mode === 'campaign' ? getCampaignBoard(state) : null;
    }

    onScene(state, point) {
        if (this.openCampaign) return point.boardId == null || point.boardId === this.campaignBoard;
        return state.mode !== 'campaign' || getCampaignBoard(state, point.x) === this.campaignBoard;
    }

    // Authoritative visibility is still used for command validation, not for
    // deciding whether a delayed presentation track exists.
    sees(state, point) {
        return this.onScene(state, point) &&
            (!this.openCampaign || campaignVisible(state, point));
    }

    capture(state, tickTimeMs, reset = false, connection = null) {
        if (!state || !Number.isFinite(tickTimeMs)) return;
        this.setWorld(state);
        const discontinuity =
            reset || state !== this.presentationState || state.tick < this.presentationTick ||
            state.tick > this.presentationTick + 1 || this.campaignBoard !== this.presentationBoard;
        if (!discontinuity && state.tick === this.presentationTick) return;
        if (discontinuity) {
            this.presentationEpoch += 1;
            this.giantMotion.clear();
            this.mineLabelIds.clear();
            this.carrierLabelIds.clear();
            this.combatUntilMs = 0;
        }
        // The SDK captures field values synchronously. Stable entity descriptors carry no snapshot data.
        const entities = this.captureEntities;
        entities.length = 0;
        collectWorldPoses(state, discontinuity, (item) => this.onScene(state, item), this.queuePose.bind(this));
        const packet = {
            revision:this.presentationEpoch, sequence:state.tick, timeMs:state.elapsedMs || 0,
            mode:discontinuity ? 'reset' : 'continuous', entities,
        };
        if (this.multiplayerMode) {
            pinmoriMultiplayer.capturePresentation(this.presentation,packet,tickTimeMs,connection);
        } else {
            this.presentation.capture(packet,tickTimeMs);
        }
        this.presentationState = state;
        this.presentationBoard = this.campaignBoard;
        this.presentationTick = state.tick;
        this.presentationRevision = state.revision;
    }

    captureExpedition(state, packet, now, connection) {
        this.setWorld(state);
        if (packet.mode === 'reset') {
            this.giantMotion.clear();
            this.mineLabelIds.clear();
            this.carrierLabelIds.clear();
            this.combatUntilMs = 0;
        }
        if (this.multiplayerMode) {
            pinmoriMultiplayer.capturePresentation(this.presentation, packet, now, connection);
        } else {
            if (packet.mode === 'reset') this.presentationEpoch += 1;
            this.presentation.capture({ ...packet, revision: this.presentationEpoch }, now);
        }
        this.presentationState = state;
        this.presentationBoard = this.campaignBoard;
        this.presentationTick = state.tick;
        this.presentationRevision = state.revision;
    }

    displayFrame(state, options) {
        const frameNowMs = Number.isFinite(options.frameNowMs)
            ? options.frameNowMs
            : state.elapsedMs || 0;
        // Pausing freezes the visible playhead; only an explicit edit at the same tick
        // replaces the paused presentation. A final gameplay tick may still finish displaying.
        const paused = Boolean(options.paused) && state.status === 'playing';
        const reset =
            state !== this.presentationState ||
            state.tick < this.presentationTick ||
            (paused && state.tick === this.presentationTick && state.revision !== this.presentationRevision);
        if (!state.expeditionDisplay && (reset || this.presentationTick < 0)) this.capture(state, frameNowMs, true);
        // Standalone deterministic scene capture may not own a simloop callback.
        else if (!state.expeditionDisplay && state.tick !== this.presentationTick) this.capture(state, frameNowMs);
        const rate = paused ? 0 : options.speed || 1;
        if (rate !== this.presentationRate) {
            this.presentation.setRate(rate, frameNowMs);
            this.presentationRate = rate;
        }
        const frame = this.multiplayerMode
            ? pinmoriMultiplayer.readPresentation(this.presentation,frameNowMs,options.multiplayerConnection,{hidden:options.hidden})
            : this.presentation.frame(frameNowMs);
        this.presentedFrame = frame;
        this.lastFrameNowMs = frameNowMs;
        this.displayUnits.length =
            this.displayNodes.length =
            this.displayShots.length =
            this.displayEffects.length =
                0;
        this.displayCarriers.length = 0;
        this.displayVillages.length = 0;
        this.villagePoses.clear();
        this.buildingPoses.length = 0;
        this.displayVillageById.clear();
        const localId = state.id ?? 0;
        const localFaction = state.factionId ?? 0;
        const displayFaction = (id) => {
            if (!this.multiplayerMode || id == null) return id;
            if (id === localFaction) return 0;
            return MULTIPLAYER_PLAYER_FACTIONS.includes(id) ? 1 : id;
        };
        frame.forEach((model, id) => {
            // queuePose assigns a distinct leading character to each presentation kind.
            switch (id[0]) {
                case 'v': this.villagePoses.set(model.id, model); break;
                case 'b': this.buildingPoses.push([Number(id.slice(9, id.indexOf(':', 9))), model]); break;
                case 'u': this.displayUnits.push(model); break;
                case 'l': this.displayNodes.push(model); break;
                case 's': this.displayShots.push(model); break;
                case 'e': this.displayEffects.push(model); break;
            }
        });
        // Keep identity/lifetime distinct from fog. Observe and filter with the same
        // interpolated local village and units, once per frame, before color mapping.
        const visible = (point) => this.openCampaign ? this.campaignVisibility.sees(point) : this.onScene(state, point);
        if (this.openCampaign) this.campaignVisibility.begin(localId,this.villagePoses.get(localId),this.displayUnits);
        for (const items of [this.displayUnits, this.displayNodes, this.displayShots, this.displayEffects])
            retainVisible(items, visible);
        // Uncover the crate and its label as the ruined deck fades. Workers
        // and magnets can already claim it on the authoritative board.
        if (!this.reducedMotion) {
            for (const fx of this.displayEffects) {
                if (fx.type !== 'ic-collapse' || fx.ageMs >= COLLAPSE_DECK_END_MS) continue;
                retainVisible(this.displayNodes, node =>
                    !node.coreLoot || node.x !== fx.x || node.y !== fx.y);
            }
        }
        if (this.multiplayerMode) for (const items of [this.displayUnits, this.displayShots, this.displayEffects]) {
            for (let i = 0; i < items.length; i++) {
                const model = items[i];
                if (model.factionId == null) continue;
                const factionId = displayFaction(model.factionId);
                items[i] = { ...model, side: factionId === 0 ? 0 : 1, factionId };
            }
        }
        for (const unit of this.displayUnits)
            if (unit.side === 0 && unit.hp > 0 && unit.carry > 0) this.displayCarriers.push(unit);
        // Assemble villages and their facilities from the same borrowed presentation frame.
        for (const [id, pose] of this.villagePoses) {
            if (id !== localId && !visible(pose)) continue;
            let view = this.villageViews.get(pose);
            if (!view) {
                view = { buildings: [] };
                this.villageViews.set(pose, view);
            }
            view.buildings.length = 0;
            Object.assign(view, {
                id,
                base: pose,
                crest: pose.identity && insignia(pose.identity),
                factionId: displayFaction(pose.factionId),
                elapsedMs: frame.timeMs ?? state.elapsedMs,
                effects: this.displayEffects,
            });
            this.displayVillageById.set(id, view);
            this.displayVillages.push(view);
        }
        for (const [id, building] of this.buildingPoses)
            this.displayVillageById.get(id)?.buildings.push(building);
        const local = this.displayVillageById.get(localId);
        const base = local?.base ?? null;
        this.displaySource = state;
        this.displayState = {
            ...(state.world ?? state),
            // Copy the local village, not the first village on both peers.
            ...(state.world || state.expeditionDisplay ? state : state.villages?.[0]),
            localVillageId: localId,
            ...(this.multiplayerMode && { factionId: 0 }),
            base,
            buildings: local?.buildings ?? [],
            units: this.displayUnits,
            nodes: this.displayNodes,
            projectiles: this.displayShots,
            effects: this.displayEffects,
            villages: this.displayVillages,
            elapsedMs: frame.timeMs ?? state.elapsedMs,
        };
        return this.displayState;
    }

    buildView(state) {
        const frame = this.deckPickFrame;
        const drawn = frame.source === state;
        const view = drawn ? this.deckPickView : this.viewport;
        const base = drawn ? frame : state.base;
        const z = drawn ? frame.deckZ : this.getDeckHeight(state) + 0.2;
        return { view, base, z };
    }

    // Match picking to the displayed deck, even while the simulation turns.
    buildRectBounds(state, rect) {
        const { view, base, z } = this.buildView(state);
        const size = villageCellSize(base);
        const x = (rect.col - base.cols / 2) * size;
        const y = (rect.row - base.rows / 2) * size;
        const point = {};
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
        for (const dx of [0, rect.w * size]) {
            for (const dy of [0, rect.h * size]) {
                const world = localToWorld(base, x + dx, y + dy);
                view.worldToScreenInto(world.x, world.y, z, point);
                view.screenToClientInto(point.x, point.y, point);
                left = Math.min(left, point.x);
                top = Math.min(top, point.y);
                right = Math.max(right, point.x);
                bottom = Math.max(bottom, point.y);
            }
        }
        return { left, top, right, bottom };
    }

    screenToBuildCell(clientX, clientY, state) {
        const { view, base, z } = this.buildView(state);
        const screen = view.clientToScreenInto(clientX, clientY, {});
        const point = {};
        view.screenToGroundInto(screen.x, screen.y, point, { z });
        return { ...point, ...buildCell(base, point) };
    }

    focusVillage(state, { planning = false, area, targets = [] } = {}) {
        if (!state) return;
        state = this.displaySource === state && this.displayState?.base ? this.displayState : state;
        const { base } = state;
        const shape = villageBounds(base);
        const width = area?.width || this.viewport.width;
        const height = area?.height || this.viewport.height;
        const centerX = (area?.left || 0) + width / 2;
        const centerY = (area?.top || 0) + height / 2;
        if (area || planning || targets.length) {
            const corners = [
                project(base.x - shape.halfWidth, base.y - shape.halfHeight - 42, 0),
                project(base.x + shape.halfWidth, base.y + shape.halfHeight + 42, 0),
                project(
                    base.x + shape.halfWidth,
                    base.y - shape.halfHeight,
                    this.getDeckHeight(state) + 100,
                ),
                project(base.x - shape.halfWidth, base.y + shape.halfHeight + 42, 0),
                ...targets.map(({ x, y }) => project(x, y)),
            ];
            const left = Math.min(...corners.map((p) => p.x));
            const right = Math.max(...corners.map((p) => p.x));
            const top = Math.min(...corners.map((p) => p.y));
            const bottom = Math.max(...corners.map((p) => p.y));
            if (planning || targets.length) {
                const fit = Math.min((width - 40) / (right - left), (height - 40) / (bottom - top));
                // A hidden/tiny area can make fit non-positive; keep the
                // current zoom instead of poisoning the camera with it.
                if (Number.isFinite(fit) && fit > 0)
                    this.camera.zoom = targets.length
                        ? Math.min(this.camera.zoom, fit)
                        : clamp(fit, 0.44, 1.65);
            }
            const planeX =
                (left + right) / 2 - (centerX - this.viewport.width / 2) / this.camera.zoom;
            const planeY =
                (top + bottom) / 2 - (centerY - this.viewport.height / 2) / this.camera.zoom;
            const world = this.viewport.projection.groundInto(planeX, planeY, {});
            this.villageFrameOffset = { x: world.x - base.x, y: world.y - base.y };
            Object.assign(this.focusTarget, { x: world.x, y: world.y });
            Object.assign(this.camera, this.focusTarget);
            this.syncCamera();
        } else this.focus(base.x, base.y, true);
    }

    resourceMarkers(state, profileForPlayer) {
        const shown = this.displaySource === state ? this.displayState : null;
        if (!shown?.base || !this.art) return [];
        const markers = [];
        const inside = (p) =>
            p.x > 12 &&
            p.x < this.viewport.width - 12 &&
            p.y > 30 &&
            p.y < this.viewport.height - 20;
        if (profileForPlayer) {
            for (const player of (state.world ?? state).multiplayer?.players ?? []) {
                const village = shown.villages.find((entry) => entry.id === player.villageId);
                if (!village?.base || village.base.hp <= 0) continue;
                const profile = profileForPlayer(player.id);
                if (!profile) continue;
                const { x, y } = village.base;
                // Use the already visible, interpolated village; do not reveal a village through fog.
                const point = this.worldToScreen(x, y, this.getDeckHeight(village) + FACILITY_HEIGHTS.core + 36);
                if (inside(point)) markers.push({
                    ...point, id: 'player-tag:' + village.id, kind: 'player-tag', profile,
                    self: village.id === shown.localVillageId,
                });
            }
        }
        for (const village of shown.villages) {
            if (!village.crest || village.base.hp <= 0) continue;
            const { x, y, identity } = village.base;
            const p = this.worldToScreen(x, y, this.villageBarOffset(village) / PITCH_COS);
            p.y -= 5;
            if (inside(p)) markers.push({
                ...p, id: 'ic-tag:' + village.id, kind: 'ic-tag', identity, crest: village.crest,
            });
        }
        const target = getRegionalStronghold(state);
        if (target && !target.cleared && (!rulesOf(state).localRadar || campaignVisible(state, target))) {
            const actual = shown.villages.find((v) => v.id === target.id)?.base ?? target;
            const p = this.worldToScreen(actual.x, actual.y, 120);
            if (inside(p)) markers.push({ ...target, ...p, id: 'stronghold:' + target.boardId, kind: 'stronghold' });
        }
        const visibleMines = [];
        const point = this.projectedPoint;
        for (const portal of getWorldPortals(state)) {
            if (rulesOf(state).localRadar && !campaignVisible(state, portal)) continue;
            const p = this.worldToScreen(portal.x, portal.y, 40);
            if (inside(p)) markers.push({ id: `portal:${portal.to}`, kind: 'portal', ...p, to: portal.to, locked: portal.locked });
        }
        for (const node of shown.nodes) {
            if (node.deposit === undefined || !hasSalvage(node)) continue;
            // The label clears the atlas badge even on the taller stacked crate.
            const badgeTop = this.depositBadgeHeight(node) + 8;
            this.viewport.worldToScreenInto(node.x, node.y, badgeTop / PITCH_COS, point);
            point.y -= 2;
            if (!inside(point)) continue;
            const dx = node.x - shown.base.x;
            const dy = node.y - shown.base.y;
            visibleMines.push({ id: node.id, node, x: point.x, y: point.y,
                distanceSquared: dx * dx + dy * dy });
        }
        const limit = this.resourceFocus === 'parts' ? 10 : 4;
        for (const { node, x, y } of selectNearestMarkers(visibleMines, limit, this.mineLabelIds))
            markers.push({ id: `parts:${node.id}`, kind: 'parts', x, y, amount: node.parts });
        const visibleCarriers = [];
        for (const unit of this.displayCarriers) {
            if (this.quietLoot) break;
            const p = this.worldToScreen(unit.x, unit.y, (unit.z ?? 0) + (41 + 7) / PITCH_COS);
            p.y -= 2;
            if (inside(p))
                visibleCarriers.push({ id: unit.id, unit, x: p.x, y: p.y,
                    distanceSquared: (unit.x - shown.base.x) ** 2 + (unit.y - shown.base.y) ** 2 });
        }
        const carryLimit = this.resourceFocus === 'parts' ? 8 : 2;
        for (const { unit, x, y } of selectNearestMarkers(visibleCarriers, carryLimit, this.carrierLabelIds))
            markers.push({ id: `carry:${unit.id}`, kind: 'carry', x, y, amount: unit.carry });
        const deck = this.getDeckHeight(shown);
        for (const building of shown.buildings) {
            // 전류 공급 표시는 전류를 눌러 보거나 시설을 놓을 때만 띄운다.
            if (this.resourceFocus !== 'energy' && !this.planning) break;
            if (building.progress < 1 || !['core', 'generator'].includes(building.type)) continue;
            const {x:wx,y:wy} = getBuildingPosition(shown.base,building,this.buildingPoint);
            const p = this.worldToScreen(wx, wy, deck + FACILITY_HEIGHTS[building.type] * facilityScale(shown.base) + 38);
            if (inside(p))
                markers.push({
                    id: `energy:${building.id}`,
                    kind: 'energy',
                    ...p,
                    rate: getBuildingPowerPerSecond(building),
                    full: state.resources.energy >= state.energyCap,
                });
        }
        // 같은 자리에 겹치는 입고 알림은 합쳐서 하나만 띄운다.
        const deposits = [];
        for (const fx of shown.effects) {
            if (fx.type !== 'deposit' || !(fx.value > 0)) continue;
            if (this.showFieldWork && fx.side) continue;
            const lift = this.reducedMotion ? 0 : (fx.ageMs / fx.durationMs) * 35;
            const p = this.worldToScreen(fx.x, fx.y, 110 + lift);
            if (!inside(p)) continue;
            const near = this.quietLoot ? deposits[0] : deposits.find((d) => Math.hypot(d.x - p.x, d.y - p.y) < 48);
            if (near) near.amount += fx.value;
            else deposits.push({ id: `deposit:${fx.id}`, kind: 'deposit', ...p, amount: fx.value });
        }
        markers.push(...deposits);
        if (this.openCampaign) {
            const hostile = shown.units.find((unit) => unit.side === 1 && unit.hp > 0 && unit.id === state.order.targetId);
            if (hostile) {
                const point = orderedPart(hostile, state.order);
                const p = this.worldToScreen(point.x, point.y, (point.z ?? 0) + 64 * unitBodyScale(unitLevelOf(hostile), hostile.boss));
                if (inside(p)) markers.push({ id: 'enemy:' + hostile.id, kind: 'enemy-level', ...p, type: hostile.type, giant: hostile.boss ? giantId(hostile) : null, level: unitLevelOf(hostile) });
            }
        }
        return markers;
    }

    graphicsRecovery() {
        const { losses, restores, restoreFailures, gpuTextureBytes } = this.device.stats;
        return {
            state: this.device.state,
            contextState: this.ctx.state,
            nativeContextLost: this.device.gl.isContextLost(),
            failure: this.device.failure,
            retainImagePixels: this.device.retainImagePixels,
            losses,
            restores,
            restoreFailures,
            gpuTextureBytes,
        };
    }

    resize() {
        const box = this.canvas.getBoundingClientRect();
        const wasNarrow = this.narrow;
        const width = Math.max(1, box.width);
        const height = Math.max(1, box.height);
        const dpr = Math.min(1.75, globalThis.devicePixelRatio || 1);
        this.narrow = width < 690;
        if (wasNarrow !== this.narrow) {
            this.camera.zoom = this.narrow ? 0.79 : 1.02;
            if (this.narrow && this.camera.x === initialCenter.x) {
                this.camera.x = 499;
                this.focusTarget.x = 499;
            }
        }
        this.viewport
            .setViewport({ width, height, dpr, left: box.left, top: box.top })
            .resizeCanvas(this.canvas);
        this.lighting.resize(this.canvas.width, this.canvas.height);
        this.syncCamera();
    }

    syncCamera() {
        // Booting inside a hidden (0×0) showcase panel can leave a
        // non-positive zoom; GameKit's setCamera throws on that and would
        // kill the boot. Fall back to the default framing zoom until a
        // resize with a real size recomputes it.
        if (!Number.isFinite(this.camera.zoom) || this.camera.zoom <= 0)
            this.camera.zoom = this.narrow ? 0.79 : 1.02;
        const plane = project(this.camera.x, this.camera.y);
        this.viewport.setCamera({ x: plane.x, y: plane.y, zoom: this.camera.zoom });
    }

    worldToScreen(x, y, z = 0) {
        return this.viewport.worldToScreenInto(x, y, z, {});
    }

    pickHostile(state, clientX, clientY) {
        const drawn = this.deckPickFrame;
        const shown = this.displayState;
        if (drawn.source !== state || this.displaySource !== state || drawn.timeMs !== shown?.elapsedMs)
            return null;
        const view = this.deckPickView;
        let nearest = null, part, best = Infinity;
        const visit = (model) => {
            if (model.hp <= 0) return;
            // Draw order is depth-sorted. Keep the physical index, not the
            // array index, when a coil turns its tail in front of its head.
            const links = model.boss && this.giantMotion.get(model.id)?.links;
            if (links) {
                for (const { link } of links) {
                    const pixel = view.worldToScreenInto(link.x,link.y,link.z,{});
                    const d = Math.hypot(pixel.x-clientX,pixel.y-clientY);
                    if (d < Math.max(18,10*link.size*view.camera.zoom) && d < best) {
                        best = d;
                        nearest = model;
                        part = link.part;
                    }
                }
                return;
            }
            const height = model.isCore ? 28 : (model.z ?? 0) + (model.boss ? 0 : 12);
            const p = view.worldToScreenInto(model.x, model.y, height, {});
            const bodyTop = model.boss || unitLevelOf(model) > 1 ? (SPECIAL_ART[model.type]?.top ?? 46) * unitScale(model) * view.camera.zoom : 0;
            const distance = Math.hypot(p.x - clientX, clamp(clientY, p.y - bodyTop, p.y) - clientY);
            if (distance < Math.max(22, model.radius * view.camera.zoom) && distance < best) {
                best = distance;
                nearest = model;
                part = undefined;
            }
        };
        for (const unit of shown.units) if (unit.side === 1) visit(unit);
        for (const village of shown.villages) if (village.id !== shown.localVillageId) visit(village.base);
        if (!nearest) return null;
        const target = nearest.isCore
            ? state.villages.find((v) => v.base.id === nearest.id)?.base
            : state.units.find((u) => u.id === nearest.id);
        if (!target || target.hp <= 0 || !this.sees(state, target)) return null;
        if (part == null) return target;
        const body = part === 0 ? target : target.chain?.[part - 1];
        return body ? { ...target, x: body.x, y: body.y, part } : null;
    }

    screenToWorld(clientX, clientY, z = 0) {
        const screen = this.viewport.clientToScreenInto(clientX, clientY, {});
        const world = {};
        this.viewport.screenToGroundInto(screen.x, screen.y, world, { z });
        return world;
    }

    villageLift(state) {
        const { base, elapsedMs = 0 } = state;
        return Number.isFinite(base.jump?.startedMs) ? VillageJump.offset(base.jump, elapsedMs) : 0;
    }

    getDeckHeight(state) {
        const { base, elapsedMs = 0 } = state;
        const deck = VillageJump.deckHeight(base);
        if (Number.isFinite(base.jump?.startedMs)) return deck + this.villageLift(state);
        const squash = Number.isFinite(base.jumpAim?.startedMs) && !this.planning
            ? 0.25 + 0.75 * VillageJump.charge(elapsedMs - base.jumpAim.startedMs + VILLAGE_JUMP.minChargeMs) : 0;
        return deck - squash * VILLAGE_JUMP.squash + (base.moving ? Math.cos(elapsedMs / 56) * 1.35 : 0);
    }

    focusPortalArrival(base) {
        // Show the nearest fork and both sides without changing the player's zoom.
        let nearest = Infinity;
        let target = base;
        for (const item of [...(this.map.terrainWalls ?? []), ...this.map.landmarks]) {
            if (item.returnTo == null) continue;
            const x = item.r ? item.x : item.x + item.w / 2;
            const y = item.r ? item.y : item.y + item.h / 2;
            const distance = Math.hypot(x - base.x, y - base.y);
            if (distance >= nearest) continue;
            nearest = distance;
            target = { x: base.x + (x - base.x) / 3, y: base.y + (y - base.y) / 3 };
        }
        this.focus(target.x, target.y, true);
        if (target !== base) this.arrival = { x: base.x, y: base.y };
    }

    focus(x, y, instant = false) {
        this.arrival = null;
        const board = this.campaignBoard == null ? null : this.openCampaign ? this.map.boards[0] : CONFIG.boards[this.campaignBoard];
        this.focusTarget.x = clamp(x, board?.x ?? 0, board ? board.x + board.w : this.map.width);
        this.focusTarget.y = clamp(y, -130, this.map.height + 60);
        if (instant) {
            Object.assign(this.camera, this.focusTarget);
            this.syncCamera();
        }
    }

    pan(dx, dy) {
        const from = this.viewport.projection.groundInto(0, 0, {});
        const to = this.viewport.projection.groundInto(
            -dx / this.camera.zoom,
            -dy / this.camera.zoom,
            {},
        );
        this.focus(this.camera.x + to.x - from.x, this.camera.y + to.y - from.y, true);
    }

    zoomBy(factor, clientX, clientY) {
        if (!Number.isFinite(factor) || factor <= 0) return;
        const x = Number.isFinite(clientX) ? clientX : this.viewport.left + this.viewport.width / 2;
        const y = Number.isFinite(clientY) ? clientY : this.viewport.top + this.viewport.height / 2;
        const before = this.screenToWorld(x, y);
        this.camera.zoom = clamp(this.camera.zoom * factor, Math.min(0.44, this.camera.zoom), 1.65);
        this.syncCamera();
        const after = this.screenToWorld(x, y);
        this.focus(this.camera.x + before.x - after.x, this.camera.y + before.y - after.y, true);
    }

    updateCamera(state, { follow, frameTimeMs, growthOpen }) {
        if (this.arrival) {
            if (follow && !growthOpen && state.base.x === this.arrival.x && state.base.y === this.arrival.y)
                return;
            this.arrival = null;
        }
        if (follow && growthOpen && this.villageFrameOffset) {
            this.camera.x = state.base.x + this.villageFrameOffset.x;
            this.camera.y = state.base.y + this.villageFrameOffset.y;
            Object.assign(this.focusTarget, { x: this.camera.x, y: this.camera.y });
            this.syncCamera();
            return;
        }
        if (follow) {
            let lead = this.narrow ? 112 : 240;
            if (this.narrow && state.base.compactGrid) {
                // Give the growing deck the horizontal space previously used for look-ahead.
                const { halfWidth, halfHeight } = villageShape(state.base);
                const room = this.viewport.width / (2 * this.camera.zoom) - Math.hypot(halfWidth, halfHeight);
                lead = clamp(room / YAW_COS, -10, lead);
            }
            this.focus(state.base.x + lead, state.base.y - 10);
        }
        const target = project(this.focusTarget.x, this.focusTarget.y);
        this.viewport.follow(target.x, target.y, clamp(frameTimeMs || 16, 0, 60), 130);
        this.viewport.projection.groundInto(
            this.viewport.camera.x,
            this.viewport.camera.y,
            this.camera,
        );
    }

    visible(x, y, margin = 80) {
        const scale = this.camera.zoom;
        const camera = this.viewport.camera;
        return (
            Math.abs(x - camera.x) <= this.viewport.width / (2 * scale) + margin &&
            Math.abs(y - camera.y) <= this.viewport.height / (2 * scale) + margin
        );
    }

    visibleSegment(from, to, margin = 32) {
        const camera = this.viewport.camera;
        const zoom = this.camera.zoom;
        const halfWidth = this.viewport.width / (2 * zoom) + margin;
        const halfHeight = this.viewport.height / (2 * zoom) + margin;
        return Math.min(from.x, to.x) <= camera.x + halfWidth &&
            Math.max(from.x, to.x) >= camera.x - halfWidth &&
            Math.min(from.y, to.y) <= camera.y + halfHeight &&
            Math.max(from.y, to.y) >= camera.y - halfHeight;
    }

    spriteUV(sprite, region) {
        const { source } = sprite;
        let uv = this.spriteCoordinates.get(sprite);
        if (!uv) {
            const [sx, sy, sw, sh] = source ?? [0, 0, region.width, region.height];
            const { width: atlasWidth, height: atlasHeight } = region.atlas;
            uv = new Float32Array([
                (region.x + sx) / atlasWidth, (region.y + sy) / atlasHeight,
                sw / atlasWidth, sh / atlasHeight,
            ]);
            this.spriteCoordinates.set(sprite, uv);
        }
        return uv;
    }

    // Project the current animation silhouette onto the board. This quad
    // shares both the unit texture and the existing vector submission.
    drawUnitShadow({ pose, p, item }) {
        if (pose.rig) return giantShadow(this, pose, item, p);
        const { sprite, magnitude, squash } = pose;
        const { matrix, localRects } = this.silhouette;
        const height = Math.max(0, item.z ?? 0);
        const scale = magnitude * squash;
        const sy = magnitude / squash;
        matrix[0] = scale;
        matrix[1] = 0;
        matrix[2] = -0.42 * sy;
        matrix[3] = -0.28 * sy;
        matrix[4] = p.x + height * 0.24;
        matrix[5] = p.y + height * 0.16;
        localRects[0] = sprite.left;
        localRects[1] = sprite.top;
        localRects[2] = sprite.w;
        localRects[3] = sprite.h;
        this.silhouette.uvRects = this.spriteUV(sprite, sprite.region);
        this.silhouette.layer = sprite.region.layer;
        this.silhouette.alpha = 0.32 / (1 + height / 42);
        this.ctx.drawQuads(this.silhouette);
    }

    sprite(name, x, y, scaleX = 1, scaleY = scaleX, flip = false, tilt = 0) {
        const sprite = typeof name === 'string' ? this.art.sprites[name] : name;
        if (!sprite) return;
        const { left, top, w, h, source, region = this.art.region } = sprite;
        const transformed = flip || tilt;
        const localX = (transformed ? 0 : x) + left * scaleX;
        const localY = (transformed ? 0 : y) + top * scaleY;
        const width = w * scaleX;
        const height = h * scaleY;
        const ctx = this.ctx;
        if (ctx.forceColor !== null || ctx.filter !== 'none') {
            if (transformed) {
                ctx.save();
                ctx.translate(x, y);
                if (tilt) ctx.rotate(tilt);
                if (flip) ctx.scale(-1, 1);
            }
            ctx.drawRegion(region, localX, localY, width, height, { source });
            if (transformed) ctx.restore();
            return;
        }
        const uv = this.spriteUV(sprite, region);
        const quad = this.spriteQuad;
        const rect = quad.localRects;
        rect[0] = localX;
        rect[1] = localY;
        rect[2] = width;
        rect[3] = height;
        quad.layer = region.layer;
        quad.filter = region.filter;
        quad.uvRects = uv;
        quad.alpha = ctx.globalAlpha;
        quad.matrix = undefined;
        if (transformed) {
            const cos = tilt ? Math.cos(tilt) : 1;
            const sin = tilt ? Math.sin(tilt) : 0;
            const sign = flip ? -1 : 1;
            const matrix = this.spriteMatrix;
            matrix[0] = sign * cos;
            matrix[1] = sign * sin;
            matrix[2] = -sin;
            matrix[3] = cos;
            matrix[4] = x;
            matrix[5] = y;
            quad.matrix = matrix;
        }
        ctx.drawQuads(quad);
    }

    fill(pts, color) {
        this.painter.poly(
            pts.map(({ x, y }) => [x, y]),
            color,
        );
    }

    line(x1, y1, x2, y2, color, width) {
        this.painter.line(x1, y1, x2, y2, width, color);
    }

    deckProject(pose,x,y,z=0,out={}) {
        const dx=x-pose.x,dy=y-pose.y;
        return project(pose.x+dx*pose.c-dy*pose.s,pose.y+dx*pose.s+dy*pose.c,z+(pose.lift ?? 0),out);
    }

    // These solid marks use the same analytic primitives as VectorContext's path API.
    primitivePaint(color, alpha = this.ctx.globalAlpha) {
        const ctx = this.ctx;
        if (ctx.meshRenderer || ctx.forceColor !== null || ctx.filter !== 'none' || !ctx.vector?.drawPrimitive) return false;
        let rgb = this.primitiveColors.get(color);
        if (!rgb) {
            if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return false;
            const hex = Number.parseInt(color.slice(1), 16);
            rgb = [(hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
            this.primitiveColors.set(color, rgb);
        }
        this.setPrimitivePaint(rgb, alpha);
        return true;
    }

    setPrimitivePaint(rgb, alpha) {
        const out = this.primitive.color;
        out[0] = rgb[0];
        out[1] = rgb[1];
        out[2] = rgb[2];
        out[3] = alpha;
    }

    submitFilledPrimitive(kind, x, y, halfWidth, halfHeight, transform) {
        if (!halfWidth || !halfHeight) return;
        const { a, b, c, d, e, f } = transform;
        const { matrix, params } = this.primitive;
        matrix[0] = a * halfWidth;
        matrix[1] = b * halfWidth;
        matrix[2] = c * halfHeight;
        matrix[3] = d * halfHeight;
        matrix[4] = a * x + c * y + e;
        matrix[5] = b * x + d * y + f;
        params[0] = kind;
        params[1] = params[2] = params[3] = 0;
        this.ctx.vector.drawPrimitive(this.primitive);
    }

    // Rounded machine parts are drawn in world space. An analytic ellipse
    // needs two triangles regardless of how many rivets turn with the hull.
    solidDisc(x, y, radius, color, height = radius) {
        if (this.worldTransform && this.primitivePaint(color))
            this.submitFilledPrimitive(0, x, y, radius, height, this.worldTransform);
        else this.painter.ellipse(x, y, radius, height, color);
    }

    // Each side of a projected box is still a parallelogram. Submit its
    // half-axes in the same vector stream as our lines and health bars.
    fillFacilityFace(corner, u, v, color) {
        if (!this.worldTransform || !this.primitivePaint(color)) return false;
        const { a, b, c, d, e, f } = this.worldTransform;
        const { matrix, params } = this.primitive;
        const ux = (u[0] - corner[0]) / 2, uy = (u[1] - corner[1]) / 2;
        const vx = (v[0] - corner[0]) / 2, vy = (v[1] - corner[1]) / 2;
        const x = (u[0] + v[0]) / 2, y = (u[1] + v[1]) / 2;
        matrix[0] = a * ux + c * uy;
        matrix[1] = b * ux + d * uy;
        matrix[2] = a * vx + c * vy;
        matrix[3] = b * vx + d * vy;
        matrix[4] = a * x + c * y + e;
        matrix[5] = b * x + d * y + f;
        params[0] = 1;
        params[1] = params[2] = params[3] = 0;
        this.ctx.vector.drawPrimitive(this.primitive);
        return true;
    }

    submitSolidLine(from, to, size, transform) {
        const { a, b, c, d, e, f } = transform ?? this.ctx.getTransform();
        const ax = a * from.x + c * from.y + e;
        const ay = b * from.x + d * from.y + f;
        const bx = a * to.x + c * to.y + e;
        const by = b * to.x + d * to.y + f;
        const dx = bx - ax;
        const dy = by - ay;
        const length = Math.hypot(dx, dy);
        if (!length) return;
        const width = size * Math.max(Math.hypot(a, b), Math.hypot(c, d));
        const half = length / 2;
        const { matrix, params } = this.primitive;
        matrix[0] = (dx / length) * half;
        matrix[1] = (dy / length) * half;
        matrix[2] = (-dy / length) * width / 2;
        matrix[3] = (dx / length) * width / 2;
        matrix[4] = (ax + bx) / 2;
        matrix[5] = (ay + by) / 2;
        params[0] = 2;
        params[1] = 1;
        params[2] = width;
        params[3] = 0;
        this.ctx.vector.drawPrimitive(this.primitive);
    }

    polyWorld(points, color, pose = null) {
        // VectorContext consumes the fan into its vertex stream before returning.
        const fan = (this.polygonFans[points.length] ??= Array.from(
            { length: points.length },
            () => [0, 0],
        ));
        for (let i = 0; i < points.length; i++) {
            const [x, y, z] = points[i];
            const point = pose ? this.deckProject(pose,x,y,z,this.projectedPoint) : project(x, y, z, this.projectedPoint);
            fan[i][0] = point.x;
            fan[i][1] = point.y;
        }
        this.ctx.fillTriangleFan(fan, color);
    }

    lineWorld(points, color, size, pose = null, transform = null) {
        const ctx = this.ctx;
        const [x, y, z] = points[0];
        const point = pose ? this.deckProject(pose,x,y,z,this.projectedPoint) : project(x, y, z, this.projectedPoint);
        if (points.length === 2 && ctx.lineCap === 'butt' && !ctx.getLineDash().length && this.primitivePaint(color)) {
            const [tx, ty, tz] = points[1];
            const end = pose ? this.deckProject(pose,tx,ty,tz,this.lineEndPoint) : project(tx,ty,tz,this.lineEndPoint);
            this.submitSolidLine(point, end, size, transform);
            return;
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = size;
        ctx.beginPath();
        ctx.moveTo(point.x, point.y);
        for (let i = 1; i < points.length; i++) {
            const vertex = points[i];
            if(pose)this.deckProject(pose,vertex[0],vertex[1],vertex[2],point);
            else project(vertex[0], vertex[1], vertex[2], point);
            ctx.lineTo(point.x, point.y);
        }
        ctx.stroke();
    }

    worldRect(left, top, right, bottom, z, color, pose = null) {
        this.polyWorld(
            [
                [left, top, z],
                [right, top, z],
                [right, bottom, z],
                [left, bottom, z],
            ],
            color, pose,
        );
    }

    projectGeometry(points, pose = null) {
        return points.map(([x, y, z]) => pose ? this.deckProject(pose, x, y, z) : project(x, y, z));
    }

    projectPolygon(points, pose = null) {
        return this.projectGeometry(points, pose).map(({ x, y }) => [x, y]);
    }

    projectRect(left, top, right, bottom, z, pose = null) {
        return this.projectPolygon([
            [left, top, z], [right, top, z], [right, bottom, z], [left, bottom, z],
        ], pose);
    }

    drawProjectedLine(points, color, width) {
        const ctx = this.ctx;
        if (points.length === 2 && ctx.lineCap === 'butt' && !ctx.getLineDash().length && this.primitivePaint(color)) {
            this.submitSolidLine(points[0], points[1], width, this.worldTransform);
            return;
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
        ctx.stroke();
    }

    ring(x, y, radius, color, width, dashed = false, z = 0) {
        const point = project(x, y, z);
        const ctx = this.ctx;
        ctx.save();
        ctx.translate(point.x, point.y);
        ctx.scale(1, PITCH_SIN);
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        if (dashed) ctx.setLineDash([radius / 12, radius / 20]);
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, TAU);
        ctx.stroke();
        ctx.restore();
    }

    drawShowcaseFloor(state) {
        const { viewport, lighting } = this;
        for (const board of this.showcaseBoards) {
            if (this.campaignBoard != null && board.id !== this.campaignBoard) continue;
            for (const tile of board.tiles) {
                if (this.visible(tile.center.x, tile.center.y, tile.margin))
                    lighting.submit(tile.surface, 1, viewport.camera.zoom);
            }
        }
        lighting.draw(viewport, state.base, this.reducedMotion ? [] : state.effects);
        for (const board of this.showcaseBoards) {
            if (this.campaignBoard != null && board.id !== this.campaignBoard) continue;
            if (!this.visible(board.center.x, board.center.y, board.margin)) continue;
            for (const edge of board.sides) this.ctx.fillTriangleFan(edge, '#112d3b');
            this.drawProjectedLine(board.rim, '#cfac66', 3);
            this.drawProjectedLine(board.inlay, '#6b9785', 2);
            for (const p of board.mounts) {
                this.ring(p.x, p.y, 19, '#173c43', 11);
                this.ring(p.x, p.y, 21, '#e9ba6a', 5);
                this.ring(p.x, p.y, 24, '#f9dfa0', 1.4);
            }
        }
    }

    prepareShowcaseBoard({ id, x, y, w, h }) {
        const tiles = [];
        // Each demonstration board has six columns and five rows.
        const step = w / 6;
        for (let v = y; v < y + h; v += step) for (let u = x; u < x + w; u += step) {
            tiles.push({
                center: project(u + step / 2, v + step / 2),
                margin: step,
                surface: this.lighting.tile(id, u, v, step),
            });
        }
        const corners = inset => [[x+inset,y+inset,0],[x+w-inset,y+inset,0],
            [x+w-inset,y+h-inset,0],[x+inset,y+h-inset,0],[x+inset,y+inset,0]];
        const outline = corners(0);
        return {
            id, tiles, center: project(x+w/2,y+h/2), margin: Math.hypot(w,h)/2 + 24,
            sides: [2,3].map(i => {
                const a=outline[i], b=outline[i+1];
                return this.projectPolygon([a,b,[b[0],b[1],-20],[a[0],a[1],-20]]);
            }),
            rim: this.projectGeometry(corners(4)),
            inlay: this.projectGeometry(corners(18)),
            mounts: corners(60).slice(0,4).map(([x,y])=>({x,y})),
        };
    }

    // Light the visible substrate first. Draw clipped terrain and scenery
    // in the original vector batch so fog and painter order stay authoritative.
    drawBoardFloor(state) {
        const view=this.viewport, camera=view.camera, halfX=view.width/(2*camera.zoom), halfY=view.height/(2*camera.zoom);
        const corners=[[-halfX,-halfY],[-halfX,halfY],[halfX,-halfY],[halfX,halfY]]
            .map(([x,y])=>view.projection.groundInto(camera.x+x,camera.y+y,{}));
        const step=OPEN_WORLD.fogCell;
        const loX=Math.max(0,Math.floor(Math.min(...corners.map(p=>p.x))/step)*step-step);
        const loY=Math.max(0,Math.floor(Math.min(...corners.map(p=>p.y))/step)*step-step);
        const hiX=Math.min(this.map.width,Math.ceil(Math.max(...corners.map(p=>p.x))/step)*step+step);
        const hiY=Math.min(this.map.height,Math.ceil(Math.max(...corners.map(p=>p.y))/step)*step+step);
        const geometry = this.prepareBoardFloor(loX, loY, hiX, hiY);
        // The inverse-projected viewport bounds include large off-screen corners.
        // Keep a small overlap margin for partially covered edge pixels.
        const extentX = halfX + step * (YAW_COS + YAW_SIN) / 2 + 2;
        const extentY = halfY + step * (YAW_COS + YAW_SIN) * PITCH_SIN / 2 + 2;
        for (const tile of geometry.tiles) {
            const { x, y } = tile.projectedCenter;
            if (Math.abs(x - camera.x) > extentX || Math.abs(y - camera.y) > extentY) continue;
            const light = this.boardSurfaceLight(state, tile.center);
            if (!light) continue;
            this.lighting.submit(tile.surface, light, camera.zoom);
        }
        this.lighting.draw(view, state.base, this.reducedMotion ? [] : state.effects);
        for (const tile of geometry.tiles) {
            if (!tile.terrain.length) continue;
            const { x, y } = tile.projectedCenter;
            if (Math.abs(x - camera.x) > extentX || Math.abs(y - camera.y) > extentY) continue;
            const light = this.boardSurfaceLight(state, tile.center);
            if (!light) continue;
            this.ctx.globalAlpha = light;
            for (const terrain of tile.terrain) {
                this.ctx.fillTriangleFan(terrain.face, terrain.color);
            }
        }
        // Paint the world-projected surface parts before actors so units can cross them.
        let visibleDetails=0;
        for (const item of this.surfaceDetails.inBounds({loX,loY,hiX,hiY})) {
            if (this.map.terrainWalls?.some((wall) => distanceToTerrainRect(item, wall) < 80) ||
                this.map.terrainBridges?.some((deck) => distanceToTerrainRect(item, deck) < 80)) continue;
            const light = this.boardSurfaceLight(state, item);
            if (!light) continue;
            const p=project(item.x,item.y);
            if (!this.visible(p.x,p.y,100)) continue;
            this.ctx.globalAlpha = light === 1 ? 1 : 0.38;
            this.sprite(`surface:${item.asset}`, p.x, p.y, item.scale);
            visibleDetails++;
        }
        this.visibleSurfaceDetails=visibleDetails;
        this.ctx.globalAlpha=1;
    }

    prepareBoardFloor(loX, loY, hiX, hiY) {
        const cached = this.boardFloorGeometry;
        const sameBoard = cached?.board === this.openBoard && cached.map === this.map;
        if (sameBoard && cached.loX === loX && cached.loY === loY && cached.hiX === hiX && cached.hiY === hiY) return cached;
        const step = OPEN_WORLD.fogCell;
        const tiles = [];
        for (let y = loY; y < hiY; y += step) for (let x = loX; x < hiX; x += step) {
            // Reuse the overlapping rows of the previous view, never its fog state.
            if (sameBoard && x >= cached.loX && x < cached.hiX && y >= cached.loY && y < cached.hiY) {
                const row = (y - cached.loY) / step;
                tiles.push(cached.tiles[row * cached.columns + (x - cached.loX) / step]);
                continue;
            }
            tiles.push({
                center: { x: x + step / 2, y: y + step / 2 },
                projectedCenter: project(x + step / 2, y + step / 2),
                surface: this.lighting.tile(this.openBoard.id, x, y, step),
                terrain: terrainTile(this.terrainPresentation, x, y, step, (points) => this.projectPolygon(points)),
            });
        }
        // Only retain tiles in the current quantized view. Fog is evaluated at draw time.
        const floor = {
            loX, loY, hiX, hiY, board: this.openBoard, map: this.map, tiles,
            columns: Math.ceil((hiX - loX) / step),
        };
        this.boardFloorGeometry = floor;
        return floor;
    }

    boardSurfaceLight(state, point) {
        if (this.campaignVisibility.sees(point)) return 1;
        return campaignDiscovered(state, point.x, point.y) ? 0.5 : 0;
    }

    drawCircuitLane(state, now) {
        const lane = getCircuitLane(this.displaySource);
        const station = getChargingPad(this.displaySource);
        if (!station) return;
        const glow = this.reducedMotion ? 0.8 : 0.8 + 0.2 * Math.cos(now / 350);
        if (lane) this.drawLaneArrows(state, lane, glow);
        const { x, y, radius: r } = station;
        const center = project(x, y);
        const light = this.campaignVisibility.sees(station) ? 1 : 0;
        if (light && this.visible(center.x, center.y, r)) {
            this.ctx.globalAlpha = light;
            this.ring(x, y, r, '#124452', 8);
            this.ring(x, y, r, cyan, 3);
            this.ring(x, y, r - 10, '#70eadd', 3, true);
            this.fxGlow('mintGlow', center.x, center.y, r, glow * 0.55, PITCH_SIN);
            this.sprite('energyMark', center.x, center.y, 2);
            for (const sign of [-1, 1]) {
                const light = project(x, y + sign * r);
                this.sprite('energyMark', light.x, light.y, 1.2);
            }
        }
        this.ctx.globalAlpha = 1;
    }

    drawLaneArrows(state, lane, glow) {
        const { start, end, radius, station } = lane;
        const step = 100;
        const angle = Math.atan2(-YAW_SIN * PITCH_SIN, YAW_COS);
        // Copper dots mark the real edges. Two opposing chevrons show that return trips count.
        for (let x = start.x + step / 2; x < end.x; x += step) {
            const point = project(x, start.y);
            if (!this.visible(point.x, point.y, radius)) continue;
            for (const sign of [-1, 1]) {
                const y = start.y + sign * radius;
                const edge = project(x, y);
                const light = this.boardSurfaceLight(state, { x, y });
                if (!light || !this.visible(edge.x, edge.y, 20)) continue;
                this.ctx.globalAlpha = light * 0.85;
                this.sprite('laneTrace', edge.x, edge.y, 1.5, 0.85, false, angle);
            }
            if (Math.abs(x - station.x) < station.radius || !this.visible(point.x, point.y, 24)) continue;
            const light = this.boardSurfaceLight(state, { x, y: start.y });
            if (!light) continue;
            this.ctx.globalAlpha = light * glow;
            this.sprite('laneBoost', point.x, point.y, 1, 1, false, angle);
        }
    }

    drawCampaignPortal(portal) {
        const p=project(portal.x,portal.y);
        if(!this.visible(p.x,p.y,PORTAL.radius*2))return;
        const {x,y}=portal,r=PORTAL.radius,pad=r*1.15;
        this.worldRect(x-pad,y-pad,x+pad,y+pad,0,'#183b50');
        this.worldRect(x-pad+6,y-pad+6,x+pad-6,y+pad-6,0,'#25606b');
        this.lineWorld([[x-pad,y-pad,0],[x+pad,y-pad,0],[x+pad,y+pad,0],[x-pad,y+pad,0],[x-pad,y-pad,0]],'#9ccbc3',3);
        for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]]) {
            const px=x+dx*pad,py=y+dy*pad;
            this.worldRect(px-12,py-12,px+12,py+12,0,'#b78143');
            this.worldRect(px-9,py-9,px+9,py+9,2,'#ffde8e');
            const led=project(px,py,3);
            this.fxGlow('mintGlow',led.x,led.y,24,0.86,0.7);
            this.painter.circle(led.x,led.y,4,'#e1fffc');
        }
        this.sprite('mintGlow',p.x,p.y,r/16,r/23);
        this.ring(x,y,r+5,'#123e59',10);
        this.ring(x,y,r,'#a9e9ff',5);
        this.ring(x,y,r*.73,'#a9e9ff',2.5,true);
        this.ring(x,y,r*.88,'#69e9dc',1.6);
        this.fxGlow('mintGlow',p.x,p.y,62,0.44,0.72);
    }

    drawBridge(bridge, unlocked) {
        const { x, y, w, h } = bridge;
        const end = x + w;
        const bottom = y + h;
        const center = project(x + w / 2, y + h / 2);
        if (!this.visible(center.x, center.y, Math.hypot(w, h) / 2 + 32)) return;
        const noAccess = !unlocked;
        this.polyWorld(
            [
                [x - 14, y + 7, -16],
                [end + 14, y + 7, -16],
                [end + 14, bottom + 9, -16],
                [x - 14, bottom + 9, -16],
            ],
            '#0a2229',
        );
        this.polyWorld(
            [
                [x - 12, y, 0],
                [x - 12, bottom, 0],
                [x - 12, bottom, -19],
                [x - 12, y, -19],
            ],
            '#897451',
        );
        this.polyWorld(
            [
                [x - 12, bottom, 0],
                [end + 12, bottom, 0],
                [end + 12, bottom, -19],
                [x - 12, bottom, -19],
            ],
            '#6b5848',
        );
        this.worldRect(x - 12, y, end + 12, bottom, 0, '#85906a');
        for (let i = 0; i < 8; i += 1) {
            const yy = y + 15 + (i * (h - 30)) / 8;
            this.worldRect(x - 18, yy, end + 18, yy + 15, 5, noAccess ? '#8e805b' : '#e0a450');
            this.lineWorld(
                [
                    [x - 17, yy + 3, 7],
                    [end + 17, yy + 3, 7],
                ],
                noAccess ? '#baa675' : '#ffecaa',
                2.5,
            );
        }
        for (const xx of [x + 15, x + w * 0.5, end - 15]) {
            this.worldRect(xx - 7, y - 6, xx + 7, bottom + 6, 9, '#b99a59');
            this.lineWorld(
                [
                    [xx - 7, y - 4, 9],
                    [xx - 7, bottom + 4, 9],
                ],
                '#fbe0a1',
                2.7,
            );
        }
        this.lineWorld(
            [
                [x + 12, bottom + 1, -3],
                [end - 12, bottom + 1, -3],
            ],
            noAccess ? '#b27567' : '#73d4c4',
            3.4,
        );
        const px = x + w / 2;
        if (noAccess) {
            this.worldRect(px - 15, y, px + 15, bottom, 15, '#583d49');
            this.lineWorld(
                [
                    [px, y + 6, 17],
                    [px, bottom - 6, 17],
                ],
                '#f18a72',
                4.1,
            );
            this.painter.circle(center.x, center.y - 20, 16, '#412c3a');
            this.painter.circle(center.x, center.y - 20, 13, '#7a4b53');
            this.ctx.strokeStyle = '#fde4a7';
            this.ctx.lineWidth = 2;
            this.ctx.beginPath();
            this.ctx.arc(center.x, center.y - 22, 4, Math.PI, TAU);
            this.ctx.stroke();
            this.ctx.fillStyle = '#fde4a7';
            this.ctx.fillRect(center.x - 6, center.y - 22, 12, 8);
            this.ctx.fillStyle = '#69404f';
            this.ctx.fillRect(center.x - 1, center.y - 20, 2, 4);
        }
    }

    drawSpecialWarning(unit) {
        const special = unit.special;
        const { kind, targetX, targetY, radius } = special;
        const progress = phaseProgress(special);
        // The attack state owns the warning for its entire lifetime; no duplicate effect.
        if (kind === 'piercer') {
            const from = project(unit.x, unit.y, 15),
                to = project(targetX, targetY, 15);
            if (!this.visibleSegment(from, to, 32)) return;
            this.line(from.x, from.y, to.x, to.y, '#492d66', (2.5 + progress * 0.45) / this.camera.zoom);
            this.line(from.x, from.y, to.x, to.y, '#dacaff', (1 + progress * 0.45) / this.camera.zoom);
            this.ring(targetX, targetY, 8, '#e5d6ff', 1.6);
            return;
        }
        if (kind === 'charger') this.drawChargeLane(special, unit.radius, progress);
        else if (kind === 'artillery')
            this.drawRadialThreat(targetX, targetY, radius, kind, progress, false, unit.side);
        else if (kind === 'fuse') {
            const z = unit.z ?? 0;
            // An elevated fuse threatens only the intersection of its blast with the floor.
            const groundRadius = Math.sqrt(Math.max(0, radius * radius - z * z));
            if (groundRadius > 0) this.drawRadialThreat(unit.x, unit.y, groundRadius, kind, progress);
        } else this.drawRadialThreat(special.originX, special.originY, radius, kind, progress);
    }

    drawBossActionWarning(unit) {
        const area = bossPatternGeometry(unit, unit.bossAction);
        if (!area) return;
        const point = project(area.x, area.y);
        if (!this.visible(point.x, point.y, area.radius + (area.width ?? 0) + 20)) return;
        const progress = phaseProgress(unit.bossAction);
        if (area.shape === 'burst') this.drawBossBurstWarning(point, area.radius, progress);
        else this.drawBossArea(point, area, progress, false);
    }

    drawBossBurstWarning(point, radius, progress) {
        const ctx = this.ctx;
        const stroke = 2.5 / this.camera.zoom;
        ctx.save();
        ctx.translate(point.x, point.y);
        ctx.scale(1, PITCH_SIN);
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, TAU);
        strokeBossPath(ctx, { dark: BOSS_ART.dark, accent: BOSS_ART.amber }, stroke);
        if (progress > 0) {
            ctx.strokeStyle = BOSS_ART.hot;
            ctx.lineWidth = stroke + 1;
            ctx.beginPath();
            ctx.arc(0, 0, radius, -Math.PI / 2, -Math.PI / 2 + TAU * progress);
            ctx.stroke();
        }
        ctx.strokeStyle = BOSS_ART.amber;
        ctx.lineWidth = stroke;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
            const angle = TAU * i / 8;
            const px = Math.cos(angle);
            const py = Math.sin(angle);
            ctx.moveTo(px * (radius - 10), py * (radius - 10));
            ctx.lineTo(px * (radius + 10), py * (radius + 10));
        }
        ctx.stroke();
        ctx.restore();
    }

    drawBossArea(point, area, progress, impact) {
        const { shape, radius, angle, width, halfAngle } = area;
        const art = BOSS_PATTERN_ART[shape];
        if (!art) return;
        const ctx = this.ctx;
        const stroke = 2.5 / this.camera.zoom;
        const fade = 1 - progress;
        ctx.save();
        ctx.translate(point.x, point.y);
        ctx.scale(1, PITCH_SIN);
        if (shape !== 'mark') ctx.rotate(angle - FLOOR_YAW);
        if (impact) {
            const center = shape === 'mark' ? 0 : radius * 0.5;
            const glow = shape === 'fan' ? 'glow' : shape === 'line' ? 'mintGlow' : 'dangerGlow';
            this.fxGlow(glow, center, 0, radius * (shape === 'mark' ? 1 : 0.5), 0.54,
                shape === 'line' ? 2 * width / radius : 1);
        }
        ctx.globalAlpha = impact ? (art.impactOutline ?? 0.6) * fade : 0.96;
        if (shape === 'fan') this.drawBossFan(radius, halfAngle, art, stroke, progress, impact);
        else if (shape === 'line') this.drawBossLine(radius, width, art, stroke, progress, impact);
        else this.drawBossMark(radius, art, stroke, progress, impact);
        ctx.restore();
    }

    drawBossFan(radius, halfAngle, art, stroke, progress, impact) {
        const ctx = this.ctx;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, radius, -halfAngle, halfAngle);
        ctx.closePath();
        strokeBossPath(ctx, art, stroke);
        if (impact) {
            const front = this.reducedMotion ? 1 : 0.34 + 0.66 * (1 - (1 - progress) ** 3);
            ctx.globalAlpha = 1 - progress;
            ctx.beginPath();
            traceArc(ctx, radius * front, -halfAngle, halfAngle);
            strokeBossPath(ctx, { dark: art.dark, accent: art.hot }, 2 * stroke);
        }
        const rim = impact ? radius * 0.94 : radius;
        ctx.beginPath();
        const firstTick = impact ? 1 : 0;
        const lastTick = impact ? 6 : 7;
        for (let i = firstTick; i <= lastTick; i += 1) {
            const angle = -halfAngle + (2 * halfAngle * i) / 7;
            const x = Math.cos(angle);
            const y = Math.sin(angle);
            ctx.moveTo(x * (rim - 12), y * (rim - 12));
            ctx.lineTo(x * (rim + 4), y * (rim + 4));
        }
        if (!impact && progress > 0) {
            traceArc(ctx, radius - 8, -halfAngle, -halfAngle + 2 * halfAngle * progress);
        }
        ctx.strokeStyle = art.hot;
        ctx.lineWidth = impact ? stroke * 1.35 : stroke;
        ctx.stroke();
    }

    drawBossLine(length, halfWidth, art, stroke, progress, impact) {
        const ctx = this.ctx;
        ctx.beginPath();
        ctx.moveTo(0, -halfWidth);
        ctx.lineTo(length, -halfWidth);
        ctx.arc(length, 0, halfWidth, -Math.PI / 2, Math.PI / 2);
        ctx.lineTo(0, halfWidth);
        ctx.arc(0, 0, halfWidth, Math.PI / 2, 3 * Math.PI / 2);
        ctx.closePath();
        strokeBossPath(ctx, art, stroke);

        const tooth = Math.min(14, halfWidth * 0.64);
        const fade = 1 - progress;
        const chevron = (x) => {
            ctx.moveTo(x - tooth, -tooth);
            ctx.lineTo(x, 0);
            ctx.lineTo(x - tooth, tooth);
        };
        ctx.beginPath();
        for (const fraction of [0.3, 0.57, 0.84]) chevron(length * fraction);
        ctx.strokeStyle = impact ? art.hot : art.accent;
        ctx.lineWidth = stroke;
        ctx.stroke();

        ctx.beginPath();
        if (impact) {
            const front = this.reducedMotion ? 1 : 0.24 + 0.76 * (1 - fade ** 3);
            const tip = length * front;
            const trail = Math.max(0, tip - length * 0.54);
            ctx.globalAlpha = fade;
            ctx.moveTo(trail, -halfWidth);
            ctx.lineTo(tip, -halfWidth);
            ctx.moveTo(trail, halfWidth);
            ctx.lineTo(tip, halfWidth);
            strokeBossPath(ctx, art, 1.6 * stroke);
            ctx.beginPath();
            ctx.moveTo(tip - 1.4 * tooth, -halfWidth * 0.78);
            ctx.lineTo(tip, 0);
            ctx.lineTo(tip - 1.4 * tooth, halfWidth * 0.78);
            strokeBossPath(ctx, { dark: art.dark, accent: art.hot }, 2 * stroke);
        } else {
            ctx.moveTo(0, halfWidth - 6);
            ctx.lineTo(length * progress, halfWidth - 6);
            ctx.moveTo(0, 6 - halfWidth);
            ctx.lineTo(length * progress, 6 - halfWidth);
            ctx.strokeStyle = art.hot;
            ctx.stroke();
        }
    }

    drawBossMark(radius, art, stroke, progress, impact) {
        const ctx = this.ctx;
        const gap = Math.PI / 16;
        const quadrant = Math.PI / 2;
        const fade = 1 - progress;
        const outer = impact && !this.reducedMotion ? radius * (0.46 + 0.54 * (1 - fade ** 3)) : radius;
        if (impact) ctx.globalAlpha = fade;
        else {
            ctx.beginPath();
            ctx.arc(0, 0, radius, 0, TAU);
            strokeBossPath(ctx, art, stroke);
        }
        ctx.beginPath();
        for (let i = 0; i < 4; i += 1) {
            const middle = quadrant * (i + 0.5);
            const start = impact ? quadrant * i + gap : middle - gap;
            const end = impact ? quadrant * (i + 1) - gap : middle + gap;
            traceArc(ctx, outer, start, end);
        }
        if (impact) strokeBossPath(ctx, art, stroke * 2.1);
        else {
            ctx.strokeStyle = art.accent;
            ctx.lineWidth = stroke;
            ctx.stroke();
        }

        ctx.beginPath();
        const length = impact ? Math.max(14, outer * 0.42) : 19;
        for (let i = 0; i < 4; i += 1) {
            const angle = quadrant * i;
            const x = Math.cos(angle);
            const y = Math.sin(angle);
            ctx.moveTo(x * 5, y * 5);
            ctx.lineTo(x * length, y * length);
            if (!impact) {
                const inner = radius * (0.82 - 0.36 * progress);
                traceArc(ctx, inner, angle - gap, angle + gap);
            }
        }
        if (impact) strokeBossPath(ctx, { dark: art.dark, accent: art.hot }, stroke);
        else {
            ctx.strokeStyle = art.hot;
            ctx.lineWidth = stroke;
            ctx.stroke();
        }
    }

    drawChargeLane(special, radius, progress) {
        const { originX, originY, targetX, targetY } = special;
        const dx = targetX - originX;
        const dy = targetY - originY;
        const angle = dx || dy ? Math.atan2(dy, dx) : special.angle;
        const point = project(originX, originY);
        if (
            !this.visible(
                point.x,
                point.y,
                Math.hypot(dx, dy) + radius * 2,
            )
        )
            return;
        const { accent, hot } = SPECIAL_ART.charger;
        const nx = -Math.sin(angle) * radius;
        const ny = Math.cos(angle) * radius;
        const at = (t, side) => [
            originX + dx * t + nx * side,
            originY + dy * t + ny * side,
            0,
        ];
        const cap = (x, y, start) =>
            Array.from({ length: 7 }, (_, i) => {
                const direction = angle + start + (i * Math.PI) / 6;
                return [
                    x + Math.cos(direction) * radius,
                    y + Math.sin(direction) * radius,
                    0,
                ];
            });
        const lane = [
            ...cap(targetX, targetY, -Math.PI / 2),
            ...cap(originX, originY, Math.PI / 2),
        ];
        this.ctx.globalAlpha = 0.21;
        this.polyWorld(lane, accent);
        this.ctx.globalAlpha = 0.24;
        this.polyWorld([at(0, -1), at(progress, -1), at(progress, 1), at(0, 1)], accent);
        this.ctx.globalAlpha = 0.92;
        const stroke = 2 / this.camera.zoom;
        const rim = [...lane, lane[0]];
        this.lineWorld(rim, '#612f3a', stroke * 1.8);
        this.lineWorld(rim, accent, stroke);
        if (!this.reducedMotion) {
            const front = project(originX + dx * progress, originY + dy * progress);
            this.fxGlow('glow', front.x, front.y, radius * 1.5, 0.6, PITCH_SIN);
        }
        this.lineWorld([at(progress, -0.8), at(progress, 0.8)], hot, stroke);
        for (const t of [0.27, 0.54, 0.81]) {
            this.lineWorld(
                [at(t - 0.055, -0.6), at(t + 0.055, 0), at(t - 0.055, 0.6)],
                t <= progress ? hot : accent,
                stroke,
            );
        }
        this.ctx.globalAlpha = 1;
    }

    drawRadialThreat(x, y, radius, kind, progress, airborne = false, hostile = false) {
        const point = project(x, y);
        if (!this.visible(point.x, point.y, radius)) return;
        const { accent, hot } = hostile ? SPECIAL_ART.incomingBlast : SPECIAL_ART[kind === 'fuse' ? 'bomber' : kind];
        const ctx = this.ctx;
        const stroke = 1.9 / this.camera.zoom;
        ctx.save();
        ctx.translate(point.x, point.y);
        ctx.scale(1, PITCH_SIN);
        ctx.fillStyle = accent;
        ctx.globalAlpha = kind === 'missile' && !hostile ? 0.08 : airborne ? 0.17 : 0.14 + progress * 0.13;
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 0.86;
        // The outside edge is the real hazard radius. The inside arc counts down.
        ctx.strokeStyle = '#512d3e';
        ctx.lineWidth = stroke * 1.95;
        ctx.stroke();
        ctx.strokeStyle = accent;
        ctx.lineWidth = stroke;
        ctx.stroke();
        ctx.strokeStyle = hot;
        ctx.lineWidth = stroke * 1.26;
        ctx.beginPath();
        if (kind === 'fuse') ctx.arc(0, 0, radius * (0.28 + 0.72 * progress), 0, TAU);
        else ctx.arc(0, 0, radius, -Math.PI / 2, -Math.PI / 2 + TAU * progress);
        ctx.stroke();
        ctx.restore();
        if (kind === 'artillery') {
            this.line(point.x - 8, point.y, point.x + 8, point.y, hot, stroke);
            this.line(point.x, point.y - 5.5, point.x, point.y + 5.5, hot, stroke);
        }
    }

    drawTravelPath(base, dot) {
        const path = getVillagePath(this.displaySource);
        const spacing = 22 / this.camera.zoom;
        let start = project(base.x, base.y);
        const camera = this.viewport.camera;
        const reach = Math.hypot(this.viewport.width, this.viewport.height) / (2 * this.camera.zoom);
        for (const waypoint of path) {
            const end = project(waypoint.x, waypoint.y);
            const dx = end.x - start.x, dy = end.y - start.y;
            const length = Math.hypot(dx, dy);
            if (length && this.visibleSegment(start, end)) {
                // Clip to the screen's bounding circle before subdividing a long cross-board order.
                const along = ((camera.x - start.x) * dx + (camera.y - start.y) * dy) / length;
                const first = Math.max(1, Math.ceil((along - reach) / spacing));
                const last = Math.min(length - spacing / 2, along + reach);
                for (let d = first * spacing; d <= last; d += spacing) {
                    const x = start.x + dx * d / length, y = start.y + dy * d / length;
                    this.sprite(dot, x, y, 1 / this.camera.zoom);
                }
            }
            start = end;
        }
    }

    drawJumpAim(state, heldMs) {
        const { base } = this.displaySource;
        const { halfWidth: w, halfHeight: h } = villageShape(base);
        const map = this.map;
        const cached = this.jumpTerrain;
        if (cached?.map !== map || cached.w !== w || cached.h !== h) {
            this.jumpTerrain = { map, w, h, terrain: createVillageTerrain({
                width: map.width, height: map.height, landmarks: map.landmarks,
                blockedRects: map.terrainWalls ?? [], fixedPoint: FP, base,
            }) };
        }
        // Predict free flight up to static contact. Moving villages can still deflect a jump.
        const distance = VillageJump.distance(base, heldMs);
        const heading = villageHeading(base);
        const target = { ...localToWorld(base, distance, 0), heading };
        const end = this.jumpTerrain.terrain.advancePose(base, target, {});
        const landing = { ...base, ...end };
        const travel = Math.hypot(end.x - base.x, end.y - base.y);
        const nearby = state.villages.filter(v => v.id !== state.localVillageId && v.base.hp > 0);
        const blocked = travel < distance - 1 || nearby.some(v => hullSeparation(landing, v.base));
        const threatened = blocked || jumpClearance(landing, {
            enemies: state.units.filter(unit => unit.side === 1), fortifications: nearby,
        }) <= 0;
        const color = threatened ? danger : this.campaignVisibility.sees(end) ? cyan : sunlight;
        const shade = threatened ? '#681732' : '#143949';
        const stroke = 1 / this.camera.zoom;
        const pose = villageTransform(landing);
        const pt = (x, y) => this.deckProject(pose, end.x + x, end.y + y);
        const rim = [pt(-w,-h), pt(w,-h), pt(w,h), pt(-w,h)];
        this.fill(rim, threatened ? 'rgba(255,87,92,.21)' : 'rgba(104,245,238,.16)');
        const outline = [...rim, rim[0]];
        this.drawProjectedLine(outline, shade, 5 * stroke);
        this.drawProjectedLine(outline, color, 2.5 * stroke);
        this.fill([pt(w-4,0), pt(w-24,-16), pt(w-24,16)], color);
        // Keep the aim direction and warning visible on narrow screens.
        // Panning the camera while the pointer is down would change the aim itself.
        const center = pt(0, 0);
        const { camera, width, height } = this.viewport;
        const dx = center.x - camera.x, dy = center.y - camera.y;
        const scale = Math.max(Math.abs(dx) / (Math.max(1, width / 2 - 24) * stroke),
            Math.abs(dy) / (Math.max(1, height / 2 - 120) * stroke));
        if (scale > 1) {
            const x = camera.x + dx / scale, y = camera.y + dy / scale;
            const size = stroke / Math.hypot(dx, dy);
            const arrow = (u, v) => ({ x: x + size * (u * dx - v * dy), y: y + size * (u * dy + v * dx) });
            this.fill([arrow(15,0), arrow(-9,-13), arrow(-9,13)], shade);
            this.fill([arrow(10,0), arrow(-6,-8), arrow(-6,8)], color);
        }
        // Mark visible targets. The actual landing retests contact after movement.
        const achievements = this.displaySource.stats?.challenges;
        if (achievements && !achievements.unlocked.includes('flip')) {
            const goal = achievements.unlocked.includes('ram') ? 5 : 3;
            let count = 0;
            for (const u of state.units) {
                if (u.side !== 1 || u.hp <= 0 || u.z > 0 || !this.campaignVisibility.sees(u) ||
                    hullDistance(landing, u) > VILLAGE_JUMP.landingMargin + u.radius) continue;
                count++;
                const p = project(u.x, u.y, 42);
                const arrow = (x,y) => ({x:p.x+x*stroke, y:p.y+y*stroke});
                this.fill([arrow(-7,-6),arrow(7,-6),arrow(0,3)], '#3b2732');
                this.fill([arrow(-5,-5),arrow(5,-5),arrow(0,1)], sunlight);
            }
            if (count) {
                const anchor = scale > 1 ? { x: camera.x + dx / scale, y: camera.y + dy / scale } : center;
                for (let i=0; i<goal; i++) {
                    const x = anchor.x + (i - (goal-1)/2)*11*stroke;
                    const y = anchor.y - 21*stroke;
                    this.painter.circle(x,y,5*stroke,'#122f45');
                    if (i < count) this.painter.circle(x,y,3.5*stroke,count >= goal ? sunlight : cyan);
                }
            }
        }
        const jump = { distance, startedMs: 0 };
        const duration = VillageJump.duration(jump);
        const step = CONFIG.timing.simulationStepMs;
        const total = VillageJump.horizontalSeconds(jump, 0, duration, step);
        for (let i = 1; i <= 18; i++) {
            const t = duration * i / 18;
            const stride = distance * VillageJump.horizontalSeconds(jump, 0, t, step) / total;
            const p = localToWorld(base, Math.min(stride, travel), 0);
            const dot = project(p.x, p.y, VillageJump.offset(jump, t));
            const r = (i === 18 ? 6 : 2.5) * stroke;
            this.painter.ellipse(dot.x, dot.y, r + stroke, r + stroke, shade, 12);
            this.painter.ellipse(dot.x, dot.y, r, r, color, 12);
        }
    }

    drawOrder(state, selectedCommand, hoverWorld, now) {
        const order = state.order;
        if (this.openCampaign && state.base.target && !this.planning)
            this.drawTravelPath(state.base, order?.type === 'attack' ? 'routeAdvance' : 'routeMove');
        if (order?.type === 'attack') {
            const target = order.targetId
                ? state.units.find((item) => item.id === order.targetId && item.hp > 0)
                : order;
            if (target) {
                const point = orderedPart(target, order);
                this.marker(point.x, point.y, order.type, now, true);
            }
        } else if (state.base.target && state.base.moving) {
            this.marker(state.base.target.x, state.base.target.y, 'move', now, true);
        }
        if (hoverWorld && Number.isFinite(hoverWorld.x) && Number.isFinite(hoverWorld.y)) {
            const h = hoverWorld;
            this.marker(h.x, h.y, selectedCommand, now, false);
        }
    }

    marker(x, y, command, now, active) {
        const pt = project(x, y);
        if (!this.visible(pt.x, pt.y)) return;
        const attack = command === 'attack';
        const color = attack ? sunlight : cyan;
        const shade = attack ? '#6f3925' : '#123d52';
        const pulse = active && !this.reducedMotion ? Math.sin(now / 220) : 0;
        const radius = active ? 22 + pulse * 2 : 13;
        const stroke = 1 / this.camera.zoom;
        this.ctx.globalAlpha = active ? 0.94 : 0.68;
        this.ring(x, y, radius, shade, (active ? 4 : 2.5) * stroke);
        this.ring(x, y, radius, color, (active ? 2 : 1.3) * stroke, !active);
        this.line(pt.x - 6, pt.y, pt.x + 6, pt.y, color, 1.5 * stroke);
        this.line(pt.x, pt.y - 5, pt.x, pt.y + 5, color, 1.5 * stroke);
        if (active) {
            this.fxGlow(attack ? 'glow' : 'mintGlow', pt.x, pt.y, radius, 0.65, PITCH_SIN);
            this.line(pt.x, pt.y - 23, pt.x, pt.y - 6, shade, 3.2 * stroke);
            this.line(pt.x, pt.y - 23, pt.x, pt.y - 6, '#fff6dc', 1.5 * stroke);
            this.painter.tri(pt.x, pt.y - 23, pt.x + 13, pt.y - 19, pt.x, pt.y - 14, shade);
            this.painter.tri(pt.x, pt.y - 24, pt.x + 12, pt.y - 20, pt.x, pt.y - 16, color);
        }
        this.ctx.globalAlpha = 1;
    }

    drawBuilding(building, wx, wy, height, now, opacity, heading, scale, slot) {
        const pt = project(wx, wy, height);
        const done = building.progress >= 1;
        this.ctx.globalAlpha = opacity * (done ? 1 : 0.32 + building.progress * 0.53);
        const empty = this.launchedCells.get(building.id) & (1 << slot);
        const variant = empty ? ':empty' : slot ? ':link' : '';
        this.paintFacility(building.type + variant, pt.x, pt.y, heading, scale);
        this.ctx.globalAlpha = 1;
        if (!done && !slot) {
            this.ctx.globalAlpha = 1;
            const w = 38 * scale;
            const top = FACILITY_BOUNDS[building.type][1] * scale;
            this.bar(pt.x, pt.y + top - 6, w, building.progress, '#ffe38f', 4);
            const blinking = Math.floor(now / 160) % 2 === 0;
            if (blinking) this.sprite('glow', pt.x + 13 * scale, pt.y - 15 * scale, 0.52 * scale);
        }
    }

    prepareStationaryDeck(base, heading, height) {
        if (base.moving) return null;
        const { x, y, cols, rows, compactGrid } = base;
        const cached = this.stationaryDeckGeometry.get(base);
        if (cached && cached.x === x && cached.y === y && cached.heading === heading &&
            cached.cols === cols && cached.rows === rows && cached.compactGrid === compactGrid && cached.height === height) return cached;
        const geometry = { x, y, cols, rows, compactGrid, heading, height, pins: {} };
        this.stationaryDeckGeometry.set(base, geometry);
        return geometry;
    }

    drawPinContact(sole, lift) {
        const ctx = this.ctx;
        const opacity = ctx.globalAlpha;
        this.sprite('shadow', sole.x + 3, sole.y + 2, 0.36, 0.4);
        ctx.globalAlpha = opacity * (0.78 - lift * 0.07);
        this.sprite('glow', sole.x, sole.y, 0.83, 0.45);
        ctx.globalAlpha = opacity;
    }

    drawProjectedPin(pin) {
        this.drawPinContact(pin.sole, 0);
        for (const segment of pin.segments) {
            this.ctx.fillTriangleFan(segment.face, segment.color);
            this.drawProjectedLine(segment.edge, segment.trim, 0.85);
        }
    }

    drawPinRing(shape, side, height, timeMs, moving, pose, axes, stationary = null) {
        const cached = stationary?.pins[side];
        if (cached) {
            for (const pin of cached) this.drawProjectedPin(pin);
            return;
        }
        const retained = stationary ? (stationary.pins[side] = []) : null;
        const { x, y, halfWidth, halfHeight } = shape;
        const count = Math.max(8, Math.round((halfWidth * 2) / 21));
        const spacing = (halfWidth * 2 - 24) / (count - 1);
        const edge = y + side * halfHeight;
        const colors = side * axes.dv > 0
            ? ['#8892aa', '#ffebc3', '#fffaf0', '#777f9d', '#d79b58', '#ffe69b']
            : ['#687598', '#c5daeb', '#f4f7ff', '#566884', '#aa7243', '#fff2b0'];
        // +X recedes from this camera, so submit that end of the pin row first.
        for (let order = 0; order < count; order++) {
            const i = axes.du < 0 ? count - 1 - order : order;
            const xx = x - halfWidth + 12 + i * spacing;
            const phase = timeMs / 109 + (i % 2) * Math.PI + (side < 0 ? Math.PI : 0);
            const bend = moving ? Math.sin(phase) * 6.4 : 0;
            const swing = moving ? Math.max(0, Math.cos(phase)) * 7 : 0;
            const sections = [
                { x: xx, y: edge - side * 6, z: height - 4, w: 7.1 },
                { x: xx, y: edge + side * 5, z: height - 4, w: 7.1 },
                { x: xx, y: edge + side * 15, z: height - 4, w: 7.1 },
                { x: xx, y: edge + side * 19, z: height - 5, w: 7.1 },
                { x: xx + bend * 0.26, y: edge + side * (24 + bend * 0.2), z: height - 14, w: 5.9 },
                { x: xx + bend, y: edge + side * (30 + bend * 0.22), z: 3 + swing, w: 3.8 },
                { x: xx + bend, y: edge + side * (36 + bend * 0.22), z: 1 + swing, w: 3.45 },
            ];
            const foot = sections.at(-1);
            const sole = this.deckProject(pose, foot.x, foot.y);
            const pin = retained ? { sole, segments: [] } : null;
            if (!pose.lift) this.drawPinContact(sole, swing);
            for (let s = 0; s < sections.length - 1; s += 1) {
                const a = sections[s];
                const b = sections[s + 1];
                const face = [
                    [a.x - a.w / 2, a.y, a.z],
                    [a.x + a.w / 2, a.y, a.z],
                    [b.x + b.w / 2, b.y, b.z],
                    [b.x - b.w / 2, b.y, b.z],
                ];
                const edge = [face[0], face[3]];
                const trim = s >= 4 ? '#fff4ad' : s === 3 ? '#9caecc' : '#fffff8';
                if (pin) {
                    const segment = {
                        face: this.projectPolygon(face, pose), edge: this.projectGeometry(edge, pose),
                        color: colors[s], trim,
                    };
                    pin.segments.push(segment);
                    this.ctx.fillTriangleFan(segment.face, segment.color);
                    this.drawProjectedLine(segment.edge, segment.trim, 0.85);
                } else {
                    this.polyWorld(face, colors[s], pose);
                    this.lineWorld(edge, trim, 0.85, pose, this.worldTransform);
                }
            }
            if (pin) retained.push(pin);

        }
    }

    drawDeckTree(x, y, z, pose, axes) {
        const scale = 0.66;
        const [negativeX, positiveY, positiveX, negativeY] = visibleSides(axes);
        const box = (width, offset, height, top, front, side) => {
            const half = width * scale / 2;
            const left = x - half;
            const right = x + half;
            const back = y - half;
            const near = y + half;
            const bottom = z + offset * scale;
            const roof = bottom + height * scale;
            if (negativeX || positiveX) {
                const face = positiveX ? right : left;
                this.polyWorld(
                    [[face, back, bottom], [face, near, bottom], [face, near, roof], [face, back, roof]],
                    side,
                    pose,
                );
            }
            if (negativeY || positiveY) {
                const face = positiveY ? near : back;
                this.polyWorld(
                    [[left, face, bottom], [right, face, bottom], [right, face, roof], [left, face, roof]],
                    front,
                    pose,
                );
            }
            this.worldRect(left, back, right, near, roof, top, pose);
        };
        box(17, 0, 5, '#d2b785', '#9f7d59', '#84644f');
        this.lineWorld([[x, y, z + 5 * scale], [x, y, z + 17 * scale]], '#805c40', 2, pose);
        box(22, 14, 12, '#dce998', '#9fb958', '#729945');
        box(15, 26, 9, '#e8efb2', '#b5d075', '#86ad54');
    }

    villageBarOffset(village) {
        // Clear the entire swept deck and flag, even while an expanded IC turns.
        const { halfWidth, halfHeight } = villageShape(village.base);
        return Math.hypot(halfWidth, halfHeight) * PITCH_SIN + (this.getDeckHeight(village) + 85) * PITCH_COS;
    }

    drawBase(state, options, now) {
        const base = state.base;
        const hostile = (state.factionId ?? 0) !== 0;
        const trim = state.crest?.color ?? factionColor(state.factionId);
        const shape = villageShape(base);
        const { x, y, halfWidth, halfHeight } = shape;
        const lift = this.villageLift(state);
        const pose = { ...villageTransform(base), lift };
        const heading=pose.heading, axes=projectedAxes(heading,project);
        const deckProject=(x,y,z=0)=>this.deckProject(pose,x,y,z);
        const poly=(points,color)=>this.polyWorld(points,color,pose);
        const line=(points,color,width)=>this.lineWorld(points,color,width,pose);
        const rect=(left,top,right,bottom,z,color)=>this.worldRect(left,top,right,bottom,z,color,pose);
        const nearSide=axes.dv>=0?1:-1;
        const farSide=-nearSide;
        const left = x - halfWidth;
        const right = x + halfWidth;
        const back = y - halfHeight;
        const front = y + halfHeight;
        const deck = this.getDeckHeight(state) - lift;
        // Keep the floor-side shell anchored while the deck squashes into it.
        const charging = Number.isFinite(base.jumpAim?.startedMs) && !this.planning;
        const hullFloor = charging ? Math.max(deck - 20, 15 + base.stage * 2) : deck - 20;
        const hullSkin = hullFloor + (deck - hullFloor) * 0.4;
        const stationary = lift ? null : this.prepareStationaryDeck(base, heading, deck);
        const top = [
            [left + 8, back, deck],
            [right - 8, back, deck],
            [right, back + 7, deck],
            [right, front - 7, deck],
            [right - 8, front, deck],
            [left + 8, front, deck],
            [left, front - 7, deck],
            [left, back + 7, deck],
        ];
        const p = project(x, y);
        if (hostile) this.ring(x, y, Math.max(halfWidth, halfHeight) + 24, trim, 2.3, true);
        this.ctx.save();
        const shade = project(x + 8 * pose.c - 12 * pose.s, y + 8 * pose.s + 12 * pose.c);
        this.ctx.transform(
            axes.ux, axes.uy, axes.vx, axes.vy,
            shade.x,
            shade.y,
        );
        this.sprite('shadow', 10, 12, halfWidth / 19, halfHeight / 6.8);
        this.sprite('shadow', 0, 0, halfWidth / 25, halfHeight / 9);
        this.sprite('shadow', -8, -8, halfWidth / 30, halfHeight / 12);
        this.ctx.restore();
        if (base.overclock && base.moving && !this.planning) {
            // Exhaust leaves the trailing edge in local -X. The hull and soldiers
            // can occlude it exactly as they do the far-side pins.
            const facing = Math.atan2(axes.uy, axes.ux);
            for (const side of [-1, 1]) {
                const nozzle = deckProject(left - 4, y + side * halfHeight * .48, deck - 10);
                const thrust = 14 + base.overclock * (45 + (this.reducedMotion ? 0 : 6 * Math.sin(now / 63 + side)));
                this.fxStreak(nozzle.x, nozzle.y, facing, thrust, 4 + 5 * base.overclock, '#509aff', '#cbffff', 'mintGlow');
            }
        }
        const planning = Boolean(options.planning || options.buildType || options.rectBuild);
        const machines = state.buildings.some(b => CONFIG.buildings[b.type].machine)
            ? state.buildings.filter(b => CONFIG.buildings[b.type].machine) : null;
        const gear = machines && !planning && machineDisplay({ ...state, buildings: machines }, shape, lift, this.reducedMotion);
        if (gear) gear(this, 'back');
        this.drawPinRing(shape, farSide, deck, now, base.moving && !lift, pose, axes, stationary);
        for (let edge = 0; edge < top.length; edge += 1) {
            const a = top[edge];
            const b = top[(edge + 1) % top.length];
            const normalX = b[1] - a[1];
            const normalY = a[0] - b[0];
            if (normalX*axes.du+normalY*axes.dv <= 0) continue;
            const color = normalX * axes.ux + normalY * axes.vx < 0 ? '#48526d' : '#222a44';
            poly([a, b, [b[0], b[1], hullFloor], [a[0], a[1], hullFloor]], '#131d27');
            poly([a, b, [b[0], b[1], hullSkin], [a[0], a[1], hullSkin]], color);
            line(
                [
                    [a[0], a[1], (deck + hullFloor) / 2],
                    [b[0], b[1], (deck + hullFloor) / 2],
                ],
                '#495463',
                1.4,
            );
        }
        poly(top, '#27344f');
        const evolved = !hostile && base.stage > 0;
        const edge = hostile ? trim : evolved ? (base.stage === 2 ? sunlight : cyan) : '#abbbd0';
        line([...top, top[0]], edge, hostile || evolved ? 3 : 1.6);
        rect(left + 6, back + 6, right - 6, front - 6, deck + 0.1, '#c8a575');
        rect(left + 8, back + 8, right - 8, front - 8, deck + 0.15, '#101d34');
        rect(left + 12, back + 10, right - 12, front - 10, deck + 0.2, '#354259');
        const size = villageCellSize(base);
        const scale = facilityScale(base);
        const gridLeft = x - (base.cols * size) / 2;
        const gridTop = y - (base.rows * size) / 2;
        this.drawDeckGrid(state, pose, gridLeft, gridTop, deck, planning, axes);
        const placements = [];
        const focusId = options.inspectedBuildingId ?? options.movingBuildingId;
        if (options.movingBuildingId != null && options.buildType && options.hoverWorld) {
            const h = options.hoverWorld;
            const { col, row } = h.col == null || h.row == null ? buildCell(base, h) : h;
            if (col >= 0 && row >= 0 && col < base.cols && row < base.rows) {
                const preview = getMovePreview(this.displaySource, options.movingBuildingId, col, row);
                const offsets = preview.cells ?? [{ col: 0, row: 0 }];
                const color = preview.ok ? 'rgba(124,255,211,.56)' : 'rgba(255,111,128,.58)';
                for (const offset of offsets) {
                    const left = gridLeft + (col + offset.col) * size;
                    const top = gridTop + (row + offset.row) * size;
                    const right = left + preview.w * size, bottom = top + preview.h * size;
                    const type = options.buildType;
                    const linked = offset.col !== 0 || offset.row !== 0;
                    placements.push({ left, top, right, bottom, ok: preview.ok, type, linked });
                    rect(left, top, right, bottom, deck + 0.5, color);
                }
            }
        }
        this.drawPinRing(shape, nearSide, deck, now, base.moving && !lift, pose, axes, stationary);
        if(axes.dv>0)for (let px = left + 22; px < right - 14; px += 21) {
            poly(
                [
                    [px, front + 0.2, deck - 12],
                    [px + 6.6, front + 0.2, deck - 12],
                    [px + 6.6, front + 0.2, deck - 16],
                    [px, front + 0.2, deck - 16],
                ],
                '#db9d55',
            );
            line(
                [
                    [px + 1, front + 0.2, deck - 13],
                    [px + 5, front + 0.2, deck - 13],
                ],
                '#ffe3a7',
                1.2,
            );
        }
        const drawDeckRail=(side)=>{
            if(side<0){
                this.rail(left+12,right-12,back+16,deck,pose);
                return;
            }
            const stairs = x + 3;
            for (let i = 0; i < 4; i += 1) {
                const offset = i * 2.9;
                rect(
                    stairs - 13,
                    front - 10 + offset,
                    stairs + 13,
                    front - 7.2 + offset,
                    deck - i * 1.8,
                    i % 2 ? '#b9ac97' : '#e4cfab',
                );
            }
            this.rail(left + 12, x - 19, front - 6, deck, pose);
            this.rail(x + 22, right - 12, front - 6, deck, pose);
        };
        drawDeckRail(farSide);
        const facilities = [];
        for (const building of state.buildings) {
            const { x: wx, y: wy } = getBuildingPosition(base, building, this.buildingPoint);
            facilities.push({ building, wx, wy, depth: project(wx, wy).depth });
            for (let i = 1; i < (building.cells?.length ?? 0); i++) {
                const offset = building.cells[i];
                const point = localToWorld(base, (building.col + offset.col + .5 - base.cols / 2) * size,
                    (building.row + offset.row + .5 - base.rows / 2) * size);
                facilities.push({ building, wx: point.x, wy: point.y, offset, slot: i, depth: project(point.x, point.y).depth });
            }
        }
        facilities.sort((a, b) => a.depth - b.depth);
        for (const { building, wx, wy, offset, slot = 0 } of facilities) {
            const inspected = planning && building.id === focusId;
            const opacity = planning && !inspected ? 0.48 : 1;
            this.drawBuilding(building, wx, wy, deck + lift + 1, now, opacity, heading, scale, slot);
            if (!offset && !planning && building.progress >= 1) {
                if (building.scan && !this.reducedMotion) {
                    const tip = project(wx, wy, deck + lift + 1 + (FACILITY_HEIGHTS.radar + 1) * scale);
                    this.drawRadarSweep(tip.x, tip.y - 16 * scale, scale, now - building.scan.tick * CONFIG.timing.simulationStepMs);
                } else if (building.type === 'engine' && base.overclock && base.moving) {
                    const tip = project(wx, wy, deck + lift + 1 + (FACILITY_HEIGHTS.engine + 1) * scale);
                    this.fxGlow('mintGlow', tip.x - 8 * scale, tip.y - 6 * scale,
                        (12 + 18 * base.overclock) * scale);
                }
            }
            if (building.cells?.length > 1 && !CONFIG.buildings[building.type].machine) {
                const col = building.col + (offset?.col ?? 0);
                const row = building.row + (offset?.row ?? 0);
                this.drawChainRoof(building, offset, pose, gridLeft + (col + .5) * size,
                    gridTop + (row + .5) * size, size, deck, scale, opacity);
            }
            if (inspected) {
                const left = gridLeft + (building.col + (offset?.col ?? 0)) * size;
                const top = gridTop + (building.row + (offset?.row ?? 0)) * size;
                const right = left + building.w * size;
                const bottom = top + building.h * size;
                line(
                    [
                        [left, top, deck + 1],
                        [right, top, deck + 1],
                        [right, bottom, deck + 1],
                        [left, bottom, deck + 1],
                        [left, top, deck + 1],
                    ],
                    TURRET_ART[building.type]?.hot ?? '#9bc7ff',
                    2.4,
                );
            }
            if (
                !planning && !offset &&
                building.progress >= 1 &&
                ['core', 'generator'].includes(building.type)
            ) {
                const pt = project(wx, wy, deck + lift + (FACILITY_HEIGHTS[building.type] + 14) * scale);
                this.sprite('energyMark', pt.x, pt.y, 0.53 * scale);
                const pulse = state.effects.find(
                    (fx) =>
                        fx.type === 'energy' &&
                        fx.value > 0 &&
                        (fx.villageId ?? 0) === (state.id ?? 0),
                );
                if (pulse) {
                    this.ctx.globalAlpha = (1 - pulse.ageMs / pulse.durationMs) * 0.65;
                    this.sprite('mintGlow', pt.x, pt.y, 0.8 * scale);
                    this.ctx.globalAlpha = 1;
                }
            }
        }
        if (machines) for (const building of machines) {
            const last = building.cells.at(-1);
            const w = last.col + 1, h = last.row + 1;
            const left = gridLeft + building.col * size, top = gridTop + building.row * size;
            const z = deck + 1 + 10 * scale;
            const right = left + w * size, bottom = top + h * size;
            const center = deckProject((left + right) / 2, (top + bottom) / 2, z + 2);
            this.ctx.globalAlpha = (planning && building.id !== focusId ? .78 : 1) * (.4 + .6 * building.progress);
            for (let i = 2; i < w; i += 2) {
                const u = left + i * size;
                line([[u, top, z], [u, bottom, z]], '#d49347', 2 * scale);
            }
            for (let i = 2; i < h; i += 2) {
                const v = top + i * size;
                line([[left, v, z], [right, v, z]], '#d49347', 2 * scale);
            }
            line([[left, top, z], [right, top, z], [right, bottom, z], [left, bottom, z], [left, top, z]],
                '#ffe69d', 2.5 * scale);
            this.painter.circle(center.x, center.y, 24 * scale, '#172d47');
            this.painter.circle(center.x, center.y, 22 * scale, '#fff0bb');
            this.sprite('machine:' + building.type, center.x, center.y, .84 * scale);
            this.ctx.globalAlpha = 1;
        }
        // Show the exact generator discount links while inspecting a facility.
        if (planning && focusId != null) {
            const focus = state.buildings.find(b => b.id === focusId);
            if (focus?.progress === 1) for (const other of state.buildings) {
                if (!powerConnection(focus, other)) continue;
                const source = CONFIG.buildings[focus.type].storageCapacity ? focus : other;
                const target = source === focus ? other : focus;
                const a = getBuildingPosition(base, source);
                const b = getBuildingPosition(base, target);
                const p = project(a.x, a.y, deck + lift + FACILITY_HEIGHTS[source.type] * scale + 5);
                const q = project(b.x, b.y, deck + lift + TURRET_ART[target.type].muzzleHeight * scale + 5);
                this.line(p.x, p.y, q.x, q.y, '#144d5a', 4);
                this.line(p.x, p.y, q.x, q.y, '#76fce2', 2);
                const t = this.reducedMotion ? 0.5 : (now % 900) / 900;
                this.fxFlash('mintGlow', p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, 12, '#ffffda');
            }
        }
        for (const { left, top, right, bottom, ok, type, linked } of placements) {
            line(
                [
                    [left, top, deck + 1],
                    [right, top, deck + 1],
                    [right, bottom, deck + 1],
                    [left, bottom, deck + 1],
                    [left, top, deck + 1],
                ],
                ok ? '#d8ffda' : '#ff96a7',
                2.6,
            );
            const anchor = deckProject((left + right) / 2, (top + bottom) / 2, deck + 1);
            this.ctx.globalAlpha = ok ? 0.6 : 0.24;
            this.paintFacility(type + (linked ? ':link' : ''), anchor.x, anchor.y, heading, scale);
            this.ctx.globalAlpha = 1;
        }
        if (!planning) {
            for (const [ox, oy] of [
                [-halfWidth + 21, halfHeight - 17],
                [halfWidth - 22, -halfHeight + 18],
            ]) {
                const tree = localToWorld(base, ox, oy);
                if (!facilities.some(({ wx, wy }) => Math.hypot(wx - tree.x, wy - tree.y) < 32)) {
                    this.drawDeckTree(x + ox, y + oy, deck + 1, pose, axes);
                }
            }
        }
        drawDeckRail(nearSide);
        if (gear) gear(this, 'front');
        // Paint over roofs and rails so the whole selection stays visible.
        if (options.rectBuild) {
            const { col, row, w, h, valid, machine } = options.rectBuild;
            const x0 = gridLeft + col * size, y0 = gridTop + row * size;
            const x1 = x0 + w * size, y1 = y0 + h * size;
            const z = deck + .2;
            const pixel = 1 / this.camera.zoom;
            rect(x0, y0, x1, y1, z, valid ? 'rgba(56,255,194,.50)' : 'rgba(255,68,83,.55)');
            const seam = valid ? 'rgba(223,255,241,.75)' : 'rgba(255,214,211,.75)';
            for (let i = 1; i < w; i++) {
                const u = x0 + i * size;
                line([[u, y0, z], [u, y1, z]], machine && valid && i % 2 === 0 ? '#ffe377' : seam, pixel * (machine && i % 2 === 0 ? 3 : 1));
            }
            for (let i = 1; i < h; i++) {
                const v = y0 + i * size;
                line([[x0, v, z], [x1, v, z]], machine && valid && i % 2 === 0 ? '#ffe377' : seam, pixel * (machine && i % 2 === 0 ? 3 : 1));
            }
            const border = [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [x0, y0, z]];
            line(border, valid ? '#134952' : '#671c32', 4 * pixel);
            line(border, valid ? '#ffe377' : '#ff6767', 2.5 * pixel);
        }
        if (hostile) {
            const flag = deckProject(right - 18, back + 18, deck + 70);
            this.line(flag.x, flag.y, flag.x, flag.y + 36, '#eaded0', 2.4);
            this.painter.tri(flag.x, flag.y, flag.x + 22, flag.y + 6, flag.x, flag.y + 14, trim);
            // Service pennants share the existing solid primitive batch.
            if (state.crest) {
                const accent = base.identity.rivalry ? '#ff5757' : '#ffda77';
                for (let i = 0; i < state.crest.tier; i++) {
                    const y = flag.y + 16 + i * 6;
                    this.painter.tri(flag.x, y, flag.x + 16 - i * 3, y + 2, flag.x, y + 5, accent);
                }
                if (base.identity.rivalry) {
                    this.line(flag.x + 3, flag.y + 3, flag.x + 10, flag.y + 9, '#51283c', 2);
                    this.line(flag.x + 3, flag.y + 10, flag.x + 10, flag.y + 4, '#51283c', 2);
                }
            }
        }
        // Local +X is the village front; the mark follows the physical deck.
        poly([[right-4,y,deck+.6],[right-17,y-7,deck+.6],[right-17,y+7,deck+.6]],hostile?trim:'#ffd477');
        if (hostile || (!this.openCampaign && base.hp < base.maxHp))
            this.bar(p.x, p.y - (state.crest ? this.villageBarOffset(state) : 100),
                89, base.hp / base.maxHp, hostile ? trim : '#83e6a9', 6);
    }

    drawRadarSweep(x, y, scale, ageMs) {
        const phase = ageMs / CONFIG.buildings.radar.scanIntervalMs;
        if (phase < 0 || phase >= 1) return;
        const radius = 20 * scale;
        const angle = phase * TAU;
        const tipX = x + Math.cos(angle) * radius;
        const tipY = y + Math.sin(angle) * radius * PITCH_SIN;
        this.ctx.globalAlpha = .28;
        this.painter.tri(x, y, tipX, tipY, x + Math.cos(angle - .58) * radius,
            y + Math.sin(angle - .58) * radius * PITCH_SIN, '#6affda');
        this.ctx.globalAlpha = .9;
        this.line(x, y, tipX, tipY, '#90ffe7', 1.6 * scale);
        this.painter.circle(tipX, tipY, 2.1 * scale, '#defff4', 8);
        this.ctx.globalAlpha = 1;
    }

    // Draw each half-link in its tile's depth pass. A taller building in front
    // can then occlude the circuit, including when the deck is turning.
    drawChainRoof(building, offset, pose, cx, cy, size, deck, scale, opacity) {
        const { cells, type } = building;
        const pad = !CONFIG.buildings[type].squad;
        const z = deck + 1 + ((pad ? FACILITY_HEIGHTS.socket : FACILITY_HEIGHTS[type]) + 2) * scale;
        const trim = CONFIG.buildings[type].color;
        const accent = '#d3fffc';
        const solid = this.worldTransform && this.ctx.lineCap === 'butt' && !this.ctx.getLineDash().length &&
            this.primitivePaint(trim);
        const col = offset?.col ?? 0;
        const row = offset?.row ?? 0;
        const start = size * (offset && type !== 'missileTurret' ? .1 : .38);
        this.ctx.globalAlpha = opacity * (.45 + .55 * building.progress);
        for (const [dx, dy] of CARDINAL_EDGES) {
            if (!cells.some(c => c.col === col + dx && c.row === row + dy)) continue;
            if (solid) {
                const from = this.deckProject(pose, cx + dx * start, cy + dy * start, z, this.projectedPoint);
                const to = this.deckProject(pose, cx + dx * size * .5, cy + dy * size * .5, z, this.lineEndPoint);
                this.primitivePaint('#27364d');
                this.submitSolidLine(from, to, (pad ? 7 : 9) * scale, this.worldTransform);
                this.primitivePaint(trim);
                this.submitSolidLine(from, to, (pad ? 5 : 7) * scale, this.worldTransform);
                this.primitivePaint(accent);
                this.submitSolidLine(from, to, (pad ? 1.7 : 2.5) * scale, this.worldTransform);
                continue;
            }
            const trace = [[cx + dx * start, cy + dy * start, z],
                [cx + dx * size * .5, cy + dy * size * .5, z]];
            this.lineWorld(trace, '#27364d', (pad ? 7 : 9) * scale, pose);
            this.lineWorld(trace, trim, (pad ? 5 : 7) * scale, pose);
            this.lineWorld(trace, accent, (pad ? 1.7 : 2.5) * scale, pose);
        }
        this.ctx.globalAlpha = 1;
    }

    // Only the projection changes when the hull moves. Reuse local rectangles,
    // including cropped edges for boards that are not multiples of six.
    drawDeckTiles(base, origin, axes, size) {
        const { cols, rows } = base;
        const region = this.art.region;
        const sprites = this.art.sprites;
        const small = size * Math.hypot(this.worldTransform.a, this.worldTransform.b) <= 12;
        const sprite = small ? sprites.deckSmall : sprites.deckLarge;
        const key = cols + '/' + rows + '/' + small;
        let batch = this.deckTiles.get(key);
        if (!batch || batch.sprite !== sprite || batch.region !== region) {
            const [u, v, du, dv] = this.spriteUV(sprite, region);
            const uv = [], rects = [];
            for (let row = 0; row < rows; row += DECK_REPEAT) {
                const h = Math.min(DECK_REPEAT, rows - row);
                for (let col = 0; col < cols; col += DECK_REPEAT) {
                    const w = Math.min(DECK_REPEAT, cols - col);
                    rects.push(col, row, w, h);
                    uv.push(u, v, du * w / DECK_REPEAT, dv * h / DECK_REPEAT);
                }
            }
            batch = { sprite, region, layer: region.layer, filter: region.filter,
                uvRects: new Float32Array(uv), localRects: new Float32Array(rects),
                matrix: [1,0,0,1,0,0] };
            this.deckTiles.set(key, batch);
        }
        const m = batch.matrix;
        m[0] = axes.ux * size;
        m[1] = axes.uy * size;
        m[2] = axes.vx * size;
        m[3] = axes.vy * size;
        m[4] = origin.x;
        m[5] = origin.y;
        batch.alpha = this.ctx.globalAlpha;
        this.ctx.drawQuads(batch);
    }

    drawDeckGrid(state, pose, gridLeft, gridTop, deck, planning, axes) {
        const { base } = state;
        const size = villageCellSize(base);
        const scale = facilityScale(base);
        const inset = 0.9 * scale;
        const ctx = this.ctx;

        // Orthographic projection makes every cell a translation of the first.
        // Only project the template once, even during a turn or a vertical bob.
        const at = (u, v, z) => this.deckProject(pose, gridLeft + u, gridTop + v, deck + z);
        if (!planning && base.cols >= 12 && this.worldTransform && ctx.forceColor === null && ctx.filter === 'none') {
            this.drawDeckTiles(base, at(0, 0, .2), axes, size);
            return;
        }
        const edge = size - inset;
        const corners = [at(inset, inset, 0.2), at(edge, inset, 0.2), at(edge, edge, 0.2), at(inset, edge, 0.2)];
        const dot = at(size - 4 * scale, size - 3 * scale, 0.4);
        const face = corners.map(() => [0, 0]);
        const ux = axes.ux * size, uy = axes.uy * size;
        const vx = axes.vx * size, vy = axes.vy * size;
        for (let row = 0; row < base.rows; row++) {
            for (let col = 0; col < base.cols; col++) {
                const dx = col * ux + row * vx, dy = col * uy + row * vy;
                const occupied = planning && state.buildings.some((b) => occupiesCell(b, col, row));
                const odd = (row + col) % 2;
                const color = planning
                    ? (occupied ? '#48677b' : odd ? '#719d91' : '#7fa99a')
                    : (odd ? '#546984' : '#5b708b');
                for (let i = 0; i < 4; i++) {
                    face[i][0] = corners[i].x + dx;
                    face[i][1] = corners[i].y + dy;
                }
                ctx.fillTriangleFan(face, color);
                if (planning) {
                    const left = gridLeft + col * size, top = gridTop + row * size;
                    this.lineWorld(
                        [
                            [left, top, deck + 0.35],
                            [left + size, top, deck + 0.35],
                            [left + size, top + size, deck + 0.35],
                            [left, top + size, deck + 0.35],
                            [left, top, deck + 0.35],
                        ],
                        occupied ? '#a7b9c0' : '#d7f9da',
                        1.1,
                        pose,
                    );
                    if (!occupied) {
                        const center = this.deckProject(
                            pose,
                            left + size / 2,
                            top + size / 2,
                            deck + 0.4,
                        );
                        this.line(center.x - 3 * scale, center.y, center.x + 3 * scale, center.y, '#d9f8df', scale);
                        this.line(center.x, center.y - 3 * scale, center.x, center.y + 3 * scale, '#d9f8df', scale);
                    }
                }
                if ((row + col) % 3 === 1) this.painter.circle(dot.x + dx, dot.y + dy, inset, '#c9c7aa');
            }
        }

        // Independent inset marks share the same stroke and never touch cell borders.
        const a = at(4 * scale, 6 * scale, 0.3);
        const b = at(4 * scale, 3 * scale, 0.3);
        const c = at(9 * scale, 3 * scale, 0.3);
        ctx.strokeStyle = '#90a2a4';
        ctx.lineWidth = 0.8 * scale;
        ctx.beginPath();
        for (let row = 0; row < base.rows; row++) {
            for (let col = 0; col < base.cols; col++) {
                const dx = col * ux + row * vx, dy = col * uy + row * vy;
                ctx.moveTo(a.x + dx, a.y + dy);
                ctx.lineTo(b.x + dx, b.y + dy);
                ctx.lineTo(c.x + dx, c.y + dy);
            }
        }
        ctx.stroke();
    }

    rail(left, right, y, z, pose = null) {
        this.lineWorld(
            [
                [left, y, z + 9],
                [right, y, z + 9],
            ],
            '#ebdbc0',
            1.72, pose,
        );
        this.lineWorld(
            [
                [left, y, z + 4],
                [right, y, z + 4],
            ],
            '#ad9f84',
            1.02, pose,
        );
        const count = Math.max(2, Math.round((right - left) / 17));
        for (let i = 0; i <= count; i += 1) {
            const x = left + ((right - left) * i) / count;
            this.lineWorld(
                [
                    [x, y, z + 0.1],
                    [x, y, z + 9],
                ],
                '#e1d8bb',
                1.35, pose,
            );
        }
    }

    bar(x, y, width, fraction, color, height = 5, worldTransform = null) {
        const ctx = this.ctx;
        const bp = x - width / 2;
        const valueWidth = width * clamp(fraction, 0, 1);
        if (this.primitivePaint(color)) {
            const transform = worldTransform ?? ctx.getTransform();
            const cy = y + height / 2;
            const alpha = ctx.globalAlpha;
            this.setPrimitivePaint(this.primitiveColors.get(BAR_BORDER), alpha);
            this.submitFilledPrimitive(1, x, cy, width / 2 + 1, height / 2 + 1, transform);
            this.setPrimitivePaint(this.primitiveColors.get(BAR_EMPTY), alpha);
            this.submitFilledPrimitive(1, x, cy, width / 2, height / 2, transform);
            this.setPrimitivePaint(this.primitiveColors.get(color), alpha);
            this.submitFilledPrimitive(1, bp + valueWidth / 2, cy, valueWidth / 2, height / 2, transform);
            return;
        }
        ctx.fillStyle = BAR_BORDER;
        ctx.fillRect(bp - 1, y - 1, width + 2, height + 2);
        ctx.fillStyle = BAR_EMPTY;
        ctx.fillRect(bp, y, width, height);
        ctx.fillStyle = color;
        ctx.fillRect(bp, y, valueWidth, height);
    }

    drawUnitGroundMarks(unit, point, height, specialArt = SPECIAL_ART[unit.type], magnitude = unitScale(unit)) {
        // Articulated supports already cast their own shadows in the ground pass.
        if (unit.boss) return;
        const clearance = Math.min(1, height / 90);
        this.ctx.globalAlpha = 1 - clearance * 0.64;
        this.sprite(
            'shadow',
            point.x + magnitude,
            point.y + magnitude,
            (specialArt?.shadow[0] ?? 0.46) * magnitude * (1 + clearance * 0.26),
            (specialArt?.shadow[1] ?? 0.5) * magnitude * (1 + clearance * 0.18),
        );
        const color = unit.side === 0
            ? unit.type === 'worker'
                ? '#e9b85d'
                : unit.type === 'shield'
                  ? '#9ae5bd'
                  : '#87d2f0'
            : factionColor(unit.factionId ?? 1);
        const ctx = this.ctx;
        const alpha = (unit.side === 0 ? 0.23 : 0.39) * (1 - clearance * 0.52);
        const radius = unitLevelOf(unit) > 1 || CONFIG.units[unit.type].renderScale ? unit.radius : 9.8;
        if (this.primitivePaint(color, alpha)) {
            this.submitFilledPrimitive(0, point.x, point.y + 1, radius, radius * PITCH_SIN, this.worldTransform ?? ctx.getTransform());
            ctx.globalAlpha = 1;
            return;
        }
        ctx.globalAlpha = alpha;
        // A full ellipse uses the vector renderer's analytic quad.
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(point.x, point.y + 1, radius, radius * PITCH_SIN);
        ctx.fill();
        ctx.globalAlpha = 1;
    }

    prepareUnit(unit, point, now) {
        const phase = idPhase(unit.id);
        const height = unit.z ?? 0;
        const flying = airborne(unit);
        const chargePhase = unit.special?.phase === 'charge';
        const walking =
            !chargePhase && (unit.action === 'walk' || unit.action === 'haul' || unit.action === 'return');
        const magnitude = unitScale(unit);
        const knocked = Boolean(unit.impact);
        const vxFP = unit.impact?.vxFP ?? 0;
        const vyFP = unit.impact?.vyFP ?? 0;
        const velocity = knocked ? Math.hypot(vxFP, vyFP) : 0;
        const charging = isCharging(unit) && velocity >= FP * CONFIG.impact.settleSpeed;
        const windup = unit.special?.phase === 'warning';
        const windupFraction = windup ? phaseProgress(unit.special) : 0;
        let tilt = 0;
        if (!this.reducedMotion && knocked && !charging) {
            const impactCurve = Math.sin(Math.PI * phaseProgress(unit.impact));
            const travel = project(vxFP, vyFP, 0, this.actorDirection);
            const strength = clamp(velocity / (FP * CONFIG.impact.staggerSpeed), 0, 3);
            tilt = (travel.x / (velocity || 1)) * impactCurve * 0.12 * strength;
        }
        const hit = (unit.hitMs || 0) > 0;
        const attack = (unit.attackMs || 0) > 0;
        const recoil =
            hit && !knocked && !flying && !this.reducedMotion
                ? clamp(unit.hitMs / 120, 0, 1)
                : 0;
        const squash = 1 + 0.085 * recoil;
        const aim = unit.bossAction;
        const dir = charging ? Math.atan2(vyFP, vxFP)
            : aim?.angle ?? (aim?.x != null ? Math.atan2(aim.y - unit.y, aim.x - unit.x)
                : Number.isFinite(unit.dir) ? unit.dir : 0);
        const heading = project(Math.cos(dir), Math.sin(dir), 0, this.actorDirection);
        if (charging && !this.reducedMotion)
            tilt += heading.x * 0.16 * (chargeTrailLength(velocity) / 37);
        const lunge = attack && !knocked && !flying && !chargePhase ? Math.min(6, unit.attackMs / 26) : 0;
        const stride = lunge - recoil * 2.5;
        let sx = point.x + heading.x * stride;
        let sy = (height > 0 ? point.y - height * PITCH_COS : point.y) + heading.y * stride;
        const flip = heading.x < -0.24;
        let sprite, rig;
        if (unit.boss) {
            const id = giantId(unit);
            let motion = this.giantMotion.get(unit.id);
            if (motion?.id !== id) {
                motion = createGiantMotion(id);
                this.giantMotion.set(unit.id,motion);
            }
            motion.visible = true;
            rig = motion.pose({
                x: unit.x, y: unit.y, z: height, dir: unit.chain ? unit.dir : dir, chain: unit.chain, now, scale: magnitude,
                attack: aim || windup ? 1 : attack || charging ? 2 : 0,
                airborne: flying, reduced: this.reducedMotion,
            },flip,this.art.giantLighting);
            motion.links = rig.links;
            rig.depth = point.depth;
            sprite = rig.sprite;
            sx = point.x + (rig.shift ?? 0);
            sy = point.y - height * PITCH_COS - (rig.bob ?? 0);
            tilt += rig.tilt ?? 0;
        } else {
            const asset = this.unitFrame(unit, walking || charging, attack, hit, now + phase * 97, flying);
            sprite = this.art.unitLighting.queue(asset, flip);
        }
        if (sprite.tip) {
            const x = sprite.tip.x * (flip ? -1 : 1) * magnitude * squash;
            const y = sprite.tip.y * magnitude / squash;
            this.beamTips.set(unit.id, {
                x: sx + Math.cos(tilt) * x - Math.sin(tilt) * y,
                y: sy + Math.sin(tilt) * x + Math.cos(tilt) * y,
            });
        }
        return { sx, sy, magnitude, squash, tilt, flip, sprite, rig, hit, attack, windup, windupFraction, facingLeft: heading.x < 0 };
    }

    // A local fill over the same alpha mask preserves the posture atlas:
    // units sharing an animation can receive different battlefield lights.
    reflectFlash(point, height, quad) {
        const flash = this.lighting.reflectionAt(point, height);
        if (!flash) return;
        // drawQuads consumes the sprite state synchronously. Share its rectangles
        // without allocating a copy for every illuminated unit in a crowd.
        const fill = this.reflectionQuad;
        fill.layer = quad.layer;
        fill.filter = quad.filter;
        fill.matrix = quad.matrix;
        fill.localRects = quad.localRects;
        fill.uvRects = quad.uvRects;
        fill.alpha = quad.alpha * flash.opacity;
        fill.color = flash.color;
        this.ctx.drawQuads(fill);
    }

    drawFieldWork(unit, pose, now) {
        const { sx, sy } = pose;
        const clock = now + idPhase(unit.id) * 97;
        // Match the strike frame of the actual pick animation, never a timer on the mine.
        if (unit.action === 'mine' && !pose.hit && !this.quietLoot && !this.reducedMotion) {
            const swing = mineSwing(clock);
            if (swing >= 2 && swing < 3)
                this.fxFlash('glow', sx + (pose.flip ? -13 : 13), sy - 4, 11 * (3 - swing), '#fff6bb');
        }
        if (!(unit.carry > 0)) return;
        const sign = pose.flip ? 1 : -1;
        const x = sx + sign * 11;
        const bob = !this.reducedMotion && unit.action === 'haul' ? Math.cos(clock * TAU / 240) : 0;
        const y = sy - 22 + bob * 1.5;
        this.sprite('crate', x, y, 0.5, 0.5, false, sign * bob * 0.07);
        // Use only this frame's fog-filtered villages. The little pennant is
        // the same colour as the owning deck, and never points into the fog.
        const crest = unit.side && this.displayVillageById.get(unit.villageId)?.crest;
        if (crest) {
            // In a fight keep the owner's colours attached to the box,
            // below the health bars instead of drawing a second overhead icon.
            const top = y - (this.quietLoot ? 14 : 25);
            if (!this.quietLoot) this.line(x, y - 8, x, top + 1, '#fff4d5', 1.8);
            this.painter.tri(x, top, x + sign * 15, top + 5, x, top + 11, '#392b3a');
            this.painter.tri(x, top + 1, x + sign * 12, top + 5, x, top + 9, crest.color);
        } else if (!this.quietLoot) this.sprite('partsMark', sx, sy - 41, 0.56);
    }

    drawUnitBody(unit, point, {sprite,sx,sy,magnitude,squash,tilt}) {
        this.sprite(sprite,sx,sy,magnitude*squash,magnitude/squash,false,tilt);
        if (this.ctx.forceColor === null && this.ctx.filter === 'none')
            this.reflectFlash(point, unit.z ?? 0, this.spriteQuad);
    }

    drawUnit(unit, point, pose, now) {
        const { sx, sy, magnitude, flip, hit, attack, windup, windupFraction } = pose;
        const specialArt = SPECIAL_ART[unit.type];
        if (!unit.z) this.drawUnitGroundMarks(unit, point, 0, specialArt, magnitude);
        if (unit.hp <= 0) this.ctx.globalAlpha = 0.58;
        else if (pose.coversHead) this.ctx.globalAlpha = 0.42;
        if (pose.rig) drawRig(this,pose,()=>this.drawUnitBody(unit,point,pose));
        else this.drawUnitBody(unit,point,pose);
        if (hit && unit.hp > 0 && !this.reducedMotion)
            this.fxGlow('glow', sx, sy - 16 * magnitude, 18 * magnitude, 0.27, 1);
        this.ctx.globalAlpha = 1;
        if (specialArt && windup)
            this.drawSpecialUnitCue(unit.type, sx, sy, magnitude, windupFraction, flip);
        if (this.showFieldWork && unit.type === 'worker' && unit.hp > 0) {
            this.drawFieldWork(unit, pose, now);
        } else if (unit.carry > 0) {
            this.sprite('crate', sx + (pose.facingLeft ? 10 : -10), sy - 22, 0.5);
            if (!this.quietLoot) this.sprite('partsMark', sx, sy - 41, 0.56);
        }
        if (unit.boss && unit.hp > 0) {
            const top = pose.rig.links
                ? Math.min(...pose.rig.links.map(seg=>seg.y - 16 * magnitude))
                : sy - 49*magnitude;
            this.drawBossHealth(sx, top-10, unit.hp / unit.maxHp);
        } else if (
            unit.hp > 0 &&
            unit.hp < unit.maxHp &&
            (hit || attack || unit.hp < unit.maxHp * 0.65)
        ) {
            this.bar(
                sx,
                sy - (specialArt?.top ?? 46) * magnitude,
                18 * unitLevelSize(unitLevelOf(unit)),
                unit.hp / unit.maxHp,
                unit.side ? factionColor(unit.factionId ?? 1) : '#93e9b9',
                2,
                this.worldTransform,
            );
        }
        if (!unit.side && !unit.boss && unit.hp > 0 && unitLevelOf(unit) > 1) {
            // A metallic pip above the health bar stays clear of the weapon and face.
            const y = sy - (specialArt?.top ?? 46) * magnitude - 5;
            const width = 7 * magnitude;
            const gold = unitLevelOf(unit) > 2 ? '#fff6b9' : '#ffcc50';
            this.painter.quad(sx - width, y, sx, y - 5, sx + width, y, sx, y + 4, '#23334c');
            this.painter.tri(sx - width + 1, y, sx, y - 4, sx + width - 1, y, gold);
            this.painter.tri(sx - width + 2, y, sx, y + 2, sx + width - 2, y, '#ca7924');
        }
    }

    // Pin the first visible representative of each local squad, never every head in a crowd.
    queueRolePin(unit, pose, base) {
        const icon = ROLE_MARKS[unit.type];
        const pins = this.rolePins;
        if (!icon || unit.side || unit.hp <= 0 || pins.length >= 16) return;
        // A squad on the march is already identified by its rooftop emblem.
        if (unit.action !== 'attack' && hullDistance(base, unit) < CELL.width * 3) return;
        const zoom = this.camera.zoom;
        const x = pose.sx;
        const y = pose.sy - ((SPECIAL_ART[unit.type]?.top ?? 46) + 6) * pose.magnitude - 11 / zoom;
        for (const pin of pins) {
            if (pin.buildingId === unit.buildingId) return;
            const dx = x - pin.x, dy = y - pin.y;
            const distance = icon === pin.icon ? 220 : 30;
            if ((dx * dx + dy * dy) * zoom * zoom < distance * distance) return;
        }
        pins.push({ x, y, icon, buildingId: unit.buildingId });
    }

    drawRolePins() {
        const scale = clamp(0.65 / this.camera.zoom, 0.52, 1.4);
        for (const pin of this.rolePins) {
            this.sprite(pin.icon, pin.x, pin.y, scale);
        }
    }

    drawCorePressure(state, threat) {
        const { base } = state;
        if (base.hp <= 0 || this.planning) return;
        const hit = base.hitMs > 0;
        const point = project(base.x, base.y, this.getDeckHeight(state));
        const invZoom = 1 / this.camera.zoom;
        const { halfWidth, halfHeight } = villageShape(base);
        const radius = Math.hypot(halfWidth, halfHeight);
        if (!this.visible(point.x, point.y, radius + 50 * invZoom)) return;
        if (base.hp < base.maxHp) {
            const hp = base.hp / base.maxHp;
            const color = hp < 0.35 ? danger : hp < 0.6 ? sunlight : '#83e6a9';
            const y = point.y - radius * PITCH_SIN - 15 * invZoom;
            this.bar(point.x, y, 75 * invZoom, hp, color, 5 * invZoom, this.worldTransform);
        }
        if (!hit && !threat?.danger) return;
        // Only a hit on the local core carries its source angle. Radar tracks proximity instead.
        const strike = hit && state.effects.findLast((fx) => fx.type === 'hit' && Number.isFinite(fx.dir));
        if (!strike && !threat?.danger) return;
        const dx = strike ? Math.cos(strike.dir) : threat.x - base.x;
        const dy = strike ? Math.sin(strike.dir) : threat.y - base.y;
        const distance = Math.hypot(dx, dy);
        if (!distance) return;
        const offset = (hullRayDistance(base, dx, dy) + 22 * invZoom) / distance;
        const edge = project(dx * offset, dy * offset);
        const x = point.x + edge.x, y = point.y + edge.y;
        const angle = Math.atan2(edge.y, edge.x);
        const scale = 12 * invZoom;
        const ux = Math.cos(angle) * scale, uy = Math.sin(angle) * scale;
        const hue = strike ? '#ff5660' : '#ffb752';
        if (strike && !this.reducedMotion) this.fxGlow('dangerGlow', x, y, scale * 4, 0.86);
        this.painter.tri(x - ux, y - uy, x + ux + uy, y + uy - ux, x + ux - uy, y + uy + ux, '#571b35');
        this.painter.tri(x - ux * 0.65, y - uy * 0.65, x + ux * 0.8 + uy * 0.7, y + uy * 0.8 - ux * 0.7,
            x + ux * 0.8 - uy * 0.7, y + uy * 0.8 + ux * 0.7, hue);
        this.line(x + ux * 0.6, y + uy * 0.6, x - ux * 0.1, y - uy * 0.1, '#fff6ca', 3 * invZoom);
    }

    drawBossHealth(x, y, fraction) {
        this.bar(x, y, 54, fraction, BOSS_ART.amber, 5, this.worldTransform);
        const { dark, hot } = BOSS_ART;
        this.painter.quad(x - 6, y - 8, x, y - 14, x + 6, y - 8, x, y - 2, dark);
        this.painter.quad(x - 3.5, y - 8, x, y - 11.5, x + 3.5, y - 8, x, y - 4.5, hot);
    }

    unitFrame(unit, moving, attack, hit, clock, flying) {
        // 자폭병은 도화선이 타는 동안 점화 장면을 반복한다.
        const lit = unit.special?.kind === 'fuse' && unit.special.phase === 'warning';
        let motion = flying && !lit ? 'hurt' : 'idle';
        let index = 0;
        if (!this.reducedMotion) {
            if (lit) {
                motion = 'attack';
                index = Math.floor(clock / 110) % 4;
            } else if (flying || (hit && unit.hitStopMs > 0)) {
                motion = 'hurt';
            } else if (unit.hitStopMs > 0 && attack) {
                motion = 'attack';
                index = 1;
            } else if (attack) {
                motion = 'attack';
                const progress = 1 - clamp(unit.attackMs / ATTACK_SHOWN_MS, 0, 1);
                index = Math.min(3, Math.floor(progress * 4));
            } else if (hit && unit.hp > 0) motion = 'hurt';
            else if (unit.action === 'mine') {
                motion = 'attack';
                index = Math.floor(mineSwing(clock));
            }
            else if (moving) {
                motion = 'walk';
                index = Math.floor((clock % 480) / 80);
            } else index = Math.floor((clock % 1200) / 300);
        }
        return UNIT_FRAME_KEYS[unit.type]?.[unit.side ? 1 : 0][motion][index] ??
            `unit:${unit.type}:${motion}:${index}${unit.side ? ':enemy' : ''}`;
    }

    drawChargeTracks(unit, dir, length, color) {
        const ux = Math.cos(dir);
        const uy = Math.sin(dir);
        this.ctx.globalAlpha = 0.74;
        for (const offset of [-1, 1]) {
            const x = unit.x - uy * unit.radius * 0.48 * offset;
            const y = unit.y + ux * unit.radius * 0.48 * offset;
            const tail = project(x - ux * length, y - uy * length);
            const head = project(x - ux * length * 0.22, y - uy * length * 0.22, 1);
            const dx = head.x - tail.x, dy = head.y - tail.y;
            const spread = 2.3 / (Math.hypot(dx, dy) || 1);
            this.painter.tri(tail.x, tail.y, head.x + dy * spread, head.y - dx * spread,
                head.x - dy * spread, head.y + dx * spread, color);
            this.line(head.x - dx * 0.5, head.y - dy * 0.5, head.x, head.y, '#fff4cb', 1.2);
        }
        this.ctx.globalAlpha = 1;
    }

    drawSpecialUnitCue(type, x, y, scale, progress, flip) {
        const { top, glow, hot } = SPECIAL_ART[type];
        const bright =
            !this.reducedMotion && type === 'bomber' ? 0.16 * Math.sin(progress * TAU * 2) : 0;
        const px = x + (type === 'artillery' ? (flip ? -5 : 5) * scale : 0);
        const py = y - (type === 'charger' ? 19 : top - 10) * scale;
        this.ctx.globalAlpha = 0.38 + progress * 0.47 + bright;
        this.fxGlow(glow, px, py, (14 + progress * 8) * scale, 0.9, 0.7);
        this.painter.circle(px, py, 1.6 + progress * 1.5, hot);
        this.ctx.globalAlpha = 1;
    }

    // 광맥 자리: 청록 고리와, 찬 만큼 도는 밝은 호.
    drawDeposit(node) {
        const full = clamp(node.parts / (node.originalParts ?? DEPOSITS[node.deposit]?.max ?? 1), 0, 1);
        const point = project(node.x, node.y);
        const ctx = this.ctx;
        ctx.save();
        ctx.translate(point.x, point.y);
        ctx.scale(1, PITCH_SIN);
        ctx.fillStyle = '#123944';
        ctx.beginPath();
        ctx.arc(0, 0, 34, 0, TAU);
        ctx.fill();
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#102f41';
        ctx.stroke();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#447b7c';
        ctx.stroke();
        ctx.fillStyle = '#d29e55';
        for (let i = 0; i < 4; i++) {
            ctx.fillRect(-3, -31, 6, 3);
            ctx.rotate(Math.PI / 2);
        }
        if (full > 0) {
            ctx.strokeStyle = '#86ffde';
            ctx.beginPath();
            ctx.arc(0, 0, 34, -Math.PI / 2, -Math.PI / 2 + TAU * full);
            ctx.stroke();
            // An ivory contact marks the end of the replenishment arc.
            const angle = TAU * full - Math.PI / 2;
            const x = Math.cos(angle) * 34, y = Math.sin(angle) * 34;
            this.fxGlow('mintGlow', x, y, 12, 0.9);
            ctx.fillStyle = '#fffbdb';
            ctx.beginPath();
            ctx.arc(x, y, 3, 0, TAU);
            ctx.fill();
        }
        ctx.restore();
    }

    depositBadgeHeight(node) {
        if (node.force > 1) return 36;
        return this.showFieldWork && node.parts > mineCapacity / 2 ? 38 : 30;
    }

    drawLoot(node, point, now) {
        const mine = node.deposit !== undefined;
        if (mine) this.drawDeposit(node);
        if (!hasSalvage(node)) return;
        const focus = this.resourceFocus === 'parts';
        if (!mine) {
            // Keep the previous compact combat crate. Both marks share the same
            // capped size and do not shrink while a reward is being collected.
            const amount = node.originalParts ?? node.parts;
            const baseAmount = OPEN_WORLD.baseLoot;
            const fullSizeAmount = 1000;
            const size = 1 + clamp((amount - baseAmount) / (fullSizeAmount - baseAmount), 0, 1);
            if (focus) this.ring(node.x, node.y, 15, '#fff8ce', 1.4 / this.camera.zoom, true);
            this.sprite('crate', point.x, point.y, 0.41 * size);
            this.sprite('partsMark', point.x, point.y - 17 * size, 0.65 * size);
            return;
        }
        const heavy = node.force > 1;
        const scale = heavy ? clamp(0.78 + node.force * 0.042, 0.9, 1.4) : 0.82;
        const radius = heavy ? 25 : 18;
        const pulse = this.reducedMotion ? 0 : Math.sin(now / 440 + idPhase(node.id));
        this.ring(node.x, node.y, radius, '#423729', 4);
        this.ring(node.x, node.y, radius, '#ffe497', 1.8);
        this.fxGlow('glow', point.x, point.y, scale * 32, (focus ? 0.8 : 0.5) + pulse * 0.16, 0.6);
        if (focus)
            this.ring(node.x, node.y, radius + 7 + pulse * 1.5, '#fff8ce', 1.4 / this.camera.zoom, true);
        // The rim measures refill relative to this vein. The stack instead
        // compares the actual parts left across rich and poor veins.
        if (this.showFieldWork && !heavy) {
            const stock = clamp(node.parts / mineCapacity, 0, 1);
            if (stock > .5) {
                this.sprite('crate', point.x - 11, point.y, .64);
                this.sprite('crate', point.x + 11, point.y, .64);
                this.sprite('crate', point.x, point.y - 12, .64);
            } else this.sprite('crate', point.x, point.y, .42 + stock * .8);
        } else {
            if (heavy) this.sprite('crate', point.x + 9, point.y + 2, scale * 0.67);
            this.sprite(heavy ? 'heavyCrate' : 'crate', point.x, point.y, scale);
        }
        this.sprite('partsMark', point.x, point.y - this.depositBadgeHeight(node), 0.65);
        if (pulse > 0 && !node.carriers?.length) {
            this.ctx.globalAlpha = pulse * 0.85;
            this.fxFlash('glow', point.x + 6, point.y - scale * 19, 10, '#fffce2');
            this.ctx.globalAlpha = 1;
        }
    }

    // Soft falloff uses the existing atlas. Preserve the parent effect's fade
    // and keep hot cores small so overlapping attacks don't obscure silhouettes.
    fxGlow(name, x, y, radius, strength = 1, aspect = 1, angle = 0) {
        const alpha = this.ctx.globalAlpha;
        this.ctx.globalAlpha = alpha * strength * (this.reducedMotion ? 0.55 : 1);
        this.sprite(name, x, y, radius / 24, radius * aspect / 24, false, angle);
        this.ctx.globalAlpha = alpha;
    }

    fxFlash(name, x, y, radius, hot) {
        this.fxGlow(name, x, y, radius, 0.8);
        const w = radius * (this.reducedMotion ? 0.22 : 0.44);
        const h = w * 0.24;
        this.painter.quad(x - w, y, x, y - h, x + w, y, x, y + h, hot);
        if (!this.reducedMotion)
            this.painter.quad(x, y - w * 0.7, x + h * 0.7, y, x, y + w * 0.7, x - h * 0.7, y, hot);
    }

    fxStreak(x, y, angle, length, radius, accent, hot, glow) {
        const u = Math.cos(angle), v = Math.sin(angle);
        const tail = this.reducedMotion ? radius * 2 : length;
        const backX = x - u * tail, backY = y - v * tail;
        this.fxGlow(glow, (x + backX) / 2, (y + backY) / 2, tail, 0.64, 0.45, angle);
        this.painter.tri(backX, backY, x + v * radius, y - u * radius,
            x - v * radius, y + u * radius, accent);
        this.line(x - u * tail * 0.55, y - v * tail * 0.55, x, y, hot, radius * 0.48);
        this.painter.circle(x, y, radius * 0.82, hot, 8);
    }

    // Reuse the simulation's perimeter and phase. Only the visible tails trail
    // the contact point. Each orb remains in the chip's normal depth order.
    queueOrbitBodies(state, list) {
        let index = 0;
        for (const village of state.villages) {
            const { base, factionId } = village;
            const orbit = base.orbit;
            if (!orbit?.count || base.hp <= 0) continue;
            const { count, phase, clearance, fast, powered } = orbit;
            const { idleSpeed, activeSpeed } = CONFIG.buildings.orbit.weapon;
            const speed = orbit.speed ?? idleSpeed;
            const z = ORBIT_CLEARANCE_Z + this.villageLift(village);
            const momentum = clamp((speed - idleSpeed) / (activeSpeed - idleSpeed), 0, 1);
            const tailLength = 16 + momentum * 28;
            const tail = tailLength / (2 * Math.PI * OrbitMotion.radius(base, clearance));
            orbitGeometry(base, clearance, phase, count, this.orbitTips);
            orbitGeometry(base, clearance, (phase + 1 - tail) % 1, count, this.orbitTails);
            for (let i = 0; i < count; i++) {
                const tip = this.orbitTips[i];
                const entry = this.orbitPool[index] ??= { kind: 'orb', p: {}, item: {}, tail: {} };
                const { item, p } = entry;
                item.z = z;
                project(tip.x, tip.y, z, p);
                p.depth += (z - ORBIT_CLEARANCE_Z) * PITCH_SIN / PITCH_COS;
                if (!this.visible(p.x, p.y, 64)) continue;
                item.x = tip.x;
                item.y = tip.y;
                item.active = fast && powered[i % powered.length];
                item.momentum = momentum;
                item.enemy = factionId !== 0;
                const previous = this.orbitTails[i];
                project(previous.x, previous.y, item.z, entry.tail);
                list.push(entry);
                index++;
            }
        }
    }

    drawOrbitBody({ p, item, tail }) {
        const { active, enemy, z, momentum } = item;
        const art = CONFIG.buildings.orbit;
        const r = art.weapon.orbRadius * (.65 + .35 * momentum);
        const glow = enemy ? 'dangerGlow' : 'mintGlow';
        const tint = enemy ? '#ff677b' : art.color;
        this.ctx.globalAlpha = this.planning ? .4 : .78 + .22 * momentum;
        this.sprite('shadow', p.x, p.y + z * PITCH_COS, r / 25);
        if (!this.reducedMotion) {
            const dx = p.x - tail.x, dy = p.y - tail.y;
            this.fxStreak(p.x, p.y, Math.atan2(dy, dx), Math.hypot(dx, dy), r * .62,
                tint, '#fff6ce', glow);
        }
        this.fxGlow(glow, p.x, p.y, r * 2.4);
        const face = enemy ? (active ? 'rivalOrbitActive' : 'rivalOrbitIdle')
            : (active ? 'orbitActive' : 'orbitIdle');
        this.sprite(face, p.x, p.y, r / 9);
        this.ctx.globalAlpha = 1;
    }

    drawProjectile(projectile) {
        if (projectile.special === 'artillery') {
            this.drawLobbedShell(projectile);
            return;
        }
        const turret = TURRET_ART[projectile.turret];
        if (turret) {
            if (projectile.turret === 'capacitorTurret') this.drawHighArc(projectile, turret);
            else if (projectile.turret === 'missileTurret') this.drawComet(projectile, turret);
            else this.drawTurretProjectile(projectile, turret);
            return;
        }
        const p = project(projectile.x, projectile.y, 11);
        if (!this.visible(p.x, p.y)) return;
        const target = project(
            projectile.tx ?? projectile.x + 1,
            projectile.ty ?? projectile.y,
            11,
        );
        const angle = Math.atan2(target.y - p.y, target.x - p.x);
        const hot = projectile.side ? '#ffc09b' : '#d5fff8';
        const trail = projectile.side ? '#f46e91' : '#6cdbe8';
        this.fxStreak(p.x, p.y, angle, 16, 3, trail, hot, projectile.side ? 'dangerGlow' : 'mintGlow');
    }

    drawLobbedShell(shot) {
        const { accent, hot, muzzleHeight, scale } = SPECIAL_ART.artillery;
        const t = clamp(shot.ageMs / shot.durationMs, 0, 1);
        const height = (fraction) =>
            muzzleHeight * (1 - fraction) + Math.sin(Math.PI * fraction) * 73;
        const dx = shot.tx - shot.originX;
        const dy = shot.ty - shot.originY;
        const flip = project(dx, dy).x / (Math.hypot(dx, dy) || 1) < -0.24;
        const p = project(shot.x, shot.y, height(t));
        if (!this.visible(p.x, p.y, 100)) return;
        const offset = (flip ? -5 : 5) * scale * (1 - t);
        p.x += offset;
        if (!this.reducedMotion) {
            const tailFraction = Math.max(0, t - 0.08);
            const tail = project(
                shot.originX + dx * tailFraction,
                shot.originY + dy * tailFraction,
                height(tailFraction),
            );
            const vx = p.x - tail.x - offset, vy = p.y - tail.y;
            this.fxStreak(p.x, p.y, Math.atan2(vy, vx), Math.hypot(vx, vy), 5, accent, hot, 'glow');
        }
        this.fxGlow('dangerGlow', p.x, p.y, 18);
        this.painter.circle(p.x, p.y, 7, '#79475d');
        this.painter.circle(p.x, p.y, 5.5, accent);
        this.painter.circle(p.x - 1.5, p.y - 1.8, 2.3, hot);
    }

    drawLobbedShellGround(shot) {
        this.drawRadialThreat(shot.tx, shot.ty, shot.blastRadius, shot.special,
            clamp(shot.ageMs / shot.durationMs, 0, 1), true, shot.side);
        const ground = project(shot.x, shot.y);
        if (!this.visible(ground.x, ground.y, 12)) return;
        this.ctx.globalAlpha = 0.57;
        this.painter.ellipse(ground.x, ground.y, 6, 6 * PITCH_SIN, '#2d2a36', 12);
        this.ctx.globalAlpha = 1;
    }

    launchHeight(shot, art) {
        return this.getDeckHeight({ base: shot.launchDeck, elapsedMs: shot.launchDeck.timeMs }) +
            art.muzzleHeight * facilityScale(shot.launchDeck) + 1;
    }

    drawTurretProjectile(shot, art) {
        const traveled = shot.ageMs * shot.speed / 1000;
        const remaining = Math.hypot(shot.tx - shot.x, shot.ty - shot.y);
        const fraction = clamp(traveled / (traveled + remaining || 1), 0, 1);
        const z = this.launchHeight(shot, art) * (1 - fraction) + 13 * fraction;
        const p = project(shot.x, shot.y, z);
        if (!this.visible(p.x, p.y)) return;
        const goal = project(shot.tx, shot.ty, 13);
        this.fxStreak(p.x, p.y, Math.atan2(goal.y - p.y, goal.x - p.x),
            21, 3, art.accent, art.hot, 'mintGlow');
    }

    drawHighArc(shot, art) {
        const t = clamp(shot.ageMs / shot.durationMs, 0, 1);
        const launch = this.launchHeight(shot, art);
        const z = shot.z + launch * Math.max(0, 1 - 2 * t);
        const p = project(shot.x, shot.y, z);
        if (!this.visible(p.x, p.y, 100)) return;
        if (!this.reducedMotion) {
            // The target is stationary. Reconstruct the short tail from that
            // same arc so it curves around the apex instead of pointing down.
            const { arcHeight } = CONFIG.buildings[shot.turret].weapon;
            let previous = p;
            for (let i = 1; i <= 5; i++) {
                const u = Math.max(0, t - .016 * i);
                const tail = project(
                    shot.originX + (shot.tx - shot.originX) * u,
                    shot.originY + (shot.ty - shot.originY) * u,
                    4 * arcHeight * u * (1 - u) + launch * Math.max(0, 1 - 2 * u),
                );
                this.line(previous.x, previous.y, tail.x, tail.y, art.accent, 8 - i * 1.45);
                this.line(previous.x, previous.y, tail.x, tail.y, art.hot, 3.6 - i * .7);
                previous = tail;
                if (!u) break;
            }
        }
        this.fxGlow('glow', p.x, p.y, 28, .8);
        this.painter.circle(p.x, p.y, 9, '#563344');
        this.painter.circle(p.x, p.y, 7.5, art.accent);
        this.painter.circle(p.x - 1, p.y - 2, 5, art.hot);
        this.painter.circle(p.x - 2, p.y - 3, 2.5, '#ffffff');
    }

    drawComet(shot, art) {
        const age = shot.ageMs - shot.delayMs;
        if (age < 0) return;
        const { riseMs, hoverMs } = CONFIG.buildings[shot.turret].weapon;
        const lift = clamp(age / riseMs, 0, 1);
        const turn = clamp((age - riseMs) / hoverMs, 0, 1);
        const z = shot.z + this.launchHeight(shot, art) * (1 - lift);
        const p = project(shot.x, shot.y, z);
        if (!this.visible(p.x, p.y, 72)) return;
        const goal = project(shot.tx, shot.ty, 8);
        const delta = Math.atan2(goal.x - p.x, p.y - goal.y);
        const heading = -Math.PI / 2 + delta * turn * turn * (3 - 2 * turn);
        const scale = clamp(1.1 / this.camera.zoom, 1, 1.6);
        const glow = shot.side ? 'dangerGlow' : 'glow';
        const flame = Math.max(.4, Math.abs(2 * turn - 1));
        const backX = p.x - Math.cos(heading) * 10 * scale;
        const backY = p.y - Math.sin(heading) * 10 * scale;
        const thrust = (8 + 20 * flame + 22 * turn) * scale;
        this.fxStreak(backX, backY, heading, thrust, 4 * scale, art.accent, art.hot, glow);
        if (!this.reducedMotion && turn > 0) {
            const dx = Math.cos(heading), dy = Math.sin(heading);
            for (let i = 1; i <= 3; i++) {
                const gap = (i + (age % 120) / 120) * thrust * .24;
                const drift = Math.sin(age * .027 + i + shot.slot) * scale * i;
                this.painter.circle(backX - dx * gap - dy * drift, backY - dy * gap + dx * drift,
                    (2.4 - .45 * i) * scale, i === 1 ? art.hot : art.accent, 6);
            }
        }
        this.sprite('comet', p.x, p.y, scale, scale, false, heading + Math.PI / 2);
    }

    drawTurretEffect(effect, art, t) {
        const targetZ = 13;
        const { x, y, launchDeck: launch } = effect;
        const z = launch && effect.type !== 'turret-impact' && !(effect.hop > 0)
            ? this.getDeckHeight({ base: launch, elapsedMs: launch.timeMs }) + art.muzzleHeight * facilityScale(launch) + 1
            : targetZ;
        const tip = effect.hop === 0 && this.beamTips.get(effect.sourceId);
        const from = tip || project(x, y, z);
        const glow = effect.turret === 'capacitorTurret' || effect.turret === 'missileTurret' ? 'glow' : 'mintGlow';
        if (effect.type === 'turret-fire') {
            if (effect.side) {
                // Mark the firing mount, then show only the facing portion of
                // its reach so a battery never covers the whole board in rings.
                const { range } = CONFIG.buildings[effect.turret].weapon;
                const direction = project(effect.tx - x, effect.ty - y);
                const angle = Math.atan2(direction.y / PITCH_SIN, direction.x);
                const ground = project(x, y);
                const ctx = this.ctx;
                ctx.save();
                ctx.translate(ground.x, ground.y);
                ctx.scale(1, PITCH_SIN);
                ctx.beginPath();
                ctx.arc(0, 0, range, angle - Math.PI / 8, angle + Math.PI / 8);
                ctx.lineWidth = 2 / this.camera.zoom;
                ctx.strokeStyle = danger;
                ctx.stroke();
                ctx.restore();
                this.ring(x, y, 16, danger, 2 / this.camera.zoom, false, z);
            }
            this.fxFlash(glow, from.x, from.y, 26 - t * 12, art.hot);
            if (this.reducedMotion) return;
            for (let i = 0; i < 4; i += 1) {
                const a = idPhase(effect.id) + (i * TAU) / 4;
                const u = Math.cos(a),
                    v = Math.sin(a);
                this.line(
                    from.x + u * 4,
                    from.y + v * 4,
                    from.x + u * (8 + 7 * t),
                    from.y + v * (8 + 7 * t),
                    art.accent,
                    1.45,
                );
            }
            return;
        }
        if (effect.type === 'turret-impact') {
            this.fxFlash(glow, from.x, from.y, 25 * (1 - t * .5), art.hot);
            this.ring(x, y, 5 + 11 * t, art.accent, 2 * (1 - t), false, targetZ);
            return;
        }
        const to = project(effect.tx, effect.ty, targetZ);
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const length = Math.hypot(dx, dy) || 1;
        const phase = idPhase(effect.id);
        this.fxGlow(glow, from.x, from.y, 17, 0.7);
        let px = from.x;
        let py = from.y;
        for (let i = 1; i <= 5; i += 1) {
            const progress = i / 5;
            const skew = i === 5 || this.reducedMotion ? 0 :
                Math.sin(phase + i * 4.3) * Math.min(7, length * 0.15);
            const qx = from.x + dx * progress - (dy * skew) / length;
            const qy = from.y + dy * progress + (dx * skew) / length;
            this.line(px, py, qx, qy, art.accent, 4.3);
            this.line(px, py, qx, qy, art.hot, 1.4);
            px = qx;
            py = qy;
        }
        this.fxFlash(glow, to.x, to.y, 24, art.hot);
        this.ring(effect.tx, effect.ty, 9 + 5 * t, art.accent, 1.5);
        if (effect.turret && !this.reducedMotion) {
            for (let i = 0; i < 3; i++) {
                const angle = phase + TAU * i / 3;
                const radius = 9 + 11 * t;
                this.line(to.x, to.y, to.x + Math.cos(angle) * radius, to.y + Math.sin(angle) * radius,
                    art.accent, 1.8);
            }
        }
    }

    // Keep the last hull pose while power drains. The shell goes behind units
    // and loot, so even an overlapping village never hides its reward.
    drawCollapseDeck(effect) {
        const { x, y, radius: w, halfHeight: h, dir, ageMs } = effect;
        if (ageMs >= COLLAPSE_DECK_END_MS || this.reducedMotion) return;
        const p = project(x, y);
        if (!this.visible(p.x, p.y, w + h)) return;
        const pose = { x, y, c: Math.cos(dir), s: Math.sin(dir) };
        const drain = clamp(ageMs / IC_COLLAPSE.burstMs, 0, 1);
        const fade = 1 - clamp((ageMs - IC_COLLAPSE.burstMs) / COLLAPSE_FADE_MS, 0, 1);
        const z = 34 * fade;
        const ctx = this.ctx;
        ctx.globalAlpha = fade;
        this.worldRect(x - w, y - h, x + w, y + h, z - 13, '#0e182b', pose);
        this.worldRect(x - w, y - h, x + w, y + h, z, '#586479', pose);
        this.worldRect(x - w + 4, y - h + 4, x + w - 4, y + h - 4, z, '#202b43', pose);
        for (const sign of [-1, 1]) {
            for (let i = -4; i <= 4; i++) {
                const u = x + i * w / 5;
                const edge = y + sign * h;
                this.lineWorld([[u, edge, z], [u, edge + sign * 13, z - 9]], '#f2ca80', 5, pose);
                const bend = y + sign * (h * 0.3 + Math.abs(i) * 4);
                const trace = [[u, edge, z], [u, bend, z], [x + (u - x) * .45, y, z]];
                this.lineWorld(trace, Math.abs(i) < 5 * (1 - drain) ? cyan : '#495770', 2, pose);
            }
            for (const d of [-1, 1]) {
                const dx = sign * w * drain, dy = d * h * drain;
                const crack = [[x, y, z], [x + dx * .49, y + dy * .33, z],
                    [x + dx * .37, y + dy * .62, z], [x + dx * .87, y + dy, z]];
                this.lineWorld(crack, '#ff7935', 6, pose);
                this.lineWorld(crack, '#fff3bb', 2.6, pose);
            }
        }
        const center = project(x, y, z);
        this.fxFlash('glow', center.x, center.y, w * (.24 + .54 * drain), '#fff7bf');
        ctx.globalAlpha = 1;
    }

    drawCollapseBurst(effect, t) {
        const { x, y, ageMs, durationMs, radius } = effect;
        const p = project(x, y, 25);
        if (!this.visible(p.x, p.y, radius * 2)) return;
        if (this.reducedMotion) {
            this.ctx.globalAlpha = 1 - t;
            this.ring(x, y, radius * .65, sunlight, 4);
            this.ctx.globalAlpha = 1;
            return;
        }
        if (ageMs < IC_COLLAPSE.burstMs) return;
        const u = (ageMs - IC_COLLAPSE.burstMs) / (durationMs - IC_COLLAPSE.burstMs);
        const flash = Math.max(0, 1 - u * 3);
        this.ctx.globalAlpha = (1 - u) ** 2;
        this.ring(x, y, radius * (.4 + 1.25 * Math.sqrt(u)), '#ffdd88', 6);
        if (flash) {
            this.fxGlow('dangerGlow', p.x, p.y, radius * 1.6, flash, PITCH_SIN);
            this.fxFlash('glow', p.x, p.y, radius * flash, '#fff8de');
        }
        // Reuse the event seed and its presentation clock for ballistic fragments.
        // Drop the hot tails first, leaving copper pins and dark chip fragments.
        this.ctx.globalAlpha = Math.min(1, (1 - u) * 3);
        const phase = idPhase(effect.id);
        for (let i = 0; i < 18; i++) {
            const angle = phase + i * 2.399;
            const dx = Math.cos(angle), dy = Math.sin(angle);
            const travel = radius * (.75 + (i % 5) * .2);
            const arc = 210 + (i % 4) * 70;
            const distance = radius * .16 + u * travel;
            const lift = (1 - u) * (25 + u * arc);
            const tip = project(x + distance * dx, y + distance * dy, lift);
            if (i % 3 === 0) {
                const spin = angle + u * (i % 2 ? 7 : -9);
                const a = Math.cos(spin) * 7, b = Math.sin(spin) * 7;
                this.painter.quad(tip.x + a, tip.y + b, tip.x - b, tip.y + a,
                    tip.x - a, tip.y - b, tip.x + b, tip.y - a, '#293753');
                this.line(tip.x + a, tip.y + b, tip.x - b, tip.y + a, sunlight, 2);
            } else {
                const velocity = project(travel * dx, travel * dy, (1 - 2 * u) * arc - 25);
                const heading = Math.atan2(velocity.y, velocity.x);
                this.fxStreak(tip.x, tip.y, heading, 28 - 20 * u, 3.2, '#ff942c', '#fff6c4', 'glow');
            }
        }
        this.ctx.globalAlpha = 1;
    }

    drawEffect(effect) {
        const t = clamp(effect.ageMs / effectDuration(effect), 0, 1);
        if (t >= 1) return;
        if (effect.type === 'machine') {
            if (Number.isFinite(effect.tx) && Number.isFinite(effect.ty)) {
                const tip = project(effect.tx, effect.ty, 10);
                this.fxFlash('glow', tip.x, tip.y, 28 * (1 - t), '#ffe39c');
            }
            return;
        }
        if (effect.type === 'ic-collapse') return this.drawCollapseBurst(effect, t);
        if (effect.type === 'orbit-hit') {
            const z = effect.z ?? ORBIT_CLEARANCE_Z;
            const tip = project(effect.x, effect.y, z);
            if (!this.visible(tip.x, tip.y, 48)) return;
            const tint = effect.side ? '#ff8690' : '#81f3ff';
            const glow = effect.side ? 'dangerGlow' : 'mintGlow';
            this.fxFlash(glow, tip.x, tip.y, 42 * (1 - t), '#fff7d1');
            this.ring(effect.x, effect.y, 12 + 22 * t, tint, 3 * (1 - t), false, z);
            if (!this.reducedMotion) {
                const target = project(effect.tx, effect.ty, z);
                const angle = Math.atan2(target.y - tip.y, target.x - tip.x);
                for (let i = -1; i <= 1; i++) {
                    const dx = Math.cos(angle + i * .75), dy = Math.sin(angle + i * .75);
                    const distance = 9 + t * (i ? 29 : 42);
                    const end = distance + (1 - t) * 14;
                    this.line(tip.x + dx * distance, tip.y + dy * distance,
                        tip.x + dx * end, tip.y + dy * end, i ? tint : '#fff7d1', 3 * (1 - t));
                }
            }
            return;
        }
        if (effect.type === 'magnet') {
            this.drawMagnetPickup(effect, t);
            return;
        }
        const height = effect.z ?? 0;
        const p = project(effect.x, effect.y, height);
        const turret =
            TURRET_ART[effect.turret] ??
            (effect.type === 'turret-arc' ? SPECIAL_ART.electric : null);
        const bossPattern = effect.attackKind === BOSS_PATTERN_EFFECT && bossPatternSpec(effect.patternId);
        const margin = bossPattern ? effect.radius + (bossPattern.width ?? 0) + 40 :
            effect.type === 'village-landing' ? effect.radius : turret ? 320 : 190;
        if (!this.visible(p.x, p.y, margin)) {
            const beam = ['turret-arc', 'pierce', 'repair-beam'].includes(effect.type);
            const groundWave = effect.attackKind === 'fuse' && height > 0 &&
                this.visible(p.x, p.y + height * PITCH_COS, effect.radius);
            if (!groundWave && !(beam && this.visibleSegment(p, project(effect.tx, effect.ty), 40))) return;
        }
        const fades = 1 - t;
        this.ctx.globalAlpha = fades;
        if (['pierce', 'repair-beam', 'shield-block'].includes(effect.type)) {
            this.drawUnitEffect(effect, t);
        } else if (effect.attackKind) {
            this.drawSpecialEffect(effect, t, p);
        } else if (turret) {
            this.drawTurretEffect(effect, turret, t);
        } else if (effect.type === 'village-landing') {
            const radius = effect.radius * (this.reducedMotion ? 1 : 0.5 + 0.5 * (1 - fades ** 3));
            this.ring(effect.x, effect.y, radius, '#3c302b', 7);
            this.ring(effect.x, effect.y, radius, '#e6b679', 3);
            if (!this.reducedMotion) this.fxGlow('glow', p.x, p.y, radius, 0.35 * fades, PITCH_SIN);
        } else if (effect.type === 'ring') {
            const max = effect.radius || 38;
            const radius = max * (this.reducedMotion ? 1 : Math.max(0.09, t));
            const stroke = Math.max(1, 5 * fades);
            this.ring(effect.x, effect.y, radius, '#226f72', stroke + 2);
            this.ring(effect.x, effect.y, radius, cyan, stroke);
        } else if (effect.type === 'hit' || effect.type === 'kill') {
            this.drawContactSparks(effect, p, t);
        } else if (effect.type === 'command') {
            const attack = effect.command === 'attack';
            const radius = this.reducedMotion ? 30 : 8 + 31 * t;
            this.fxGlow(attack ? 'glow' : 'mintGlow', p.x, p.y, radius, 0.5, PITCH_SIN);
            this.ring(effect.x, effect.y, radius, attack ? sunlight : cyan, 2.2 / this.camera.zoom);
        } else if (effect.type === 'energy') {
            const state = this.villageFrame(effect.villageId);
            const core = state?.buildings.find((b) => b.type === 'core');
            if (core) {
                const {x:wx,y:wy} = getBuildingPosition(state.base,core,this.buildingPoint);
                const lift = this.reducedMotion ? 0 : t * 12;
                const roof = project(
                    wx,
                    wy,
                    this.getDeckHeight(state) + FACILITY_HEIGHTS.core * facilityScale(state.base) + 20 + lift,
                );
                this.fxGlow('mintGlow', roof.x, roof.y, 21, 0.76);
                this.sprite('energyMark', roof.x, roof.y, this.reducedMotion ? 0.72 : 0.65 + t * 0.15);
            }
        } else if (effect.type === 'deposit' || effect.type === 'produce') {
            const deposit = effect.type === 'deposit';
            const delivery = deposit && this.showFieldWork && effect.side;
            const color = delivery ? this.displayVillageById.get(effect.villageId)?.crest?.color ?? danger
                : deposit ? sunlight : cyan;
            if (delivery && !this.quietLoot) {
                const height = this.reducedMotion ? 0 : Math.sin(t * Math.PI) * 12;
                this.sprite('crate', p.x, p.y - 44 - height, .55 * (1 - t));
            }
            const glow = deposit ? 'glow' : 'mintGlow';
            this.ring(effect.x, effect.y, this.reducedMotion ? 24 : 10 + 28 * t, color, 2.1);
            this.fxGlow(glow, p.x, p.y, 32, 0.64, PITCH_SIN);
            if (!this.reducedMotion) {
                const phase = idPhase(effect.id) + t * 2;
                for (let i = 0; i < 3; i += 1) {
                    const angle = phase + (i * TAU) / 3;
                    const x = p.x + Math.cos(angle) * 14;
                    const y = p.y - t * 38 + Math.sin(angle) * 7;
                    const r = 2.8 - t;
                    this.painter.quad(x - r, y, x, y - r * 1.5, x + r, y, x, y + r * 1.5,
                        i === 0 ? '#fff9da' : color);
                }
            }
        }
        this.ctx.globalAlpha = 1;
    }

    drawMagnetPickup(effect, t) {
        const village = this.villageFrame(effect.villageId);
        const magnet = village?.buildings.find(b => b.id === effect.buildingId);
        if (!magnet || magnet.type !== 'magnet') return;
        const target = getBuildingPosition(village.base, magnet, this.buildingPoint);
        const z = this.getDeckHeight(village) + (FACILITY_HEIGHTS.magnet + 25) * facilityScale(village.base);
        const tip = project(target.x, target.y, z);
        if (this.reducedMotion || this.planning) {
            this.fxGlow('glow', tip.x, tip.y, 14, 1 - t);
            return;
        }
        // Accelerate the box into the moving receiver on a short arcing path.
        const u = t * (.3 + .7 * t);
        const p = project(effect.x + (target.x - effect.x) * u, effect.y + (target.y - effect.y) * u,
            8 + (z - 8) * u + 160 * t * (1 - t));
        if (!this.visible(p.x, p.y, 48)) return;
        const angle = Math.atan2(tip.y - p.y, tip.x - p.x);
        this.ctx.globalAlpha = Math.min(1, (1 - t) * 5);
        this.fxStreak(p.x, p.y, angle, 12 + 18 * t, 3, '#ffc65f', '#fff4cc', 'glow');
        if (u > .55) {
            const pull = (u - .55) / .45;
            this.fxGlow('mintGlow', tip.x, tip.y, 12 + 20 * pull, pull);
        }
        this.sprite('crate', p.x, p.y, .55 - .28 * u);
        this.ctx.globalAlpha = 1;
    }

    drawContactSparks(effect, point, progress) {
        const defeated = effect.type === 'kill';
        const strength = defeated ? 1 : effect.heavyHit ? 1.55 : clamp(effect.impactStrength ?? 1, 0.65, 1.6);
        const distance = 4 + (this.reducedMotion ? 0.35 : progress) * (defeated ? 17 : 10) * strength;
        const tail = (defeated ? 7 : 5) * (1 - progress);
        const count = this.reducedMotion ? 1 : defeated || effect.heavyHit ? 4 : 2;
        const direction = idPhase(effect.id);
        const glow = effect.side ? 'dangerGlow' : 'glow';
        const y = point.y - 8;
        this.fxGlow(glow, point.x, y, (defeated ? 24 : 13) * strength, defeated ? 0.78 : 0.42);
        if (effect.heavyHit && !this.reducedMotion && progress < 0.55)
            this.fxFlash(glow, point.x, y, 19 * (1 - progress), '#fff3cd');
        for (let i = 0; i < count; i++) {
            const angle = direction + i * 2.39;
            const dx = Math.cos(angle);
            const dy = Math.sin(angle);
            const start = distance * (i % 2 ? 0.7 : 1);
            const px = point.x + dx * start, py = y + dy * start;
            this.painter.tri(px - dy * 1.35, py + dx * 1.35,
                px + dy * 1.35, py - dx * 1.35, px + dx * tail, py + dy * tail,
                i % 2 ? (effect.side ? danger : sunlight) : '#fff5c4');
        }
    }

    drawCombatLabels(effects, localCoreId, options = {}) {
        const tracks = this.combatLabels;
        const scene = options.title ? null : `${this.displaySource?.mode}:${this.displaySource?.seed}:${this.campaignBoard}:${localCoreId}`;
        tracks.advance(scene, options.paused || options.hidden ? 0 : Math.min(50, options.frameTimeMs ?? 0));
        if (scene == null) return;
        const boxes = this.combatLabelBoxes;
        boxes.length = 0;
        const invZoom = 1 / this.camera.zoom;
        for (const track of tracks.active)
            boxes.push({ x: track.x, y: track.y - track.slot * invZoom, width: track.width * invZoom });

        const candidates = this.combatLabelCandidates;
        for (const list of candidates) list.length = 0;
        for (const effect of effects) {
            if (!combatLabelLife(effect) || tracks.seen.has(effect.id)) continue;
            const localCore = effect.targetCoreId != null && effect.targetCoreId === localCoreId;
            candidates[localCore ? 2 : effect.heavyHit ? 1 : 0].push(effect);
        }
        for (let tier = 2; tier >= 0; tier--)
            this.admitCombatLabelTier(candidates[tier], tier, invZoom);
        for (const track of tracks.active) this.drawCombatLabel(track, invZoom);
        this.ctx.globalAlpha = 1;
    }

    admitCombatLabelTier(effects, tier, invZoom) {
        const limit = tier === 2 ? COMBAT_LABELS.maxCore : tier === 1 ? COMBAT_LABELS.maxHeavy :
            this.narrow ? 9 : COMBAT_LABELS.maxOrdinary;
        const tracks = this.combatLabels;
        for (const effect of effects) {
            tracks.admit(effect, tier, limit, () => {
                const heal = effect.type === 'repair-beam';
                const radius = heal ? effect.targetRadius : effect.radius;
                const z = (heal ? effect.targetZ : effect.z) ?? 0;
                const point = project(heal ? effect.tx : effect.x, heal ? effect.ty : effect.y, z);
                if (!this.visible(point.x, point.y, 128)) return null;
                const y = point.y - Math.max(20, Math.min(60, (radius ?? 10) * 1.65));
                const width = COMBAT_GLYPH_ADVANCE * (String(effect.value).length + (heal ? 1 : 0)) * 1.3;
                const slot = this.placeCombatLabel(point.x, y, width * invZoom, invZoom);
                if (slot < 0) return null;
                return { x: point.x, y, width, slot, ink: heal ? 'repair' : ['hit', 'heavy', 'danger'][tier] };
            });
        }
    }

    drawCombatLabel(track, invZoom) {
        const pose = combatLabelPose(track.effect, this.reducedMotion, this.combatLabels.age(track), track.launch);
        if (!pose) return;
        const x = track.x + pose.shift * invZoom;
        const y = track.y - (track.slot + 9 + pose.lift) * invZoom;
        const step = COMBAT_GLYPH_ADVANCE * pose.scale * invZoom;
        if (!this.visible(x, y, 32)) return;
        this.ctx.globalAlpha = pose.alpha;
        for (let j = 0; j < pose.text.length; j++)
            this.sprite(`combat:${track.ink}:${pose.text[j]}`, x + (j - (pose.text.length - 1) / 2) * step,
                y, pose.scale * invZoom);
    }

    placeCombatLabel(x, y, width, invZoom) {
        for (let slot = 0; slot < 3; slot++) {
            const offset = slot * 22;
            const lifted = y - offset * invZoom;
            if (this.combatLabelBoxes.some(box => Math.abs(box.x - x) < (box.width + width) / 2 &&
                Math.abs(box.y - lifted) < 18 * invZoom)) continue;
            this.combatLabelBoxes.push({ x, y: lifted, width });
            return offset;
        }
        return -1;
    }

    villageFrame(id = 0) {
        return this.displayVillageById.get(id) ?? null;
    }

    drawUnitEffect(effect, t) {
        const from = this.beamTips.get(effect.sourceId) ?? project(effect.x, effect.y, 15);
        const glow = effect.side ? factionColor(effect.factionId ?? 1) : '#d9c2ff';
        if (effect.type === 'pierce') {
            const to = project(effect.tx, effect.ty, 15);
            this.ctx.globalAlpha = 1 - t;
            this.line(from.x, from.y, to.x, to.y, glow, 7 * (1 - t) + 1);
            this.line(from.x, from.y, to.x, to.y, '#fbf7ff', 2.2 * (1 - t));
            this.fxFlash(effect.side ? 'dangerGlow' : 'mintGlow', to.x, to.y, 27, '#fcf8ff');
        } else if (effect.type === 'repair-beam') {
            const to = project(effect.tx, effect.ty, 17);
            this.line(from.x, from.y, to.x, to.y, '#7bdfba', 3.1);
            this.line(from.x, from.y, to.x, to.y, '#efffce', 1.1);
            const pulse = this.reducedMotion ? 1 : t;
            const px = from.x + (to.x - from.x) * pulse;
            const py = from.y + (to.y - from.y) * pulse;
            this.fxGlow('mintGlow', px, py, 14, 0.7);
            this.fxGlow('mintGlow', to.x, to.y, 22);
            this.line(to.x - 5, to.y, to.x + 5, to.y, '#d3ffbe', 2.4);
            this.line(to.x, to.y - 5, to.x, to.y + 5, '#d3ffbe', 2.4);
            this.line(px - 3, py, px + 3, py, '#f4ffd3', 1.8);
            this.line(px, py - 3, px, py + 3, '#f4ffd3', 1.8);
        } else if (effect.type === 'shield-block') {
            const angle = effect.dir ?? 0;
            const r = (effect.radius ?? 10) + 10 + t * 8;
            const points = Array.from({ length: 7 }, (_, i) => {
                const a = angle - 0.85 + (i * 1.7) / 6;
                return [effect.x + Math.cos(a) * r, effect.y + Math.sin(a) * r, 12];
            });
            const center = project(...points[3]);
            this.fxGlow('mintGlow', center.x, center.y, 19, 0.7);
            this.lineWorld(points, '#155768', 9 * (1 - t) + 2);
            this.lineWorld(points, '#94ffce', 5 * (1 - t) + 1);
            this.sprite(ROLE_MARKS.shield, center.x, center.y, 0.64 / this.camera.zoom);
        }
    }

    drawFuseBurst(effect, point, progress) {
        const { x, y, z = 0, radius } = effect;
        if (z < radius) {
            // Keep the latest wave in each patch of ground. Each impact keeps its own flash.
            const cell = `${Math.floor(x / FUSE_WAVE_CELL)}:${Math.floor(y / FUSE_WAVE_CELL)}`;
            const previous = this.fuseWaves.get(cell);
            if (!previous || effect.ageMs <= previous.ageMs) this.fuseWaves.set(cell, effect);
        }
        const flash = Math.max(0, 1 - progress * 2);
        if (!flash) return;
        const { accent, hot } = SPECIAL_ART.bomber;
        const size = (this.reducedMotion ? 0.15 : 0.1 + progress * 0.22) * radius;
        const yCenter = point.y - 3;
        this.ctx.globalAlpha = flash;
        this.fxGlow('dangerGlow', point.x, yCenter, radius * 0.62, 0.68, PITCH_SIN);
        this.fxFlash('glow', point.x, yCenter, radius * 0.42, hot);
        this.painter.quad(point.x - size, yCenter, point.x, yCenter - size * 0.75,
            point.x + size, yCenter, point.x, yCenter + size * 0.55, accent);
        this.painter.quad(point.x - size * 0.5, yCenter, point.x, yCenter - size * 0.55,
            point.x + size * 0.5, yCenter, point.x, yCenter + size * 0.3, hot);
        if (this.reducedMotion) return;
        const direction = idPhase(effect.id);
        const distance = radius * (0.12 + progress * 0.95);
        const lift = Math.sin(progress * Math.PI) * 20;
        for (let i = 0; i < 3; i++) {
            const angle = direction + (i * TAU) / 3;
            const dx = Math.cos(angle);
            const dy = Math.sin(angle) * PITCH_SIN;
            this.line(
                point.x + dx * distance,
                yCenter + dy * distance - lift,
                point.x + dx * (distance + 8 * flash),
                yCenter + dy * (distance + 8 * flash) - lift - 3,
                i ? accent : hot,
                1.5 + flash,
            );
        }
    }

    drawFuseWaves() {
        const { accent, hot } = SPECIAL_ART.bomber;
        for (const effect of this.fuseWaves.values()) {
            const { x, y, z = 0, radius } = effect;
            const progress = effect.ageMs / effectDuration(effect);
            const fades = 1 - progress;
            const groundRadius = Math.sqrt(radius * radius - z * z);
            const front = this.reducedMotion ? 0.92 : 0.3 + 0.7 * (1 - fades * fades);
            this.ctx.globalAlpha = 0.9 * fades;
            this.ring(x, y, groundRadius * front, progress < 0.3 ? hot : accent, 1.5 + 2 * fades);
        }
        this.ctx.globalAlpha = 1;
    }

    drawBossShockwave(effect, progress, point) {
        const { x, y, z = 0, radius } = effect;
        const { dark, amber, hot } = BOSS_ART;
        const fades = 1 - progress;
        const front = this.reducedMotion ? 1 : Math.min(1, 0.28 + progress * 2.5);
        const wave = radius * front;
        const ctx = this.ctx;
        ctx.globalAlpha = fades;
        this.fxGlow('glow', point.x, point.y, wave, 0.48, PITCH_SIN);
        this.ring(x, y, wave, dark, 5 + 6 * fades, false, z);
        this.ring(x, y, wave, amber, 2.5 + 4 * fades, false, z);
        if (this.reducedMotion) return;
        const flash = Math.max(0, 1 - progress * 3.5);
        if (flash > 0) {
            ctx.globalAlpha = flash;
            this.ring(x, y, wave * 0.74, hot, 2 + 2 * flash, false, z);
            this.painter.ellipse(point.x, point.y, radius * 0.24, radius * 0.24 * PITCH_SIN, hot, 16);
        }
        ctx.globalAlpha = fades;
        const phase = idPhase(effect.id);
        for (let i = 0; i < 10; i++) {
            const angle = phase + TAU * i / 10;
            const distance = radius * (0.22 + progress * (0.9 + i % 3 * 0.13));
            const lift = Math.sin(progress * Math.PI) * (18 + i % 3 * 13);
            const particle = project(x + Math.cos(angle) * distance, y + Math.sin(angle) * distance, z + lift);
            const size = (i % 2 ? 3 : 5) * (0.45 + 0.55 * fades);
            this.painter.tri(
                particle.x - size,
                particle.y + size * 0.35,
                particle.x + size * 0.35,
                particle.y - size,
                particle.x + size,
                particle.y + size * 0.55,
                i % 2 ? hot : amber,
            );
        }
    }

    drawSpecialEffect(effect, progress, point) {
        const { type, attackKind, x, y, z = 0, dir, radius } = effect;
        if (attackKind === BOSS_PATTERN_EFFECT) {
            const pattern = bossPatternSpec(effect.patternId);
            if (pattern?.shape === 'burst') this.drawBossShockwave(effect, progress, point);
            else if (pattern) this.drawBossArea(point, { ...pattern, radius, angle: dir }, progress, true);
            return;
        }
        if (attackKind === 'fuse') {
            this.drawFuseBurst(effect, point, progress);
            return;
        }
        const launch = type === 'special-launch';
        const hostileBlast = effect.side && !launch && (attackKind === 'missile' || attackKind === 'artillery');
        const { accent, hot, glow, muzzleHeight = 0 } = hostileBlast ? SPECIAL_ART.incomingBlast : SPECIAL_ART[attackKind];
        if (attackKind === 'charger') {
            const aim = project(Math.cos(dir), Math.sin(dir));
            const fades = 1 - progress;
            const length = (launch ? 15 : 29) * (this.reducedMotion ? 0.65 : 0.5 + progress * 0.5);
            this.fxGlow(glow, point.x, point.y - 5, length, 0.85, 0.48, Math.atan2(aim.y, aim.x));
            this.line(point.x - aim.x * length * 0.4, point.y - aim.y * length * 0.4 - 5,
                point.x + aim.x * length, point.y + aim.y * length - 5, accent, 2.2 + 3 * fades);
            this.line(point.x, point.y - 5, point.x + aim.x * length * 0.6,
                point.y + aim.y * length * 0.6 - 5, hot, 1.2 + fades);
            if (!launch && !this.reducedMotion)
                this.line(point.x - aim.y * 10, point.y + aim.x * 8 - 5,
                    point.x + aim.y * 10, point.y - aim.x * 8 - 5, hot, 1.8 * fades);
            return;
        }
        if (launch) {
            const tip = this.beamTips.get(effect.sourceId);
            this.fxFlash(glow, tip?.x ?? point.x, tip?.y ?? point.y - muzzleHeight * PITCH_COS,
                29 - progress * 10, hot);
            return;
        }
        if (attackKind === 'missile') {
            const front = this.reducedMotion ? 1 : 1 - (1 - progress) ** 4;
            const rim = radius * (.35 + front * .65);
            this.ring(x, y, rim, '#98332d', 5 - 2 * progress);
            this.ring(x, y, rim, accent, 3 - 1.5 * progress);
            this.ring(x, y, rim * .74, hot, 1.8);
            this.fxGlow(glow, point.x, point.y, radius, .86, PITCH_SIN);
            this.fxFlash(glow, point.x, point.y - 6, radius * (1.2 - .9 * progress), hot);
            if (this.reducedMotion) return;
            const phase = idPhase(effect.id);
            for (let i = 0; i < 6; i++) {
                const angle = phase + TAU * i / 6;
                const dx = Math.cos(angle) * radius, dy = Math.sin(angle) * radius;
                const reach = (.6 + .17 * (i % 3)) * front;
                const height = Math.sin(progress * Math.PI) * (i % 2 ? 20 : 34);
                const tip = project(x + dx * reach, y + dy * reach, height);
                const tail = project(x + dx * reach * .7, y + dy * reach * .7, height * .6);
                this.line(tail.x, tail.y, tip.x, tip.y, accent, 3.2);
                this.painter.circle(tip.x, tip.y, 2.3, hot, 6);
            }
            return;
        }
        const front = Math.min(1, 0.27 + progress * 1.8);
        this.ring(x, y, radius * front, accent, 2.1 + (1 - progress) * 1.6, false, z);
        this.fxGlow(glow, point.x, point.y, radius * front, 0.56, PITCH_SIN);
        this.fxFlash(glow, point.x, point.y - 5, 36 - progress * 16, hot);
        if (this.reducedMotion) return;
        const count = 6;
        const direction = idPhase(effect.id);
        for (let i = 0; i < count; i++) {
            const angle = direction + (i * TAU) / count;
            const distance = radius * (0.28 + progress * (0.56 + (i % 2) * 0.13));
            const height = 8 + Math.sin(progress * Math.PI) * (21 + (i % 3) * 6);
            const q = project(
                x + Math.cos(angle) * distance,
                y + Math.sin(angle) * distance,
                z + height,
            );
            const size = (i % 2 ? 3.3 : 4.2) * (1 - progress * 0.45);
            this.painter.tri(
                q.x - size,
                q.y + size * 0.46,
                q.x,
                q.y - size,
                q.x + size,
                q.y + size * 0.74,
                i % 2 ? hot : accent,
            );
        }
    }

    drawTurretRange(state, buildingId) {
        if (buildingId == null) return;
        const building = state.buildings.find((item) => item.id === buildingId);
        if (building?.type === 'orbit') {
            const { weapon, color } = CONFIG.buildings.orbit;
            const path = orbitGeometry(state.base, state.base.orbit?.clearance ?? weapon.idleClearance, 0, 80, this.orbitRange);
            for (const point of path) project(point.x, point.y, ORBIT_CLEARANCE_Z + this.villageLift(state), point);
            this.ctx.globalAlpha = 0.8;
            let prev = path[path.length - 1];
            for (const p of path) {
                this.line(prev.x, prev.y, p.x, p.y, '#16374e', 4 / this.camera.zoom);
                this.line(prev.x, prev.y, p.x, p.y, color, 2.3 / this.camera.zoom);
                prev = p;
            }
            this.ctx.globalAlpha = 1;
            return;
        }
        const art = TURRET_ART[building?.type];
        if (!art) return;
        const { x, y } = getBuildingPosition(state.base, building, this.buildingPoint);
        const { range, minRange } = CONFIG.buildings[building.type].weapon;
        this.ctx.globalAlpha = 0.8;
        this.ring(x, y, range, '#16374e', 4 / this.camera.zoom);
        this.ring(x, y, range, art.accent, 2.3 / this.camera.zoom);
        if (minRange) this.ring(x, y, minRange, art.accent, 1.9 / this.camera.zoom, true);
        this.ctx.globalAlpha = 1;
    }

    drawThreats(state) {
        for (const unit of state.units) {
            if (unit.special?.phase !== 'warning' || groundThreat(unit.special)) continue;
            this.drawSpecialWarning(unit);
        }
        for (const shot of state.projectiles) {
            if (shot.special === 'artillery') this.drawLobbedShellGround(shot);
            else if (shot.turret === 'capacitorTurret') {
                const weapon = CONFIG.buildings[shot.turret].weapon;
                this.drawRadialThreat(shot.tx, shot.ty, weapon.splashRadius,
                    'artillery', clamp(shot.ageMs / shot.durationMs, 0, 1), true, shot.side);
                const ground = project(shot.x, shot.y);
                this.sprite('shadow', ground.x, ground.y, .52 + shot.z / weapon.arcHeight * .2);
                this.painter.ellipse(ground.x, ground.y, 6, 6 * PITCH_SIN, '#2b2038', 12);
            } else if (shot.turret === 'missileTurret' && shot.ageMs >= shot.delayMs) {
                const ground = project(shot.x, shot.y);
                this.sprite('shadow', ground.x, ground.y, .36);
                // Track the live aim point, not the missile's shadow. Limit the
                // ground cue to the terminal approach so volleys stay readable.
                const weapon = CONFIG.buildings[shot.turret].weapon;
                if (shot.ageMs - shot.delayMs < weapon.riseMs) continue;
                const travel = Math.max(shot.z, Math.hypot(shot.tx - shot.x, shot.ty - shot.y));
                const remainingMs = 1000 * travel / weapon.speed;
                if (remainingMs <= weapon.warningMs)
                    this.drawRadialThreat(shot.tx, shot.ty, weapon.splashRadius, 'missile',
                        1 - remainingMs / weapon.warningMs, true, shot.side);
            }
        }
    }

    projectVillage(base, lift) {
        const p = project(base.x, base.y + 34, lift);
        p.depth += lift * PITCH_SIN / PITCH_COS;
        return p;
    }

    // Ground actors share one occlusion rule near wide moving decks.
    orderAroundVillages(list, state) {
        const reach = 90;
        const villages = list.filter((entry) => entry.kind === 'base' || entry.kind === 'village')
            .map((entry) => {
                const village = entry.kind === 'base' ? state : entry.item;
                const base = village.base;
                return {depth:entry.p.depth,base,shape:villageBounds(base),own:villageShape(base),
                    deckZ:this.getDeckHeight(village),
                    axes:projectedAxes(villageHeading(base),project)};
            });
        if (!villages.length) return;
        for (const entry of list) {
            if (entry.kind !== 'unit' && entry.kind !== 'loot' && entry.kind !== 'orb') continue;
            const actor = entry.item;
            for (const { depth, shape, base, own, axes, deckZ } of villages) {
                if (actor.z >= deckZ) continue;
                const { x, y, halfWidth, halfHeight } = shape;
                if (Math.abs(actor.x - x) > halfWidth + reach ||
                    Math.abs(actor.y - y) > halfHeight + reach) continue;
                const local=worldToLocal(base,actor.x,actor.y);
                const front=(Math.abs(axes.du)>1e-9&&local.x*axes.du>own.halfWidth*Math.abs(axes.du))||
                    (Math.abs(axes.dv)>1e-9&&local.y*axes.dv>own.halfHeight*Math.abs(axes.dv));
                const gap = entry.p.depth - depth;
                if (front ? gap <= 0 : gap >= 0)
                    entry.p.depth = depth + (front ? 0.001 : -0.001) + gap * 1e-6;
            }
        }
    }

    draw(state, options = {}) {
        if (!this.art || !state) return;
        this.planning = Boolean(options.planning || options.buildType || options.rectBuild);
        this.resourceFocus = options.resourceFocus || null;
        this.reducedMotion = Boolean(options.reducedMotion);
        state = this.displayFrame(state, options);
        if (!state.base) return;
        const now = state.elapsedMs || 0;
        if (options.defeatCollapse) this.focus(options.defeatCollapse.x, options.defeatCollapse.y);
        this.updateCamera(state, options);
        if (
            !this.ctx.beginFrame({
                width: this.canvas.width,
                height: this.canvas.height,
                clearColor: [0.054, 0.149, 0.157, 1],
            })
        )
            return;
        this.viewport.applyToContext(this.ctx);
        this.worldTransform = this.ctx.getTransform();
        this.beamTips.clear();
        this.launchedCells.clear();
        for (const shot of state.projectiles) {
            if (shot.turret !== 'missileTurret' || shot.ageMs < shot.delayMs) continue;
            const mask = this.launchedCells.get(shot.buildingId) ?? 0;
            this.launchedCells.set(shot.buildingId, mask | (1 << shot.slot));
        }
        const list = this.renderList;
        list.length = 0;
        this.rolePins.length = 0;
        for (const rig of this.giantMotion.values()) rig.visible = false;
        for (const unit of state.units) {
            if (!presentUnit(unit)) continue;
            const height = unit.z ?? 0;
            const p = project(unit.x, unit.y);
            const authoredMargin = (unit.boss ? 90 : 44) * unitBodyScale(unitLevelOf(unit), unit.boss);
            const margin = CONFIG.units[unit.type].renderScale ? Math.max(authoredMargin, unit.radius * 4.4) : authoredMargin;
            if (!this.visible(p.x, p.y, margin) && !(height > 0 && this.visible(p.x, p.y - height * PITCH_COS, margin))) continue;
            if (inCombat(unit)) this.combatUntilMs = now + QUIET_LOOT_MS;
            const pose = this.prepareUnit(unit, p, now);
            if (this.openCampaign && !this.planning) this.queueRolePin(unit, pose, state.base);
            list.push({ kind: 'unit', p, item: unit, pose });
        }
        for (const [id,rig] of this.giantMotion) if (!rig.visible) this.giantMotion.delete(id);
        // Taller guard sprites can completely cover the low DIP head. Keep
        // a readable silhouette without changing collision or painter order.
        for (const motion of this.giantMotion.values()) {
            if (!motion.links) continue;
            const head = motion.links.find(seg => seg.head);
            for (const entry of list) {
                const other = entry.item;
                if (!other.side || other.boss || entry.p.depth < head.depth) continue;
                const half = 15 * entry.pose.magnitude;
                const dx = Math.abs(entry.pose.sx-head.x), dy = entry.pose.sy-head.y;
                if (dx < half+head.link.size*8 && dy > -half && dy < 3*half)
                    entry.pose.coversHead = true;
            }
        }
        const visibleUnits = list.length;
        if (state.base.hitMs > 0) this.combatUntilMs = now + QUIET_LOOT_MS;
        // Quiet the carrying and delivery overlays without changing ground loot.
        this.quietLoot = now < this.combatUntilMs && this.resourceFocus !== 'parts' && !this.planning;
        this.art.unitLighting.draw(now, this.reducedMotion);
        this.art.giantLighting.draw(now, this.reducedMotion);
        if (this.openBoard) this.drawBoardFloor(state);
        else this.drawShowcaseFloor(state);
        if (this.openCampaign) this.drawCircuitLane(state, now);
        if (options.firstScan) {
            const { x, y, startedMs } = options.firstScan;
            const phase = (now - startedMs) / (CONFIG.buildings.radar.scanIntervalMs / 2);
            if (phase > 0 && phase < 1) {
                const radius = phase * CONFIG.buildings.radar.scanRadius;
                const stroke = 1 / this.viewport.camera.zoom;
                this.ctx.globalAlpha = .2 * (1 - phase);
                this.ring(x, y, radius, '#70efd4', 16 * stroke);
                this.ctx.globalAlpha = .95 * (1 - phase);
                this.ring(x, y, radius, '#baffef', 2.5 * stroke);
                this.ctx.globalAlpha = 1;
            }
        }
        else if (this.campaignBoard === null) CONFIG.bridges.forEach((bridge, i) => this.drawBridge(bridge, state.unlockedBoard > i));
        else for (const portal of getWorldPortals(state)) {
            if (this.openCampaign) {
                if (!rulesOf(this.displaySource).localRadar || this.campaignVisibility.sees(portal))
                    this.drawCampaignPortal(portal);
                continue;
            }
            const color = portal.locked ? '#89999c' : '#a9e9ff';
            this.ring(portal.x, portal.y, PORTAL.radius, color, 5);
            this.ring(portal.x, portal.y, PORTAL.radius * 0.73, color, 2.5, true);
        }
        for (const entry of list) this.drawUnitShadow(entry);
        this.overlayEffects.length = 0;
        this.fuseWaves.clear();
        let magnetTrails = 0;
        for (const effect of state.effects) {
            if (effect.type === 'magnet' && ++magnetTrails > MAX_MAGNET_TRAILS) continue;
            if (effect.type === 'ic-collapse') this.drawCollapseDeck(effect);
            if (battleUnderlay(effect)) this.drawEffect(effect);
            else this.overlayEffects.push(effect);
        }
        if (options.defeatCollapse) this.drawCollapseDeck(options.defeatCollapse);
        this.drawFuseWaves();
        this.drawTurretRange(state, options.inspectedBuildingId);
        const aiming = options.jumpHeldMs > 0 && !this.planning && this.openCampaign &&
            Number.isFinite(this.displaySource.base.jumpAim?.startedMs);
        if (!aiming) this.drawOrder(
            state,
            options.selectedCommand,
            this.planning ? null : options.hoverWorld,
            now,
        );
        const bossWarnings = this.bossWarnings;
        bossWarnings.length = 0;
        for (const unit of state.units) {
            if (!presentUnit(unit)) continue;
            if (unit.bossAction?.radius > 0) bossWarnings.push(unit);
            if (groundThreat(unit.special)) this.drawSpecialWarning(unit);
        }
        for (const {item:unit, p} of list) {
            const height = unit.z ?? 0;
            if (height > 0) {
                this.drawUnitGroundMarks(unit, p, height);
                // The raised body is closer to the camera, while its shadow stays on the floor.
                p.depth += (height * PITCH_SIN) / PITCH_COS;
            }
            if (!this.reducedMotion && isCharging(unit)) {
                const vx = unit.impact?.vxFP ?? 0;
                const vy = unit.impact?.vyFP ?? 0;
                const velocity = Math.hypot(vx, vy);
                if (velocity >= FP * CONFIG.impact.settleSpeed)
                    this.drawChargeTracks(unit, Math.atan2(vy, vx), chargeTrailLength(velocity), SPECIAL_ART.charger.accent);
            }
        }
        // Keep the independent warning outlines legible over native translucent ground markers.
        for (const unit of bossWarnings) this.drawBossActionWarning(unit);

        const base = state.base;
        const p = this.projectVillage(base, this.villageLift(state));
        if (state.status !== 'defeat' && this.visible(p.x, p.y, 300)) list.push({ kind: 'base', p });
        for (const village of state.villages ?? []) {
            if (village.id === state.localVillageId || village.base.hp <= 0) continue;
            const p = this.projectVillage(village.base, this.villageLift(village));
            if (this.visible(p.x, p.y, 330)) list.push({ kind: 'village', p, item: village });
        }
        for (const entry of this.openBoard ? this.boardScenery : sceneryItems) {
            if (!this.visible(entry.p.x, entry.p.y, 95)) continue;
            if (this.openCampaign && !this.boardSurfaceLight(state, entry.item)) continue;
            if (!this.openBoard && this.campaignBoard != null && !this.sees(state, entry.item)) continue;
            list.push(entry);
        }
        for (const node of state.nodes) {
            if (!presentSalvage(node)) continue;
            const p = project(node.x, node.y);
            if (!this.visible(p.x, p.y, 80)) continue;
            list.push({ kind: 'loot', p, item: node });
        }
        this.queueOrbitBodies(state, list);
        this.orderAroundVillages(list, state);
        list.sort(compareWorldEntries);
        for (const entry of list) {
            const { kind, p, item, pose } = entry;
            if (kind === 'orb') this.drawOrbitBody(entry);
            if (kind === 'scenery') {
                this.sprite(item.asset, p.x, p.y, item.scale);
                this.ctx.globalAlpha = 1;
            }
            if (kind === 'loot') {
                if (options.title) this.sprite('crate', p.x, p.y, 0.48);
                else this.drawLoot(item, p, now);
            }
            if (kind === 'base') this.drawBase(state, options, now);
            if (kind === 'village') this.drawBase(item, {}, now);
            if (kind === 'unit') this.drawUnit(item, p, pose, now);
        }
        this.drawRolePins();
        if (aiming) this.drawJumpAim(state, options.jumpHeldMs);
        // Gameplay warnings always use one overlay pass.
        this.drawThreats(state);
        for (const projectile of state.projectiles) this.drawProjectile(projectile);
        for (const effect of this.overlayEffects) this.drawEffect(effect);
        if (options.defeatCollapse) this.drawEffect(options.defeatCollapse);
        this.drawCombatLabels(state.effects, state.localVillageId, options);
        if (this.openCampaign && state.status !== 'defeat') this.drawCorePressure(state, getCombatAlert(this.displaySource));
        const deviceStats = this.ctx.endFrame();
        this.worldTransform = null;
        // Input can arrive after a pan or a fixed tick, before that change is painted.
        this.deckPickView.setViewport(this.viewport).setCamera(this.viewport.camera);
        Object.assign(this.deckPickFrame, {
            source: this.displaySource,
            timeMs: state.elapsedMs,
            x: base.x,
            y: base.y,
            cols: base.cols,
            rows: base.rows,
            compactGrid: base.compactGrid,
            heading: villageHeading(base),
            deckZ: this.getDeckHeight(state) + 0.2,
        });
        this.stats = { ...deviceStats, visibleUnits, visibleActors: list.length,
            vectorSubmissions: this.device.stats?.vectorSubmissions,
            pipelineCount: this.device.stats?.pipelineCount,
            gpuTextureBytes: this.device.stats?.gpuTextureBytes,
            surfaceDetails: this.openBoard ? this.visibleSurfaceDetails : 0 };
        return this.presentedFrame;
    }
}
