// Bounded timing samples; sort only for a diagnostic read, never during a game tick.
export const TICK_TIMING_WINDOW_SAMPLES = 600;
const MIN_GATE_SAMPLES = 300;
export const INPUT_APPLY_P99_BUDGET_MS = 500;
const roundMs = (value) => Math.round(value * 10) / 10;

export function createTickTimingWindow() {
    const samples = new Float64Array(TICK_TIMING_WINDOW_SAMPLES);
    let size = 0;
    let cursor = 0;
    return {
        record(value) {
            if (!Number.isFinite(value) || value < 0) return;
            samples[cursor] = value;
            cursor = (cursor + 1) % samples.length;
            size = Math.min(size + 1, samples.length);
        },
        snapshot(budgetMs) {
            const ordered = samples.slice(0, size).sort();
            const percentile = (p) => (size ? ordered[Math.ceil(size * p) - 1] : null);
            const quantile = (p) => (size ? roundMs(percentile(p)) : null);
            let overBudget = 0;
            if (Number.isFinite(budgetMs)) {
                for (const value of ordered) if (value > budgetMs) overBudget++;
            }
            return {
                samples: size,
                p50Ms: quantile(0.5),
                p95Ms: quantile(0.95),
                p99Ms: quantile(0.99),
                maxMs: quantile(1),
                ...(Number.isFinite(budgetMs) && {
                    budgetMs,
                    overBudget,
                    withinBudget: size >= MIN_GATE_SAMPLES ? percentile(0.99) <= budgetMs : null,
                }),
            };
        },
    };
}
