// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { EditorView } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import { HF_ZONE_KEYS, type HfZoneKey } from '../../storage/headerFooter';
import { cmToPx } from '../../storage/pageMargins';
import { wrapGap } from './image';

// The places a page's body text keeps clear of the frames anchored in its header or footer
// (docs/architecture/pagination.md): measured from the zones, laid out by pageBreaks.ts.

/** A side narrower than this (1 inch) takes no text, as beside a frame of the body. */
const MIN_SIDE = 96;

/** One frame's hole in px, `top`/`bottom` from the page's top edge. `side` is where the text
 *  goes, `from` the text column's edge `at` counts from its left. */
export interface ZoneHole { side: 'left' | 'right' | 'none'; at: number; top: number; bottom: number; sheet: boolean }
/** A section's holes per zone, in HF_ZONE_KEYS order, and which variants its pages show. */
export interface SectionHoles { first: boolean; even: boolean; zones: ZoneHole[][] }

const r2 = (v: number) => Math.round(v * 100) / 100;
const SIDES = ['left', 'right', 'none'] as const;

/** The frames of a zone's measured copy as holes; `box` its text column, `zoneTop` that column's
 *  top on the page, `pageTop` where one placed from the page counts from in it, `bodyTop` the body's. */
export function holesOf(view: EditorView, box: HTMLElement, zoneTop: number, pageTop: number, bodyTop: number): ZoneHole[] {
  const b = box.getBoundingClientRect(), width = box.clientWidth, scale = b.width / (box.offsetWidth || 1) || 1;
  const found: (ZoneHole & { l: number; r: number })[] = [];
  const add = (el: HTMLElement, wrap: unknown, both: boolean, gap: { top: number; right: number; bottom: number; left: number }, from: number, sheet: boolean) => {
    const e = el.getBoundingClientRect();
    if (!e.height || !e.width) return;
    const l = (e.left - b.left) / scale - gap.left, r = (e.right - b.left) / scale + gap.right;
    const top = (e.top - b.top) / scale + from - gap.top, bottom = (e.bottom - b.top) / scale + from + gap.bottom;
    if (wrap !== 'topBottom' && (r <= 0 || l >= width)) return;
    const [before, after] = [l, width - r];
    // The wider side where the text may take both: no float has text on either side.
    const right = both ? after >= before : wrap === 'left';
    const side = wrap === 'topBottom' || (right ? after : before) < MIN_SIDE ? 'none' : right ? 'right' : 'left';
    const at = side === 'right' ? r : l, last = found.at(-1);
    if (last && last.side === side && Math.abs(last.l - l) < 1 && Math.abs(last.r - r) < 1 && top <= last.bottom + 1 && bottom >= last.top - 1) {
      last.top = Math.min(last.top, top);
      last.bottom = Math.max(last.bottom, bottom);
    } else found.push({ side, at, top, bottom, sheet, l, r });
  };
  view.state.doc.descendants((node: PmNode, pos) => {
    const el = () => view.nodeDOM(pos) as HTMLElement | null;
    if (/^(textBox|image|frameGroup)$/.test(node.type.name)) {
      const { wrap, wrapSide } = node.attrs, dom = el();
      if (dom instanceof HTMLElement && (wrap === 'left' || wrap === 'right' || wrap === 'topBottom')) {
        const g = wrapGap(node.attrs.wrapDist);
        const page = dom.dataset.fromBody != null ? pageTop + bodyTop : dom.dataset.pageY != null ? pageTop : zoneTop;
        add(dom, wrap, wrapSide === 'both', { top: cmToPx(g.top), right: cmToPx(g.right), bottom: cmToPx(g.bottom), left: cmToPx(g.left) }, page, dom.dataset.sheetX != null);
      }
      return false;
    }
    const f = node.attrs.framePr as Record<string, string> | null | undefined;
    if (node.isTextblock && f && !f.dropCap && f.yAlign !== 'inline') {
      const dom = el(), wrap = f.wrap ?? 'auto';
      const tw = (v: string | undefined) => (Number(v) || 0) / 15;
      if (dom instanceof HTMLElement) {
        add(dom, wrap === 'none' || wrap === 'notBeside' ? 'topBottom' : 'left', true,
          { top: tw(f.vSpace), right: tw(f.hSpace), bottom: tw(f.vSpace), left: tw(f.hSpace) },
          f.vAnchor === 'page' || f.vAnchor === 'margin' ? pageTop : zoneTop, f.hAnchor === 'page');
      }
    }
    return true;
  });
  return found.map(({ side, at, top, bottom, sheet }) => ({ side, at: r2(at), top: r2(top), bottom: r2(bottom), sheet }));
}

/** As the custom property the pass reads: '' where no zone has any. No `;`, which ends its value, nor `+`, which WebKit sets apart. */
export function writeZoneHoles(sections: SectionHoles[]): string {
  if (!sections.some((s) => s.zones.some((z) => z.length))) return '';
  return sections.map((s) => [`${s.first ? 'f' : ''}${s.even ? 'e' : ''}`, ...s.zones.map((z) => z
    .map((h) => [SIDES.indexOf(h.side), h.at, h.top, h.bottom, h.sheet ? 1 : 0].join(':')).join('|'))].join('/')).join(',');
}

export function readZoneHoles(raw: string): SectionHoles[] | null {
  if (!raw.trim()) return null;
  return raw.trim().split(',').map((s) => {
    const [flags, ...zones] = s.split('/');
    return {
      first: flags.includes('f'), even: flags.includes('e'),
      zones: zones.map((z) => (z ? z.split('|').map((h) => {
        const [side, at, top, bottom, sheet] = h.split(':').map(Number);
        return { side: SIDES[side], at, top, bottom, sheet: sheet === 1 };
      }) : [])),
    };
  });
}

/** The holes of a page of section `s`: its header's and its footer's. */
export function holesFor(s: SectionHoles | undefined, first: boolean, even: boolean): ZoneHole[] {
  if (!s) return [];
  const variant = s.first && first ? 'First' : s.even && even ? 'Even' : '';
  return (['header', 'footer'] as const).flatMap((z) => s.zones[HF_ZONE_KEYS.indexOf(`${z}${variant}` as HfZoneKey)] ?? []);
}

/** One hole as the pass sets it: floats at a place in the text, `gap` below that place, in px;
 *  `print`, one a page begins below, drawn only on the vector PDF's print page,
 *  `printWidth`, its width there, counted from the page's own margin. */
export interface HoleFloat { print?: boolean; printWidth?: number; docPos: number; side: 'left' | 'right' | 'none'; width: number; gap: number; height: number }
export const holeKey = (f: HoleFloat): string => `hole|${f.print ? 'p' : ''}${f.side}|${r2(f.width)}|${r2(f.printWidth ?? f.width)}|${r2(f.gap)}|${r2(f.height)}`;

export function holeElement(f: HoleFloat): HTMLElement {
  // A block of no height between blocks, plain floats inside one: a span is valid in both.
  const el = document.createElement('span');
  el.dataset.pageHole = f.side === 'none' ? '' : String(r2(f.printWidth ?? f.width));
  el.setAttribute('contenteditable', 'false');
  const side = f.side === 'left' ? 'right' : 'left';
  const add = (width: string, height: number) => {
    const d = el.appendChild(document.createElement('span'));
    d.style.cssText = `float:${side};clear:${side};width:${width};height:${r2(height)}px;break-inside:avoid${f.print ? ';display:none' : ''}`;
  };
  // A float of no width takes no room from the lines above the hole, a margin would.
  if (f.gap > 0.5) add('0', f.gap);
  add(f.side === 'none' ? '100%' : `${r2(f.width)}px`, f.height);
  return el;
}
