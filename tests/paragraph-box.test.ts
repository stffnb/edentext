// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { buildOdt } from '../src/lib/export/odt';
import { importOdt } from '../src/lib/import/odt';
import { buildDocx } from '../src/lib/export/docx';
import { importDocx } from '../src/lib/import/docx';
import { DEFAULT_MARGINS } from '../src/lib/storage/pageMargins';
import { hfIsEmpty } from '../src/lib/storage/headerFooter';
import { Editor, getSchema } from '@tiptap/core';
import { strFromU8, unzipSync } from 'fflate';
import { importRtf } from '../src/lib/import/rtf';
import { extensions } from '../src/lib/editor/extensions';
import { setStyleSheet } from '../src/lib/styles/sheet.svelte';
import { rtfDocument } from '../src/lib/export/rtf';
import { docxOf } from './docxFixture';
import { builtinStyleSheet, styleCss } from '../src/lib/styles/styleSheet';
import { linesBetween } from '../src/lib/editor/extensions/paragraphBox';
import { SHEET_CHANGED } from '../src/lib/editor/extensions/listMarker';
import { setRecordChanges } from '../src/lib/storage/trackChanges.svelte';

const extensionsSchema = getSchema(extensions);
const RTF_PAGE = { widthCm: 21, heightCm: 29.7, margins: DEFAULT_MARGINS };

type N = { type: string; attrs?: any; content?: N[] };

const bandedBody: N = {
  type: 'doc',
  content: [
    { type: 'paragraph', attrs: { backgroundColor: '#CCFFFF', borderTop: '2pt solid #FF0000', borderRight: '1pt solid #00B050', borderBottom: '4pt solid #0066CC', borderLeft: '1pt solid #00B050', borderPadding: 4 }, content: [{ type: 'text', text: 'banded body' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'plain' }] },
  ],
};
const bandedHeader: N = {
  type: 'doc',
  content: [
    { type: 'paragraph', attrs: { backgroundColor: '#CCFFFF', borderBottom: '3pt solid #0066CC', borderPadding: 3, textAlign: 'right' }, content: [{ type: 'text', text: 'Letterhead' }] },
  ],
};

function firstBanded(doc: N): N | undefined {
  return doc.content?.find((n) => n.type === 'paragraph' && !!n.content?.length);
}

describe('paragraph background + borders round trip', () => {
  it('ODF round-trips body shading + all four borders and a header rule', async () => {
    const odt = await buildOdt(bandedBody as any, DEFAULT_MARGINS, 'portrait', {
      header: bandedHeader as any, footer: null, pageCount: 1,
    } as any);
    const back: any = importOdt(odt);

    const bp = firstBanded(back.content)!;
    expect(bp.attrs.backgroundColor?.toUpperCase()).toBe('#CCFFFF');
    expect(bp.attrs.borderTop).toMatch(/2pt solid #FF0000/i);
    expect(bp.attrs.borderRight).toMatch(/1pt solid #00B050/i);
    expect(bp.attrs.borderBottom).toMatch(/4pt solid #0066CC/i);
    expect(bp.attrs.borderLeft).toMatch(/1pt solid #00B050/i);
    expect(bp.attrs.borderPadding).toBe(4);

    const hp = back.header.content[0];
    expect(hp.attrs.backgroundColor?.toUpperCase()).toBe('#CCFFFF');
    expect(hp.attrs.borderBottom).toMatch(/3pt solid #0066CC/i);
    expect(hp.attrs.borderPadding).toBe(3);
    expect(hp.attrs.textAlign).toBe('right');
  });

  it('DOCX round-trips body shading + borders (w:shd/w:pBdr) and a header rule', async () => {
    const bytes = await buildDocx(bandedBody as any, DEFAULT_MARGINS, 'portrait', {
      header: bandedHeader as any, footer: null, pageCount: 1,
    } as any);
    const back: any = importDocx(bytes);

    const bp = firstBanded(back.content)!;
    expect(bp.attrs.backgroundColor?.toUpperCase()).toBe('#CCFFFF');
    expect(bp.attrs.borderTop).toMatch(/2pt solid #FF0000/i);
    expect(bp.attrs.borderBottom).toMatch(/4pt solid #0066CC/i);
    expect(bp.attrs.borderLeft).toMatch(/1pt solid #00B050/i);
    expect(bp.attrs.borderPadding).toBe(4);

    const hp = back.header.content[0];
    expect(hp.attrs.backgroundColor?.toUpperCase()).toBe('#CCFFFF');
    expect(hp.attrs.borderBottom).toMatch(/3pt solid #0066CC/i);
    expect(hp.attrs.borderPadding).toBe(3);
  });

  it('treats a rule-only header/footer paragraph as non-empty (so it renders/exports)', () => {
    const ruleOnly: N = { type: 'doc', content: [{ type: 'paragraph', attrs: { borderTop: '4pt solid #0066CC' } }] };
    expect(hfIsEmpty(ruleOnly as any)).toBe(false);
    expect(hfIsEmpty({ type: 'doc', content: [{ type: 'paragraph' }] } as any)).toBe(true);
  });

  it('round-trips an empty bottom-rule paragraph (the --- autocorrect output)', async () => {
    const doc: N = { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'above' }] },
      { type: 'paragraph', attrs: { borderBottom: '0.5pt solid #000000' } },
      { type: 'paragraph', content: [{ type: 'text', text: 'below' }] },
    ]};
    const findRule = (d: any) => d.content.find((n: any) => n.type === 'paragraph' && !n.content?.length && n.attrs?.borderBottom);
    const odtBack: any = importOdt(await buildOdt(doc as any, DEFAULT_MARGINS, 'portrait'));
    const docxBack: any = importDocx(await buildDocx(doc as any, DEFAULT_MARGINS, 'portrait'));
    for (const back of [odtBack.content, docxBack.content]) {
      const rule = findRule(back);
      expect(rule, 'empty bottom-rule paragraph survives').toBeTruthy();
      expect(rule.attrs.borderBottom).toMatch(/pt solid #000000/i);
    }
  });

  it('drops background/borders that are absent (no accretion)', async () => {
    const plain: N = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] };
    const odt = await buildOdt(plain as any, DEFAULT_MARGINS, 'portrait');
    const back: any = importOdt(odt);
    const p = firstBanded(back.content)!;
    expect(p.attrs?.backgroundColor ?? null).toBeNull();
    expect(p.attrs?.borderBottom ?? null).toBeNull();
  });
});

// Real LibreOffice letterhead: two header paragraphs (name = shading, address = shading +
// bottom rule) stay two; the footer is a single empty paragraph carrying only a top rule.
// Local-only fixture — skips in CI.
const FIXTURE = 'debug/bewerbung.net_anschreibenvorlage-openoffice.odt';
describe.skipIf(!existsSync(FIXTURE))('colored header/footer from a real ODT', () => {
  it('keeps the header band + rule and the footer rule line', () => {
    const res: any = importOdt(new Uint8Array(readFileSync(FIXTURE)));
    const [name, address] = res.header.content;
    expect(name.attrs.backgroundColor?.toUpperCase()).toBe('#CCFFFF');
    expect(address.attrs.backgroundColor?.toUpperCase()).toBe('#CCFFFF');
    expect(address.attrs.borderBottom).toMatch(/pt solid #0066CC/i);
    const fp = res.footer.content[0];
    expect(fp.attrs.borderTop).toMatch(/pt solid #0066CC/i);
  });

  // dynamic-spacing="true" ⇒ the header→body gap is not reserved as body margin: top =
  // page margin 0.801 + header min-height 2.2 ≈ 3.0cm (not 0.801 + 2.2 + 2.099 spacing).
  it('does not reserve the dynamic header/footer spacing in the body margin', () => {
    const res: any = importOdt(new Uint8Array(readFileSync(FIXTURE)));
    expect(res.margins.top).toBeCloseTo(3.0, 1);
    expect(res.margins.bottom).toBeCloseTo(2.22, 1); // 1.199 page + 1.021 footer height
  });
});

// A w:shd of fill "auto" (ODF "transparent") takes away what the style above it fills.
// DOCX and RTF draw a side rule outside the indent, ODF inside it unless its settings say so.
describe('where the side rules of a paragraph stand', () => {
  const pBdr = (spaces: Record<string, number>) => `<w:pBdr>${Object.entries(spaces).map(([s, n]) => `<w:${s} w:val="single" w:sz="24" w:space="${n}" w:color="FF0000"/>`).join('')}</w:pBdr>`;
  const file = () => docxOf(`<w:p><w:pPr>${pBdr({ top: 1, left: 4, bottom: 1, right: 4 })}<w:ind w:left="567"/></w:pPr><w:r><w:t>own</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="Box"/></w:pPr><w:r><w:t>style</w:t></w:r></w:p>`, {
    styles: `<w:style w:type="paragraph" w:styleId="Box"><w:name w:val="Box"/><w:pPr>${pBdr({ top: 2, left: 6 })}</w:pPr></w:style>` });
  const args = (r: any, outside: boolean) => [r.content, DEFAULT_MARGINS, 'portrait', undefined, null, 'A4', r.styles, ...Array(20).fill(undefined), null, outside] as unknown as Parameters<typeof buildDocx>;
  const look = (r: any) => [r.content.content[0].attrs.indent, r.content.content[0].attrs.borderPadding, r.styles.paragraph.Box.para.borderPadding, r.rulesOutside];

  it('each side keeps its own space, and an ODT says the rules stand outside', async () => {
    const read = importDocx(file());
    expect(look(read)).toEqual([1, '1 4 1 4', '2 6 6 6', true]);
    expect(look(importDocx(await buildDocx(...args(read, true))))).toEqual(look(read));
    expect(look(importOdt(await buildOdt(...args(read, true))))).toEqual(look(read));
    expect(importOdt(await buildOdt(...args(read, false))).rulesOutside).toBe(false);
  });

  it('a document with the rules inside gets its indents moved, so its text stays in place', async () => {
    const read = importDocx(file()), back = importDocx(await buildDocx(...args(read, false)));
    const [own, styled] = back.content.content as N[];
    expect(own.attrs.indent).toBeCloseTo(1 + (7 * 2.54) / 72, 2);
    expect(own.attrs.indentRight).toBeCloseTo((7 * 2.54) / 72, 2);
    expect(styled.attrs.indent ?? null).toBeNull();
    expect(back.styles.paragraph.Box.para.indent).toBeCloseTo((9 * 2.54) / 72, 2);
  });
});

describe('shading a paragraph, run or cell takes away from its style', () => {
  const shd = (fill?: string) => `<w:shd w:val="clear" w:color="auto"${fill ? ` w:fill="${fill}"` : ''}/>`;
  const style = (type: string, id: string, inner: string) => `<w:style w:type="${type}" w:styleId="${id}"${id === 'Normal' ? ' w:default="1"' : ''}><w:name w:val="${id}"/>${inner}</w:style>`;
  const sheet = (normal: string) => style('paragraph', 'Normal', `<w:pPr>${normal}</w:pPr>`)
    + style('paragraph', 'Box', `<w:basedOn w:val="Normal"/><w:pPr>${shd('FFFF00')}</w:pPr>`) + style('paragraph', 'Clear', `<w:basedOn w:val="Box"/><w:pPr>${shd('auto')}</w:pPr>`)
    + style('paragraph', 'Plain', `<w:basedOn w:val="Normal"/><w:pPr>${shd('auto')}</w:pPr>`)
    + style('character', 'Pen', `<w:rPr>${shd('00FF00')}</w:rPr>`) + style('table', 'T', `<w:tcPr>${shd('FF0000')}</w:tcPr>`);
  const p = (text: string, pPr = '', rPr = '') => `<w:p><w:pPr>${pPr}</w:pPr><w:r><w:rPr>${rPr}</w:rPr><w:t>${text}</w:t></w:r></w:p>`;
  const box = '<w:pStyle w:val="Box"/>';
  const cell = (tcPr: string, inner: string) => `<w:tc><w:tcPr>${tcPr}</w:tcPr>${inner}</w:tc>`;
  const file = (normal = '') => docxOf(p('box', box) + p('off', box + shd('auto')) + p('clear', '<w:pStyle w:val="Clear"/>') + p('bare', shd('auto'))
    + p('run', '', `<w:rStyle w:val="Pen"/>${shd('auto')}`)
    + `<w:tbl><w:tblPr><w:tblStyle w:val="T"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr>${
      cell('', p('red', box))}${cell(shd('auto'), p('none', '<w:pStyle w:val="Clear"/>'))}${cell(shd(), p('unfilled', box + shd('auto')))}</w:tr></w:tbl>` + p('end'), { styles: sheet(normal) });
  // Each text's own fill, its highlight and its cell's.
  const fills = (doc: any) => {
    const out: Record<string, unknown[]> = {};
    const walk = (n: any, of: any) => {
      if (n.type === 'text') out[n.text] = [of.p ?? null, n.marks?.find((m: any) => m.type === 'highlight')?.attrs.color ?? null, of.cell ?? null];
      for (const c of n.content ?? []) walk(c, n.type === 'tableCell' ? { cell: n.attrs?.backgroundColor } : n.type === 'paragraph' ? { ...of, p: n.attrs?.backgroundColor } : of);
    };
    walk(doc, {});
    return out;
  };

  it.each([['an unfilled', '', null], ['a filled', shd('CCCCCC'), 'transparent']])('over %s default style, through DOCX and ODT', async (_, normal, off) => {
    const first = importDocx(file(normal));
    const args = [DEFAULT_MARGINS, 'portrait', undefined, null, 'A4', first.styles] as const;
    for (const r of [first, importDocx(await buildDocx(first.content as any, ...args as any)), importOdt(await buildOdt(first.content as any, ...args as any))] as any[]) {
      expect(fills(r.content)).toEqual({ box: [null, null, null], off: ['transparent', null, null], clear: [null, null, null], bare: [off, null, null],
        run: [null, 'transparent', null], red: ['#FFFF00', null, '#FF0000'], none: [off, null, null], unfilled: [off, null, null], end: [null, null, null] });
      expect(['Box', 'Clear'].map((n) => r.styles.paragraph[n]?.para.backgroundColor ?? null)).toEqual(['#FFFF00', 'transparent']);
    }
  });

  it('the shading button takes a style\'s fill away, and RTF clears it too', () => {
    const { content, styles } = importDocx(file());
    setStyleSheet(styles!);
    const editor = new Editor({ element: document.createElement('div'), extensions, content });
    editor.chain().setTextSelection(2).setParagraphBackground(null).run();
    editor.chain().setTextSelection(editor.state.doc.content.size - 1).setParagraphBackground(null).run();
    expect([editor.state.doc.firstChild!, editor.state.doc.lastChild!].map((n) => n.attrs.backgroundColor)).toEqual(['transparent', null]);
    expect((editor.view.dom.firstElementChild as HTMLElement).style.backgroundColor).toBe('transparent');
    const rtf = rtfDocument(editor.state.doc, { widthCm: 21, heightCm: 29.7, margins: DEFAULT_MARGINS } as any, { title: 'T' }, styles);
    const line = (text: string) => rtf.split('\\par').find((l) => l.includes(` ${text}`))!.match(/\\(ch)?cbpat\d+/g)!.at(-1); // the later word wins
    expect([line('off'), line('run')]).toEqual(['\\cbpat0', '\\chcbpat0']);
    editor.destroy();
  });
});

describe('the space above a shaded or ruled block', () => {
  it('adds to the space below the block above, but stays inside a joined box', () => {
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
    const p = (text: string, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] });
    const rule = '1pt solid #FF0000';
    setStyleSheet({ paragraph: { Box: { name: 'Box', para: { borderTop: rule, borderLeft: rule, spaceBefore: 10, spaceAfter: 6 }, text: {} } }, character: {}, table: {}, list: {} } as any);
    const editor = new Editor({ extensions, content: { type: 'doc', content: [
      p('a', { spaceAfter: 4 }), p('shaded', { backgroundColor: '#DDDDDD', spaceBefore: 8 }),
      p('ruled', { styleName: 'Box' }), p('joined', { styleName: 'Box' }), p('plain', { spaceBefore: 8 }),
      { type: 'paragraph', content: [{ type: 'textBox', content: [p('in a frame', { spaceAfter: 5 }), p('shaded', { backgroundColor: '#DDDDDD', spaceBefore: 8 })] }] },
    ] } });
    const above = [...editor.view.dom.querySelectorAll('p')].filter((e) => !e.querySelector('p')).map((e) => (e.classList.contains('pm-box-space') ? e.style.getPropertyValue('--after-above') : null));
    editor.destroy();
    expect(above).toEqual([null, '4pt', '0pt', null, null, null, '5pt']);
  });
});

describe('a paragraph keeps its own formatting wherever it stands', () => {
  const VALUES: Record<string, unknown> = {
    textAlign: 'center', lineHeight: '1.5', spaceBefore: 7, spaceAfter: 9, indentRight: 1.5, keepLines: true, widowControl: false,
    backgroundColor: '#FFFF00', borderTop: '1pt solid #FF0000', tabStops: '3l;6r.', dir: 'rtl', lang: 'de-DE', langAsian: 'ja-JP',
    noHyphenation: true, snapToGrid: false, fontSize: '15pt', fontFamily: 'Arial',
  };
  const text = (t: string, attrs?: any): N => ({ type: 'paragraph', ...(attrs ? { attrs } : {}), content: [{ type: 'text', text: t } as N] });
  const cell = (...content: N[]): N => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content }] }] });
  const item = (...content: N[]): N => ({ type: 'bulletList', content: [{ type: 'listItem', content }] });
  const box = (...content: N[]): N => ({ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 300, wrap: 'left' }, content }] });
  const PLACES: Record<string, (p: N) => N> = {
    body: (p) => p, list: (p) => item(p), 'later in an item': (p) => item(text('x'), p), cell: (p) => cell(p, text('x')), 'list in a cell': (p) => cell(item(p)),
    'text box': (p) => box(p, text('x')), 'list in a box': (p) => box(item(p)), header: (p) => p, 'cell in a header': (p) => cell(p, text('x')),
  };
  const find = (n: N | null | undefined): N | null => (n?.type === 'paragraph' && (n.content?.[0] as any)?.text === 'probe' ? n
    : n?.content?.map(find).find(Boolean) ?? null);

  for (const [format, build, read] of [['ODT', buildOdt, importOdt], ['DOCX', buildDocx, importDocx]] as const) {
    it(`in ${format}`, async () => {
      const lost: string[] = [];
      for (const [place, put] of Object.entries(PLACES)) for (const [key, value] of Object.entries(VALUES)) {
        const blocks = [text('x'), put(text('probe', { [key]: value })), text('x')], zone = place.includes('header');
        const res: any = read(await build({ type: 'doc', content: zone ? [text('x')] : blocks } as any, DEFAULT_MARGINS, 'portrait',
          { header: zone ? { type: 'doc', content: blocks } : null, footer: null, pageCount: 1 } as any, null, 'A4', undefined, undefined, undefined, false, undefined, undefined, true));
        const got = find(zone ? res.header : res.content)?.attrs?.[key];
        if (got !== value && !(typeof value === 'number' && Math.abs(got - value) < 0.03)) lost.push(`${place}: ${key} ${value} -> ${got}`);
      }
      expect(lost).toEqual([]);
    });
  }
});

describe('whether like neighbours share one box', () => {
  const K = '1pt solid #000000', R = '1pt solid #FF0000';
  const sheet = (join?: boolean, inherited = false) => {
    const styles = builtinStyleSheet(), box = { borderBottom: K, borderPadding: 1, ...(join == null ? {} : { borderJoin: join }) };
    const style = (name: string, parent: string, para: object) => { styles.paragraph[name] = { name, parent, next: null, para, text: {} }; };
    style('Base', 'Standard', inherited ? box : {});
    style('Ruled', 'Base', inherited ? {} : box);
    return styles;
  };
  const rows = (attrs: object) => [1, 2, 3].map((i) => ({ type: 'paragraph', attrs: { styleName: 'Ruled', ...attrs }, content: [{ type: 'text', text: `row ${i}` }] }));
  const open = (content: any) => new Editor({ element: document.createElement('div'), extensions, content });
  // What the editor joins itself, and what it leaves to the sheet's sibling rules.
  const drawn = (e: Editor, styles = sheet()) => [...e.view.dom.children].slice(0, 2).every((p) => p.hasAttribute('data-pjoin-next')
    || (styleCss(styles).includes('data-style="Ruled"]:not(') && p.matches('[data-style="Ruled"]:not([data-pborder-bottom], [data-border-join="false"])')));

  it.each<[string, boolean | undefined, object, boolean]>([
    ['a style that keeps its lines, a line of the block\'s own', false, { borderBottom: R, borderPadding: 1 }, false],
    ['a style that keeps its lines, the block told to join', false, { borderJoin: true }, true],
    ['the same with a line of its own', false, { borderBottom: R, borderPadding: 1, borderJoin: true }, true],
    ['a joining style, a line of the block\'s own', undefined, { borderBottom: R, borderPadding: 1 }, true],
    ['a joining style, the block told to keep its lines', undefined, { borderJoin: false }, false],
  ])('%s, on screen and through the files', async (_name, join, attrs, want) => {
    for (const inherited of [false, true]) {
      const styles = sheet(join, inherited), doc = { type: 'doc', content: [...rows(attrs), { type: 'paragraph' }] };
      setStyleSheet(styles);
      const e = open(doc);
      expect(drawn(e, styles)).toBe(want);
      e.destroy();
      const args = [DEFAULT_MARGINS, 'portrait', undefined, null, 'A4', styles] as const;
      for (const back of [importDocx(await buildDocx(doc as any, ...args as any)), importOdt(await buildOdt(doc as any, ...args as any))] as any[]) {
        setStyleSheet(back.styles);
        const again = open(back.content);
        expect(drawn(again, back.styles)).toBe(want);
        again.destroy();
      }
    }
    setStyleSheet(builtinStyleSheet());
  });

  // Word draws one line between blocks whose borders agree in every value, gaps nobody sees included.
  it('keeps both lines between whole boxes in the files, in a cell and a text box too', async () => {
    const pair = () => [1, 2, 3].map((i) => ({ type: 'paragraph', attrs: { borderTop: K, borderBottom: K, borderPadding: 1, borderJoin: false }, content: [{ type: 'text', text: `box ${i}` }] }));
    const doc = { type: 'doc', content: [...pair(), { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: pair() }] }] },
      { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 300 }, content: pair() }] }] };
    const bytes = await buildDocx(doc as any), rtf = new TextEncoder().encode(rtfDocument(extensionsSchema.nodeFromJSON(doc), RTF_PAGE as any, { title: '' }));
    const boxes = strFromU8(unzipSync(bytes)['word/document.xml']).match(/<w:pBdr>.*?<\/w:pBdr>/gs)!;
    expect(boxes.length).toBeGreaterThanOrEqual(9);
    for (let i = 1; i < boxes.length; i++) if (i % 3) expect(boxes[i]).not.toBe(boxes[i - 1]);
    for (const back of [importDocx(bytes), importOdt(await buildOdt(doc as any)), importRtf(rtf)]) {
      const found: any[] = [];
      extensionsSchema.nodeFromJSON(back.content).descendants((n) => { if (n.isTextblock && /^box \d$/.test(n.textContent)) found.push([n.attrs.borderTop, n.attrs.borderBottom, n.attrs.borderJoin]); });
      expect(found).toEqual(Array(9).fill([K, K, false]));
    }
  });

  it.each([[undefined, false], [false, true]])('the switch goes against the style only where it has to (style join: %s)', (join, first) => {
    setStyleSheet(sheet(join));
    for (const recording of [false, true]) {
      const e = open({ type: 'doc', content: [...rows({}), { type: 'paragraph' }] }), before = e.getJSON();
      const own = () => [0, 1, 2].map((i) => e.state.doc.child(i).attrs.borderJoin);
      e.commands.setTextSelection(e.state.doc.content.size - 1);
      expect([linesBetween(e.state), e.commands.setLinesBetween(true)]).toEqual([null, false]);
      e.commands.setTextSelection({ from: 1, to: e.state.doc.child(0).nodeSize * 3 - 1 });
      expect(linesBetween(e.state)).toBe(first);
      setRecordChanges(recording);
      e.commands.setLinesBetween(!first);
      setRecordChanges(false);
      expect([linesBetween(e.state), own()]).toEqual([!first, Array(3).fill(first)]);
      e.commands.undo();
      expect(e.getJSON()).toEqual(before);
      e.commands.setLinesBetween(!first);
      e.commands.setLinesBetween(first);
      expect([linesBetween(e.state), own()]).toEqual([first, [null, null, null]]);
      e.destroy();
    }
    setStyleSheet(builtinStyleSheet());
  });

  it('follows a style changed while the document is open', () => {
    setStyleSheet(sheet());
    const e = open({ type: 'doc', content: rows({ borderBottom: R }) });
    expect(drawn(e)).toBe(true);
    setStyleSheet(sheet(false));
    e.view.dispatch(e.state.tr.setMeta(SHEET_CHANGED, true));
    expect(drawn(e, sheet(false))).toBe(false);
    e.destroy();
    setStyleSheet(builtinStyleSheet());
  });
});

describe('Enter in a paragraph with lines and shading', () => {
  const BOX = { borderBottom: '1pt solid #000000', backgroundColor: '#FFFF00', borderPadding: 1 };
  const enter = (e: Editor) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    if (!e.view.someProp('handleKeyDown', (f) => f(e.view, event))) e.commands.splitBlock();
  };
  const text = (t: string) => (t ? { content: [{ type: 'text', text: t }] } : {});
  const para = (t: string, attrs: N = BOX) => ({ type: 'paragraph', attrs, ...text(t) });
  // Text and box of each block: 'x|' has a line, a fill and a gap, 'x' none of them.
  const shown = (doc: N) => {
    const out: string[] = [];
    const walk = (n: N) => {
      if (n.type !== 'paragraph' && n.type !== 'heading') { (n.content ?? []).forEach(walk); return; }
      const kept = [/#000000/.test(n.attrs?.borderBottom), n.attrs?.backgroundColor === '#FFFF00', n.attrs?.borderPadding != null].filter(Boolean).length;
      out.push(`${(n.content ?? []).map((c: N) => c.text).join('')}${['', '?', '?', '|'][kept]}`);
    };
    walk(doc);
    return out;
  };
  it.each<[string, N, number, string[]]>([
    ['an empty paragraph', para(''), 1, ['|', '|']],
    ['the end of a paragraph', para('abcd'), 5, ['abcd|', '|']],
    ['the middle of a paragraph', para('abcd'), 3, ['ab|', 'cd|']],
    ['the start of a paragraph', para('abcd'), 1, ['|', 'abcd|']],
    ['the end of a heading, body text after it', { type: 'heading', attrs: { level: 1, ...BOX }, ...text('Head') }, 5, ['Head|', '']],
    ['the middle of a heading', { type: 'heading', attrs: { level: 1, ...BOX }, ...text('Head') }, 3, ['He|', 'ad|']],
    ['a title', para('Title', { styleName: 'Title', ...BOX }), 6, ['Title|', '']],
    ['a list item', { type: 'bulletList', content: [{ type: 'listItem', content: [para('abcd')] }] }, 7, ['abcd|', '|']],
  ])('at %s', async (_name, block, at, want) => {
    setStyleSheet(builtinStyleSheet());
    for (const recording of [false, true]) {
      const e = new Editor({ extensions, content: { type: 'doc', content: [block, para('end', {})] } }), before = e.getJSON();
      e.commands.setTextSelection(at);
      setRecordChanges(recording);
      enter(e);
      setRecordChanges(false);
      expect(shown(e.getJSON())).toEqual([...want, 'end']);
      if (!recording) for (const back of [importOdt(await buildOdt(e.getJSON() as any, DEFAULT_MARGINS, 'portrait')), importDocx(await buildDocx(e.getJSON() as any, DEFAULT_MARGINS, 'portrait'))]) {
        expect(shown((back as any).content)).toEqual([...want, 'end']);
      }
      if (recording) e.commands.rejectRevisions(true); else e.commands.undo();
      expect(e.getJSON()).toEqual(before);
      e.destroy();
    }
  });
});
