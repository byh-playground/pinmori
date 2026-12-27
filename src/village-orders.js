import { VillageFlight } from './village-flight.js';
import { TIME, TIMING } from './expedition-config.js';
import { validPart } from './body-layout.js';
import { rulesOf } from './mode-rules.js';
import { VillageWorkshop } from './village-workshop.js';

export class VillageOrderBook {
    #port; #sessions = new WeakMap();
    constructor(port) { this.#port = port; }
    apply(state, command) {
        if (!command || typeof command.type !== 'string') return;
        this.for(state).apply(command);
    }
    for(state) {
        let orders = this.#sessions.get(state);
        if (!orders) { orders = new VillageOrders(state, this.#port); this.#sessions.set(state, orders); }
        return orders;
    }
}

export class VillageOrders {
    #state; #port;
    constructor(state, port) { this.#state = state; this.#port = port; this.workshop = new VillageWorkshop(state, port); }
    apply(command) {
        const state = this.#state;
        const { worldOf, playerOwned, requestPortal, portalCrossings, portalKey, rebuild, flightPort } = this.#port;
        const world = worldOf(state);
        world.revision++;
        if (rulesOf(state).expedition && playerOwned(state)) {
            if (command.type === 'portal') {
                if (state.status === 'playing') requestPortal(state, command.to);
                return;
            }
            if (command.type === 'rebuild') portalCrossings.cancel(portalKey(state));
        }
        if (command.type === 'rebuild') {
            if (playerOwned(state)) rebuild(state);
            return;
        }
        if (state.status !== 'playing') return;
        if (command.type.startsWith('village-jump-') || command.type === 'village-jump') {
            if (rulesOf(state).villageJump && (playerOwned(state) || state.brain))
                VillageFlight.for(state.base).command(state, command, flightPort);
            return;
        }
        switch (command.type) {
            case 'moveFacility': return this.workshop.move(command);
            case 'move': case 'attack': return this.direct(command);
            case 'recall': return this.recall();
            case 'buildRect': return this.workshop.build(command);
            case 'expand-village': return this.#port.expandVillage(state, command.level);
            case 'demolish': return this.workshop.demolish(command);
            case 'repair': return this.workshop.repair();
        }
    }
    clearRecall() { this.#state.recallRemaining = 0; }
    follow(x, y) { this.#state.order = { type: 'follow', x, y, targetId: null }; }
    direct(command) {
        const state = this.#state;
        const { commandDestination, event, worldOf, playerOwned, portalCrossings, portalKey, setBaseDestination, effect } = this.#port;
        const { x, y, warning } = commandDestination(state, command);
        if (warning) {
            event(state, 'warning', warning, command.type === 'move' ? {code:'move-target-blocked',diagnosticTick:worldOf(state).tick} : {});
            return;
        }
        if (rulesOf(state).expedition && playerOwned(state)) portalCrossings.cancel(portalKey(state));
        if (command.type === 'move') {
            setBaseDestination(state.base, { x, y });
            state.order = { type: 'follow', x, y, targetId: null };
        } else {
            setBaseDestination(state.base);
            state.order = {
                type: 'attack',
                x,
                y,
                targetId: command.targetId ?? null,
                ...(command.targetId != null && validPart(command.targetPart) && {targetPart:command.targetPart}),
            };
        }
        state.recallRemaining = 0;
        effect(state, 'command', x, y, {
            durationMs: 1000,
            side: 0,
            command: command.type,
        });
        event(
            state,
            'command',
            command.type === 'move' ? '마을이 이동합니다.' : '유닛이 공격합니다.',
            { command: command.type },
        );
    }
    recall() {
        const state = this.#state;
        const { playerOwned, portalCrossings, portalKey, setBaseDestination, compactRallySlots, owned, dropWorkerCargo, event } = this.#port;
        if (rulesOf(state).expedition && playerOwned(state)) portalCrossings.cancel(portalKey(state));
        state.order = { type: 'follow', x: state.base.x, y: state.base.y, targetId: null };
        setBaseDestination(state.base);
        state.recallRemaining = TIME.start(TIMING.recallDurationMs);
        compactRallySlots(state);
        for (const unit of state.units)
            if (owned(state, unit)) {
                unit.targetId = null;
                unit.action = 'return';
                if (unit.type === 'worker') dropWorkerCargo(state, unit);
            }
        event(state, 'command', '모든 유닛이 마을로 돌아옵니다.', { command: 'recall' });
    }
}
