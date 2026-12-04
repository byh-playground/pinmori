// Sleeping field units are immutable while in a chunk bucket. Wake-up removes
// the bucket, and a subsequent sleep creates a new one.
const encodedChunks = new WeakMap();

function serializeChunk(units) {
    const cached = encodedChunks.get(units);
    if (cached?.count === units.length) return cached.json;

    const layouts = [];
    const indexes = new Map();
    const rows = units.map(unit => {
        const entries = Object.entries(unit).filter(([, value]) => value !== undefined);
        const keys = entries.map(([key]) => key);
        const key = JSON.stringify(keys);
        let index = indexes.get(key);
        if (index === undefined) {
            index = layouts.length;
            layouts.push(keys);
            indexes.set(key, index);
        }
        return [index, ...entries.map(([, value]) => value)];
    });
    const json = JSON.stringify([layouts, rows]);
    encodedChunks.set(units, { count: units.length, json });
    return json;
}

export function serializeSleepingUnits(sleeping) {
    const chunks = Object.entries(sleeping).map(
        ([chunk, units]) => JSON.stringify(chunk) + ':' + serializeChunk(units),
    );
    return '{' + chunks.join(',') + '}';
}

export function decodeSleepingUnits(sleeping) {
    return Object.fromEntries(Object.entries(sleeping).map(([chunk, record]) => {
        if (!Array.isArray(record) || record.length !== 2 ||
            !Array.isArray(record[0]) || !Array.isArray(record[1]))
            throw new Error('대전 휴면 청크 형식이 잘못되었습니다.');
        const [layouts, rows] = record;
        if (layouts.some(keys => !Array.isArray(keys) ||
            keys.some(key => typeof key !== 'string') || new Set(keys).size !== keys.length))
            throw new Error('대전 휴면 병력 필드 형식이 잘못되었습니다.');
        const units = rows.map(row => {
            const keys = Array.isArray(row) && Number.isInteger(row[0]) ? layouts[row[0]] : undefined;
            if (!keys || row.length !== keys.length + 1)
                throw new Error('대전 휴면 병력 형식이 잘못되었습니다.');
            return Object.fromEntries(keys.map((key, index) => [key, row[index + 1]]));
        });
        return [chunk, units];
    }));
}
