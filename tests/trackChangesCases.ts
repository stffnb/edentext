// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The edits every recording leg runs, unit and LibreOffice alike.
import { Editor } from '@tiptap/core';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { CellSelection, deleteCellSelection } from '@tiptap/pm/tables';
import { extensions } from '../src/lib/editor/extensions';
import { insertCoverPage, removeCoverPage } from '../src/lib/editor/coverPage';
import { buildCover } from '../src/lib/templates/coverPages';
import { applyChart } from '../src/lib/editor/chart';
import { FRAME_PLACED } from '../src/lib/editor/frameOrder';
import { MOVING } from '../src/lib/editor/extensions/trackChanges';
import { insertWordArt, WORDART_STYLES } from '../src/lib/editor/wordArt';
import { joinNextItem } from '../src/lib/editor/extensions/listJoin';
import { FrameSelection } from '../src/lib/editor/frameSelection';
import { sampleChart } from '../src/lib/utils/chartData';

// jsdom has none, and a text box's view observes its size.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
// Scrolling a selection into view measures a range, which jsdom cannot.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0 }) as DOMRect;
// With a measurable range a match is scrolled to through an element, which jsdom cannot either.
Element.prototype.scrollIntoView ??= () => {};

type Act = (e: Editor) => unknown;

// A one-pixel picture.
const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';

const settled = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };

export function open(content: unknown) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  // A case's start is HTML, or JSON where HTML cannot say it (a cover page's bookmark)
  const start = typeof content === 'string' && content.startsWith('{') ? JSON.parse(content) : content;
  return new Editor({ element, extensions, content: start as string });
}

export const select = (e: Editor, from: number, to = from) =>
  e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, from, to)));

export async function edit(e: Editor, steps: Act[]) {
  for (const step of steps) { step(e); await settled(); }
}

export const THREE = '<p>aaaa</p><p>bbbb</p><p>cccc</p>';
const NESTED = '<ul><li><p>one</p><ul><li><p>sub</p></li></ul></li><li><p>two</p></li></ul>';
const LIST = '<ul><li><p>one</p></li><li><p>two</p></li></ul><p>tail</p>';

export const del = (from: number, to: number): Act[] => [(e) => select(e, from, to), (e) => e.commands.deleteSelection()];
export const enter = (at: number): Act[] => [(e) => select(e, at), (e) => e.commands.splitBlock()];

const TABLE = '<table><tbody><tr><td><p>a1</p></td><td><p>b1</p></td></tr><tr><td><p>a2</p></td><td><p>b2</p></td></tr></tbody></table><p>tail</p>';
const TALL = '<table><tbody><tr><td colspan="2"><p>a</p></td></tr><tr><td><p>b</p></td><td><p>c</p></td></tr></tbody></table><p>t</p>';
const inCell = (at: number): Act => (e) => select(e, at);
const grid = (...rows: string[][]) => `<table><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td><p>${c}</p></td>`).join('')}</tr>`).join('')}</tbody></table><p>tail</p>`;
// The cells from the `from`-th to the `to`-th in document order.
export const cells = (from: number, to: number): Act => (e) => {
  const at: number[] = [];
  e.state.doc.descendants((n, pos) => { if (n.type.spec.tableRole === 'cell') at.push(pos); });
  e.view.dispatch(e.state.tr.setSelection(CellSelection.create(e.state.doc, at[from], at[to])));
};
// What a key press puts over a selection, and a paste of text or HTML.
export const type = (text: string): Act => (e) => e.view.dispatch(e.state.tr.insertText(text).scrollIntoView());
const paste = (html: string): Act => (e) => e.view.pasteHTML(html, new Event('paste') as ClipboardEvent);
const IMG = `<img src="${PIC}">`;
const merge: Act[] = [(e) => e.commands.mergeCells()];

const field: Act = (e) => e.commands.insertContent({ type: 'pageNumber' });
// A triple click in a cell selects the cell; its content by kind, and what is done to it.
const HELD: [string, string][] = [
  ['text', '<p>a1</p>'], ['nothing', '<p></p>'], ['two paragraphs', '<p style="text-align:center"><b>a1</b></p><p>a2</p>'], ['a figure aligned right', '<p style="text-align:right">1,200</p>'],
  ['a heading', '<h2>a</h2>'], ['a list', '<ul><li><p>l1</p></li><li><p>l2</p></li></ul>'], ['text and a list', '<p>a</p><ul><li><p>l1</p></li></ul>'], ['a list and text', '<ul><li><p>l1</p></li></ul><p>a</p>'],
  ['a picture', IMG], ['a picture between text', `<p>a</p>${IMG}<p>c</p>`], ['a table', '<table><tbody><tr><td><p>n</p></td></tr></tbody></table><p>t</p>'],
];
const clearCells: Act = (e) => deleteCellSelection(e.state, e.view.dispatch);
const OVER: [string, Act[]][] = [
  ['typed over', [type('X'), type('Y')]], ['emptied', [clearCells]], ['emptied, then typed in', [clearCells, type('X')]],
  ['a paragraph pasted over', [paste('<p>P</p>')]], ['two paragraphs pasted over', [paste('<p>P</p><p>Q</p>')]], ['a list pasted over', [paste('<p>o</p><ul><li>P</li><li>Q</li></ul>')]],
  ['a cell pasted over', [paste('<table><tr><td><p>P</p></td></tr></table>')]],
];
// Blocks that keep their own kind, over the cells where that matters.
const BLOCKS_OVER: [string, Act[]][] = [
  ['a list alone pasted over', [paste('<ul><li>P</li><li>Q</li></ul>')]], ['a numbered item pasted over', [paste('<ol><li>P</li></ol>')]], ['a heading pasted over', [paste('<h2>P</h2>')]],
  ['a centred paragraph pasted over', [paste('<p style="text-align:center">P</p><p>Q</p>')]],
  ['a table and text pasted over', [paste('<table><tr><td><p>P</p></td></tr></table><p>Q</p>')]],
];
export const CELL_CASES: [string, string, Act[]][] = [
  ...HELD.flatMap(([held, html]) => OVER.map(([done, steps]): [string, string, Act[]] => [`a cell of ${held}, ${done}`, `<table><tbody><tr><td>${html}</td><td><p>b</p></td></tr></tbody></table><p>tail</p>`, [cells(0, 0), ...steps]])),
  ...HELD.filter(([held]) => /^(text|a list|a figure.*)$/.test(held)).flatMap(([held, html]) => BLOCKS_OVER.map(([done, steps]): [string, string, Act[]] => [`a cell of ${held}, ${done}`, `<table><tbody><tr><td style="background-color:#ffff00">${html}</td><td><p>b</p></td></tr></tbody></table><p>tail</p>`, [cells(0, 0), ...steps]])),
  ['a list pasted over a merged cell', TALL, [cells(0, 0), paste('<ul><li>P</li><li>Q</li></ul>')]],
  ...OVER.flatMap(([done, steps]): [string, string, Act[]][] => [[`two cells, ${done}`, TABLE, [cells(0, 1), ...steps]], [`cells selected backwards, ${done}`, TABLE, [cells(3, 0), ...steps]],
    [`a paragraph, ${done}`, THREE, [(e) => select(e, 7, 11), ...steps.map((s) => (s === clearCells ? (e: Editor) => e.commands.deleteSelection() : s))]],
    [`a list item, ${done}`, LIST, [(e) => select(e, 3, 6), ...steps.map((s) => (s === clearCells ? (e: Editor) => e.commands.deleteSelection() : s))]]]),
];

const table: Act = (e) => e.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: false });
const BLANK = '<p>aaaa</p><p></p><p>cccc</p>';

/** Edits of a table's structure; `at` is inside its second row's first cell. */
const TITLED = '<p>top</p><table><tbody><tr><td colspan="2"><p>ab</p></td></tr><tr><td><p>c</p></td><td><p>d</p></td></tr></tbody></table><p>end</p>';
export const TABLE_CASES: [string, string, Act[]][] = [
  ['a row deleted', TABLE, [inCell(14), (e) => e.commands.deleteRow()]],
  ['a column deleted', TABLE, [inCell(14), (e) => e.commands.deleteColumn()]],
  ['the table deleted', TABLE, [inCell(14), (e) => e.commands.deleteTable()]],
  ['two columns deleted', grid(['a', 'b', 'c'], ['d', 'e', 'f']), [cells(0, 1), (e) => e.commands.deleteColumn()]],
  ['two empty columns deleted', grid(['', '', 'c'], ['', '', 'f']), [cells(0, 1), (e) => e.commands.deleteColumn()]],
  ['the table deleted over its cells', TABLE, [cells(2, 3), (e) => e.commands.deleteColumn()]],
  ['the table of pictures deleted over its cells', grid([IMG, IMG], ['', '']), [cells(0, 3), (e) => e.commands.deleteRow()]],
  ['a row inserted', TABLE, [inCell(14), (e) => e.commands.addRowAfter()]],
  ['a column inserted', TABLE, [inCell(14), (e) => e.commands.addColumnBefore()]],
  ['a column deleted under a merged title', TITLED, [inCell(15), (e) => e.commands.deleteColumn()]],
  ['a row deleted under a merged cell', TABLE.replace('<td>', '<td rowspan="2">').replace('<td><p>a2</p></td>', ''), [inCell(9), (e) => e.commands.deleteRow()]],
  ['a note inserted', THREE, [(e) => select(e, 3), (e) => e.commands.insertNote('footnote')]],
  ['a text box inserted', THREE, [(e) => select(e, 3), (e) => e.commands.insertTextBox()]],
  ['a field put over one just inserted', THREE, [(e) => select(e, 3), field, (e) => e.commands.setNodeSelection(3), field]],
  ['Enter in a cell', TABLE, [inCell(5), (e) => e.commands.splitBlock()]],
  ['a table inserted', THREE, [(e) => select(e, 7), (e) => e.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: false })]],
  ['a table in an empty document', '<p></p>', [(e) => select(e, 1), table]],
  ['a table cutting a list', LIST, [(e) => select(e, 3), table]],
  ['a table cutting a nested list', NESTED, [(e) => select(e, 10), table]],
];

// As a drop that ProseMirror fits across lists.
const fittedDrop = (from: number, to: number, at: number): Act => (e) => {
  const { tr, doc } = e.state, slice = doc.slice(from, to);
  tr.setSelection(TextSelection.create(doc, from, to)).deleteSelection();
  e.view.dispatch(tr.replaceRange(tr.mapping.map(at), tr.mapping.map(at), slice).setMeta('uiEvent', 'drop'));
};

const NESTED_DEEP = '<ul><li><p>first</p><ul><li><p>nested</p><ul><li><p>deeper</p></li></ul></li></ul></li><li><p>last</p></li></ul>';
const liftSubList = (from: number, to: number): Act => (e) => {
  const { tr, doc } = e.state, items = doc.nodeAt(from)!.content;
  e.view.dispatch(tr.delete(from, to).insert(from + 1, items));
};

/** Edits ProseMirror fits around lists, where rejecting has to give the document back. */
export const LIST_FIT_CASES: [string, string, Act[]][] = [
  ['list items dropped before an item\'s sub-list and the items after it', '<ul><li><p>first</p><ul><li><p>nested</p></li></ul></li><li><p>last</p></li></ul><ol><li><p>one</p></li></ol><p>x</p><ol><li><p>two</p></li></ol>', [(e) => select(e, 35, 47), fittedDrop(35, 47, 3)]],
  ['the same dropped inside the item\'s text', '<ul><li><p>first</p><ul><li><p>nested</p></li></ul></li><li><p>last</p></li></ul><ol><li><p>one</p></li></ol><p>x</p><ol><li><p>two</p></li></ol>', [(e) => select(e, 35, 47), fittedDrop(35, 47, 5)]],
  // Delete at an item's end, as joinForward lifts the sub-list after it.
  ['a sub-list lifted by Delete after one\'s own text', NESTED_DEEP, [(e) => select(e, 8), (e) => e.commands.insertContent(' xx'), liftSubList(12, 36)]],
];

const key = (name: string): Act => (e) => e.commands.keyboardShortcut(name);
const TWO = '<p>PP</p><p>QQ</p>';
const TWO_ITEMS = '<ul><li><p>LL</p></li><li><p>MM</p></li></ul>';
const SUBS = '<ul><li><p>one</p><ul><li><p>aa</p></li><li><p>bb</p></li></ul></li><li><p>two</p></li></ul><p>tail</p>';
const CENTERED = '<h1>Head</h1><p style="text-align: center">body</p><p>tail</p>';
const NUMBERED = '<ol><li><p>one</p></li><li><p>two</p></li></ol><p>mid</p><ol start="3"><li><p>three</p></li></ol><p>tail</p>';

/** Edits that hand a block's format or lists to another one: rejecting has to find them. */
export const HANDED_CASES: [string, string, Act[]][] = [
  ['paragraphs pasted at a heading\'s start', CENTERED, [(e) => select(e, 1), paste(TWO)]],
  ['the same into its text, after one\'s own word there', CENTERED, [(e) => select(e, 1), (e) => e.commands.insertContent('xy'), (e) => select(e, 2), paste(TWO)]],
  ['paragraphs pasted over text up to a heading', '<p>aaaa</p><p>bbbb</p><h1>Head</h1><p>tail</p>', [(e) => select(e, 2, 13), paste(TWO)]],
  ['a list pasted at the start of a paragraph just centred', THREE, [(e) => select(e, 7), (e) => e.commands.setTextAlign('center'), paste(TWO_ITEMS)]],
  ['a list pasted, joined to one paragraph again', CENTERED, [(e) => select(e, 7), paste(TWO_ITEMS), (e) => select(e, 14), (e) => e.commands.joinBackward()]],
  ['a list pasted into an empty paragraph made an item', BLANK, [(e) => select(e, 7), (e) => e.commands.toggleBulletList(), paste(TWO_ITEMS)]],
  ['a list pasted at a struck word whose paragraph an Enter ended', THREE, [(e) => select(e, 7, 9), key('Enter'), (e) => select(e, 7), paste(TWO_ITEMS)]],
  ['centred and empty paragraphs pasted before one', THREE, [(e) => select(e, 7), paste('<p>PP</p><p style="text-align: center">QQ</p><p></p>')]],
  ['a centred paragraph put before one', THREE, [(e) => e.view.dispatch(e.state.tr.insert(6, e.schema.nodes.paragraph.create({ textAlign: 'center' }, e.schema.text('new'))))]],
  ['a page break on the empty paragraph an Enter opened above', THREE, [(e) => select(e, 7), key('Enter'), (e) => select(e, 7), (e) => e.commands.insertPageBreak()]],
  ['a page break on an empty paragraph, then Enter', BLANK, [(e) => select(e, 7), (e) => e.commands.insertPageBreak(), key('Enter')]],
  ['a list pasted behind one\'s own word at a paragraph\'s start', THREE, [(e) => select(e, 7), (e) => e.commands.insertContent('xy'), paste(TWO_ITEMS)]],
  ['blocks pasted above a heading an Enter follows', CENTERED, [(e) => select(e, 1), key('Enter'), (e) => select(e, 3), paste('<h2>HH</h2><p style="text-align: center">CC</p>')]],
  ['the first of two sub-items out of its list', SUBS, [(e) => select(e, 10), (e) => e.commands.toggleBulletList()]],
  ['Enter twice in a numbered list', NUMBERED, [(e) => select(e, 6), key('Enter'), key('Enter')]],
  ['paragraphs pasted into an item two numbered lists joined over', NUMBERED, [(e) => select(e, 17), (e) => e.commands.toggleOrderedList(), (e) => e.commands.setTextSelection(e.state.selection.$from.start()), paste(TWO)]],
  ['a sub-item\'s parent out of its list, then all in one', SUBS, [(e) => select(e, 4), (e) => e.commands.toggleBulletList(), (e) => select(e, 2, e.state.doc.content.size - 2), (e) => e.commands.toggleBulletList()]],
];

/** Blocks taking the place of what was there: its removal is a change of its own. */
export const REPLACE_CASES: [string, string, Act[]][] = [
  ['a picture put over a picture', '<p>aa<img src="a.png">bb</p>', [(e) => e.commands.setNodeSelection(3), (e) => e.commands.insertContent({ type: 'image', attrs: { src: 'b.png' } })]],
  ['a table in an empty paragraph', BLANK, [(e) => select(e, 7), table]],
  ['a table over a selected paragraph', THREE, [(e) => select(e, 7, 11), table]],
  ['a table over part of a paragraph', THREE, [(e) => select(e, 8, 10), table]],
  ['a table over two paragraphs', THREE, [(e) => select(e, 2, 9), table]],
  ['Enter over a heading up to the next paragraph', '<h1>Head</h1><p>body</p><p>t</p>', [(e) => select(e, 1, 7), (e) => e.commands.splitBlock()]],
  ['the same after an Enter in the heading', '<h1>Head</h1><p>body</p><p>t</p>', [(e) => select(e, 2), (e) => e.commands.splitBlock(), (e) => select(e, 4, 9), (e) => e.commands.splitBlock()]],
  ['typing over one\'s own heading\'s mark', THREE, [...enter(7), (e) => select(e, 7), (e) => e.commands.insertContent('xy'), (e) => e.commands.setParagraphStyle('Heading 1'), (e) => select(e, 8, 12), (e) => e.commands.insertContent('z')]],
  ['typing over one\'s own list item\'s mark', LIST, [...enter(17), (e) => select(e, 17), (e) => e.commands.insertContent('xy'), (e) => e.commands.toggleBulletList(), (e) => select(e, 18, 24), (e) => e.commands.insertContent('z')]],
  ['words of two lists dropped behind a paragraph', '<p>head</p><ul><li><p>one</p></li></ul><p>nn</p><ol><li><p>two</p></li></ol><p>end</p>', [(e) => select(e, 10, 23), fittedDrop(10, 23, 5)]],
  ['a column through a merged cell', TALL, [inCell(11), (e) => e.commands.addColumnAfter()]],
  ['blocks in an empty paragraph', BLANK, [(e) => select(e, 7), (e) => e.commands.insertContent('<p>x</p><p>y</p>')]],
  ['blocks at a paragraph\'s start', THREE, [(e) => select(e, 7), (e) => e.commands.insertContent('<p>x</p><p>y</p>')]],
  ['a table at the start of the document', THREE, [(e) => select(e, 1), (e) => e.commands.insertContent(TABLE)]],
  ['blocks at a heading\'s start', CENTERED, [(e) => select(e, 1), (e) => e.commands.insertContent(`<p>x</p>${TABLE}`)]],
  ['blocks at a list item\'s start', LIST, [(e) => select(e, 3), (e) => e.commands.insertContent('<p>x</p><p>y</p>')]],
  ['blocks at a cell\'s start', TABLE, [(e) => select(e, 4), (e) => e.commands.insertContent('<p>x</p><p>y</p>')]],
  ['a list taken off again by a selection into a table', `<p>head</p>${TABLE}`, [(e) => select(e, 2), (e) => e.commands.toggleBulletList(), (e) => select(e, 3, 15), (e) => e.commands.toggleOrderedList()]],
  ['a chapter moved under a styled Enter', '<h1>One</h1><p>a</p><h2>Two</h2><p>b</p>', [(e) => select(e, 1), (e) => e.commands.insertContent('x'), (e) => e.commands.setParagraphStyle('Heading 2'), (e) => e.commands.splitBlock(), (e) => e.commands.moveChapter(0, 1)]],
  ['a format, then Enter at the block\'s start', THREE, [(e) => select(e, 1), (e) => e.commands.setTextAlign('center'), (e) => e.commands.splitBlock()]],
  ['a format inside a new text box', THREE, [(e) => select(e, 2), (e) => e.commands.insertTextBox(), (e) => e.commands.setTextAlign('center')]],
  ['a text box in front of a selection', THREE, [(e) => select(e, 2, 4), (e) => e.commands.insertTextBox()]],
  ['a chart edited', `<p>aa<img src="${PIC}" width="200" height="120" data-chart='${JSON.stringify(sampleChart({ category: 'C', series: 'S' }))}'>bb</p>`,
    [(e) => applyChart(e, { ...sampleChart({ category: 'C', series: 'S' }), kind: 'line', title: 'T' }, 3)]],
  ['a text box in front of a selection into a table', `<p>head</p>${TABLE}`, [(e) => select(e, 3, 28), (e) => e.commands.insertTextBox()]],
];

const ranged = (from: number, to: number, act: Act): Act[] => [(e) => select(e, from, to), act];
const STYLED = '<p>a<strong>bb</strong>c <em>dd</em></p><p>tail</p>';

/** Edits of a run's format. */
export const FORMAT_CASES: [string, string, Act[]][] = [
  ['bold set', THREE, ranged(2, 4, (e) => e.commands.setBold())],
  ['bold across paragraphs', THREE, ranged(3, 9, (e) => e.commands.setBold())],
  ['bold taken off', STYLED, ranged(2, 4, (e) => e.commands.unsetBold())],
  ['bold over mixed runs', STYLED, ranged(1, 8, (e) => e.commands.toggleBold())],
  ['a font size changed', STYLED, ranged(2, 8, (e) => e.commands.setMark('textStyle', { fontSize: '20pt' }))],
  ['formatting cleared', STYLED, ranged(1, 8, (e) => e.commands.clearDirectFormatting())],
  ['two formats, one after the other', STYLED, [...ranged(2, 4, (e) => e.commands.setItalic()), (e) => e.commands.setUnderline()]],
];

const X = type('x'), LARGE: Act = (e) => e.commands.setFontSize('18pt');
const lent = '<p data-block-font-size="18pt">a<span style="font-size:18pt">b</span></p><p>tail</p>';
const own = '<p data-block-font-size="18pt"><span style="font-size:18pt">ab</span></p><p>tail</p>';
const typedThen = (to: number, act: Act): Act[] => [(e) => select(e, to - 1), X, ...ranged(1, to, act)];

/** Edits whose text takes the marks of its block along: its size, its font, its own marks. */
export const FOLLOWING_CASES: [string, string, Act[]][] = [
  ['a size, then typing', THREE, [...ranged(1, 5, LARGE), (e) => select(e, 5), X]],
  ['typing, then a size', THREE, typedThen(6, LARGE)],
  ['typing, then a small size', THREE, typedThen(6, (e) => e.commands.setFontSize('8pt'))],
  ['typing, then a font', THREE, typedThen(6, (e) => e.commands.setFontFamily('Arial'))],
  ['typing, then a size in a heading', '<h1>aaaa</h1><p>tail</p>', typedThen(6, LARGE)],
  ['typing, then a size in a list', '<ul><li><p>aa</p></li></ul><p>tail</p>', [(e) => select(e, 5), X, ...ranged(3, 6, LARGE)]],
  ['typing, then a size over cells', grid(['a', 'b'], ['c', 'd']), [(e) => select(e, 5), X, cells(0, 2), LARGE]],
  ['a size over text and an empty cell', grid(['a', '']), [(e) => select(e, 5), X, cells(0, 1), LARGE]],
  ['a size at the caret of an empty paragraph', '<p></p><p>tail</p>', [(e) => select(e, 1), LARGE, X]],
  ['bold and a font at the caret of an empty paragraph', '<p></p><p>tail</p>', [(e) => select(e, 1), (e) => e.chain().toggleBold().setFontFamily('Arial').run(), X, X]],
  ['a size over text its block lends the size', lent, ranged(1, 3, LARGE)],
  ['typing, then the size taken off', own, typedThen(4, (e) => e.commands.unsetFontSize())],
  ['typing, then the format cleared', own, typedThen(4, (e) => e.commands.clearDirectFormatting())],
  ['a size, then the lines of the block', THREE, [...typedThen(6, LARGE), (e) => e.commands.updateAttributes('paragraph', { lineHeight: '2' })]],
  ['a size, then the size of the block', THREE, [...typedThen(6, LARGE), (e) => e.commands.setBlockFontSize('18pt')]],
  ['a size, then a cut', THREE, [...ranged(1, 5, LARGE), (e) => select(e, 3), X, (e) => e.commands.splitBlock()]],
];

/** Edits of a block's own format. */
export const BLOCK_FORMAT_CASES: [string, string, Act[]][] = [
  ['alignment set', THREE, ranged(2, 2, (e) => e.commands.setTextAlign('center'))],
  ['alignment over two paragraphs', THREE, ranged(3, 9, (e) => e.commands.setTextAlign('right'))],
  ['a paragraph style', THREE, ranged(2, 2, (e) => e.commands.setParagraphStyle('Heading 1'))],
  ['a heading made a paragraph', '<h2>head</h2><p>body</p>', ranged(2, 2, (e) => e.commands.setParagraph())],
  ['an indent and a line height', THREE, [...ranged(2, 2, (e) => e.commands.updateAttributes('paragraph', { indent: 1.25 })), (e) => e.commands.updateAttributes('paragraph', { lineHeight: '1.5' })]],
];

const ITEMS = '<ul><li><p>one</p></li><li><p>two</p></li><li><p>three</p></li></ul><p>tail</p>';
const JOINED = '<ul><li><p>one</p><ul><li><p>sub</p></li></ul></li><li><p>two</p><ul><li><p>under</p></li></ul></li></ul>';
const LEVELS = '<ul><li><p>one</p><ul><li><p>sub</p></li></ul></li><li><p>two</p></li></ul>';

/** Edits of what lists a block is in. */
export const LIST_CASES: [string, string, Act[]][] = [
  ['a paragraph made a list', THREE, ranged(2, 2, (e) => e.commands.toggleBulletList())],
  ['paragraphs made a list', THREE, ranged(2, 8, (e) => e.commands.toggleOrderedList())],
  ['a paragraph made a list, joining the one before it', ITEMS.replace('<p>tail</p>', '<p>more</p>'), ranged(26, 26, (e) => e.commands.toggleBulletList())],
  ['the middle item out of its list', ITEMS, ranged(9, 9, (e) => e.commands.toggleBulletList())],
  ['the first item out of its list', ITEMS, ranged(4, 4, (e) => e.commands.toggleBulletList())],
  ['the whole list off', ITEMS, ranged(4, 17, (e) => e.commands.toggleBulletList())],
  ['a list of the other type', ITEMS, ranged(4, 4, (e) => e.commands.toggleOrderedList())],
  ['an item one level down', ITEMS, ranged(11, 11, (e) => e.commands.sinkListItem('listItem'))],
  ['a nested list off', LEVELS, ranged(4, 20, (e) => e.commands.toggleBulletList())],
  ['an item one level up', LEVELS, ranged(11, 11, (e) => e.commands.liftListItem('listItem'))],
  ['a paragraph made a list, joining the one after it', '<p>more</p><ul data-list-style-name="Named"><li><p>one</p></li><li><p>two</p></li></ul>', ranged(2, 2, (e) => e.commands.toggleBulletList())],
  ['a paragraph made a list by Delete, joining the continued list after it', '<ol><li><p>one</p></li><li><p>two</p></li></ol><p>mid</p><ol start="3" data-continue-numbering="true"><li><p>three</p></li><li><p>four</p></li></ol>', [(e) => select(e, 13), (e) => e.commands.joinForward()]],
  ['another bullet', ITEMS, ranged(4, 4, (e) => e.commands.setBulletChar('*'))],
  ['another numbering', ITEMS.replace(/ul>/g, 'ol>'), ranged(4, 4, (e) => e.commands.setOrderedListType('lower-alpha'))],
];

// A document opening with a cover page (Insert ▸ Cover Page).
const COVERED = JSON.stringify({ type: 'doc', content: [...buildCover('classic'),
  { type: 'paragraph', attrs: { breakBefore: 'page' }, content: [{ type: 'text', text: 'body' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'more' }] }] });
const CHAPTERS = '<h1>A</h1><p>aa</p><h1>B</h1><p>bb</p><h1>C</h1><p>cc</p>';
// A drop deletes the selection and puts it down elsewhere, as ProseMirror does.
const drop = (from: number, to: number, at: number): Act => (e) => {
  const { tr, doc } = e.state, slice = doc.slice(from, to);
  tr.delete(from, to).insert(tr.mapping.map(at), slice.content);
  e.view.dispatch(tr.setMeta('uiEvent', 'drop'));
};

// A block dropped by its handle, as ProseMirror drops a dragged node: taken out, put in whole.
const dropNode = (pos: number, at: number): Act => (e) => {
  const { tr, doc } = e.state, sel = NodeSelection.create(doc, pos);
  sel.replace(tr);
  tr.replaceRangeWith(tr.mapping.map(at), tr.mapping.map(at), sel.node);
  e.view.dispatch(tr.setMeta('uiEvent', 'drop'));
};
// Where the text or the frame stands that is not struck, in a recorded document as in a plain one.
const placeOf = (e: Editor, what: string): number => {
  let at = -1;
  e.state.doc.descendants((n, pos) => {
    const i = n.isText ? n.text!.indexOf(what) : n.type.name === what ? 0 : -1;
    if (i >= 0 && !n.marks.some((m) => m.type.name === 'deletion')) at = pos + i;
  });
  return at;
};
// A frame dragged through the text: put in anew where it is let go, with its place there.
export const dragFrame = (type: string, before: string, attrs = {}): Act => (e) => {
  const pos = placeOf(e, type), node = e.state.doc.nodeAt(pos)!, { tr } = e.state;
  tr.delete(pos, pos + node.nodeSize).insert(tr.mapping.map(placeOf(e, before)), node.type.create({ ...node.attrs, ...attrs }, node.content, node.marks));
  e.view.dispatch(tr.setMeta(MOVING, true).setMeta(FRAME_PLACED, true));
};
export const framed = (type: 'image' | 'textBox', attrs: object) => JSON.stringify({ type: 'doc', content: [
  { type: 'paragraph', content: [{ type: 'text', text: 'one ' }, { type, attrs: { width: 80, height: 40, ...(type === 'image' ? { src: GIF } : {}), ...attrs }, ...(type === 'textBox' ? { content: [{ type: 'paragraph', content: [{ type: 'text', text: 'boxed' }] }] } : {}) }, { type: 'text', text: ' two' }] },
  ...['three', 'four'].map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] }))] });
const GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
const FRAME_MOVES = (['image', 'textBox'] as const).flatMap((type) => ([['in the line', { wrap: 'inline' }, {}], ['beside the text', { wrap: 'left' }, { wrapOffsetY: 0.5 }]] as const)
  .flatMap(([how, attrs, put]): [string, string, Act[]][] => [
    [`a ${type} ${how} dragged on`, framed(type, attrs), [dragFrame(type, 'three', put)]],
    [`a ${type} ${how} dragged twice`, framed(type, attrs), [dragFrame(type, 'three', put), dragFrame(type, 'four', put)]],
  ]));
// The other frames that stand free of the line, and a deletion and an insertion of each.
const BOXED_TEXT = [{ type: 'paragraph', content: [{ type: 'text', text: 'boxed' }] }];
const FREE = { width: 80, height: 40, wrap: 'left' };
const inGroup = (wrapOffset: number) => ({ type: 'image', attrs: { src: GIF, width: 30, height: 30, wrap: 'through', wrapOffset, wrapOffsetY: 0 } });
const FREE_FRAMES: [string, { type: string; attrs: object; content?: object[] }][] = [
  ['picture', { type: 'image', attrs: { ...FREE, src: GIF } }],
  ['text box', { type: 'textBox', attrs: FREE, content: BOXED_TEXT }],
  ['shape', { type: 'textBox', attrs: { ...FREE, shapeKind: 'ellipse' }, content: [{ type: 'paragraph' }] }],
  ['chart', { type: 'image', attrs: { ...FREE, src: PIC, chart: JSON.stringify(sampleChart({ category: 'C', series: 'S' })) } }],
  ['group', { type: 'frameGroup', attrs: FREE, content: [inGroup(0), inGroup(1.2)] }],
];
const said = (...content: (object | string)[]) => ({ type: 'paragraph', content: content.map((n) => (typeof n === 'string' ? { type: 'text', text: n } : n)) });
const paged = (...content: object[]) => JSON.stringify({ type: 'doc', content });
const takeOut = (type: string): Act => (e) => { const pos = placeOf(e, type); e.view.dispatch(e.state.tr.delete(pos, pos + e.state.doc.nodeAt(pos)!.nodeSize)); };
export const FREE_FRAME_MOVES = FREE_FRAMES.flatMap(([name, node]): [string, string, Act[]][] => [
  [`a free ${name} dragged on`, paged(said('one ', node, ' two'), said('three')), [dragFrame(node.type, 'three')]],
  [`a free ${name} alone in its paragraph dragged on`, paged(said(node), said('three')), [dragFrame(node.type, 'three')]],
]);
export const FREE_FRAME_CASES = FREE_FRAMES.flatMap(([name, node]): [string, string, Act[]][] => [
  [`a free ${name} deleted`, paged(said('one ', node, ' two'), said('three')), [takeOut(node.type)]],
  [`a free ${name} inserted`, paged(said('one two'), said('three')), [(e) => e.commands.insertContentAt(5, node)]],
  [`a free ${name} in a cell deleted`, paged({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [said('one ', node, ' two')] }, { type: 'tableCell', content: [said('three')] }] }] }, said('four')), [takeOut(node.type)]],
]);
const MOVABLE = '<p>head</p><table><tbody><tr><td><p>a1</p></td><td><p>b1</p></td></tr><tr><td><p>a2</p></td><td><p>b2</p></td></tr></tbody></table><p>mid</p><p>tail</p>';

/** Edits that carry content elsewhere: a deletion and an insertion that are one change. */
export const MOVE_CASES: [string, string, Act[]][] = [
  ['a chapter moved down', CHAPTERS, [(e) => e.commands.moveChapter(0, 1)]],
  ['a chapter moved up', CHAPTERS, [(e) => e.commands.moveChapter(7, -1)]],
  ['the last chapter moved up', CHAPTERS, [(e) => e.commands.moveChapter(14, -1)]],
  ['words dropped elsewhere', THREE, [drop(2, 4, 9)]],
  ['words dropped into another paragraph, across a mark', THREE, [drop(4, 9, 14)]],
  ...FRAME_MOVES, ...FREE_FRAME_MOVES,
  ['a table dropped further down', MOVABLE, [dropNode(6, 41)]],
  ['a table dropped above the text before it', MOVABLE, [dropNode(6, 0)]],
];

// Find & Replace's Replace All, as the find bar runs it.
const replaceAll = (term: string, by: string, useRegex = false): Act[] => [
  (e) => e.commands.setSearch({ term, matchCase: false, wholeWord: false, useRegex }),
  (e) => e.commands.replaceAll(by),
];
const REPLACED = '<p>foo one foo</p><ul><li><p>two foo</p></li></ul><table><tbody><tr><td><p>foo</p></td></tr></tbody></table><p>foo</p>';

const LINKED = '<p>one <a href="https://a.example/">two <strong>three</strong></a> four</p><p>five</p>';
const STYLED_LINK = '<p>one <a data-plain href="https://a.example/"><span data-char-style="Hyperlink">two <strong>three</strong></span></a> four</p>';
const linkOn = (from: number, to: number, href: string): Act[] => [(e) => select(e, from, to), (e) => e.commands.setLink({ href })];

// Blocks just made at the start of what holds them, deleted again up to the text behind.
const HOLDERS: [string, string][] = [
  ['the text', '<p>word</p><p>tail</p>'], ['a cell', grid(['word', 'b'], ['c', 'd'])], ['a second cell', grid(['a', 'word'], ['c', 'd'])],
  ['a list item', '<ul><li><p>word</p></li><li><p>two</p></li></ul><p>tail</p>'], ['a list in a cell', grid(['a', '</p><ul><li><p>word</p></li></ul><p>'], ['c', 'd'])],
  ['a text box', JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'textBox', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'word' }] }] }] }, { type: 'paragraph' }] })],
  ['columns', JSON.stringify({ type: 'doc', content: [{ type: 'columns', attrs: { count: 2 }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'word' }] }] }, { type: 'paragraph' }] })],
];
const BOXED = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'textBox', content: ['one', 'two', 'six'].map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) }] }, { type: 'paragraph' }] });
const wordAt = (e: Editor): number => {
  let at = -1;
  e.state.doc.descendants((n, pos) => { if (n.isText && n.text!.startsWith('word')) at = pos; });
  return at;
};
export const OWN_BLOCK_CASES: [string, string, Act[]][] = HOLDERS.flatMap(([held, html]) => ([['one new line', 1], ['two new lines', 2]] as const).map(([lines, n]): [string, string, Act[]] => {
  let from = -1;
  return [`${lines} at the start of ${held}, deleted again`, html, [(e) => select(e, from = wordAt(e)), ...Array.from({ length: n }, (): Act => (e) => e.commands.splitBlock()),
    (e) => select(e, from, wordAt(e)), (e) => e.commands.deleteSelection()]];
}));

export const CASES: [string, string, Act[]][] = [
  ['Enter in a text box', BOXED, enter(4)],
  ['paragraphs of a text box joined', BOXED, del(4, 9)],
  ['paragraphs of a text box typed over', BOXED, [(e) => select(e, 4, 14), type('new')]],
  ['whole paragraphs of a text box deleted', BOXED, del(3, 13)],
  ['a link on plain text', LINKED, linkOn(1, 4, 'https://b.example/')],
  ['another address on a link', LINKED, linkOn(5, 14, 'https://b.example/')],
  ['a link over text and a link in it', LINKED, linkOn(3, 17, 'https://b.example/')],
  ['a link taken off', LINKED, [(e) => select(e, 7), (e) => e.chain().extendMarkRange('link').unsetLink().run()]],
  ['a link with a style of its own taken off', STYLED_LINK, [(e) => select(e, 7), (e) => e.chain().extendMarkRange('link').unsetLink().run()]],
  ['part of a link with a style of its own taken off', STYLED_LINK, [(e) => select(e, 6, 11), (e) => e.commands.unsetLink()]],
  ['a link taken off, then set again', LINKED, [(e) => select(e, 5, 14), (e) => e.commands.unsetLink(), ...linkOn(5, 14, 'https://b.example/').slice(1)]],
  ['pictures alone in cells cleared', grid([IMG, IMG], ['c', 'd']), [cells(0, 1), (e) => deleteCellSelection(e.state, e.view.dispatch)]],
  ['a cell of one picture cleared', grid([IMG, 'b'], ['', 'd']), [cells(0, 0), (e) => e.commands.deleteSelection()]],
  ['Replace All in paragraphs, a list and a cell', REPLACED, replaceAll('foo', 'bar')],
  ['Replace All taking a word out', REPLACED, replaceAll('foo ', '')],
  ['Replace All joining paragraphs', '<p>one</p><p>two</p><p>three</p>', replaceAll('^p', ' ')],
  ['Replace All splitting paragraphs', '<p>one two</p><p>three</p>', replaceAll(' ', '^p')],
  ['Replace All by a pattern with a group', '<p>a1 b22</p><p>c3</p>', replaceAll('([a-z])(\\d+)', '$2$1', true)],
  ['a selection across two paragraphs', THREE, del(3, 9)],
  ['a whole paragraph with its mark', THREE, del(7, 13)],
  ['only a paragraph mark', THREE, del(5, 7)],
  ['a chapter deleted in the navigator', CHAPTERS, [(e) => e.commands.deleteChapter(7)]],
  ['the last chapter deleted in the navigator', CHAPTERS, [(e) => e.commands.deleteChapter(14)]],
  ['three paragraphs', THREE, del(2, 15)],
  // document assembly: a cover page in, replaced and out; fields over variables and the data source
  ['a cover page inserted', LIST, [(e) => insertCoverPage(e, 'classic')]],
  ['a cover page replaced', COVERED, [(e) => insertCoverPage(e, 'sidebar')]],
  ['a cover page removed', COVERED, [(e) => removeCoverPage(e)]],
  ['a merge field, a variable and conditional text inserted', THREE, [(e) => select(e, 3), (e) => e.commands.insertMergeField('Name'),
    (e) => e.commands.insertVariableField('firma'), (e) => e.commands.insertConditionalText({ condition: 'firma == "x"', then: 'a', else: 'b' })]],
  ['a paragraph hidden by a condition', THREE, [(e) => select(e, 9), (e) => e.commands.setHiddenParagraph('firma == "x"')]],
  ['Backspace at a block start', THREE, [(e) => select(e, 7), (e) => e.commands.joinBackward()]],
  ['Delete at a block end', THREE, [(e) => select(e, 5), (e) => e.commands.joinForward()]],
  ['Enter inside a paragraph', THREE, enter(3)],
  ['Enter at a paragraph start', THREE, enter(7)],
  ['Enter in an empty heading', '<h1></h1><p>body</p>', enter(1)],
  ['Enter ahead of a page break', '<p>aa</p><h1 data-page-break-before="page">Head</h1>', [(e) => select(e, 5), (e) => e.commands.splitBlock()]],
  ['typing, Enter and Backspace ahead of a page break', '<p>aa</p><h1 data-page-break-before="page">Head</h1>', [(e) => select(e, 5), (e) => e.commands.insertContent('new'), (e) => e.commands.splitBlock(), (e) => e.commands.joinBackward()]],
  ['typing and Enter ahead of a page break', '<p>aa</p><h1 data-page-break-before="page">Head</h1>', [(e) => select(e, 5), (e) => e.commands.insertContent('new'), (e) => e.commands.splitBlock()]],
  ['cells cleared, one of them empty', grid(['a', ''], ['c', 'd']), [cells(0, 1), (e) => deleteCellSelection(e.state, (tr) => e.view.dispatch(tr))]],
  ['a cell typed over', grid(['a', 'b'], ['c', 'd']), [cells(0, 0), type('X')]],
  ['a cell of two paragraphs typed over', '<table><tbody><tr><td><p>a</p><p>b</p></td><td><p>c</p></td></tr></tbody></table><p>tail</p>', [cells(0, 0), type('X')]],
  ['Enter at a paragraph end, then text', THREE, [...enter(5), (e) => e.commands.insertContent('new')]],
  ['a checklist box, then Enter behind it', '<h1>Bullets</h1><p>two</p>', [(e) => select(e, 1), (e) => e.commands.toggleChecklist(), (e) => e.commands.keyboardShortcut('Enter')]],
  ['two Enters', THREE, [...enter(3), ...enter(4)]],
  ['Enter over one\'s own empty paragraph', THREE, [...enter(7), (e) => select(e, 7, 9), (e) => e.commands.splitBlock()]],
  ['text over one\'s own empty paragraph', THREE, [...enter(7), (e) => select(e, 7, 9), (e) => e.commands.insertContent('new')]],
  ['Enter over one\'s own paragraph and the next text', THREE, [...enter(7), (e) => select(e, 7, 10), (e) => e.commands.splitBlock()]],
  ['paragraphs over one\'s own empty paragraph', THREE, [...enter(7), (e) => select(e, 7, 9), (e) => e.commands.insertContent('<p>x</p><p>y</p>')]],
  ['several paragraphs inserted', THREE, [(e) => e.commands.insertContentAt(3, '<p>xx</p><p>yy</p>')]],
  ['typing over two paragraphs', THREE, [(e) => select(e, 3, 9), (e) => e.commands.insertContent('z')]],
  ['Enter in a list item', LIST, enter(5)],
  ['a selection across list items', LIST, del(5, 11)],
  ['Enter over a selection across list items', LIST, [(e) => select(e, 5, 11), (e) => e.commands.keyboardShortcut('Enter')]],
  ['a new paragraph in a cell made a list', TABLE, [inCell(6), (e) => e.commands.keyboardShortcut('Enter'), (e) => e.commands.insertContent('b'), (e) => e.commands.toggleBulletList()]],
  ['Delete at the end of an item before its own sub-list', JOINED, [(e) => select(e, 6), (e) => joinNextItem(e.state, e.view.dispatch)]],
  ['Delete at the end of a sub-item before an item with a sub-list', JOINED, [(e) => select(e, 13), (e) => joinNextItem(e.state, e.view.dispatch)]],
  ['Delete on an empty list item', LIST, [(e) => select(e, 6), (e) => e.commands.keyboardShortcut('Enter'), (e) => e.commands.keyboardShortcut('Delete')]],
  ['a whole list item', LIST, del(3, 10)],
  ['from a list into the text after it', LIST, del(10, 17)],
  ['from an item into its sub-list', NESTED, del(5, 12)],
  ['Enter before a sub-list', NESTED, enter(6)],
  ['a chart inserted', THREE, [(e) => select(e, 3), (e) => applyChart(e, sampleChart({ category: 'C', series: 'S' }), null)]],
  ...FREE_FRAME_CASES,
  ['WordArt inserted', THREE, [(e) => select(e, 7), (e) => insertWordArt(e, WORDART_STYLES[1], 'Art')]],
];

// Two pictures in front of the text, selected together (Shift+click).
const FRAMES = `<p>a<img src="${PIC}" width="40" height="30" data-wrap="through"><img src="${PIC}" width="40" height="30" data-wrap="through">b</p><p>t</p>`;
const bothFrames: Act = (e) => {
  const at: number[] = [];
  e.state.doc.descendants((n, pos) => { if (n.type.name === 'image') at.push(pos); });
  e.view.dispatch(e.state.tr.setSelection(FrameSelection.of(e.state.doc, at)!));
};

/** Commands that regroup what is there: unrecorded, and no change left behind. */
export const REBUILD_CASES: [string, string, Act[]][] = [
  ['a bookmark renamed with a link to it', '<p>a<a href="#one">link</a></p><p><span data-bookmark="one">text</span></p>', [(e) => e.commands.renameBookmark('one', 'two')]],
  ['columns over the document', THREE, [(e) => select(e, 2), (e) => e.commands.setColumns(2)]],
  ['columns over a selection', THREE, [(e) => select(e, 2, 9), (e) => e.commands.setColumns(2)]],
  ['columns taken off', '<div data-columns="2" data-column-gap="0.5"><p>aa</p><p>bb</p></div><p>t</p>', [(e) => select(e, 3), (e) => e.commands.setColumns(1)]],
  ['a merged cell split', TALL, [(e) => select(e, 4), (e) => e.commands.splitCell()]],
  ['cells with text merged', TABLE, [cells(0, 1), ...merge]],
  ['empty cells merged', grid(['', ''], ['', '']), [cells(0, 1), ...merge]],
  ['a cell merged with an empty one', grid(['a', ''], ['', 'b']), [cells(0, 1), ...merge]],
  ['an empty cell merged with one holding text', grid(['', 'a'], ['b', '']), [cells(0, 1), ...merge]],
  ['empty cells merged down', grid(['', ''], ['', '']), [cells(0, 2), ...merge]],
  ['all empty cells merged', grid(['', ''], ['', '']), [cells(0, 3), ...merge]],
  ['a cell split into two', TALL, [(e) => select(e, 4), (e) => e.commands.splitCellInto(2, 1)]],
  ['an index at a heading start', '<h1>Head</h1><p>x</p>', [(e) => select(e, 1), (e) => e.commands.setTableOfContents()]],
  ['an index in a paragraph', THREE, [(e) => select(e, 7), (e) => e.commands.setTableOfContents()]],
  ['two frames grouped', FRAMES, [bothFrames, (e) => e.commands.groupFrames()]],
  ['frames grouped and taken apart', FRAMES, [bothFrames, (e) => e.commands.groupFrames(), (e) => e.commands.ungroupFrames()]],
];
