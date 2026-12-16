// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { gutterPatch, marginAxisLabel, marginPatch, shownMargin, withGutterTop, withMirrored } from '../../src/lib/storage/pageMargins';
import { docxOf } from '../docxFixture';
import { hasXmllint, validateDocx } from '../schemaValidate';
import { EMPTY_HF_SET, spreadMargins } from '../../src/lib/storage/headerFooter';

// ODF style:page-usage="mirrored" / Word w:mirrorMargins: the declared left and right
// are the inner/outer pair, so an even (left-hand) page swaps them.
const NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" ' +
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';

function odt(usage: string): Uint8Array {
  const styles = `<?xml version="1.0"?><office:document-styles ${NS}><office:styles/>
   <office:automatic-styles>
    <style:page-layout ${usage}style:name="pm1">
     <style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm"
      fo:margin-top="2cm" fo:margin-bottom="2cm" fo:margin-left="1.5cm" fo:margin-right="3cm"/>
    </style:page-layout>
   </office:automatic-styles>
   <office:master-styles>
    <style:master-page style:name="Standard" style:page-layout-name="pm1"/>
   </office:master-styles></office:document-styles>`;
  const content = `<?xml version="1.0"?><office:document-content ${NS}>
   <office:body><office:text><text:p>Hi</text:p></office:text></office:body></office:document-content>`;
  return zipSync({ 'content.xml': strToU8(content), 'styles.xml': strToU8(styles) });
}

const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }] };

describe('mirrored page margins', () => {
  it('reads style:page-usage from the page layout', () => {
    expect(importOdt(odt('style:page-usage="mirrored" ')).margins).toMatchObject({
      left: 1.5, right: 3, mirrored: true,
    });
    // Absent, not false: an unmirrored document's margins keep the plain four.
    expect(importOdt(odt('')).margins).toMatchObject({ left: 1.5, right: 3 });
    expect(importOdt(odt('')).margins?.mirrored).toBeUndefined();
  });

  it('round-trips through an ODF export', async () => {
    const margins = { top: 2, bottom: 2, left: 1.5, right: 3, mirrored: true };
    const bytes = await buildOdt(doc, margins);
    const styles = strFromU8(unzipSync(bytes)['styles.xml']);
    expect(styles).toContain('style:page-usage="mirrored"');
    expect(importOdt(bytes).margins).toMatchObject({ left: 1.5, right: 3, mirrored: true });
  });

  it('leaves an unmirrored export alone', async () => {
    const bytes = await buildOdt(doc, { top: 2, bottom: 2, left: 1.5, right: 3 });
    expect(strFromU8(unzipSync(bytes)['styles.xml'])).not.toContain('page-usage="mirrored"');
    expect(importOdt(bytes).margins?.mirrored).toBeUndefined();
  });

  it('round-trips through a DOCX export as w:mirrorMargins', async () => {
    const margins = { top: 2, bottom: 2, left: 1.5, right: 3, mirrored: true };
    const bytes = await buildDocx(doc, margins);
    expect(strFromU8(unzipSync(bytes)['word/settings.xml'])).toContain('mirrorMargins');
    expect(importDocx(bytes).margins).toMatchObject({ left: 1.5, right: 3, mirrored: true });
    // The setting is document-wide: a later section's own margins are mirrored too.
    const files = unzipSync(bytes);
    files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace(/<w:body>/,
      '<w:body><w:p><w:pPr><w:sectPr><w:pgMar w:top="1134" w:right="1701" w:bottom="1134" w:left="851"/></w:sectPr></w:pPr></w:p>'));
    expect(importDocx(zipSync(files)).hfSections?.every((s) => s.margins?.mirrored)).toBe(true);
  });

  // ODF mirrors per page layout, Word per document: a mirrored body after a plain cover
  // keeps exactly that in ODF, and mirrors the whole document in DOCX.
  it('keeps a section mirrored that the document is not', async () => {
    const plain = { top: 2, bottom: 2, left: 1.5, right: 3 };
    const two = { type: 'doc', content: [doc.content[0],
      { type: 'paragraph', attrs: { sectionBreak: true, breakBefore: 'page' }, content: [{ type: 'text', text: 'Ch' }] }] };
    const hf = { header: null, footer: null, pageCount: 2,
      sections: [{ ...EMPTY_HF_SET, margins: plain }, { ...EMPTY_HF_SET, margins: withMirrored(plain, true) }] };
    const mirroredOf = (r: any) => (r.hfSections ?? []).map((s: any) => s.margins?.mirrored === true);
    expect(mirroredOf(importOdt(await buildOdt(two, plain, 'portrait', hf as never)))).toEqual([false, true]);
    expect(mirroredOf(importDocx(await buildDocx(two, plain, 'portrait', hf as never)))).toEqual([true, true]);
  });

  it('is switched on and off without leaving a false behind', async () => {
    const plain = { top: 2, bottom: 2, left: 1.5, right: 3 };
    const on = withMirrored(plain, true);
    expect(on).toEqual({ ...plain, mirrored: true });
    expect(withMirrored(on, false)).toEqual(plain);
    expect('mirrored' in withMirrored(on, false)).toBe(false);
    // The pair the fields name follows the switch; top and bottom never move.
    expect([marginAxisLabel('left', on), marginAxisLabel('right', on), marginAxisLabel('top', on)])
      .toEqual(['inner', 'outer', 'top']);
    expect(marginAxisLabel('left', plain)).toBe('left');
    expect(importOdt(await buildOdt(doc, on)).margins?.mirrored).toBe(true);
    // The UI's change reaches sections with margins of their own, and only what changed.
    const chapter = { ...EMPTY_HF_SET, margins: { ...on, top: 3 } };
    expect(spreadMargins([chapter, EMPTY_HF_SET], on, { ...plain, left: 2 }).map((s) => s.margins))
      .toEqual([{ ...plain, top: 3, left: 2 }, null]);
  });

  it('leaves an unmirrored DOCX export alone', async () => {
    const bytes = await buildDocx(doc, { top: 2, bottom: 2, left: 1.5, right: 3 });
    expect(strFromU8(unzipSync(bytes)['word/settings.xml'])).not.toContain('mirrorMargins');
    expect(importDocx(bytes).margins?.mirrored).toBeFalsy();
  });
});

// The gutter sits inside `left` (the inner margin when mirrored), as LibreOffice's
// fo:margin-left holds it; Word's w:left is the margin without it.
describe('gutter', () => {
  const g = { top: 2, bottom: 2, left: 3, right: 2, gutter: 1 };

  it('round-trips through both formats, mirrored too', async () => {
    for (const m of [g, { ...g, mirrored: true }]) {
      expect(importOdt(await buildOdt(doc, m)).margins).toEqual(m);
      expect(importDocx(await buildDocx(doc, m)).margins).toEqual(m);
    }
    const pgMar = strFromU8(unzipSync(await buildDocx(doc, g))['word/document.xml']).match(/<w:pgMar\b[^>]*>/)?.[0] ?? '';
    expect(pgMar).toMatch(/w:left="1134"/);
    expect(pgMar).toMatch(/w:gutter="567"/);
    const props = strFromU8(unzipSync(await buildOdt(doc, g))['styles.xml']).match(/<style:page-layout-properties\b[^>]*>/)?.[0] ?? '';
    expect(props).toContain('fo:margin-left="3cm"');
    expect(props).toContain('loext:margin-gutter="1cm"');
  });

  it('is read from a section of each kind, and a section keeps its own', async () => {
    const two = { type: 'doc', content: [doc.content[0],
      { type: 'paragraph', attrs: { sectionBreak: true, breakBefore: 'page' }, content: [{ type: 'text', text: 'Ch' }] }] };
    const plain = { top: 2, bottom: 2, left: 2, right: 2 };
    const hf = { header: null, footer: null, pageCount: 2, sections: [{ ...EMPTY_HF_SET, margins: plain }, { ...EMPTY_HF_SET, margins: g }] };
    for (const r of [importOdt(await buildOdt(two, plain, 'portrait', hf as never)), importDocx(await buildDocx(two, plain, 'portrait', hf as never))]) {
      expect(r.hfSections?.map((s) => s.margins?.gutter)).toEqual([undefined, 1]);
    }
  });

  it('keeps the text edge where the fields put it', () => {
    expect(shownMargin(g, 'left')).toBe(2);
    expect({ ...g, ...marginPatch(g, 'left', 2.5) }).toMatchObject({ left: 3.5, gutter: 1 });
    expect({ ...g, ...gutterPatch(g, 0.5) }).toMatchObject({ left: 2.5, gutter: 0.5 });
    expect(JSON.parse(JSON.stringify({ ...g, ...gutterPatch(g, 0) }))).toEqual({ top: 2, bottom: 2, left: 2, right: 2 });
  });

  // Word's w:gutterAtTop, LibreOffice's GutterAtTop: the gutter is inside the top margin.
  const t = { top: 3, bottom: 2, left: 2, right: 2, gutter: 1, gutterTop: true };

  it('binds at the top through both formats, and Word\'s own file reads so', async () => {
    expect(importOdt(await buildOdt(doc, t)).margins).toEqual(t);
    const bytes = await buildDocx(doc, t);
    expect(importDocx(bytes).margins).toEqual(t);
    const files = unzipSync(bytes);
    expect(strFromU8(files['word/settings.xml'])).toContain('<w:gutterAtTop/>');
    const pgMar = strFromU8(files['word/document.xml']).match(/<w:pgMar\b[^>]*>/)?.[0] ?? '';
    expect(pgMar).toMatch(/w:top="1134"/);
    expect(pgMar).toMatch(/w:left="1134"/);
    if (hasXmllint) expect(validateDocx(files).join('\n\n')).toBe('');
    const odtFiles = unzipSync(await buildOdt(doc, t));
    expect(strFromU8(odtFiles['settings.xml'])).toMatch(/GutterAtTop"[^>]*>true</);
    expect(strFromU8(odtFiles['styles.xml'])).toContain('fo:margin-top="3cm"');
    // Word's file: the text starts below top + gutter. Mirrored margins keep it inside.
    const sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:bottom="1134" w:left="1134" w:right="1134" w:gutter="567"/></w:sectPr>';
    const word = (settings: string) => importDocx(docxOf(`<w:p><w:r><w:t>x</w:t></w:r></w:p>${sect}`, { settings })).margins;
    expect(word('<w:gutterAtTop/>')).toEqual(t);
    expect(word('<w:mirrorMargins/><w:gutterAtTop/>')).toEqual({ top: 2, bottom: 2, left: 3, right: 2, gutter: 1, mirrored: true });
  });

  it('moves between the left and the top margin with the text edge kept', () => {
    expect(withGutterTop(g, true)).toEqual({ top: 3, bottom: 2, left: 2, right: 2, gutter: 1, gutterTop: true });
    expect(withGutterTop(t, false)).toEqual({ top: 2, bottom: 2, left: 3, right: 2, gutter: 1 });
    expect(shownMargin(t, 'top')).toBe(2);
    expect(shownMargin(t, 'left')).toBe(2);
    expect({ ...t, ...gutterPatch(t, 0.5) }).toMatchObject({ top: 2.5, left: 2, gutter: 0.5 });
    expect(withMirrored(t, true)).toEqual({ top: 2, bottom: 2, left: 3, right: 2, gutter: 1, mirrored: true });
    // Every section moves its own gutter.
    const own = { top: 4, bottom: 2, left: 5, right: 2, gutter: 2 };
    expect(spreadMargins([{ ...EMPTY_HF_SET, margins: own }], g, withGutterTop(g, true))[0].margins)
      .toEqual({ top: 6, bottom: 2, left: 3, right: 2, gutter: 2, gutterTop: true });
  });
});
