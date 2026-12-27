import { CONFIG, TIME } from './expedition-config.js';
import { VillageJump, VILLAGE_JUMP } from './village-jump.js';
import { DeckSave } from './deck-save.js';
import { OPEN_WORLD } from './ecology-settings.js';
import { VillageFrame, VillageHull } from './village-footprint.js';
import { ActorMotion } from './actor-motion.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { ArticulatedBody } from './articulated-body.js';
import { UnitImpactModel } from './unit-impact.js';
import { FactionRelations } from './content.js';
import { FieldChallengeTracker } from './challenge-field.js';

export class VillageFlight {
    static #byBase = new WeakMap();
    #base;
    constructor(base) { this.#base = base; }
    static for(base) {
        let flight = this.#byBase.get(base);
        if (!flight) { flight = new VillageFlight(base); this.#byBase.set(base, flight); }
        return flight;
    }
    stop() {
        delete this.#base.jump;
        delete this.#base.jumpAim;
    }
    command(state, command, port) {
        const base = this.#base;
        if (command.type === 'village-jump-cancel') {
            delete base.jumpAim;
            return;
        }
        if (command.type === 'village-jump') {
            if (base.jumpAim && !base.jumpAim.releaseAtMs) this.launch(state, command.heldMs, port);
            return;
        }
        if (command.type !== 'village-jump-aim' || !VillageJump.ready(base, state.elapsedMs)) return;
        const { x, y, releaseAfterMs } = command;
        if (![x, y].every(Number.isFinite) || x < 0 || x > OPEN_WORLD.boardSize || y < 0 || y > OPEN_WORLD.boardSize)
            return;
        if (base.jumpAim?.releaseAtMs) return;
        if (state.brain && !DeckSave.charge(releaseAfterMs)) return;
        const startedMs = base.jumpAim?.startedMs ?? state.elapsedMs;
        base.jumpAim = {
            x, y, startedMs,
            ...(state.brain && { releaseAtMs: startedMs + releaseAfterMs, heldMs: releaseAfterMs }),
        };
    }
    launch(state, heldMs, port, startedMs = state.elapsedMs) {
        const { cancelPortal, setBaseDestination } = port;
        const base = this.#base;
        delete base.jumpAim;
        if (!DeckSave.charge(heldMs) || !VillageJump.ready(base, state.elapsedMs)) return;
        const heading = VillageFrame.heading(base);
        const distance = VillageJump.distance(base, heldMs);
        const speed = distance / ActorMotion.airTravel(VillageJump.duration({ distance }), TIME.stepMs);
        const canceledPortal = cancelPortal(state);
        // A hop interrupts ground steering, not the current move. Drop the old
        // route so it is recomputed from the landing point. Commands still write
        // the same destination in flight; there is no saved order to overwrite them.
        const destination = canceledPortal ? null : base.target;
        setBaseDestination(base, destination);
        if (!destination) state.order = { type: 'follow', x: base.x, y: base.y, targetId: null };
        delete base.overclock;
        state.recallRemaining = 0;
        base.dir = heading;
        base.jump = { startedMs, distance, vx: speed * DMath.cos(heading), vy: speed * DMath.sin(heading) };
    }
    land(state, rt, nowMs, port) {
        const base = this.#base;
        const { applyStrikeImpact, effect, event, playerOwned } = port;
        const { startedMs, vx, vy, bounced, distance } = base.jump;
        const end = VillageJump.endAt(base.jump);
        if (nowMs < end) return;
        delete base.jump;
        if (bounced) {
            const factor = DMath.pow(ActorMotion.airFactor(TIME.stepMs), Math.floor((end - startedMs) / TIME.stepMs));
            base.recoil = { vx: vx * factor, vy: vy * factor };
        }
        base.jumpReadyMs = nowMs + VILLAGE_JUMP.recoveryMs;
        const radius = VILLAGE_JUMP.landingMargin;
        let enemiesLaunched = 0;
        for (const root of rt.live) {
            const unit = root.chain ? ArticulatedBody.contacts(root).reduce((a,b) =>
                UnitImpactModel.isAirborne(b) || !UnitImpactModel.isAirborne(a) && VillageHull.distance(base,a)-a.radius <= VillageHull.distance(base,b)-b.radius ? a : b) : root;
            const gap = VillageHull.distance(base, unit);
            if (unit.hp <= 0 || UnitImpactModel.isAirborne(unit) || gap > radius + unit.radius) continue;
            const edge = VillageHull.exterior(base, unit);
            if (!rt.field.segmentClear(edge.x, edge.y, unit.x, unit.y, 0, null, true, 0)) continue;
            applyStrikeImpact(unit, CONFIG.impact.referenceDamage * Math.max(0.25, 1 - gap / (radius + unit.radius)),
                base, { kind: 'burst' });
            if (FactionRelations.opponents(base, unit) && (unit.link ? unit.link.vz > 0 : UnitImpactModel.isAirborne(unit))) enemiesLaunched++;
        }
        const { halfWidth, halfHeight } = VillageFrame.shape(base);
        effect(state, 'village-landing', base.x, base.y, {
            durationMs: 350, side: base.side, radius: DMath.hypot(halfWidth, halfHeight) + radius,
        });
        event(state, 'hit', '', { x: base.x, y: base.y });
        const landed = state.villages.find(v => v.base === base && playerOwned(v));
        if (landed) FieldChallengeTracker.of(landed).landing(enemiesLaunched, distance === VillageJump.distance(base,VILLAGE_JUMP.maxChargeMs));
        if (landed) event(state.multiplayer ? landed : state, 'jump-landed', '', {});
    }
}
