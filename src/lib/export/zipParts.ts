// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { unzipSync as inflateAll, deflateSync, strToU8 } from 'fflate';

// fflate's unzipSync and zipSync for a chain of passes that each unpack an archive, change
// a part or two and pack it again: a part handed on unchanged is neither inflated,
// deflated nor summed a second time. The bytes written are those fflate's zipSync writes.

type Level = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
type Packed = { level: Level; body: Uint8Array; crc: number };
export type ZipInput = Record<string, Uint8Array | [Uint8Array, { level?: Level }]>;

// A part as last packed, and an archive's parts as they went into it. Both hold only
// while the part or the archive itself is alive; no pass writes into a part in place.
const packedOf = new WeakMap<Uint8Array, Packed>();
const partsOf = new WeakMap<Uint8Array, Record<string, Uint8Array>>();

const CRC_TABLE = Int32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? -306674912 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(data: Uint8Array): number {
  let c = -1;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c & 255) ^ data[i]] ^ (c >>> 8);
  return ~c >>> 0;
}

export function unzipSync(bytes: Uint8Array): Record<string, Uint8Array> {
  const parts = partsOf.get(bytes);
  return parts ? { ...parts } : inflateAll(bytes);
}

export function zipSync(data: ZipInput, opts: { level?: Level } = {}): Uint8Array {
  const parts: Record<string, Uint8Array> = {};
  const entries = Object.entries(data).map(([path, value]) => {
    const [part, level] = Array.isArray(value) ? [value[0], value[1].level ?? opts.level ?? 6] : [value, opts.level ?? 6];
    let packed = packedOf.get(part);
    if (!packed || packed.level !== level) {
      packed = { level, body: level ? deflateSync(part, { level }) : part, crc: packed?.crc ?? crc32(part) };
      packedOf.set(part, packed);
    }
    parts[path] = part;
    const name = strToU8(path);
    return { part, packed, name, utf8: name.length !== path.length };
  });
  const bodies = entries.reduce((sum, e) => sum + 30 + e.name.length + e.packed.body.length, 0);
  const out = new Uint8Array(bodies + entries.reduce((sum, e) => sum + 46 + e.name.length, 0) + 22);
  const view = new DataView(out.buffer);
  const now = new Date();
  const stamp = ((now.getFullYear() - 1980) << 25) | ((now.getMonth() + 1) << 21) | (now.getDate() << 16)
    | (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  // The fields a local header and a central record share, from the version needed on.
  const common = (at: number, e: (typeof entries)[number]) => {
    view.setUint16(at, 20, true);
    view.setUint16(at + 2, e.utf8 ? 0x800 : 0, true);
    view.setUint16(at + 4, e.packed.level ? 8 : 0, true);
    view.setUint32(at + 6, stamp, true);
    view.setUint32(at + 10, e.packed.crc, true);
    view.setUint32(at + 14, e.packed.body.length, true);
    view.setUint32(at + 18, e.part.length, true);
    view.setUint16(at + 22, e.name.length, true);
  };
  let local = 0, central = bodies;
  for (const e of entries) {
    view.setUint32(central, 0x02014b50, true);
    view.setUint16(central + 4, 20, true);
    common(central + 6, e);
    view.setUint32(central + 42, local, true);
    out.set(e.name, central + 46);
    central += 46 + e.name.length;
    view.setUint32(local, 0x04034b50, true);
    common(local + 4, e);
    out.set(e.name, local + 30);
    out.set(e.packed.body, local + 30 + e.name.length);
    local += 30 + e.name.length + e.packed.body.length;
  }
  view.setUint32(central, 0x06054b50, true);
  view.setUint16(central + 8, entries.length, true);
  view.setUint16(central + 10, entries.length, true);
  view.setUint32(central + 12, central - bodies, true);
  view.setUint32(central + 16, bodies, true);
  partsOf.set(out, parts);
  return out;
}
