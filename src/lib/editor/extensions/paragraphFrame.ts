// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

// A DOCX paragraph frame (w:framePr): a letterhead's logo or address block placed on the
// page with text beside it. Kept as the file's attributes, verbatim, and written back.
// A header/footer draws it where the frame stands (framePlacement); the body draws it
// in the flow (docs/architecture/import.md).
export type FramePr = Partial<Record<(typeof FRAME_PR_KEYS)[number], string>>;

// CT_FramePr's attributes, in the schema's order.
export const FRAME_PR_KEYS = ['dropCap', 'lines', 'w', 'h', 'vSpace', 'hSpace', 'wrap', 'hAnchor', 'vAnchor', 'x', 'xAlign', 'y', 'yAlign', 'hRule', 'anchorLock'] as const;

// The stored value with only CT_FramePr's attributes, each a plain token; null for none.
export function normalizeFramePr(v: unknown): FramePr | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const out: FramePr = {};
  for (const k of FRAME_PR_KEYS) {
    const s = o[k];
    if ((typeof s === 'string' || typeof s === 'number') && /^[\w.+-]+$/.test(String(s))) out[k] = String(s);
  }
  return Object.keys(out).length ? out : null;
}

// The page a zone's frames stand on, in px: its size and margins. A zone is the text
// column, so a frame is placed from its left edge; the zone's --hf-page-* variables say
// where that is on each page, these numbers only choose the side the text runs on.
export type FrameGeometry = { pageW: number; pageH: number; left: number; right: number; top: number; bottom: number };

// A frame floats left or right with the text beside it ('span': a right float from its x
// to the column's end, as a frame without a width has none to place by), stands on a
// line of its own ('line') or lies over the text ('over').
export type FrameMode = 'left' | 'right' | 'span' | 'line' | 'over';
// `room`: the frame keeps the height it would take in the zone's flow (fitFrameOverhang).
export type FramePlacement = { mode: FrameMode; style: Record<string, string>; room: boolean };

const twips = (v: string | undefined): number | null => {
  const n = v == null ? NaN : Number(v);
  return Number.isFinite(n) ? n / 15 : null;
};
const px = (n: number) => `${Math.round(n * 100) / 100}px`;

// Where a framed paragraph is drawn in a header or footer: `cont` when it continues the
// frame of the paragraph before (the same attributes), `lead` when no text precedes it
// in the zone, so a frame placed from the page or margin can still float from there.
export function framePlacement(f: FramePr, at: { cont: boolean; lead: boolean; geo: FrameGeometry }): FramePlacement | null {
  if (f.dropCap && f.dropCap !== 'none') return null;
  const { geo } = at;
  const colW = Math.max(0, geo.pageW - geo.left - geo.right);
  const page = f.hAnchor === 'page';
  const a0 = page ? -geo.left : 0, aw = page ? geo.pageW : colW;
  const a0c = page ? `(0px - var(--hf-page-x, ${px(geo.left)}))` : '0px';
  const awc = page ? `var(--hf-page-w, ${px(geo.pageW)})` : '100%';
  const wv = twips(f.w), W = wv && wv > 0 ? wv : null;
  const hs = Math.max(0, twips(f.hSpace) ?? 0), vs = Math.max(0, twips(f.vSpace) ?? 0);
  const align = f.xAlign === 'inside' ? 'left' : f.xAlign === 'outside' ? 'right' : f.xAlign;
  // The frame's left and right edge from the zone's, as numbers and as CSS.
  let L: number | null = null, R: number | null = null, Lc = '', Rc = '';
  if (align === 'right') {
    R = a0 + aw; Rc = `${a0c} + ${awc}`;
  } else if (align === 'center') {
    if (W) { L = a0 + (aw - W) / 2; Lc = `${a0c} + (${awc} - ${px(W)}) / 2`; }
  } else {
    const off = align === 'left' ? 0 : twips(f.x) ?? 0;
    L = a0 + off; Lc = `${a0c} + ${px(off)}`;
  }
  if (W && L != null && R == null) { R = L + W; Rc = `${Lc} + ${px(W)}`; }
  if (W && R != null && L == null) { L = R - W; Lc = `${Rc} - ${px(W)}`; }

  const wrap = f.wrap ?? 'auto';
  let mode: FrameMode;
  if (wrap === 'through') mode = 'over';
  else if (wrap === 'none' || wrap === 'notBeside' || (L == null && R == null)) mode = 'line';
  else if (L != null && R != null) mode = (L + R) / 2 > colW / 2 ? 'right' : 'left';
  else if (R != null) mode = 'right';
  else mode = L! > colW / 2 ? 'span' : 'left';

  // Vertically from the paragraph's own place ('text'), or from the page or its top margin;
  // a frame naming no anchor from the margin, as LibreOffice reads it (probed; the spec says page).
  const y = twips(f.y) ?? 0;
  const fromText = f.vAnchor === 'text';
  const pageTop = '(0px - var(--hf-page-y, 0px))';
  const topC = f.vAnchor === 'page' ? pageTop : `(var(--hf-margin-t, ${px(geo.top)}) + ${pageTop})`;
  const hC = f.vAnchor === 'page' ? `var(--hf-page-h, ${px(geo.pageH)})`
    : `(var(--hf-page-h, ${px(geo.pageH)}) - var(--hf-margin-t, ${px(geo.top)}) - var(--hf-margin-b, ${px(geo.bottom)}))`;
  const yAlign = fromText ? null : f.yAlign;
  const shift = yAlign === 'center' ? '-50%' : yAlign === 'bottom' || yAlign === 'outside' ? '-100%' : null;
  // Placed from the page after text, a frame has no place of its own to float from: it lies over.
  if (!fromText && mode !== 'line' && (shift || !at.lead)) mode = 'over';
  const yAt = shift ? `calc(${topC} + ${hC}${shift === '-50%' ? ' / 2' : ''})`
    : `calc(${topC} + ${px(yAlign ? 0 : y)})`;
  const top = at.cont ? '0px' : fromText ? px(y) : !at.lead ? '0px' : yAt;
  // Placed from the margin, the frame still makes the zone as tall as in the flow (probed:
  // LibreOffice's body starts that much lower; from the text or the page not). Lower down
  // (y 300, 1000 twips) LibreOffice reserves nothing on one page and more on another: a quirk.
  const room = !fromText && f.vAnchor !== 'page';

  const style: Record<string, string> = { 'box-sizing': 'content-box' };
  const width = W ? px(W) : mode === 'line' ? 'fit-content' : 'max-content';
  const hRule = f.hRule ?? 'auto', hv = twips(f.h);
  if (hv && hRule === 'exact') { style.height = px(hv); style.overflow = 'clip'; }
  else if (hv && hRule === 'atLeast') style['min-height'] = px(hv);
  if (mode === 'over') {
    Object.assign(style, { position: 'absolute', 'z-index': '1', width, margin: '0' });
    if (L != null) style.left = `calc(${Lc})`;
    else if (R != null) style.right = `calc(100% - (${Rc}))`;
    else { style.left = `calc(${a0c} + ${awc} / 2)`; style.translate = `-50% ${shift ?? '0'}`; }
    if (shift && style.translate == null) style.translate = `0 ${shift}`;
    if (!fromText) style.top = yAt;
    else if (!at.cont) style['margin-top'] = top;
    return { mode, style, room };
  }
  style['margin-top'] = top;
  style['margin-bottom'] = px(vs);
  if (mode === 'line') {
    style.width = width;
    if (L != null) { style['margin-left'] = `calc(${Lc})`; style['margin-right'] = 'auto'; }
    else if (R != null) { style['margin-left'] = 'auto'; style['margin-right'] = `calc(100% - (${Rc}))`; }
    else Object.assign(style, { 'margin-left': 'auto', 'margin-right': 'auto', position: 'relative', left: `calc(${a0c} + ${awc} / 2 - 50%)` });
    return { mode, style, room: false };
  }
  const side = mode === 'left' ? 'left' : 'right';
  Object.assign(style, { float: side, clear: at.cont ? side : 'none' });
  if (mode === 'left') Object.assign(style, { width, 'max-width': W ? 'none' : '100%', 'margin-left': `calc(${Lc})`, 'margin-right': px(hs) });
  else if (mode === 'right') Object.assign(style, { width, 'max-width': W ? 'none' : '100%', 'margin-right': `calc(100% - (${Rc}))`, 'margin-left': px(hs) });
  else Object.assign(style, { width: `calc(100% - (${Lc}))`, 'margin-right': '0px', 'margin-left': px(hs), 'text-align': 'left' });
  // A frame set down from its place keeps the lines beside that gap clear of it.
  if (top !== '0px') style['shape-outside'] = `inset(max(0px, calc(${top} - ${px(vs)})) 0 0 0) margin-box`;
  return { mode, style, room };
}

// The zone's top-level framed paragraphs, each decorated with where it stands.
function frameDecorations(doc: PMNode, geo: FrameGeometry): DecorationSet {
  const decos: Decoration[] = [];
  let lead = true, prev = '';
  doc.forEach((node, pos) => {
    const frame = 'framePr' in node.attrs ? normalizeFramePr(node.attrs.framePr) : null;
    const key = frame ? JSON.stringify(frame) : '';
    const place = frame && !node.attrs.dropCap ? framePlacement(frame, { cont: key === prev, lead, geo }) : null;
    prev = place ? key : '';
    if (!place) { lead = false; return; }
    if (place.mode === 'line') lead = false;
    const style = Object.entries(place.style).map(([k, v]) => `${k}: ${v}`).join('; ');
    decos.push(Decoration.node(pos, pos + node.nodeSize, { 'data-frame-place': place.mode, ...(place.room ? { 'data-frame-room': '' } : {}), style }));
  });
  return DecorationSet.create(doc, decos);
}

// The height the zone's frames placed from the margin keep in its flow (`room`).
export function frameRoom(root: HTMLElement): number {
  let room = 0;
  for (const el of root.querySelectorAll<HTMLElement>(':scope > [data-frame-room]')) {
    room += el.offsetHeight + (parseFloat(getComputedStyle(el).marginBottom) || 0);
  }
  return room;
}

// A float's foot below the zone's text: the zone ends with its text, as a frame beside
// the text makes a header no taller, but grows by each frame keeping its room. Set on the
// zone's root as --frame-overhang, which its bottom margin takes back (HeaderFooterLayer.svelte).
export function fitFrameOverhang(root: HTMLElement): number {
  const floats = root.querySelector(':scope > :is([data-frame-place="left"], [data-frame-place="right"], [data-frame-place="span"])');
  let over = 0;
  if (floats) {
    const box = root.getBoundingClientRect();
    const scale = box.width / (root.offsetWidth || 1) || 1;
    const cs = getComputedStyle(root);
    let flow = box.top + (parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth)) * scale, foot = flow;
    for (const el of Array.from(root.children) as HTMLElement[]) {
      const s = getComputedStyle(el);
      if (s.position === 'absolute' || s.display === 'none') continue;
      const bottom = el.getBoundingClientRect().bottom + (parseFloat(s.marginBottom) || 0) * scale;
      if (s.float !== 'none') foot = Math.max(foot, bottom);
      else flow = Math.max(flow, bottom);
    }
    over = Math.max(0, Math.round(((foot - flow) / scale) * 100) / 100);
  }
  over = Math.round((over - frameRoom(root)) * 100) / 100;
  const value = over ? `${over}px` : '';
  if (root.style.getPropertyValue('--frame-overhang') !== value) {
    if (value) root.style.setProperty('--frame-overhang', value);
    else root.style.removeProperty('--frame-overhang');
  }
  return over;
}

// Enter carries the frame on, as a frame is a paragraph property: the paragraphs after it
// with the same attributes share its frame in Word.
export const ParagraphFrame = Extension.create({
  name: 'paragraphFrame',

  addOptions() {
    // A header/footer's page (framePlacement); the body leaves the frame in its flow.
    return { types: ['paragraph', 'heading'] as string[], zone: null as (() => FrameGeometry) | null };
  },

  addProseMirrorPlugins() {
    const geo = this.options.zone;
    if (!geo) return [];
    let last: { doc: PMNode; key: string; set: DecorationSet } | null = null;
    return [new Plugin({
      key: new PluginKey('paragraphFrame'),
      props: {
        decorations: (state) => {
          const g = geo();
          const key = JSON.stringify(g);
          if (last?.doc !== state.doc || last.key !== key) last = { doc: state.doc, key, set: frameDecorations(state.doc, g) };
          return last.set;
        },
      },
    })];
  },

  addGlobalAttributes() {
    return [{
      types: this.options.types,
      attributes: {
        framePr: {
          default: null,
          parseHTML: (el: HTMLElement) => {
            const raw = el.getAttribute('data-frame-pr');
            if (!raw) return null;
            try { return normalizeFramePr(JSON.parse(raw)); } catch { return null; }
          },
          renderHTML: (attrs: Record<string, unknown>) => {
            const frame = normalizeFramePr(attrs.framePr);
            return frame ? { 'data-frame-pr': JSON.stringify(frame) } : {};
          },
        },
      },
    }];
  },
});
