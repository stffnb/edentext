// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Heading levels 7–10: both word processors go that far, HTML stops at h6. The level
// must survive both formats — an outline level ODF writes as-is and Word carries in the
// style name — instead of collapsing onto level 6.
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { MAX_HEADING_LEVEL, HEADING_STYLE_OVERRIDES } from '../../src/lib/styles/headings';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { builtinStyleSheet, resolveStyle } from '../../src/lib/styles/styleSheet';
import { tableStyleCss } from '../../src/lib/styles/tableStyles';
import { getSchema } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { htmlDocument, type HtmlLook } from '../../src/lib/export/textExport';
import { textFileContent } from '../../src/lib/import/textFormats';
import { localPastedHtml } from '../../src/lib/editor/paste';

type N = any;

const H = (level: number): N =>
  ({ type: 'heading', attrs: { level, styleName: `Heading ${level}` }, content: [{ type: 'text', text: `Level ${level}` }] });

const doc: N = { type: 'doc', content: [1, 6, 7, 8, 9, 10].map(H) };
const margins = { top: 2, bottom: 2, left: 2, right: 2 };
const levels = (d: N) => d.content.filter((b: N) => b.type === 'heading').map((b: N) => b.attrs.level);

describe('heading levels 7–10', () => {
  it('offers ten levels, with a built-in style each', () => {
    expect(MAX_HEADING_LEVEL).toBe(10);
    expect(HEADING_STYLE_OVERRIDES).toHaveLength(10);
    const sheet = builtinStyleSheet();
    for (let level = 7; level <= 10; level++) {
      expect(resolveStyle(sheet, `Heading ${level}`).text.fontSizePt).toBe(12);
    }
  });

  it('round-trips through ODF', async () => {
    const bytes = await buildOdt(doc, margins, 'portrait');
    const xml = strFromU8(unzipSync(bytes)['content.xml']);
    expect(xml).toContain('text:outline-level="10"');
    expect(levels(importOdt(bytes).content as N)).toEqual([1, 6, 7, 8, 9, 10]);
  });

  it('round-trips through DOCX', async () => {
    const bytes = await buildDocx(doc, margins, 'portrait');
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']);
    expect(xml).toContain('w:val="Heading10"');
    expect(levels(importDocx(bytes).content as N)).toEqual([1, 6, 7, 8, 9, 10]);
  });

  const schema = getSchema(extensions);
  const look: HtmlLook = { vars: () => null, body: { fontFamily: 'Arial', fontSize: '12pt' }, headings: { 10: { fontFamily: 'Arial', fontSize: '9pt', fontWeight: '700', color: 'red' } } };

  it('go through an HTML file as headings any reader knows', () => {
    const html = htmlDocument(schema.nodeFromJSON(doc), look, { title: 'T', lang: 'en', rtl: false });
    const page = new DOMParser().parseFromString(html, 'text/html');
    expect(page.querySelector('h7, h8, h9, h10')).toBeNull();
    const deepest = page.querySelector<HTMLElement>('[role="heading"][aria-level="10"]')!;
    expect(deepest.style.fontSize).toBe('9pt');
    expect(levels(textFileContent(new TextEncoder().encode(html), 'html', schema))).toEqual([1, 6, 7, 8, 9, 10]);
  });

  it('are read from Word\'s own HTML and keep a web page\'s block layout', () => {
    const el = document.createElement('div');
    el.innerHTML = localPastedHtml('<p class=MsoHeading8>a</p><h7 align="center" style="margin-left: 2cm">b</h7><div role="heading" aria-level="9">c</div>');
    expect([...el.children].map((c) => c.tagName)).toEqual(['H8', 'H7', 'H9']);
    const h7 = el.children[1] as HTMLElement;
    expect([h7.style.textAlign, h7.getAttribute('data-indent')]).toEqual(['center', '2']);
  });

  it('take a table style\'s text like the levels above', () => {
    const css = tableStyleCss({ T: { name: 'T', wholeTable: { text: { bold: true } }, regions: {} } as N });
    for (const l of levels(doc)) expect(css).toMatch(new RegExp(`\\bh${l}\\b`));
  });
});
