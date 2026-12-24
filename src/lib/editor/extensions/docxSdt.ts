// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, Mark } from '@tiptap/core';
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model';
import { Plugin, type Selection } from '@tiptap/pm/state';
import { PASTED, formatSdt, mapSdt, normalizeSdt, parseSdt, sdtSigns, signWas } from '../../utils/docxSdt';

// The DOCX content controls around blocks, rows, cells (an attribute) and runs (a mark), drawn
// by nobody and carried for its export (utils/docxSdt.ts). Enter keeps the new paragraph inside.

const DATA = 'data-docx-sdt';
const attribute = {
  docxSdt: {
    default: null,
    parseHTML: (el: HTMLElement) => normalizeSdt(el.getAttribute(DATA)),
    renderHTML: (attrs: Record<string, unknown>) => (attrs.docxSdt ? { [DATA]: String(attrs.docxSdt) } : {}),
  },
};

type Json = Parameters<typeof mapSdt>[0];
const holds = (node: PMNode): boolean => {
  let found = false;
  const check = (n: PMNode) => { found ||= !!n.attrs.docxSdt || n.marks.some((m) => m.type.name === 'docxSdt'); return !found; };
  check(node);
  if (!found) node.descendants(check);
  return found;
};
function mapSlice(slice: Slice, map: (v: string) => string | null): Slice {
  const nodes: PMNode[] = [];
  slice.content.forEach((n) => nodes.push(holds(n) ? n.type.schema.nodeFromJSON(mapSdt(n.toJSON() as Json, map)) : n));
  return new Slice(Fragment.from(nodes), slice.openStart, slice.openEnd);
}
const sliceHolds = (slice: Slice): boolean => { let has = false; slice.content.forEach((n) => { has ||= holds(n); }); return has; };

/** What each control value of one paste becomes: a control of its own, told apart by a new key. */
export function pastedSdt(): (v: string) => string | null {
  const fresh = new Map<string, string>();
  const keyFor = (k: string) => fresh.get(k) ?? fresh.set(k, Math.random().toString(36).slice(2, 12)).get(k)!;
  return (v) => formatSdt(parseSdt(v).map((e) => ({ ...e, k: keyFor(e.k), was: PASTED + signWas(e) })));
}

// Into an empty paragraph the first copied one goes whole, or its text alone would, without the control.
function wholeStart(slice: Slice, { empty, $from }: Selection): Slice {
  const first = slice.content.firstChild;
  if (slice.openStart !== 1 || !first?.attrs.docxSdt || !empty || !$from.parent.isTextblock || $from.parent.content.size || $from.parent.attrs.docxSdt) return slice;
  return new Slice(slice.content, 0, slice.content.childCount > 1 ? slice.openEnd : 0);
}

export const DocxSdt = Extension.create({
  name: 'docxSdtBlocks',
  addGlobalAttributes() {
    return [{ types: ['paragraph', 'heading', 'note', 'table', 'tableRow', 'tableCell', 'tableHeader', 'tableOfContents'], attributes: attribute }];
  },
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        // A part of a control's content is copied without the control.
        transformCopied(slice, view) {
          if (!sliceHolds(slice)) return slice;
          const whole = sdtSigns(view.state.doc.toJSON() as Json), part = sdtSigns({ type: 'doc', content: slice.content.toJSON() as Json[] });
          return mapSlice(slice, (v) => formatSdt(parseSdt(v).filter((e) => whole.get(e.k) === part.get(e.k))));
        },
        // What is pasted or dropped is a control of its own.
        transformPasted(pasted, view) {
          const slice = wholeStart(pasted, view.state.selection);
          if (!sliceHolds(slice)) return slice;
          return mapSlice(slice, pastedSdt());
        },
      },
    })];
  },
});

export const DocxSdtMark = Mark.create({
  name: 'docxSdt',
  addAttributes() { return attribute; },
  parseHTML() { return [{ tag: `span[${DATA}]`, getAttrs: (el) => (normalizeSdt((el as HTMLElement).getAttribute(DATA)) ? null : false) }]; },
  renderHTML({ HTMLAttributes }) { return ['span', HTMLAttributes, 0]; },
});
