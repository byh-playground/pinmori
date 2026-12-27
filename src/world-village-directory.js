import { PortalCrossings } from './portal-crossing.js';
import { CAMPAIGN_MAP } from './expedition-config.js';
import { CampaignBoards } from './board-runtime.js';
import { rulesOf } from './mode-rules.js';
import { VillageFrame } from './village-footprint.js';

export const VILLAGE_FIELDS = [
    'base',
    'resources',
    'energyCap',
    'buildings',
    'order',
    'recallRemaining',
    'powerAcc',
    'stats',
];

export const portalCrossings = new PortalCrossings();

export class VillageAffiliation {
    static worldOf(state) { return state.world ?? state; }
    static primaryPlayer(state) {
        if (!VillageAffiliation.worldOf(state).multiplayer) return state.villages[0];
        const ids = CampaignBoards.playerIds(state);
        return state.villages?.find(v => ids.includes(v.id)) ??
            VillageAffiliation.worldOf(state).openWorld.boards.filter(Boolean).flatMap(b => b.villages).find(v => ids.includes(v.id));
    }
    static ownerId(state) { return state.world ? state.id : VillageAffiliation.worldOf(state).multiplayer ? VillageAffiliation.primaryPlayer(state)?.id : 0; }
    static portalKey(state) { return VillageAffiliation.worldOf(state).multiplayer ? state : VillageAffiliation.worldOf(state); }
    static portalFor(state) { return VillageAffiliation.playerOwned(state) ? portalCrossings.get(VillageAffiliation.portalKey(state)) : null; }
    static getWorldMap(state) { return CampaignBoards.isOpen(state) ? CampaignBoards.definition(state).map : rulesOf(state).arena ?? CAMPAIGN_MAP; }
    static playerOwned(state) { return CampaignBoards.playerIds(state).includes(VillageAffiliation.ownerId(state)); }
    static owned(state, unit) { return unit.villageId === VillageAffiliation.ownerId(state); }
    static villageOf(state, unit) { return unit.villageId == null
            ? VillageAffiliation.worldOf(state)
            : (state.villages.find((v) => v.id === unit.villageId) ?? VillageAffiliation.worldOf(state)); }
}

export class WorldVillageDirectory {
    static #owners = new WeakMap();
    #world;
    static for(view) {
        const world = VillageAffiliation.worldOf(view);
        let owner = WorldVillageDirectory.#owners.get(world);
        if (!owner) { owner = new WorldVillageDirectory(world); WorldVillageDirectory.#owners.set(world, owner); }
        return owner;
    }
    constructor(world) { this.#world = world; }
    nextId() {
            const state = this.#world; return ++VillageAffiliation.worldOf(state).nextId; }
    attachVillage(village) {
        const world = this.#world;
        Object.setPrototypeOf(village, world);
        Object.defineProperty(village, 'world', { value: world });
        Object.assign(village.base, {
            id: village.id,
            villageId: village.id,
            ...(village.boardId != null && { boardId: village.boardId }),
            factionId: village.factionId,
            side: village.factionId === 0 ? 0 : 1,
            radius: VillageFrame.shape(village.base).halfWidth,
            isCore: true,
        });
        return village;
    }
    attachPlayerFields(player = this.#world.villages[0]) {
        const state = this.#world;
        const current = state.multiplayer ? () => VillageAffiliation.primaryPlayer(state) : () => player;
        for (const key of VILLAGE_FIELDS)
            Object.defineProperty(state, key, {
                configurable: true,
                enumerable: false,
                get: () => current()[key],
                set: (value) => {
                    current()[key] = value;
                },
            });
    }
    initializeWorld() {
        const state = this.#world;
        const player = { id: 0, name: '핀모리', factionId: 0 };
        for (const key of VILLAGE_FIELDS) {
            player[key] = state[key];
            delete state[key];
        }
        state.villages = [WorldVillageDirectory.for(state).attachVillage(player)];
        WorldVillageDirectory.for(state).attachPlayerFields();
        state.openedRegions = [];
        state.clearedRegions = [];
        state.combatAlerts = {};
    }
}
