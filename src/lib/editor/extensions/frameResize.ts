// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A handle's drag on a frame out of the line: the edge opposite the handle stays where it is
// (docs/architecture/frame-groups.md, Resizing by a handle).
import type { EditorView } from '@tiptap/pm/view';
import { alignOf, keepAligned, shareAbove, shareOf, xNote } from '../../utils/frameAlign';
import { drawnZoom, frameFit } from '../../utils/zoom';
import { closeGroup } from '../undo';
import { landHeld, outlineOf, roomAbove } from './frameDrop';
import { atomAttrTr, frameOffsets, inZoneView, middleShift, type HANDLES } from './image';
import { isPageless } from './pageBreaks';

type Attrs = Record<string, unknown>;
// A shift of less (px) is rounding.
const EPS = 0.05;

// The share of a growth in width the frame's own place puts on its left: one aligned right or
// standing at its column's right edge grows to the left, a centred one both ways.
function shareLeft(type: string, a: Attrs): number {
  const word = alignOf('h', a);
  if (typeof a.wrapOffset === 'number') return word ? shareOf(word[1]) : 0;
  if (a.wrap === 'left' || a.wrap === 'right') return a.wrap === 'right' ? 1 : 0;
  const note = xNote(a)?.share;
  if (a.wrap === 'through' && note != null) return note;
  if (a.wrap === 'topBottom' && type !== 'textBox' && !a.wrapAlign) return 0.5;
  return type === 'textBox' || a.wrap === 'topBottom' ? shareOf(String(a.wrapAlign)) : 0;
}

function shareTop(a: Attrs): number {
  const word = typeof a.wrapOffsetY === 'number' ? alignOf('v', a) : null;
  return word ? shareOf(word[1]) : shareAbove(a) ?? 0;
}

// Another's edit can draw the frame anew while its handle is held: this one then is out of the
// document, and only the size set on it holds.
const sizeOf = (rotor: HTMLElement) => {
  const st = rotor.style;
  if (!rotor.isConnected) return { w: parseFloat(st.width) || 0, h: parseFloat(st.height || st.minHeight) || 0 };
  const cs = getComputedStyle(rotor);
  return { w: parseFloat(cs.width) || rotor.offsetWidth, h: parseFloat(cs.height) || rotor.offsetHeight };
};

/** Read at the press of handle `cfg` on the frame at `pos`. */
export function holdEdge(view: EditorView, pos: number, cfg: typeof HANDLES[number]) {
  const node = view.state.doc.nodeAt(pos)!, a = node.attrs, el = view.nodeDOM(pos) as HTMLElement;
  const at = frameOffsets(view, pos), rotor = outlineOf(el), s0 = sizeOf(rotor), deg = Number(a.rotation) || 0;
  const zoom = drawnZoom(view.dom), host = () => view.dom.getBoundingClientRect();
  const inFlow = !!at && !at.free && !inZoneView(view);
  const placeOnPage = () => { const r = rotor.getBoundingClientRect(), h = host(); return { left: (r.left - h.left) / zoom, top: (r.top - h.top) / zoom }; };
  const top0 = placeOnPage().top;
  const left = shareLeft(node.type.name, a), above = shareTop(a);
  // A picture sharing its band with another holds its end of it.
  const paired = node.type.name !== 'textBox' && a.wrap === 'topBottom' && !!a.wrapAlign;
  const r3 = (v: number) => Math.round(v * 1000) / 1000, cm = (px: number) => (px * 2.54) / 96;
  const th = (deg * Math.PI) / 180, turned = (w: number, h: number, a: number, b: number) => Math.abs(w * a) + Math.abs(h * b);
  let sunk: number | null = null;
  // How far others' edits have moved the text the frame hangs from since the press.
  const doc0 = view.state.doc, textTop = (el: Node | null) => {
    const block = (el instanceof HTMLElement ? el : null)?.parentElement?.closest('p, h1, h2, h3, h4, h5, h6');
    return block ? (block.getBoundingClientRect().top - host().top) / zoom : 0;
  };
  const text0 = textTop(el), drift = (el: Node | null) => (view.state.doc === doc0 ? 0 : textTop(el) - text0);

  const shift = () => {
    const { w, h } = sizeOf(rotor);
    // A height the text takes of itself goes below.
    return { w, h, ...middleShift(a, (cfg.x * (w - s0.w)) / 2, ((cfg.y || 1) * (h - s0.h)) / 2, s0, { w, h }, inFlow && a.wrap !== 'topBottom') };
  };

  return {
    /** The height the frame may take: in the text none reaches above its page's or cell's text. */
    maxHeight: (most: number): number => (inFlow && cfg.y < 0 && !deg ? Math.min(most, Math.max(s0.h, s0.h + roomAbove(view, pos) / frameFit(el))) : most),
    /** The offsets that go with the size the frame is drawn at; none on an axis it is centred on,
     *  or whose own growth leaves the edge alone. */
    offsets(): Attrs {
      if (!at) return {};
      const { w, h, x, y } = shift(), out: Attrs = {};
      const side = inFlow && a.wrap !== 'topBottom', bw = (w: number, h: number) => (side ? turned(w, h, Math.cos(th), Math.sin(th)) : w);
      if (left !== 0.5 && !paired && Math.abs(x + left * (bw(w, h) - bw(s0.w, s0.h))) > EPS && (typeof a.wrapOffset === 'number' || !isPageless(view))) {
        out.wrapOffset = r3(at.x + cm(x));
        if (a.wrapAlign) out.wrapAlign = null;
      }
      sunk = null;
      if (above !== 0.5 && Math.abs(y + above * (h - s0.h)) > EPS) {
        out.wrapOffsetY = r3(inFlow && !a.wrapFromPage && !a.wrapFromBody ? Math.max(0, at.y + cm(y)) : at.y + cm(y));
        if (inFlow) sunk = top0 + frameFit(el) * (y + ((h - s0.h) - (turned(h, w, Math.cos(th), Math.sin(th)) - turned(s0.h, s0.w, Math.cos(th), Math.sin(th)))) / 2);
      }
      return out;
    },
    /** Draws a frame its text keeps lower than its edge wants at that edge meanwhile. */
    pin(): void {
      el.style.translate = '';
      const by = sunk === null || !el.isConnected ? 0 : sunk + drift(el) - placeOnPage().top;
      if (Math.abs(by) > 0.5) el.style.translate = `0 ${by / frameFit(el)}px`;
    },
    release(): void { el.style.translate = ''; },
    /** Sets `attrs` on the frame, now at `pos`, and hangs it from the text its place lies in; one undo step. */
    set(attrs: Attrs, pos: number): void {
      const was = view.state.doc.nodeAt(pos)!.attrs, group = {}, by = drift(view.nodeDOM(pos));
      const tr = atomAttrTr(view.state, pos, { ...was, ...keepAligned(was, attrs) }).setMeta('composition', group);
      closeGroup(tr);
      view.dispatch(tr);
      if (sunk !== null) landHeld(view, pos, sunk + by, group, was);
    },
  };
}
