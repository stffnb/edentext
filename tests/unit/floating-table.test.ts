// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Word's floating table (w:tblpPr) is a frame holding a table — LibreOffice's own model
// for it — so what follows the table keeps its place instead of starting below it.
import { describe, it, expect } from 'vitest';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { unzipSync, strFromU8 } from 'fflate';

type N = any;
// The frame's node view watches its size; jsdom has no observer.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;

const cell = (text: string): N => ({ type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: [180] },
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

const table: N = { type: 'table', content: [
  { type: 'tableRow', content: [cell('Report'), cell('2018')] },
  { type: 'tableRow', content: [cell('Company'), cell('Name')] },
] };

const doc: N = { type: 'doc', content: [
  { type: 'paragraph', content: [
    { type: 'textBox', attrs: { width: 372, wrap: 'left', wrapDist: 0.32, strokeColor: null, fillColor: null }, content: [table] },
    { type: 'text', text: 'beside the frame' },
  ] },
  { type: 'paragraph', content: [{ type: 'text', text: 'Body' }] },
] };

const find = (n: N, type: string): N => {
  if (n.type === type) return n;
  for (const c of n.content ?? []) { const hit = find(c, type); if (hit) return hit; }
  return null;
};
const paraText = (p: N): string => (p.content ?? []).filter((n: N) => n.type === 'text').map((n: N) => n.text).join('');
const cellTexts = (t: N): string[] => (t.content ?? []).flatMap((r: N) =>
  (r.content ?? []).map((c: N) => find(c, 'text')?.text ?? ''));

describe('a floating table', () => {
  it('round-trips through ODF as a frame holding the table', async () => {
    const bytes = await buildOdt(doc);
    const xml = strFromU8(unzipSync(bytes)['content.xml']);
    expect(xml).toMatch(/<draw:text-box[^>]*>\s*<table:table/);
    const back = importOdt(bytes).content as N;
    const box = find(back, 'textBox');
    expect(box.attrs).toMatchObject({ wrap: 'left' });
    expect(cellTexts(box.content[0])).toEqual(['Report', '2018', 'Company', 'Name']);
    expect(paraText(back.content[0])).toBe('beside the frame');
  });

  it('round-trips through DOCX as w:tblpPr', async () => {
    const bytes = await buildDocx(doc);
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']);
    expect(xml).toMatch(/<w:tblpPr[^>]*w:horzAnchor="margin"/);
    const back = importDocx(bytes).content as N;
    const box = find(back, 'textBox');
    expect(box.attrs).toMatchObject({ wrap: 'left' });
    expect(cellTexts(box.content[0])).toEqual(['Report', '2018', 'Company', 'Name']);
    // The table is out of the flow: the text it was anchored beside stays with it.
    expect(paraText(back.content[0])).toBe('beside the frame');
    // Only the table's own borders are drawn, not a frame's outline or fill.
    expect(box.attrs).toMatchObject({ strokeColor: null, fillColor: null });
  });

  it('keeps an in-line box holding a table in its line, as a box', async () => {
    const inline: N = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'before ' }, { type: 'textBox', attrs: { width: 280, height: 96 }, content: [table] }] }] };
    for (const [build, read] of [[buildDocx, importDocx], [buildOdt, importOdt]] as const) {
      const back = read(await build(inline)).content as N;
      const box = find(back, 'textBox');
      expect(box.attrs.wrap ?? 'inline').toBe('inline');
      expect(paraText(back.content[0])).toBe('before ');
      expect(cellTexts(find(box, 'table'))).toEqual(['Report', '2018', 'Company', 'Name']);
    }
  });

});

// Table Properties ▸ Text wrapping: Around puts the table into the frame, anchored at the
// block after it; None takes it back out where that block starts.
describe('text wrap around a table', () => {
  it('wraps and unwraps a body table, and the wrapped one saves as w:tblpPr', async () => {
    const { Editor } = await import('@tiptap/core');
    const { extensions } = await import('../../src/lib/editor/extensions');
    const editor = new Editor({ element: document.createElement('div'), extensions,
      content: '<table><tr><td><p>a</p></td><td><p>b</p></td></tr></table><p>after</p>' });
    editor.commands.setTextSelection(4);
    expect(editor.commands.setTableWrap(true)).toBe(true);
    const wrapped = editor.getJSON() as N;
    expect(wrapped.content[0].type).toBe('paragraph');
    const box = find(wrapped, 'textBox');
    expect(box.content.map((n: N) => n.type)).toEqual(['table']);
    expect(box.attrs).toMatchObject({ paddingCm: 0, strokeColor: null, fillColor: null });
    expect(paraText(wrapped.content[0])).toBe('after');
    // The caret stays in the table, so the dialog goes on showing it.
    expect(editor.commands.setTableWrap(true)).toBe(false);
    const xml = strFromU8(unzipSync(await buildDocx(wrapped))['word/document.xml']);
    expect(xml).toMatch(/<w:tblpPr/);
    expect(find(importDocx(await buildDocx(wrapped)).content as N, 'textBox')?.content?.[0]?.type).toBe('table');
    expect(editor.commands.setTableWrap(false)).toBe(true);
    const back = editor.getJSON() as N;
    expect(back.content.map((n: N) => n.type)).toEqual(['table', 'paragraph']);
    expect(find(back, 'textBox')).toBe(null);
    expect(paraText(back.content[1])).toBe('after');
    editor.destroy();
  });
});
