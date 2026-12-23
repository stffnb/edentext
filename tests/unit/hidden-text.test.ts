// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect, vi } from 'vitest';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import { Editor } from '@tiptap/core';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { extensions } from '../../src/lib/editor/extensions';
import { builtinStyleSheet, styleCss, resolveStyle } from '../../src/lib/styles/styleSheet';
import { docxOf, roundTrips } from '../docxFixture';
import { searchMatches } from '../../src/lib/editor/extensions/searchReplace';
import { countText } from '../../src/lib/utils/wordCount';
import { buildBodyHtml } from '../../src/lib/export/pdf';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { revisions } from '../../src/lib/editor/extensions/trackChanges';
import { setStyleSheet, styleSheet } from '../../src/lib/styles/sheet.svelte';
import { HIDDEN_SHOWN } from '../../src/lib/editor/extensions/hiddenText';

type N = any;

// Hidden text: DOCX w:vanish, ODF text:display="none" — a run property, also set by a
// character or paragraph style. Kept in the document (hidden), never dropped; a paragraph
// a style hides with no text at all has nothing to keep and goes.
const NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" ' +
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';

const styles = `<?xml version="1.0"?><office:document-styles ${NS}><office:styles>
   <style:default-style style:family="paragraph">
    <style:text-properties fo:font-size="12pt" fo:font-family="Liberation Serif"/>
   </style:default-style>
   <style:style style:name="Standard" style:family="paragraph"/>
   <style:style style:name="Marker" style:family="paragraph" style:parent-style-name="Standard">
    <style:text-properties text:display="none"/>
   </style:style>
   <style:style style:name="Secret" style:family="text"><style:text-properties text:display="none"/></style:style>
  </office:styles></office:document-styles>`;

function odt(body: string, auto = ''): Uint8Array {
  const content = `<?xml version="1.0"?><office:document-content ${NS}>
   <office:automatic-styles>${auto}</office:automatic-styles>
   <office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  return zipSync({ 'content.xml': strToU8(content), 'styles.xml': strToU8(styles) });
}

const blocks = (body: string, auto = '') => importOdt(odt(body, auto)).content.content ?? [];
const textOf = (n: N) => (n.content ?? []).map((c: N) => c.text ?? '').join('');
const runs = (doc: N): N[] => {
  const out: N[] = [];
  const walk = (n: N) => { if (n.type === 'text') out.push(n); (n.content ?? []).forEach(walk); };
  walk(doc);
  return out;
};
const hiddenOf = (doc: N, text: string) =>
  runs(doc).find((r) => r.text === text)?.marks?.find((m: N) => m.type === 'textStyle')?.attrs?.hidden ?? null;
const T = (text: string, attrs?: Record<string, unknown>) => ({ type: 'text', text, ...(attrs ? { marks: [{ type: 'textStyle', attrs }] } : {}) });

describe('hidden text on ODF import', () => {
  it('keeps a run an automatic style hides, as hidden text', () => {
    const out = blocks('<text:p>shown <text:span text:style-name="T1">secret</text:span></text:p>',
      '<style:style style:name="T1" style:family="text"><style:text-properties text:display="none"/></style:style>');
    expect(hiddenOf({ content: out }, 'secret')).toBe(true);
    expect(hiddenOf({ content: out }, 'shown ')).toBe(null);
  });

  it('keeps a paragraph its style hides, hidden through the style, an empty one by its mark', () => {
    const out = blocks('<text:p text:style-name="Marker">Hidden</text:p><text:p text:style-name="Marker"/><text:p>Visible</text:p>');
    expect(out.map(textOf)).toEqual(['Hidden', '', 'Visible']);
    expect(out[0].attrs.styleName).toBe('Marker');
    expect(out.map((b: N) => b.attrs?.hiddenMark ?? null)).toEqual([null, true, null]);
    const sheet = importOdt(odt('<text:p text:style-name="Marker">x</text:p>')).styles!;
    expect(resolveStyle(sheet, 'Marker').text.hidden).toBe(true);
  });

  it('hides a paragraph whose automatic style hides it, through its runs', () => {
    const out = blocks('<text:p text:style-name="P1">Hidden</text:p>',
      '<style:style style:name="P1" style:family="paragraph" style:parent-style-name="Standard"><style:text-properties text:display="none"/></style:style>');
    expect(hiddenOf({ content: out }, 'Hidden')).toBe(true);
  });

  it('keeps a hidden heading, which the running head reads as the chapter', () => {
    const out = blocks('<text:h text:style-name="Marker" text:outline-level="1">Chapter 1</text:h>'
      + '<text:p>Visible</text:p>');
    expect(out.map(textOf)).toEqual(['Chapter 1', 'Visible']);
  });

  it('renders nothing for a field the file marks as not displayed', () => {
    const out = blocks('<text:p>a<text:user-field-get text:display="none" text:name="M">42</text:user-field-get>b</text:p>');
    expect(out.map(textOf)).toEqual(['ab']);
  });
});

describe('hidden text on DOCX import', () => {
  const STYLES = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
    + '<w:style w:type="paragraph" w:styleId="Note"><w:name w:val="Note"/><w:basedOn w:val="Normal"/><w:rPr><w:vanish/></w:rPr></w:style>'
    + '<w:style w:type="character" w:styleId="Secret"><w:name w:val="Secret"/><w:rPr><w:vanish/></w:rPr></w:style>';

  it('reads w:vanish on a run, and w:vanish w:val="0" against a hiding style', () => {
    const doc = importDocx(docxOf('<w:p><w:r><w:t xml:space="preserve">shown </w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>secret</w:t></w:r></w:p>'
      + '<w:p><w:pPr><w:pStyle w:val="Note"/></w:pPr><w:r><w:t xml:space="preserve">styled </w:t></w:r><w:r><w:rPr><w:vanish w:val="0"/></w:rPr><w:t>unhidden</w:t></w:r></w:p>',
    { styles: STYLES }));
    expect(hiddenOf(doc.content, 'secret')).toBe(true);
    expect(hiddenOf(doc.content, 'shown ')).toBe(null);
    expect(hiddenOf(doc.content, 'styled ')).toBe(null);
    expect(hiddenOf(doc.content, 'unhidden')).toBe(false);
    expect(resolveStyle(doc.styles!, 'Note').text.hidden).toBe(true);
  });

  it('reads a hidden paragraph mark, and keeps it through both formats', async () => {
    const doc = importDocx(docxOf('<w:p><w:pPr><w:rPr><w:vanish/></w:rPr></w:pPr></w:p><w:p><w:r><w:t>kept</w:t></w:r></w:p>'
      + '<w:p><w:pPr><w:rPr><w:specVanish/></w:rPr></w:pPr></w:p>'));
    const marks = (d: N) => (d.content ?? []).map((b: N) => b.attrs?.hiddenMark ?? null);
    expect(marks(doc.content)).toEqual([true, null, true]);
    for (const back of await roundTrips(doc.content)) expect(marks(back)).toEqual([true, null, true]);
    const host = document.createElement('div');
    host.innerHTML = buildBodyHtml(doc.content as N);
    expect([...host.querySelectorAll('p')].map((p) => p.classList.contains('pm-hidden-block'))).toEqual([true, false, true]);
    const editor = new Editor({ extensions, content: doc.content as N });
    expect(editor.view.dom.querySelectorAll('.pm-hidden-block')).toHaveLength(2);
    editor.destroy();
  });

  it('reads a character style that hides', () => {
    const doc = importDocx(docxOf('<w:p><w:r><w:rPr><w:rStyle w:val="Secret"/></w:rPr><w:t>secret</w:t></w:r></w:p>', { styles: STYLES }));
    expect(resolveStyle(doc.styles!, 'Secret', 'character').text.hidden).toBe(true);
  });
});

describe('hidden text round trip', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [T('shown '), T('secret', { hidden: true })] },
      { type: 'paragraph', content: [T('whole paragraph', { hidden: true })] },
    ],
  };

  it('stays hidden through DOCX and ODT', async () => {
    for (const back of await roundTrips(doc)) {
      expect(hiddenOf(back, 'secret')).toBe(true);
      expect(hiddenOf(back, 'shown ')).toBe(null);
      expect(hiddenOf(back, 'whole paragraph')).toBe(true);
    }
  });

  it('hides the mark of a DOCX paragraph that is all hidden text, and only that one', async () => {
    const xml = strFromU8(unzipSync(await buildDocx(doc as N))['word/document.xml']);
    const marks = [...xml.matchAll(/<w:pPr>(?:(?!<\/w:pPr>).)*<\/w:pPr>/gs)].map((m) => /<w:rPr>(?:(?!<\/w:rPr>).)*<w:vanish\/>/s.test(m[0]));
    expect(marks.filter(Boolean)).toHaveLength(1);
  });

  it('crosses formats: DOCX in, ODT out, and back', async () => {
    const fromDocx = importDocx(docxOf('<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>secret</w:t></w:r></w:p>')).content;
    const viaOdt = importOdt(await buildOdt(fromDocx as N)).content;
    expect(hiddenOf(viaOdt, 'secret')).toBe(true);
    const fromOdt = importOdt(odt('<text:p><text:span text:style-name="T1">secret</text:span></text:p>',
      '<style:style style:name="T1" style:family="text"><style:text-properties text:display="none"/></style:style>')).content;
    expect(hiddenOf(importDocx(await buildDocx(fromOdt as N)).content, 'secret')).toBe(true);
  });

  it('keeps a style that hides through both formats', async () => {
    const sheet = builtinStyleSheet();
    sheet.paragraph.Hidden = { name: 'Hidden', parent: 'Standard', next: null, para: {}, text: { hidden: true } };
    sheet.character.Secret = { name: 'Secret', parent: null, next: null, para: {}, text: { hidden: true } };
    const styled = { type: 'doc', content: [{ type: 'paragraph', attrs: { styleName: 'Hidden' }, content: [T('styled ')] },
      { type: 'paragraph', content: [T('plain '), { type: 'text', text: 'secret', marks: [{ type: 'charStyle', attrs: { name: 'Secret' } }] }] }] };
    const args = [undefined, 'portrait', undefined, null, 'A4', sheet] as const;
    for (const back of [importDocx(await buildDocx(styled as N, ...args)), importOdt(await buildOdt(styled as N, ...args))]) {
      expect(resolveStyle(back.styles!, 'Hidden').text.hidden).toBe(true);
      expect(resolveStyle(back.styles!, 'Secret', 'character').text.hidden).toBe(true);
      const secret = runs(back.content).find((r) => r.text === 'secret');
      expect(secret?.marks?.find((m: N) => m.type === 'charStyle')?.attrs?.name).toBe('Secret');
    }
  });
});

describe('hidden text in the editor', () => {
  it('is set, cleared and toggled on the selection, and Clear formatting removes it', () => {
    const editor = new Editor({ extensions, content: '<p>one two</p>' });
    editor.commands.setTextSelection({ from: 1, to: 4 });
    editor.commands.toggleHiddenText();
    expect(editor.getAttributes('textStyle').hidden).toBe(true);
    expect(editor.getHTML()).toContain('data-hidden="true"');
    editor.commands.toggleHiddenText();
    expect(editor.getAttributes('textStyle').hidden ?? null).toBe(null);
    editor.commands.setHiddenText(true);
    editor.commands.selectAll();
    editor.commands.clearDirectFormatting();
    expect(editor.getHTML()).not.toContain('data-hidden');
    editor.destroy();
  });

  it('draws a style that hides out of the page unless the formatting marks are shown', () => {
    const sheet = builtinStyleSheet();
    sheet.character.Secret = { name: 'Secret', parent: null, next: null, para: {}, text: { hidden: true } };
    const css = styleCss(sheet);
    // Not over a run that shows itself inside the style: its element stays, run by run.
    expect(css).toMatch(/\.paper:not\(\.show-formatting-marks\) \.tiptap \[data-char-style="Secret"\]:not\(:has\(\[data-hidden='false'\]\)\) \{\s*display: none/);
    expect(css).toMatch(/\.paper\.show-formatting-marks \.tiptap \[data-char-style="Secret"\] \{\s*text-decoration-line: underline;\s*text-decoration-style: dotted/);
  });

  it('is neither found nor counted while it is not shown', () => {
    const editor = new Editor({ extensions, content: '<p>one <span data-hidden="true" style="--hidden: 1">two three</span> four</p>' });
    editor.commands.setSearch({ term: 'two', matchCase: false, wholeWord: false, useRegex: false });
    expect(searchMatches(editor.state).matches).toHaveLength(0);
    editor.commands.setSearch({ term: 'four', matchCase: false, wholeWord: false, useRegex: false });
    expect(searchMatches(editor.state).matches).toHaveLength(1);
    expect(countText(editor.state.doc, 0, editor.state.doc.content.size).words).toBe(2);
    // Shown with the formatting marks, it is found again without a new search.
    const paper = document.body.appendChild(document.createElement('div'));
    paper.className = 'paper show-formatting-marks';
    try {
      editor.commands.setSearch({ term: 'two', matchCase: false, wholeWord: false, useRegex: false });
      paper.className = 'paper';
      editor.view.dispatch(editor.state.tr.setMeta(HIDDEN_SHOWN, true));
      expect(searchMatches(editor.state).matches).toHaveLength(0);
      paper.className = 'paper show-formatting-marks';
      editor.view.dispatch(editor.state.tr.setMeta(HIDDEN_SHOWN, true));
      expect(searchMatches(editor.state).matches).toHaveLength(1);
    } finally {
      paper.remove();
    }
    editor.destroy();
  });

  it('leaves an all-hidden paragraph no line in the printed page', () => {
    const host = document.createElement('div');
    host.innerHTML = buildBodyHtml({ type: 'doc', content: [
      { type: 'paragraph', content: [T('gone', { hidden: true })] },
      { type: 'paragraph', content: [T('kept '), T('gone', { hidden: true })] },
    ] });
    expect([...host.querySelectorAll('p')].map((p) => p.classList.contains('pm-hidden-block'))).toEqual([true, false]);
  });

  it('takes a list item all of it hidden out of the list, in the editor and the printed page', () => {
    const P = (...c: N[]) => ({ type: 'paragraph', content: c });
    const doc = { type: 'doc', content: [{ type: 'orderedList', content: [
      { type: 'listItem', content: [P(T('one'))] },
      { type: 'listItem', content: [P(T('two', { hidden: true }))] },
      { type: 'listItem', content: [P(T('three ')), P(T('more', { hidden: true }))] },
    ] }] };
    const editor = new Editor({ extensions, content: doc });
    const flags = (root: Element) => [...root.querySelectorAll('li')].map((li) => li.classList.contains('pm-hidden-item'));
    expect(flags(editor.view.dom)).toEqual([false, true, false]);
    editor.destroy();
    const host = document.createElement('div');
    host.innerHTML = buildBodyHtml(doc);
    expect(flags(host)).toEqual([false, true, false]);
  });

  it('hides by run, style and condition in a text box, in the editor and the printed page', () => {
    const was = styleSheet();
    const sheet = builtinStyleSheet();
    sheet.paragraph.Hidden = { name: 'Hidden', parent: 'Standard', next: null, para: {}, text: { hidden: true } };
    setStyleSheet(sheet);
    const when = (condition: string, text: string) => ({ type: 'paragraph', content: [{ type: 'hiddenParagraph', attrs: { condition } }, T(text)] });
    const inner = [
      { type: 'paragraph', content: [T('run', { hidden: true })] }, { type: 'paragraph', attrs: { styleName: 'Hidden' }, content: [T('style')] },
      when('1 == 1', 'holds'), when('1 == 2', 'fails'), { type: 'paragraph', content: [T('plain')] },
    ];
    const doc = { type: 'doc', content: [...inner, { type: 'paragraph', content: [T('anchor'), { type: 'textBox', content: inner }] }] };
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const editor = new Editor({ extensions, content: doc });
    const hidden = (root: Element) => [...root.querySelectorAll('p.pm-hidden-block')].map((p) => p.textContent);
    try {
      expect(hidden(editor.view.dom)).toEqual(['run', 'style', 'holds', 'run', 'style', 'holds']);
      const host = document.createElement('div');
      host.innerHTML = buildBodyHtml(doc);
      expect(hidden(host)).toEqual(['run', 'style', 'holds', 'run', 'style', 'holds']);
    } finally {
      vi.unstubAllGlobals();
      editor.destroy();
      setStyleSheet(was);
    }
  });

  it('resolves hiding through character and paragraph styles for the page, find, count and print', () => {
    const was = styleSheet();
    const sheet = builtinStyleSheet();
    sheet.paragraph.Hidden = { name: 'Hidden', parent: 'Standard', next: null, para: {}, text: { hidden: true } };
    sheet.character.Secret = { name: 'Secret', parent: null, next: null, para: {}, text: { hidden: true } };
    setStyleSheet(sheet);
    const secret = (text: string) => ({ type: 'text', text, marks: [{ type: 'charStyle', attrs: { name: 'Secret' } }] });
    const doc = { type: 'doc', content: [
      { type: 'paragraph', content: [secret('alpha')] },
      { type: 'paragraph', attrs: { styleName: 'Hidden' }, content: [T('beta')] },
      { type: 'paragraph', attrs: { styleName: 'Hidden' }, content: [T('gamma '), T('delta', { hidden: false })] },
      { type: 'paragraph', content: [T('shown '), secret('epsilon'), { type: 'text', text: 'zeta', marks: [{ type: 'charStyle', attrs: { name: 'Secret' } }, { type: 'textStyle', attrs: { hidden: false } }] }] },
    ] };
    const editor = new Editor({ extensions, content: doc });
    try {
      const ps = [...editor.view.dom.querySelectorAll('p')];
      expect(ps.map((p) => p.classList.contains('pm-hidden-block'))).toEqual([true, true, false, false]);
      const hiddenWords = [...editor.view.dom.querySelectorAll('.pm-hidden')].map((e) => e.textContent);
      expect(hiddenWords).toEqual(['gamma ', 'epsilon']);
      for (const [term, n] of [['alpha', 0], ['beta', 0], ['gamma', 0], ['delta', 1], ['epsilon', 0], ['zeta', 1]] as const) {
        editor.commands.setSearch({ term, matchCase: false, wholeWord: false, useRegex: false });
        expect(searchMatches(editor.state).matches, term).toHaveLength(n);
      }
      expect(countText(editor.state.doc, 0, editor.state.doc.content.size).words).toBe(3);
      const host = document.createElement('div');
      host.innerHTML = buildBodyHtml(doc);
      expect([...host.querySelectorAll('p')].map((p) => p.classList.contains('pm-hidden-block'))).toEqual([true, true, false, false]);
    } finally {
      editor.destroy();
      setStyleSheet(was);
    }
  });

  it('is recorded as a format change when changes are recorded', () => {
    const editor = new Editor({ extensions, content: '<p>one two</p>' });
    setRecordChanges(true);
    try {
      editor.commands.setTextSelection({ from: 1, to: 4 });
      editor.commands.toggleHiddenText();
      expect(revisions(editor.state.doc).length).toBe(1);
      expect(editor.getJSON().content![0].content![0].marks!.map((m) => m.type)).toContain('formatChange');
    } finally {
      setRecordChanges(false);
      editor.destroy();
    }
  });
});
