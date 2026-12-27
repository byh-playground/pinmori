import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import './lib/game-imports.mjs';
const { GuideActions } = await import('@game/guide-actions');
const { GuideLessonContent } = await import('@game/guide-lesson-content');
const { FieldSightPanel } = await import('@game/field-sight-panel');
const {
    createGame,
    CONFIG,
    getBuildingPosition,
    getDemolitionPreview,
    getPortalTravel,
    getCombatAlert,
    battleReports,
} = await import('@game/sim');
const { GUIDE_STEPS, ExpeditionGuide } = await import('@game/guide');
const { rulesOf } = await import('@game/mode-rules');
const { ExplorationContacts } = await import('@game/exploration');
const { FieldSights } = await import('@game/field-sights');
const { DomValue, GameIcons } = await import('@game/game-dom');
const { GIANTS } = await import('@game/giants');
const { VillageIdentity } = await import('@game/village-identity');
const trace = [];
class MockButton {
    constructor(root) {
        this.root = root;
        this.dataset = {};
        this.attributes = {};
        this.textContent = '';
        this.innerHTML = '';
        this.child = { textContent: '' };
        this.style = { getPropertyValue: (k) => this.style[k], setProperty: (k, v) => (this.style[k] = v) };
    }
    getAttribute(k) {
        return this.attributes[k];
    }
    setAttribute(k, v) {
        this.attributes[k] = v;
    }
    querySelector() {
        return this.child;
    }
    remove() {
        this.root.children = this.root.children.filter((b) => b !== this);
    }
    record() {
        return {
            dataset: this.dataset,
            attributes: this.attributes,
            markup: this.innerHTML,
            child: this.child,
            transform: this.style.transform,
            bearing: this.style['--bearing'],
        };
    }
}
for (const language of ['ko', 'en'])
    for (const mode of [
        'jump',
        'jump-air',
        'jump-aim',
        'build',
        'gather',
        'radar',
        'hunt',
        'hunt-loot',
        'hunt-no-target',
        'move-command',
        'scout-wait',
        'scout-search',
        'focus',
        'focus-no-target',
        'sights',
        'sights-paused',
        'sights-inspection',
        'sights-empty',
    ]) {
        const state = createGame({ seed: 271828 }),
            calls = [],
            appScenes = { state, campaign: state },
            screenSession = {
                screen: mode === 'build' ? 'build' : 'play',
                closeToPlay: (x) => calls.push(['close', x]),
            },
            settings = { language, guideOff: false };
        const root = {
                hidden: false,
                children: [],
                append(button) {
                    this.children.push(button);
                },
            },
            world = {},
            picker = { hidden: true },
            element = (id) =>
                id === 'field-sights'
                    ? root
                    : id === 'rect-picker'
                      ? picker
                      : id === 'world'
                        ? world
                        : { getBoundingClientRect: () => ({ bottom: 160 }), focus: () => calls.push('focus') };
        const document = {
            hidden: false,
            body: { classList: { contains: () => false } },
            elementFromPoint: () => world,
            createElement: () => new MockButton(root),
        };
        const tr = (ko, en) => (language === 'en' ? en : ko),
            joinStatus = (...s) => s.filter(Boolean).join(' · ');
        const node = { id: 999, x: state.base.x + 3500, y: state.base.y + 100, deposit: 0, parts: 700, force: 1 };
        const shown = {
            base: state.base,
            villages: [],
            units: [],
            nodes: mode === 'sights-empty' ? [] : [node],
            localVillageId: 0,
        };
        const hunt = mode === 'hunt-no-target' ? null : { x: 10, y: 20, loot: mode === 'hunt-loot' };
        const active = {
            step: GUIDE_STEPS.findIndex((x) => x.id === 'hunt'),
            huntFramed: false,
            huntAdvancing: () => false,
            hasSalvage: mode === 'gather',
            setHuntFramed: (x) => calls.push(['huntFramed', x]),
            setSalvage: (x) => calls.push(['salvage', x]),
            radarPlan: () => ({ type: 'radar', w: 2, h: 2, cost: 100 }),
            scoutView: { reading: mode !== 'scout-wait', power: { troops: 5 } },
            scoutRecommendation: () => null,
        };
        const fieldGuide = {
            active,
            inspected: mode === 'sights-inspection' ? { key: 'mine:999' } : null,
            inspect: (x) => {
                fieldGuide.inspected = x;
                calls.push(['inspect', x.key]);
            },
            leaveInspection: () => {
                fieldGuide.inspected = null;
                calls.push('leave');
            },
        };
        const guideTargets = {
            jumpPracticePoint: () => ({ x: 195, y: 420 }),
            guideHuntTarget: () => hunt,
            goalMarker: (p) => (p && !p.loot ? { x: 200, y: 400 } : null),
            guideSalvage: () => ({ node, point: { x: 50, y: 60 } }),
            screenPoint: () => ({ x: 205, y: 425 }),
            salvageTarget: () => (mode === 'focus-no-target' ? null : { node, point: { x: 50, y: 60 } }),
            demolitionCandidate: () => null,
        };
        const renderer = {
            focusVillage: (s, p) => calls.push(['focusVillage', p]),
            worldToScreen: () => ({ x: 800, y: 500 }),
            focus: (x, y, b) => calls.push(['focus', x, y, b]),
            getDeckHeight: () => 10,
        };
        const port = {
            appScenes,
            screenSession,
            settings,
            fieldGuide,
            guideTargets,
            fieldCommands: {
                selected: mode === 'move-command' || mode === 'gather' ? 'move' : 'attack',
                select: (x) => calls.push(['selected', x]),
            },
            document,
            $: element,
            scenePaused: () => mode === 'sights-paused',
            setMapOpen: (x) => calls.push(['map', x]),
            fieldCamera: {
                following: mode !== 'sights-inspection',
                manual: () => calls.push('manual'),
                resume: () => calls.push('resume'),
            },
            renderer,
            innerWidth: 390,
            innerHeight: 844,
            renderGuide: () => calls.push('render'),
            toast: (...x) => calls.push(['toast', ...x]),
            tr,
            selectCommand: (x) => calls.push(['command', x]),
            fieldObjectives: { scout: () => ({ x: 10, y: 20 }) },
            movingToGoal: () => false,
            sendScout: () => calls.push('scout'),
            issue: (x) => calls.push(['issue', x]),
            sees: () => true,
            socketLabel: (x) => x,
            unitName: (x) => x,
            planning: { mode: 'place' },
            facilityCatalog: { tab: 'socket' },
            goalDirection: () => 'direction',
            isBarracks: () => false,
            blockLabel: (x) => x,
            displayedWorld: () => shown,
            presentationFrames: { layoutPending: false },
            navigation: { navigate: (x) => calls.push(['navigate', x]) },
            EN: { attack: 'Advance' },
            joinStatus,
            battleView: { tracking: false, clear: () => calls.push('clear') },
            focusVillage: () => calls.push('village'),
            moveToDeposit: (p) => calls.push(['deposit', p]),
            updateCommandBar: () => calls.push('bar'),
            resourcePanel: { focus: null },
            defeatCinematic: { active: false },
        };
        if (mode === 'jump-air') state.base.jump = {};
        if (mode === 'jump-aim') state.base.jumpAim = {};
        const actions = new GuideActions(port);
        port.guideActions = actions;
        const lesson = new GuideLessonContent(port);
        const panel = new FieldSightPanel(port);
        let content;
        if (mode === 'focus' || mode === 'focus-no-target') {
            actions.focusGuideParts(true);
            actions.frameFirstHuntOnReturn();
        } else if (mode.startsWith('sights')) {
            panel.updateFieldSights();
            if (root.children.length) root.children[0].onclick();
            if (fieldGuide.inspected) {
                const sight = panel.sightContent(fieldGuide.inspected);
                sight.use?.();
                content = { ...sight, use: !!sight.use };
            }
        } else if (mode === 'gather') content = lesson.gatheringGuide('gather', 100);
        else if (mode.startsWith('scout')) content = lesson.scoutFightContent();
        else
            content = lesson.guideContent(
                mode.startsWith('jump') ? 'jump' : mode === 'radar' ? 'radar' : mode === 'build' ? 'squad' : 'hunt',
            );
        if (mode === 'sights') {
            assert(root.children.length > 0);
            assert(calls.some((x) => Array.isArray(x) && x[0] === 'deposit'));
        }
        if (mode === 'sights-paused' || mode === 'sights-empty') assert.equal(root.hidden, true);
        if (content?.use instanceof Function) content = { ...content, use: true };
        trace.push({
            language,
            mode,
            content,
            calls,
            hidden: root.hidden,
            buttons: root.children.map((b) => b.record()),
        });
    }
const hash = createHash('sha256').update(JSON.stringify(trace)).digest('hex');
assert.equal(hash, 'faa6643328eff84c78c9d8e1874e69e036677475f7b83d412673028a2a577ad2');
console.log('Guide content, action and sight panel exact 36-state parity PASS', hash);
