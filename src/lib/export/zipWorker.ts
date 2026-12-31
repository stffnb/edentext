// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { pack, type Level } from './zipPart';

// Deflates the parts of a file being saved, so the window goes on answering.
self.onmessage = (e: MessageEvent<{ part: Uint8Array<ArrayBuffer>; level: Level }[]>) => {
  const packed = e.data.map(({ part, level }) => pack(part, level));
  self.postMessage(packed, { transfer: packed.map((p) => p.body.buffer as ArrayBuffer) });
};
