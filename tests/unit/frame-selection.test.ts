// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Several frames picked at once (Shift+click) and lined up or spread out: the selection
// keeps its frames through edits and acts on all of them, and the arrangement moves
// each box onto the common edge, middle or equal gap.
import { describe, it, expect } from 'vitest';
import { Editor, getSchema } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { EditorState, NodeSelection, Selection } from '@tiptap/pm/state';
import { Image } from '../../src/lib/editor/extensions/image';
import { FrameSelection, arrangeMoves, selectedFrames, type Box } from '../../src/lib/editor/frameSelection';
import { isFrame, paintOrder } from '../../src/lib/editor/frameOrder';
import type { EditorView } from '@tiptap/pm/view';
import { extensions } from '../../src/lib/editor/extensions';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { groupFrames, selectionHasChart, ungroupFrames } from '../../src/lib/editor/extensions/frameGroup';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const schema = getSchema([Document, Paragraph, Text, Image]);
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const img = (wrap: string) => schema.nodes.image.create({ src: PNG, width: 50, height: 40, wrap });
const doc = schema.node('doc', null, [
  schema.node('paragraph', null, [schema.text('ab'), img('through'), schema.text('cd')]),
  schema.node('paragraph', null, [img('left'), schema.text('ef'), img('through')]),
]);
const frames: number[] = [];
doc.descendants((n, pos) => { if (n.type.name === 'image') frames.push(pos); });

describe('a selection of several frames', () => {
  const state = EditorState.create({ doc, selection: FrameSelection.of(doc, frames)! });

  it('holds every frame, and one frame is a plain node selection', () => {
    expect(state.selection).toBeInstanceOf(FrameSelection);
    expect(selectedFrames(state)).toEqual(frames);
    expect(FrameSelection.of(doc, [frames[1], 5, 999])).toBeInstanceOf(NodeSelection);
    expect(FrameSelection.of(doc, [1])).toBeNull();
  });

  it('keeps its frames through an attribute change and text typed before them', () => {
    let tr = state.tr;
    for (const p of frames) tr.setNodeMarkup(p, undefined, { ...doc.nodeAt(p)!.attrs, wrapOffset: 2 });
    tr = tr.insertText('XY', 1);
    const next = state.apply(tr);
    expect(selectedFrames(next).map((p) => next.doc.nodeAt(p)!.attrs.wrapOffset)).toEqual([2, 2, 2]);
    expect(selectedFrames(next)).toEqual(frames.map((p) => p + 2));
    const back = Selection.fromJSON(next.doc, next.selection.toJSON());
    expect(back.eq(next.selection)).toBe(true);
  });

  it('copies and deletes only the frames', () => {
    expect(state.selection.content().content.childCount).toBe(3);
    const next = state.apply(state.tr.deleteSelection());
    expect(next.doc.textContent).toBe('abcdef');
    let left = 0;
    next.doc.descendants((n) => { if (n.type.name === 'image') left++; });
    expect(left).toBe(0);
  });
});

describe('pasting over selected frames', () => {
  const at = { wrap: 'through', inFront: true, wrapOffset: 4, wrapOffsetY: 1 };
  const picture = { type: 'image', attrs: { src: PNG, width: 50, height: 40, ...at } };
  const box = { type: 'textBox', attrs: { width: 50, height: 40, ...at }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Box' }] }] };
  const run = async (frame: object, go: (editor: Editor, places: () => number[][], paste: (html?: string) => void) => void | Promise<void>) => {
    const editor = new Editor({ element: document.body.appendChild(document.createElement('div')), extensions,
      content: { type: 'doc', content: [{ type: 'paragraph', content: [frame, { type: 'text', text: 'Beside' }] }] } });
    editor.commands.setNodeSelection(1);
    const copied = editor.view.serializeForClipboard(editor.state.selection.content()).dom.innerHTML;
    const places = () => {
      const out: number[][] = [];
      editor.state.doc.descendants((n) => { if (isFrame(n.type.name) && !n.marks.some((m) => m.type.name === 'deletion')) out.push([n.attrs.wrapOffset, n.attrs.wrapOffsetY]); });
      return out;
    };
    try { await go(editor, places, (html = copied) => editor.view.pasteHTML(html, new Event('paste') as ClipboardEvent)); } finally { setRecordChanges(false); editor.destroy(); }
  };
  const three = [[4, 1], [4.5, 1.5], [5, 2]];

  it.each([['a picture', picture, false], ['a box', box, false], ['a recorded box', box, true]])('puts %s beside the one copied, each a step of its own', (_, frame, record) => run(frame, (editor, places, paste) => {
    const before = JSON.stringify(editor.getJSON());
    setRecordChanges(record);
    paste();
    paste();
    expect(places()).toEqual(three);
    expect((editor.state.selection as NodeSelection).node.attrs.wrapOffset).toBe(5);
    editor.commands.undo();
    expect(places()).toEqual(three.slice(0, 2));
    editor.commands.undo();
    expect(JSON.stringify(editor.getJSON())).toBe(before);
  }));

  it.each([false, true])('puts a cut one back where it was, and shifts one pasted at a caret beside it (recorded: %s)', (record) => run(picture, async (editor, places, paste) => {
    setRecordChanges(record);
    editor.commands.deleteSelection();
    await Promise.resolve(); // a recorded deletion is struck through a tick later
    paste();
    expect(places()).toEqual([[4, 1]]);
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    paste();
    expect(places()).toEqual(three.slice(0, 2));
  }));

  it.each(['wrapFromPage', 'wrapFromBody'])('shifts one placed %s pasted into another paragraph', (from) => run({ ...picture, attrs: { ...picture.attrs, [from]: true } }, (editor, places, paste) => {
    editor.commands.insertContentAt(editor.state.doc.content.size, { type: 'paragraph', content: [{ type: 'text', text: 'Next' }] });
    editor.commands.setTextSelection(editor.state.doc.content.size - 2);
    paste();
    expect(places()).toEqual(three.slice(0, 2));
  }));

  it('lets text replace the frame', () => run(picture, (editor, places, paste) => {
    paste('<p>new</p>');
    expect(places()).toEqual([]);
    expect(editor.state.doc.textContent).toContain('new');
  }));
});

describe('arranging boxes', () => {
  const boxes: Box[] = [
    { left: 10, top: 0, width: 20, height: 10 },
    { left: 50, top: 30, width: 40, height: 20 },
    { left: 200, top: 100, width: 10, height: 50 },
  ];
  const after = (how: Parameters<typeof arrangeMoves>[1]) =>
    arrangeMoves(boxes, how).map((m, i) => ({ ...boxes[i], left: boxes[i].left + m.dx, top: boxes[i].top + m.dy }));

  it('lines them up on an edge or the middle of their common bounds', () => {
    expect(after('left').map((b) => b.left)).toEqual([10, 10, 10]);
    expect(after('right').map((b) => b.left + b.width)).toEqual([210, 210, 210]);
    expect(after('center').map((b) => b.left + b.width / 2)).toEqual([110, 110, 110]);
    expect(after('top').map((b) => b.top)).toEqual([0, 0, 0]);
    expect(after('bottom').map((b) => b.top + b.height)).toEqual([150, 150, 150]);
    expect(after('middle').map((b) => b.top + b.height / 2)).toEqual([75, 75, 75]);
    // Aligning across never moves a box up or down, and the other way round.
    expect(arrangeMoves(boxes, 'left').every((m) => m.dy === 0)).toBe(true);
    expect(arrangeMoves(boxes, 'top').every((m) => m.dx === 0)).toBe(true);
  });

  it('spreads them at equal gaps, the outermost staying', () => {
    const h = after('horizontal');
    expect(h[0].left).toBe(10);
    expect(h[2].left).toBe(200);
    expect(h[1].left - (h[0].left + h[0].width)).toBeCloseTo(h[2].left - (h[1].left + h[1].width));
    const v = after('vertical');
    expect(v[1].top - (v[0].top + v[0].height)).toBeCloseTo(v[2].top - (v[1].top + v[1].height));
    expect(arrangeMoves(boxes.slice(0, 2), 'horizontal').every((m) => m.dx === 0)).toBe(true);
  });
});

describe('grouping frames', () => {
  const full = getSchema(extensions);
  const CM = 96 / 2.54;
  const pic = (x: number, y: number, w: number, h: number) =>
    full.nodes.image.create({ src: PNG, width: w * CM, height: h * CM, wrap: 'through', inFront: true, wrapOffset: x, wrapOffsetY: y });
  const start = full.node('doc', null, [full.node('paragraph', null, [full.text('ab'), pic(1, 1, 2, 1), full.text('cd'), pic(4, 3, 1, 1)])]);
  // A view whose frames stand on the page where their offsets put them, at zoom 1.
  const viewOf = (state: EditorState) => ({
    state, editable: true,
    nodeDOM: (pos: number) => {
      const a = state.doc.nodeAt(pos)!.attrs;
      const el = document.createElement('span');
      Object.defineProperty(el, 'offsetWidth', { value: a.width });
      el.getBoundingClientRect = () => ({ left: a.wrapOffset * CM, top: a.wrapOffsetY * CM, width: a.width, height: a.height }) as DOMRect;
      return el;
    },
  }) as unknown as EditorView;
  const offsets = (d: typeof start) => {
    const out: number[][] = [];
    d.descendants((n) => { if (n.type.name === 'image') out.push([n.attrs.wrapOffset, n.attrs.wrapOffsetY]); });
    return out.map((o) => o.map((v) => Math.round(v * 100) / 100));
  };

  it('joins the selected frames into one group and splits it again, nothing moving', () => {
    const pics: number[] = [];
    start.descendants((n, pos) => { if (n.type.name === 'image') pics.push(pos); });
    const state = EditorState.create({ doc: start, selection: FrameSelection.of(start, pics)! });
    const tr = state.tr;
    expect(groupFrames(viewOf(state), tr)).toBe(true);
    const grouped = state.apply(tr);
    const group = grouped.doc.firstChild!.child(1);
    expect(group.type.name).toBe('frameGroup');
    expect(grouped.doc.textContent).toBe('abcd');
    expect([group.attrs.wrap, group.attrs.wrapOffset, group.attrs.wrapOffsetY]).toEqual(['through', 1, 1]);
    expect([group.attrs.width / CM, group.attrs.height / CM].map((v) => Math.round(v * 100) / 100)).toEqual([4, 3]);
    expect(offsets(grouped.doc)).toEqual([[0, 0], [3, 2]]);
    expect(grouped.selection).toBeInstanceOf(NodeSelection);
    // A group is no frame to group again; ungrouping gives the frames back where they stood.
    expect(groupFrames(viewOf(grouped), null)).toBe(false);
    const tr2 = grouped.tr;
    expect(ungroupFrames(viewOf(grouped), tr2)).toBe(true);
    const back = grouped.apply(tr2);
    expect(offsets(back.doc)).toEqual(offsets(start));
    expect(selectedFrames(back)).toHaveLength(2);
    // Both stay anchored where the group was, the first frame's anchor.
    expect(back.doc.firstChild!.content.childCount).toBe(4);
    expect(back.doc.textContent).toBe('abcd');
  });

  it('puts a group where its topmost member lay, and its members back there', () => {
    const at = (x: number, extra: object) => full.nodes.image.create({ ...pic(x, 1, 2, 2).attrs, ...extra });
    const d = full.node('doc', null, [full.node('paragraph', null, [at(1, { zIndex: 0 }), at(2, { alt: 'between', zIndex: 1 }), at(3, { zIndex: 2 })])]);
    const state = EditorState.create({ doc: d, selection: FrameSelection.of(d, [1, 3])! });
    const tr = state.tr;
    expect(groupFrames(viewOf(state), tr)).toBe(true);
    const grouped = state.apply(tr);
    const top = (doc: typeof d) => { const o = paintOrder(doc, 1); return o.map((p) => doc.nodeAt(p)!.attrs.alt === 'between').indexOf(true); };
    expect(top(grouped.doc)).toBe(0);
    const tr2 = grouped.tr;
    expect(ungroupFrames(viewOf(grouped), tr2)).toBe(true);
    expect(top(tr2.doc)).toBe(0);
  });

  it('refuses a selection holding a chart; a chart a file brought inside a group stays there', () => {
    const chart = { kind: 'pie', stacked: false, title: 'c', legend: true, categories: ['a'], series: [{ name: 's', color: '#4472C4', values: [1] }] };
    const withChart = full.node('doc', null, [full.node('paragraph', null, [pic(1, 1, 2, 1),
      full.nodes.image.create({ ...pic(4, 3, 1, 1).attrs, chart })])]);
    const pics: number[] = [];
    withChart.descendants((n, pos) => { if (n.type.name === 'image') pics.push(pos); });
    const state = EditorState.create({ doc: withChart, selection: FrameSelection.of(withChart, pics)! });
    expect(selectionHasChart(state)).toBe(true);
    expect(groupFrames(viewOf(state), state.tr)).toBe(false);
    const grouped = full.node('doc', null, [full.node('paragraph', null, [full.nodes.frameGroup.create({ width: 100, height: 100 }, withChart.firstChild!.content)])]);
    const opened = EditorState.create({ doc: grouped, selection: NodeSelection.create(grouped, 1) });
    expect(ungroupFrames(viewOf(opened), null)).toBe(true);
    expect(opened.doc.firstChild!.firstChild!.childCount).toBe(2);
  });
});
