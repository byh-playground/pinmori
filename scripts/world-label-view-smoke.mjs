import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { GameIcons, DomValue } from '../src/game-dom.js';
import { GIANTS } from '../src/giants.js';
import { VillageIdentity } from '../src/village-identity.js';
import { WorldLabelView, HudPulseView } from '../src/world-label-view.js';

export function runWorldLabelFixture(create) {
    const trace = [];
    let sequence = 0;
    const write = (...args) => trace.push(args);
    function element(tag) {
        const id = sequence++;
        const el = { id, tag, children: [], textContent: '', hidden: false, parent: null };
        const classes = new Set();
        el.classList = {
            toggle(name, on) {
                write(id, 'class', name, on);
                if (on) classes.add(name);
                else classes.delete(name);
            },
        };
        el.style = new Proxy(
            { setProperty: (name, value) => write(id, 'css', name, value) },
            {
                set(obj, key, value) {
                    write(id, 'style', key, value);
                    obj[key] = value;
                    return true;
                },
            },
        );
        el.append = (...children) => {
            for (const child of children) {
                el.children.push(child);
                child.parent = el;
                write(id, 'append', child.id);
            }
        };
        el.remove = () => {
            write(id, 'remove');
            el.parent?.children.splice(el.parent.children.indexOf(el), 1);
        };
        el.querySelector = (selector) => {
            write(id, 'query', selector);
            return el.glyph;
        };
        el.animate = (keys, options) => {
            write(id, 'animate', keys, options);
            return {
                cancel() {
                    write(id, 'cancel');
                },
            };
        };
        let html = '',
            text = '',
            hidden = false,
            cls = '';
        Object.defineProperties(el, {
            firstElementChild: { get: () => el.children[0] },
            lastElementChild: { get: () => el.children.at(-1) },
            innerHTML: {
                get: () => html,
                set(value) {
                    html = value;
                    write(id, 'html', value);
                    el.append(element('svg'), element('b'));
                },
            },
            className: {
                get: () => cls,
                set(value) {
                    cls = value;
                    write(id, 'className', value);
                },
            },
            textContent: {
                get: () => text,
                set(value) {
                    text = value;
                    write(id, 'text', value);
                },
            },
            hidden: {
                get: () => hidden,
                set(value) {
                    hidden = value;
                    write(id, 'hidden', value);
                },
            },
        });
        return el;
    }
    const document = { createElement: element };
    const elements = Object.fromEntries(
        ['world-labels', 'sheet-recall', 'cmd-recall', 'cmd-attack', 'cmd-move', 'parts-info', 'energy-info'].map(
            (k) => [k, element(k)],
        ),
    );
    for (const k of ['sheet-recall', 'cmd-recall', 'cmd-attack']) elements[k].glyph = element('svg');
    const settings = { language: 'ko', reducedMotion: false },
        fixture = {
            settings,
            document,
            modalOpen: false,
            defeatCinematic: { active: false },
            activeScreen: 'play',
            fieldRoutes: ['play', 'showcase', 'build'],
            facilityMode: 'manage',
            inspectedBuildingId: 7,
            markers: [],
            systemReduced: false,
            hideRecall: false,
            $: (k) => elements[k],
            visibleElement: (k) => {
                write('visible', k);
                return k === '#sheet-recall' && fixture.hideRecall ? null : elements[k.slice(1)];
            },
            matchMedia: (q) => {
                write('media', q);
                return { matches: fixture.systemReduced };
            },
            tr: (ko, en) => (settings.language === 'en' ? en : ko),
            strongholdLabel: (m) => fixture.tr(m.name, 'gate'),
            unitName: (t) => fixture.tr(t, 'unit-' + t),
            boardName: (b) => 'board-' + b,
            powerRate: (n) => String(n),
            CONFIG: { boards: ['zero', 'one'] },
            renderer: {
                resourceMarkers() {
                    write('markers');
                    return fixture.markers;
                },
            },
            worldLabels: { frame: 0, elements: new Map() },
            state: {},
            multiplayer: {},
            DomValue,
            GameIcons,
            VillageIdentity,
            GIANTS,
        };
    const api = create(fixture);
    const marks = [
        {
            id: 'v',
            kind: 'ic-tag',
            x: 10,
            y: 20,
            identity: { code: 33, generation: 1, wins: 2, rivalry: 0 },
            crest: { mark: '◆', color: '#aa11bb' },
        },
        { id: 'p', kind: 'player-tag', x: 15, y: 26, self: true, profile: { nickname: 'name', tag: 'A' } },
        { id: 'h', kind: 'stronghold', x: 7, y: 11, name: '성' },
        { id: 'enemy', kind: 'enemy-level', x: 12, y: 13, type: 'ranged', level: 2 },
        { id: 'giant', kind: 'enemy-level', x: 9, y: 5, giant: 1, level: 3 },
        { id: 'skill', kind: 'enemy-level', x: 52, y: 9, giant: 2, level: 3, skill: true },
        { id: 'exposed', kind: 'enemy-level', x: 25, y: 5, exposed: true },
        { id: 'portal', kind: 'portal', x: 15, y: 2, to: 1, locked: true },
        { id: 'energy:7', kind: 'energy', x: 71, y: 72, rate: 1.25 },
        { id: 'deposit', kind: 'deposit', x: 12, y: 2, amount: 66 },
        { id: 'carry', kind: 'carry', x: 21, y: 24, amount: 7 },
        { id: 'loose', kind: 'parts', x: 20, y: 21, amount: 5 },
        { id: 'invalid', kind: 'energy', x: NaN, y: 21, amount: 100 },
    ];
    fixture.markers = marks;
    api.update();
    api.update();
    settings.language = 'en';
    marks[0].identity.rivalry = 1;
    marks[0].crest.color = '#eee';
    marks[1].profile.nickname = '';
    marks[8].full = true;
    marks[8].x = 22;
    fixture.inspectedBuildingId = 8;
    marks[7].locked = false;
    api.update();
    fixture.modalOpen = true;
    fixture.markers = [];
    api.update();
    fixture.modalOpen = false;
    fixture.markers = [marks[0], marks[1], marks[8]];
    api.update();
    fixture.markers = [];
    api.update();
    assert.equal(elements['world-labels'].children.length, 0);
    api.command('recall');
    api.command('attack');
    api.command('move');
    fixture.hideRecall = true;
    api.command('recall');
    api.resource('parts');
    api.resource('energy');
    fixture.systemReduced = true;
    api.command('attack');
    api.resource('energy');
    settings.reducedMotion = true;
    api.command('recall');
    api.resource('parts');
    return trace;
}
const candidate = runWorldLabelFixture((f) => {
    const labels = new WorldLabelView(f.document, () => f.$('world-labels'), {
        tr: f.tr,
        strongholdLabel: f.strongholdLabel,
        unitName: f.unitName,
        boardName: (id) => f.boardName(f.CONFIG.boards[id]),
        powerRate: f.powerRate,
    });
    const pulses = new HudPulseView(
        f.$,
        f.visibleElement,
        () => f.settings.reducedMotion,
        () => f.matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
    return {
        update: () =>
            labels.update(
                !f.modalOpen && !f.defeatCinematic.active && f.fieldRoutes.includes(f.activeScreen),
                f.facilityMode === 'manage' && f.inspectedBuildingId !== null
                    ? `energy:${f.inspectedBuildingId}`
                    : null,
                f.settings.language,
                () => f.renderer.resourceMarkers(f.state, f.multiplayer?.profileForPlayer),
            ),
        command: (c) => pulses.command(c),
        resource: (k) => pulses.resource(k),
    };
});
export const candidateTrace = candidate;
const digest = createHash('sha256').update(JSON.stringify(candidate)).digest('hex');
assert.equal(candidate.length, 173);
assert.equal(digest, '6854590f1fe3e983a993b2b045a745ae7bbf4037b9a938e197a2438f98e46522');
console.log('World labels and HUD pulses trace', candidate.length, digest);
