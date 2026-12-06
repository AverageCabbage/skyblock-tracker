// Minimal NBT reader (big-endian, gzip). Returns plain JS values. Uses the browser's built-in DecompressionStream.
async function gunzip(bytes) {
    const ds = new DecompressionStream('gzip');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
}
function parseNbt(buf) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const td = new TextDecoder();
    let p = 0;
    const str = () => { const n = dv.getUint16(p); p += 2; const s = td.decode(buf.subarray(p, p + n)); p += n; return s; };
    function val(t) {
        switch (t) {
            case 1: return dv.getInt8(p++);
            case 2: { const v = dv.getInt16(p); p += 2; return v; }
            case 3: { const v = dv.getInt32(p); p += 4; return v; }
            case 4: { const v = Number(dv.getBigInt64(p)); p += 8; return v; }
            case 5: { const v = dv.getFloat32(p); p += 4; return v; }
            case 6: { const v = dv.getFloat64(p); p += 8; return v; }
            case 7: { const n = dv.getInt32(p); p += 4; const a = Array.from(buf.subarray(p, p + n)); p += n; return a; }
            case 8: return str();
            case 9: { const it = dv.getInt8(p++); const n = dv.getInt32(p); p += 4; const a = []; for (let i = 0; i < n; i++) a.push(val(it)); return a; }
            case 10: { const o = {}; for (;;) { const tt = dv.getInt8(p++); if (tt === 0) break; const k = str(); o[k] = val(tt); } return o; }
            case 11: { const n = dv.getInt32(p); p += 4; const a = []; for (let i = 0; i < n; i++) { a.push(dv.getInt32(p)); p += 4; } return a; }
            case 12: { const n = dv.getInt32(p); p += 4; const a = []; for (let i = 0; i < n; i++) { a.push(Number(dv.getBigInt64(p))); p += 8; } return a; }
            default: throw new Error('bad NBT tag ' + t);
        }
    }
    const t = dv.getInt8(p++); if (t !== 10) throw new Error('NBT root is not a compound'); str();
    return val(10);
}
// base64 inventory blob -> array of item objects (null for empty slots)
async function decodeInventory(blob) {
    if (!blob || !blob.data) return [];
    const bin = atob(blob.data); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const root = parseNbt(await gunzip(bytes));
    return (root.i || []).map((it) => (it && it.id !== undefined && Object.keys(it).length > 1 ? it : null));
}
// base64 gzipped NBT compound -> plain object (used for toolkit entries, which store the item's ExtraAttributes directly)
async function decodeRawNbt(b64) {
    if (!b64) return null;
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return parseNbt(await gunzip(bytes));
}
