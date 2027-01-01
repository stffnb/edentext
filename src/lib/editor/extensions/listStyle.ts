// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, getNodeType, isNodeActive, type CommandProps, type RawCommands } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { ResolvedPos } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Fragment, Node as ProseMirrorNode } from '@tiptap/pm/model';
import { numAffixes, chainNumFormat, chainParts, childCycle, defaultOrderedType, defaultOrderedTypeAt, formatOrdinal, listStart, NO_NUMBER, numberingKey, orderedTypeDef, ownStart, ROOT_ORDERED_CYCLE, type OrderedCycle, type OrderedListType } from '../../utils/orderedListTypes';
import { bulletCharAttr, defaultBulletChar } from '../../utils/bulletListTypes';
import { everyCell } from '../selectedCells';
import { sinkListItem } from '@tiptap/pm/schema-list';
import { DOCX_LIST_LEVELS, effectiveListLevel } from '../../styles/listStyles';
import type { ListStyle as ListStyleDef } from '../../styles/listStyles';
import type { StyleSheet } from '../../styles/styleSheet';
import { CSS_STYLE } from '../../styles/outlineNumbering';
import { levelCentred, restartLevel } from '../../utils/docxLevel';
import { SHEET_CHANGED, touchesList } from './listMarker';
import { sameColumns } from '../../utils/columnWidths';

// A label text as a CSS string value.
export const cssString = (v: string): string => `"${v.replace(/[\\"]/g, '\\$&').replace(/\n/g, ' ')}"`;

const EMPTY_SHEET: StyleSheet = { paragraph: {}, character: {}, table: {}, list: {} };

// The walk resolving what every list renders: the node's own attrs over its named list
// style's level over the depth-cycle default. Ordered lists get `data-eff-list-style`
// (editor.css maps it to counters); what a style supplies beyond the attrs is decorated
// the same way the attrs would render, so editor.css needs no style-aware rules.
export function listStyleDecos(doc: ProseMirrorNode, sheet: StyleSheet): DecorationSet {
  return DecorationSet.create(doc, listStyleAttrs(doc, sheet).map(({ pos, node, attrs }) => Decoration.node(pos, pos + node.nodeSize, attrs)));
}

type NumberLevel = { counter: string; start: number; format: ReturnType<typeof chainNumFormat>; attrs: Record<string, string>; css: string[]; chained: boolean };

/** What `listStyleDecos` puts on each list it decorates, in document order (the static
 *  print page applies the same). */
export function listStyleAttrs(doc: ProseMirrorNode, sheet: StyleSheet): { pos: number; node: ProseMirrorNode; attrs: Record<string, string> }[] {
  const decos: { pos: number; node: ProseMirrorNode; attrs: Record<string, string>; css: string[] }[] = [];
  const { implicit } = listStarts(doc, sheet);
  // A chain's levels count on counters named by depth: the browser's own list-item counter
  // reaches from a list into the table or box after it, which `counters()` would print.
  const counterOf = (l: NumberLevel) => `counter(${l.counter}${l.format === '1' ? '' : `, ${CSS_STYLE[l.format]}`})`;
  const chain = (levels: NumberLevel[], shown: string | null) => {
    for (const level of levels) {
      if (level.chained) continue;
      level.chained = true;
      level.css.push(`--level-counter: ${level.counter}`, `--level-from: ${level.start - 1}`);
      level.attrs['data-level-counter'] = '';
    }
    if (!shown) return `--level-chain: ${levels.map(counterOf).join(' "." ')}`;
    return `--level-chain: ${chainParts(shown, (n) => levels.find((l) => l.counter === `edt-level-${n}`))
      .map((p) => (typeof p === 'string' ? cssString(p) : counterOf(p))).join(' ')}`;
  };
  const walk = (
    node: ProseMirrorNode, pos: number,
    cycle: OrderedCycle, multilevel: boolean, inList: boolean,
    style: ListStyleDef | null, depth: number, levels: NumberLevel[],
  ) => {
    let nextLevels: NumberLevel[] = [];
    let nextCycle = ROOT_ORDERED_CYCLE;
    let nextMultilevel = false;
    let nextInList = false;
    let nextStyle: ListStyleDef | null = null;
    let nextDepth = 0;
    const name = node.type.name;
    if (name === 'orderedList' || name === 'bulletList') {
      const listCycle = inList ? cycle : ROOT_ORDERED_CYCLE;
      const listMultilevel = inList && multilevel;
      // Only the outermost list's style counts (as in ODF); nested lists inherit it.
      nextStyle = inList ? style : sheet.list[node.attrs.listStyleName as string] ?? null;
      nextDepth = depth + 1;
      const eff = effectiveListLevel(node.attrs, name === 'orderedList', nextStyle, nextDepth);
      const attrs: Record<string, string> = {};
      const css: string[] = [];
      // eff.kind decides what the depth renders — a style's number level numbers a <ul>
      // (and a bullet level bullets an <ol>), as the same file would render in LibreOffice.
      if (eff.kind === 'number') {
        const own = eff.listStyleType;
        const type = own === 'multilevel' || (listMultilevel && !own) ? 'multilevel' : own ?? defaultOrderedTypeAt(listCycle);
        const top = eff.chainTop, format = chainNumFormat(eff.chainFormat);
        if (format !== '1') attrs['data-level-format'] = format;
        attrs['data-eff-list-style'] = top ?? type;
        const counted = name === 'orderedList' ? implicit.get(pos) : undefined;
        if (counted != null) {
          attrs.start = String(counted);
        } else if (eff.startAt != null && eff.startAt !== 1 && ownStart(node.attrs.start) == null) {
          // A <ul> ignores the start attribute, so its offset rides the counter itself.
          if (name === 'orderedList') attrs.start = String(eff.startAt);
          else css.push(`counter-reset: list-item ${eff.startAt - 1}`);
        }
        const start = counted ?? (name === 'orderedList' ? listStart(node.attrs.start, eff.startAt) : eff.startAt ?? 1);
        nextLevels = [...(inList ? levels : []), { counter: `edt-level-${nextDepth}`, start, format, attrs, css, chained: false }];
        if ((top ?? type) === 'multilevel') {
          css.push(chain(nextLevels, eff.numChain));
          if (eff.numChain) attrs['data-level-text'] = eff.numChain;
        }
        // A level showing no number leaves the chain through it unbroken; one naming the
        // levels it shows opens none.
        nextMultilevel = (type === 'multilevel' && (!eff.numChain || listMultilevel)) || (type === NO_NUMBER && listMultilevel);
        // A style level's label text, drawn as orderedList.ts draws a node's own.
        if (typeof node.attrs.numPrefix !== 'string' && typeof node.attrs.numSuffix !== 'string') {
          for (const [k, data, prop] of [['numPrefix', 'data-num-prefix', '--num-prefix'], ['numSuffix', 'data-num-suffix', '--num-suffix']] as const) {
            const v = eff[k];
            if (v != null) { attrs[data] = v; css.push(`${prop}: ${cssString(v)}`); }
            else if (eff.numPrefix != null || eff.numSuffix != null) css.push(`${prop}: initial`);
          }
        }
      } else {
        nextLevels = levels;
        if (!node.attrs.bulletChar && eff.bulletChar) {
          // data-bullet too: editor.css keys the var()-reading marker rule on it.
          attrs['data-bullet'] = eff.bulletChar;
          css.push(`--bullet: ${cssString(eff.bulletChar)}`);
        }
      }
      if (!node.attrs.markerAlign && eff.markerAlign) attrs['data-marker-align'] = eff.markerAlign;
      else if (!eff.markerAlign && levelCentred(eff.docx)) attrs['data-marker-align'] = 'center';
      if (typeof node.attrs.hanging !== 'number' && eff.hanging != null) css.push(`--list-hang: ${eff.hanging}cm`);
      if (!node.attrs.markerSuffix && eff.markerSuffix) attrs['data-marker-suffix'] = eff.markerSuffix;
      if (!node.attrs.docxLevel && eff.docx) attrs['data-docx-level'] = eff.docx;
      if (node.attrs.indent == null && eff.indent) css.push(`margin-inline-start: calc(var(--sec-inset-start, 0px) + ${eff.indent}cm)`);
      decos.push({ pos, node, attrs, css });
      nextCycle = childCycle(listCycle, eff.listStyleType as OrderedListType | null, eff.kind === 'number');
      nextInList = true;
    } else if (name === 'listItem') {
      if (node.attrs.joinPrev) decos.push({ pos, node, attrs: { 'data-item-rest': '' }, css: [] });
      nextCycle = cycle;
      nextMultilevel = multilevel;
      nextInList = inList;
      nextStyle = style;
      nextDepth = depth;
      nextLevels = levels;
    }
    let p = pos + 1;
    node.forEach((child) => {
      walk(child, p, nextCycle, nextMultilevel, nextInList, nextStyle, nextDepth, nextLevels);
      p += child.nodeSize;
    });
  };
  walk(doc, -1, ROOT_ORDERED_CYCLE, false, false, null, 0, []);
  // Joined last: a level learns from the lists inside it that it is part of a chain.
  for (const { attrs, css } of decos) if (css.length) attrs.style = css.join(';');
  return decos.filter(({ attrs }) => Object.keys(attrs).length > 0);
}

/**
 * The number a list item renders, one ordinal per level from the outermost list down —
 * the value a cross-reference to a numbered paragraph shows. On the page it comes from
 * CSS counters (`editor.css`), which no walk can read back, so the ancestor chain is
 * resolved here with the same rules `listStyleDecos` decorates with.
 *
 * null = not in a list, or a level that renders a bullet and so has no number.
 * `shown` is the marker's own number, with the parent chain where it shows one ("1.2.1").
 * `labels`: only where a level opens with text ("(2)", "(b)"), each as a reference prints it.
 */
export function listNumberAt(
  doc: ProseMirrorNode, pos: number, sheet: StyleSheet,
): { parts: string[]; shown: string; labels?: string[] } | null {
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  const chain: { list: ProseMirrorNode; index: number; pos: number }[] = [];
  let derived = false;
  for (let d = 1; d <= $pos.depth; d++) {
    const node = $pos.node(d);
    if (node.type.name !== 'orderedList' && node.type.name !== 'bulletList') continue;
    // Items without a label count nothing; one in the chain stands at the count before it.
    let index = isLabelless(node.child($pos.index(d))) ? -1 : 0;
    for (let i = 0; i < $pos.index(d); i++) if (!isLabelless(node.child(i))) index++;
    chain.push({ list: node, index, pos: $pos.before(d) });
    // Under an item without a label, or in a list that opens with one (listStarts).
    if (node.attrs.joinPrev || isLabelless(node.child(0)) || (d > 1 && $pos.index(d - 1) === 0 && isLabelless($pos.node(d - 1)))) derived = true;
  }
  if (!chain.length) return null;
  // Or on a level counting on over the level above (w:lvlRestart).
  const named = sheet.list[chain[0].list.attrs.listStyleName as string];
  derived ||= chain.some(({ list }, i) => String(list.attrs.docxLevel ?? named?.levels[i]?.docx ?? '').includes('w:lvlRestart'));
  // A whole-document walk, so only where a level's start is derived at all.
  const implicit = derived ? listStarts(doc, sheet).implicit : new Map<number, number>();
  // Only the outermost list's style counts, as in ODF and in the decoration walk.
  const style = sheet.list[chain[0].list.attrs.listStyleName as string] ?? null;
  let cycle = ROOT_ORDERED_CYCLE;
  let multilevel = false;
  const parts: string[] = [];
  const byLevel: string[] = [];
  const affixes: { prefix: string; suffix: string }[] = [];
  let numChain: string | null = null;
  for (let depth = 1; depth <= chain.length; depth++) {
    const { list, index, pos: listPos } = chain[depth - 1];
    const ordered = list.type.name === 'orderedList';
    const eff = effectiveListLevel(list.attrs, ordered, style, depth);
    if (eff.kind !== 'number') {
      // A bullet level numbers nothing; a deeper number level still counts on its own.
      if (depth === chain.length) return null;
      cycle = childCycle(cycle, null, false);
      multilevel = false;
      continue;
    }
    const own = eff.listStyleType;
    const type: OrderedListType = own === 'multilevel' || (multilevel && !own) ? 'multilevel' : own ?? defaultOrderedTypeAt(cycle);
    const start = implicit.get(listPos) ?? listStart(list.attrs.start, eff.startAt);
    // The top's own format shows on itself only; a chain's labels take each level's chainFormat.
    const top = depth === chain.length ? eff.chainTop : null;
    const chained = formatOrdinal(start + index, chainNumFormat(eff.chainFormat));
    if ((top ?? type) === NO_NUMBER) {
      // It counts for a chain below, but shows no number itself.
      if (depth === chain.length) return null;
      multilevel ||= !!style?.multilevel && !list.attrs.listStyleType;
      byLevel[depth] = chained;
      if (multilevel) { parts.push(byLevel[depth]); affixes.push({ prefix: '', suffix: '' }); }
      cycle = childCycle(cycle, own as OrderedListType | null, true);
      continue;
    }
    parts.push(!top && type === 'multilevel' ? chained : formatOrdinal(start + index, orderedTypeDef(top ?? type).numFormat));
    affixes.push(numAffixes(eff, orderedTypeDef(top ?? type)));
    byLevel[depth] = chained;
    cycle = childCycle(cycle, own as OrderedListType | null, true);
    numChain = eff.numChain;
    multilevel = type === 'multilevel' && (!numChain || multilevel);
  }
  if (!parts.length) return null;
  const shown = numChain ? chainParts(numChain, (n) => byLevel[n]).join('') : multilevel ? parts.join('.') : parts[parts.length - 1];
  const own = affixes[affixes.length - 1];
  if (numChain || multilevel) return { parts, shown, ...(own.prefix ? { labels: [(own.prefix + shown + own.suffix).trim()] } : {}) };
  if (!affixes.some((a) => a.prefix.trim())) return { parts, shown };
  // As LibreOffice prints them: a label without a prefix drops its suffix at the end and
  // before one that has a prefix, "(2)(b)" and "2(b)" but "(1)a".
  const labels = parts.map((part, i) => {
    const { prefix, suffix } = affixes[i], next = affixes[i + 1];
    return prefix.trimStart() + part + (prefix.trim() || (next && !next.prefix.trim()) ? suffix : '');
  });
  return { parts, shown, labels };
}

const listStyleKey = new PluginKey<DecorationSet>('listStyleEff');

export const isListNode = (n: ProseMirrorNode) => n.type.name === 'bulletList' || n.type.name === 'orderedList';

/**
 * Cut the lists around the item at `itemDepth` behind the text the caret is in, up to the
 * outermost list, and return the position between the two outer parts (null where no
 * table may stand) — where a table goes, as neither format keeps one in a list item. The second part counts on: its
 * outer list by `continueNumbering`, a deeper level through the item without a label
 * it now opens with (listStarts). With `keepEmpty` an empty item goes to the second part.
 */
export function splitListAt(tr: Transaction, $from: ResolvedPos, itemDepth: number, keepEmpty = false): number | null {
  const cut = listCut($from, itemDepth, keepEmpty);
  if (!cut) return null;
  const { pos, depth, top } = cut;
  if (depth < top) return pos;
  const typesAfter = [];
  for (let d = top; d <= depth; d++) {
    const node = $from.node(d);
    const attrs: Record<string, unknown> = { ...node.attrs };
    if (node.type.name === 'orderedList') {
      delete attrs.start;
      attrs.continueNumbering = d === top;
    }
    typesAfter.push({ type: node.type, attrs });
  }
  tr.split(pos, depth - top + 1, typesAfter);
  return pos + depth - top + 1;
}

/** Where `splitListAt` cuts, before it does (the drop cursor shows it there): the
 *  position behind the item's text, the deepest level left to split and the outermost list. */
export function listCut($from: ResolvedPos, itemDepth: number, keepEmpty = false): { pos: number; depth: number; top: number } | null {
  let top = itemDepth - 1;
  while (top > 1 && $from.node(top - 1).type.name === 'listItem') top -= 2;
  // A columns section holds no table.
  const after = $from.index(top - 1) + 1;
  if (!$from.node(top - 1).canReplaceWith(after, after, $from.doc.type.schema.nodes.table)) return null;
  // The item's further paragraphs stay with it: a part opening with one would number it.
  const item = $from.node(itemDepth);
  if (keepEmpty && item.childCount === 1 && item.firstChild!.isTextblock && !item.firstChild!.content.size) {
    let pos = $from.before(itemDepth), depth = itemDepth - 1;
    while (depth >= top && pos === $from.start(depth)) pos = $from.before(depth--);
    // Right behind a table a second one would run into it, so the item stays between them.
    if (depth >= top || $from.doc.resolve(pos).nodeBefore?.type.name !== 'table') return { pos, depth, top };
  }
  let index = $from.index(itemDepth) + 1;
  while (index < item.childCount && item.child(index).isTextblock) index++;
  let pos = $from.start(itemDepth);
  for (let i = 0; i < index; i++) pos += item.child(i).nodeSize;
  // Nothing after the cut at a level: it moves out to the next.
  let depth = itemDepth;
  while (depth >= top && pos === $from.end(depth)) pos = $from.after(depth--);
  return { pos, depth, top };
}

// The levels the lists below `node` reach down, 0 for none.
function levelsBelow(node: ProseMirrorNode): number {
  let max = 0;
  node.forEach((list) => { if (isListNode(list)) list.forEach((item) => { max = Math.max(max, 1 + levelsBelow(item)); }); });
  return max;
}

/** sinkListItem that leaves every item it moves, and their sub-lists, within DOCX_LIST_LEVELS. */
export const sinkListItemWithin: RawCommands['sinkListItem'] = (typeOrName) => ({ state, dispatch }) => {
  const type = getNodeType(typeOrName, state.schema);
  const { $from, $to } = state.selection;
  const range = $from.blockRange($to, (n) => n.childCount > 0 && n.firstChild!.type === type);
  if (range) {
    let level = 0;
    for (let d = range.depth; d > 0 && (isListNode($from.node(d)) || $from.node(d).type.name === 'listItem'); d--) {
      if (isListNode($from.node(d))) level++;
    }
    for (let i = range.startIndex; i < range.endIndex; i++) {
      if (level + 1 + levelsBelow(range.parent.child(i)) > DOCX_LIST_LEVELS) return false;
    }
    // A sub-list's first item has none above to go under: it skips a level, as in LibreOffice.
    if (range.startIndex === 0 && level > 1) {
      dispatch?.(joinChainLook(state.tr.wrap(range, [{ type }, { type: range.parent.type }])).scrollIntoView());
      return true;
    }
  }
  return sinkListItem(type)(state, dispatch && ((tr) => dispatch(joinChainLook(tr))));
};

/** Gives the sub-list an item was just sunk into the text its multilevel chain has around the
 *  numbers of that level ("2.1" beside "1.1"), else of the level above. */
function joinChainLook(tr: Transaction): Transaction {
  const { $from } = tr.selection;
  const lists = Array.from({ length: $from.depth }, (_, i) => i + 1).filter((d) => isListNode($from.node(d)));
  const at = lists.at(-1), above = lists.at(-2);
  if (at == null || above == null || $from.index(at) !== 0) return tr;
  const list = $from.node(at), top = $from.node(lists[0]);
  const chained = (n: ProseMirrorNode) => n.type.name === 'orderedList' && (!n.attrs.listStyleType || n === top);
  const own = (n: ProseMirrorNode) => typeof n.attrs.numPrefix === 'string' || typeof n.attrs.numSuffix === 'string';
  if (top.attrs.listStyleType !== 'multilevel' || !chained(list) || own(list) || !chained($from.node(above))) return tr;
  let like: ProseMirrorNode | null = null;
  const find = (n: ProseMirrorNode, level: number): void => n.forEach((item) => item.forEach((child) => {
    if (like || child === list || !chained(child)) return;
    if (level + 1 === lists.length - 1) like = child;
    else find(child, level + 1);
  }));
  find(top, 0);
  const { numPrefix, numSuffix, numChain = null, chainFormat = null } = (like as ProseMirrorNode | null)?.attrs
    ?? { numPrefix: null, numSuffix: $from.node(above).attrs.chainTop ? null : $from.node(above).attrs.numSuffix };
  if (numPrefix == null && numSuffix == null && !numChain && !chainFormat) return tr;
  return tr.setNodeMarkup($from.before(at), undefined, { ...list.attrs, numPrefix, numSuffix, numChain, chainFormat });
}

/** An item of sub-lists only — ODF's item without a paragraph: no label, no count. */
export const isLabelless = (item: ProseMirrorNode) => !!item.attrs.joinPrev || (!!item.firstChild && isListNode(item.firstChild));

/**
 * Where the ordered lists that count on start. A list continued by its attr takes the last
 * number of the ordered list before it in the same parent (an item, for a sub-list; the first
 * list of a cell that of its numberingKey in a cell before), plus one (LibreOffice's
 * continue-list, Word's shared numId), and its `start` is kept in step (`fixes`). The
 * first sub-list of an item without a label counts on from the same level of the item
 * before, as nothing numbered reset it (`implicit`, derived, never stored). A list that
 * counts on from nothing and opens with such an item shows its start there, as Word and
 * LibreOffice do for a level no item has: its first labelled item is one more.
 * A sub-list without a start of its own whose level restarts only after a higher level
 * (w:lvlRestart) goes on from the last one there (`implicit`, and by itself `kept`).
 */
export function listStarts(doc: ProseMirrorNode | Fragment, sheet: StyleSheet): { fixes: { pos: number; start: number }[]; implicit: Map<number, number>; kept: Map<number, number> } {
  const fixes: { pos: number; start: number }[] = [];
  const kept = new Map<number, number>();
  // The last number of each such level by depth, in one list and those counting on from it.
  let running = new Map<number, { last: number; restart: number }>();
  const implicit = new Map<number, number>();
  // The numbers of the item at hand's last ordered sub-list by depth, for its rest past a page.
  const itemTails = new Map<number, number[]>();
  // A list's last number, then those of its open deeper levels after its last item.
  const visitList = (list: ProseMirrorNode, pos: number, from: number[] | null, how: 'attr' | 'implicit' | null, depth: number, style: ListStyleDef | null): number[] => {
    const ordered = list.type.name === 'orderedList';
    const eff = effectiveListLevel(list.attrs, ordered, style, depth);
    let start = listStart(list.attrs.start, eff.startAt);
    let carry: number[] = [];
    const restart = restartLevel(eff.docx, depth), keeps = ordered && restart < depth - 1;
    const last = keeps && ownStart(list.attrs.start) == null && how !== 'attr' && from?.[0] == null ? running.get(depth)?.last : undefined;
    if (last != null) {
      start = last + 1;
      implicit.set(pos, start);
      kept.set(pos, start);
      from = [last, ...(from ?? []).slice(1)];
      carry = from.slice(1);
    } else if (from) {
      if (ordered && how === 'attr' && start !== (from[0] ?? 0) + 1) fixes.push({ pos, start: (from[0] ?? 0) + 1 });
      if (ordered) start = (from[0] ?? 0) + 1;
      if (ordered && how === 'implicit') implicit.set(pos, start);
      carry = from.slice(1);
    }
    // Nothing before it: the deeper levels it opens with start where they say.
    const opens = from?.[0] == null && !!list.firstChild && isLabelless(list.firstChild);
    if (opens && ordered && how !== 'attr') implicit.set(pos, ++start);
    let count = 0;
    let itemPos = pos + 1;
    list.forEach((item, _p, at) => {
      const labelled = !isLabelless(item);
      if (!item.attrs.joinPrev) itemTails.delete(depth);
      if (labelled) {
        count++;
        carry = [];
        for (const [d, level] of running) if (d > depth && depth <= level.restart) running.delete(d);
      }
      let childPos = itemPos + 1;
      let before = item.attrs.joinPrev ? itemTails.get(depth) ?? [] : [];
      item.forEach((child, _o, index) => {
        if (isListNode(child)) {
          const under = !labelled && index === 0 && !(opens && !at);
          const continued = !under && child.type.name === 'orderedList' && !!child.attrs.continueNumbering;
          carry = visitList(child, childPos, under ? carry : continued ? before : null, continued ? 'attr' : 'implicit', depth + 1, style);
          if (child.type.name === 'orderedList') itemTails.set(depth, before = carry);
        }
        childPos += child.nodeSize;
      });
      itemPos += item.nodeSize;
    });
    if (keeps) running.set(depth, { last: start + count - 1, restart });
    return [ordered ? start + count - 1 : 0, ...carry];
  };
  // The last list of each look in the cells of the table at hand; one column's part of a
  // table goes on from the part before (joinPrev).
  let cells = new Map<string, number[]>();
  const visitTable = (table: ProseMirrorNode, base: number, nested: boolean) => {
    const outer = cells;
    if (nested || !table.attrs.joinPrev) cells = new Map();
    const own = cells;
    table.forEach((row, at) => row.forEach((cell, offset) => { cells = own; visit(cell, base + at + 1 + offset + 1, true); }));
    cells = nested ? outer : own;
  };
  // The last list's numbers, which its part past a page (joinPrev) goes on from.
  let cut: number[] = [];
  const visit = (parent: ProseMirrorNode | Fragment, base: number, inCell = false, from: number[] | null = null): number[] | null => {
    let prev = from;
    let section: { node: ProseMirrorNode; tails: number[] | null } | null = null;
    parent.forEach((child, offset) => {
      const pos = base + offset;
      const before = section;
      section = null;
      if (isListNode(child) && child.attrs.joinPrev) {
        cut = visitList(child, pos, cut, 'implicit', 1, sheet.list[child.attrs.listStyleName as string] ?? null);
        if (child.type.name === 'orderedList') prev = cut;
      } else if (isListNode(child)) {
        const continued = child.type.name === 'orderedList' && !!child.attrs.continueNumbering;
        const look = numberingKey(child.attrs);
        if (!continued) running = new Map();
        const tails = visitList(child, pos, continued ? prev ?? (inCell ? cells.get(look) : null) ?? [] : null, continued ? 'attr' : null, 1, sheet.list[child.attrs.listStyleName as string] ?? null);
        cut = tails;
        if (child.type.name === 'orderedList') {
          prev = tails;
          if (inCell) cells.set(look, tails);
        }
      } else if (child.type.name === 'table') {
        visitTable(child, pos + 1, inCell);
      } else if (child.type.name === 'columns') {
        // A section cut at a page end is one parent to its lists.
        const same = before && sameColumns(before.node.attrs, child.attrs);
        section = { node: child, tails: visit(child, pos + 1, inCell, same ? before.tails : null) };
      } else if (child.isBlock && !child.isTextblock) {
        visit(child, pos + 1);
      }
    });
    return prev;
  };
  visit(doc, 0);
  return { fixes, implicit, kept };
}

/**
 * The outermost list at the caret when ordered, for Continue/Restart Numbering: whether it
 * counts on, and whether an ordered list before it in the same parent could be counted on.
 */
export function outerOrderedListAt(state: EditorState): { pos: number; node: ProseMirrorNode; canContinue: boolean } | null {
  const { $from } = state.selection;
  for (let d = 1; d <= $from.depth; d++) {
    const node = $from.node(d);
    if (!isListNode(node)) continue;
    if (node.type.name !== 'orderedList') return null;
    const parent = $from.node(d - 1);
    let canContinue = false;
    for (let i = 0; i < $from.index(d - 1); i++) if (parent.child(i).type.name === 'orderedList') canContinue = true;
    // In columns also one in the section's part on a page before.
    if (parent.type.name === 'columns') for (let i = $from.index(0) - 1; i >= 0 && !canContinue; i--) {
      const part = state.doc.child(i);
      if (part.type !== parent.type || !sameColumns(part.attrs, parent.attrs)) break;
      part.forEach((n) => { canContinue ||= n.type.name === 'orderedList'; });
    }
    return { pos: $from.before(d), node, canContinue };
  }
  return null;
}

/** The outer ordered list's item at the caret and the number it shows, for Set Numbering Value. */
export function numberingAt(state: EditorState, sheet: StyleSheet = EMPTY_SHEET): { listPos: number; list: ProseMirrorNode; index: number; value: number } | null {
  const at = outerOrderedListAt(state);
  if (!at) return null;
  const $at = state.doc.resolve(at.pos + 1);
  const index = state.selection.$from.index($at.depth);
  const start = listStart(at.node.attrs.start, effectiveListLevel(at.node.attrs, true, sheet.list[at.node.attrs.listStyleName as string] ?? null, 1).startAt);
  // The part of a list cut at a page end counts on from the part before.
  const part = at.node.attrs.joinPrev ? listStarts(state.doc, sheet).implicit.get(at.pos) : undefined;
  if (part != null) return { listPos: at.pos, list: at.node, index, value: part + index - (isLabelless(at.node.child(0)) ? 1 : 0) };
  return { listPos: at.pos, list: at.node, index, value: start + index };
}

/** Word's Set Numbering Value (LibreOffice's Restart At): the item at the caret shows
 *  `value`. On the first item the list starts there; a later item starts a new list. */
export function setNumberingValue(state: EditorState, value: number): Transaction | null {
  const at = numberingAt(state);
  if (!at || !Number.isInteger(value) || value < 0) return null;
  const attrs = { ...at.list.attrs, start: value, continueNumbering: false };
  const tr = state.tr;
  if (at.index === 0) return tr.setNodeMarkup(at.listPos, undefined, attrs);
  let itemPos = at.listPos + 1;
  for (let i = 0; i < at.index; i++) itemPos += at.list.child(i).nodeSize;
  return tr.split(itemPos, 1, [{ type: at.list.type, attrs }]);
}

// A block made a list joins the list after it, and a join keeps the first list's attrs:
// the list that was there stays what it was. Attr steps, as that is no change of the block's.
export function keepingListBelow(props: CommandProps, toggle: () => boolean): boolean {
  const { $to } = props.state.selection;
  const below = $to.depth ? props.state.doc.resolve($to.after()).nodeAfter : null;
  if (!toggle()) return false;
  if (!below?.type.spec.group?.includes('list') || !props.dispatch) return true;
  const $now = props.tr.selection.$to;
  for (let d = $now.depth; d > 0; d--) {
    const list = $now.node(d);
    if (list.type !== below.type || !list.lastChild!.eq(below.lastChild!)) continue;
    for (const [key, value] of Object.entries(below.attrs)) if (list.attrs[key] !== value) props.tr.setNodeAttribute($now.before(d), key, value);
    break;
  }
  return true;
}

/** The sheet the list decorations of this state resolve against. */
export const listStyleSheet = (state: EditorState): StyleSheet =>
  (listStyleKey.get(state)?.spec as { sheet?: () => StyleSheet } | undefined)?.sheet?.() ?? EMPTY_SHEET;

// A command's state shows what its transaction did so far once the transaction is read off it.
const refresh = (state: EditorState): EditorState => { void state.tr; return state; };

/** The innermost list at the cursor with the level its named style gives it. */
export function listLevelAt(state: EditorState): { node: ProseMirrorNode; pos: number; depth: number; style: ListStyleDef | null; shows: 'bullet' | 'number' } | null {
  const { $from } = state.selection;
  const at = Array.from({ length: $from.depth }, (_, i) => i + 1).filter((d) => isListNode($from.node(d)));
  // A box or a cell inside an item starts a chain of its own.
  let top = at.length - 1;
  while (top > 0 && at[top - 1] === at[top] - 2) top--;
  if (top < 0) return null;
  const node = $from.node(at.at(-1)!);
  const style = listStyleSheet(state).list[$from.node(at[top]).attrs.listStyleName as string] ?? null;
  const depth = at.length - top;
  return { node, pos: $from.before(at.at(-1)!), depth, style, shows: effectiveListLevel(node.attrs, node.type.name === 'orderedList', style, depth).kind };
}

/** Whether the selection stands in lists and its level shows this kind of marker, for the
 *  list buttons and for the pickers, which make such a list first. */
export function listShows(state: EditorState, kind: 'bullet' | 'number'): boolean {
  return everyCell(state, (cell) => listLevelAt(cell)?.shows === kind && inLists(cell));
}

/** Whether all that is selected stands in lists. */
export const inLists = (state: EditorState): boolean =>
  everyCell(state, (cell) => isNodeActive(cell, 'bulletList') || isNodeActive(cell, 'orderedList'));

/** Gives the list at the cursor the node type its named style's level shows, so a command
 *  on that type takes the list the user sees. */
export function matchShownKind(state: EditorState, tr: Transaction): void {
  const at = listLevelAt(state);
  const type = at && state.schema.nodes[at.shows === 'number' ? 'orderedList' : 'bulletList'];
  if (at && type !== at.node.type) tr.setNodeMarkup(at.pos, type, at.node.attrs);
  refresh(state);
}

/** Runs a list button's toggle; a sub-list whose style's level shows the other kind takes
 *  the button's default marker as its own. */
export function toggleShown(props: CommandProps, kind: 'bullet' | 'number', toggle: () => boolean): boolean {
  matchShownKind(props.state, props.tr);
  if (!keepingListBelow(props, toggle)) return false;
  const at = listLevelAt(refresh(props.state));
  if (!props.dispatch || !at || at.shows === kind || (at.node.type.name === 'orderedList') !== (kind === 'number')) return true;
  props.tr.setNodeAttribute(at.pos, kind === 'number' ? 'listStyleType' : 'bulletChar', kind === 'number' ? defaultOrderedType(at.depth - 1) : defaultBulletChar(at.depth - 1));
  return true;
}

/** Takes the outermost list at the cursor out of its named style, each list keeping what
 *  the style gave it as its own; lists inside `numbered` keep only their place. */
export function leaveListStyle(state: EditorState, tr: Transaction, numbered: number): void {
  const at = listLevelAt(state);
  if (!at?.style) return;
  const { style } = at;
  const $list = state.doc.resolve(at.pos);
  const outer = $list.depth - 2 * (at.depth - 1);
  const pos = at.depth === 1 ? at.pos : $list.before(outer + 1);
  const bake = (node: ProseMirrorNode, p: number, depth: number, inNumbered: boolean) => {
    const ordered = node.type.name === 'orderedList';
    const eff = effectiveListLevel(node.attrs, ordered, style, depth);
    const chained = inNumbered || p === numbered;
    const marker = eff.kind === 'bullet' ? { bulletChar: bulletCharAttr(eff.bulletChar, depth - 1) }
      : chained ? {} : { listStyleType: eff.listStyleType, numPrefix: eff.numPrefix, numSuffix: eff.numSuffix, numChain: eff.numChain, start: ownStart(node.attrs.start) ?? eff.startAt };
    tr.setNodeMarkup(p, state.schema.nodes[eff.kind === 'number' ? 'orderedList' : 'bulletList'], {
      ...node.attrs, listStyleName: null, ...marker,
      indent: eff.indent || null, hanging: eff.hanging, markerAlign: eff.markerAlign, markerSuffix: eff.markerSuffix,
    });
    node.forEach((item, o) => item.forEach((child, c) => { if (isListNode(child)) bake(child, p + o + c + 2, depth + 1, chained); }));
  };
  bake(state.doc.nodeAt(pos)!, pos, 1, false);
  refresh(state);
}

// The named style governing the cursor's list (the outermost list's), for the
// dropdowns' active state; null = none or not in a list.
export function listStyleNameAt(state: EditorState): string | null {
  const { $from } = state.selection;
  for (let d = 1; d <= $from.depth; d++) {
    const node = $from.node(d);
    if (node.type.name === 'bulletList' || node.type.name === 'orderedList') {
      return (node.attrs.listStyleName as string | null) ?? null;
    }
  }
  return null;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    listStyle: {
      /** Assign a named list style to the outermost list at the cursor (null = none). */
      setListStyle: (name: string | null) => ReturnType;
    };
  }
}

// The named list style, the fourth style family: `listStyleName` on the outermost list
// (LibreOffice's Listenformatvorlagen / Word's numbering styles).
export const ListStyle = Extension.create<{ sheet: () => StyleSheet }>({
  name: 'listStyle',

  addOptions() {
    return { sheet: () => EMPTY_SHEET };
  },

  addGlobalAttributes() {
    return [
      {
        types: ['bulletList', 'orderedList'],
        attributes: {
          listStyleName: {
            default: null,
            parseHTML: (el: HTMLElement) => el.getAttribute('data-list-style-name') || null,
            renderHTML: (attrs: Record<string, unknown>) =>
              attrs.listStyleName ? { 'data-list-style-name': attrs.listStyleName as string } : {},
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      // The style goes on the outermost list (nested ones inherit); the subtree's own
      // marker attrs are cleared so the style shows — assigning one replaces the
      // list's direct numbering, as in LibreOffice — and each list node is retyped to
      // its level's kind, so the document matches what an import of it would build.
      setListStyle:
        (name) =>
        ({ state, tr, dispatch }) => {
          const { $from } = state.selection;
          let outer = -1;
          for (let d = 1; d <= $from.depth; d++) {
            const n = $from.node(d).type.name;
            if (n === 'bulletList' || n === 'orderedList') { outer = d; break; }
          }
          if (outer === -1) return false;
          if (dispatch) {
            const style = name ? this.options.sheet().list[name] ?? null : null;
            const typeFor = (node: ProseMirrorNode, depth: number) => {
              const kind = style?.levels[depth - 1]?.kind;
              return kind ? state.schema.nodes[kind === 'number' ? 'orderedList' : 'bulletList'] : node.type;
            };
            const clear = (attrs: Record<string, unknown>) =>
              ({ ...attrs, bulletChar: null, bulletImage: null, markerFormat: null, listStyleType: null, chainTop: null, chainFormat: null, markerAlign: null, indent: null, hanging: null, markerSuffix: null, numPrefix: null, numSuffix: null, numChain: null, docxLevel: null });
            const pos = $from.before(outer);
            const node = $from.node(outer);
            tr.setNodeMarkup(pos, typeFor(node, 1), { ...clear(node.attrs), listStyleName: name });
            const walk = (parent: ProseMirrorNode, base: number, depth: number) => {
              parent.forEach((child, offset) => {
                const isList = child.type.name === 'bulletList' || child.type.name === 'orderedList';
                if (isList) {
                  tr.setNodeMarkup(tr.mapping.map(base + offset), typeFor(child, depth + 1), { ...clear(child.attrs), listStyleName: null });
                }
                walk(child, base + offset + 1, isList ? depth + 1 : depth);
              });
            };
            walk(node, pos + 1, 1);
          }
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    const sheet = () => this.options.sheet();
    return [
      new Plugin({
        key: listStyleKey,
        sheet,
        state: {
          init: (_, state) => listStyleDecos(state.doc, sheet()),
          apply: (tr, old) =>
            tr.getMeta(SHEET_CHANGED) || (tr.docChanged && touchesList(tr)) ? listStyleDecos(tr.doc, sheet())
            : tr.docChanged ? old.map(tr.mapping, tr.doc) : old,
        },
        props: {
          decorations(state) {
            return listStyleKey.getState(state);
          },
        },
      }),
      // A continued list follows the one before it, so an item added or removed there
      // renumbers it; the fix rides the edit's own history event.
      new Plugin({
        key: new PluginKey('listContinue'),
        appendTransaction(trs, _old, state) {
          if (!trs.some((tr) => tr.docChanged && touchesList(tr))) return null;
          const { fixes } = listStarts(state.doc, sheet());
          if (!fixes.length) return null;
          const tr = state.tr;
          for (const { pos, start } of fixes) tr.setNodeAttribute(pos, 'start', start);
          return tr;
        },
      }),
    ];
  },
});
