import {VillageWallet} from './village-economy.js';
import { ChallengeLedger } from './challenges.js';
import { GIANTS, GIANT_HABITATS, giantId } from './giants.js';
import { BoardPopulation, CampaignBoards } from './board-runtime.js';
import { CONFIG, applyCommand, createGame, getVillageExpansion, getWorldMap, getWorldPortals, stepGame, snapshotGame } from './sim.js';

// A scene builder owns its private, isolated simulation; no live game is edited.
export class DebugCampaign {
    #state;
    constructor(seed) { this.#state = createGame({ mode: 'campaign', seed }); }
    static #integer(value, low, high, field) {
        if (!Number.isSafeInteger(value) || value < low || value > high)
            throw new RangeError(`${field} must be an integer in [${low}, ${high}]`);
        return value;
    }

    static #parts(value) { return DebugCampaign.#integer(value, 0, 9_999_999, 'parts'); }

    // Keep the normal core bonuses, building offsets and footprint checks. If the
    // larger hull would overlap terrain, try nearby positions in a fixed order.
    expand(level) {
        const state = this.#state;
        const { base } = state;
        const { x, y } = base;
        // Pay only for this setup step, separately from the requested wallet.
        VillageWallet.for(state.resources).setParts(getVillageExpansion(state).cost.parts);
        let plan = getVillageExpansion(state);
        for (let radius = 40; plan.code === 'space' && radius <= 480; radius += 40) {
            for (let i = 0; i < 8 && plan.code === 'space'; i++) {
                base.x = x + Math.round(radius * Math.cos((i * Math.PI) / 4));
                base.y = y + Math.round(radius * Math.sin((i * Math.PI) / 4));
                plan = getVillageExpansion(state);
            }
        }
        if (!plan.ok) throw new Error(`Cannot expand debug village: ${plan.code}`);
        if (base.x !== x || base.y !== y) {
            state.order.x = base.x;
            state.order.y = base.y;
        }
        applyCommand(state, { type: 'expand-village', level });
    }

    static createSave({ seed = CONFIG.seed, parts = 100_000, level = 1 } = {}) {
        DebugCampaign.#integer(seed, 0, 0xffffffff, 'seed');
        DebugCampaign.#integer(level, 1, 5, 'level');
        DebugCampaign.#parts(parts);
        const scene = new DebugCampaign(seed), state = scene.#state;
        ChallengeLedger.of(state).unlockForPreview();
        for (let n = 1; n < level; n++) scene.expand(n);
        VillageWallet.for(state.resources).setParts(parts);
        return snapshotGame(state);
    }

    static withParts(save, parts) {
        DebugCampaign.#parts(parts);
        if (save?.mode !== 'campaign' || save.multiplayer) throw new TypeError('Expected a solo campaign');
        const copy = structuredClone(save);
        const board = copy.openWorld.boards[copy.openWorld.currentBoardId];
        const player = board.villages.find((village) => village.id === 0);
        VillageWallet.for(player.resources).setParts(parts);
        return copy;
    }

    // Jump to the species' fixed habitat in an isolated debug campaign. Keeping
    // the real habitat and owner IDs makes these scenes safe to save and replay.
    #relocate({x,y}) {
        const state = this.#state;
            for (const u of state.units) if (u.villageId === 0) {
                u.x += x - state.base.x;
                u.y += y - state.base.y;
            }
            Object.assign(state.base,{x,y});
    }
    static encounter(id) {
        if (!Object.hasOwn(GIANTS, id)) throw RangeError('Unknown giant');
        const scene = new DebugCampaign(id === 10 ? 5 : 1);
        return scene.#encounter(id);
    }
    #encounter(id) {
        const state = this.#state;
        const board = GIANT_HABITATS.findIndex(species => species.includes(id));
        const routes = { 0: [], 1: [1], 2: [1, 2], 3: [1, 3], 4: [1, 2, 4], 5: [1, 2, 4, 5] };
        for (const to of routes[board]) {
            this.#relocate(getWorldPortals(state).find(p=>p.to === to));
            stepGame(state,[{type:'portal',to}]);
        }
        const boss = BoardPopulation.units(CampaignBoards.record(state)).find(u=>u.boss && giantId(u) === id);
        if (!boss) throw Error('Giant habitat did not spawn');
        const map = getWorldMap(state);
        for (let i=0; i<16; i++) {
            const a = Math.PI * (1.25 + i/8);
            const x = Math.round(boss.x + Math.cos(a)*435);
            const y = Math.round(boss.y + Math.sin(a)*435);
            const gap = 155;
            if (x < gap || y < gap || x > map.width-gap || y > map.height-gap ||
                map.terrainWalls?.some(w=>x>w.x-gap && x<w.x+w.w+gap && y>w.y-gap && y<w.y+w.h+gap) ||
                map.landmarks.some(p=>Math.hypot(x-p.x,y-p.y)<p.r+gap)) continue;
            this.#relocate({x,y});
            ChallengeLedger.of(state).unlockForPreview();
            VillageWallet.for(state.resources).setParts(100000);
            stepGame(state,[{type:'recall'}]);
            if (!state.units.includes(boss)) throw Error('Giant did not wake');
            return { save:snapshotGame(state), paused:true, build:false, follow:false,
                camera:{x:(x+boss.x)/2, y:(y+boss.y)/2, zoom:1.05} };
        }
        throw Error('No accessible giant habitat');
    }
}
// Compatible scene-builder entry points used by the debug panel and QA tooling.
export const createDebugSave = DebugCampaign.createSave;
export const withDebugParts = DebugCampaign.withParts;
export const giantEncounter = DebugCampaign.encounter;
