// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { afterEach, describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import Bold from '@tiptap/extension-bold';
import HardBreak from '@tiptap/extension-hard-break';
import { open } from '../trackChangesCases';
import { zoneExtensions } from '../../src/lib/editor/extensions';
import { connectZones, zoneNodeOf } from '../../src/lib/editor/zoneReview';
import { allHits, nextHit, replaceInZones, stepSearch } from '../../src/lib/editor/zoneSearch';
import { StateStep } from '../../src/lib/editor/extensions/stateHistory';
import { revisions, settledDoc } from '../../src/lib/editor/extensions/trackChanges';
import type { HfDoc } from '../../src/lib/storage/headerFooter';
import { putStyle, setStyleSheet, styleSheet } from '../../src/lib/styles/sheet.svelte';
import { buildSearchRegex, expandGroups, regexRanges, searchMatches, SearchReplace } from '../../src/lib/editor/extensions/searchReplace';

function ranges(text: string, term: string, matchCase = false, wholeWord = false, useRegex = false): [number, number][] {
  const re = buildSearchRegex(term, matchCase, wholeWord, useRegex);
  return re ? regexRanges(text, re).map(([a, b]) => [a, b] as [number, number]) : [];
}

describe('buildSearchRegex', () => {
  it('returns null for an empty term', () => {
    expect(buildSearchRegex('', false, false)).toBeNull();
  });

  it('escapes regex metacharacters (literal match)', () => {
    expect(ranges('a.b a_b', 'a.b')).toEqual([[0, 3]]); // the dot is literal, not "any char"
  });

  it('is case-insensitive by default, case-sensitive when asked', () => {
    expect(ranges('Foo foo FOO', 'foo')).toEqual([[0, 3], [4, 7], [8, 11]]);
    expect(ranges('Foo foo FOO', 'foo', true)).toEqual([[4, 7]]);
  });

  it('honours whole-word boundaries', () => {
    expect(ranges('cat category scat', 'cat')).toEqual([[0, 3], [4, 7], [14, 17]]);
    expect(ranges('cat category scat', 'cat', false, true)).toEqual([[0, 3]]);
  });

  it('bounds a word by Unicode, not by ASCII', () => {
    expect(ranges('это слово тут', 'слово', false, true)).toEqual([[4, 9]]);
    expect(ranges('этословотут', 'слово', false, true)).toEqual([]);
    expect(ranges('ein café hier', 'café', false, true)).toEqual([[4, 8]]);
    expect(ranges('cafés', 'café', false, true)).toEqual([]);
  });
});

describe('regexRanges', () => {
  it('finds all non-overlapping matches', () => {
    expect(ranges('abab', 'ab')).toEqual([[0, 2], [2, 4]]);
  });

  it('returns nothing when there is no match', () => {
    expect(ranges('hello', 'xyz')).toEqual([]);
  });

  it('does not loop on zero-width patterns', () => {
    // term is escaped so this can't actually be zero-width, but guard the helper directly
    const re = new RegExp('', 'g');
    expect(regexRanges('abc', re)).toEqual([]);
  });
});

describe('regular expressions', () => {
  it('takes the term as a pattern when asked', () => {
    expect(ranges('a.b a_b', 'a.b', false, false, true)).toEqual([[0, 3], [4, 7]]);
    expect(ranges('cat 12 dog 345', '\\d+', false, false, true)).toEqual([[4, 6], [11, 14]]);
  });

  it('still bounds a pattern by whole words', () => {
    expect(ranges('cat category', 'ca.', false, true, true)).toEqual([[0, 3]]);
  });

  it('returns null for a pattern that will not compile', () => {
    expect(buildSearchRegex('a(', false, false, true)).toBeNull();
  });

  it('carries each match\'s captures', () => {
    const re = buildSearchRegex('(\\w+)@(\\w+)', false, false, true)!;
    expect(regexRanges('mail a@b here', re)).toEqual([[5, 8, ['a@b', 'a', 'b']]]);
  });

  it('expands $1…$9 and $& in the replacement', () => {
    expect(expandGroups('$2, $1', ['a@b', 'a', 'b'])).toBe('b, a');
    expect(expandGroups('<$&>', ['a@b', 'a', 'b'])).toBe('<a@b>');
    expect(expandGroups('$3!', ['a@b', 'a', 'b'])).toBe('!');
  });
});

const editors: Editor[] = [];
afterEach(() => { while (editors.length) editors.pop()!.destroy(); });

// What the editor's own search finds in a paragraph, as the texts it would select.
function found(html: string, term: string, wholeWord = false, useRegex = false): { hits: string[]; editor: Editor } {
  const editor = new Editor({ extensions: [Document, Paragraph, Text, Bold, SearchReplace], content: html });
  editors.push(editor);
  editor.commands.setSearch({ term, matchCase: false, wholeWord, useRegex });
  const hits = searchMatches(editor.state).matches.map((m) => editor.state.doc.textBetween(m.from, m.to));
  return { hits, editor };
}

describe('special characters, scope and Select All', () => {
  const make = (html: string) => {
    const editor = new Editor({ extensions: [Document, Paragraph, Text, Bold, HardBreak, SearchReplace], content: html });
    editors.push(editor);
    return editor;
  };
  const paras = (e: Editor) => e.getJSON().content!.map((p) => (p.content ?? []).map((n) => n.text ?? '\n').join(''));
  const find = (e: Editor, term: string, useRegex = false, inSelection = false) =>
    e.commands.setSearch({ term, matchCase: false, wholeWord: false, useRegex, inSelection });
  const texts = (e: Editor) => searchMatches(e.state).matches.map((m) => e.state.doc.textBetween(m.from, m.to));

  it('finds and replaces paragraph marks, line breaks and tabs', () => {
    const e = make('<p>one</p><p></p><p>two</p><p>three</p>');
    find(e, '^p^p');
    expect(searchMatches(e.state).matches).toHaveLength(1);
    e.commands.replaceAll('^p');
    expect(paras(e)).toEqual(['one', 'two', 'three']);
    find(e, 'two^pthree');
    e.commands.replaceAll('two^tthree');
    expect(paras(e)).toEqual(['one', 'two\tthree']);
    find(e, '^t');
    e.commands.replaceAll('^l');
    expect(paras(e)).toEqual(['one', 'two\nthree']);
    find(e, '^l');
    e.commands.replaceAll('^p');
    expect(paras(e)).toEqual(['one', 'two', 'three']);
    // A pattern anchors per paragraph and takes ^p too.
    find(e, '^[t]\\w+', true);
    expect(texts(e)).toEqual(['two', 'three']);
    find(e, '(\\w+)^p', true);
    e.commands.replaceAll('$1 ');
    expect(paras(e)).toEqual(['one two three']);
  });

  it.each<[string, string, string, string, Partial<{ matchCase: boolean; useRegex: boolean }>?]>([
    ['report', 'summary', 'A report. Report, REPORT', 'A summary. Summary, SUMMARY'],
    ['report', 'the bill', '«Report» rePort', '«The bill» the bill'],
    ['a', 'the', 'A dog', 'The dog'],
    ['phone', 'iPhone', 'Phone PHONE phone', 'iPhone iPhone iPhone'],
    ['straße', 'gasse', 'Straße STRAßE', 'Gasse GASSE'],
    ['USA', 'United States', 'USA usa', 'United States United States'],
    ['Report', 'report', 'Report REPORT', 'report REPORT'],
    ['report', '', 'x Report', 'x '],
    ['report', 'summary', 'Report report', 'Report summary', { matchCase: true }],
    ['report', 'summary', 'Report report', 'summary summary', { useRegex: true }],
  ])('puts %s → %s in the capitals it finds', (term, by, text, want, options = {}) => {
    const o = { term, matchCase: false, wholeWord: false, useRegex: false, ...options };
    const all = make(`<p>${text}</p>`), each = make(`<p>${text}</p>`);
    all.commands.setSearch(o);
    all.commands.replaceAll(by);
    expect(paras(all)).toEqual([want]);
    each.commands.setSearch(o);
    for (let n = searchMatches(each.state).matches.length; n > 0; n--) each.commands.replaceCurrent(by);
    expect(paras(each)).toEqual([want]);
  });

  it('searches only the selection while asked to', () => {
    const e = make('<p>a b a b a</p>');
    e.commands.setTextSelection({ from: 3, to: 8 });
    find(e, 'a', false, true);
    expect(texts(e)).toEqual(['a']);
    e.commands.replaceAll('xx');
    find(e, 'b', false, true);
    expect(texts(e)).toEqual(['b', 'b']);
    find(e, 'a');
    expect(texts(e)).toEqual(['a', 'a']);
  });

  it('finds after edits, undone steps and a hiding style what a new search finds', () => {
    const e = open({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'cat one' }] }, { type: 'paragraph', attrs: { styleName: 'Veiled' }, content: [{ type: 'text', text: 'a cat' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'cat cat' }] }] });
    editors.push(e);
    const search = { term: 'cat', matchCase: false, wholeWord: false, useRegex: false };
    const at = () => searchMatches(e.state).matches.map((m) => [m.from, m.to]);
    const anew = () => { const was = at(); e.commands.setSearch({ ...search, term: 'x' }); e.commands.setSearch(search); return [was, at()]; };
    e.commands.setSearch(search);
    for (const step of [() => e.commands.insertContentAt(1, 'cat '), () => e.commands.insertContentAt(0, '<p>new cat</p>'), () => e.commands.deleteRange({ from: 1, to: 6 }), () => e.commands.undo()]) {
      step();
      const [was, now] = anew();
      expect(was.length).toBeGreaterThan(3);
      expect(was).toEqual(now);
    }
    const count = at().length, sheet = styleSheet();
    putStyle({ name: 'Veiled', parent: null, next: null, para: {}, text: { hidden: true } });
    e.commands.insertContentAt(1, 'x');
    setStyleSheet(sheet);
    expect(at()).toHaveLength(count - 1);
  });

  it('selects every match, and a format then lands on each', () => {
    const e = make('<p>cat dog cat</p><p>cat</p>');
    find(e, 'cat');
    expect(e.commands.selectAllMatches()).toBe(true);
    expect(e.state.selection.ranges).toHaveLength(3);
    e.commands.toggleBold();
    e.commands.setSearch({ term: '', matchCase: false, wholeWord: false, useRegex: false, format: { bold: true } });
    expect(texts(e)).toEqual(['cat', 'cat', 'cat']);
  });
});

describe('Arabic text', () => {
  it('looks through harakat, tatweel and the alef forms on both sides, a pattern excepted', () => {
    expect(found('<p>قال مُحَمَّدٌ</p>', 'محمد').hits).toEqual(['مُحَمَّدٌ']);
    expect(found('<p>محمد</p>', 'مُحَمَّد').hits).toEqual(['محمد']);
    expect(found('<p>جميـــلًا جدا</p>', 'جميلا').hits).toEqual(['جميـــلًا']);
    expect(found('<p>الإسلام والاسلام</p>', 'الاسلام').hits).toEqual(['الإسلام', 'الاسلام']);
    expect(found('<p>مُحَمَّد</p>', 'محمد', false, true).hits).toEqual([]);
    // ta marbuta and alef maqsura stay letters of their own.
    expect(found('<p>مدرسه على</p>', 'مدرسة').hits).toEqual([]);
    expect(found('<p>على</p>', 'علي').hits).toEqual([]);
  });

  it('spans runs and replaces the whole word with its marks', () => {
    const { hits, editor } = found('<p>يا مُ<strong>حَمَّ</strong>دُ هنا</p>', 'محمد');
    expect(hits).toEqual(['مُحَمَّدُ']);
    editor.commands.replaceAll('علي');
    expect(editor.state.doc.textContent).toBe('يا علي هنا');
  });

  it('bounds a whole word by its marks: a mark continues the word', () => {
    expect(found('<p>كتابًا</p>', 'كتاب', true).hits).toEqual([]);
    expect(found('<p>قرأت كِتَابًا ثم كِتَاب</p>', 'كتاب', true).hits).toEqual(['كِتَاب']);
    expect(ranges('cafe\u0301 cafe', 'cafe', false, true)).toEqual([[6, 10]]);
  });

  it('leaves Latin text as it was, composed or decomposed', () => {
    expect(found('<p>café cafe\u0301</p>', 'café').hits).toEqual(['café']);
    expect(found('<p>café cafe\u0301</p>', 'cafe').hits).toEqual(['cafe']);
  });
});

describe('headers and footers', () => {
  const zone = (text: string): HfDoc => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
  const SHEET = { paragraph: {}, character: {}, table: {}, list: {} };
  let disconnect: (() => void) | null = null;
  afterEach(() => { disconnect?.(); disconnect = null; });
  const setup = (opened: string[] = []) => {
    const body = open('<p>foo body</p>');
    editors.push(body);
    const zones: Record<string, HfDoc> = { 'hf:0:header': zone('foo head'), 'hf:0:footer': zone('none'), 'hf:1:header': zone('foo head'), 'hf:1:footer': zone('foo tail') };
    let live: Editor | null = null, liveId: string | null = null;
    // What the layer does with a body step naming a zone.
    body.on('transaction', ({ transaction }) => {
      for (const s of transaction.steps) if (s instanceof StateStep) zones[s.id] = s.to as HfDoc;
    });
    disconnect = connectZones({
      body: () => body,
      list: () => Object.entries(zones).map(([id, doc]) => ({ id, doc, linked: id === 'hf:1:header' })),
      open: (id, ready) => {
        opened.push(id);
        live = new Editor({ extensions: zoneExtensions(), content: zones[id] as object });
        editors.push(live);
        liveId = id;
        ready(live);
      },
      live: () => liveId,
    });
    return { body, zones, live: () => live };
  };
  const o = { term: 'foo', matchCase: false, wholeWord: false, useRegex: false };
  const selected = (e: Editor) => e.state.doc.textBetween(e.state.selection.from, e.state.selection.to);

  it('finds the body first, then each zone once, a linked copy not again', () => {
    const { body } = setup();
    body.commands.setSearch(o);
    expect(allHits(o, body, null).map((h) => h.zone)).toEqual([null, 'hf:0:header', 'hf:1:footer']);
  });

  it('steps from the body into a zone, opening it and selecting the match, and wraps', () => {
    const opened: string[] = [];
    const { body, live } = setup(opened);
    body.commands.setSearch(o);
    expect(stepSearch(body, 1)).toBe(true);
    expect(selected(body)).toBe('foo');
    stepSearch(body, 1);
    expect(opened).toEqual(['hf:0:header']);
    const z = live()!;
    expect(selected(z)).toBe('foo');
    const hits = allHits(o, body, z);
    expect(nextHit(hits, 'hf:0:header', z.state.selection.from, z.state.selection.to, 1)).toBe(2);
    expect(nextHit(hits, 'hf:1:footer', hits[2].from, hits[2].to, 1)).toBe(0);
    expect(nextHit(hits, null, hits[0].from, hits[0].to, -1)).toBe(2);
  });

  it('replaces in every zone as one body step, recorded when asked', () => {
    const { body, zones } = setup();
    zones['hf:1:footer'] = zone('Foo tail');
    body.commands.setSearch(o);
    expect(replaceInZones(o, 'bar', undefined, SHEET)).toBe(2);
    const text = (id: string) => zoneNodeOf(zones[id])!.textContent;
    expect([text('hf:0:header'), text('hf:0:footer'), text('hf:1:footer')]).toEqual(['bar head', 'none', 'Bar tail']);
    body.commands.undo();
    expect(text('hf:0:header')).toBe('foo head');
    replaceInZones(o, 'bar', undefined, SHEET, 'Ann');
    const node = zoneNodeOf(zones['hf:0:header'])!;
    expect(revisions(node).map((r) => [r.kind, r.author])).toEqual([['deletion', 'Ann'], ['insertion', 'Ann']]);
    expect(settledDoc(node, true).textContent).toBe('bar head');
    expect(settledDoc(node, false).textContent).toBe('foo head');
  });
});
