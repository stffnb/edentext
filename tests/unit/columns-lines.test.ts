// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { setLayoutWriter } from '../../src/lib/editor/layoutWriter';
import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { extensions } from '../../src/lib/editor/extensions';
import { FLOW_TX, linesWithin, rowsWithin } from '../../src/lib/editor/extensions/columnsFlow';
import { listNumberAt } from '../../src/lib/editor/extensions/listStyle';
import { cutList } from '../../src/lib/editor/joinParts';
import { joinedColumns } from '../../src/lib/export/textExport';
import { groupLines, type LineRect } from '../../src/lib/editor/extensions/columns';
import { roundTrips } from '../docxFixture';
import { changesText } from '../../src/lib/editor/shownChange';

const HEIGHT = 24;
const ADVANCE = 22.1;
const RAISE = 8.5;

// A two-column Hebrew page as measured: 24px runs on a 22.1px advance, a verse
// number 8.5px above the line it opens (which makes that line 8.5px taller), and
// the tops resetting at the column break.
function pageRects(lines: number, raisedEvery: number, breakAt = Infinity): LineRect[] {
  const out: LineRect[] = [];
  let top = 180;
  for (let i = 0; i < lines; i++) {
    if (i === breakAt) top = 180;
    const raised = i % raisedEvery === 0;
    if (raised) out.push({ left: 600, right: 620, top: top - RAISE, height: HEIGHT });
    for (let r = 0; r < 6; r++) out.push({ left: 340 + r * 40, right: 375 + r * 40, top, height: HEIGHT });
    top += ADVANCE + (raised ? RAISE : 0);
  }
  return out;
}

describe('groupLines', () => {
  it('keeps the only lines of two columns side by side apart', () => {
    const rect = (left: number, column?: number) => ({ left, right: left + 90, top: 180, height: HEIGHT, column });
    expect(groupLines([rect(100, 100), rect(300, 300), rect(400, 300)])).toHaveLength(2);
    expect(groupLines([rect(100), rect(300)])).toHaveLength(1);
  });
  it('counts a raised run with its line, not as one of its own', () => {
    expect(groupLines(pageRects(40, 3)).length).toBe(40);
  });

  it('starts a line where the tops reset at a column break', () => {
    expect(groupLines(pageRects(40, 3, 20)).length).toBe(40);
  });

  it('lets no outsized rect swallow the line below it', () => {
    const tall: LineRect[] = [
      { left: 0, right: 10, top: 100, height: 53 },
      { left: 0, right: 10, top: 122, height: 24 },
      { left: 0, right: 10, top: 144, height: 24 },
    ];
    expect(groupLines(tall).length).toBe(3);
  });
});

describe('linesWithin', () => {
  const lines = groupLines(pageRects(40, 3));

  it('measures the budget against the real advances', () => {
    const tenLines = lines[10].top - lines[0].top + 1;
    expect(linesWithin(lines, tenLines, ADVANCE, 1)).toBe(10);
    // What a single median advance for every line would have claimed instead.
    expect(Math.floor(tenLines / ADVANCE)).toBeGreaterThan(10);
  });

  it('stands the median advance in at a column break', () => {
    const broken = groupLines(pageRects(40, 3, 20));
    const budget = ADVANCE * 25 + RAISE * 9;
    expect(linesWithin(broken, budget, ADVANCE, 1)).toBeGreaterThan(20);
  });

  it('scales viewport tops back to document px', () => {
    const tenLines = lines[10].top - lines[0].top + 1;
    const zoomed = lines.map((l) => ({ ...l, top: l.top * 1.5 }));
    expect(linesWithin(zoomed, tenLines, ADVANCE, 1.5)).toBe(10);
  });
});

describe('rowsWithin', () => {
  it('opens the next column for a row that does not fit, and stops after the last', () => {
    // Two columns of 100: 30+30+30 fill the first (10 wasted), the fourth row opens the second.
    expect(rowsWithin([30, 30, 30, 30, 30, 30, 30], 0, 100, 2)).toBe(6);
    // Starting 50 into the flow, one row fits the first column and three the second.
    expect(rowsWithin([30, 30, 30, 30, 30], 50, 100, 2)).toBe(4);
    // Repeated header rows that leave no room for a row are not repeated in the next column.
    expect(rowsWithin([30, 30, 30, 30, 30, 30], 0, 100, 2, 80)).toBe(6);
    // A row taller than a column still takes an empty one.
    expect(rowsWithin([150, 30], 0, 100, 2)).toBe(2);
    // One below other rows runs on from where it starts, as the engine breaks it; one that
    // would run past the last column is left for the next page.
    expect(rowsWithin([60, 120, 10], 0, 100, 2)).toBe(3);
    expect(rowsWithin([60, 150, 10], 0, 100, 2)).toBe(1);
  });
});

describe('setColumns', () => {
  // "2[a b] c": a two-column section holding a and b, then c in one column.
  const shape = (doc: PMNode) => {
    const out: string[] = [];
    doc.forEach((n) => {
      if (n.type.name !== 'columns') { if (n.textContent) out.push(n.textContent); return; }
      const inner: string[] = [];
      n.forEach((c) => inner.push(c.textContent));
      out.push(`${n.attrs.count}[${inner.join(' ')}]`);
    });
    return out.join(' ');
  };
  const run = (html: string, select: string, count: number) => {
    const editor = new Editor({ element: document.createElement('div'), extensions, content: html });
    let from = 0;
    let to = 0;
    editor.state.doc.descendants((n, pos) => {
      if (n.isText && select.includes(n.text!)) { from ||= pos; to = pos + n.nodeSize; }
    });
    const ok = editor.chain().setTextSelection({ from, to }).setColumns(count).run();
    const out = ok ? shape(editor.state.doc) : 'refused';
    editor.destroy();
    return out;
  };
  const section = '<div data-columns="2"><p>a</p><p>b</p><p>c</p></div>';

  it.each([
    ['takes a selection inside a section out of it', section, 'b', 1, '2[a] b 2[c]'],
    ['gives a selection inside a section its own count', section, 'b', 3, '2[a] 3[b] 2[c]'],
    ['takes a whole section out', section, 'a b c', 1, 'a b c'],
    ['puts a selection between plain paragraphs in columns', '<p>a</p><p>b</p><p>c</p>', 'b', 2, 'a 2[b] c'],
    ['joins a paragraph back into the sections around it',
      '<div data-columns="2"><p>a</p></div><p>b</p><div data-columns="2"><p>c</p></div>', 'b', 2, '2[a b c]'],
    ['changes nothing that has no columns to remove', '<p>a</p><p>b</p>', 'b', 1, 'refused'],
  ])('%s', (_, html, select, count, want) => {
    expect(run(html, select, count)).toBe(want);
  });
});

// Columns are the page's layout, a mark or a block's own attrs the text's: an undo or redo
// shows its change (scrolls to the caret) only for the latter.
describe('changesText', () => {
  it.each([
    ['columns for the whole document', '<p>a</p><p>b</p>', (e: Editor) => e.commands.setColumns(2), false],
    ['a section column count', '<div data-columns="2"><p>a</p><p>b</p></div><p>c</p>', (e: Editor) => e.commands.setColumns(3), false],
    ['a section taken out of columns', '<div data-columns="2"><p>a</p><p>b</p></div><p>c</p>', (e: Editor) => e.commands.setColumns(1), false],
    ['bold over a word', '<p>a word</p><p>b</p>', (e: Editor) => e.chain().setTextSelection({ from: 3, to: 7 }).toggleBold().setTextSelection(2).run(), true],
    ['a paragraph centred', '<p>a</p><p>b</p>', (e: Editor) => e.commands.setTextAlign('center'), true],
    ['text typed', '<p>a</p><p>b</p>', (e: Editor) => e.commands.insertContent('x'), true],
  ] as const)('%s, its undo and its redo', (_, html, change, shows) => {
    const editor = new Editor({ element: document.createElement('div'), extensions, content: html });
    editor.commands.setTextSelection(2);
    const was = editor.state;
    expect(change(editor)).toBe(true);
    const changed = editor.state;
    expect(changesText(was, changed)).toBe(shows);
    editor.commands.undo();
    expect(changesText(changed, editor.state)).toBe(shows);
    const undone = editor.state;
    editor.commands.redo();
    expect(changesText(undone, editor.state)).toBe(shows);
    editor.destroy();
  });
});

// A table the columns flow cut at a page holds together only while both parts are in one
// section: an edit giving the second part's fragment other columns leaves two tables, as
// the editor shows them and both files hold them.
describe('a table cut by the columns flow', () => {
  const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const table = (text: string, joinPrev = false) => ({ type: 'table', attrs: { joinPrev }, content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(text)] }] }] });
  const cut = { type: 'doc', content: [
    { type: 'columns', attrs: { count: 2, gapCm: 0.5 }, content: [p('a'), table('row one')] },
    { type: 'columns', attrs: { count: 2, gapCm: 0.5 }, content: [table('row two', true), p('b')] },
    p('tail'),
  ] };
  const tables = (doc: any): string[] => (doc.content ?? []).flatMap((n: any) =>
    n.type === 'table' ? [`${n.attrs?.joinPrev ? '+' : ''}${n.content.length}`] : tables(n));
  it.each<[string, (e: Editor) => void, string[], string[]]>([
    ['stays one when the whole section changes', (e) => { e.commands.setTextSelection(3); e.commands.setColumnGap(1.5); }, ['1', '+1'], ['2']],
    ['parts when only the second fragment does', (e) => {
      const at = e.state.doc.child(0).nodeSize;
      e.view.dispatch(e.state.tr.setNodeMarkup(at, undefined, { count: 2, gapCm: 1.5 }));
    }, ['1', '1'], ['1', '1']],
  ])('%s', async (_, edit, held, read) => {
    const editor = new Editor({ element: document.createElement('div'), extensions, content: cut });
    edit(editor);
    const doc = editor.getJSON();
    editor.destroy();
    expect(tables(doc)).toEqual(held);
    for (const back of await roundTrips(doc)) expect(tables(back)).toEqual(read);
  });
});

// A list the columns flow cut at a page, between two items, two paragraphs of one or in one,
// is the list it was: to the numbers, to the files and to every edit across the cut.
describe('a list cut by the columns flow', () => {
  const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const li = (...content: any[]) => ({ type: 'listItem', content });
  const ol = (attrs: any, ...content: any[]) => ({ type: 'orderedList', attrs, content });
  const ul = (...content: any[]) => ({ type: 'bulletList', content });
  const emptySheet = { paragraph: {}, character: {}, table: {}, list: {} };
  const section = { type: 'doc', content: [
    { type: 'columns', attrs: { count: 2, gapCm: 0.5 }, content: [
      ol({ start: 4 }, li(p('alpha'), p('alpha two')), li(p('beta'), ol({}, li(p('beta one'), ul(li(p('dot a')), li(p('dot b')))), li(p('beta two')))), li(p('gamma'))),
      p('between'),
      ol({ start: 7, continueNumbering: true }, li(p('delta')), li(p('epsilon'))),
      ul(li(p('dash one')), li(p('dash two'))),
    ] },
    p('tail'),
  ] };
  const open = (content: any = section) => new Editor({ element: document.createElement('div'), extensions, content });
  const textAt = (doc: PMNode, text: string, off = 0) => {
    let at = -1;
    doc.descendants((n, pos) => { if (at < 0 && n.isText && n.text!.startsWith(text)) at = pos + off; });
    return at;
  };
  const cut = (e: Editor, text: string, off: number) => {
    const tr = e.state.tr;
    expect(cutList(tr, textAt(tr.doc, text, off))).not.toBeNull();
    e.view.dispatch(tr.setMeta('addToHistory', false).setMeta(FLOW_TX, true));
  };
  const numbers = (doc: PMNode) => {
    const out: string[] = [];
    doc.descendants((n, pos, parent) => {
      if (n.isTextblock && !n.attrs.joinPrev && parent?.type.name === 'listItem') out.push(`${n.textContent[0]}${listNumberAt(doc, pos + 1, emptySheet)?.shown ?? '-'}`);
    });
    return out;
  };
  const cuts: [string, number][] = [['alpha two', 0], ['alpha', 2], ['beta', 0], ['beta', 3], ['beta one', 0], ['dot a', 0], ['dot b', 0], ['dot b', 2], ['beta two', 0], ['gamma', 0], ['gamma', 3], ['epsilon', 0], ['epsilon', 4], ['dash two', 0]];

  it.each(cuts)('at "%s" + %i: one list in the numbers and the files', async (text, off) => {
    const editor = open();
    const was = editor.state, whole = was.doc, shown = numbers(whole), read = await roundTrips(editor.getJSON());
    cut(editor, text, off);
    const { doc } = editor.state;
    expect(doc.childCount).toBe(3);
    if (off === 0) expect(numbers(doc)).toEqual(shown);
    expect(joinedColumns(doc).toJSON()).toEqual(whole.toJSON());
    expect(changesText(was, editor.state)).toBe(false);
    expect(await roundTrips(editor.getJSON())).toEqual(read);
    editor.commands.setTextSelection(4);
    editor.commands.setColumns(1);
    expect(JSON.stringify(editor.getJSON())).not.toContain('"joinPrev":true');
    editor.destroy();
  });

  // Paragraphs whose section a page end parted: between two of them, or in one.
  const box = { type: 'contentControl', attrs: { kind: 'checkbox' } };
  it.each<[string, string, number, string, number]>([
    ['Backspace', 'second', 0, 'Backspace', 0],
    ['Delete before', 'second', 0, 'Delete', -1],
    ['Enter at the rest', 'second', 3, 'Enter', 0],
    ['Enter in the rest', 'second', 3, 'Enter', 1],
    ['Enter in a checklist item\'s rest', ' task', 3, 'Enter', 0],
  ])('%s at a page end acts as in one section', (_, text, off, name, move) => {
    const act = (parted: boolean) => {
      const editor = open({ type: 'doc', content: [{ type: 'columns', attrs: { count: 2, gapCm: 0.5 }, content: [
        p('first'), p('second'), ul(li({ type: 'paragraph', content: [box, { type: 'text', text: ' task one' }] })) ] }, p('tail')] });
      const at = textAt(editor.state.doc, text, off);
      if (parted && text === ' task') cut(editor, text, off);
      else if (parted) {
        const attrs = editor.state.doc.child(0).attrs, { columns, paragraph } = editor.schema.nodes;
        editor.view.dispatch(editor.state.tr.split(off ? at : at - 1, off ? 2 : 1, off
          ? [{ type: columns, attrs }, { type: paragraph, attrs: { joinPrev: true } }] : [{ type: columns, attrs }]).setMeta('addToHistory', false).setMeta(FLOW_TX, true));
      }
      const { doc } = editor.state;
      const seam = off ? textAt(doc, text === ' task' ? 'sk one' : 'ond') : textAt(doc, 'second');
      const caret = move < 0 ? textAt(doc, 'first', 5) : (parted ? seam : at) + move;
      editor.commands.setTextSelection(caret);
      editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key: name })));
      const after = joinedColumns(editor.state.doc).toJSON();
      editor.destroy();
      return after;
    };
    expect(act(true)).toEqual(act(false));
  });

  // Two people at the cut: a join would write the list past it anew, twice in the shared text.
  it.each([['Enter', 0, 'one task| two'], ['Backspace', 0, 'one tas two'], ['Enter', 2, 'one task t|wo']] as const)(
    '%s at a list\'s cut in a session leaves the items past it alone (%i)', (name, move, text) => {
      const editor = open({ type: 'doc', content: [{ type: 'columns', attrs: { count: 2, gapCm: 0.5 }, content: [ul(li(p('one task two')), li(p('three')))] }, p('tail')] });
      cut(editor, 'one task two', 8);
      setLayoutWriter(editor.view, () => false);
      editor.commands.setTextSelection(textAt(editor.state.doc, ' two') + move);
      const parts: number[] = [];
      editor.on('transaction', ({ transaction: t }) => parts.push(t.doc.childCount));
      const event = new KeyboardEvent('keydown', { key: name });
      if (!editor.view.someProp('handleKeyDown', (f) => f(editor.view, event)) && name === 'Backspace') {
        const { from } = editor.state.selection;
        editor.view.dispatch(editor.state.tr.delete(from - 1, from));
      }
      const items: string[] = [];
      joinedColumns(editor.state.doc).descendants((n) => { if (n.type.name === 'listItem') items.push(n.textContent); });
      expect(items.slice(0, -1).join('|')).toBe(text);
      expect([...new Set(parts)]).toEqual([3]);
      setLayoutWriter(editor.view, null);
      editor.destroy();
    });

  it.each(cuts)('copied over the cut at "%s" + %i: as from the list in one', (text, off) => {
    const copied = (parted: boolean, from: string) => {
      const editor = open();
      if (parted) cut(editor, text, off);
      const { doc } = editor.state;
      editor.commands.setTextSelection({ from: textAt(doc, from, 1), to: textAt(doc, 'tail') - 5 });
      const { dom } = editor.view.serializeForClipboard(editor.state.selection.content());
      editor.destroy();
      return dom.innerHTML;
    };
    expect(copied(true, 'al')).toEqual(copied(false, 'al'));
    if (off) return;
    expect(copied(true, text)).toEqual(copied(false, text));
  });

  const key = (name: string, shiftKey = false) => (e: Editor) => {
    const event = new KeyboardEvent('keydown', { key: name, shiftKey });
    e.view.someProp('handleKeyDown', (f) => f(e.view, event));
  };
  it.each<[string, string, number, (e: Editor) => void]>([
    ['Enter in it', 'gamma', 0, key('Enter')],
    ['Backspace at its start', 'gamma', 0, key('Backspace')],
    ['Delete before it', 'beta two', -1, (e) => { e.commands.setTextSelection(textAt(e.state.doc, 'dot b', 5)); key('Delete')(e); }],
    ['Tab', 'gamma', 0, key('Tab')],
    ['Shift+Tab', 'beta two', 0, key('Tab', true)],
    ['bullets off', 'dash two', 0, (e) => { e.commands.toggleBulletList(); }],
    ['numbers for bullets', 'dash two', 0, (e) => { e.commands.toggleOrderedList(); }],
    ['a sort', 'epsilon', 0, (e) => { e.commands.sortParagraphs({ descending: true }); }],
    ['a deletion across it', 'gamma', 0, (e) => { e.commands.setTextSelection({ from: textAt(e.state.doc, 'beta two', 2), to: textAt(e.state.doc, 'gamma', 2) }); e.commands.deleteSelection(); }],
  ])('%s acts as in one list, and undo takes it back', (_, text, off, edit) => {
    const run = (cutFirst: boolean) => {
      const editor = open();
      if (cutFirst) cut(editor, text, Math.max(0, off));
      const before = joinedColumns(editor.state.doc).toJSON();
      editor.commands.setTextSelection(textAt(editor.state.doc, text));
      edit(editor);
      const after = joinedColumns(editor.state.doc).toJSON();
      expect(after, `cut: ${cutFirst}`).not.toEqual(before);
      editor.commands.undo();
      expect(joinedColumns(editor.state.doc).toJSON()).toEqual(before);
      editor.commands.redo();
      expect(joinedColumns(editor.state.doc).toJSON()).toEqual(after);
      editor.destroy();
      return after;
    };
    expect(run(true)).toEqual(run(false));
  });
});
