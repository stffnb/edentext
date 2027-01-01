// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Drop caps (dropCap.ts): the attr through ODT and DOCX, both ways, and the editor's float.
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { formatLosses, unnamedLosses } from '../../src/lib/export/formatLosses';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';
import { open } from '../trackChangesCases';

type N = any;
const margins = { top: 2, bottom: 2, left: 2, right: 2 };
const para = (text: string, dropCap: N = null, extra: N = {}) => ({ type: 'paragraph', attrs: { dropCap, ...extra }, content: [{ type: 'text', text }] });
const sheet = builtinStyleSheet();
sheet.character['Initial'] = { name: 'Initial', parent: null, next: null, para: {}, text: { color: '#C9211E' } } as never;
const doc: N = { type: 'doc', content: [
  para('Once upon a time there was a drop cap.', { lines: 3, length: 1, distance: 0.2, style: null }),
  para('Whole word sunk over two lines.', { lines: 2, length: 0, distance: 0, style: 'Initial' }),
  { type: 'bulletList', content: [{ type: 'listItem', content: [para('Item with a cap.', { lines: 2, length: 2, distance: 0, style: null })] }] },
  { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [para('Cell with a cap.', { lines: 4, length: 1, distance: 0.1, style: null })] }] }] },
  // one letter of several code points: a skin-toned emoji, a letter with its combining accent
  para('👍🏽 thumbs up over two lines.', { lines: 2, length: 1, distance: 0, style: null }),
  para('e\u0301tude, accented apart.', { lines: 2, length: 2, distance: 0, style: null }),
  para('No cap here.'),
] };
const caps = (blocks: N[]): unknown[] => {
  const out: unknown[] = [];
  const walk = (n: N) => {
    if (n.type === 'paragraph' || n.type === 'heading') out.push([n.attrs?.dropCap ?? null, n.content?.map((c: N) => c.text ?? '').join('')]);
    else n.content?.forEach(walk);
  };
  blocks.forEach(walk);
  return out;
};
const want = caps(doc.content);

describe('drop caps', () => {
  it('round-trip through ODT as style:drop-cap', async () => {
    const bytes = await buildOdt(doc, margins, 'portrait', undefined, null, 'A4', sheet);
    const content = strFromU8(unzipSync(bytes)['content.xml']);
    expect(content).toMatch(/<style:drop-cap style:lines="3" style:length="1" style:distance="0.2cm"\/>/);
    expect(content).toMatch(/<style:drop-cap style:lines="2" style:length="word" style:style-name="Initial"\/>/);
    const back = importOdt(bytes);
    expect(caps(back.content.content)).toEqual(want);
    expect(back.styles.character['Initial']).toBeTruthy();
  });

  it('round-trip through DOCX as a framed paragraph of its own', async () => {
    const bytes = await buildDocx(doc, margins, 'portrait', undefined, null, 'A4', sheet);
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']);
    expect(xml.match(/<w:framePr [^>]*w:dropCap="drop"/g)?.length).toBe(6);
    const back = importDocx(bytes);
    expect(caps(back.content.content)).toEqual(want);
    expect(back.styles!.character['Initial']).toBeTruthy();
  });

  it('names a cap DOCX drops: one in a text box, not one in the text or a table', async () => {
    const empty = { type: 'doc', content: [para('Text')] };
    const boxed = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 200, height: 100 }, content: [doc.content[0]] }] }] };
    for (const [source, lost] of [[doc, false], [boxed, true]] as const) {
      expect(JSON.stringify(importDocx(await buildDocx(source)).content).includes('"lines":')).toBe(!lost);
      expect(formatLosses(source, 'docx')).toEqual(lost ? ['boxDropCaps'] : []);
      // The same in a header, whose file part is another one.
      const back = JSON.stringify(importDocx(await buildDocx(empty, margins, 'portrait', { header: source } as N)));
      expect(back).toContain('ord');
      expect(back.includes('"lines":')).toBe(!lost);
      expect(formatLosses(empty, 'docx', undefined, [source])).toEqual(lost ? ['boxDropCaps'] : []);
      expect(JSON.stringify(importOdt(await buildOdt(empty, margins, 'portrait', { header: source } as N))).includes('"lines":')).toBe(true);
    }
  });

  it('is named by the save that first drops it, once for each kind of file', () => {
    const boxed = (n: N): N => ({ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 200, height: 100 }, content: [n] }] });
    const wrapped = boxed({ type: 'paragraph', content: [{ type: 'image', attrs: { wrap: 'left' } }] });
    const named = new Set<string>();
    const save = (format: string, ...content: N[]) => unnamedLosses(formatLosses({ type: 'doc', content }, format), format, named);
    expect(save('docx', wrapped)).toEqual(['boxWrap']);
    expect(save('docx', wrapped)).toEqual([]);
    expect(save('docx', wrapped, boxed(doc.content[0]))).toEqual(['boxDropCaps']);
    for (const format of ['docx', 'dotx', 'odt']) expect(save(format, wrapped, boxed(doc.content[0]))).toEqual([]);
    expect(save('rtf', wrapped)).toEqual(['boxWrap']);
    expect(save('rtf', wrapped)).toEqual([]);
  });

  it('floats the cap letters in the editor', () => {
    const e = open({ type: 'doc', content: [para('Word cap', { lines: 3, length: 0, distance: 0, style: null })] });
    const cap = e.view.dom.querySelector('.drop-cap');
    expect(cap?.textContent).toBe('Word');
    e.commands.setTextSelection(3);
    e.commands.setDropCap({ length: 2 });
    expect(e.view.dom.querySelector('.drop-cap')?.textContent).toBe('Wo');
    // The block Enter opens has none of its own.
    e.commands.setTextSelection(9);
    e.commands.splitBlock();
    expect(e.getJSON().content!.map((b) => b.attrs?.dropCap?.lines ?? null)).toEqual([3, null]);
    e.commands.setTextSelection(3);
    e.commands.setDropCap(null);
    expect(e.view.dom.querySelector('.drop-cap')).toBeNull();
    e.commands.setContent({ type: 'doc', content: [para('👍🏽 up', { lines: 2, length: 1, distance: 0, style: null })] });
    expect(e.view.dom.querySelector('.drop-cap')?.textContent).toBe('👍🏽');
    e.destroy();
  });
});
