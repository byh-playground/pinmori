import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = resolve(import.meta.dirname, '..'),
    sdk = process.env.PINMORI_GAMEKIT_DIR || resolve(root, '.qa-gamekit');
registerHooks({
    resolve(spec, context, next) {
        if (spec.startsWith('@game/'))
            return { url: pathToFileURL(resolve(root, 'src', spec.slice(6) + '.js')).href, shortCircuit: true };
        if (spec.startsWith('@gamekit/'))
            return { url: pathToFileURL(resolve(sdk, spec.slice(9) + '.js')).href, shortCircuit: true };
        return next(spec, context);
    },
});
const { BoardEncounterLeases } = await import('../src/remote-encounter.js');
const { RegionSnapshot } = await import('../src/multiplayer-region.js');

const blank = () => ({
    boardId: 0,
    villages: [],
    units: [],
    nodes: [],
    projectiles: [],
    effects: [],
    combatAlerts: {},
    ecology: {
        discovered: [0],
        habitats: [],
        villageSlots: [0, 1, 2, 3].map((id) => ({ id, regionZone: id < 2 ? 0 : 1 })),
        dormantVillages: [],
        dormantProjectiles: [],
        sleeping: {},
    },
});
const add = (board, id, zone, x) =>
    board.ecology.dormantVillages.push({
        village: { id, regionZone: zone, villageSlot: id - 10, base: { hp: 500, x, y: 400 } },
        units: [],
    });
const board = blank();
add(board, 10, 0, 800);
add(board, 11, 0, 980);
add(board, 12, 1, 5100);
add(board, 13, 1, 5300);
const run = (board, now, zones, canStep = () => true) =>
    BoardEncounterLeases.for(board).choose(new Set(), now, {
        ownerOf: (village) => village.regionZone,
        canOwn: (zone) => zones.includes(zone),
        canStep,
    });
assert.deepEqual(run(board, 100, [0, 1]), [10, 11, 12, 13]);
assert.equal(BoardEncounterLeases.valid(board.ecology, 100, 0), true);
assert.equal(BoardEncounterLeases.valid(board.ecology, 100, 1), false);
const initial = structuredClone(board.ecology.encountersByOwner);
const snap = {
    state: {
        tick: 1,
        elapsedMs: 100,
        seed: 1,
        nextId: 500,
        multiplayer: {
            players: [
                { id: 'a', villageId: 20 },
                { id: 'b', villageId: 30 },
            ],
        },
        openWorld: { boards: [board, ...Array(5).fill(null)] },
    },
    travels: [],
};
board.villages.push({ id: 20, regionPlayer: 'a' }, { id: 30, regionPlayer: 'b' });
const split = [0, 1].map((zone) =>
    RegionSnapshot.project(
        snap,
        { id: 'authority-' + zone, epoch: 10 + zone, players: [zone ? 'b' : 'a'] },
        [zone],
        [0],
    ),
);
const boards = split.map((part) => part.state.openWorld.boards[0]);
assert.deepEqual(
    boards.map((part) => Object.keys(part.ecology.encountersByOwner)),
    [['0'], ['1']],
);
assert.deepEqual(
    run(boards[0], 200, [0], (v) => v.id !== 11),
    [],
    'Hold, do not replace, a leased pair at the boundary',
);
assert.deepEqual(run(boards[1], 200, [1]), [12, 13]);
assert.deepEqual(boards[0].ecology.encountersByOwner[0], initial[0]);
const merged = RegionSnapshot.compose(split).state.openWorld.boards[0];
assert.deepEqual(merged.ecology.encountersByOwner, initial);
assert.deepEqual(run(merged, 300, [0, 1]), [10, 11, 12, 13]);
assert.deepEqual(merged.ecology.encountersByOwner, initial, 'Do not restart an existing lease on merge');
const overlap = structuredClone(split);
overlap[1].state.openWorld.boards[0].ecology.encountersByOwner[0] = initial[0];
assert.throws(() => RegionSnapshot.compose(overlap), /Duplicate regional encounter lease/);
const edge = blank();
add(edge, 10, 0, 4900);
add(edge, 12, 1, 5100);
assert.deepEqual(run(edge, 100, [0]), [], 'A client without both actors cannot start a cross-zone encounter');
assert.deepEqual(run(edge, 100, [0, 1]), [10, 12], 'Adjacent owned shards may share a single encounter');
const linked = structuredClone(snap);
linked.state.openWorld.boards[0] = edge;
edge.villages.push({ id: 20, regionPlayer: 'a' }, { id: 30, regionPlayer: 'b' });
assert.throws(
    () => RegionSnapshot.project(linked, { id: 'split-edge', epoch: 11, players: ['a'] }, [0], [0]),
    /without all participant owners/,
);
console.log('Scoped encounter leases, dormant authority write guard and split/merge handoff: PASS');
