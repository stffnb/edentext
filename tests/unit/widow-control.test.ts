// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Widow-orphan control is on by default in the editor, so only "off" travels on a block:
// DOCX w:widowControl (direct or inherited), ODF fo:widows/fo:orphans="0" — or, in ODF,
// neither declared anywhere, which LibreOffice lays out without the control.
// jsdom (vitest `environment`) supplies the global DOMParser.
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';

type N = any;

const P = (text: string, attrs?: N): N =>
  ({ type: 'paragraph', ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });

const doc: N = {
  type: 'doc',
  content: [P('guarded'), P('unguarded', { widowControl: false })],
};

const margins = { top: 2, bottom: 2, left: 2, right: 2 };
const widowOf = (d: N, i: number) => d.content[i].attrs?.widowControl ?? null;

describe('widow-orphan control', () => {
  it('round-trips through ODF', async () => {
    const bytes = await buildOdt(doc, margins, 'portrait');
    const xml = strFromU8(unzipSync(bytes)['content.xml']);
    expect(xml).toMatch(/fo:orphans="0" fo:widows="0"/);

    const back = importOdt(bytes).content as N;
    expect(widowOf(back, 0)).toBe(null);
    expect(widowOf(back, 1)).toBe(false);
  });

  it('is off in an ODF file that declares it nowhere', () => {
    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
    const bytes = zipSync({
      mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }],
      'content.xml': strToU8(`<office:document-content ${NS}><office:body><office:text><text:p>bare</text:p></office:text></office:body></office:document-content>`),
    });
    expect(widowOf(importOdt(bytes).content as N, 0)).toBe(false);
  });

  it('round-trips through DOCX', async () => {
    const bytes = await buildDocx(doc, margins, 'portrait');
    const back = importDocx(bytes).content as N;
    expect(widowOf(back, 0)).toBe(null);
    expect(widowOf(back, 1)).toBe(false);
  });

  it('stays on in a cell and a list whose default style has it off', async () => {
    const styles: N = { paragraph: { Standard: { name: 'Standard', parent: null, builtin: true, para: { widowControl: false }, text: {} } }, character: {} };
    const on = { widowControl: true };
    const source: N = { type: 'doc', content: [
      P('body', on),
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [P('cell', on), P('lent')] }] }] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [P('item', on)] }] },
    ] };
    const read = (d: N, out: N = {}): N => {
      if (d.type === 'paragraph' && d.content) out[d.content[0].text] = d.attrs?.widowControl ?? null;
      d.content?.forEach((c: N) => read(c, out));
      return out;
    };
    const odt = await buildOdt(source, margins, 'portrait', undefined, null, 'A4', styles);
    expect(read(importOdt(odt).content), 'ODT').toMatchObject({ body: true, cell: true, item: true });
    const docx = await buildDocx(source, margins, 'portrait', undefined, null, 'A4', styles);
    expect(read(importDocx(docx).content), 'DOCX').toMatchObject({ body: true, cell: true, item: true });
    expect(read(importOdt(odt).content).lent, 'ODT').not.toBe(true);
    expect(read(importDocx(docx).content).lent, 'DOCX').not.toBe(true);
  });

  it('stays off in a cell whose own style, not the default one, has it off', () => {
    const NS = ['office', 'text', 'table', 'style'].map((n) => `xmlns:${n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`).join(' ')
      + ' xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
    const style = (name: string, n: number, parent = '') => `<style:style style:name="${name}" style:family="paragraph"${parent}><style:paragraph-properties fo:orphans="${n}" fo:widows="${n}"/></style:style>`;
    const bytes = zipSync({
      mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }],
      'styles.xml': strToU8(`<office:document-styles ${NS}><office:styles>${style('Standard', 2)}${style('Loose', 0, ' style:parent-style-name="Standard"')}</office:styles></office:document-styles>`),
      'content.xml': strToU8(`<office:document-content ${NS}><office:body><office:text><table:table><table:table-column/><table:table-row><table:table-cell><text:p text:style-name="Loose">cell</text:p></table:table-cell></table:table-row></table:table><text:p text:style-name="Loose">body</text:p></office:text></office:body></office:document-content>`),
    });
    const cell = (importOdt(bytes).content as N).content[0].content[0].content[0].content[0];
    expect(cell.attrs?.widowControl).toBe(false);
  });
});
