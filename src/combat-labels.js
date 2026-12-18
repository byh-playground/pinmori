// Presentation metadata only. Neither damage nor recovery reads these values.
export const COMBAT_LABELS = Object.freeze({
    hit: 600,
    heavy: 740,
    repair: 690,
    maxOrdinary: 16,
    maxCore: 4,
    maxHeavy: 8,
    sparkMs: 180,
    repairBeamMs: 250,
});
export const COMBAT_GLYPHS = Object.freeze({ hit: '#fff6df', heavy: '#ffd477', repair: '#baffca', danger: '#ffaba6' });
export const COMBAT_GLYPH_ADVANCE = 10;

export function combatLabelLife(effect) {
    if (!(effect.value > 0)) return 0;
    if (effect.type === 'repair-beam') return COMBAT_LABELS.repair;
    if (effect.type === 'hit') return effect.heavyHit ? COMBAT_LABELS.heavy : COMBAT_LABELS.hit;
    return 0;
}

// Seed the launch once from the hit, not from the draw frame or simulation RNG.
export function combatLabelLaunch(id) {
    let hash = (id ?? 0) | 0;
    hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
    hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
    hash ^= hash >>> 16;
    const angle = (55 + ((hash >>> 8) & 255) / 255 * 19) * Math.PI / 180;
    const speed = 126 + ((hash >>> 16) & 255) / 255 * 22;
    return { vx: (hash & 1 ? 1 : -1) * Math.cos(angle) * speed, vy: Math.sin(angle) * speed };
}

const smooth = (t) => t * t * (3 - 2 * t);

export function combatLabelPose(effect, reducedMotion, ageMs = effect.ageMs, launch = null) {
    const life = combatLabelLife(effect);
    if (!life || ageMs >= life) return null;
    const t = Math.max(0, ageMs / life);
    const seconds = Math.max(0, ageMs) / 1000;
    const heal = effect.type === 'repair-beam';
    const { vx, vy } = launch ?? combatLabelLaunch(effect.id);
    const intro = Math.min(1, t / 0.13);
    const settle = Math.min(1, Math.max(0, (t - 0.13) / 0.21));
    const pop = t < 0.13 ? 0.77 + 0.41 * (1 - (1 - intro) ** 3) : 1.18 - 0.18 * smooth(settle);
    const exit = smooth(Math.max(0, (t - 0.4) / 0.6));
    return {
        shift: reducedMotion ? 0 : vx * seconds * (heal ? 0.64 : 1),
        lift: reducedMotion ? 0 : vy * seconds - 220 * seconds ** 2,
        alpha: 1 - exit,
        scale: (reducedMotion ? 1 : pop * (1 - 0.78 * exit)) * (effect.heavyHit ? 1.2 : 1),
        text: (heal ? '+' : '') + effect.value,
    };
}

// Admission is decided once. A later hit, network sample, or different overlap
// cannot move a live label to another slot or cause it to blink back into view.
export class CombatLabelTracks {
    static rememberedMs = 2400;
    constructor() {
        this.active = [];
        this.seen = new Map();
        this.counts = [0, 0, 0];
        this.time = 0;
        this.scene = null;
    }

    advance(scene, deltaMs) {
        if (scene !== this.scene) {
            this.scene = scene;
            this.active.length = 0;
            this.seen.clear();
            this.time = 0;
        }
        this.time += Math.max(0, deltaMs || 0);
        this.counts.fill(0);
        let write = 0;
        for (const track of this.active) {
            if (this.age(track) >= track.life) continue;
            this.active[write++] = track;
            this.counts[track.tier]++;
        }
        this.active.length = write;
        for (const [id, expires] of this.seen) {
            if (expires > this.time) break;
            this.seen.delete(id);
        }
    }

    age(track) { return this.time - track.born; }

    admit(effect, tier, limit, place) {
        const life = combatLabelLife(effect);
        if (!life || this.seen.has(effect.id) || !Number.isFinite(effect.id)) return false;
        this.seen.set(effect.id, this.time + CombatLabelTracks.rememberedMs);
        if (this.counts[tier] >= limit || effect.ageMs >= life * 0.6) return false;
        const position = place();
        if (!position) return false;
        const born = this.time - Math.max(0, effect.ageMs);
        this.active.push({ effect: { ...effect }, ...position, tier, life, born, launch: combatLabelLaunch(effect.id) });
        this.counts[tier]++;
        return true;
    }
}
