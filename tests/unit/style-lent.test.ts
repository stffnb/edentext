// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What a paragraph style lends its blocks beyond CSS (paragraphStyle.ts): page break
// before, tab stops and language, each overruled by the block's own.
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { putStyle, resetStyle, styleSheet } from '../../src/lib/styles/sheet.svelte';
import { breaksBefore } from '../../src/lib/editor/extensions/paragraphStyle';
import { blockLangOf } from '../../src/lib/editor/extensions/spellCheck';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import type { Style } from '../../src/lib/styles/styleSheet';

type N = any;

const editors: Editor[] = [];
afterEach(() => {
  while (editors.length) editors.pop()!.destroy();
  for (const name of Object.keys(styleSheet().paragraph)) if (name.startsWith('Lent ')) resetStyle(name);
});

function makeEditor(content: N) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const editor = new Editor({ element: el, extensions, content });
  editors.push(editor);
  return editor;
}

const style = (name: string, para: Style['para'], text: Style['text'] = {}): Style =>
  ({ name, parent: 'Standard', next: null, para, text });
const p = (text: string, attrs: Record<string, unknown> = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] });
const doc = (...content: N[]) => ({ type: 'doc', content });

describe('page break before in a style', () => {
  it('lends the break to a block without its own, and a block says none over it', () => {
    putStyle(style('Lent Chapter', { pageBreakBefore: true }));
    const editor = makeEditor(doc(p('a'), p('b', { styleName: 'Lent Chapter' }), p('c', { styleName: 'Lent Chapter', breakBefore: 'none' })));
    const blocks = [...editor.view.dom.children] as HTMLElement[];
    expect(blocks.map((b) => b.dataset.pageBreakBefore ?? null)).toEqual([null, 'page', null]);
    expect(blocks[2].hasAttribute('data-no-page-break')).toBe(true);
    const nodes: N[] = [];
    editor.state.doc.forEach((n) => nodes.push(n));
    expect(nodes.map(breaksBefore)).toEqual([false, true, false]);
  });

  it('toggles against the break the block shows', () => {
    putStyle(style('Lent Chapter', { pageBreakBefore: true }));
    const editor = makeEditor(doc(p('b', { styleName: 'Lent Chapter' })));
    editor.commands.setTextSelection(1);
    editor.commands.togglePageBreakBefore();
    expect(editor.state.doc.firstChild!.attrs.breakBefore).toBe('none');
    editor.commands.togglePageBreakBefore();
    expect(editor.state.doc.firstChild!.attrs.breakBefore).toBe(null);
  });

  it('survives ODT and DOCX', async () => {
    const sheet = JSON.parse(JSON.stringify(styleSheet()));
    sheet.paragraph['Lent Chapter'] = style('Lent Chapter', { pageBreakBefore: true });
    sheet.paragraph['Lent Plain'] = { ...style('Lent Plain', { pageBreakBefore: false }), parent: 'Lent Chapter' };
    const content = doc(p('a'), p('b', { styleName: 'Lent Chapter' }), p('c', { styleName: 'Lent Chapter', breakBefore: 'none' }), p('d', { styleName: 'Lent Plain' }));
    const pick = (r: N) => [r.styles.paragraph['Lent Chapter']?.para.pageBreakBefore, r.styles.paragraph['Lent Plain']?.para.pageBreakBefore,
      ...r.content.content.map((b: N) => b.attrs?.breakBefore ?? null)];
    const want = [true, false, null, null, 'none', null];
    const odt = importOdt(await buildOdt(content, undefined, 'portrait', undefined, null, 'A4', sheet));
    expect(pick(odt), 'ODT').toEqual(want);
    const docx = importDocx(await buildDocx(content, undefined, 'portrait', undefined, null, 'A4', sheet));
    expect(pick(docx), 'DOCX').toEqual(want);
  });
});

describe('tab stops in a style', () => {
  it('lays a block out on its style stops until it sets its own', () => {
    putStyle(style('Lent Tabs', { tabStops: '3c;8r.' }));
    const editor = makeEditor(doc(p('a\tb', { styleName: 'Lent Tabs' })));
    expect((editor.view.dom.firstElementChild as HTMLElement).dataset.tabStops).toBe('3c;8r.');
    editor.commands.setTextSelection(1);
    editor.commands.setTabStops([{ pos: 5, align: 'left' }]);
    expect(editor.state.doc.firstChild!.attrs.tabStops).toBe('5l');
    editor.commands.setTabStops([]);
    expect(editor.state.doc.firstChild!.attrs.tabStops).toBe('none');
    editor.commands.setTabStops([{ pos: 3, align: 'center' }, { pos: 8, align: 'right', leader: '.' }]);
    expect(editor.state.doc.firstChild!.attrs.tabStops).toBe(null);
  });

  it('survives ODT and DOCX, a set replacing the inherited one', async () => {
    const sheet = JSON.parse(JSON.stringify(styleSheet()));
    sheet.paragraph['Lent Tabs'] = style('Lent Tabs', { tabStops: '3c;8r.' });
    sheet.paragraph['Lent Bare'] = { ...style('Lent Bare', { tabStops: 'none' }), parent: 'Lent Tabs' };
    sheet.paragraph['Lent More'] = { ...style('Lent More', { tabStops: '8r.;12d' }), parent: 'Lent Tabs' };
    const content = doc(p('a\tb', { styleName: 'Lent Tabs' }), p('c', { styleName: 'Lent Tabs', tabStops: '5l' }),
      p('d', { styleName: 'Lent Tabs', tabStops: 'none' }), p('e', { styleName: 'Lent Bare' }), p('f', { styleName: 'Lent More' }), p('g', { tabStops: '2l' }));
    const pick = (r: N) => [...['Lent Tabs', 'Lent Bare', 'Lent More'].map((n) => r.styles.paragraph[n]?.para.tabStops),
      ...r.content.content.map((b: N) => b.attrs?.tabStops ?? null)];
    const want = ['3c;8r.', 'none', '8r.;12d', null, '5l', 'none', null, null, '2l'];
    const odt = importOdt(await buildOdt(content, undefined, 'portrait', undefined, null, 'A4', sheet));
    expect(pick(odt), 'ODT').toEqual(want);
    const docx = importDocx(await buildDocx(content, undefined, 'portrait', undefined, null, 'A4', sheet));
    expect(pick(docx), 'DOCX').toEqual(want);
  });
});

describe('language in a style', () => {
  it('is the language spell check and hyphenation read for a block without its own', () => {
    putStyle(style('Lent German', {}, { lang: 'de-DE' }));
    const editor = makeEditor(doc(p('Haus', { styleName: 'Lent German' }), p('house', { styleName: 'Lent German', lang: 'en-GB' })));
    const blocks = [...editor.view.dom.children] as HTMLElement[];
    expect(blocks.map((b) => b.getAttribute('lang'))).toEqual(['de-DE', 'en-GB']);
    const nodes: N[] = [];
    editor.state.doc.forEach((n) => nodes.push(n));
    expect(nodes.map((n) => blockLangOf(n))).toEqual(['de', 'en-GB']);
  });

  it('survives ODT and DOCX, a block in another language keeping its own', async () => {
    const sheet = JSON.parse(JSON.stringify(styleSheet()));
    sheet.paragraph['Lent German'] = style('Lent German', {}, { lang: 'de-DE' });
    sheet.paragraph['Lent Korean'] = style('Lent Korean', {}, { langAsian: 'ko-KR' });
    const content = doc(p('a', { styleName: 'Lent German' }), p('b', { styleName: 'Lent German', lang: 'fr-FR' }), p('c', { styleName: 'Lent Korean' }), p('d'));
    const pick = (r: N) => [r.styles.paragraph['Lent German']?.text.lang, r.styles.paragraph['Lent Korean']?.text.langAsian, r.styles.paragraph.Standard?.text.lang,
      ...r.content.content.map((b: N) => b.attrs?.lang ?? null)];
    const want = ['de-DE', 'ko-KR', undefined, null, 'fr-FR', null, null];
    const odt = importOdt(await buildOdt(content, undefined, 'portrait', undefined, null, 'A4', sheet));
    expect(pick(odt), 'ODT').toEqual(want);
    const docx = importDocx(await buildDocx(content, undefined, 'portrait', undefined, null, 'A4', sheet));
    expect(pick(docx), 'DOCX').toEqual(want);
  });
});
