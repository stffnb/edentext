// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Paragraph spacing settings through import and export: the default, the model and page starts.
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate';
import { blocksOf } from '../docxFixture';
import { buildOdt } from '../../src/lib/export/odt';
import { DEFAULT_MARGINS } from '../../src/lib/storage/pageMargins';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';
import { putStyle } from '../../src/lib/styles/sheet.svelte';
import { open } from '../trackChangesCases';

type N = any;

// The editor renders no paragraph spacing (editor.css), like LibreOffice and Word. odf-kit's
// Standard style carries 0.212cm, which every paragraph and list item inherits — so the
// export must zero it, or LibreOffice shows ~6pt per block that the preview never had.
describe('exported Standard style', () => {
  it('has no bottom margin, so the export matches the preview', async () => {
    const json = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'body' }] },
        {
          type: 'bulletList',
          content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'item' }] }] }],
        },
      ],
    };
    const bytes = await buildOdt(json as never, DEFAULT_MARGINS, 'portrait');
    const styles = strFromU8(unzipSync(bytes)['styles.xml']);

    const standard = styles.match(/<style:style style:name="Standard"[\s\S]*?<\/style:style>/)![0];
    // The Standard style declares its zero spacing (LibreOffice's Default Paragraph Style).
    expect(standard).toMatch(/fo:margin-bottom="0(pt|cm)"/);
    expect(standard).not.toContain('0.212cm');
  });
});

// LibreOffice adds the space below a block to the space above the next one, but takes
// only the larger of the two for a Word document — probed against soffice, and carried
// per document in settings.xml (AddParaTableSpacing).
const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] };

describe('paragraph spacing model', () => {
  it('round-trips the model through the ODF export', async () => {
    const max = await buildOdt(doc as never, undefined, 'portrait', undefined, null, 'A4', undefined, undefined, 'max');
    expect(strFromU8(unzipSync(max)['settings.xml'])).toContain('"AddParaTableSpacing" config:type="boolean">false<');
    expect(importOdt(max).spacingModel).toBe('max');

    // A file that says nothing gets LibreOffice's own default, which is to add them.
    const add = await buildOdt(doc as never, undefined, 'portrait');
    expect(strFromU8(unzipSync(add)['settings.xml'])).not.toContain('AddParaTableSpacing');
    expect(importOdt(add).spacingModel).toBe('add');
  });
});

// LibreOffice's "add spacing at the beginning of pages" (ODF AddParaTableSpacingAtStart,
// Word's w:suppressSpBfAfterPgBrk): off, the block opening a page loses its space above.
describe('spacing at the start of a page', () => {
  const doc: N = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Body' }] }] };
  const margins = { top: 2, bottom: 2, left: 2, right: 2 };
  const args = [margins, 'portrait' as const, undefined, null, 'A4' as const] as const;
  it('is on unless the file turns it off', async () => {
    const on = await buildOdt(doc, ...args);
    expect(strFromU8(unzipSync(on)['settings.xml'] ?? new Uint8Array())).not.toContain('AddParaTableSpacingAtStart');
    expect(importOdt(on).spacingAtPageStart).toBe(true);
    expect(importDocx(await buildDocx(doc, ...args)).spacingAtPageStart).toBe('sections');
  });

  it('rides both formats when it is off', async () => {
    const rest = [undefined, undefined, 'add' as const, false, undefined, undefined, false,
      undefined, undefined, undefined, false, false, false] as const;
    const odt = await buildOdt(doc, ...args, ...rest);
    expect(strFromU8(unzipSync(odt)['settings.xml'])).toContain('AddParaTableSpacingAtStart');
    expect(importOdt(odt).spacingAtPageStart).toBe(false);

    const docx = await buildDocx(doc, ...args, ...rest);
    expect(strFromU8(unzipSync(docx)['word/settings.xml'])).toContain('<w:suppressSpBfAfterPgBrk/>');
    expect(importDocx(docx).spacingAtPageStart).toBe(false);
  });
});

// "No space between paragraphs of the same style" is a setting of the style or the block,
// kept in both formats and drawn by dropping the space between like neighbours.
describe('contextual spacing', () => {
  const para = (text: string, attrs: N = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] });
  const doc: N = { type: 'doc', content: [
    para('a', { styleName: 'Quotations', spaceAfter: 6 }), para('b', { styleName: 'Quotations', contextualSpacing: false, spaceBefore: 6 }), para('c'),
    para('d', { contextualSpacing: true }),
  ] };
  const ctx = (d: N) => d.content.map((b: N) => [b.attrs?.contextualSpacing ?? null, b.attrs?.spaceBefore ?? null, b.attrs?.spaceAfter ?? null]);
  const want = [[null, null, 6], [false, 6, null], [null, null, null], [true, null, null]];
  const sheet = builtinStyleSheet();
  sheet.paragraph['Quotations'].para.contextualSpacing = true;
  const margins = { top: 2, bottom: 2, left: 2, right: 2 };

  it('round-trips a block and a style setting through ODT and DOCX', async () => {
    const odt = importOdt(await buildOdt(doc, margins, 'portrait', undefined, null, 'A4', sheet));
    expect(ctx(odt.content)).toEqual(want);
    expect(odt.styles.paragraph['Quotations'].para.contextualSpacing).toBe(true);
    const docx = importDocx(await buildDocx(doc, margins, 'portrait', undefined, null, 'A4', sheet));
    expect(ctx(docx.content)).toEqual(want);
    expect(docx.styles!.paragraph['Quotations'].para.contextualSpacing).toBe(true);
  });

  // The decoration sees no style on a list item, so the importers zero that side themselves.
  it('drops the space between a body block and a list item of its style', () => {
    const lp = '<w:pPr><w:pStyle w:val="LP"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>';
    const blocks = blocksOf(`<w:p>${lp}<w:r><w:t>a</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="LP"/></w:pPr><w:r><w:t>b</w:t></w:r></w:p>`
      + `<w:p>${lp}<w:r><w:t>c</w:t></w:r></w:p>`, {
      styles: '<w:style w:type="paragraph" w:styleId="LP"><w:name w:val="List Paragraph"/><w:pPr><w:spacing w:after="200"/><w:contextualSpacing/></w:pPr></w:style>',
      numbering: '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>',
    });
    const body = blocks.find((b: N) => b.type === 'paragraph');
    expect([body.attrs.spaceBefore, body.attrs.spaceAfter]).toEqual([0, 0]);

    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"'
      + ' xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
    // Automatic styles of one named style count as that style.
    const item = (t: string) => `<text:list><text:list-item><text:p text:style-name="P1">${t}</text:p></text:list-item></text:list>`;
    const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS} office:version="1.3"><office:automatic-styles>`
      + '<style:style style:name="P1" style:family="paragraph" style:parent-style-name="LP"/><style:style style:name="P2" style:family="paragraph" style:parent-style-name="LP"/>'
      + `</office:automatic-styles><office:body><office:text>${item('a')}<text:p text:style-name="P2">b</text:p>${item('c')}</office:text></office:body></office:document-content>`;
    const styles = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NS} office:version="1.3"><office:styles>`
      + '<style:style style:name="LP" style:family="paragraph"><style:paragraph-properties fo:margin-bottom="0.5cm" style:contextual-spacing="true"/></style:style>'
      + '</office:styles></office:document-styles>';
    const odt = importOdt(zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'), 'content.xml': strToU8(content), 'styles.xml': strToU8(styles) }));
    const odtBody = (odt.content as N).content.find((b: N) => b.type === 'paragraph');
    const odtItem = (odt.content as N).content[0].content[0].content[0];
    expect([odtBody.attrs.spaceBefore ?? 0, odtBody.attrs.spaceAfter]).toEqual([0, 0]);
    expect(odtItem.attrs.spaceAfter).toBe(0);
  });

  it('drops the space between like neighbours only', () => {
    putStyle({ ...sheet.paragraph['Quotations'] });
    const e = open(doc);
    const classes = () => Array.from(e.view.dom.children).map((el) => ['pm-ctx-before', 'pm-ctx-after'].filter((c) => el.classList.contains(c)).join(' '));
    // The second block opted out; the first keeps the style's setting.
    expect(classes()).toEqual(['pm-ctx-after', '', '', 'pm-ctx-before']);
    e.commands.setTextSelection(4);
    e.commands.updateAttributes('paragraph', { contextualSpacing: null });
    expect(classes()).toEqual(['pm-ctx-after', 'pm-ctx-before', '', 'pm-ctx-before']);
    e.destroy();
    putStyle({ ...sheet.paragraph['Quotations'], para: { ...sheet.paragraph['Quotations'].para, contextualSpacing: undefined } });
  });
});
