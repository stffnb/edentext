// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What a toolbar shows for the selection. Drives a real body editor, so the
// readers see the same state the ribbon does.
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import {
  DEFAULT_EDITOR_FONT, uniformFont, uniformFontSize, uniformLanguage, shownIndent, shownPara, hasAsianLanguage,
} from '../../src/lib/utils/selectionFormat';
import { shownEffect, shownEffects, shownRun, shownUnderline } from '../../src/lib/editor/shownFormat';
import type { EditorView } from '@tiptap/pm/view';
import { FrameSelection } from '../../src/lib/editor/frameSelection';
import { MultiRangeSelection } from '../../src/lib/editor/multiSelection';
import { CellSelection } from '@tiptap/pm/tables';
import { changeIndent } from '../../src/lib/components/formatCommands';
import { applyCase } from '../../src/lib/editor/changeCase';
import { listShows } from '../../src/lib/editor/extensions/listStyle';
import { closeGroup } from '../../src/lib/editor/undo';
import { fitPastedSlice } from '../../src/lib/editor/paste';
import { shownColor } from '../../src/lib/editor/styleToggle';

type N = any;

function makeEditor(content: N) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return new Editor({ element: el, extensions, content });
}

const run = (text: string, attrs?: N): N => ({
  type: 'text', text, ...(attrs ? { marks: [{ type: 'textStyle', attrs }] } : {}),
});

const doc = (...paras: N[]): N => ({ type: 'doc', content: paras });
const para = (attrs: N, ...content: N[]): N => ({ type: 'paragraph', attrs, content });

describe('uniformFont', () => {
  it('falls back to the editor default where no run sets one', () => {
    const editor = makeEditor(doc(para({}, run('plain'))));
    editor.commands.selectAll();
    expect(uniformFont(editor.state)).toBe(DEFAULT_EDITOR_FONT);
    editor.destroy();
  });

  it('reports one font across a selection and blanks a mixed one', () => {
    const editor = makeEditor(doc(para({}, run('aa', { fontFamily: 'Arial' }), run('bb', { fontFamily: 'Arial' }))));
    editor.commands.selectAll();
    expect(uniformFont(editor.state)).toBe('Arial');

    const mixed = makeEditor(doc(para({}, run('aa', { fontFamily: 'Arial' }), run('bb', { fontFamily: 'Georgia' }))));
    mixed.commands.selectAll();
    expect(uniformFont(mixed.state)).toBe('');
    editor.destroy();
    mixed.destroy();
  });
});

describe('uniformFontSize', () => {
  it('prefers a run size over the block size', () => {
    const editor = makeEditor(doc(para({ fontSize: '20pt' }, run('big', { fontSize: '9pt' }))));
    editor.commands.selectAll();
    expect(uniformFontSize(editor.state)).toBe('9pt');
    editor.destroy();
  });

  it('reads the block size for a run that carries none', () => {
    const editor = makeEditor(doc(para({ fontSize: '20pt' }, run('plain'))));
    editor.commands.selectAll();
    expect(uniformFontSize(editor.state)).toBe('20pt');
    editor.destroy();
  });
});

// The colour buttons show what the text shows: the run's own colour, else its styles'.
describe('shownColor', () => {
  it('is null without a colour, the colour with one, blank when mixed', () => {
    const none = makeEditor(doc(para({}, run('plain'))));
    none.commands.selectAll();
    expect(shownColor(none.state, 'color')).toBeNull();

    const one = makeEditor(doc(para({}, run('red', { color: '#ff0000' }))));
    one.commands.selectAll();
    expect(shownColor(one.state, 'color')).toBe('#ff0000');

    const two = makeEditor(doc(para({}, run('r', { color: '#ff0000' }), run('b', { color: '#0000ff' }))));
    two.commands.selectAll();
    expect(shownColor(two.state, 'color')).toBe('');
    none.destroy(); one.destroy(); two.destroy();
  });

  it.each([
    ['the paragraph style\'s colour', 'color', [], '#00AA00'],
    ['the character style\'s highlight', 'highlight', [{ type: 'charStyle', attrs: { name: 'Marked' } }], '#FFFF00'],
    ['the run\'s automatic colour over the style\'s', 'color', [{ type: 'textStyle', attrs: { color: 'auto' } }], null],
    ['the run\'s cleared highlight over the style\'s', 'highlight', [{ type: 'charStyle', attrs: { name: 'Marked' } }, { type: 'highlight', attrs: { color: 'transparent' } }], null],
    ['the run\'s own colour over the style\'s', 'color', [{ type: 'textStyle', attrs: { color: '#123456' } }], '#123456'],
  ] as const)('shows %s', async (_name, kind, marks, want) => {
    const { setStyleSheet, styleSheet } = await import('../../src/lib/styles/sheet.svelte');
    const { builtinStyleSheet } = await import('../../src/lib/styles/styleSheet');
    const was = styleSheet();
    const sheet = builtinStyleSheet();
    sheet.paragraph.Green = { name: 'Green', parent: 'Standard', next: null, para: {}, text: { color: '#00AA00' } };
    sheet.character = { ...sheet.character, Marked: { name: 'Marked', parent: null, next: null, para: {}, text: { highlight: '#FFFF00' } } };
    setStyleSheet(sheet);
    try {
      const e = makeEditor(doc({ type: 'paragraph', attrs: { styleName: 'Green' }, content: [{ type: 'text', text: 'text', marks }] }));
      e.commands.selectAll();
      expect(shownColor(e.state, kind)).toBe(want);
      e.commands.setTextSelection(2);
      expect(shownColor(e.state, kind)).toBe(want);
      e.destroy();
    } finally { setStyleSheet(was); }
  });

  // What a selection shows is kept per document and sheet; either one replaced counts at once.
  it('follows a changed style and a changed document', async () => {
    const { putStyle, setStyleSheet, styleSheet } = await import('../../src/lib/styles/sheet.svelte');
    const was = styleSheet();
    const green = (color: string) => ({ name: 'Green', parent: 'Standard', next: null, para: {}, text: { color } });
    try {
      putStyle(green('#00AA00'));
      const para = (text: string) => ({ type: 'paragraph', attrs: { styleName: 'Green' }, content: [{ type: 'text', text }] });
      const e = makeEditor(doc(para('one'), para('two')));
      e.commands.selectAll();
      expect(shownColor(e.state, 'color')).toBe('#00AA00');
      putStyle(green('#0000AA'));
      expect(shownColor(e.state, 'color')).toBe('#0000AA');
      e.chain().setTextSelection({ from: 6, to: 9 }).setColor('#AA0000').selectAll().run();
      expect(shownColor(e.state, 'color')).toBe('');
      expect(e.can().indentLess()).toBe(false);
      expect(e.can().indentMore()).toBe(true);
      e.destroy();
    } finally { setStyleSheet(was); }
  });
});

// The paragraph fields: the value a block is drawn with, its style's where it has none of
// its own (Caption lends 6pt above and below, Quotations 1cm at the left), undefined where the selected blocks differ.
describe('shown paragraph properties', () => {
  const item = (...content: N[]): N => ({ type: 'listItem', content });
  const inList = (...paras: N[]): N => doc({ type: 'bulletList', content: paras.map((p) => item(p)) });
  const cap = (attrs: N = {}): N => para({ styleName: 'Caption', ...attrs }, run('a'));
  const cases: [string, N, (v: EditorView) => unknown, unknown][] = [
    ['a style\'s space', inList(cap(), cap()), (v) => shownPara(v, 'spaceBefore', 0), 6],
    ['the same space, own and lent', inList(cap(), cap({ spaceBefore: 6 })), (v) => shownPara(v, 'spaceBefore', 0), 6],
    ['a lent space beside an own 0', inList(cap(), cap({ spaceBefore: 0 })), (v) => shownPara(v, 'spaceBefore', 0), undefined],
    ['two own spaces', inList(para({ spaceAfter: 12 }, run('a')), para({}, run('b'))), (v) => shownPara(v, 'spaceAfter', 0), undefined],
    ['no value anywhere', doc(para({}, run('a'))), (v) => shownPara(v, 'lineHeight', '1'), '1'],
    ['two line spacings', doc(para({ lineHeight: '1.5' }, run('a')), para({ lineHeight: '2' }, run('b'))), (v) => shownPara(v, 'lineHeight', '1'), undefined],
    ['a style\'s indent', doc(para({ styleName: 'Quotations' }, run('a'))), (v) => shownIndent(v, 'indent'), 1],
    ['characters at two sizes, in cm', doc(para({ indentChars: 2, fontSize: '12pt' }, run('a')), para({ indentChars: 2, fontSize: '24pt' }, run('b'))), (v) => shownIndent(v, 'indent'), undefined],
    ['characters at two sizes, counted', doc(para({ indentChars: 2, fontSize: '12pt' }, run('a')), para({ indentChars: 2, fontSize: '24pt' }, run('b'))), (v) => shownIndent(v, 'indent', 'chars'), 2],
  ];
  it.each(cases)('%s', (_name, content, read, want) => {
    const editor = makeEditor(content);
    editor.commands.selectAll();
    expect(read(editor.view)).toBe(want);
    editor.destroy();
  });

  it('an indent of 0 takes a style\'s away, and is no value of its own elsewhere', () => {
    const editor = makeEditor(doc(para({ styleName: 'Quotations' }, run('a')), para({ indent: 3 }, run('b'))));
    editor.commands.selectAll();
    editor.commands.setIndent(0);
    expect(shownIndent(editor.view, 'indent')).toBe(0);
    expect(editor.getJSON().content!.map((n) => n.attrs!.indent)).toEqual([0, null]);
    editor.destroy();
  });
});

describe('hasAsianLanguage', () => {
  it('finds an East Asian language on a run or a paragraph', () => {
    const plain = makeEditor(doc(para({}, run('aa', { lang: 'de-DE' }))));
    plain.commands.selectAll();
    expect(hasAsianLanguage(plain.state)).toBe(false);
    const byRun = makeEditor(doc(para({}, run('aa'), run('bb', { langAsian: 'ja-JP' }))));
    byRun.commands.selectAll();
    expect(hasAsianLanguage(byRun.state)).toBe(true);
    const byBlock = makeEditor(doc(para({ langAsian: 'zh-CN' }, run('aa'))));
    expect(hasAsianLanguage(byBlock.state)).toBe(true);
    for (const e of [plain, byRun, byBlock]) e.destroy();
  });
});

// The dialog's and the menus' fields show what the text shows as the toggles do: the run's
// own value or its off, else its character style's, paragraph style's or table region's;
// mixed where a styled and a plain run are selected together.
describe('shown run properties', () => {
  type Case = [string, (s: N) => unknown, N[], unknown, unknown];
  const cases: Case[] = [
    ['the style\'s line', (s) => shownUnderline(s), [], { style: 'dotted', color: '#FF0000', bold: true, words: false }, { style: '', color: '', bold: null, words: false }],
    ['the run\'s off of it', (s) => shownUnderline(s).style, [{ type: 'textStyle', attrs: { noUnderline: true } }], 'none', 'none'],
    ['the run\'s own line', (s) => shownUnderline(s), [{ type: 'underline', attrs: { lineStyle: 'wavy' } }], { style: 'wavy', color: null, bold: false, words: false }, { style: '', color: null, bold: false, words: false }],
    ['the style\'s small caps', (s) => shownRun(s, 'caps'), [], 'smallCaps', undefined],
    ['the run\'s case off', (s) => shownRun(s, 'caps'), [{ type: 'textStyle', attrs: { caps: false } }], false, false],
    ['the style\'s hidden text', (s) => shownRun(s, 'hidden'), [], true, undefined],
    ['the run showing it', (s) => shownRun(s, 'hidden'), [{ type: 'textStyle', attrs: { hidden: false } }], false, false],
    ['the style\'s outline as an effect', (s) => shownEffect(s), [], true, false],
    ['the run\'s outline off', (s) => shownEffect(s), [{ type: 'textStyle', attrs: { outline: false } }], false, false],
    ['the character style\'s relief', (s) => shownEffects(s).relief, [{ type: 'charStyle', attrs: { name: 'Raised' } }], 'engraved', null],
    ['the style\'s spacing and width', (s) => [shownRun(s, 'letterSpacing'), shownRun(s, 'textScale')], [], [2, 80], [undefined, undefined]],
    ['the style\'s superscript as a raise', (s) => shownRun(s, 'textPosition'), [], 'superscript', undefined],
    ['the character style\'s font and size', (s) => [uniformFont(s), uniformFontSize(s)], [{ type: 'charStyle', attrs: { name: 'Raised' } }], ['Liberation Mono', '9pt'], ['', '']],
    ['the character style\'s language', (s) => uniformLanguage(s), [{ type: 'charStyle', attrs: { name: 'Raised' } }], 'fr-FR', ''],
  ];
  it.each(cases)('shows %s', async (_name, read, marks, want, mixed) => {
    const { setStyleSheet, styleSheet } = await import('../../src/lib/styles/sheet.svelte');
    const { builtinStyleSheet } = await import('../../src/lib/styles/styleSheet');
    const was = styleSheet();
    const sheet = builtinStyleSheet();
    sheet.paragraph.Drawn = { name: 'Drawn', parent: 'Standard', next: null, para: {}, text: {
      underline: { style: 'dotted', color: '#FF0000', bold: true }, caps: 'smallCaps', hidden: true, outline: true,
      letterSpacingPt: 2, textScale: 80, vertAlign: 'superscript' } };
    sheet.character = { ...sheet.character, Raised: { name: 'Raised', parent: null, next: null, para: {},
      text: { relief: 'engraved', fontFamily: 'Liberation Mono', fontSizePt: 9, lang: 'fr-FR' } } };
    setStyleSheet(sheet);
    try {
      const e = makeEditor(doc({ type: 'paragraph', attrs: { styleName: 'Drawn' }, content: [{ type: 'text', text: 'text', marks }] },
        para({}, run('plain'))));
      e.commands.setTextSelection({ from: 1, to: 5 });
      expect(read(e.state)).toEqual(want);
      e.commands.setTextSelection(3);
      expect(read(e.state)).toEqual(want);
      e.commands.setTextSelection({ from: 1, to: 12 });
      expect(read(e.state)).toEqual(mixed);
      e.destroy();
    } finally { setStyleSheet(was); }
  });
});

// A character style's language is the language of its runs for every reader, not only the
// language box: spell check, AutoCorrect's quotes, hyphenation (the DOM's `lang`); a run's
// own language still wins over it.
describe('a character style\'s language', () => {
  it('reaches the spell check and the page, under a run\'s own', async () => {
    const { setStyleSheet, styleSheet } = await import('../../src/lib/styles/sheet.svelte');
    const { builtinStyleSheet } = await import('../../src/lib/styles/styleSheet');
    const { spellLangAt } = await import('../../src/lib/editor/extensions/spellCheck');
    const { codeForTag } = await import('../../src/lib/storage/documentLanguage');
    const was = styleSheet();
    const sheet = builtinStyleSheet();
    sheet.character = { ...sheet.character,
      English: { name: 'English', parent: null, next: null, para: {}, text: { lang: 'en-GB' } },
      Japanese: { name: 'Japanese', parent: null, next: null, para: {}, text: { langAsian: 'ja-JP' } } };
    setStyleSheet(sheet);
    try {
      const styled = (name: string, own?: N): N[] => [{ type: 'charStyle', attrs: { name } }, ...(own ? [{ type: 'textStyle', attrs: own }] : [])];
      const e = makeEditor(doc(para({ lang: 'de-DE' }, run('Haus '),
        { type: 'text', text: 'house', marks: styled('English') }, run(' '),
        { type: 'text', text: 'Maus', marks: styled('English', { lang: 'de-DE' }) })));
      const at = (word: string) => { let p = -1; e.state.doc.descendants((n, pos) => { if (n.text === word) p = pos; }); return p; };
      expect(spellLangAt(e.state, at('house'))).toBe(codeForTag('en-GB'));
      expect(spellLangAt(e.state, at('Maus'))).toBe(codeForTag('de-DE'));
      const langOfText = (word: string) => [...e.view.dom.querySelectorAll('[lang]')].reverse().find((el) => el.textContent === word)?.getAttribute('lang');
      expect(langOfText('house')).toBe('en-GB');
      expect(langOfText('Maus')).toBe('de-DE');
      e.commands.setTextSelection({ from: at('house'), to: at('house') + 5 });
      expect(hasAsianLanguage(e.state)).toBe(false);
      e.destroy();
      const j = makeEditor(doc(para({}, { type: 'text', text: 'aa', marks: styled('Japanese') })));
      j.commands.selectAll();
      expect(hasAsianLanguage(j.state)).toBe(true);
      j.destroy();
    } finally { setStyleSheet(was); }
  });
});

// The underline and strikethrough menus mark the shape the text shows, a style's included:
// true where every selected run shows it, null where only some do.
describe('shownLineShapes', () => {
  it('reads the strike of the run, its off and its character style', async () => {
    const { setStyleSheet, styleSheet } = await import('../../src/lib/styles/sheet.svelte');
    const { builtinStyleSheet } = await import('../../src/lib/styles/styleSheet');
    const { shownLineShapes } = await import('../../src/lib/editor/shownFormat');
    const was = styleSheet();
    const sheet = builtinStyleSheet();
    sheet.character = { ...sheet.character, Struck: { name: 'Struck', parent: null, next: null, para: {}, text: { strike: { style: 'double' } } } };
    setStyleSheet(sheet);
    try {
      const cs = { type: 'charStyle', attrs: { name: 'Struck' } };
      const e = makeEditor(doc(para({},
        { type: 'text', text: 'aaaa', marks: [cs] },
        { type: 'text', text: 'bbbb', marks: [cs, { type: 'strike', attrs: {} }] },
        { type: 'text', text: 'cccc', marks: [cs, { type: 'textStyle', attrs: { noStrike: true } }] },
        { type: 'text', text: 'dddd', marks: [{ type: 'underline', attrs: { lineStyle: 'wavy' } }] })));
      const at = (from: number, to: number) => { e.commands.setTextSelection({ from, to }); return shownLineShapes(e.state, 'strike'); };
      expect(at(1, 5)).toMatchObject({ double: true, solid: false });
      expect(at(5, 9)).toMatchObject({ double: false, solid: true });
      expect(at(9, 13)).toMatchObject({ double: false, solid: false });
      expect(at(1, 9)).toMatchObject({ double: null, solid: null, wavy: false });
      e.commands.setTextSelection({ from: 13, to: 17 });
      expect(shownLineShapes(e.state, 'underline')).toMatchObject({ wavy: true, solid: false });
      e.destroy();
    } finally { setStyleSheet(was); }
  });
});

// The pickers give the selection's own from/to back before they apply; of several ranges
// that is only the first.
describe('several ranges selected', () => {
  // jsdom has none, and a text box measures itself with one.
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  const cell = (t: string): N => ({ type: 'tableCell', content: [para({}, run(t))] });
  const table: N = { type: 'table', content: ['a', 'b', 'c'].map((r) => ({ type: 'tableRow', content: [cell(`${r}1`), cell(`${r}2`)] })) };
  const box = (t: string): N => ({ type: 'textBox', attrs: { width: 160, height: 60 }, content: [para({}, run(t))] });
  const at = (editor: Editor, type: string) => {
    const out: number[] = [];
    editor.state.doc.descendants((n, pos) => { if (n.type.name === type) out.push(pos); });
    return out;
  };
  const PICK: Record<string, (editor: Editor) => void> = {
    'a column': (editor) => { const c = at(editor, 'tableCell'); editor.commands.setCellSelection({ anchorCell: c[4], headCell: c[0] }); },
    'two frames': (editor) => editor.view.dispatch(editor.state.tr.setSelection(new FrameSelection(editor.state.doc, at(editor, 'textBox')))),
    'found text': (editor) => { const p = at(editor, 'paragraph'); editor.view.dispatch(editor.state.tr.setSelection(MultiRangeSelection.of(editor.state.doc, [p[0], p[p.length - 1]].map((x) => [x + 1, x + 3]))!)); },
  };
  const WANT: Record<string, string> = { 'a column': 'a1,b1,c1', 'two frames': 'x1,x2', 'found text': 'xx,zz' };

  for (const [what, pick] of Object.entries(PICK)) it(`${what}: a size, a shading, tab stops and a language reach each one`, () => {
    const editor = makeEditor(doc(para({}, run('xx')), table, para({}, run('o'), box('x1'), run('m'), box('x2')), para({}, run('zz'))));
    pick(editor);
    const { selection } = editor.state, { from, to } = selection;
    editor.chain().focus().setTextSelection({ from, to }).setFontSize('30pt').run();
    editor.chain().setTextSelection({ from, to }).setParagraphBackground('#ff0000').run();
    editor.chain().setTabStops([{ pos: 3, type: 'left' } as N]).setBlockLanguage('fr-FR').run();
    expect(editor.state.selection.eq(selection) || editor.state.selection.ranges.length === selection.ranges.length).toBe(true);
    const got: Record<string, string[]> = { size: [], shade: [], tabs: [], lang: [] };
    editor.state.doc.descendants((n) => {
      if (n.isText && n.marks.some((m) => m.attrs.fontSize === '30pt')) got.size.push(n.text!);
      // A frame's anchor paragraph counts as covered with it.
      if (!n.isTextblock || n.childCount > 1) return;
      if (n.attrs.backgroundColor) got.shade.push(n.textContent);
      if (n.attrs.tabStops) got.tabs.push(n.textContent);
      if (n.attrs.lang) got.lang.push(n.textContent);
    });
    for (const [key, texts] of Object.entries(got)) expect(texts.join(), key).toBe(WANT[what]);
    editor.destroy();
  });

  const J = (n: unknown) => JSON.stringify(n);
  const COMMANDS: [string, (e: Editor) => unknown][] = [
    ['alignment', (e) => e.commands.setTextAlign('center')],
    ['paragraph style', (e) => e.commands.setParagraphStyle('Quotations')],
    ['heading style', (e) => e.commands.setParagraphStyle('Heading 2')],
    ['character style', (e) => e.commands.setCharacterStyle('Emphasis')],
    ['line spacing', (e) => e.commands.setLineHeight('2')],
    ['space before', (e) => e.commands.setSpaceBefore(6)],
    ['space after', (e) => e.commands.setSpaceAfter(6)],
    ['indent step', (e) => changeIndent(e, 1)],
    ['indent left', (e) => e.commands.setIndent(2)],
    ['indent right', (e) => e.commands.setIndentRight(2)],
    ['first line', (e) => e.commands.setIndentFirst(1)],
    ['text direction', (e) => e.commands.setTextDirection('rtl')],
    ['drop cap', (e) => e.commands.setDropCap({ lines: 2 })],
    ['case', (e) => applyCase(e, 'upper')],
    ['clear formatting', (e) => e.commands.clearDirectFormatting()],
    ['bullets', (e) => e.commands.toggleBulletList()],
    ['numbering', (e) => e.commands.toggleOrderedList()],
    ['checklist', (e) => e.commands.toggleChecklist()],
  ];
  it.each(COMMANDS)('%s reaches every selected cell and no other', (_name, run) => {
    const drawn = (t: string): N => ({ type: 'tableCell', content: [para({ indentFirst: 0.5 }, { type: 'text', text: t, marks: [{ type: 'bold' }] }), para({}, { type: 'text', text: 'more' })] });
    const rows = ['a', 'b', 'c'].map((r) => ({ type: 'tableRow', content: [drawn(`${r}1`), drawn(`${r}2`)] }));
    const editor = makeEditor(doc(para({}, { type: 'text', text: 'xx' }), { type: 'table', content: rows }, para({}, { type: 'text', text: 'zz' })));
    const cells = () => { const out: string[] = []; editor.state.doc.descendants((n) => { if (n.type.name === 'tableCell') out.push(J(n.content.toJSON())); }); return out; };
    const was = cells(), whole = J(editor.getJSON());
    PICK['a column'](editor);
    run(editor);
    expect(cells().map((c, i) => c !== was[i])).toEqual([true, false, true, false, true, false]);
    expect(editor.state.selection).toBeInstanceOf(CellSelection);
    expect(editor.state.selection.ranges).toHaveLength(3);
    editor.commands.undo();
    expect(J(editor.getJSON())).toBe(whole);
    editor.destroy();
  });

  // Two rows of two cells and a third column nobody selects; one cell is empty, one has two paragraphs.
  it('lists over a block of cells: made, changed, styled, moved and taken off as one', () => {
    const plain = (...texts: string[]): N => ({ type: 'tableCell', content: texts.map((t) => (t ? para({}, { type: 'text', text: t }) : { type: 'paragraph' })) });
    const editor = makeEditor(doc({ type: 'table', content: [[plain('a'), plain(''), plain('n')], [plain('b', 'c'), plain('d'), plain('n')]].map((content) => ({ type: 'tableRow', content })) }, para({})));
    const c = at(editor, 'tableCell');
    editor.commands.setCellSelection({ anchorCell: c[0], headCell: c[4] });
    const lists = () => {
      const out: string[] = [];
      editor.state.doc.descendants((n) => {
        if (n.type.name !== 'tableCell') return true;
        const l = n.firstChild!, a = l.attrs;
        out.push(l.type.name === 'orderedList' ? `${a.start ?? 1}+${l.childCount}${a.listStyleType ?? ''}${a.indent ? '>' : ''}` : l.type.name === 'bulletList' ? `${a.bulletChar ?? '*'}${l.childCount}` : '-');
        return false;
      });
      return out.join(' ');
    };
    const undone = (run: () => unknown, want: string) => {
      const was = lists();
      run();
      expect(lists()).toBe(want);
      expect(editor.state.selection.ranges).toHaveLength(4);
      editor.commands.undo();
      expect(lists()).toBe(was);
      editor.commands.redo();
      expect(lists()).toBe(want);
      editor.commands.setCellSelection({ anchorCell: at(editor, 'tableCell')[0], headCell: at(editor, 'tableCell')[4] });
    };
    undone(() => editor.commands.toggleOrderedList(), '1+1 2+1 - 3+2 5+1 -');
    expect(listShows(editor.state, 'number')).toBe(true);
    undone(() => editor.commands.setOrderedListType('lower-alpha'), '1+1lower-alpha 2+1lower-alpha - 3+2lower-alpha 5+1lower-alpha -');
    undone(() => changeIndent(editor, 1), '1+1lower-alpha> 2+1lower-alpha> - 3+2lower-alpha> 5+1lower-alpha> -');
    undone(() => changeIndent(editor, -1), '1+1lower-alpha 2+1lower-alpha - 3+2lower-alpha 5+1lower-alpha -');
    undone(() => editor.chain().toggleBulletList().setBulletChar('–').run(), '–1 –1 - –2 –1 -');
    // One cell without a list: the button gives it one and leaves the others theirs.
    editor.commands.setCellSelection({ anchorCell: at(editor, 'tableCell')[1], headCell: at(editor, 'tableCell')[1] });
    { const { tr } = editor.state; closeGroup(tr); editor.view.dispatch(tr); }
    editor.commands.toggleBulletList();
    editor.commands.setCellSelection({ anchorCell: at(editor, 'tableCell')[0], headCell: at(editor, 'tableCell')[4] });
    expect(listShows(editor.state, 'bullet')).toBe(false);
    { const { tr } = editor.state; closeGroup(tr); editor.view.dispatch(tr); }
    undone(() => editor.commands.toggleBulletList(), '–1 *1 - –2 –1 -');
    undone(() => editor.commands.toggleBulletList(), '- - - - - -');
    editor.destroy();
  });
});

// Each numbering over a table's cells is a list of its own; what changes one leaves the other.
describe('numbered columns', () => {
  const table = (): N => ({ type: 'table', content: [4, 3, 2, 1].map((r) => ({ type: 'tableRow', content: [1, 2, 3].map((c) => ({ type: 'tableCell', content: [para({}, run(`${r}${c}`))] })) })) });
  const cellAt = (e: Editor, i: number) => { const all: number[] = []; e.state.doc.descendants((n, pos) => { if (n.type.name === 'tableCell') all.push(pos); }); return all[i]; };
  const caret = (e: Editor, i: number) => e.commands.setTextSelection(cellAt(e, i) + 3);
  const pick = (e: Editor, column: number) => e.commands.setCellSelection({ anchorCell: cellAt(e, column), headCell: cellAt(e, 9 + column) });
  const number = (e: Editor, column: number) => { pick(e, column); e.commands.toggleOrderedList(); };
  const drawn = (e: Editor) => {
    const rows: string[] = [];
    e.state.doc.descendants((n) => {
      if (n.type.name !== 'tableRow') return true;
      let row = '';
      n.forEach((cell) => { row += cell.firstChild!.type.name === 'orderedList' ? cell.firstChild!.attrs.start ?? 1 : '-'; });
      rows.push(row);
      return false;
    });
    return rows.join(' ');
  };
  const two = (e: Editor) => { number(e, 0); number(e, 1); };
  const CASES: [string, (e: Editor) => unknown, string][] = [
    ['one after the other', two, '11- 22- 33- 44-'],
    ['from the right', (e) => { number(e, 2); number(e, 0); }, '1-1 2-2 3-3 4-4'],
    ['a row below', (e) => { two(e); caret(e, 3); e.commands.addRowAfter(); }, '11- 22- 33- 44- 55-'],
    ['a row on top', (e) => { two(e); caret(e, 0); e.commands.addRowBefore(); }, '11- 22- 33- 44- 55-'],
    ['a row deleted', (e) => { two(e); caret(e, 3); e.commands.deleteRow(); }, '11- 22- 33-'],
    ['the first row moved', (e) => { two(e); caret(e, 0); e.commands.moveRow(1); }, '11- 22- 33- 44-'],
    ['sorted', (e) => { two(e); caret(e, 0); e.commands.sortTable({ keys: [{ column: 0, descending: false, type: 'auto' }], headerRow: false } as N); }, '11- 22- 33- 44-'],
    ['one cell beside', (e) => { number(e, 0); caret(e, 5); e.commands.toggleOrderedList(); }, '1-- 2-1 3-- 4--'],
    ['cells numbered one by one, then a row', (e) => { for (const i of [0, 1]) { caret(e, i); e.commands.toggleOrderedList(); } e.commands.addRowAfter(); }, '11- 22- --- --- ---'],
    ['a column copied', (e) => { number(e, 0); const cells = e.state.selection.content(); pick(e, 2); const slice = fitPastedSlice(cells, e.state); e.view.someProp('handlePaste', (paste) => paste(e.view, new Event('paste') as ClipboardEvent, slice)); }, '1-1 2-2 3-3 4-4'],
  ];
  it.each(CASES)('%s', (_name, act, want) => {
    const editor = makeEditor(doc(table(), para({})));
    act(editor);
    expect(drawn(editor)).toBe(want);
    editor.destroy();
  });
});
