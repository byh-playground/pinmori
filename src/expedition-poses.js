import { getCampaignBoard } from '@game/sim';
import { collectWorldPoses, worldPoseTypes } from './world-pose-source.js';

const MAX_FRAME_BYTES = 2 * 1024 * 1024;
export { MAX_FRAME_BYTES as EXPEDITION_POSE_BYTES };

const HEADER_BYTES = 48;
const VERSION = 3;
const TYPE_FIELDS = worldPoseTypes.map((type) =>
    // Numeric segments denote array indices. Preserve the shape of the
    // source for both worker and main-thread PresentationRuntime captures.
    Object.keys(type.renderSchema).map((path) => path.split('.').map((k) => (/^\d+$/.test(k) ? Number(k) : k))),
);
const TEXT = new TextEncoder();
const DECODE = new TextDecoder();
// Encoding APIs do not accept shared-backed views in current Chromium.
// This private scratch copies only each text field, never the pose packet.
const UTF8 = new Uint8Array(0xffff);
const UNDEFINED = 0;
const NUMBER = 1;
const FALSE = 2;
const TRUE = 3;
const STRING = 4;
const OBJECT = 5;
const NULL = 6;

// This codec has no simulation restore path. Only fields declared by the shared
// renderer schema cross the frame lane. Lengths and counts are bounded by the slot.
class PoseBuffer {
    constructor(bytes) {
        this.bytes = bytes;
        this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        this.offset = HEADER_BYTES;
    }
    written(length) {
        if (this.offset + length > this.bytes.byteLength) throw new RangeError('Expedition pose slot exhausted');
        const offset = this.offset;
        this.offset += length;
        return offset;
    }
    writeText(text) {
        const sizeAt = this.written(2);
        const { read, written } = TEXT.encodeInto(text, UTF8);
        if (read !== text.length) throw new RangeError('Expedition pose text exhausted');
        this.view.setUint16(sizeAt, written, true);
        this.bytes.set(UTF8.subarray(0, written), this.written(written));
    }
    readText() {
        const length = this.view.getUint16(this.written(2), true);
        const start = this.written(length);
        const field = UTF8.subarray(0, length);
        field.set(this.bytes.subarray(start, start + length));
        return DECODE.decode(field);
    }
    writeValue(value) {
        const kind =
            value === undefined
                ? UNDEFINED
                : value === null
                  ? NULL
                  : typeof value === 'number'
                    ? NUMBER
                    : typeof value === 'string'
                      ? STRING
                      : value === false
                        ? FALSE
                        : value === true
                          ? TRUE
                          : OBJECT;
        this.view.setUint8(this.written(1), kind);
        if (kind === NUMBER) this.view.setFloat64(this.written(8), value, true);
        if (kind === STRING) this.writeText(value);
        if (kind === OBJECT) this.writeText(JSON.stringify(value));
    }
    readValue() {
        switch (this.view.getUint8(this.written(1))) {
            case UNDEFINED:
                return undefined;
            case NULL:
                return null;
            case NUMBER:
                return this.view.getFloat64(this.written(8), true);
            case FALSE:
                return false;
            case TRUE:
                return true;
            case STRING:
                return this.readText();
            case OBJECT:
                return JSON.parse(this.readText());
            default:
                throw new Error('Unknown expedition pose field');
        }
    }
    writeSource(source, fields) {
        for (const path of fields) {
            let value = source;
            for (const part of path) value = value?.[part];
            this.writeValue(value);
        }
    }
    readSource(fields) {
        const source = {};
        for (const path of fields) {
            const value = this.readValue();
            if (value === undefined) continue;
            let target = source;
            const leaf = path.length - 1;
            for (let i = 0; i < leaf; i++) target = target[path[i]] ??= typeof path[i + 1] === 'number' ? [] : {};
            target[path[leaf]] = value;
        }
        return source;
    }
}

// Fixed-width codec: immutable typed views are the renderer/Worker contract;
// the per-realm UTF-8 scratch above never escapes a synchronous call.
export class ExpeditionPoseCodec {
    static write(bytes, { state, revision, reset, sealedAt }) {
        const packet = new PoseBuffer(bytes);
        const { view } = packet;
        view.setUint16(0, VERSION, true);
        view.setUint8(2, reset ? 1 : 0);
        const board = getCampaignBoard(state);
        view.setUint8(3, board);
        view.setUint32(4, revision, true);
        view.setFloat64(8, state.tick, true);
        view.setFloat64(16, state.elapsedMs, true);
        view.setFloat64(24, sealedAt ?? NaN, true);
        view.setFloat64(40, state.revision, true);
        let count = 0;
        collectWorldPoses(
            state,
            reset,
            (point) => point.boardId == null || point.boardId === board,
            (source, type, prefix, id, interval) => {
                const index = worldPoseTypes.indexOf(type);
                const fields = TYPE_FIELDS[index];
                view.setUint8(packet.written(1), index);
                packet.writeText(id ?? (prefix ? prefix + source.id : 'village'));
                packet.writeSource(source, fields);
                let flags = 0;
                if (interval?.initialSource) flags |= 1;
                if (Number.isFinite(interval?.initialTimeMs)) flags |= 2;
                if (Number.isFinite(interval?.endTimeMs)) flags |= 4;
                view.setUint8(packet.written(1), flags);
                if (flags & 1) packet.writeSource(interval.initialSource, fields);
                if (flags & 2) view.setFloat64(packet.written(8), interval.initialTimeMs, true);
                if (flags & 4) view.setFloat64(packet.written(8), interval.endTimeMs, true);
                count += 1;
            },
        );
        view.setUint32(32, count, true);
        view.setUint32(36, packet.offset, true);
    }
    static read(bytes) {
        const packet = new PoseBuffer(bytes);
        const { view } = packet;
        if (view.getUint16(0, true) !== VERSION) throw new Error('Unsupported expedition pose layout');
        const entities = [];
        const count = view.getUint32(32, true);
        const end = view.getUint32(36, true);
        if (end < HEADER_BYTES || end > bytes.byteLength || count > (end - HEADER_BYTES) / 4)
            throw new Error('Invalid expedition pose bounds');
        packet.bytes = bytes.subarray(0, end);
        packet.view = new DataView(bytes.buffer, bytes.byteOffset, end);
        for (let i = 0; i < count; i++) {
            const index = view.getUint8(packet.written(1));
            const fields = TYPE_FIELDS[index];
            const type = worldPoseTypes[index];
            if (!type) throw new Error('Unknown expedition pose type');
            const id = packet.readText();
            const source = packet.readSource(fields);
            const flags = view.getUint8(packet.written(1));
            const initialSource = flags & 1 ? packet.readSource(fields) : undefined;
            const initialTimeMs = flags & 2 ? view.getFloat64(packet.written(8), true) : undefined;
            const endTimeMs = flags & 4 ? view.getFloat64(packet.written(8), true) : undefined;
            entities.push({
                id,
                generation: 0,
                type,
                source,
                initialSource,
                initialTimeMs,
                endTimeMs,
            });
        }
        if (packet.offset !== end) throw new Error('Invalid expedition pose range');
        return {
            board: view.getUint8(3),
            mode: view.getUint8(2) ? 'reset' : 'continuous',
            revision: view.getUint32(4, true),
            sequence: view.getFloat64(8, true),
            timeMs: view.getFloat64(16, true),
            sealedAt: view.getFloat64(24, true),
            sourceRevision: view.getFloat64(40, true),
            entities,
        };
    }
}
