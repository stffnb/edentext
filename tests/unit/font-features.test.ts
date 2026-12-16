// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fontFileFeatures } from '../../src/lib/fonts/fontFeatureSupport';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import { Editor } from '@tiptap/core';
import { importOdt } from '../../src/lib/import/odt';
import { buildOdt } from '../../src/lib/export/odt';
import { importDocx } from '../../src/lib/import/docx';
import { buildDocx } from '../../src/lib/export/docx';
import { extensions } from '../../src/lib/editor/extensions';
import { formatLosses } from '../../src/lib/export/formatLosses';
import { builtinStyleSheet, resolveStyle, styleCss } from '../../src/lib/styles/styleSheet';
import { featuresFromW14, featuresToW14, normalizeFeatures, parseFeatures, splitFontName } from '../../src/lib/utils/fontFeatures';

type N = { type: string; text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: N[] };
const runs = (doc: N): N[] => (doc.type === 'text' ? [doc] : (doc.content ?? []).flatMap(runs));
const ts = (doc: N, text: string) => runs(doc).find((r) => r.text === text)?.marks?.find((m) => m.type === 'textStyle')?.attrs ?? {};
const docOf = (...r: [string, Record<string, unknown>][]) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: r.map(([text, attrs]) => ({ type: 'text', text, marks: [{ type: 'textStyle', attrs }] })) }],
});

const ODF_NS = ['office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"', 'style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"',
  'text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"', 'fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"',
  'svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"'].map((n) => `xmlns:${n}`).join(' ');

describe('OpenType features', () => {
  it('keeps one stored spelling, whatever form a file or the dialog uses', () => {
    expect(normalizeFeatures('ss01&+onum&liga=0&lang=de&kern&salt=1&cv01=3')).toBe('-liga&onum&ss01&cv01=3&salt');
    expect(normalizeFeatures('')).toBeNull();
    expect(splitFontName('Liberation Serif:onum&-kern')).toEqual({ family: 'Liberation Serif', features: 'onum', kerning: false });
    expect(splitFontName('Arial')).toEqual({ family: 'Arial', features: null, kerning: null });
  });

  it('reads the features LibreOffice writes into the font name', () => {
    // The shape LibreOffice 26.2 saves (probed): the name in fo:font-family, no font face.
    const odt = zipSync({ 'content.xml': strToU8(`<office:document-content ${ODF_NS}><office:automatic-styles>`
      + `<style:style style:name="T1" style:family="text"><style:text-properties fo:font-family="&apos;Liberation Serif:dlig&amp;onum&amp;-liga&apos;"/></style:style>`
      + `<style:style style:name="T2" style:family="text"><style:text-properties style:font-name="DejaVu Sans:tnum&amp;ss01&amp;-kern"/></style:style>`
      + `</office:automatic-styles><office:body><office:text><text:p><text:span text:style-name="T1">a</text:span><text:span text:style-name="T2">b</text:span></text:p>`
      + `</office:text></office:body></office:document-content>`) });
    const doc = importOdt(odt).content as N;
    expect(ts(doc, 'a')).toMatchObject({ fontFeatures: '-liga&dlig&onum' });
    expect(ts(doc, 'a').fontFamily ?? null).toBeNull();
    expect(ts(doc, 'b')).toMatchObject({ fontFamily: 'DejaVu Sans', fontFeatures: 'tnum&ss01', kerning: false });
  });

  it('gives the runs what LibreOffice moved onto the paragraph', () => {
    // LibreOffice's own save of a paragraph whose runs all share the features (probed).
    const odt = zipSync({ 'content.xml': strToU8(`<office:document-content ${ODF_NS}><office:automatic-styles>`
      + `<style:style style:name="P1" style:family="paragraph" style:parent-style-name="Standard"><style:text-properties style:font-name="Times New Roman:-liga&amp;dlig&amp;onum"/></style:style>`
      + `</office:automatic-styles><office:body><office:text><text:p text:style-name="P1">office 1234</text:p></office:text></office:body></office:document-content>`) });
    expect(ts(importOdt(odt).content as N, 'office 1234')).toMatchObject({ fontFeatures: '-liga&dlig&onum' });
  });

  it('keeps a named style\'s features in both formats and draws them', async () => {
    const sheet = builtinStyleSheet();
    sheet.paragraph.Standard.text = { ...sheet.paragraph.Standard.text, fontFeatures: 'onum&ss02' };
    sheet.paragraph['Heading 1'].text = { ...sheet.paragraph['Heading 1'].text, fontFeatures: '-liga' };
    expect(styleCss(sheet)).toContain('font-feature-settings: "onum" 1, "ss02" 1');
    const doc = { type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'H' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'p' }] }] };
    const odt = importOdt(await buildOdt(doc as never, undefined, undefined, undefined, undefined, undefined, sheet));
    const docx = importDocx(await buildDocx(doc as never, undefined, undefined, undefined, undefined, undefined, sheet));
    for (const back of [odt.styles, docx.styles]) {
      expect(back.paragraph.Standard.text.fontFeatures).toBe('onum&ss02');
      // Word merges a style's w14 elements with its parent's, so DOCX adds Standard's.
      expect(parseFeatures(resolveStyle(back, 'Heading 1').text.fontFeatures).get('liga')).toBe(0);
      expect(back.paragraph.Standard.text.fontFamily).toBe('Liberation Serif');
    }
    expect([ts(odt.content as N, 'p').fontFeatures ?? null, ts(docx.content as N, 'p').fontFeatures ?? null]).toEqual([null, null]);
  });

  it('carries what both formats can say across them, and loses the rest as documented', async () => {
    const all = '-liga&dlig&calt&onum&tnum&smcp&ss02&salt=2';
    const viaDocx = importDocx(await buildDocx(importOdt(await buildOdt(docOf(['x', { fontFeatures: all }]) as never)).content as never)).content as N;
    // smcp becomes Word's small capitals, salt has no DOCX element; Word's ligature set
    // states the contextual ones the font draws anyway.
    expect(ts(viaDocx, 'x')).toMatchObject({ fontFeatures: '-liga&clig&dlig&calt&onum&tnum&ss02', caps: 'smallCaps' });
    const viaOdt = importOdt(await buildOdt(importDocx(await buildDocx(docOf(['y', { fontFeatures: '-clig&hlig&lnum&pnum&ss20' }]) as never)).content as never)).content as N;
    // The save says so where DOCX drops one, and only there.
    expect(formatLosses(docOf(['x', { fontFeatures: all }]) as never, 'docx')).toEqual(['fontFeatures']);
    expect(formatLosses(docOf(['x', { fontFeatures: '-liga&smcp&ss01' }]) as never, 'docx')).toEqual([]);
    expect(formatLosses(docOf(['x', { fontFeatures: all }]) as never, 'odt')).toEqual([]);
    expect(ts(viaOdt, 'y')).toMatchObject({ fontFeatures: 'liga&-clig&hlig&lnum&pnum&ss20' });
  });

  it('writes the w14 elements in schema order, declared ignorable', async () => {
    const xml = strFromU8(unzipSync(await buildDocx(docOf(['z', { fontFeatures: 'ss03&onum&dlig&calt&tnum', textGlow: { color: '#FF0000', alpha: 1, radiusPt: 3 } }]) as never))['word/document.xml']);
    const order = ['glow', 'ligatures', 'numForm', 'numSpacing', 'stylisticSets', 'cntxtAlts'].map((n) => xml.indexOf(`<w14:${n}`));
    expect(order.every((i, k) => i > 0 && (k === 0 || i > order[k - 1]))).toBe(true);
    expect(xml).toContain('w14:ligatures w14:val="standardContextualDiscretional"');
    expect(xml).toMatch(/mc:Ignorable="[^"]*\bw14\b/);
  });

  it('maps Word\'s ligature sets both ways', () => {
    for (const v of ['none', 'standard', 'contextualHistorical', 'standardDiscretional', 'all']) {
      expect(featuresToW14(featuresFromW14({ ligatures: v })).ligatures).toBe(v);
    }
    expect(featuresFromW14({ stylisticSets: [1, 12], cntxtAlts: true, numForm: 'oldStyle' })).toBe('calt&onum&ss01&ss12');
  });

  it('reads which features a font file has', () => {
    const has = (f: string) => fontFileFeatures(new Uint8Array(readFileSync(`src/assets/fonts/${f}`)));
    expect([...has('Carlito-Regular.ttf')!]).toEqual(expect.arrayContaining(['liga', 'calt', 'onum', 'tnum', 'frac', 'ss01', 'kern']));
    expect(has('LiberationSerif-Regular.ttf')!.has('onum')).toBe(false);
    expect(has('EdenSymbols.woff2')).toBeNull();
  });

  it('sets a feature on each run, keeping the others and a style\'s, in one undo step', async () => {
    const { open, select } = await import('../trackChangesCases');
    const { setShownFeatures, shownFeatures } = await import('../../src/lib/editor/shownFormat');
    const { setStyleSheet, styleSheet } = await import('../../src/lib/styles/sheet.svelte');
    const was = styleSheet();
    const sheet = builtinStyleSheet();
    sheet.paragraph.Figures = { name: 'Figures', parent: 'Standard', next: null, para: {}, text: { fontFeatures: 'onum' } };
    setStyleSheet(sheet);
    try {
      const e = open({ type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'aa', marks: [{ type: 'textStyle', attrs: { fontFeatures: 'dlig' } }] }, { type: 'text', text: 'bb' }] },
        { type: 'paragraph', attrs: { styleName: 'Figures' }, content: [{ type: 'text', text: 'cc' }] }] });
      const own = () => [e.state.doc.child(0).child(0), e.state.doc.child(0).child(1), e.state.doc.child(1).child(0)]
        .map((n) => n.marks.find((m) => m.type.name === 'textStyle')?.attrs.fontFeatures ?? null);
      select(e, 1, 9);
      expect(shownFeatures(e.state)).toEqual(new Map([['dlig', undefined], ['onum', undefined]]));
      e.chain().command(setShownFeatures({ tnum: 1 })).run();
      expect(own()).toEqual(['dlig&tnum', 'tnum', 'onum&tnum']);
      expect(shownFeatures(e.state).get('tnum')).toBe(1);
      e.commands.undo();
      expect(own()).toEqual(['dlig', null, null]);
      // Clearing the style's own feature writes it off; a reset leaves the style's.
      select(e, 7, 9);
      e.chain().command(setShownFeatures({ onum: null })).run();
      expect(own()[2]).toBe('-onum');
      e.chain().command(setShownFeatures(null)).run();
      expect([own()[2], shownFeatures(e.state).get('onum')]).toEqual([null, 1]);
      e.destroy();
    } finally { setStyleSheet(was); }
  });

  it('draws the features on the run and reads them back from a paste', () => {
    const editor = new Editor({ extensions, content: docOf(['q', { fontFeatures: 'onum&-liga' }]) });
    const html = editor.getHTML();
    expect(html).toMatch(/font-feature-settings: &quot;liga&quot; 0, &quot;onum&quot;/);
    editor.commands.setContent(html);
    expect(ts(editor.getJSON() as N, 'q').fontFeatures).toBe('-liga&onum');
    editor.destroy();
  });
});
