export function afterNextPaint() {
    return new Promise(resolve => {
        if (typeof requestAnimationFrame !== 'function' || globalThis.document?.hidden) {
            setTimeout(resolve, 0);
            return;
        }
        const frame = requestAnimationFrame(() => {
            clearTimeout(fallback);
            setTimeout(resolve, 0);
        });
        const fallback = setTimeout(() => {
            cancelAnimationFrame(frame);
            resolve();
        }, 100);
    });
}
