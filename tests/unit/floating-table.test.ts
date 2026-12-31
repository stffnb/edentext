// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Word's floating table (w:tblpPr) is a frame holding a table — LibreOffice's own model
// for it — so what follows the table keeps its place instead of starting below it.
import { describe, it, expect } from 'vitest';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { unzipSync, strFromU8 } from 'fflate';
import { shareAbove } from '../../src/lib/utils/frameAlign';
import { docxOf } from '../docxFixture';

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

  // No height is "as tall as the content": a stated minimum pushed the text below down.
  it('gains no height through ODF, and a box keeps the minimum it states', async () => {
    const heightOver = async (height: number | null) => {
      const box = { ...find(doc, 'textBox') };
      const own: N = { type: 'doc', content: [{ type: 'paragraph', content: [{ ...box, attrs: { ...box.attrs, height } }] }] };
      const { height: h, fixedHeight } = find(importOdt(await buildOdt(own)).content, 'textBox').attrs;
      return [h ?? null, !!fixedHeight];
    };
    expect(await heightOver(null)).toEqual([null, false]);
    expect(await heightOver(40)).toEqual([40, false]);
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
    // In the second cell, where the caret stays through both.
    const caretIn = () => editor.state.selection.$from.parent.textContent;
    editor.commands.setTextSelection(9);
    expect(caretIn()).toBe('b');
    expect(editor.commands.setTableWrap(true)).toBe(true);
    expect(caretIn()).toBe('b');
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
    // Over the whole line no text stands beside it, so it reopens in the flow and still floats for Word.
    const reopened = importDocx(await buildDocx(wrapped)).content as N;
    expect(reopened.content[0].type).toBe('table');
    expect(strFromU8(unzipSync(await buildDocx(reopened))['word/document.xml'])).toMatch(/<w:tblpPr/);
    expect(editor.commands.setTableWrap(false)).toBe(true);
    expect(caretIn()).toBe('b');
    const back = editor.getJSON() as N;
    expect(back.content.map((n: N) => n.type)).toEqual(['table', 'paragraph']);
    expect(find(back, 'textBox')).toBe(null);
    expect(paraText(back.content[1])).toBe('after');
    editor.destroy();
  });
});

// A4 with margins of 3 cm left and 2 cm right, the table 5 cm wide: 16 cm of text, 11 to spare.
describe("a floating table's place across the page", () => {
  const TWIP = 1440 / 2.54;
  const PPR = (attrs: string) => `<w:tblpPr w:leftFromText="141" w:rightFromText="141" w:vertAnchor="text" ${attrs} w:tblpY="1"/>`;
  const file = (place: string, { width = '<w:tblW w:w="2835" w:type="dxa"/>', ppr = '', cols = '', cell = false } = {}) => {
    const tc = '<w:tc><w:tcPr><w:tcW w:w="2835" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc>';
    const tbl = `<w:tbl><w:tblPr>${PPR(place)}${width}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="2835"/></w:tblGrid><w:tr>${tc}</w:tr></w:tbl>`;
    const p = `<w:p><w:pPr>${ppr}</w:pPr><w:r><w:t>beside</w:t></w:r></w:p>`;
    const outer = `<w:tbl><w:tblPr><w:tblW w:w="9071" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="9071"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="9071" w:type="dxa"/></w:tcPr>${tbl}${p}</w:tc></w:tr></w:tbl>${p}`;
    return docxOf(`${cell ? outer : tbl + p}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1134" w:bottom="1984" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/>${cols}</w:sectPr>`);
  };
  const xmlOf = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['word/document.xml']);
  const attrsOf = (xml: string) => Object.fromEntries([...(/<w:tblpPr([^>]*)\/>/.exec(xml)?.[1] ?? '').matchAll(/w:(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const boxOf = (bytes: Uint8Array) => find(importDocx(bytes).content as N, 'textBox');

  // The place, the wrap side and the x from the text's left edge (null: flush with that side).
  it.each<[string, string, number | null, Parameters<typeof file>[1]?]>([
    ['w:horzAnchor="text" w:tblpXSpec="left"', 'left', null],
    ['w:horzAnchor="margin" w:tblpXSpec="inside"', 'left', null],
    ['w:horzAnchor="text" w:tblpXSpec="center"', 'left', 5.5],
    ['w:horzAnchor="margin" w:tblpX="1134" w:tblpXSpec="right"', 'right', null],
    ['w:tblpXSpec="outside"', 'right', null],
    ['w:horzAnchor="text" w:tblpX="2270"', 'left', 4],
    ['w:horzAnchor="margin" w:tblpX="2270"', 'left', 4],
    ['w:horzAnchor="page" w:tblpX="2268"', 'left', 1],
    ['w:horzAnchor="page" w:tblpXSpec="left"', 'left', -3],
    ['w:horzAnchor="page" w:tblpXSpec="center"', 'left', 5],
    ['w:horzAnchor="page" w:tblpXSpec="outside"', 'right', 13],
    ['w:horzAnchor="margin" w:tblpXSpec="center"', 'left', 4, { width: '<w:tblW w:w="2500" w:type="pct"/>' }],
    ['w:horzAnchor="text" w:tblpXSpec="left"', 'left', 0, { ppr: '<w:ind w:left="567" w:right="567"/>' }],
    ['w:horzAnchor="text" w:tblpXSpec="right"', 'right', 11, { ppr: '<w:ind w:left="567" w:right="567"/>' }],
    ['w:horzAnchor="text" w:tblpXSpec="center"', 'left', 2.69, { width: '<w:tblW w:w="1134" w:type="dxa"/>', cols: '<w:cols w:num="2" w:space="708"/>' }],
  ])('%s: %s at %s, and saves as it was read', async (place, wrap, x, opts) => {
    const bytes = file(place, opts), box = boxOf(bytes);
    expect(box.attrs.wrap).toBe(wrap);
    if (x == null) expect(box.attrs.wrapOffset ?? null).toBe(null);
    else expect(Math.abs(box.attrs.wrapOffset - x)).toBeLessThan(0.02);
    const first = await buildDocx(importDocx(bytes).content as N), second = await buildDocx(importDocx(first).content as N);
    for (const saved of [first, second]) expect(attrsOf(xmlOf(saved))).toEqual(attrsOf(PPR(place)));
    // A moved one saves its new place and no old name; a new gap leaves the place as it was.
    const moved = importDocx(bytes).content as N, at = find(moved, 'textBox').attrs;
    Object.assign(at, { wrap: 'left', wrapOffset: 2 });
    const now = attrsOf(xmlOf(await buildDocx(moved)));
    expect(now).toMatchObject({ horzAnchor: 'margin', tblpX: String(Math.round(2 * TWIP)) });
    expect(now.tblpXSpec).toBeUndefined();
    const spaced = importDocx(bytes).content as N;
    find(spaced, 'textBox').attrs.wrapDist = 1;
    expect(attrsOf(xmlOf(await buildDocx(spaced)))).toEqual({ ...attrsOf(PPR(place)), leftFromText: '567', rightFromText: '567', topFromText: '0', bottomFromText: '0' });
  });

  // Down the page: the reference on the frame, its y (cm), and what a moved one names.
  it.each<[string, string | null, number | null, string, number?]>([
    ['w:vertAnchor="page" w:tblpY="5670"', 'wrapFromPage', 10, 'page'],
    ['w:vertAnchor="margin" w:tblpY="5670"', 'wrapFromBody', 10, 'margin'],
    ['w:vertAnchor="margin"', 'wrapFromBody', 0, 'margin'],
    ['w:tblpY="5670"', 'wrapFromBody', 10, 'margin'],
    ['w:vertAnchor="text" w:tblpY="5670"', null, 10, 'text'],
    ['w:vertAnchor="page" w:tblpYSpec="bottom"', 'wrapFromPage', null, 'page', 1],
    ['w:vertAnchor="margin" w:tblpYSpec="center"', 'wrapFromBody', null, 'margin', 0.5],
  ])('%s: counts from %s at %s, over two saves in both formats', async (place, ref, y, anchor, share) => {
    const own = `<w:tblpPr w:leftFromText="141" w:rightFromText="141" w:horzAnchor="margin" w:tblpX="567" ${place}/>`;
    const bytes = docxOf(xmlOf(file('')).replace(/^.*?<w:body>|<\/w:body>.*$/gs, '').replace(/<w:tblpPr[^>]*\/>/, own));
    const docx = async (d: N) => importDocx(await buildDocx(d)).content as N, odt = async (d: N) => importOdt(await buildOdt(d)).content as N;
    const read = importDocx(bytes).content as N;
    for (const d of [read, await docx(read), await docx(await docx(read)), await odt(read), await odt(await odt(read)), await docx(await odt(read))]) {
      const a = find(d, 'textBox').attrs;
      expect([['wrapFromPage', 'wrapFromBody'].filter((k) => a[k]).join(), a.wrapOffsetY ?? null]).toEqual([ref ?? '', y]);
      expect(shareAbove(a)).toBe(share ?? null);
    }
    expect(attrsOf(xmlOf(await buildDocx(await docx(read))))).toEqual(attrsOf(own));
    find(read, 'textBox').attrs.wrapOffsetY = 12;
    const now = attrsOf(xmlOf(await buildDocx(read)));
    expect(now).toMatchObject({ vertAnchor: anchor, tblpY: String(Math.round(12 * TWIP)) });
    expect(now.tblpYSpec).toBeUndefined();
  });

  it('stands at its side of the cell it is in, over two saves', async () => {
    for (const [place, align, left] of [['w:tblpXSpec="right"', 'right', 11], ['w:tblpXSpec="center"', 'center', 5.5], ['w:tblpX="567"', null, 1], ['w:tblpX="567" w:tblpXSpec="left"', null, 0]] as const) {
      let bytes = file(`w:horzAnchor="text" ${place}`, { cell: true });
      for (let i = 0; i < 3; i++) {
        const nested = find(find(importDocx(bytes).content as N, 'tableCell').content[0], 'table');
        expect(nested.attrs.align ?? null).toBe(align);
        expect(Math.abs((nested.attrs.marginLeft ?? 0) - left)).toBeLessThan(0.45);
        bytes = await buildDocx(importDocx(bytes).content as N) as typeof bytes;
      }
    }
  });

  it('written by the editor reopens at the same place, beside an indent too', async () => {
    for (const at of [{ wrap: 'right' }, { wrap: 'left' }, { wrap: 'left', wrapOffset: 3 }, { wrap: 'right', wrapOffset: 6 }]) {
      for (const attrs of [{}, { indent: 1, indentRight: 2 }]) {
        const own: N = { type: 'doc', content: [{ type: 'paragraph', attrs, content: [
          { type: 'textBox', attrs: { width: 372, ...at }, content: [table] }, { type: 'text', text: 'beside' }] }] };
        const back = boxOf(await buildDocx(own));
        expect([back.attrs.wrap, back.attrs.wrapOffset ?? null]).toEqual([at.wrap, 'wrapOffset' in at ? at.wrapOffset : null]);
      }
    }
  });

  // One that leaves no text beside it is a table of the flow, which goes on over the pages in Word.
  it('one over the whole line lies in the flow and saves as it was read', async () => {
    const long = (n: number, place: string, w: number) => docxOf(`<w:p><w:r><w:t>Above</w:t></w:r></w:p><w:tbl><w:tblPr><w:tblpPr w:leftFromText="180" w:rightFromText="180" ${place}/><w:tblW w:w="${w}" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="${w}"/></w:tblGrid>`
      + `<w:tr><w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>r</w:t></w:r></w:p></w:tc></w:tr>`.repeat(n) + '</w:tbl><w:p><w:r><w:t>Below</w:t></w:r></w:p>');
    const at = 'w:vertAnchor="text" w:tblpX="-72" w:tblpY="1"';
    const kinds = (bytes: Uint8Array) => (importDocx(bytes).content as N).content.map((b: N) => (find(b, 'textBox') ? 'frame' : b.type));
    expect(kinds(long(3, at, 9000))).toEqual(['paragraph', 'table', 'paragraph']);
    const wide = long(12, at, 9000);
    expect(kinds(wide)).toEqual(['paragraph', 'table', 'paragraph']);
    const saved = await buildDocx(importDocx(wide).content as N);
    expect(strFromU8(unzipSync(saved)['word/document.xml'])).toMatch(/<w:tblpPr(?=[^>]*w:vertAnchor="text")(?=[^>]*w:tblpX="-72")(?=[^>]*w:tblpY="1")/);
    expect(kinds(saved)).toEqual(['paragraph', 'table', 'paragraph']);
    for (const [n, place, w] of [[12, at, 5000], [12, 'w:vertAnchor="page" w:tblpY="1"', 9000], [12, 'w:vertAnchor="text" w:tblpY="600"', 9000]] as const) {
      expect(kinds(long(n, place, w))).toContain('frame');
    }
  });

  it('one in the flow starts its text at the text’s edge below mode 15, as a table there does', () => {
    const left = (pr: string, mode: number) => find(importDocx(docxOf(`<w:tbl><w:tblPr><w:tblStyle w:val="T"/>${pr}<w:tblW w:w="9000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="9000"/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl><w:p/>`, {
      styles: '<w:style w:type="table" w:default="1" w:styleId="T"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:left w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>',
      settings: `<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="${mode}"/></w:compat>` })).content as N, 'table').attrs?.marginLeft ?? 0;
    for (const mode of [14, 15]) expect(left('<w:tblpPr w:vertAnchor="text" w:tblpY="1"/>', mode)).toBe(left('', mode));
    expect(left('', 14)).toBeCloseTo(-0.19, 2);
  });

  it('keeps its name on a save from the running editor, which notes the line it stands at', async () => {
    const { Editor } = await import('@tiptap/core');
    const { extensions } = await import('../../src/lib/editor/extensions');
    const { withFloatOffsets } = await import('../../src/lib/editor/extensions/image');
    const place = 'w:horzAnchor="page" w:tblpXSpec="right"';
    const editor = new Editor({ element: document.createElement('div'), extensions, content: importDocx(file(place)).content as never });
    let at = 0;
    editor.state.doc.descendants((n, pos) => { if (n.type.name === 'textBox') at = pos; });
    // Without an offset, as one placed in the editor.
    editor.view.dispatch(editor.state.tr.setNodeAttribute(at, 'wrapOffsetY', null));
    (editor.view.nodeDOM(at) as HTMLElement).getBoundingClientRect = () => ({ top: 40 }) as DOMRect;
    const live = withFloatOffsets(editor.view, editor.getJSON() as N);
    expect(find(live, 'textBox').attrs.wrapOffsetY).toBeGreaterThan(1);
    expect(attrsOf(xmlOf(await buildDocx(live)))).toEqual(attrsOf(PPR(place)));
    editor.destroy();
  });
});
