import { PresentationEventQueue } from '@gamekit/presentation-events';
const EFFECT_SOUND = {
    'turret-arc': 'arc',
    'turret-fire': 'shoot',
    'turret-impact': 'spark',
    'special-launch': 'shoot',
    'special-impact': 'hit',
    'shield-block': 'hit',
    pierce: 'shoot',
    'ic-collapse': 'collapse',
    'orbit-hit': 'rotorContact',
    hit: 'hit',
    kill: 'kill',
};
export class ExpeditionCueTrack {
    #owner = null;
    #queue = null;
    #phase = -1;
    #audio;
    #stepMs;
    constructor(audio, stepMs) {
        this.#audio = audio;
        this.#stepMs = stepMs;
    }
    static soundFor(effect) {
        if (effect.type === 'turret-fire' && effect.turret === 'missileTurret') return 'ignition';
        if (effect.type === 'special-impact') {
            if (effect.attackKind === 'missile') return 'detonation';
            if (effect.attackKind === 'artillery') return 'bombardment';
        }
        return EFFECT_SOUND[effect.type];
    }

    present(current, shown, frame, owner, active) {
        if (!active) {
            this.#queue?.setPresentationActive(false);
            return;
        }
        const stepMs = this.#stepMs;
        if (owner !== this.#owner || !this.#queue) {
            this.#queue?.dispose();
            this.#owner = owner;
            this.#phase = -1;
            this.#queue = new PresentationEventQueue({
                display: { stepMs, maxLatenessMs: stepMs * 2 },
                adapters: { sound: { start: (event) => this.#audio.play(event.payload.sound, 0.68) } },
            });
        }
        this.#queue.setPresentationActive(true);
        const confirmed = current.tick;
        // Only visible, confirmed effects enter the one-shot journal. Predicted sounds cannot be unplayed.
        if (confirmed >= 0) {
            for (const effect of shown.effects) {
                const sound = ExpeditionCueTrack.soundFor(effect);
                if (!sound || effect.ageMs > stepMs * 2) continue;
                const tick = Math.max(0, Math.round((frame.timeMs - effect.ageMs) / stepMs));
                if (tick > confirmed) continue;
                this.#queue.emit({
                    tick,
                    sequence: 0,
                    entityId: effect.id,
                    generation: 0,
                    kind: 'sound',
                    payload: { sound },
                    durationMs: 0,
                });
            }
            this.#queue.confirmThrough(Math.max(confirmed, this.#queue.confirmedTick));
            this.#queue.present(frame);
        }
        // Footsteps are continuous cosmetic feedback, using the same displayed stride phase as the pins.
        const phase = Math.floor(frame.timeMs / (109 * Math.PI) + 0.5);
        if (shown.base.moving && phase !== this.#phase) this.#audio.play('step', 0.52);
        this.#phase = phase;
    }
}
