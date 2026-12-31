// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';

// Which block opens a section, for every reader: the cursor's section, the page setup,
// the pagination pass and the exports. A top-level block opens one when it carries
// `sectionBreak` itself or its first block does, through columns and lists only.

const WRAPPERS = new Set(['columns', 'bulletList', 'orderedList', 'listItem']);

/** What the ODT export names the <text:section> of a section that begins on the page
 *  before it (its number follows): the import opens one there whatever its margins. */
export const FLOW_SECTION_NAME = 'Continuous';

/** A document node as JSON, the exports' form. */
export type JsonBlock = { type?: string; attrs?: Record<string, any> | null; content?: JsonBlock[] };

/** The path of child indexes from a top-level JSON block down to the block that opens a
 *  section with it ([] = the block itself), or null where it opens none. */
export function openerPathJson(node: JsonBlock | undefined): number[] | null {
  const path: number[] = [];
  for (let n = node; n; n = n.content?.[0]) {
    if (n.attrs?.sectionBreak === true) return path;
    if (!n.type || !WRAPPERS.has(n.type)) return null;
    path.push(0);
  }
  return null;
}

/** Whether a top-level JSON block opens a section. */
export const opensSectionJson = (node: JsonBlock | undefined): boolean => openerPathJson(node) !== null;

/** What an export takes beside the text, with no more sets than the text has sections: one
 *  past them (a document stored with it) is on no page. */
export function setsInUse<T extends { sections?: unknown[] }>(hf: T | undefined, doc: JsonBlock): T | undefined {
  const count = (doc.content ?? []).filter(opensSectionJson).length + 1;
  return hf?.sections && hf.sections.length > count ? { ...hf, sections: hf.sections.slice(0, count) } : hf;
}

/** A top-level JSON block with `change` applied to the first block inside it that can
 *  carry a section marker (itself, or the first block of its columns or list). */
export function mapFirstBlockJson<T extends JsonBlock>(node: T, change: (block: T) => T): T {
  if (!node.type || !WRAPPERS.has(node.type) || !node.content?.length) return change(node);
  return { ...node, content: [mapFirstBlockJson(node.content[0] as T, change), ...node.content.slice(1)] };
}

/** The first block inside a top-level JSON block that can carry a section marker. */
export function firstBlockJson<T extends JsonBlock>(node: T | undefined): T | undefined {
  let n = node;
  while (n?.type && WRAPPERS.has(n.type) && n.content?.length) n = n.content[0] as T;
  return n;
}

/** The block that opens a section with top-level block `node` at `pos`: its position and
 *  node, or null where the block opens none. */
export function sectionOpenerIn(node: PMNode, pos: number): { pos: number; node: PMNode } | null {
  for (let n: PMNode | null = node, at = pos; n; at += 1, n = n.firstChild) {
    if (n.attrs?.sectionBreak === true) return { pos: at, node: n };
    if (!WRAPPERS.has(n.type.name)) return null;
  }
  return null;
}

/** The block a section opening with top-level block `node` at `pos` has its marker on:
 *  itself or the first one in its columns or list; null where that can carry none. */
export function sectionSpot(node: PMNode, pos: number): { pos: number; node: PMNode } | null {
  let n: PMNode | null = node, at = pos;
  for (; n && WRAPPERS.has(n.type.name); at += 1) n = n.firstChild;
  return n && 'sectionBreak' in n.attrs ? { pos: at, node: n } : null;
}

/** Whether a top-level block opens a section. */
export const opensSection = (node: PMNode): boolean => sectionOpenerIn(node, 0) !== null;

/** Whether the block at `pos` stands where a section can open: at the top level, or first
 *  in every columns block and list around it. A marker anywhere else opens nothing. */
export function canOpenSection(doc: PMNode, pos: number): boolean {
  const $pos = doc.resolve(pos);
  for (let d = $pos.depth; d > 0; d--) {
    if (!WRAPPERS.has($pos.node(d).type.name) || $pos.index(d) !== 0) return false;
  }
  return true;
}

/** The sections' openers in document order (index 0 = section 1's). */
export function sectionOpeners(doc: PMNode): { pos: number; node: PMNode; top: number }[] {
  const out: { pos: number; node: PMNode; top: number }[] = [];
  doc.forEach((node, pos) => {
    const o = sectionOpenerIn(node, pos);
    if (o) out.push({ ...o, top: pos });
  });
  return out;
}

/** The sections (1 = the first one past the document's own) whose opener an edit took
 *  away: deleted, or joined into or moved behind another block, where it opens nothing.
 *  Not a document replaced whole, and not an opener wrapped into a list it begins. */
export function removedSections(tr: Transaction): number[] {
  if (!tr.docChanged) return [];
  const before = tr.before;
  const whole = tr.steps.some((st) => {
    const r = st as unknown as { from?: number; to?: number };
    return r.from === 0 && r.to === before.content.size;
  });
  if (whole) return [];
  const after = new Set(sectionOpeners(tr.doc).map((o) => o.pos));
  const gone: number[] = [];
  sectionOpeners(before).forEach((o, i) => {
    if (!after.has(tr.mapping.map(o.pos, 1))) gone.push(i + 1);
  });
  return gone.length && sectionOpeners(before).length - after.size === gone.length ? gone : [];
}

/** The section a document position is in: 0 is the document's own first section. */
export function sectionAtPos(doc: PMNode, at: number): number {
  let n = 0;
  doc.forEach((node, pos) => { if (pos < at && opensSection(node)) n++; });
  return n;
}

/** The element that opens a section with rendered top-level block `el`, or null. */
export function sectionOpenerEl(el: Element): HTMLElement | null {
  const first = (e: Element) => Array.from(e.children).find((c) => !c.matches('[data-page-break-spacer], [data-page-hole]')) ?? null;
  for (let n: Element | null = el; n; n = first(n)) {
    if (n instanceof HTMLElement && n.dataset.sectionBreak === 'true') return n;
    if (!/^(UL|OL|LI)$/.test(n.tagName) && !n.classList.contains('columns-node')) return null;
  }
  return null;
}
