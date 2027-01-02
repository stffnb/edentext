// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Cross-format render consistency: the same document exported as .odt and .docx,
// both rendered by LibreOffice, must paginate alike and stay visually close — one
// document, two formats, one renderer, so every diff is an export bug in one of them.
// Requires soffice + pdftoppm (poppler-utils); self-skips without either.
import { describe, it, expect } from 'vitest';
import { writeFileSync, readFileSync, mkdirSync, readdirSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import { buildDocx } from '../src/lib/export/docx';
import { buildOdt } from '../src/lib/export/odt';
import { importDocx } from '../src/lib/import/docx';
import { hasXmllint, validateDocx } from './schemaValidate';
import { unzipSync } from 'fflate';
import { kitchenSinkDoc, kitchenSinkSheet, kitchenSinkOptions } from './kitchenSink';

function has(cmd: string): boolean {
  try { execSync(`command -v ${cmd}`, { stdio: 'ignore' }); return true; }
  catch { return false; }
}

// A fresh directory per run, so two checkouts can run this leg at once.
const DIR = mkdtempSync(join(tmpdir(), 'lo-render-consistency-'));

function pgm(path: string): { w: number; h: number; pixels: Uint8Array } {
  const bytes = readFileSync(path);
  const m = /^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/.exec(bytes.subarray(0, 64).toString('latin1'));
  if (!m) throw new Error(`not a P5 PGM: ${path}`);
  return { w: Number(m[1]), h: Number(m[2]), pixels: new Uint8Array(bytes.subarray(m[0].length)) };
}

function toPdf(file: string, prefix: string): string {
  // Own user profile: a parallel lo-roundtrip soffice would otherwise hold the lock.
  execSync(`soffice -env:UserInstallation=file://${DIR}/profile --headless --convert-to pdf --outdir ${DIR}/${prefix} ${DIR}/${file}`, { stdio: 'pipe', timeout: 120000 });
  return `${DIR}/${prefix}/${file.replace(/\.\w+$/, '.pdf')}`;
}

function renderPages(file: string, prefix: string): string[] {
  const pdf = toPdf(file, prefix);
  execSync(`pdftoppm -gray -r 60 ${pdf} ${DIR}/${prefix}/page`, { stdio: 'pipe', timeout: 120000 });
  return readdirSync(`${DIR}/${prefix}`).filter((f) => f.endsWith('.pgm')).sort()
    .map((f) => `${DIR}/${prefix}/${f}`);
}

// Word boxes (pt, per page) out of `pdftotext -bbox` — the text layout, colors aside.
function wordBoxes(pdf: string): { page: number; x: number; y: number; text: string }[] {
  const html = execSync(`pdftotext -bbox ${pdf} -`, { stdio: 'pipe', timeout: 120000 }).toString();
  const out: { page: number; x: number; y: number; text: string }[] = [];
  let page = 0;
  for (const m of html.matchAll(/<page |<word xMin="([\d.]+)" yMin="([\d.]+)"[^>]*>([^<]*)<\/word>/g)) {
    if (m[0] === '<page ') page++;
    else out.push({ page, x: Number(m[1]), y: Number(m[2]), text: m[3] });
  }
  return out;
}

// The kitchen sink as it is, and with a line more at its top: every block below moves,
// so a page break that only holds by luck in one format shows up as a page count apart.
function longer(doc: any): any {
  const first = doc.content.find((n: any) => n.type === 'paragraph' && !n.attrs?.styleName);
  first.content.push({ type: 'text', text: ' Und noch ein Satz, der eine Zeile mehr ergibt, damit alles darunter rutscht.' });
  return doc;
}

describe.skipIf(!has('soffice') || !has('pdftoppm'))('ODT and DOCX render alike in LibreOffice', () => {
  it.each([['as is', kitchenSinkDoc], ['a line longer', () => longer(kitchenSinkDoc())]])('paginates identically and stays within the diff budget (%s)', { timeout: 300000 }, async (_name, make) => {
    const doc = make();
    const sheet = kitchenSinkSheet();
    const opts = kitchenSinkOptions();
    // Neutral page options: decor and line numbering ride LibreOffice's DOCX import
    // differently and would drown the content comparison. Spacing model 'max', a Word
    // document's usual one.
    const args = [doc, undefined, 'portrait', undefined, opts.language, 'A4',
      // A DOCX has its endnotes below the text always.
      sheet, undefined, 'max', false, { ...opts.notesSettings, endnote: { ...opts.notesSettings.endnote, runOn: true } }, opts.props, true,
      opts.pageNumbering] as const;
    rmSync(DIR, { recursive: true, force: true });
    mkdirSync(DIR, { recursive: true });
    writeFileSync(`${DIR}/doc.odt`, await buildOdt(...(args as any)));
    writeFileSync(`${DIR}/doc.docx`, await buildDocx(...(args as any)));

    const odtPages = renderPages('doc.odt', 'odt');
    const docxPages = renderPages('doc.docx', 'docx');
    expect(docxPages.length, 'both formats paginate to the same page count').toBe(odtPages.length);

    // Ratchet thresholds over the measured status quo (1.5/4.1/1.8/1.7/0.0/0.7% as is,
    // 1.8/4.1/1.8/1.7/0.0/0.7% a line longer, LibreOffice 26.8, 2026-12-10). The rest is
    // LibreOffice's: a turned box's text drawn unturned from a .docx, a chart in a wpg group
    // dropped, OMML dropped headless, and the shifts docs/architecture/export.md lists.
    const perPage: number[] = [];
    for (let i = 0; i < odtPages.length; i++) {
      const a = pgm(odtPages[i]);
      const b = pgm(docxPages[i]);
      expect([b.w, b.h], `page ${i + 1} geometry`).toEqual([a.w, a.h]);
      let differing = 0;
      for (let p = 0; p < a.pixels.length; p++) if (Math.abs(a.pixels[p] - b.pixels[p]) > 48) differing++;
      perPage.push((100 * differing) / a.pixels.length);
    }
    console.log('  [cross-format diff %]', perPage.map((d) => d.toFixed(2)).join(' '));
    for (let i = 0; i < perPage.length; i++) expect(perPage[i], `page ${i + 1} diff %`).toBeLessThan(5.5);
    const mean = perPage.reduce((s, d) => s + d, 0) / perPage.length;
    expect(mean, 'mean diff %').toBeLessThan(2.5);
  });

  // ODF lays a page border + padding inside the margin; the export carves them out of
  // fo:margin-*, so the border must move no word and add no page in the render.
  it.skipIf(!has('pdftotext'))('a page border leaves the rendered text in place', { timeout: 300000 }, async () => {
    const doc = { type: 'doc', content: Array.from({ length: 90 }, (_, i) => ({
      type: 'paragraph',
      content: [{ type: 'text', text: `Absatz ${i + 1}: Wasser fließt den Berg hinab und sammelt sich unten im Tal.` }],
    })) };
    const decor = { border: { widthPt: 1, color: '#000000', paddingCm: 0.2 } };
    const args = (d?: object) => [doc, undefined, 'portrait', undefined, null, 'A4', undefined,
      undefined, 'add', false, undefined, undefined, false, undefined, d] as const;
    mkdirSync(DIR, { recursive: true });
    writeFileSync(`${DIR}/plain.odt`, await buildOdt(...(args() as any)));
    writeFileSync(`${DIR}/decor.odt`, await buildOdt(...(args(decor) as any)));

    const plain = wordBoxes(toPdf('plain.odt', 'plain'));
    const decorated = wordBoxes(toPdf('decor.odt', 'decor'));
    expect(decorated.length, 'same word count').toBe(plain.length);
    expect(decorated[decorated.length - 1].page, 'same page count').toBe(plain[plain.length - 1].page);
    for (let i = 0; i < plain.length; i++) {
      const a = plain[i];
      const b = decorated[i];
      expect(b.text, `word ${i}`).toBe(a.text);
      expect(b.page, `page of "${a.text}"`).toBe(a.page);
      if (Math.abs(b.x - a.x) > 1 || Math.abs(b.y - a.y) > 1) {
        expect.fail(`"${a.text}" moved: ${a.x},${a.y} -> ${b.x},${b.y} (page ${a.page})`);
      }
    }
  });

  // A frame of the header or footer that reaches into the text: LibreOffice kept either the
  // body clear of it or the zone's own text, never both; own text beside it comes first.
  it.skipIf(!has('pdftotext'))("keeps the text clear of a header's or footer's frames in an ODT", { timeout: 300000 }, async () => {
    const text = (word: string, n: number) => ({ type: 'text', text: Array.from({ length: n }, () => word).join(' ') });
    const para = (...content: object[]) => ({ type: 'paragraph', content });
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
    // 6 x 3 cm at `x` cm from the text's edge, `y` from the page's top or (null) at its paragraph.
    const frame = (kind: string, wrap: string, x: number, y: number | null) => ({
      type: kind === 'image' ? 'image' : 'textBox',
      attrs: { width: 226.8, height: 113.4, wrap, wrapOffset: x, wrapOffsetY: y ?? 0, wrapFromPage: y != null,
        ...(wrap === 'topBottom' ? {} : { wrapSide: 'both' }), ...(kind === 'image' ? { src: PNG } : { fixedHeight: true }), ...(kind === 'shape' ? { shapeKind: 'ellipse', fillColor: '#eeeeee' } : {}) },
      ...(kind === 'image' ? {} : { content: [para(text('box', 1))] }),
    });
    const zone = (...content: object[]) => ({ type: 'doc', content });
    const table = { type: 'table', content: [1, 2].map(() => ({ type: 'tableRow', content: [1, 2].map(() => ({ type: 'tableCell', content: [para(text('body', 1))] })) })) };
    type Case = [name: string, hf: object, x: number, top: number, clear: 'body' | 'own'];
    const cases: Case[] = [
      ...['textBox', 'image', 'shape'].flatMap((kind): Case[] => [
        [`${kind}-left`, { header: zone(para(frame(kind, 'left', 0, 2))) }, 0, 2, 'body'],
        [`${kind}-foot`, { footer: zone(para(frame(kind, 'right', 11, 25))) }, 11, 25, 'body'],
      ]),
      ['band', { header: zone(para(text('own', 4)), para(frame('image', 'topBottom', 4, 2.5))) }, 4, 2.5, 'body'],
      ['first', { headerFirst: zone(para(frame('textBox', 'left', 0, 2))), differentFirstPage: true }, 0, 2, 'body'],
      ['own-apart', { header: zone(para(frame('image', 'right', 11, null), text('own', 6))) }, 11, 1, 'body'],
      ['own-beside', { header: zone(para(frame('image', 'left', 0, null), text('own', 6))) }, 0, 1, 'own'],
    ];
    mkdirSync(`${DIR}/zones`, { recursive: true });
    for (const [name, hf] of cases) {
      const body = { type: 'doc', content: [para(text('body', 20)), table, para(text('body', 900))] };
      writeFileSync(`${DIR}/zones/${name}.odt`, await buildOdt(body as any, { top: 3, bottom: 3, left: 2, right: 2 }, 'portrait', { header: null, footer: null, headerDistanceCm: 1, footerDistanceCm: 1, pageCount: 2, ...hf } as any));
    }
    execSync(`soffice -env:UserInstallation=file://${DIR}/profile --headless --convert-to pdf --outdir ${DIR}/zones ${DIR}/zones/*.odt`, { stdio: 'pipe', timeout: 120000 });
    const cm = (v: number) => (v / 72) * 2.54;
    for (const [name, , x, top, clear] of cases) {
      const words = wordBoxes(`${DIR}/zones/${name}.pdf`).filter((w) => w.page === 1 && w.text === clear);
      expect(words.length, name).toBeGreaterThan(3);
      // A word is about 1 cm wide and 0.4 cm high.
      const on = words.filter((w) => cm(w.x) > x + 1 && cm(w.x) < x + 7.9 && cm(w.y) > top - 0.3 && cm(w.y) < top + 2.9);
      expect(on.map((w) => [cm(w.x).toFixed(1), cm(w.y).toFixed(1)]), `${name}: ${clear} text on the frame`).toEqual([]);
    }
  });

  // LibreOffice laid out nothing behind a DrawingML box in the line right after a table.
  it.skipIf(!has('pdftotext'))('shows what follows a text box in the line behind a table', { timeout: 300000 }, async () => {
    const text = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
    const table = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [text('cell')] }] }] };
    const box = (...content: object[]) => ({ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 300, height: content.length * 60, fillColor: '#FFFF00', textVAlign: 'middle' }, content }] });
    const doc = { type: 'doc', content: [text('start'), table, box(text('one')), text('behind'), table, box(text('outer'), table, box(text('two')), text('inside')), text('end')] };
    mkdirSync(DIR, { recursive: true });
    const bytes = await buildDocx(doc as any);
    writeFileSync(`${DIR}/boxes.docx`, bytes);
    const words = wordBoxes(toPdf('boxes.docx', 'boxes')).sort((a, b) => a.page - b.page || a.y - b.y).map((w) => w.text);
    expect(words.join(' ')).toBe('start cell one behind cell outer cell two inside end');
    // Read back once each, without the copy; a box in a box is unwrapped.
    expect(JSON.stringify(importDocx(bytes).content).match(/"(?:textBox|one|two|inside)"/g)).toHaveLength(5);
    if (hasXmllint) expect(validateDocx(unzipSync(bytes))).toEqual([]);
  });
});
