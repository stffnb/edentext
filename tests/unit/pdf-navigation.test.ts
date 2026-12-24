// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The PDF's navigation (bookmarks, links, info) is an incremental update to the file a
// writer produced: the bytes must stay a valid PDF whose xref finds every new object,
// on pages of mixed paper, with titles in any script.
import { describe, it, expect } from 'vitest';
import { jsPDF } from 'jspdf';
import { addPdfNavigation, objectDict, parse, parsePageRange, pdfText, refOf } from '../../src/lib/export/pdfNav';
import { makePdfA, srgbIccProfile } from '../../src/lib/export/pdfa';
import { buildBodyHtml } from '../../src/lib/export/pdf';
import { addTextLayer } from '../../src/lib/export/pdfTextLayer';
// @ts-expect-error -- the smoke leg's plain-JS PDF reader
import { pdfPages } from '../smoke/pdfPages.mjs';

function samplePdf(): Uint8Array {
  const doc = new jsPDF({ unit: 'pt', format: [595.28, 841.89], compress: true });
  doc.text('one', 40, 40);
  doc.addPage([841.89, 595.28], 'l');
  doc.text('two', 40, 40);
  doc.addPage([595.28, 841.89], 'p');
  return new Uint8Array(doc.output('arraybuffer'));
}

const str = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

// Every object the last xref section names starts where it says.
function xrefHolds(text: string): void {
  const at = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)![1]);
  expect(text.slice(at, at + 4)).toBe('xref');
  const section = text.slice(at, text.indexOf('trailer', at));
  let id = 0;
  for (const line of section.split('\n').slice(1)) {
    const head = /^(\d+) (\d+)$/.exec(line.trim());
    if (head) { id = Number(head[1]); continue; }
    const e = /^(\d{10}) \d{5} n/.exec(line);
    if (!e) continue;
    expect(text.slice(Number(e[1]), Number(e[1]) + `${id} 0 obj`.length)).toBe(`${id} 0 obj`);
    id++;
  }
}

describe('PDF navigation', () => {
  it('adds a nested outline, links and info that the xref finds', () => {
    const out = addPdfNavigation(samplePdf(), {
      outline: [
        { title: 'Einleitung', level: 1, page: 0, y: 100 },
        { title: 'Ünterpunkt – 日本語', level: 2, page: 1, y: 50 },
        { title: 'Schluss', level: 1, page: 2, y: 0 },
        { title: 'Gone', level: 1, page: 9, y: 0 },
      ],
      links: [
        { page: 0, rect: [10, 20, 100, 14], url: 'https://example.org/ä?q=(1)' },
        { page: 1, rect: [10, 20, 100, 14], dest: { page: 2, y: 30 } },
      ],
      info: { title: 'Bericht', author: 'Grüße', lang: 'de-DE' },
    });
    const text = str(out);
    xrefHolds(text);
    expect(text).toMatch(/\/Outlines \d+ 0 R \/PageMode \/UseOutlines/);
    // Two top-level entries, the second-level one under the first; the missing page is left out.
    expect(text).toMatch(/\/Type \/Outlines \/First \d+ 0 R \/Last \d+ 0 R \/Count 3/);
    expect(text).toContain(`/Title ${pdfText('Ünterpunkt – 日本語')}`);
    expect(text).not.toContain(pdfText('Gone'));
    // The landscape page's destination counts from its own height, not the first page's.
    expect(text).toMatch(/\/Dest \[\d+ 0 R \/XYZ 0 545\.28 null\]/);
    expect(text).toContain('/URI (https://example.org/%C3%A4?q=\\(1\\))');
    expect((text.match(/\/Subtype \/Link/g) ?? []).length).toBe(2);
    expect((text.match(/\/Annots \[/g) ?? []).length).toBe(2);
    expect(text).toContain(`/Author ${pdfText('Grüße')}`);
    expect(text).toContain(`/Lang ${pdfText('de-DE')}`);
    // The page count is the writer's, and a second update chains onto the first.
    expect(/\/Type \/Pages[^>]*\/Count (\d+)/.exec(text)?.[1]).toBe('3');
    const again = str(addPdfNavigation(out, { info: { title: 'Zwei' } }));
    xrefHolds(again);
    expect(again).toMatch(/\/Prev \d+/);
  });

  // The raster's text layer reads back in any script, page by page, and navigation chains on.
  it('writes an invisible text layer any script reads back from', () => {
    const lines = ['Grüße ŁódźĆ', 'مرحبا بالعالم', '日本語のテキスト', 'Ελληνικά и кириллица', 'emoji 😀 𝔸'];
    const run = (str: string, y: number) => ({ str, x: 40, y, w: 200, size: 12 });
    const out = addTextLayer(samplePdf(), [lines.slice(0, 3).map((s, i) => run(s, 40 + i * 20)), [{ ...run('عدد 123', 40), rtl: true }], lines.slice(3).map((s, i) => run(s, 40 + i * 20))]);
    xrefHolds(str(out));
    const pages = pdfPages(out) as { text: string }[];
    expect(pages).toHaveLength(3);
    // Right-to-left text goes out in display order, which readers turn back.
    for (const l of [lines[0], lines[2]]) expect(pages[0].text).toContain(l);
    expect(pages[0].text).toContain([...lines[1]].reverse().join(''));
    expect(pages[1].text).toContain('123 ددع');
    for (const l of lines.slice(3)) expect(pages[2].text).toContain(l);
    expect(pages[0].text).toContain('one');
    xrefHolds(str(addPdfNavigation(out, { info: { title: 'Text' } })));
    expect(addTextLayer(out, [[], []])).toBe(out);
  });

  it('leaves a file it has nothing to add to alone', () => {
    const pdf = samplePdf();
    expect(addPdfNavigation(pdf, { outline: [], links: [], info: {} })).toBe(pdf);
  });

  // The vector path's print page: the engine makes a jump of every `#id` link whose id exists.
  it('gives the print page link targets and the index its rows', () => {
    const T = (text: string, marks?: unknown[]) => ({ type: 'text', text, ...(marks ? { marks } : {}) });
    const host = document.createElement('div');
    host.innerHTML = buildBodyHtml({ type: 'doc', content: [
      { type: 'tableOfContents', attrs: { title: 'Inhalt', entries: [{ text: 'Eins', level: 1, page: 1 }, { text: 'Zwei', level: 2, page: 2 }, { text: 'Drei', level: 2, page: 2 }] } },
      { type: 'tableOfContents', attrs: { index: 'figures', title: '', links: false, entries: [{ text: 'Abbildung 1: Blick', level: 1, page: 2 }] } },
      { type: 'heading', attrs: { level: 1 }, content: [T('Eins')] },
      { type: 'heading', attrs: { level: 2 }, content: [T('Zwei')] },
      // A note's anchor and hidden text are no words of the heading the contents lists.
      { type: 'heading', attrs: { level: 2 }, content: [T('Drei'), { type: 'noteRef', attrs: { id: 'n1', kind: 'footnote', text: '1' } },
        T(' weg', [{ type: 'textStyle', attrs: { hidden: true } }])] },
      { type: 'paragraph', content: [T('Abbildung '), { type: 'sequenceField', attrs: { category: 'figure', number: 1 } }, T(': Blick')] },
      { type: 'paragraph', content: [T('Ziel', [{ type: 'bookmark', attrs: { name: 'ziel' } }]),
        { type: 'crossRef', attrs: { name: 'ziel', kind: 'bookmark', format: 'text', text: 'Ziel' } }] },
    ] });
    const targets = (sel: string) => Array.from(host.querySelectorAll(sel)).map((a) => host.querySelector(`[id="${a.getAttribute('href')!.slice(1)}"]`)?.textContent);
    expect(host.querySelector('.toc-title')?.textContent).toBe('Inhalt');
    expect(targets('.toc-entry')).toEqual(['Eins', 'Zwei', 'Drei1 weg', 'Abbildung 1: Blick']);
    expect(Array.from(host.querySelectorAll('.toc-page'), (p) => p.textContent)).toEqual(['1', '2', '2', '2']);
    expect(targets('[data-cross-ref] a')).toEqual(['Ziel']);
  });

  it('makes a table\'s repeated header rows the head every printed page repeats', () => {
    const cell = (text: string, rowspan = 1) => ({ type: 'tableCell', attrs: { rowspan }, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
    const head = (repeatHeader: unknown, span = 1) => {
      const host = document.createElement('div');
      host.innerHTML = buildBodyHtml({ type: 'doc', content: [{ type: 'table', attrs: { repeatHeader }, content: [
        { type: 'tableRow', content: [cell('a', span), cell('b')] },
        ...['c', 'd'].map((t, i) => ({ type: 'tableRow', content: i + 1 < span ? [cell(t)] : [cell(t), cell(t)] })),
      ] }] });
      const table = host.querySelector('table')!;
      expect(table.rows.length).toBe(3);
      return table.tHead?.rows.length ?? 0;
    };
    expect([head(null), head(true), head(2), head(3), head(2, 2), head(true, 2)]).toEqual([0, 1, 2, 0, 2, 0]);
  });

  // PDF/A-2b: what a validator looks for first, read back through the newest xref.
  it('makes the raster PDF PDF/A-2b: output intent, XMP, matching info, file ID', () => {
    const info = { title: 'Bericht & <Plan>', author: 'Grüße', subject: 'Zweck', keywords: 'a, b' };
    const nav = addPdfNavigation(samplePdf(), { links: [{ page: 0, rect: [1, 1, 5, 5], url: 'https://example.org' }], info });
    const out = makePdfA(nav, info, new Date(Date.UTC(2026, 11, 8, 9, 5, 7)));
    const text = str(out);
    xrefHolds(text);
    const p = parse(out);
    const catalog = objectDict(p, refOf(p.trailer, 'Root')!);
    const intent = objectDict(p, Number(/\/OutputIntents \[(\d+) 0 R\]/.exec(catalog)![1]));
    expect(intent).toContain('/S /GTS_PDFA1');
    // The ICC stream is a whole RGB display profile of its declared length.
    const iccId = Number(/\/DestOutputProfile (\d+) 0 R/.exec(intent)![1]);
    const iccAt = p.offsets.get(iccId)!;
    expect(text.slice(iccAt, iccAt + 200)).toMatch(/\/N 3 \/Length (\d+)/);
    const icc = srgbIccProfile();
    const view = new DataView(icc.buffer);
    expect(view.getUint32(0)).toBe(icc.length);
    expect(str(icc.subarray(36, 40))).toBe('acsp');
    expect(str(icc.subarray(12, 20))).toBe('mntrRGB ');
    // The metadata stream: unfiltered, UTF-8, part 2 conformance B, the properties escaped.
    const metaId = Number(/\/Metadata (\d+) 0 R/.exec(catalog)![1]);
    const metaAt = p.offsets.get(metaId)!;
    const metaHead = text.slice(metaAt, text.indexOf('stream', metaAt));
    expect(metaHead).toContain('/Subtype /XML');
    expect(metaHead).not.toContain('/Filter');
    const xmp = new TextDecoder().decode(out.subarray(text.indexOf('<?xpacket', metaAt), text.indexOf('<?xpacket end', metaAt)));
    expect(xmp).toContain('<pdfaid:part>2</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance>');
    expect(xmp).toContain('Bericht &amp; &lt;Plan&gt;');
    expect(xmp).toContain('<rdf:li>Grüße</rdf:li>');
    expect(xmp).toContain('<xmp:CreateDate>2026-12-08T09:05:07+00:00</xmp:CreateDate>');
    // The info dictionary says the same, and the trailer keeps a file ID.
    const infoDict = objectDict(p, refOf(p.trailer, 'Info')!);
    expect(infoDict).toContain(`/Title ${pdfText(info.title)}`);
    expect(infoDict).toContain("/CreationDate (D:20261208090507+00'00')");
    expect(p.trailer).toMatch(/\/ID\s*\[\s*<[0-9A-F]+>\s*<[0-9A-F]+>\s*\]/);
    expect(text).not.toContain('/Encrypt');
    // Every link annotation prints (PDF/A wants the print flag).
    expect(text).toMatch(/\/Subtype \/Link \/F 4/);
  });

  it('reads page ranges', () => {
    expect(parsePageRange('1-3, 5', 10)).toEqual([0, 1, 2, 4]);
    expect(parsePageRange('8-', 10)).toEqual([7, 8, 9]);
    expect(parsePageRange('3; 1', 10)).toEqual([0, 2]);
    expect(parsePageRange('4-20', 5)).toEqual([3, 4]);
    expect(parsePageRange('12', 5)).toBeNull();
    expect(parsePageRange('3-1', 5)).toBeNull();
    expect(parsePageRange('a', 5)).toBeNull();
    expect(parsePageRange('', 5)).toBeNull();
  });
});
