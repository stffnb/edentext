// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A paragraph style's own rule line (Word's w:pBdr, ODF fo:border-*) and the gap it keeps
// to the text (w:space / fo:padding). Both live in the style registry, not on the block.
import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { styleCss } from '../../src/lib/styles/styleSheet';
import { Editor } from '@tiptap/core';
import { zoneExtensions } from '../../src/lib/editor/extensions';
import { blockInk } from '../../src/lib/editor/extensions/autoInk';
import { inkClass } from '../../src/lib/utils/color';
import { AUTO_LINE_ON_DARK, autoDiagonal, diagonalBackground } from '../../src/lib/editor/extensions/tableCellBorders';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type N = any;

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const styles = (pBdr: string) => `<?xml version="1.0"?><w:styles xmlns:w="${W}">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/>
    <w:pPr>${pBdr}</w:pPr></w:style>
</w:styles>`;

const doc = `<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body>
  <w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Heading</w:t></w:r></w:p>
</w:body></w:document>`;

const imported = (pBdr: string) =>
  importDocx(zipSync({ 'word/document.xml': strToU8(doc), 'word/styles.xml': strToU8(styles(pBdr)) })).styles.paragraph['Title'].para;

describe('a paragraph style’s rule line', () => {
  const rule = '<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="4" w:color="4F81BD"/></w:pBdr>';

  it('is read from the style, not only from direct formatting', () => {
    const para = imported(rule);
    expect(para.borderBottom).toBe('1pt solid #4F81BD');
    expect(para.borderTop).toBeUndefined();
    expect(para.borderPadding).toBe(4);
  });

  it('keeps no padding where it draws no rule', () => {
    expect(imported('').borderBottom).toBeUndefined();
    expect(imported('<w:pBdr><w:bottom w:val="nil"/></w:pBdr>').borderPadding).toBeUndefined();
  });

  it('round-trips through an ODF export as fo:border + fo:padding on that side', async () => {
    const res = importDocx(zipSync({ 'word/document.xml': strToU8(doc), 'word/styles.xml': strToU8(styles(rule)) }));
    const bytes = await buildOdt(
      res.content as N, { top: 2, bottom: 2, left: 2, right: 2 }, 'portrait',
      undefined, null, 'A4', res.styles,
    );
    const xml = strFromU8(unzipSync(bytes)['styles.xml']);
    expect(xml).toContain('fo:border-bottom="1pt solid #4F81BD"');
    expect(xml).toContain('fo:padding-bottom="4pt"');
    expect(xml).not.toContain('fo:padding-top');

    const back = importOdt(bytes).styles.paragraph['Title'].para;
    expect(back.borderBottom).toBe('1pt solid #4F81BD');
    expect(back.borderPadding).toBe(4);
  });

  it('starts where a hanging first line does, as LibreOffice draws it', () => {
    const hang = '<w:ind w:left="1134" w:hanging="567"/>';
    const sheet = importDocx(zipSync({ 'word/document.xml': strToU8(doc), 'word/styles.xml': strToU8(styles(rule + hang)) })).styles;
    const css = styleCss(sheet).split('\n\n').find((r) => r.includes('[data-style="Title"]'))!;
    expect(css).toContain('--box-hang: calc(min(0px, var(--indent-first, 0px), var(--item-hang, 0px)) - var(--box-out, 0px))');
    expect(css).toContain('margin-inline-start: calc(var(--sec-inset-start, 0px) + var(--ind, 0px) + var(--box-hang, 0px))');
    // A unitless 0 in that calc() would void the whole padding shorthand, the rule's gap with it.
    expect(css).toContain('--pad-left: 0px');
    expect(css).toContain('padding-bottom: 4pt');
    expect(css).toContain('padding-inline: calc(var(--pad-start, 0px) - var(--box-hang, 0px) - var(--box-out, 0px)) var(--pad-end, 0px)');
  });

  // allBlack paints the sheet dark: a rule in plain black is an automatic line, drawn in the
  // text's colour there, while a coloured one keeps its colour; the light rule stays as it is.
  it('in plain black follows the page text in the allBlack theme only', () => {
    const black = importDocx(zipSync({ 'word/document.xml': strToU8(doc), 'word/styles.xml': strToU8(styles('<w:pBdr><w:bottom w:val="single" w:sz="4" w:color="000000"/></w:pBdr>')) })).styles;
    const rules = styleCss(black).split('\n\n').filter((r) => r.includes('[data-style="Title"]'));
    expect(rules.find((r) => r.startsWith('.paper'))).toContain('border-bottom: 1px solid #000000');
    expect(rules.find((r) => r.startsWith('[data-theme="allBlack"]'))).toContain('border-bottom-color: var(--color-auto-line)');
    const blue = importDocx(zipSync({ 'word/document.xml': strToU8(doc), 'word/styles.xml': strToU8(styles(rule)) })).styles;
    expect(styleCss(blue)).not.toContain('allBlack');
  });
});

describe('a cell diagonal in plain black', () => {
  it('comes in a light copy for the allBlack theme, the page text colour global.css names', () => {
    const css = readFileSync(join(__dirname, '../../src/styles/global.css'), 'utf8');
    const block = css.slice(css.indexOf('[data-theme="allBlack"] {'));
    expect(block.match(/--color-page-text: (#[0-9a-f]{6})/i)?.[1].toUpperCase()).toBe(AUTO_LINE_ON_DARK);
    const svg = (v: string | null) => decodeURIComponent(v ?? '');
    expect(svg(autoDiagonal('0.5pt solid #000000', '1pt dashed #FF0000'))).toContain(`stroke='${AUTO_LINE_ON_DARK}'`);
    expect(svg(autoDiagonal('0.5pt solid #000000', '1pt dashed #FF0000'))).toContain("stroke='#FF0000'");
    expect(autoDiagonal(null, '1pt solid #FF0000')).toBeNull();
    // The saved look is untouched: the cell's own background keeps black.
    expect(svg(diagonalBackground('0.5pt solid #000000', null))).toContain("stroke='#000000'");
  });
});

// A file or a paste names a colour; only a colour may reach CSS, never a rule's end or a URL.
describe('hostile style values', () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" '
    + 'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" '
    + 'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
  const bad = (n: number) => `#0}body{background:url(//e.invalid/${n})`;
  const odt = zipSync({
    'styles.xml': strToU8(`<?xml version="1.0"?><office:document-styles ${NS}><office:styles>
      <style:style style:name="Standard" style:family="paragraph"/>
      <style:style style:name="Ruled" style:family="paragraph"><style:paragraph-properties fo:border="1pt solid ${bad(1)}"/></style:style>
      </office:styles></office:document-styles>`),
    'content.xml': strToU8(`<?xml version="1.0"?><office:document-content ${NS}><office:automatic-styles>
      <style:style style:name="C1" style:family="table-cell"><style:table-cell-properties fo:background-color="red;background-image:url(//e.invalid/2)" fo:border="1pt solid ${bad(3)}"/></style:style>
      <style:style style:name="P1" style:family="paragraph" style:parent-style-name="Ruled"><style:paragraph-properties fo:border-top="2pt solid ${bad(4)}"/></style:style>
      </office:automatic-styles><office:body><office:text>
      <text:p text:style-name="P1">a</text:p>
      <table:table table:name="T"><table:table-column/><table:table-row><table:table-cell table:style-name="C1"><text:p>b</text:p></table:table-cell></table:table-row></table:table>
      </office:text></office:body></office:document-content>`),
  });
  const paste = '<p data-bg="red;background:url(//e.invalid/5)">c <span style="color: red; text-decoration-color: blue">d</span></p>'
    + '<table><tr><td style="background-color: red; background-image: url(//e.invalid/6)"><p>e</p></td></tr></table>';

  it('reach neither the stylesheet nor the rendered document', () => {
    const res = importOdt(odt);
    expect(styleCss(res.styles)).not.toContain('e.invalid');
    for (const content of [res.content, paste]) {
      const editor = new Editor({ extensions: zoneExtensions(), content: content as N });
      expect(editor.getHTML()).not.toContain('e.invalid');
      editor.destroy();
    }
  });
});

// The class naming the ink that reads on a fill (editor.css .ink-dark) follows every edit and
// stays out of the document's own HTML.
describe('a font colour', () => {
  const inks = (n: N, out: string[] = []): string[] => {
    if (n.type === 'text') out.push(`${n.text} ${n.marks?.find((m: N) => m.type === 'textStyle')?.attrs.color ?? '-'}`);
    for (const c of n.content ?? []) inks(c, out);
    return out;
  };
  // Explicit black stays black on a dark fill, automatic text does not: the two are told apart.
  it('of plain black is kept where the style is automatic, and none is stated where the file states none', async () => {
    const r = (text: string, color?: string) => `<w:r><w:rPr>${color ? `<w:color w:val="${color}"/>` : ''}</w:rPr><w:t>${text}</w:t></w:r>`;
    const p = (style: string) => `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr>${r('none')}${r('black', '000000')}${r('auto', 'auto')}</w:p>`;
    const read = importDocx(zipSync({
      'word/document.xml': strToU8(`<w:document xmlns:w="${W}"><w:body>${p('Normal')}${p('Ink')}</w:body></w:document>`),
      'word/styles.xml': strToU8(`<w:styles xmlns:w="${W}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
        <w:style w:type="paragraph" w:styleId="Ink"><w:name w:val="Ink"/><w:rPr><w:color w:val="000000"/></w:rPr></w:style></w:styles>`),
    }));
    const kept = ['none -', 'black #000000', 'auto -', 'noneblack -', 'auto auto'];
    expect(inks(read.content)).toEqual(kept);
    const margins = { top: 2, bottom: 2, left: 2, right: 2 };
    const docx = await buildDocx(read.content as N, margins, 'portrait', undefined, undefined, undefined, read.styles);
    const odt = await buildOdt(read.content as N, margins, 'portrait', undefined, undefined, undefined, read.styles);
    expect(inks(importDocx(docx).content)).toEqual(kept);
    expect(inks(importOdt(odt).content)).toEqual(kept);
  });
});

describe('the automatic ink on a fill', () => {
  const p = (text: string, fill: string | null, mark?: string): N => ({ type: 'paragraph', attrs: { backgroundColor: fill },
    content: [{ type: 'text', text }, ...(mark ? [{ type: 'text', text: ' marked', marks: [{ type: 'highlight', attrs: { color: mark } }] }] : [])] });
  const open = (content: N) => new Editor({ extensions: zoneExtensions(), content });
  const inks = (e: Editor) => [...e.view.dom.querySelectorAll('.ink-dark, .ink-light')].map((el) => `${el.className}:${el.textContent}`);

  it('is black on a light fill and light on a dark one, and follows edits and undo', () => {
    const e = open({ type: 'doc', content: [p('plain', null, '#FFFF99'), p('light', '#DDEBF7', '#1F3864'), p('dark', '#1F3864'), p('bare', null)] });
    expect(inks(e)).toEqual(['ink-dark: marked', 'ink-dark:light marked', 'ink-light: marked', 'ink-light:dark']);
    const steps: (() => unknown)[] = [
      () => e.view.dispatch(e.state.tr.insertText('x', 3)),
      () => e.chain().setTextSelection({ from: 2, to: 4 }).toggleHighlight({ color: '#1F3864' }).run(),
      () => e.view.dispatch(e.state.tr.split(20)),
      () => e.view.dispatch(e.state.tr.join(e.state.doc.child(0).nodeSize)),
      () => e.view.dispatch(e.state.tr.setNodeAttribute(0, 'backgroundColor', '#FFFFFF')),
      () => e.view.dispatch(e.state.tr.insert(0, e.state.doc.child(1))),
      () => e.view.dispatch(e.state.tr.delete(0, e.state.doc.child(0).nodeSize)),
      () => e.view.dispatch(e.state.tr.insertText('y', 1).insertText('z', e.state.doc.content.size)),
      ...Array.from({ length: 6 }, () => () => (e.commands as N).undo?.()),
    ];
    for (const step of steps) {
      step();
      const fresh = open(e.getJSON());
      expect(inks(e)).toEqual(inks(fresh));
      fresh.destroy();
    }
    expect(e.getHTML()).not.toContain('ink-');
    e.destroy();
  });

  it('of a style gives way to the fill a block states itself', () => {
    const css = styleCss({ paragraph: { Dark: { name: 'Dark', type: 'paragraph', para: { backgroundColor: '#1F3864' }, text: {} } } } as N);
    expect(css).toMatch(/^\.paper \.tiptap \[data-style="Dark"\]:not\(\.ink-dark, \.ink-light, \.ink-none\) \{\s+--color-page-text: var\(--ink-light\)/m);
    expect([blockInk('transparent'), blockInk(null)]).toEqual(['ink-none', '']);
  });

  it('counts how much of the sheet shows through', () => {
    expect([1, 0.4, 0].map((o) => inkClass('#1F3864', o))).toEqual(['ink-light', 'ink-light white-sheet-ink-dark', '']);
  });
});
