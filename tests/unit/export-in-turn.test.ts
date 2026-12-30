// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';

// A backup may be written while the user saves: neither file takes anything of the other.
it.each([['docx', buildDocx, 'word/document.xml'], ['odt', buildOdt, 'content.xml']] as const)('two %s files written at once are as if written one by one', async (_, build, part) => {
  const doc = (n: number, wrap: string) => ({ type: 'doc', content: [
    { type: 'heading', attrs: { level: n }, content: [{ type: 'text', text: `Title ${n}` }] },
    { type: 'columns', attrs: { count: n }, content: [{ type: 'paragraph', content: [
      { type: 'textBox', attrs: { width: 60 * n, height: 40, wrap, wrapOffset: n }, content: [{ type: 'paragraph', content: [{ type: 'text', text: `Box ${n}` }] }] },
      { type: 'noteRef', attrs: { id: `f${n}`, kind: 'footnote', text: '1' } }] }] },
    { type: 'noteSection', content: [{ type: 'note', attrs: { id: `f${n}`, kind: 'footnote', label: null, text: '1' }, content: [{ type: 'text', text: `Note ${n}` }] }] },
  ] });
  const xml = async (d: unknown) => strFromU8(unzipSync(await build(d as never))[part]);
  const docs = [doc(1, 'right'), doc(2, 'through'), doc(3, 'left')];
  const alone: string[] = [];
  for (const d of docs) alone.push(await xml(d));
  expect(await Promise.all(docs.map(xml))).toEqual(alone);
});
