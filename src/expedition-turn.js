import { TIME } from './expedition-config.js';
import { CampaignBoards } from './board-runtime.js';
import { RegionAuthority } from './multiplayer-region.js';

export class ExpeditionTurns {
    #owners = new WeakMap();
    #port;
    constructor(port) { this.#port = port; }
    for(world) {
        let owner = this.#owners.get(world);
        if (!owner) { owner = new ExpeditionTurn(world, this.#port); this.#owners.set(world, owner); }
        return owner;
    }
}

// Only the player-centered boards run. A held region still advances its clock
// while retaining commands at their original epoch and tick.
class ExpeditionTurn {
    #world; #port;
    constructor(world, port) { this.#world = world; this.#port = port; }
    #advanceClock() {
        const world = this.#world;
        world.tick++;
        world.elapsedMs = TIME.tickToMs(world.tick);
        world.revision++;
    }
    advance(commands, dtMs, profile) {
        const world = this.#world;
        if (world.expeditionDisplay) throw Error('Expedition display cannot advance simulation');
        const rules = this.#port.rulesOf(world);
        if (world?.schema !== rules.schema(world)) throw Error('올바른 게임 상태가 아닙니다.');
        if (Math.abs(dtMs - TIME.stepMs) > 0.0001) throw Error('시뮬레이션은 CONFIG.tickRate의 고정 시간 간격으로 실행해야 합니다.');
        if (rules.multiplayer && world.multiplayer.region) {
            commands = RegionAuthority.for(world).receiveTurn(commands, this.#port.hasRegionAuthority(world));
            if (!commands) { this.#advanceClock(); return world; }
        }
        for (const command of commands) rules.command(world, command);
        if (world.status !== 'playing') return world;
        this.#advanceClock();
        if (rules.multiplayer) this.#advancePlayers(dtMs, profile);
        else {
            const open = CampaignBoards.isOpen(world);
            this.#board(dtMs, profile);
            if (open && world.status === 'playing') this.#port.travel(world);
        }
        return world;
    }
    #board(dtMs, profile) {
        const state = this.#world;
        const frame = { state, dtMs, rules: this.#port.rulesOf(state), chunks: null, rt: null, stopped: [] };
        let stamp = profile?.now();
        for (const [name, run] of this.#port.systems()) {
            run(frame);
            if (profile) {
                const now = profile.now();
                profile.stage(name, now - stamp);
                stamp = now;
            }
        }
    }
    #advancePlayers(dtMs, profile) {
        const world = this.#world;
        const players = world.multiplayer.players.map(player => this.#port.player(world, player.id));
        const boardIds = [...new Set(players.map(player => player.boardId))].sort((a, b) => a - b);
        const boards = CampaignBoards.for(world);
        for (const id of boardIds) boards.withBoard(id, () => this.#board(dtMs, profile));
        for (const player of players) boards.withBoard(player.boardId, () => this.#port.travel(player));
    }
}
