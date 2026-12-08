import { SNAPSHOT_MARKER, SNAPSHOT_LIMIT, SNAPSHOT_RAW_LIMIT } from './multiplayer-protocol.js';
const encoder=new TextEncoder(),decoder=new TextDecoder();
async function collect(stream,limit) {
    const reader=stream.getReader(),chunks=[];let size=0;
    try{
        while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;
            if(size>limit)throw new Error('Region checkpoint exceeds transfer limit');chunks.push(value);}
    }catch(error){await reader.cancel(error);throw error;}finally{reader.releaseLock();}
    const result=new Uint8Array(size);let offset=0;
    for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}
    return result;
}
export async function encodeRegionCheckpoint(snapshot,transitionId,sourceEpoch) {
    const raw=encoder.encode(typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot));
    if(raw.length>SNAPSHOT_RAW_LIMIT)throw new Error('Region checkpoint too large');
    const packed=await collect(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip')),SNAPSHOT_LIMIT-9);
    const frame=new Uint8Array(packed.length+9);frame[0]=SNAPSHOT_MARKER;
    const header=new DataView(frame.buffer);header.setUint32(1,transitionId);header.setUint32(5,sourceEpoch);
    frame.set(packed,9);return frame;
}
export async function decodeRegionCheckpoint(frame) {
    if(frame.length<9||frame[0]!==SNAPSHOT_MARKER||frame.length>SNAPSHOT_LIMIT)throw new Error('Invalid region checkpoint');
    const header=new DataView(frame.buffer,frame.byteOffset,frame.byteLength);
    const raw=await collect(new Blob([frame.subarray(9)]).stream().pipeThrough(new DecompressionStream('gzip')),SNAPSHOT_RAW_LIMIT);
    return {transitionId:header.getUint32(1),sourceEpoch:header.getUint32(5),snapshot:JSON.parse(decoder.decode(raw))};
}
