import { DomValue } from './game-dom.js';
import { VillageFrame } from '@game/village-footprint';

// Read-only debug text is neither authority nor performance-report storage.
export class DiagnosticStateView {
    #document;
    constructor(document) {
        this.#document = document;
    }
    #overlay() {
        let el = this.#document.getElementById('diagnostic-state');
        if (!el) {
            el = this.#document.createElement('pre');
            el.id = 'diagnostic-state';
            el.style.cssText =
                'position:fixed;left:8px;bottom:8px;z-index:99;background:#102d27dd;color:#d6efb1;font:10px monospace;padding:8px;pointer-events:none;max-width:320px;white-space:pre-wrap';
            this.#document.body.append(el);
        }
        return el;
    }
    static format(version, state, view, stats) {
        return JSON.stringify(
            {
                version,
                seed: state.seed,
                tick: state.tick,
                mode: state.mode,
                status: state.status,
                base: { x: Math.round(state.base.x), y: Math.round(state.base.y), heading: VillageFrame.heading(state.base) },
                order: state.order.type,
                parts: state.resources.parts,
                population: view.population,
                cap: view.cap,
                kills: state.stats.kills,
                unlockedBoard: state.unlockedBoard,
                drawCalls: stats?.drawCalls,
                visibleUnits: stats?.visibleUnits,
            },
            null,
            2,
        );
    }
    update(version, state, view, stats) {
        DomValue.setText(this.#overlay(), DiagnosticStateView.format(version, state, view, stats));
    }
}
