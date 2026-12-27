import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import './lib/game-imports.mjs';
const { GuidePanelView } = await import('@game/guide-panel-view');
const { GUIDE_STEPS } = await import('@game/guide');
const { createGame } = await import('@game/sim');
const trace = [];
class Element {
    constructor() {
        this.hidden = true;
        this.style = {};
        this.attributes = {};
        this.classes = new Set();
        this.textContent = '';
        this.innerHTML = '';
        this.classList = {
            contains: (key) => this.classes.has(key),
            toggle: (key, on) => (on ? this.classes.add(key) : this.classes.delete(key)),
        };
    }
    getAttribute(key) {
        return this.attributes[key];
    }
    setAttribute(key, value) {
        this.attributes[key] = value;
    }
    record() {
        return {
            hidden: this.hidden,
            style: this.style,
            attributes: this.attributes,
            classes: [...this.classes],
            text: this.textContent,
            markup: this.innerHTML,
            child: this.lastElementChild?.textContent,
        };
    }
}
for (const language of ['ko', 'en'])
    for (const mode of ['jump', 'radar', 'target', 'focus', 'sight', 'complete', 'modal', 'map']) {
        const state = createGame({ seed: 271828 }),
            elements = new Map(),
            calls = [];
        const element = (id) => {
            if (!elements.has(id)) elements.set(id, new Element());
            return elements.get(id);
        };
        element('guide-enemy').lastElementChild = new Element();
        const body = element('body');
        if (mode === 'map') body.classes.add('map-open');
        const step = GUIDE_STEPS.findIndex((x) => x.id === (mode === 'jump' ? 'jump' : 'radar'));
        let action, route;
        const guide = {
            active: {
                step,
                advance: () => (mode === 'complete' ? GUIDE_STEPS.length : step),
                showJumpLesson: () => calls.push('jumpLesson'),
            },
            inspected: mode === 'sight' ? { key: 'mine' } : null,
            observe: () => calls.push('observe'),
            offerAction: (a) => (action = a),
            get hasAction() {
                return Boolean(action);
            },
            routeGrowth: (r) => (route = r),
        };
        const content = {
            title: 'Title',
            detail: 'Details',
            point: { x: 200, y: 400 },
            enemyPoint: { x: 205, y: 410 },
        };
        if (mode === 'target') Object.assign(content, { target: '#facility-mode-manage', growthRoute: 'radar' });
        if (mode === 'focus') Object.assign(content, { focusParts: true });
        if (mode === 'sight') Object.assign(content, { action: 'move', use: () => calls.push('move') });
        const tr = (ko, en) => (language === 'en' ? en : ko);
        const visibleElement = () => ({
            getBoundingClientRect: () => ({ x: 100, y: 210, width: 20, height: 24 }),
            click: () => calls.push('click'),
        });
        const port = {
            guide,
            element,
            body,
            tr,
            attackLabel: 'Advance',
            visibleElement,
            selectCommand: (c) => calls.push(c),
            focusGuideHunt: () => calls.push('hunt'),
            focusGuideParts: () => calls.push('parts'),
            focusVillage: () => calls.push('village'),
            guideContent: () => ({ ...content }),
            sightContent: () => ({ ...content }),
            expeditionGoalContent: () => ({ ...content }),
            battleReport: () => null,
        };
        const frame = {
            state,
            campaign: state,
            screen: 'play',
            modalOpen: mode === 'modal',
            resourceFocus: null,
            guideOff: false,
        };
        new GuidePanelView(port).render(frame);
        action?.();
        if (mode === 'target') assert(calls.includes('click'));
        if (mode === 'focus') assert(calls.includes('parts'));
        if (mode === 'sight') assert(calls.includes('move'));
        if (['modal', 'map'].includes(mode)) assert.equal(element('guide').hidden, true);
        trace.push({
            language,
            mode,
            calls,
            route,
            action: !!action,
            elements: [...elements]
                .map(([key, value]) => [key, value.record()])
                .sort((a, b) => a[0].localeCompare(b[0])),
        });
    }
const hash = createHash('sha256').update(JSON.stringify(trace)).digest('hex');
assert.equal(hash, 'fde653b83b6873e50971b05994affcebfba33ca111fb07d0ab751bcaa5801f7a');
console.log('Guide panel exact 16-state locale and DOM/action parity PASS', hash);
