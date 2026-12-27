// One bounded local clock window per stream. Sorting never mutates samples kept for the next game tick.
export const TICK_TIMING_WINDOW_SAMPLES = 600;
const MIN_GATE_SAMPLES = 300;
export const INPUT_APPLY_P99_BUDGET_MS = 500;

export class TickTimingWindow {
    #samples = new Float64Array(TICK_TIMING_WINDOW_SAMPLES);
    #size = 0;
    #cursor = 0;

    record(value) {
        if (!Number.isFinite(value) || value < 0) return;
        this.#samples[this.#cursor] = value;
        this.#cursor = (this.#cursor + 1) % this.#samples.length;
        this.#size = Math.min(this.#size + 1, this.#samples.length);
    }

    static #percentile(ordered, p) {
        return ordered.length ? ordered[Math.ceil(ordered.length * p) - 1] : null;
    }

    static #roundedPercentile(ordered, p) {
        const value = this.#percentile(ordered, p);
        return value === null ? null : Math.round(value * 10) / 10;
    }

    snapshot(budgetMs) {
        const ordered = this.#samples.slice(0, this.#size).sort();
        const stats = {
            samples: this.#size,
            p50Ms: TickTimingWindow.#roundedPercentile(ordered, 0.5),
            p95Ms: TickTimingWindow.#roundedPercentile(ordered, 0.95),
            p99Ms: TickTimingWindow.#roundedPercentile(ordered, 0.99),
            maxMs: TickTimingWindow.#roundedPercentile(ordered, 1),
        };
        if (Number.isFinite(budgetMs)) {
            let overBudget = 0;
            for (const value of ordered) if (value > budgetMs) overBudget++;
            Object.assign(stats, {
                budgetMs, overBudget,
                withinBudget: this.#size >= MIN_GATE_SAMPLES ? TickTimingWindow.#percentile(ordered, 0.99) <= budgetMs : null,
            });
        }
        return stats;
    }
}
