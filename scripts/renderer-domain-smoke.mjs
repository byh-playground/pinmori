import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import './lib/game-imports.mjs';
const { GameRenderer, inCombat } = await import('../src/renderer.js');
const { CONFIG, FP } = await import('../src/sim.js');
const { project } = await import('../src/art.js');
const { GIANTS } = await import('../src/giants.js');
// Golden recorded independently against the unmodified #260 head 7ea4ad2.
// This is renderer command/geometry parity with CPU mocks, not GPU raster or performance certification.
const hash = createHash('sha256');
let records = 0;
function trace(...args) {
    hash.update(
        JSON.stringify(args, (_, value) => {
            if (typeof value === 'number') assert.ok(Number.isFinite(value));
            return value;
        }) + '\n',
    );
    records++;
}
const renderer = Object.create(GameRenderer.prototype);
const ctx = new Proxy(
    { beginFrame: () => true, endFrame: () => ({}), getTransform: () => ({}) },
    {
        get(o, k) {
            return k in o ? o[k] : (...a) => trace(k, ...a);
        },
        set(o, k, v) {
            trace(k, v);
            o[k] = v;
            return true;
        },
    },
);
const art = {
    unitLighting: { queue: (key, flip) => ({ key, flip, tip: { x: 3, y: 5 } }), draw() {} },
    giantLighting: { draw() {} },
};
const inputView = {
    camera: { zoom: 1.2 },
    clientToScreenInto(x, y, p) {
        return Object.assign(p, { x, y });
    },
    screenToGroundInto(x, y, p, { z }) {
        return Object.assign(p, { x, y, z });
    },
    worldToScreenInto(x, y, z, p) {
        return Object.assign(p, project(x, y, z));
    },
    applyToContext() {},
    setViewport() {
        return this;
    },
    setCamera() {
        return this;
    },
};
Object.assign(renderer, {
    ctx,
    art,
    camera: { zoom: 1.2 },
    canvas: { width: 390, height: 844 },
    device: { stats: {} },
    actorDirection: {},
    beamTips: new Map(),
    launchedCells: new Map(),
    renderList: [],
    rolePins: [],
    giantMotion: new Map(),
    displayVillageById: new Map([[1, { crest: { color: '#abcdef' } }]]),
    overlayEffects: [],
    fuseWaves: new Map(),
    bossWarnings: [],
    deckPickFrame: {},
    deckPickView: inputView,
    viewport: inputView,
    campaignBoard: null,
    painter: { tri: (...a) => trace('tri', ...a), ellipse: (...a) => trace('ellipse', ...a) },
    primitivePaint: () => false,
    displayFrame: (s) => s,
    updateCamera() {},
    visible: () => true,
    visibleSegment: () => true,
    getDeckHeight: () => 10,
    queueOrbitBodies() {},
    orderAroundVillages() {},
    combatUntilMs: 0,
});
for (const k of [
    'drawShowcaseFloor',
    'drawBridge',
    'drawUnitShadow',
    'drawEffect',
    'drawCollapseDeck',
    'drawFuseWaves',
    'drawTurretRange',
    'drawOrder',
    'drawBase',
    'drawUnit',
    'drawRolePins',
    'drawProjectile',
    'drawCombatLabels',
    'drawChargeTracks',
    'sprite',
    'line',
    'ring',
    'fxFlash',
    'fxGlow',
    'drawLobbedShellGround',
    'drawRadialThreat',
    'drawChargeLane',
])
    renderer[k] = (...a) => trace(k, ...a);
const base = { x: 155, y: 109, cols: 6, rows: 5, heading: 0.4, hitMs: 0, hp: 100 };
for (const heading of [0, 0.4, Math.PI / 2, -0.6])
    for (const compactGrid of [true, false]) {
        const state = { base: { ...base, heading, compactGrid } };
        for (const x of [-100, 100, 155, 200, 600])
            for (const y of [34, 109, 180]) {
                trace(renderer.screenToBuildCell(x, y, state));
                trace(renderer.launchHeight({ launchDeck: state.base }, { muzzleHeight: 15 }));
            }
    }
const types = Object.keys(CONFIG.units);
for (const reducedMotion of [false, true]) {
    renderer.reducedMotion = reducedMotion;
    for (const type of types)
        for (let i = 0; i < 24; i++) {
            const unit = {
                type,
                id: i % 2 === 0 ? i : type + i,
                side: i % 2,
                factionId: i % 5,
                x: 90,
                y: 70,
                hp: 30,
                maxHp: 30,
                radius: 10,
                z: i % 6 === 0 ? 12 : 0,
                level: 1 + (i % 3),
                dir: i / 5,
                action: ['idle', 'attack', 'walk', 'mine', 'haul', 'return'][i % 6],
                attackMs: i % 3 === 1 ? 90 : 0,
                hitMs: i % 4 === 0 ? 100 : 0,
                hitStopMs: i % 5 === 0 ? 60 : 0,
                carry: i % 4 === 1 ? 2 : 0,
                villageId: 1,
                impact:
                    i % 4 === 0
                        ? {
                              vxFP: FP * 1200,
                              vyFP: -FP * 50,
                              vzFP: i % 8 === 0 ? FP * 8 : 0,
                              durationMs: 200,
                              remainingMs: 80,
                          }
                        : undefined,
                special:
                    i % 7 === 0
                        ? { kind: 'charger', phase: 'charge' }
                        : i % 7 === 1
                          ? { kind: 'fuse', phase: 'warning', durationMs: 400, remainingMs: 230 }
                          : undefined,
            };
            const p = project(unit.x, unit.y);
            const pose = renderer.prepareUnit(unit, p, i * 73);
            trace(type, i, inCombat(unit), pose);
            renderer.drawUnitGroundMarks(unit, p, unit.z);
            renderer.drawFieldWork(unit, pose, i * 73);
            trace(renderer.beamTips.get(unit.id));
        }
    for (const shape of ['fan', 'line', 'mark'])
        for (const progress of [0, 0.45, 1])
            for (const impact of [false, true])
                renderer.drawBossArea(
                    { x: 10, y: 8 },
                    { shape, radius: 96, width: 30, halfAngle: 0.65, angle: 0.2 },
                    progress,
                    impact,
                );
    renderer.drawBossBurstWarning({ x: 12, y: 14 }, 100, 0.43);
    for (const kind of ['piercer', 'charger', 'artillery', 'fuse'])
        renderer.drawSpecialWarning({
            type: 'charger',
            x: 30,
            y: 50,
            z: 10,
            radius: 12,
            side: 1,
            special: {
                kind,
                phase: 'warning',
                originX: 30,
                originY: 50,
                targetX: 79,
                targetY: 92,
                radius: 45,
                durationMs: 300,
                remainingMs: 105,
            },
        });
}
const target = {
    id: 700,
    type: 'charger',
    hp: 20,
    maxHp: 20,
    side: 1,
    x: 110,
    y: 80,
    radius: 10,
    chain: [
        { x: 90, y: 100, z: 0 },
        { x: 72, y: 120, z: 12 },
    ],
};
for (const targetPart of [undefined, 0, 1, 2, 3]) {
    GameRenderer.prototype.drawOrder.call(
        renderer,
        { base, units: [target], order: { type: 'attack', targetId: 700, targetPart } },
        'move',
        null,
        123,
    );
}
renderer.sees = () => true;
for (const [giant, spec] of Object.entries(GIANTS))
    for (const level of [1, 3]) {
        const boss = {
            id: 701,
            type: spec.role,
            giant: Number(giant),
            boss: true,
            hp: spec.hp,
            maxHp: spec.hp,
            x: 110,
            y: 80,
            side: 1,
            radius: spec.radius,
            level,
            z: 0,
        };
        const state = { base, units: [boss], villages: [], elapsedMs: 20 };
        Object.assign(renderer, {
            displayState: state,
            displaySource: state,
            deckPickFrame: { source: state, timeMs: 20 },
        });
        const p = project(boss.x, boss.y);
        for (const dy of [0, -100, -200, 40]) trace(renderer.pickHostile(state, p.x, p.y + dy)?.id);
    }
const units = [
    { id: 1, type: 'worker', hp: 10, maxHp: 10, radius: 10, side: 0, x: 90, y: 60, action: 'mine', dir: 0, hitMs: 0 },
    {
        id: 2,
        type: 'charger',
        hp: 10,
        maxHp: 10,
        radius: 10,
        side: 1,
        x: 110,
        y: 80,
        action: 'attack',
        dir: 0,
        attackMs: 80,
        special: { kind: 'charger', phase: 'charge' },
        impact: { vxFP: 1200 * FP, vyFP: 25 * FP, vzFP: 0, durationMs: 300, remainingMs: 250 },
    },
    {
        id: 3,
        type: 'bomber',
        hp: 10,
        maxHp: 10,
        radius: 10,
        side: 1,
        x: 105,
        y: 95,
        action: 'attack',
        dir: 0,
        attackMs: 50,
        z: 10,
        special: { kind: 'fuse', phase: 'warning', durationMs: 300, remainingMs: 250, radius: 50 },
    },
];
const effects = ['hit', 'kill', 'deposit', 'magnet', 'repair-beam', 'ic-collapse', 'special-impact'].map(
    (type, id) => ({
        type,
        id,
        x: id * 2,
        y: 30,
        attackKind: id === 6 ? 'charger' : undefined,
        ageMs: 10,
        durationMs: 80,
    }),
);
effects.push({ type: 'other', id: 8, attackKind: 'fuse' }, { type: 'other', id: 9, attackKind: 'artillery' });
const state = { base, units, effects, projectiles: [], nodes: [], villages: [], elapsedMs: 305, localVillageId: 1 };
renderer.draw(state);
trace(
    renderer.quietLoot,
    renderer.stats,
    renderer.renderList.map(({ kind, p, item }) => [kind, p, item?.id ?? item?.asset]),
);
const digest = hash.digest('hex');
assert.equal(records, 7981);
assert.equal(digest, '9a23099e82bdf075b2bb08af59709c22287a0f1f702f7de31f02e612d0e981b1');
console.log('Renderer actual pose, markers, warnings and scene draw command trace', records, digest);
