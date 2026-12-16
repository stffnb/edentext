// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { Editor, getSchema } from '@tiptap/core';
import { outlineViewKey, setOutlineView } from '../../src/lib/editor/extensions/outlineView';
import { Node as PMNode } from '@tiptap/pm/model';
import type { DecorationSet } from '@tiptap/pm/view';
import { extensions } from '../../src/lib/editor/extensions';
import { outline, chapterMove, chapterMoveTo, chapterLevels } from '../../src/lib/editor/extensions/outline';

const schema = getSchema(extensions);

const h = (level: number, text: string) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] });
const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

// "A" owning "A.1", then "B": the shape every chapter operation has to get right.
const doc = () => PMNode.fromJSON(schema, {
  type: 'doc',
  content: [h(1, 'A'), p('a text'), h(2, 'A.1'), p('a1 text'), h(1, 'B'), p('b text')],
});

// The move as the command performs it, so the test exercises the real positions.
// A number is a step to the sibling; `{ to }` drags it before that chapter, or past the body.
function move(node: PMNode, index: number, dir: -1 | 1 | { to: number | 'end' }): string | null {
  const list = outline(node);
  const plan = typeof dir === 'number'
    ? chapterMove(list, list[index].pos, dir)
    : chapterMoveTo(list, list[index].pos, dir.to === 'end' ? list[list.length - 1].end : list[dir.to].pos);
  if (!plan) return null;
  const slice = node.slice(plan.from, plan.to);
  const cut = node.replace(plan.from, plan.to, PMNode.fromJSON(schema, { type: 'doc' }).slice(0, 0));
  const out = cut.replace(plan.at, plan.at, slice);
  const parts: string[] = [];
  out.forEach((n) => parts.push(n.textContent));
  return parts.join('|');
}

describe('outline', () => {
  it('gives each chapter the blocks up to the next heading of its level or above', () => {
    const d = doc();
    const list = outline(d);
    expect(list.map((e) => `${e.level}:${e.text}`)).toEqual(['1:A', '2:A.1', '1:B']);
    // A owns everything up to B; A.1 only its own paragraph.
    expect(d.slice(list[0].pos, list[0].end).content.childCount).toBe(4);
    expect(d.slice(list[1].pos, list[1].end).content.childCount).toBe(2);
    expect(list[2].end).toBe(d.content.size);
  });

  it('moves a chapter with everything under it', () => {
    expect(move(doc(), 2, -1)).toBe('B|b text|A|a text|A.1|a1 text');
    expect(move(doc(), 0, 1)).toBe('B|b text|A|a text|A.1|a1 text');
  });

  it('drags a chapter before any heading or to the end, keeping its levels', () => {
    expect(move(doc(), 2, { to: 1 })).toBe('A|a text|B|b text|A.1|a1 text');
    expect(move(doc(), 1, { to: 'end' })).toBe('A|a text|B|b text|A.1|a1 text');
    expect(move(doc(), 0, { to: 1 })).toBeNull(); // into itself
    expect(move(doc(), 1, { to: 2 })).toBeNull(); // where it already ends
  });

  it('leaves the notes section out of the last chapter', () => {
    const withNotes = PMNode.fromJSON(schema, {
      type: 'doc',
      content: [h(1, 'A'), p('a text'), h(1, 'B'), p('b text'),
        { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1' }, content: [{ type: 'text', text: 'note' }] }] }],
    });
    expect(move(withNotes, 1, -1)).toBe('B|b text|A|a text|note');
  });

  it('has no sibling to swap with at the ends, or alone at its level', () => {
    expect(move(doc(), 0, -1)).toBeNull();
    expect(move(doc(), 2, 1)).toBeNull();
    // A.1 is the only level-2 chapter, and a move never leaves its own level.
    expect(move(doc(), 1, 1)).toBeNull();
  });

  it('promotes and demotes the whole subtree', () => {
    const list = outline(doc());
    expect(chapterLevels(list, list[0].pos, 1, 6)).toEqual([
      { pos: list[0].pos, level: 2 }, { pos: list[1].pos, level: 3 },
    ]);
    // Only the chapter itself, when nothing is under it.
    expect(chapterLevels(list, list[2].pos, 1, 6)).toEqual([{ pos: list[2].pos, level: 2 }]);
  });

  // A multi-column section is body text: its headings are chapters, and a move takes whole
  // blocks of one container, a columns block whole, never split.
  it('lists the headings of a columns section and moves only whole blocks', () => {
    const cols = (...content: unknown[]) => ({ type: 'columns', attrs: { count: 2 }, content });
    const d = PMNode.fromJSON(schema, { type: 'doc', content: [
      h(1, 'A'), p('a'), cols(h(1, 'B'), p('b'), h(2, 'B1'), p('b1'), h(2, 'B2'), p('b2'), h(2, 'B3'), p('b3')), h(1, 'C'), p('c'), cols(p('x'), h(1, 'D'), p('d')),
    ] });
    expect(outline(d).map((e) => e.text)).toEqual(['A', 'B', 'B1', 'B2', 'B3', 'C', 'D']);
    // B starts its section: the whole section moves before A, and A after it.
    expect(move(d, 1, -1)).toBe('BbB1b1B2b2B3b3|A|a|C|c|xDd');
    expect(move(d, 0, 1)).toBe('BbB1b1B2b2B3b3|A|a|C|c|xDd');
    // Inside one section a chapter swaps with its sibling there.
    expect(move(d, 2, 1)).toBe('A|a|BbB2b2B1b1B3b3|C|c|xDd');
    // C ends inside a section and D starts inside one: either would split it.
    expect(move(d, 3, 1)).toBeNull(); // B3 runs to C, past the section
    expect(move(d, 5, -1)).toBeNull();
    expect(move(d, 6, { to: 0 })).toBeNull();
    expect(move(d, 0, { to: 6 })).toBeNull();
  });

  it('refuses a shift that would take any of the subtree out of range', () => {
    const list = outline(doc());
    expect(chapterLevels(list, list[0].pos, -1, 6)).toBeNull(); // A is already level 1
    expect(chapterLevels(list, list[0].pos, 1, 2)).toBeNull();  // A.1 would reach 3
    expect(chapterLevels(list, list[1].pos, -1, 6)).toEqual([{ pos: list[1].pos, level: 1 }]);
  });
});

// View ▸ Outline: the headings alone, a fold hiding its chapter; a view, never the document.
describe('outline view', () => {
  it('shows the headings, folds a chapter through edits and leaves the document alone', () => {
    const editor = new Editor({ element: document.createElement('div'), extensions, content: doc().toJSON() });
    try {
      const before = editor.getJSON();
      const shown = () => {
        const decos = outlineViewKey.getState(editor.state)!.decos;
        const out: string[] = [];
        editor.state.doc.forEach((n, pos) => {
          if (!decos.find(pos + 1, pos + 1, (s) => s.outlineHidden === true).length) out.push(n.textContent);
        });
        return out;
      };
      editor.view.dispatch(setOutlineView(editor.state.tr, true));
      expect(shown()).toEqual(['A', 'A.1', 'B']);
      editor.view.dispatch(editor.state.tr.setMeta(outlineViewKey, { toggle: outline(editor.state.doc)[0].pos }));
      expect(shown()).toEqual(['A', 'B']);
      // Text typed into the heading moves the fold along with it.
      editor.view.dispatch(editor.state.tr.insertText('x', 1));
      expect(shown()).toEqual(['xA', 'B']);
      // The block holding the caret shows, or typing into it would go nowhere visible.
      const plugin = outlineViewKey.get(editor.state)!;
      const drawn = () => plugin.props.decorations!.call(plugin, editor.state) as DecorationSet;
      const hiddenAt = (pos: number) => drawn().find(pos, pos + 1, (s) => s.outlineHidden === true).filter((d) => d.from === pos).length;
      const para = editor.state.doc.content.size - editor.state.doc.lastChild!.nodeSize;
      expect(hiddenAt(para)).toBe(1);
      editor.commands.setTextSelection(para + 1);
      expect(hiddenAt(para)).toBe(0);
      editor.view.dispatch(setOutlineView(editor.state.tr, false));
      expect(outlineViewKey.getState(editor.state)!.decos.find().length).toBe(0);
      editor.commands.undo();
      expect(editor.getJSON()).toEqual(before);
    } finally {
      editor.destroy();
    }
  });

  it('shows a columns section\'s headings, folds through it and deletes a chapter in it', () => {
    const cols = (...content: unknown[]) => ({ type: 'columns', attrs: { count: 2 }, content });
    const editor = new Editor({ element: document.createElement('div'), extensions, content: {
      type: 'doc', content: [h(1, 'A'), p('a'), cols(p('x'), h(2, 'A1'), p('a1')), h(1, 'B'), p('b')],
    } });
    try {
      const shown = () => {
        const decos = outlineViewKey.getState(editor.state)!.decos;
        const out: string[] = [];
        editor.state.doc.descendants((n, pos) => {
          if (!n.isTextblock) return true;
          const $p = editor.state.doc.resolve(pos);
          const starts = [pos, ...($p.depth ? [$p.before(1)] : [])];
          if (!starts.some((at) => decos.find(at, at + 1, (s) => s.outlineHidden === true).some((d) => d.from === at))) out.push(n.textContent);
          return false;
        });
        return out;
      };
      editor.view.dispatch(setOutlineView(editor.state.tr, true));
      expect(shown()).toEqual(['A', 'A1', 'B']);
      editor.view.dispatch(editor.state.tr.setMeta(outlineViewKey, { toggle: 0 }));
      expect(shown()).toEqual(['A', 'B']);
      editor.commands.deleteChapter(outline(editor.state.doc)[1].pos);
      const left: string[] = [];
      editor.state.doc.descendants((n) => (n.isTextblock ? (left.push(n.textContent), false) : true));
      expect(left).toEqual(['A', 'a', 'x', 'B', 'b']);
    } finally {
      editor.destroy();
    }
  });
});
