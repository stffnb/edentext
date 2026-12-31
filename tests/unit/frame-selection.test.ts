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
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { extensions } from '../../src/lib/editor/extensions';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { alignOf, keepAlign } from '../../src/lib/utils/frameAlign';
import { fitFrames, type PaperSetup } from '../../src/lib/editor/fitFrames';
import { flushPending, noteState, watchState } from '../../src/lib/editor/extensions/stateHistory';
import { groupFrames, groupRefusal, ungroupFrames } from '../../src/lib/editor/extensions/frameGroup';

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
    expect(groupRefusal(state)).toBe('chart');
    expect(groupFrames(viewOf(state), state.tr)).toBe(false);
    const grouped = full.node('doc', null, [full.node('paragraph', null, [full.nodes.frameGroup.create({ width: 100, height: 100 }, withChart.firstChild!.content)])]);
    const opened = EditorState.create({ doc: grouped, selection: NodeSelection.create(grouped, 1) });
    expect(ungroupFrames(viewOf(opened), null)).toBe(true);
    expect(opened.doc.firstChild!.firstChild!.childCount).toBe(2);
  });

  it('says what keeps the selected frames from being a group', () => {
    const free = pic(1, 1, 2, 1), wrapped = full.nodes.image.create({ ...free.attrs, wrap: 'left' });
    for (const [other, why] of [[free, null], [wrapped, 'wrap'], [full.nodes.frameGroup.create({ ...free.attrs, src: null }, [free, free]), 'group']] as const) {
      const d = full.node('doc', null, [full.node('paragraph', null, [free, other])]);
      const state = EditorState.create({ doc: d, selection: FrameSelection.of(d, [1, 2])! });
      expect(groupRefusal(state)).toBe(why);
      expect(groupFrames(viewOf(state), null)).toBe(!why);
    }
  });
});

describe('the box of a group', () => {
  const CM = 96 / 2.54, r2 = (v: number) => Math.round(v * 100) / 100;
  const pic = (x: number, y: number, more = {}) => ({ type: 'image', attrs: { src: PNG, width: 2 * CM, height: CM, wrap: 'through', inFront: true, wrapOffset: x, wrapOffsetY: y, ...more } });
  const words = { type: 'textBox', attrs: { width: 2 * CM, height: CM, wrap: 'through', wrapOffset: 3, wrapOffsetY: 2 }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Box' }] }] };
  const free = { wrap: 'through', inFront: true, wrapOffset: 4, wrapOffsetY: 3 };
  const open = (place: object, members: object[] = [pic(0, 0), pic(3, 2)], size = [5, 3]) => new Editor({ element: document.body.appendChild(document.createElement('div')), extensions,
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'frameGroup', attrs: { width: size[0] * CM, height: size[1] * CM, ...place }, content: members }, { type: 'text', text: 'Beside' }] }] } });
  const group = (ed: Editor) => { let g = ed.state.doc.firstChild!.firstChild!; ed.state.doc.descendants((n) => { if (n.type.name === 'frameGroup') g = n; return true; }); return g; };
  const size = (ed: Editor) => { const a = group(ed).attrs; return [r2(a.width / CM), r2(a.height / CM)]; };
  const at = (n: { attrs: Record<string, unknown> }) => [Number(n.attrs.wrapOffset) || 0, Number(n.attrs.wrapOffsetY) || 0];
  // Each member's place on the page: the group's offsets and its own.
  const places = (ed: Editor) => { const [x, y] = at(group(ed)); return group(ed).content.content.map((m) => { const [mx, my] = at(m); return [r2(x + mx), r2(y + my)]; }); };
  // The group stands at 1, its members at 2 and 3.
  const change = (ed: Editor, pos: number, attrs: object) => ed.view.dispatch(ed.state.tr.setNodeMarkup(pos, undefined, { ...ed.state.doc.nodeAt(pos)!.attrs, ...attrs }));

  it.each([
    ['moved past the corner', { wrapOffset: -1, wrapOffsetY: -0.5 }, [6, 3.5], [[3, 2.5], [7, 5]]],
    ['moved in from the edge', { wrapOffset: 3, wrapOffsetY: 1 }, [2, 2], [[7, 4], [7, 5]]],
    ['made larger', { width: 8 * CM, height: 4 * CM }, [8, 4], [[4, 3], [7, 5]]],
    ['turned', { rotation: 90 }, [4.5, 3.5], [[4, 3], [7, 5]]],
  ])('follows a member %s, nothing else moving, in one step', (_name, attrs, want, stand) => {
    for (const place of [free, { ...free, wrapFromPage: true }, { ...free, wrap: 'inline', anchorPage: 1 }, { ...free, wrap: 'left' }, { ...free, wrap: 'topBottom' }]) {
      const ed = open(place), before = JSON.stringify(ed.getJSON());
      change(ed, 2, attrs);
      expect(size(ed)).toEqual(want);
      expect(places(ed)).toEqual(stand);
      const after = JSON.stringify(ed.getJSON());
      ed.commands.undo();
      expect(JSON.stringify(ed.getJSON())).toBe(before);
      ed.commands.redo();
      expect(JSON.stringify(ed.getJSON())).toBe(after);
      ed.destroy();
    }
  });

  it('keeps a box the file made larger until a member changes its place or size', () => {
    const ed = open(free, [pic(1, 1), words], [9, 9]), before = JSON.stringify(group(ed).attrs);
    change(ed, 2, { alt: 'said' });
    ed.commands.insertContentAt(6, 'More');
    ed.commands.insertContentAt(ed.state.doc.content.size - 1, 'text');
    expect(JSON.stringify(group(ed).attrs)).toBe(before);
    const stood = places(ed);
    ed.view.dispatch(ed.state.tr.delete(2, 3));
    expect([size(ed), places(ed)]).toEqual([[2, 1], [stood[1]]]);
    ed.destroy();
  });

  it('is fitted for a recorded change, and never for another client\'s', () => {
    const ed = open(free);
    setRecordChanges(true);
    try { change(ed, 3, { wrapOffset: 6 }); } finally { setRecordChanges(false); }
    expect([size(ed), places(ed)]).toEqual([[8, 3], [[4, 3], [10, 5]]]);
    ed.view.dispatch(ed.state.tr.setNodeAttribute(3, 'wrapOffset', 9).setMeta(ySyncPluginKey, { isChangeOrigin: true }));
    expect(size(ed)).toEqual([8, 3]);
    ed.destroy();
  });

  it.each([['a picture', pic(3, 2), false], ['a recorded box', words, true]])('takes a copy of %s in it beside that', (_name, member, record) => {
    const ed = open(free, [pic(0, 0), member]), before = JSON.stringify(ed.getJSON());
    ed.commands.setNodeSelection(3);
    const html = ed.view.serializeForClipboard(ed.state.selection.content()).dom.innerHTML;
    setRecordChanges(record);
    try { for (let i = 0; i < 2; i++) ed.view.pasteHTML(html, new Event('paste') as ClipboardEvent); } finally { setRecordChanges(false); }
    expect(places(ed)).toEqual([[4, 3], [7, 5], [7.5, 5.5], [8, 6]]);
    // The clipboard's HTML rounds a size to the pixel.
    size(ed).forEach((v, i) => expect(v).toBeCloseTo([6, 4][i], 1));
    expect(ed.state.selection.$from.parent.type.name).toBe('frameGroup');
    ed.commands.undo();
    ed.commands.undo();
    expect(JSON.stringify(ed.getJSON())).toBe(before);
    ed.destroy();
  });

  it('copied whole keeps its members\' places in it, and goes beside a group whose member is selected', () => {
    const ed = open(free);
    ed.commands.setNodeSelection(1);
    const html = ed.view.serializeForClipboard(ed.state.selection.content()).dom.innerHTML;
    for (const pick of [1, 2]) {
      ed.commands.setNodeSelection(pick);
      ed.view.pasteHTML(html, new Event('paste') as ClipboardEvent);
    }
    const groups = ed.state.doc.firstChild!.content.content.filter((n) => n.type.name === 'frameGroup');
    expect(groups.map((g) => g.content.content.map(at))).toEqual([1, 2, 3].map(() => [[0, 0], [3, 2]]));
    expect(groups.map(at).sort()).toEqual([[4, 3], [4.5, 3.5], [5, 4]]);
    ed.destroy();
  });
});

describe('frames on a changed page', () => {
  const margins = { top: 2, right: 2, bottom: 2, left: 2 };
  const A4: PaperSetup = { pageFormat: 'A4', pageOrientation: 'portrait', pageMargins: margins, sections: [] };
  const cm = (v: number) => (v * 96) / 2.54;
  const box = (attrs: Record<string, unknown>) => ({ type: 'textBox', attrs: { width: cm(4), height: cm(2), wrap: 'through', ...attrs }, content: [{ type: 'paragraph' }] });
  const para = (attrs: Record<string, unknown>, ...content: unknown[]) => ({ type: 'paragraph', attrs, content });
  // The first frame's offsets once the page setup went from `was` to `is` through a watched store.
  const placed = (block: unknown, is: Partial<PaperSetup>, was = A4, seen?: (attrs: Record<string, unknown>) => void) => {
    let now: Record<string, unknown> = { ...was };
    const ed = new Editor({ extensions, content: { type: 'doc', content: [{ type: 'paragraph' }, block] } });
    const w = watchState('paper-test', () => ed, () => now, (v) => { now = v; }, undefined, (tr, a, b) => fitFrames(tr, a as PaperSetup, b as PaperSetup));
    const at = () => { let a: Record<string, unknown> = {}; ed.state.doc.descendants((n) => { if (n.type.name === 'textBox') a = n.attrs; }); seen?.(a); return [a.wrapOffset, a.wrapOffsetY]; };
    const before = at();
    now = { ...was, ...is };
    noteState(w);
    flushPending();
    const after = at();
    ed.commands.undo();
    expect(at()).toEqual(before);
    ed.commands.redo();
    expect(at()).toEqual(after);
    ed.destroy();
    return after;
  };
  const cell = (c: unknown) => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [c] }] }] });

  // A5 is 14.8 x 21 cm: its text is 10.8 cm wide, 17 cm high.
  it.each([
    ['inside the text stays inside the text', box({ wrapOffset: 13, wrapOffsetY: 1 }), {}, [6.8, 1]],
    ['in the margin stays on the page', box({ wrapOffset: 14.9, wrapOffsetY: 1 }), {}, [8.8, 1]],
    ['that still fits stays put', box({ wrapOffset: 3, wrapOffsetY: 1 }), {}, [3, 1]],
    ['put over the edge stays there', box({ wrapOffset: 17, wrapOffsetY: 1 }), {}, [17, 1]],
    ['wider than the text starts with it', box({ width: cm(12), wrapOffset: 5, wrapOffsetY: 1 }), {}, [0, 1]],
    ['turned keeps its corners in', box({ rotation: 90, wrapOffset: 14, wrapOffsetY: 1 }), {}, [7.8, 1]],
    ['counted from the page keeps its height', box({ wrapOffset: 1, wrapOffsetY: 25, wrapFromPage: true }), {}, [1, 17]],
    ['in a right-to-left line', box({ wrapOffset: 13, wrapOffsetY: 1 }), { dir: 'rtl' }, [6.8, 1]],
  ])('a frame %s', (_name, frame, attrs, want) => {
    expect(placed(para(attrs, frame), { pageFormat: 'A5' })).toEqual(want);
  });

  // Aligned: [axis, from, align, offset on A4, on A5, on A4 with 4 cm margins at the right and bottom]; the box is 4 x 2 cm.
  it.each([
    ['v', 'margin', 'bottom', 23.7, 15, 21.7], ['v', 'margin', 'center', 11.85, 7.5, 10.85],
    ['v', 'page', 'bottom', 27.7, 19, 27.7], ['v', 'page', 'center', 13.85, 9.5, 13.85], ['v', 'bottomMargin', 'top', 27.7, 19, 25.7],
    ['h', 'margin', 'right', 13, 6.8, 11], ['h', 'margin', 'center', 6.5, 3.4, 5.5], ['h', 'page', 'right', 15, 8.8, 15], ['h', 'rightMargin', 'left', 17, 10.8, 15],
  ] as const)('a frame aligned %s to the %s, %s, stays aligned', (axis, from, align, off, a5, wide) => {
    const attrs: Record<string, unknown> = { wrapOffset: axis === 'h' ? off : 1, wrapOffsetY: axis === 'v' ? off : 1, ...(axis === 'v' ? (from === 'margin' ? { wrapFromBody: true } : { wrapFromPage: true }) : {}) };
    const frame = { ...box(attrs), attrs: { ...box(attrs).attrs } as Record<string, unknown> };
    keepAlign(frame.attrs, { [axis]: [from, align] });
    const want = (v: number) => (axis === 'h' ? [v, 1] : [1, v]);
    for (const [is, to] of [[{ pageFormat: 'A5' }, a5], [{ pageMargins: { ...margins, right: 4, bottom: 4 } }, wide]] as const) {
      let kept: unknown;
      expect(placed(para({}, frame), is, A4, (a) => { kept = alignOf(axis, a); })).toEqual(want(to));
      expect(kept).toEqual([from, align]);
    }
  });

  it('only the section whose paper changed, never a cell, recorded or not', () => {
    const frame = box({ wrapOffset: 13, wrapOffsetY: 1 });
    const two = { ...A4, sections: [{ format: 'A4' as const }] }, second = para({ sectionBreak: true, breakBefore: 'page' }, frame);
    expect(placed(second, { pageFormat: 'A5' }, two)).toEqual([13, 1]);
    expect(placed(second, { sections: [{ format: 'A5' }] }, two)).toEqual([6.8, 1]);
    expect(placed(cell(para({}, frame)), { pageFormat: 'A5' })).toEqual([13, 1]);
    expect(placed(para({}, frame), { pageMargins: { ...margins, right: 6 } })).toEqual([13, 1]);
    setRecordChanges(true);
    try { expect(placed(para({}, frame), { pageFormat: 'A5' })).toEqual([6.8, 1]); } finally { setRecordChanges(false); }
  });
});
