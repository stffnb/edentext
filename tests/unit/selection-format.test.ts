// What a toolbar shows for the selection. Drives a real body editor, so the
// readers see the same state the ribbon does.
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import {
  DEFAULT_EDITOR_FONT, uniformFont, uniformFontSize, uniformBlockAttr, hasAsianLanguage,
} from '../../src/lib/utils/selectionFormat';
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
});

describe('uniformBlockAttr', () => {
  it('agrees across blocks and blanks when they differ', () => {
    const same = makeEditor(doc(para({ lineHeight: '1.5' }, run('a')), para({ lineHeight: '1.5' }, run('b'))));
    same.commands.selectAll();
    expect(uniformBlockAttr(same.state, 'lineHeight', '1')).toBe('1.5');

    const differ = makeEditor(doc(para({ lineHeight: '1.5' }, run('a')), para({ lineHeight: '2' }, run('b'))));
    differ.commands.selectAll();
    expect(uniformBlockAttr(differ.state, 'lineHeight', '1')).toBe('');
    same.destroy(); differ.destroy();
  });

  it('reports the fallback for a block that never sets the attribute', () => {
    const editor = makeEditor(doc(para({}, run('a'))));
    editor.commands.selectAll();
    expect(uniformBlockAttr(editor.state, 'lineHeight', '1')).toBe('1');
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
