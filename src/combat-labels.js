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

export function combatLabelPose(effect, reducedMotion) {
    const life = combatLabelLife(effect);
    if (!life || effect.ageMs >= life) return null;
    const t = Math.max(0, effect.ageMs / life);
    const heal = effect.type === 'repair-beam';
    const pop = t < 0.12 ? 0.84 + 0.4 * (1 - (1 - t / 0.12) ** 3) :
        1 + 0.24 * Math.max(0, 1 - (t - 0.12) / 0.2);
    return {
        lift: reducedMotion ? 0 : heal ? 19 * (1 - (1 - t) ** 2) : 72 * t - 62 * t * t,
        alpha: Math.min(1, (1 - t) / 0.29),
        scale: (reducedMotion ? 1 : pop) * (effect.heavyHit ? 1.2 : 1),
        text: (heal ? '+' : '') + effect.value,
    };
}
