/**
 * Clean-room TypeScript parser for WA `.dir` archive files (`DIR\x1A`).
 * Reads the 1024-bucket hash directory and returns lowercase entry names mapped
 * to slices of the source buffer.
 */
export function parseWaDir(bytes: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  if (bytes.length < 12) return out;
  if (
    bytes[0] !== 0x44 || // D
    bytes[1] !== 0x49 || // I
    bytes[2] !== 0x52 || // R
    bytes[3] !== 0x1a
  ) {
    throw new Error('Not a valid WA .dir archive (missing DIR\\x1A header).');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dirOffset = view.getUint32(8, true);
  if (dirOffset + 4 + 1024 * 4 > bytes.length) {
    throw new Error('Corrupt WA .dir archive (directory offset out of bounds).');
  }

  const decoder = new TextDecoder('latin1');
  for (let bucket = 0; bucket < 1024; bucket += 1) {
    let relOffset = view.getUint32(dirOffset + 4 + bucket * 4, true);
    let guard = 0;
    while (relOffset !== 0 && guard < 16384) {
      guard += 1;
      const entryPos = dirOffset + relOffset;
      if (entryPos + 13 > bytes.length) break;

      const nextRel = view.getUint32(entryPos, true);
      const dataOffset = view.getUint32(entryPos + 4, true);
      const size = view.getUint32(entryPos + 8, true);

      let nameEnd = entryPos + 12;
      while (nameEnd < bytes.length && bytes[nameEnd] !== 0) {
        nameEnd += 1;
      }
      const name = decoder.decode(bytes.subarray(entryPos + 12, nameEnd)).toLowerCase();
      if (name && dataOffset + size <= bytes.length) {
        out.set(name, bytes.subarray(dataOffset, dataOffset + size));
      }
      relOffset = nextRel;
    }
  }

  return out;
}
