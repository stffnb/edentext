// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Drawing a shape on the page (Insert ▸ Shapes): the next drag over the page sets the
// shape's corner and size, a click puts one of the default size there. The shape stands
// in front of the text, anchored to the paragraph under the drag's start.

import type { Editor } from '@tiptap/core';
import { backLayer } from '../utils/backButton.svelte';
import { findTextBox } from '../editor/extensions/textBox';
import { isLineKind, type ShapeKind } from '../utils/shapes';
import { t } from '../i18n/i18n.svelte';

const PX_PER_CM = 96 / 2.54;
const CLICK_PX = 4;
let stop: (() => void) | null = null;

/** Whether a drag is awaited. */
export const isDrawingShape = (): boolean => !!stop;

/** Wait for the next drag over the page and draw `kind` there; Esc or a click off the page cancels. */
export function startShapeDraw(editor: Editor, kind: ShapeKind): void {
  stop?.();
  const doc = document;
  const band = doc.createElement('div');
  band.className = 'shape-draw-band';
  const hint = doc.createElement('div');
  hint.className = 'shape-draw-hint';
  hint.textContent = t().ribbon.drawShapeHint;
  doc.body.append(hint);
  doc.documentElement.classList.add('shape-drawing');
  let from: { x: number; y: number } | null = null;

  const corner = (e: MouseEvent) => ({ left: Math.min(from!.x, e.clientX), top: Math.min(from!.y, e.clientY), w: Math.abs(e.clientX - from!.x), h: Math.abs(e.clientY - from!.y) });
  const down = (e: MouseEvent) => {
    if (e.button !== 0) return;
    const paper = (e.target as Element | null)?.closest?.('.paper');
    if (!paper || !editor.view.dom.contains(paper.querySelector('.tiptap'))) { finish(); return; }
    e.preventDefault();
    e.stopPropagation();
    from = { x: e.clientX, y: e.clientY };
    doc.body.append(band);
    move(e);
  };
  const move = (e: MouseEvent) => {
    if (!from) return;
    const r = corner(e);
    Object.assign(band.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.w}px`, height: `${r.h}px` });
  };
  const up = (e: MouseEvent) => {
    if (!from) return;
    e.preventDefault();
    e.stopPropagation();
    const start = from;
    const r = corner(e);
    finish();
    place(editor, kind, start, e.clientX - start.x, e.clientY - start.y, r.w < CLICK_PX && r.h < CLICK_PX);
  };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(); } };
  const finish = () => {
    closed();
    window.removeEventListener('mousedown', down, true);
    window.removeEventListener('mousemove', move, true);
    window.removeEventListener('mouseup', up, true);
    window.removeEventListener('keydown', key, true);
    band.remove();
    hint.remove();
    doc.documentElement.classList.remove('shape-drawing');
    stop = null;
  };
  const closed = backLayer(finish);
  // Armed after the click that started it, which is still on its way up.
  setTimeout(() => {
    if (stop !== finish) return;
    window.addEventListener('mousedown', down, true);
    window.addEventListener('mousemove', move, true);
    window.addEventListener('mouseup', up, true);
  });
  window.addEventListener('keydown', key, true);
  stop = finish;
}

// Insert the shape at the paragraph under the start, then shift its offsets by what its
// drawn place misses the drag by; both steps land in one undo step.
function place(editor: Editor, kind: ShapeKind, start: { x: number; y: number }, dx: number, dy: number, click: boolean): void {
  const view = editor.view;
  const hit = view.posAtCoords({ left: start.x, top: start.y });
  if (!hit) return;
  const zoom = view.dom.getBoundingClientRect().width / (view.dom as HTMLElement).offsetWidth || 1;
  const line = isLineKind(kind);
  const w = click ? (line ? 3 * PX_PER_CM : 2.5 * PX_PER_CM) : Math.abs(dx) / zoom;
  const h = click ? (line ? 0 : 2.5 * PX_PER_CM) : Math.abs(dy) / zoom;
  const round = (v: number) => Math.round(v * 100) / 100;
  const ok = editor.chain().focus().setTextSelection(hit.pos).insertTextBox({
    shapeKind: kind, width: round(Math.max(line ? 0 : 8, w)), height: round(Math.max(line ? 0 : 8, h)),
    wrap: 'through', inFront: true, wrapOffset: 0, wrapOffsetY: 0,
    ...(line ? { flipH: dx < 0, flipV: dy < 0 } : {}),
  }).run();
  if (!ok) return;
  const at = view.state.selection.from;
  const left = Math.min(start.x, start.x + (click ? 0 : dx)), top = Math.min(start.y, start.y + (click ? 0 : dy));
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const node = view.state.doc.nodeAt(at);
    const el = view.nodeDOM(at) as HTMLElement | null;
    const box = el?.querySelector('.textbox-rotor') ?? el;
    if (!node || node.type.name !== 'textBox' || !box) return;
    const r = box.getBoundingClientRect();
    const cm = (px: number) => Math.round((px / zoom / PX_PER_CM) * 1000) / 1000;
    // Whoever types already is in the shape by now and stays there.
    const chain = editor.chain();
    if (findTextBox(view.state)?.pos !== at) chain.setNodeSelection(at);
    chain.setTextBoxAttrs({
      wrapOffset: cm(left - r.left), wrapOffsetY: cm(top - r.top),
    }).run();
  }));
}
