// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The western/asian font pair: a run, a paragraph and a style each carry both fonts,
// rendered as two variables that inherit on their own, so a run naming one keeps the
// other from its paragraph.
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { TextStyle } from '@tiptap/extension-text-style';
import { FontFamily } from '../../src/lib/editor/extensions/fontFamily';
import { BlockFontSize } from '../../src/lib/editor/extensions/blockFontSize';
import { builtinStyleSheet, setFontClasses, textDeclarations, naturalLinePt, type FontClass } from '../../src/lib/styles/styleSheet';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { uniformFont } from '../../src/lib/utils/selectionFormat';
import { isAsianFont } from '../../src/lib/components/ribbon/fontList.svelte';
import { TextSelection } from '@tiptap/pm/state';

type N = any;

// Destroyed after each test, or the DOM observer fires after jsdom is gone.
const editors: Editor[] = [];
afterEach(() => { while (editors.length) editors.pop()!.destroy(); });

function makeEditor(content: N) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const editor = new Editor({ element: el, extensions: [Document, Paragraph, Text, TextStyle, FontFamily, BlockFontSize], content });
  editors.push(editor);
  return editor;
}

const run = (text: string, attrs: Record<string, string>): N =>
  ({ type: 'text', text, marks: [{ type: 'textStyle', attrs }] });
const doc = (...content: N[]): N => ({ type: 'doc', content: [{ type: 'paragraph', content }] });

describe('font pair rendering', () => {
  it('sets only the variable a run names', () => {
    const ed = makeEditor(doc(run('漢字', { fontFamilyAsian: 'Yu Mincho' })));
    const style = ed.view.dom.querySelector('span')!.getAttribute('style')!;
    expect(style).toContain('--font-asian: "Yu Mincho"');
    expect(style).not.toContain('--font-west:');
    expect(style).toContain('font-family: var(--font-space,) var(--font-west), "Yu Mincho", var(--font-tail)');
  });

  it('gives a run in a face off the default its own natural line', () => {
    const ed = makeEditor(doc(run('tall', { fontFamily: 'Verdana' }), run('plain', { fontFamily: 'Times New Roman' })));
    const [tall, plain] = [...ed.view.dom.querySelectorAll('span')].map((s) => s.getAttribute('style')!);
    expect(tall).toContain('--natural-line: 1.2153');
    expect(plain).not.toContain('--natural-line');
  });

  it('sets a single line in the twips LibreOffice gives its stand-in face (probed)', () => {
    const tw = (family: string | undefined, pt: number) => Math.round(naturalLinePt(family, pt) * 20);
    expect([tw('Carlito', 11), tw('Calibri', 15.5), tw('Calibri', 18), tw('Carlito', 30)]).toEqual([269, 379, 440, 733]);
    expect([tw(undefined, 10), tw('Liberation Serif', 12), tw('Liberation Serif', 30)]).toEqual([231, 276, 691]);
    expect([tw('Arial', 10), tw('Liberation Sans', 18)]).toEqual([230, 414]);
  });

  it('parses its own spans back into both attrs', () => {
    const ed = makeEditor(doc(run('mixed 漢字', { fontFamily: 'Arial', fontFamilyAsian: 'SimSun' })));
    const html = ed.getHTML();
    const back = makeEditor(html).getJSON().content![0].content![0].marks[0].attrs;
    expect(back).toMatchObject({ fontFamily: 'Arial', fontFamilyAsian: 'SimSun' });
  });

  it('reads a foreign font-family as the western font', () => {
    const ed = makeEditor('<p><span style="font-family: Georgia, serif">x</span></p>');
    expect(ed.getJSON().content![0].content![0].marks[0].attrs).toMatchObject({ fontFamily: 'Georgia', fontFamilyAsian: null });
  });

  it('carries the paragraph mark pair', () => {
    const ed = makeEditor({ type: 'doc', content: [{ type: 'paragraph', attrs: { fontFamilyAsian: 'SimHei' }, content: [{ type: 'text', text: 'x' }] }] });
    const p = ed.view.dom.querySelector('p')!;
    expect(p.getAttribute('data-block-font-family-asian')).toBe('SimHei');
    expect(makeEditor(ed.getHTML()).getJSON().content![0].attrs!.fontFamilyAsian).toBe('SimHei');
  });

  it('names a run\'s own fonts first in its font-family, for HTML copied out', () => {
    const ed = makeEditor(doc(run('mixed 漢字', { fontFamily: 'Georgia', fontFamilyAsian: 'SimSun' })));
    expect(ed.view.dom.querySelector('span')!.getAttribute('style')).toContain('font-family: var(--font-space,) "Georgia", "SimSun", var(--font-serif)');
  });

  it('gives a style both variables and a sans tail for the heading font', () => {
    const decls = textDeclarations({ fontFamily: 'Arial', fontFamilyAsian: 'SimHei' });
    expect(decls).toContain("--font-west: 'Arial', 'Liberation Sans'");
    expect(decls).toContain('--font-tail: var(--font-heading)');
    expect(decls).toContain('--font-asian: "SimHei"');
  });

  // Word writes w:eastAsia="Times New Roman" into most files' defaults.
  it('leaves a western face named as the asian font out of the text of a missing western one', () => {
    const attrs = { fontFamily: 'Zqx Grotesk', fontFamilyAsian: 'Liberation Serif' };
    const family = (decls: string[]) => decls.find((d) => d.startsWith('font-family:'));
    expect(family(textDeclarations(attrs))).toBe(`font-family: var(--font-space,) "Zqx Grotesk", 'EdenText Latin Serif', var(--font-serif)`);
    expect(textDeclarations({ fontFamilyAsian: 'Liberation Serif' })).toContain('--font-asian: initial');
    expect(textDeclarations({ ...attrs, fontFamilyAsian: 'Malgun Gothic' })).toContain('--font-asian: "Malgun Gothic"');
    expect(makeEditor(makeEditor(doc(run('x', attrs))).getHTML()).getJSON().content![0].content![0].marks![0].attrs).toMatchObject(attrs);
  });

  it('sets a missing western font\'s letters in its stand-in, not in the asian font', () => {
    const family = (fontFamily: string) => textDeclarations({ fontFamily, fontFamilyAsian: 'SimSun' }).find((d) => d.startsWith('font-family:'));
    expect(family('Aptos')).toContain(`"Aptos", 'EdenText Latin Sans', "SimSun"`);
    expect(family('Garamond')).toContain(`"Garamond", 'EdenText Latin Serif', "SimSun"`);
    expect(family('Consolas')).toContain(`"Consolas", 'EdenText Latin Mono', "SimSun"`);
    // Bundled ones are never missing; an asian face sets its own letters.
    for (const f of ['Arial', 'Calibri', 'Georgia', 'SimHei', 'Malgun Gothic']) expect(family(f), f).not.toContain('EdenText Latin');
  });

  it('gives a fixed-pitch family a fixed-pitch tail', () => {
    for (const f of ['Liberation Mono', 'DejaVu Sans Mono', 'Courier New', 'Consolas', 'Lucida Console']) {
      expect(textDeclarations({ fontFamily: f }), f).toContain('--font-tail: var(--font-mono)');
    }
    expect(textDeclarations({ fontFamily: 'Liberation Mono' })).toContain("--font-west: 'Liberation Mono', 'Courier New'");
    expect(textDeclarations({ fontFamily: 'Monotype Corsiva' })).toContain('--font-tail: var(--font-serif)');
  });

  it('falls back by the class a file declares for a family unknown by name', async () => {
    setFontClasses({ 'Zqx Grotesk': 'sans', 'Zqx Code': 'mono', 'Andale Mono': 'serif' });
    expect(textDeclarations({ fontFamily: 'Zqx Grotesk' })).toContain('--font-tail: var(--font-heading)');
    expect(textDeclarations({ fontFamily: 'Zqx Code' })).toContain('--font-tail: var(--font-mono)');
    expect(textDeclarations({ fontFamily: 'Andale Mono' })).toContain('--font-tail: var(--font-mono)');
    setFontClasses(undefined);
    expect(textDeclarations({ fontFamily: 'Zqx Grotesk' })).toContain('--font-tail: var(--font-serif)');
    // Both files keep it; DOCX has no mono class LibreOffice reads, so that one falls back serif.
    const json = doc(...['Zqx Grotesk', 'Zqx Code', 'Zqx Antiqua'].map((f) => run(f, { fontFamily: f })));
    const styles = { ...builtinStyleSheet(), fontClasses: { 'Zqx Grotesk': 'sans', 'Zqx Code': 'mono' } as Record<string, FontClass> };
    expect(importOdt(await buildOdt(json, undefined, undefined, undefined, undefined, undefined, styles)).styles.fontClasses)
      .toEqual({ 'Zqx Grotesk': 'sans', 'Zqx Code': 'mono' });
    expect(importDocx(await buildDocx(json, undefined, undefined, undefined, undefined, undefined, styles)).styles.fontClasses)
      .toEqual({ 'Zqx Grotesk': 'sans' });
  });

  it('draws a face known as sans in one where the file does not say its class', () => {
    const tail = (f: string) => textDeclarations({ fontFamily: f }).find((d) => d.startsWith('--font-tail'));
    for (const f of ['Segoe UI', 'Aptos', 'Verdana']) expect(tail(f), f).toBe('--font-tail: var(--font-heading)');
    for (const f of ['Georgia', 'Garamond', 'Zqx Antiqua']) expect(tail(f), f).toBe('--font-tail: var(--font-serif)');
    setFontClasses({ Verdana: 'serif' });
    expect(tail('Verdana')).toBe('--font-tail: var(--font-serif)');
    setFontClasses({});
  });

  it('strokes bold in a face without one and sets a Chinese face\'s quotes full width', () => {
    const song = textDeclarations({ fontFamily: 'FangSong', fontFamilyAsian: '宋体', bold: true });
    expect(song).toContain('--bold-stroke: 0.025em');
    expect(song).toContain('font-weight: var(--bold-weight, 700)');
    expect(song).toContain(`--font-west: "FangSong", 'EdenText Quotes'`);
    const yahei = textDeclarations({ fontFamily: 'Arial', fontFamilyAsian: 'Microsoft YaHei' });
    expect(yahei).toContain('--bold-stroke: 0');
    expect(yahei).toContain("--font-west: 'Arial', 'Liberation Sans'");
  });
});

describe('font box', () => {
  it('knows the asian faces by name, script or region tag', () => {
    for (const f of ['SimSun', 'Yu Mincho', 'Malgun Gothic', '游明朝', 'Noto Sans CJK SC', 'Source Han Serif JP']) expect(isAsianFont(f), f).toBe(true);
    for (const f of ['Arial', 'Liberation Serif', 'Century Gothic', 'Franklin Gothic Medium']) expect(isAsianFont(f), f).toBe(false);
  });

  const select = (ed: Editor, from: number, to = from) =>
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, from, to)));

  it('shows the asian half for CJK text, the western one otherwise', () => {
    const ed = makeEditor(doc(run('Word', { fontFamily: 'Arial', fontFamilyAsian: 'SimHei' }), run('中文', { fontFamily: 'Arial', fontFamilyAsian: 'SimHei' })));
    select(ed, 1, 5);
    expect(uniformFont(ed.state)).toBe('Arial');
    select(ed, 5, 7);
    expect(uniformFont(ed.state)).toBe('SimHei');
    select(ed, 1, 7);
    expect(uniformFont(ed.state)).toBe('');
    select(ed, 7);
    expect(uniformFont(ed.state)).toBe('SimHei');
  });
});
