// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { deflateSync } from 'fflate';

export type Level = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type Packed = { level: Level; body: Uint8Array; crc: number };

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

/** A part as a zip file holds it; level 0 stores it. */
export const pack = (part: Uint8Array, level: Level, crc = crc32(part)): Packed =>
  ({ level, body: level ? deflateSync(part, { level }) : part, crc });
