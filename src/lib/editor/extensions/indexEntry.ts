// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Node, mergeAttributes } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';

// One entry of the alphabetical index: an inline atom marking the place a term is
// discussed. It carries the term itself, so the marked text and the word the index
// lists can differ — which is the point of marking rather than searching.
//
// LibreOffice writes a point <text:alphabetical-index-mark text:string-value="…">,
// Word an XE field. Both are places, not ranges, so this is an atom and not a mark.

/** Opens `IndexEntryDialog` for a new entry at the selection. */
export const OPEN_INDEX_ENTRY_EVENT = 'odf-index-entry';

/** The namespace of what ODF has no attribute for (a mark's cross-reference). */
export const EDENTEXT_NS = 'urn:edenoffice:names:edentext:1.0';

/** `switches`: what a DOCX entry's field says besides (its type `\\f`, a page range `\\r`, a
 *  bold number `\\b`), kept for the file. */
export type IndexEntryAttrs = { term: string; key1: string; key2: string; seeAlso: string; switches?: string };
export type IndexEntry = IndexEntryAttrs & { pos: number };

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    indexEntry: {
      /** Mark the cursor's position as an entry for `term` (under `key1`, `key2` if given). */
      insertIndexEntry: (term: string, key1?: string, key2?: string, seeAlso?: string) => ReturnType;
      /** Put an entry after every whole-word occurrence of `text` that has none for this term yet. */
      markAllIndexEntries: (text: string, attrs: Partial<IndexEntryAttrs>) => ReturnType;
      /** Rewrite (or, with null, delete) the entry at `pos`. */
      updateIndexEntry: (pos: number, attrs: Partial<IndexEntryAttrs> | null) => ReturnType;
    };
  }
}

/** An entry's attrs trimmed; a second key without a first moves up, as both formats fill the levels from the top. */
export function cleanIndexEntry(a: Partial<IndexEntryAttrs>): IndexEntryAttrs {
  const key1 = String(a.key1 ?? '').trim();
  const key2 = String(a.key2 ?? '').trim();
  const switches = String(a.switches ?? '').trim();
  return { term: String(a.term ?? '').trim(), key1: key1 || key2, key2: key1 ? key2 : '', seeAlso: String(a.seeAlso ?? '').trim(), ...(switches ? { switches } : {}) };
}

const sameEntry = (node: PMNode | null | undefined, a: IndexEntryAttrs) => node?.type.name === 'indexEntry'
  && node.attrs.term === a.term && (node.attrs.key1 ?? '') === a.key1 && (node.attrs.key2 ?? '') === a.key2;

// A letter, digit or connector: what a whole-word match may not touch on either side.
const WORD_CHAR = /[\p{L}\p{N}\p{M}_]/u;

/** Where every whole-word occurrence of `text` ends, in the body's textblocks. */
export function occurrenceEnds(doc: PMNode, text: string): number[] {
  const needle = text.trim();
  if (!needle) return [];
  const out: number[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let str = '';
    const at: number[] = [];
    node.forEach((child, offset) => {
      if (child.isText) for (let i = 0; i < child.text!.length; i++) { str += child.text![i]; at.push(pos + 1 + offset + i); }
      else { str += '￼'; at.push(pos + 1 + offset); }
    });
    for (let i = str.indexOf(needle); i >= 0; i = str.indexOf(needle, i + needle.length)) {
      const end = i + needle.length;
      if ((i > 0 && WORD_CHAR.test(str[i - 1])) || (end < str.length && WORD_CHAR.test(str[end]))) continue;
      out.push(at[end - 1] + 1);
    }
    return false;
  });
  return out;
}

export const IndexEntry = Node.create({
  name: 'indexEntry',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      term: {
        default: '',
        parseHTML: el => (el as HTMLElement).getAttribute('data-index-term') ?? '',
        renderHTML: attrs => ({ 'data-index-term': String(attrs.term ?? '') }),
      },
      // The heading this entry files under, where it differs from the term itself
      // (LibreOffice's 1st key, Word's `XE "key:term"`), and the 2nd key between them.
      key1: {
        default: '',
        parseHTML: el => (el as HTMLElement).getAttribute('data-index-key') ?? '',
        renderHTML: attrs => (attrs.key1 ? { 'data-index-key': String(attrs.key1) } : {}),
      },
      key2: {
        default: '',
        parseHTML: el => (el as HTMLElement).getAttribute('data-index-key2') ?? '',
        renderHTML: attrs => (attrs.key2 ? { 'data-index-key2': String(attrs.key2) } : {}),
      },
      // Text printed in place of this place's page number ("See also Fruit", Word's XE \t).
      seeAlso: {
        default: '',
        parseHTML: el => (el as HTMLElement).getAttribute('data-index-see') ?? '',
        renderHTML: attrs => (attrs.seeAlso ? { 'data-index-see': String(attrs.seeAlso) } : {}),
      },
      switches: {
        default: null as string | null,
        parseHTML: el => (el as HTMLElement).getAttribute('data-index-switches'),
        renderHTML: attrs => (attrs.switches ? { 'data-index-switches': String(attrs.switches) } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-index-term]' }];
  },

  renderHTML({ HTMLAttributes, node }) {
    // Title, not text: the marker is a field, and its term belongs in the tooltip.
    const path = [node.attrs.key1, node.attrs.key2, node.attrs.term].filter(Boolean).join(' › ');
    return ['span', mergeAttributes(HTMLAttributes, {
      class: 'pm-index-entry',
      title: node.attrs.seeAlso ? `${path} (${node.attrs.seeAlso})` : path,
    })];
  },

  addCommands() {
    return {
      insertIndexEntry: (term, key1 = '', key2 = '', seeAlso = '') => ({ commands }) => {
        const attrs = cleanIndexEntry({ term, key1, key2, seeAlso });
        if (!attrs.term) return false;
        return commands.insertContent({ type: this.name, attrs });
      },
      markAllIndexEntries: (text, raw) => ({ tr, dispatch }) => {
        const attrs = cleanIndexEntry(raw);
        if (!attrs.term) return false;
        const ends = occurrenceEnds(tr.doc, text).filter((p) => !sameEntry(tr.doc.resolve(p).nodeAfter, attrs));
        if (!ends.length) return false;
        if (dispatch) for (const p of ends.reverse()) tr.insert(p, this.type.create(attrs));
        return true;
      },
      updateIndexEntry: (pos, raw) => ({ tr, dispatch }) => {
        const old = tr.doc.nodeAt(pos);
        if (old?.type !== this.type) return false;
        const attrs = raw && cleanIndexEntry({ switches: old.attrs.switches, ...raw });
        if (attrs && !attrs.term) return false;
        if (dispatch) {
          if (attrs) tr.setNodeMarkup(pos, undefined, attrs);
          else tr.delete(pos, pos + 1);
        }
        return true;
      },
    };
  },
});

// The type of an entry, and of an index, that names none.
const DEFAULT_TYPE = 'I';
const typeOf = (switches: unknown): string => (/\\f\s*"?\s*([^\s"\\]+)/i.exec(String(switches ?? ''))?.[1] ?? DEFAULT_TYPE).toUpperCase();

/** What an index lists of the entries: those of its type (`\\f`), of a bookmark (`\\b`), of a
 *  range of first letters (`\\p a-m`, `!` standing for what comes before the letters). */
export function indexEntryFilter(switches: unknown): (entry: IndexEntryAttrs, parent: PMNode | null) => boolean {
  const type = typeOf(switches), of = (name: string) => new RegExp(`\\\\${name} "([^"]*)"`).exec(String(switches ?? ''))?.[1];
  const part = of('b'), [, from, to] = /^(.)\s*-+\s*(.)$/u.exec(of('p') ?? '') ?? [];
  const order = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });
  return (entry, parent) => {
    if (typeOf(entry.switches) !== type) return false;
    if (part && !parent?.children.some((n) => n.marks.some((m) => m.type.name === 'bookmark' && m.attrs.name === part))) return false;
    if (!from) return true;
    const first = [...(entry.key1 || entry.key2 || entry.term)][0], letter = /\p{L}/u.test(first);
    return letter ? (from === '!' || order(first, from) >= 0) && order(first, to) <= 0 : from === '!';
  };
}

/** The index entries in document order, `switches` those of the index listing them. */
export function indexEntries(doc: PMNode, switches?: string | null): IndexEntry[] {
  const out: IndexEntry[] = [], listed = switches === undefined ? null : indexEntryFilter(switches);
  doc.descendants((node, pos, parent) => {
    if (node.type.name !== 'indexEntry') return true;
    const a = cleanIndexEntry(node.attrs as Partial<IndexEntryAttrs>);
    if (a.term && (!listed || listed(a, parent))) out.push({ pos, ...a });
    return false;
  });
  return out;
}

export type IndexRow = { text: string; level: number; pages: number[]; see?: string; first: number };
type IndexMark = { term: string; key1?: string; key2?: string; seeAlso?: string; page: number };

/**
 * The index rows: a tree of keys and terms, each node one row — its pages merged and
 * de-duplicated, its cross-references after them. Siblings sort the way both word
 * processors sort an alphabetical index, case-insensitively by locale, and a term met
 * in another case is the same row, shown as first marked. A key no entry marks itself
 * heads its subentries with no page. `first` is the index of the row's first mark.
 */
export function indexRows(entries: IndexMark[]): IndexRow[] {
  type Branch = { text: string; pages: Set<number>; see: string[]; first: number; kids: Map<string, Branch> };
  const root: Branch = { text: '', pages: new Set(), see: [], first: 0, kids: new Map() };
  entries.forEach((e, i) => {
    let at = root;
    for (const part of [e.key1, e.key2, e.term].filter((p): p is string => !!p)) {
      const id = part.toLocaleLowerCase();
      let next = at.kids.get(id);
      if (!next) at.kids.set(id, next = { text: part, pages: new Set(), see: [], first: i, kids: new Map() });
      at = next;
    }
    if (e.seeAlso) { if (!at.see.includes(e.seeAlso)) at.see.push(e.seeAlso); }
    else at.pages.add(e.page);
  });
  const out: IndexRow[] = [];
  const walk = (b: Branch, level: number) => {
    for (const k of [...b.kids.values()].sort((x, y) => x.text.localeCompare(y.text, undefined, { sensitivity: 'base' }))) {
      out.push({ text: k.text, level, pages: [...k.pages].sort((x, y) => x - y), ...(k.see.length ? { see: k.see.join('; ') } : {}), first: k.first });
      walk(k, level + 1);
    }
  };
  walk(root, 1);
  return out;
}

/** A page as an index row prints it: a number, or text for any other format ("iv", "A-2", "01"). */
export type PagePrint = number | string;

export const pagePrint = (v: unknown): PagePrint => {
  if (typeof v !== 'string') return Math.max(1, Number(v) || 1);
  const text = v.trim();
  return !text || /^(?!0\d)\d+$/.test(text) ? Math.max(1, Number(text) || 1) : text;
};

/** What a row prints after its leader: its pages, then its cross-references. */
export function indexPageText(e: { page: PagePrint; pages?: PagePrint[]; see?: string }): string {
  const pages = e.pages ? e.pages.join(', ') : String(e.page);
  return e.see ? (pages ? `${pages}; ${e.see}` : e.see) : pages;
}

// One page of a list: digits, roman numerals, a letter format's (a, bb) or in dashes (- 1 -), a range of two too.
const PAGE = '(?:\\d+|[-–] \\d+ [-–]|[ivxlcdm]+|[IVXLCDM]+|([a-zA-Z])\\1*)(?![\\p{L}\\p{N}])';
const PAGE_ITEM = new RegExp(`^\\s*(${PAGE}(?:\\s*[–-]\\s*${PAGE.replace('\\1', '\\3')})?)\\s*(?:[,;]|$)`, 'u');

/** A cached row's page column read back: the pages leading it, the rest its cross-reference. */
export function parseIndexPages(text: string): { nums: PagePrint[]; see: string } {
  const nums: PagePrint[] = [];
  let rest = text;
  for (let m = PAGE_ITEM.exec(rest); m; m = PAGE_ITEM.exec(rest)) {
    nums.push(pagePrint(m[1]));
    rest = rest.slice(m[0].length);
  }
  return { nums, see: rest.replace(/^[;.,\s]+/, '').trim() };
}
