// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { cmToPx } from '../../storage/pageMargins';
import { wrapGap, type WrapGap } from './image';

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
// in the zone, so a frame placed from the page or margin can still float from there. `over`
// lays a frame that would float over the text instead, at the same place (frameDecorations).
// Null for a drop cap and a frame in line with the text: both are drawn as paragraphs.
export function framePlacement(f: FramePr, at: { cont: boolean; lead: boolean; geo: FrameGeometry; over?: boolean }): FramePlacement | null {
  if ((f.dropCap && f.dropCap !== 'none') || f.yAlign === 'inline') return null;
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

  const span = mode === 'span';
  if (at.over && mode !== 'line') mode = 'over';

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
    Object.assign(style, { position: 'absolute', 'z-index': '1', width: span ? `calc(100% - (${Lc}))` : width, margin: '0' });
    if (L != null) style.left = `calc(${Lc})`;
    else if (R != null) style.right = `calc(100% - (${Rc}))`;
    else { style.left = `calc(${a0c} + ${awc} / 2)`; style.translate = `-50% ${shift ?? '0'}`; }
    if (shift && style.translate == null) style.translate = `0 ${shift}`;
    if (!fromText) style.top = yAt;
    // At its own place in the flow, a line's lift (its `top` in the flow) counted in.
    else Object.assign(style, { top: 'auto', 'margin-top': at.cont ? 'var(--line-shift, 0px)' : `calc(${top} + var(--line-shift, 0px))` });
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

// What fitFrames reads of a paragraph: its frame's number; the run of frames whose text
// room two spacers keep, with the frame's side and distances; its height rule; its pull up.
type FramePart = { g: number; run?: number; side?: 'left' | 'right'; hs?: number; vs?: number; h?: number; exact?: boolean; shift?: number };
type FramedBlock = { pos: number; size: number };
type FrameGroup = { frame: FramePr; lead: boolean; run: number; blocks: FramedBlock[]; place: FramePlacement };

// The zone's top-level framed paragraphs, each decorated with where it stands. Paragraphs of
// one frame are blocks of their own, so what they share (its height, where each begins) comes
// from fitFrames in variables. A float never stands above one before it: frames following
// each other lie over the text at their places, and a spacer each side keeps the text clear.
function frameDecorations(doc: PMNode, geo: FrameGeometry): DecorationSet {
  const groups: FrameGroup[] = [];
  let lead = true, prev = '', run = 0;
  doc.forEach((node, pos) => {
    const frame = 'framePr' in node.attrs ? normalizeFramePr(node.attrs.framePr) : null;
    const key = frame ? JSON.stringify(frame) : '';
    const place = frame && !node.attrs.dropCap ? framePlacement(frame, { cont: false, lead, geo }) : null;
    if (!place) { lead = false; prev = ''; run++; return; }
    const block = { pos, size: node.nodeSize };
    if (key === prev) groups.at(-1)!.blocks.push(block);
    else {
      const line = place.mode === 'line';
      if (line) run++;
      groups.push({ frame: frame!, lead, run, blocks: [block], place });
      if (line) lead = false;
    }
    prev = key;
  });
  const floats = (g: FrameGroup) => g.place.mode === 'left' || g.place.mode === 'right' || g.place.mode === 'span';
  const crowded = new Set(groups.filter((g, i) => floats(g) && groups.some((o, j) => j !== i && o.run === g.run && floats(o))).map((g) => g.run));
  const decos: Decoration[] = [];
  const spaced = new Set<number>();
  let at = 0;
  groups.forEach((group, g) => {
    const { frame, lead, run, blocks } = group, over = crowded.has(run) && floats(group), n = blocks.length;
    if (over && !spaced.has(run)) {
      spaced.add(run);
      decos.push(Decoration.widget(blocks[0].pos, () => frameSpacers(run), { side: -1, key: `frame-spacers-${run}`, ignoreSelection: true }));
    }
    const h = twips(frame.h), exact = frame.hRule === 'exact', ruled = n > 1 && !!h && (exact || frame.hRule === 'atLeast');
    blocks.forEach(({ pos, size }, i) => {
      const { mode, style, room } = framePlacement(frame, { cont: i > 0, lead, geo, over })!;
      const id = at++, part: FramePart = { g };
      if (over) Object.assign(part, { run, side: group.place.mode === 'left' ? 'left' : 'right', hs: twips(frame.hSpace) ?? 0, vs: twips(frame.vSpace) ?? 0 });
      if (n > 1 && mode === 'over') {
        const down = `var(--frame-at-${id}, 0px)`;
        if (frame.vAnchor === 'text') style['margin-top'] = `calc(${px(twips(frame.y) ?? 0)} + ${down} + var(--line-shift, 0px))`;
        else style.top = `calc(${style.top} + ${down})`;
        const pull = / (-50%|-100%)$/.exec(style.translate ?? '')?.[1];
        if (pull) part.shift = pull === '-50%' ? 0.5 : 1;
      }
      if (ruled) {
        for (const k of ['height', 'min-height', 'overflow']) delete style[k];
        Object.assign(part, { h, exact });
        if (exact) Object.assign(style, { [i < n - 1 ? 'max-height' : 'height']: `var(--frame-h-${id}, none)`, overflow: 'clip' });
        else if (i === n - 1) style['min-height'] = `var(--frame-h-${id}, 0px)`;
      }
      decos.push(Decoration.node(pos, pos + size, {
        'data-frame-place': mode, ...(room ? { 'data-frame-room': '' } : {}),
        ...(over || n > 1 && (ruled || mode === 'over') ? { 'data-frame-part': JSON.stringify(part) } : {}),
        style: Object.entries(style).map(([k, v]) => `${k}: ${v}`).join('; '),
      }));
    });
  });
  if (!groups.length) decos.push(...wrapSpacers(doc));
  return DecorationSet.create(doc, decos);
}

// A header's or footer's own text runs beside the pictures and boxes it wraps round (probed:
// DOCX in Word, ODT in LibreOffice). Those lie at their places; one spacer a side, sized by
// fitWraps, keeps the text clear.
function wrapSpacers(doc: PMNode): Decoration[] {
  let at = -1;
  const gaps: WrapGap[] = [];
  doc.forEach((node, pos) => {
    if (!node.isTextblock) return;
    node.forEach((child) => {
      if (child.attrs.wrap !== 'left' && child.attrs.wrap !== 'right') return;
      if (at < 0) at = pos;
      gaps.push(wrapGap(child.attrs.wrapDist));
    });
  });
  if (at < 0) return [];
  const value = JSON.stringify(gaps);
  return [Decoration.widget(at, () => {
    const box = frameSpacers(0);
    box.dataset.wrapGaps = value;
    return box;
  }, { side: -1, key: `wrap-spacers-${value}`, ignoreSelection: true })];
}

/** Less text room than this (1 inch) is none, as beside a frame of the body. */
const MIN_ROOM = 96;

/** Sizes the spacers beside the frames a zone's text wraps round. */
export function fitWraps(root: HTMLElement): void {
  const spacers = root.querySelector<HTMLElement>('[data-wrap-gaps]');
  if (!spacers) return;
  const gaps = JSON.parse(spacers.dataset.wrapGaps!) as WrapGap[];
  const box = root.getBoundingClientRect(), scale = box.width / (root.offsetWidth || 1) || 1;
  const from = spacers.firstElementChild!.getBoundingClientRect().top;
  const size = { left: { w: 0, h: 0, t: Infinity }, right: { w: 0, h: 0, t: Infinity } };
  root.querySelectorAll<HTMLElement>(':scope > * > :is([data-wrap="left"], [data-wrap="right"])').forEach((el, i) => {
    const r = el.getBoundingClientRect(), gap = gaps[i];
    if (!gap || !r.width || !r.height) return;
    const s = size[el.dataset.wrap as 'left' | 'right'];
    const w = el.dataset.wrap === 'left' ? (r.right - box.left) / scale + cmToPx(gap.right) : (box.right - r.left) / scale + cmToPx(gap.left);
    const h = (r.bottom - from) / scale + cmToPx(gap.bottom);
    if (w <= 0 || h <= 0 || root.clientWidth - w < MIN_ROOM) return;
    s.w = Math.max(s.w, w);
    s.h = Math.max(s.h, h);
    s.t = Math.min(s.t, (r.top - from) / scale - cmToPx(gap.top));
  });
  const none = root.clientWidth - size.left.w - size.right.w < MIN_ROOM;
  for (const side of ['left', 'right'] as const) {
    const { w, h, t } = size[side];
    for (const [what, v] of [['w', w], ['h', h], ['t', h ? Math.max(0, t) : 0]] as const) {
      const name = `--frame-${side}-${what}-0`, value = px(none ? 0 : v);
      if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value);
    }
  }
}

// The room a run of frames keeps from the text on either side, sized by fitFrames.
function frameSpacers(run: number): HTMLElement {
  const box = document.createElement('div');
  box.contentEditable = 'false';
  box.style.display = 'contents';
  for (const side of ['left', 'right']) {
    const el = box.appendChild(document.createElement('div')), v = (what: string) => `var(--frame-${side}-${what}-${run}, 0px)`;
    el.dataset.frameSpacer = side;
    el.style.cssText = `float: ${side}; width: ${v('w')}; height: ${v('h')}; shape-outside: inset(${v('t')} 0 0 0); pointer-events: none`;
  }
  return box;
}

// Sets the variables of the zone's frames of several paragraphs, and of those that follow
// each other: how far down its frame each paragraph begins, what is left of the frame's
// height for it, and the spacers' sizes.
function fitFrames(root: HTMLElement): void {
  fitWraps(root);
  const els = Array.from(root.querySelectorAll<HTMLElement>(':scope > [data-frame-part]'));
  if (!els.length) return;
  const set = (name: string, v: number) => {
    const value = px(v);
    if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value);
  };
  const vars: [string, number][] = [];
  const scale = root.getBoundingClientRect().width / (root.offsetWidth || 1) || 1;
  const parts = els.map((el) => JSON.parse(el.dataset.framePart!) as FramePart);
  const idOf = (el: HTMLElement) => /--frame-(?:at|h)-(\d+)/.exec(el.getAttribute('style') ?? '')?.[1];
  for (let i = 0; i < els.length;) {
    const { g, h, exact, shift = 0 } = parts[i], tops: number[] = [], heights: number[] = [];
    let j = i, y = 0;
    for (; j < els.length && parts[j].g === g; j++) {
      const el = els[j], cs = getComputedStyle(el), id = idOf(el), last = parts[j + 1]?.g !== g;
      const edges = el.offsetHeight - el.clientHeight + (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      const left = h ? Math.max(0, h - y) : 0;
      if (h && id) vars.push([`--frame-h-${id}`, Math.max(0, left - edges)]);
      // Where the height left clips a paragraph, its text's own height counts.
      const drawn = el.getBoundingClientRect().height / scale;
      const own = drawn - edges >= parseFloat(cs.maxHeight) - 0.5 ? Math.max(drawn, el.scrollHeight) : drawn;
      const tall = !exact ? own : last ? left : Math.min(left, own);
      tops.push(y);
      heights.push(tall);
      y += tall;
    }
    for (let k = i; k < j; k++) {
      const id = idOf(els[k]);
      if (id && els[k].dataset.framePlace === 'over') vars.push([`--frame-at-${id}`, tops[k - i] - shift * (y - heights[k - i])]);
    }
    i = j;
  }
  for (const [name, v] of vars) set(name, v);
  const box = root.getBoundingClientRect();
  for (const spacer of root.querySelectorAll<HTMLElement>('[data-frame-spacer="left"]')) {
    const run = /-(\d+), 0px/.exec(spacer.getAttribute('style') ?? '')?.[1], from = spacer.getBoundingClientRect().top;
    const size = { left: { w: 0, h: 0, t: Infinity }, right: { w: 0, h: 0, t: Infinity } };
    els.forEach((el, i) => {
      const { run: own, side, hs = 0, vs = 0 } = parts[i];
      if (String(own) !== run || !side) return;
      const r = el.getBoundingClientRect(), s = size[side];
      s.w = Math.max(s.w, (side === 'left' ? r.right - box.left : box.right - r.left) / scale + hs);
      s.h = Math.max(s.h, (r.bottom - from) / scale + vs);
      s.t = Math.min(s.t, (r.top - from) / scale - vs);
    });
    size.right.w = Math.min(size.right.w, Math.max(0, root.clientWidth - size.left.w));
    for (const side of ['left', 'right'] as const) {
      const { w, h, t } = size[side];
      for (const [what, v] of [['w', w], ['h', h], ['t', h ? Math.max(0, t) : 0]] as const) set(`--frame-${side}-${what}-${run}`, v);
    }
  }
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
  fitFrames(root);
  const floats = root.querySelector(':scope > :is([data-frame-place="left"], [data-frame-place="right"], [data-frame-place="span"]), [data-frame-spacer]');
  let over = 0;
  if (floats) {
    const box = root.getBoundingClientRect();
    const scale = box.width / (root.offsetWidth || 1) || 1;
    const cs = getComputedStyle(root);
    let flow = box.top + (parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth)) * scale, foot = flow;
    const spacers = Array.from(root.querySelectorAll<HTMLElement>('[data-frame-spacer]'));
    for (const el of [...Array.from(root.children) as HTMLElement[], ...spacers]) {
      if (el.style.display === 'contents') continue;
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
