// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Decorations a plugin carries through an edit, mapping what it did not recompute, must
// equal the ones it builds afresh for the document that edit left.
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import HardBreak from '@tiptap/extension-hard-break';
import { EditorState, type Transaction } from '@tiptap/pm/state';
import type { DecorationSet } from '@tiptap/pm/view';
import { Table, TableHeader, TableCell, TableRow } from '@tiptap/extension-table';
import { Image } from '../../src/lib/editor/extensions/image';
import { TableCellBorders } from '../../src/lib/editor/extensions/tableCellBorders';
import { UndoRedo } from '@tiptap/extensions';
import { TextStyle } from '@tiptap/extension-text-style';
import { TextEffects } from '../../src/lib/editor/extensions/textEffects';
import { EmphasisMarks } from '../../src/lib/editor/extensions/emphasisMarks';
import { HiddenText } from '../../src/lib/editor/extensions/hiddenText';
import { BlockFontSize } from '../../src/lib/editor/extensions/blockFontSize';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
const img = (wrap = 'inline') => ({ type: 'image', attrs: { src: PNG, width: 100, height: 50, wrap } });
const text = (t: string) => ({ type: 'text', text: t });
const marked = (t: string) => ({ type: 'text', text: t, marks: [{ type: 'textStyle', attrs: { emphasis: 'dot above' } }] });
const cell = (t: string, attrs = {}) => ({ type: 'tableCell', attrs, content: [{ type: 'paragraph', content: [text(t)] }] });

function editor() {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return new Editor({
    element: el,
    extensions: [Document, Paragraph, Text, HardBreak, Image, Table, TableRow, TableHeader, TableCell, TableCellBorders, TextStyle, TextEffects, EmphasisMarks, BlockFontSize],
    content: { type: 'doc', content: [
      { type: 'paragraph', content: [text('before '), marked('marked, here')] },
      { type: 'paragraph', content: [img()] },
      { type: 'paragraph', content: [img(), { type: 'hardBreak' }, text('caption')] },
      { type: 'paragraph', content: [img('topBottom'), text('beside')] },
      { type: 'paragraph', content: [marked('after')] },
      // One thick line, so the row's other cells carry an edge decoration.
      { type: 'table', content: [
        { type: 'tableRow', content: [cell('a1', { borderBottom: '3pt solid #000000' }), cell('b1')] },
        { type: 'tableRow', content: [cell('a2'), cell('b2')] },
      ] },
      // A mark of its own after a closing break, which opens a line of its size.
      { type: 'paragraph', attrs: { markRun: [{ type: 'textStyle', attrs: { fontSize: '36pt' } }] }, content: [text('big mark'), { type: 'hardBreak' }] },
    ] },
  });
}

const shape = (set: DecorationSet | null | undefined) => (set?.find() ?? [])
  .map((d) => `${d.from}-${d.to} ${JSON.stringify((d as unknown as { type: { attrs: object } }).type.attrs)}`).sort();
// Every plugin's decorations, as the state holds them and as a fresh state builds them.
function compare(state: EditorState) {
  const fresh = EditorState.create({ doc: state.doc, plugins: state.plugins });
  for (const plugin of state.plugins) {
    const deco = plugin.props.decorations;
    if (!deco || !plugin.spec.state) continue;
    expect(shape(deco.call(plugin, state) as DecorationSet), plugin.key).toEqual(shape(deco.call(plugin, fresh) as DecorationSet));
  }
}

// Position of the first node of `type` at or after the start of block `n`.
const blockStart = (e: Editor, n: number) => { let pos = 0; for (let i = 0; i < n; i++) pos += e.state.doc.child(i).nodeSize; return pos; };

describe('decorations carried through an edit', () => {
  const edits: [string, (e: Editor) => Transaction][] = [
    ['text typed beside a lone image', (e) => e.state.tr.insertText('x', blockStart(e, 1) + 2)],
    ['the text before an image deleted', (e) => e.state.tr.delete(blockStart(e, 2) + 3, blockStart(e, 2) + 10)],
    ['a line break before the caption', (e) => e.state.tr.insert(blockStart(e, 2) + 2, e.schema.nodes.hardBreak.create())],
    ['a block split and two joined', (e) => e.state.tr.split(blockStart(e, 3) + 2).join(blockStart(e, 1))],
    ['a frame rewrapped in place', (e) => e.state.tr.setNodeAttribute(blockStart(e, 1) + 1, 'wrap', 'topBottom')],
    ['a frame rewrapped by markup', (e) => e.state.tr.setNodeMarkup(blockStart(e, 3) + 1, undefined, { ...e.state.doc.nodeAt(blockStart(e, 3) + 1)!.attrs, wrap: 'inline' })],
    ['a paragraph removed', (e) => e.state.tr.delete(blockStart(e, 2), blockStart(e, 3))],
    ['text typed in a table cell', (e) => e.state.tr.insertText('x', blockStart(e, 5) + 4)],
    ['a cell border changed', (e) => e.state.tr.setNodeAttribute(blockStart(e, 5) + 2, 'borderBottom', null)],
    ['text typed into marked text', (e) => e.state.tr.insertText('xy', 10)],
    ['marks added across blocks', (e) => e.state.tr.addMark(3, blockStart(e, 4) + 3, e.schema.marks.textStyle.create({ emphasis: 'circle below' }))],
    ['marked text joined across blocks', (e) => e.state.tr.delete(12, blockStart(e, 2) + 1)],
    ['text typed before a mark line', (e) => e.state.tr.insertText('x', blockStart(e, 6) + 2)],
    ['the break before a mark line removed', (e) => e.state.tr.delete(blockStart(e, 6) + 9, blockStart(e, 6) + 10)],
    ['a second break closing a mark line', (e) => e.state.tr.insert(blockStart(e, 6) + 10, e.schema.nodes.hardBreak.create())],
    ['a mark line split off', (e) => e.state.tr.split(blockStart(e, 6) + 4)],
    ['a table row removed', (e) => e.state.tr.delete(blockStart(e, 5) + 1, blockStart(e, 5) + 1 + e.state.doc.child(5).child(0).nodeSize)],
  ];
  for (const [name, edit] of edits) {
    it(`match the ones built afresh: ${name}`, () => {
      const e = editor();
      e.view.dispatch(edit(e));
      compare(e.state);
      // And a second edit on top of the carried set.
      e.view.dispatch(e.state.tr.insertText('y', 1));
      compare(e.state);
      e.destroy();
    });
  }

  // Each cell keeps its own decorations: they stand on their words wherever an edit moves the cells.
  it('stay on hidden and marked words in a table', () => {
    const el = document.createElement('div');
    const hidden = (t: string) => ({ type: 'text', text: t, marks: [{ type: 'textStyle', attrs: { hidden: true } }] });
    const td = (...content: object[]) => ({ type: 'tableCell', content: content.map((t) => ({ type: 'paragraph', content: [t] })) });
    const e = new Editor({
      element: el,
      extensions: [Document, Paragraph, Text, Table, TableRow, TableHeader, TableCell, TextStyle, TextEffects, EmphasisMarks, HiddenText, UndoRedo],
      content: { type: 'doc', content: [{ type: 'paragraph', content: [text('above')] },
        { type: 'table', content: Array.from({ length: 6 }, (_, r) => ({ type: 'tableRow', content: [td(text(`r${r}`), hidden(`hide${r}`)), td(marked(`mark${r}`))] })) }] },
    });
    const drawn = () => e.state.plugins.flatMap((p) => ((p.props.decorations && p.spec.state ? p.props.decorations.call(p, e.state) as DecorationSet | null : null)?.find() ?? [])
      .map((d) => e.state.doc.textBetween(d.from, d.to))).filter(Boolean).sort();
    const words = (rows: number[], mark = (r: number) => `mark${r}`) => rows.flatMap((r) => [`hide${r}`, mark(r), mark(r)]).sort();
    const at = (t: string) => { let p = 0; e.state.doc.descendants((n, pos) => { if (n.text === t) p = pos; }); return p; };
    const all = [0, 1, 2, 3, 4, 5];
    expect(drawn()).toEqual(words(all));
    e.view.dispatch(e.state.tr.insertText('x', at('r2') + 1));
    e.view.dispatch(e.state.tr.insertText('x', at('mark3') + 2));
    const typed = words(all, (r) => (r === 3 ? 'maxrk3' : `mark${r}`));
    expect(drawn()).toEqual(typed);
    e.view.dispatch(e.state.tr.split(at('r1') + 1));
    expect(drawn()).toEqual(typed);
    let row = 0;
    e.state.doc.descendants((n, pos) => { if (n.type.name === 'tableRow' && n.textContent.includes('hide4')) row = pos; });
    e.view.dispatch(e.state.tr.delete(row, row + e.state.doc.nodeAt(row)!.nodeSize));
    expect(drawn()).toEqual(typed.filter((w) => !w.endsWith('4')));
    e.commands.undo();
    expect(drawn()).toEqual(typed);
    e.destroy();
  });
});
