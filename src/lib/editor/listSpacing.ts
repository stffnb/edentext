// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// "No space between paragraphs of the same style" in lists, on document JSON. The editor drops
// the space live between a list's paragraphs (paragraphStyle.ts); a file knows the paragraphs'
// styles instead, which these two settle: what a file says into the setting, and back.

import { DEFAULT_STYLE, headingStyleName, resolveStyle, type StyleSheet } from '../styles/styleSheet';

export type ListJson = { type: string; attrs?: Record<string, unknown>; content?: ListJson[] };
type Side = 'spaceBefore' | 'spaceAfter';
const SIDES: Side[] = ['spaceBefore', 'spaceAfter'];
type Entry = { node: ListJson; list: string | null };

/** What an importer notes on a list paragraph: the spacing the file states, whose place in the
 *  attrs the resolved one takes, that of its default style, and whether that style sets the rule. */
export const FILE_SPACING = Symbol('fileSpacing');
export type FileSpacing = { stated: Partial<Record<Side, unknown>>; usual: Record<Side, number>; base: boolean };

const isList = (n: ListJson) => n.type === 'bulletList' || n.type === 'orderedList';
const isText = (n: ListJson) => n.type === 'paragraph' || n.type === 'heading';
/** The style a paragraph renders with, as `blockStyleName` tells it of a node. */
export const jsonStyleName = (n: ListJson): string => (typeof n.attrs?.styleName === 'string' && n.attrs.styleName)
  || (n.type === 'heading' ? headingStyleName(Number(n.attrs?.level) || 1) : DEFAULT_STYLE);
const like = (a: Entry, b: Entry | undefined): b is Entry => !!b && !!a.list && !!b.list && jsonStyleName(a.node) === jsonStyleName(b.node);

// The paragraphs standing directly one after the other, lists read through; anything else
// between two of them starts a new run.
function runs(blocks: ListJson[]): Entry[][] {
  const out: Entry[][] = [[]];
  const walk = (nodes: ListJson[], list: string | null) => {
    for (const n of nodes) {
      if (isText(n)) out[out.length - 1].push({ node: n, list });
      else if (isList(n)) for (const item of n.content ?? []) walk(item.content ?? [], n.type);
      else out.push([]);
    }
  };
  walk(blocks, null);
  return out;
}

/** The live rule for imported lists: a paragraph keeps the file's spacing and the setting where
 *  that draws the same as the resolved spacing it holds, else the resolved spacing alone. */
export function settleListSpacing<T extends ListJson>(blocks: T[]): T[] {
  for (const run of runs(blocks)) {
    const noted = (e: Entry) => (e.node.attrs as { [FILE_SPACING]?: FileSpacing } | undefined)?.[FILE_SPACING];
    const near = (i: number, side: Side) => { const n = run[side === 'spaceBefore' ? i - 1 : i + 1]; return like(run[i], n) ? n : null; };
    const set = (e: Entry, key: string, value: unknown) => { if (value == null) delete e.node.attrs![key]; else e.node.attrs![key] = value; };
    const on = (e: Entry) => (e.node.attrs?.contextualSpacing as boolean | undefined) ?? noted(e)?.base ?? false;
    const tight = (e: Entry, side: Side) => Number(e.node.attrs![side] ?? noted(e)!.usual[side]) === 0;
    const own = run.map((e) => e.list ? noted(e) : undefined);
    run.forEach((e, i) => {
      if (!own[i] || !on(e)) return;
      const inner = SIDES.filter((s) => near(i, s));
      if (inner.every((s) => tight(e, s))) for (const s of inner) set(e, s, own[i]!.stated[s]);
      else set(e, 'contextualSpacing', own[i]!.base ? false : null);
    });
    // A list's end the file keeps out of the rule only for the text beside it (fileListSpacing).
    run.forEach((e, i) => {
      const inner = SIDES.filter((s) => near(i, s));
      if (!own[i] || on(e) || inner.length !== 1 || !tight(e, inner[0])) return;
      const n = near(i, inner[0]) as Entry;
      if (!on(n)) return;
      set(e, 'contextualSpacing', own[i]!.base ? null : true);
      set(e, inner[0], n.node.attrs?.[inner[0]]);
    });
    for (const { node } of run) {
      if (node.attrs) delete (node.attrs as { [FILE_SPACING]?: FileSpacing })[FILE_SPACING];
      if (node.attrs && !Object.keys(node.attrs).length) delete node.attrs;
    }
  }
  return blocks;
}

/** The lists as a file has to say it: `fileStyle` names the style a paragraph gets there. Two
 *  items of different ones state the dropped space as 0; an item beside body text of its own
 *  style leaves the rule, which would close that gap too. */
export function fileListSpacing<T extends ListJson>(doc: T, sheet: StyleSheet, fileStyle: (node: ListJson, list: string | null) => string): T {
  const styled = (n: ListJson) => resolveStyle(sheet, jsonStyleName(n)).para;
  const on = (n: ListJson) => (n.attrs?.contextualSpacing as boolean | null | undefined) ?? styled(n).contextualSpacing === true;
  const settled = (blocks: ListJson[]) => {
    const changed = new Map<ListJson, Record<string, unknown>>();
    if (!blocks.some(isList)) return changed;
    for (const run of runs(blocks)) run.forEach((e, i) => {
      if (!e.list || !on(e.node)) return;
      const attrs: Record<string, unknown> = {};
      let leaves = false;
      const inner: Side[] = [];
      for (const side of SIDES) {
        const n = run[side === 'spaceBefore' ? i - 1 : i + 1];
        const same = !!n && fileStyle(n.node, n.list) === fileStyle(e.node, e.list);
        if (like(e, n)) { inner.push(side); if (!same) attrs[side] = 0; }
        else if (same && Number(e.node.attrs?.[side] ?? styled(e.node)[side] ?? 0)) leaves = true;
      }
      if (leaves) { attrs.contextualSpacing = styled(e.node).contextualSpacing ? false : null; for (const s of inner) attrs[s] = 0; }
      if (Object.keys(attrs).length) changed.set(e.node, { ...e.node.attrs, ...attrs });
    });
    return changed;
  };
  const rebuilt = (node: ListJson, held: Map<ListJson, Record<string, unknown>>, inList: boolean): ListJson => {
    const attrs = held.get(node);
    if (!node.content) return attrs ? { ...node, attrs } : node;
    // A list's own paragraphs were settled with the run they stand in.
    const within = isList(node) || (inList && node.type === 'listItem');
    const next = within ? held : settled(node.content);
    const content = node.content.map((c) => rebuilt(c, next, within));
    const same = content.every((c, i) => c === node.content![i]);
    return same && !attrs ? node : { ...node, ...(attrs ? { attrs } : {}), ...(same ? {} : { content }) };
  };
  return rebuilt(doc, new Map(), false) as T;
}
