// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { hfIsEmpty, type HfDistances, type HfDoc, type HfSet } from '../storage/headerFooter';
import type { PageMargins } from '../storage/pageMargins';
import type { Look } from '../storage/sectionLook';
import { firstBlockJson, opensSectionJson, type JsonBlock } from '../utils/sectionOpener';

/** A section that goes on on the page before it: its side margins against that page's (cm),
 *  and the values that page cannot take from it. */
export type FlowSection = { left: number; right: number; top: number | null; bottom: number | null; distances: HfDistances | null };

type PageSetup = { margins: PageMargins; format: string; orientation: string; distances: HfDistances };

const zoneKey = (doc: HfDoc | undefined) => (hfIsEmpty(doc ?? null) ? '' : JSON.stringify(doc));
const cm = (v: number) => Math.round(v * 1000) / 1000;

// The zones a set shows past its first page, and its first page's where they hold something.
const restZones = (s: HfSet) => [s.header, s.footer, ...(s.differentOddEven ? [s.headerEven, s.footerEven] : [])].map(zoneKey).join('\n');
const firstZones = (s: HfSet) => (s.differentFirstPage ? [s.headerFirst, s.footerFirst].map(zoneKey).join('') : '');

/** Per section (0 = the document's own) how it flows on, or null where it begins a page:
 *  its first block breaks one, or its paper, zones, page numbers or page look are others
 *  than those of the page it stands on. */
export function flowSections(blocks: readonly JsonBlock[], sets: readonly HfSet[], looks: readonly Look[], doc: PageSetup): (FlowSection | null)[] {
  const out: (FlowSection | null)[] = [null];
  let page = 0;
  const paper = (s: HfSet) => `${s.format ?? doc.format}:${s.orientation ?? doc.orientation}:${s.pageNumberFormat ?? ''}`;
  const look = ({ border, marks, rtl }: Look) => JSON.stringify([border, marks, rtl]);
  for (const node of blocks) {
    if (!opensSectionJson(node)) continue;
    const i = out.length;
    const set = sets[i], on = sets[page];
    // One with no page setup of its own keeps the last one's; mid-page it has not the first page's margins.
    if (!set || !on) {
      const beside = sets.at(-1)?.marginsFirst && firstBlockJson(node)?.attrs?.breakBefore !== 'page';
      out.push(out[i - 1] ?? (beside ? { left: 0, right: 0, top: null, bottom: null, distances: null } : null));
      continue;
    }
    const m = set.margins ?? doc.margins, base = on.margins ?? doc.margins;
    const flows = firstBlockJson(node)?.attrs?.breakBefore !== 'page' && !set.startsOn && set.pageNumberStart == null
      && !set.marginsFirst && !set.framesFirst && paper(set) === paper(on) && look(looks[i]) === look(looks[page])
      && !!m.mirrored === !!base.mirrored && JSON.stringify(set.frames ?? null) === JSON.stringify(on.frames ?? null)
      && restZones(set) === restZones(on) && ['', firstZones(on)].includes(firstZones(set));
    if (!flows) { page = i; out.push(null); continue; }
    const dist = set.distances ?? doc.distances, onDist = on.distances ?? doc.distances;
    const other = (a: number, b: number) => (Math.abs(a - b) < 0.005 ? null : cm(a));
    out.push({
      left: cm(m.left - base.left), right: cm(m.right - base.right), top: other(m.top, base.top), bottom: other(m.bottom, base.bottom),
      distances: other(dist.header, onDist.header) != null || other(dist.footer, onDist.footer) != null ? dist : null,
    });
  }
  return out;
}
