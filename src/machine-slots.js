import { machinePlans } from './rect-build.js';

const machines = new Set(machinePlans.flatMap(([, , types]) => types));
export function machineSlot(type) {
    if (!machines.has(type)) return null;
    if (type === 'boost') return 'rear';
    if (type === 'ring') return 'rim';
    return 'front';
}

// An unfinished machine reserves its mount as soon as construction starts.
export function mountOwner(buildings, type) {
    const slot = machineSlot(type);
    return slot && buildings.find(b => machineSlot(b.type) === slot);
}
