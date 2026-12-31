// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { unzipSync as inflateAll, strToU8 } from 'fflate';
import { pack, type Level, type Packed } from './zipPart';

// fflate's unzipSync and zipSync for a chain of passes that each unpack an archive, change
// a part or two and pack it again: a part handed on unchanged is neither inflated,
// deflated nor summed a second time. The bytes written are those fflate's zipSync writes.
// Between two passes `passOn` packs nothing; `zip` makes the file, deflating in a worker.

export type ZipInput = Record<string, Uint8Array | [Uint8Array, { level?: Level }]>;

// A part as last packed, and an archive's parts as they went into it. Both hold only
// while the part or the archive itself is alive; no pass writes into a part in place.
const packedOf = new WeakMap<Uint8Array, Packed>();
const partsOf = new WeakMap<Uint8Array, Record<string, Uint8Array>>();

export function unzipSync(bytes: Uint8Array): Record<string, Uint8Array> {
  const parts = partsOf.get(bytes);
  return parts ? { ...parts } : inflateAll(bytes);
}

/** An archive for the next pass alone: only this module's unzipSync reads it. */
export function passOn(data: ZipInput): Uint8Array {
  const archive = new Uint8Array(0);
  partsOf.set(archive, Object.fromEntries(Object.entries(data).map(([path, v]) => [path, Array.isArray(v) ? v[0] : v])));
  return archive;
}

// Below this a worker takes longer to start than the parts to deflate.
const WORKER_BYTES = 200_000;

/** zipSync with the deflating off the main thread, and on it where no worker runs. */
export async function zip(data: ZipInput): Promise<Uint8Array> {
  const due = Object.values(data).flatMap((v) => {
    const [part, level] = Array.isArray(v) ? [v[0], v[1].level ?? 6] : [v, 6 as Level];
    return packedOf.has(part) ? [] : [{ part, level }];
  });
  if (typeof Worker !== 'undefined' && due.reduce((sum, d) => sum + (d.level ? d.part.length : 0), 0) > WORKER_BYTES) {
    const packed = await packInWorker(due).catch(() => []);
    packed.forEach((p, i) => packedOf.set(due[i].part, p));
  }
  return zipSync(data);
}

async function packInWorker(parts: { part: Uint8Array; level: Level }[]): Promise<Packed[]> {
  const worker = new Worker(new URL('./zipWorker.ts', import.meta.url), { type: 'module' });
  return new Promise<Packed[]>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<Packed[]>) => resolve(e.data);
    worker.onerror = worker.onmessageerror = () => reject(new Error('zip worker failed'));
    // Copies: a part may be a view into a larger buffer, and is still needed here.
    const jobs = parts.map(({ part, level }) => ({ part: part.slice(), level }));
    worker.postMessage(jobs, [...new Set(jobs.map((j) => j.part.buffer))]);
  }).finally(() => worker.terminate());
}

export function zipSync(data: ZipInput, opts: { level?: Level } = {}): Uint8Array {
  const parts: Record<string, Uint8Array> = {};
  const entries = Object.entries(data).map(([path, value]) => {
    const part = Array.isArray(value) ? value[0] : value;
    let packed = packedOf.get(part);
    const level = (Array.isArray(value) ? value[1].level : undefined) ?? opts.level ?? packed?.level ?? 6;
    if (!packed || packed.level !== level) {
      packed = pack(part, level, packed?.crc);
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

/** Lets the window answer between two steps of a long export; without one (Node) it goes straight on.
 *  No timer: a hidden page's wait a second. */
export const breathe = (): Promise<void> => new Promise((resolve) => {
  if (typeof Worker === 'undefined') return resolve();
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); resolve(); };
  port2.postMessage(0);
});
