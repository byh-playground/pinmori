import assert from 'node:assert/strict';
import './lib/game-imports.mjs';
const { GameLocaleView } = await import('../src/game-locale-view.js');
const { GameIcons } = await import('../src/game-dom.js');
const { ExpeditionCueTrack } = await import('../src/expedition-cues.js');
const { SceneEntries, NearestMarkerSelection } = await import('../src/scene-presentation.js');
const el = { dataset: { t: 'build' }, innerHTML: '<b>건설</b>' };
let value = '도움말',
    writes = 0;
const title = {
    dataset: { titleKey: 'help' },
    getAttribute: () => value,
    setAttribute: (_, v) => {
        value = v;
        writes++;
    },
};
const doc = {
    documentElement: {},
    querySelectorAll: (s) => (s === '[data-t]' ? [el] : s === '[data-title-key]' ? [title] : []),
};
const locale = new GameLocaleView({ build: 'Build', help: 'Help' });
locale.render(doc, 'en', false, (ko, en) => en);
locale.render(doc, 'en', false, (ko, en) => en);
assert.deepEqual([el.innerHTML, value, writes, doc.documentElement.lang], ['Build', 'Help', 1, 'en']);
locale.render(doc, 'ko', false, (ko) => ko);
assert.deepEqual([el.innerHTML, value, writes], ['<b>건설</b>', '도움말', 2]);
assert.equal(GameIcons.svg('unknown'), GameIcons.svg('chip'));
const selection = new NearestMarkerSelection(),
    candidates = (a, b) => [
        { id: 1, distanceSquared: a },
        { id: 2, distanceSquared: b },
    ];
assert.equal(selection.select(candidates(9, 10), 1)[0].id, 1);
assert.equal(selection.select(candidates(11, 10), 1)[0].id, 1);
selection.clear();
assert.equal(selection.select(candidates(11, 10), 1)[0].id, 2);
const items = [4, 2, 5, 1];
SceneEntries.retain(items, (n) => n > 2);
assert.deepEqual(items, [4, 5]);
assert.ok(SceneEntries.compare({ p: { depth: 1 }, kind: 'loot' }, { p: { depth: 1 }, kind: 'unit' }) < 0);
const sounds = [],
    cue = new ExpeditionCueTrack({ play: (...args) => sounds.push(args) }, 100);
const state = { tick: -1 },
    shown = { effects: [], base: { moving: true } },
    frame = { timeMs: 0 };
cue.present(state, shown, frame, state, false);
cue.present(state, shown, frame, state, true);
cue.present(state, shown, frame, state, true);
cue.present(state, shown, frame, {}, true);
assert.deepEqual(sounds, [
    ['step', 0.52],
    ['step', 0.52],
]);
assert.equal(ExpeditionCueTrack.soundFor({ type: 'special-impact', attackKind: 'artillery' }), 'bombardment');
console.log(
    'Visual/audio ownership: source labels/markup round-trip, glyph fallback, independent marker hysteresis, scene order, per-session footsteps.',
);

await import('./world-label-view-smoke.mjs');

await import('./terrain-owners-smoke.mjs');

await import('./renderer-domain-smoke.mjs');

await import('./machine-art-owners-smoke.mjs');

await import('./localized-presentation-smoke.mjs');
