// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Writes the bundled Gelasio faces with Georgia's vertical metrics (win 1878/449 of 2048,
// what the editor's @font-face overrides give it) into <dir>, for LibreOffice to render
// Georgia with: usage `node tests/render-parity/georgia-twin.mjs /usr/local/share/fonts`.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const [ASC, DESC] = [1878, 449];
const src = new URL('../../src/assets/fonts/', import.meta.url);
const out = process.argv[2];
if (!out) throw new Error('usage: georgia-twin.mjs <dir>');
for (const name of readdirSync(src).filter((f) => f.startsWith('Gelasio-'))) {
  const buf = readFileSync(new URL(name, src));
  const tables = {};
  for (let i = 0, n = buf.readUInt16BE(4); i < n; i++) {
    const at = 12 + 16 * i;
    tables[buf.toString('latin1', at, at + 4)] = buf.readUInt32BE(at + 8);
  }
  const hhea = tables.hhea, os2 = tables['OS/2'];
  buf.writeInt16BE(ASC, hhea + 4); buf.writeInt16BE(-DESC, hhea + 6); buf.writeInt16BE(0, hhea + 8);
  buf.writeInt16BE(ASC, os2 + 68); buf.writeInt16BE(-DESC, os2 + 70); buf.writeInt16BE(0, os2 + 72);
  buf.writeUInt16BE(ASC, os2 + 74); buf.writeUInt16BE(DESC, os2 + 76);
  writeFileSync(join(out, name), buf);
}
