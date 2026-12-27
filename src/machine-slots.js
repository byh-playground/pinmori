import { machinePlans } from './rect-build.js';

const machines = new Set(machinePlans.flatMap(([, , types]) => types));
export class MachineMount {
    static slot(type) {
        if (!machines.has(type)) return null;
        if (type === 'boost') return 'rear';
        if (type === 'ring') return 'rim';
        return 'front';
    }
    // An unfinished machine reserves its mount as soon as construction starts.
    static owner(buildings, type) {
        const slot = MachineMount.slot(type);
        return slot && buildings.find((b) => MachineMount.slot(b.type) === slot);
    }
}
