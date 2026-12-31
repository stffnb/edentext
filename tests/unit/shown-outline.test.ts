// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What the navigator lists in each review view: the headings on the page with their words and
// numbers. A number that is stored or exported counts every heading in every view.
import { describe, it, expect, afterEach } from 'vitest';
import { headingNumbers, hiddenHeadings, shownOutline } from '../../src/lib/editor/extensions/outline';
import { decimalOutline } from '../../src/lib/styles/outlineNumbering';
import { setMarkupMode, type MarkupMode } from '../../src/lib/storage/markup.svelte';
import { closeEditors } from '../openEditors';
import { open } from '../trackChangesCases';

type N = any;
const rev = { id: 'r1', author: 'Ada', date: '2026-08-14T10:00:00.000Z' };
const text = (t: string, kind?: string): N => ({ type: 'text', text: t, ...(kind ? { marks: [{ type: kind, attrs: rev }] } : {}) });
const p = (t: string): N => ({ type: 'paragraph', content: [text(t)] });
const h = (level: number, ...content: N[]): N => ({ type: 'heading', attrs: { level }, content });
const whole = (level: number, t: string, kind: string): N => ({ ...h(level, text(t, kind)), attrs: { level, revMark: { [kind]: rev } } });
const rows: N = { type: 'table', content: [
  { type: 'tableRow', attrs: { revMark: { deletion: rev } }, content: [{ type: 'tableCell', content: [h(1, text('In a row', 'deletion'))] }] },
  { type: 'tableRow', content: [{ type: 'tableCell', content: [p('kept row')] }] },
] };
const DOC: N = { type: 'doc', content: [
  rows, h(1, text('One')), whole(1, 'Gone', 'deletion'), p('tail'), h(2, text('Keep'), text(' lost', 'deletion'), text(' more', 'insertion')),
  whole(1, 'New', 'insertion'), p('new text'), h(1, text('Last')), p('last text'),
] };

const VIEWS: [MarkupMode, string[]][] = [
  ['all', ['2 One', '3 Gone', '3.1 Keep lost more', '4 New', '5 Last']],
  ['simple', ['1 One', '1.1 Keep more', '2 New', '3 Last']],
  ['none', ['1 One', '1.1 Keep more', '2 New', '3 Last']],
  ['original', ['2 One', '3 Gone', '3.1 Keep lost', '4 Last']],
];

afterEach(() => { setMarkupMode('all'); return closeEditors(); });

describe('the chapters a review view shows', () => {
  it.each(VIEWS)('in "%s"', (mode, want) => {
    const { doc } = open(DOC).state;
    setMarkupMode(mode);
    const numbers = headingNumbers(doc, decimalOutline(), hiddenHeadings(doc));
    expect(shownOutline(doc).map((c) => `${numbers.get(c.pos)!.label.trim()} ${c.text}`)).toEqual(want);
    expect([...headingNumbers(doc, decimalOutline()).values()].map((n) => n.label.trim())).toEqual(['1', '2', '3', '3.1', '4', '5']);
  });

  it('move with all the view shows under them', () => {
    const order = (mode: MarkupMode, act: (e: ReturnType<typeof open>, at: (t: string) => number) => unknown) => {
      const e = open(DOC);
      setMarkupMode(mode);
      act(e, (t) => shownOutline(e.state.doc).find((c) => c.text.startsWith(t))!.pos);
      return e.state.doc.content.content.slice(1).map((n) => n.textContent.split(' ')[0]).join(' ');
    };
    expect(order('none', (e, at) => e.commands.moveChapter(at('One'), 1))).toBe('New new One Gone tail Keep Last last');
    expect(order('all', (e, at) => e.commands.moveChapter(at('One'), 1))).toBe('Gone tail Keep One New new Last last');
    expect(order('none', (e, at) => e.commands.moveChapterTo(at('Last'), at('One')))).toBe('Last last One Gone tail Keep New new');
    expect(order('original', (e, at) => e.commands.moveChapter(at('Last'), -1))).toBe('One Last last Gone tail Keep New new');
  });
});
