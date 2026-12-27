// Presentation is suppressed in simulation forks, never in the saved rules.
const silent = new WeakSet();
export const hasOutput = state => !silent.has(state.world ?? state);
export function suppressOutput(branch) {
    silent.add(branch);
}
export function emitPlayerEvent(v, type, text, details) {
    if (!hasOutput(v) || !v.events) return;
    v.events.push({type, text, ...(v.multiplayer && {villageId: v.id ?? v.base.villageId}), ...details});
    if (v.events.length > 100) v.events.splice(0, v.events.length - 100);
}
