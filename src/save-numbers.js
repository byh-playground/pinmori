import { TIME } from './expedition-config.js';

export class SaveNumbers {
    static finite(value, name, min = -Infinity, max = Infinity) {
        if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
            throw new Error(`저장 데이터 오류: ${name}`);
    }
    static remaining(value, name, maxMs, minimum = 0) {
        SaveNumbers.finite(value, name, minimum, TIME.start(maxMs));
        if (!Number.isInteger(value)) throw new Error(`저장 데이터 오류: ${name}`);
    }
}
