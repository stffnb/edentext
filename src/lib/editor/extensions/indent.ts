// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, type CommandProps } from '@tiptap/core';
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { NodeSelection, Plugin, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { shortcutKeymap } from '../shortcutKeymap';
import { placeIn, selectedBlocks } from '../selectedBlocks';
import { blockStyleOf } from './paragraphStyle';
import { boxSize, isChecklistBlock } from './checklist';
import { floats } from './listMarker';
import { blockFontSize } from '../../utils/fontSize';

// Indent before the text in cm (the right side of a right-to-left block, as in both
// formats): maps to fo:margin-left on paragraphs/headings; on lists it shifts
// the whole list block (list items nest instead via sinkListItem/liftListItem).

export const INDENT_STEP_CM = 1.25; // LibreOffice's default indent increment
export const INDENT_MAX_CM = 12;    // keep the indent inside the text column

export type ListIndentContext = { inList: boolean; wholeList: boolean; listIndent: number; nested: boolean };

// Shared by the Tab keymap and toolbar indent buttons so both apply identical rules.
export function listContext(state: EditorState): ListIndentContext {
  const { empty } = state.selection;
  const head = state.selection.$from;
  const tail = state.selection.$to;
  let liDepth = -1;
  for (let d = head.depth; d > 0; d--) {
    if (head.node(d).type.name === 'listItem') { liDepth = d; break; }
  }
  if (liDepth < 0) return { inList: false, wholeList: false, listIndent: 0, nested: false };
  const listDepth = liDepth - 1;
  const list = head.node(listDepth);
  const listIndent = typeof list.attrs.indent === 'number' ? list.attrs.indent : 0;
  const fromFirst = head.index(listDepth) === 0;
  // Guard: a selection ending outside the list has no index at listDepth.
  const toLast = tail.depth >= listDepth && tail.node(listDepth) === list
    && tail.index(listDepth) === list.childCount - 1;
  const wholeList = fromFirst && (empty || toLast);
  const nested = listDepth > 0 && head.node(listDepth - 1).type.name === 'listItem';
  return { inList: true, wholeList, listIndent, nested };
}

// Whether Tab in a list item types a tab, as both word processors have it: a caret past the
// start of a paragraph's text or a selection within one. A frame anchored ahead of the text
// and a checklist's box come before its start; a paragraph's rest past a page cut has none.
function tabTypes({ selection }: EditorState): boolean {
  if (!(selection instanceof TextSelection)) return false;
  const { $from, $to, empty } = selection;
  if (!empty) return $from.sameParent($to);
  const block = $from.parent;
  if (block.attrs.joinPrev) return true;
  let start = isChecklistBlock(block) ? boxSize(block) : 0;
  for (let node = block.nodeAt(start); node && floats(node.type.name, node.attrs); node = block.nodeAt(start)) start += node.nodeSize;
  return $from.parentOffset > start;
}

// The innermost list wrapping the head, with its 0-based nesting depth (bullet +
// ordered ancestors counted), or null when the head is not in a list.
function innermostList($from: ResolvedPos): { node: PMNode; depth: number; depth0: number } | null {
  let depth0 = -1;
  let found: { node: PMNode; depth: number; depth0: number } | null = null;
  for (let d = 1; d <= $from.depth; d++) {
    const name = $from.node(d).type.name;
    if (name === 'bulletList' || name === 'orderedList') found = { node: $from.node(d), depth: d, depth0: ++depth0 };
  }
  return found;
}

// The type-defining attr an explicit same-kind list at `depth0` already uses in this
// tree (DFS-first), so a freshly nested list can reuse it — the per-level memory.
function rememberedListStyle(root: PMNode, kind: string, depth0: number): Record<string, unknown> | null {
  let found: Record<string, unknown> | null = null;
  const walk = (list: PMNode, d: number) => {
    if (found) return;
    if (d === depth0 && list.type.name === kind) {
      const attr = kind === 'orderedList' ? list.attrs.listStyleType : list.attrs.bulletChar;
      if (attr) { found = kind === 'orderedList' ? { listStyleType: attr } : { bulletChar: attr }; return; }
    }
    list.forEach((item) => {
      if (item.type.name !== 'listItem') return;
      item.forEach((child) => {
        if (!found && (child.type.name === 'bulletList' || child.type.name === 'orderedList')) walk(child, d + 1);
      });
    });
  };
  walk(root, 0);
  return found;
}

// After a Tab-sink deepens the list, stamp the new (attr-less) nested list with the
// per-level style a sibling already uses, so the chosen numbering/bullet is remembered.
function stampRememberedStyle(tr: Transaction, beforeDepth0: number): void {
  const $from = tr.selection.$from;
  const inner = innermostList($from);
  if (!inner || inner.depth0 <= beforeDepth0) return;
  const kind = inner.node.type.name;
  const has = kind === 'orderedList' ? inner.node.attrs.listStyleType : inner.node.attrs.bulletChar;
  if (has) return;
  let rootDepth = inner.depth;
  for (let d = inner.depth - 1; d > 0; d--) {
    const name = $from.node(d).type.name;
    if (name === 'bulletList' || name === 'orderedList') rootDepth = d;
  }
  const remembered = rememberedListStyle($from.node(rootDepth), kind, inner.depth0);
  if (remembered) tr.setNodeMarkup($from.before(inner.depth), undefined, { ...inner.node.attrs, ...remembered });
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    indent: {
      indentMore: () => ReturnType;
      indentLess: () => ReturnType;
      setIndent: (cm: number) => ReturnType;
      setIndentChars: (n: number) => ReturnType;
      setIndentRight: (cm: number) => ReturnType;
      setIndentRightChars: (n: number) => ReturnType;
      setIndentFirst: (cm: number) => ReturnType;
      setIndentFirstChars: (n: number) => ReturnType;
      indentListMore: () => ReturnType;
      indentListLess: () => ReturnType;
      indentListForward: () => ReturnType;
      indentListBackward: () => ReturnType;
      unsetIndent: () => ReturnType;
    };
  }
}

function clampIndent(cm: number): number {
  return Math.round(Math.max(0, Math.min(INDENT_MAX_CM, cm)) * 100) / 100;
}

// A first-line indent is signed (negative = a hanging indent).
function clampFirst(cm: number): number {
  return Math.round(Math.max(-INDENT_MAX_CM, Math.min(INDENT_MAX_CM, cm)) * 100) / 100;
}

// Character indents: left, right and first-line.
const FIRST_CHARS_MAX = 20;
function clampFirstChars(n: number): number {
  return Math.round(Math.max(-FIRST_CHARS_MAX, Math.min(FIRST_CHARS_MAX, n)) * 100) / 100;
}

// A block's left, right or first-line indent in cm: its own, or its character count at the
// block's size.
function cmOrChars(cm: unknown, chars: unknown, fontPt: number): number {
  if (typeof chars === 'number') return (chars * fontPt / 72) * 2.54;
  return typeof cm === 'number' ? cm : 0;
}
export const leftCm = (attrs: Record<string, unknown> | undefined, fontPt: number) =>
  cmOrChars(attrs?.indent, attrs?.indentChars, fontPt);
export const rightCm = (attrs: Record<string, unknown> | undefined, fontPt: number) =>
  cmOrChars(attrs?.indentRight, attrs?.indentRightChars, fontPt);
export const firstLineCm = (attrs: Record<string, unknown> | undefined, fontPt: number) =>
  cmOrChars(attrs?.indentFirst, attrs?.indentFirstChars, fontPt);

// Signed: a first-line indent may be negative (a hanging indent), and on a list the
// value is the offset from the level's 1.27cm base, so a file whose list sits closer
// to the margin than that imports a negative one. A 0 takes the style's indent away.
function parseIndent(value: string | null): number | null {
  if (value == null || value === '') return null;
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : null;
}

export const Indent = Extension.create({
  name: 'indent',

  // >100 so Tab/Shift-Tab beat ListItem's built-in sink/lift — TipTap priority-sorts
  // after reversing extension order, so equal priority would let ListItem win.
  priority: 1000,

  addOptions() {
    return {
      types: ['paragraph', 'heading'] as string[],
      listTypes: ['bulletList', 'orderedList'] as string[],
    };
  },

  addGlobalAttributes() {
    return [
      {
        types: [...this.options.types, ...this.options.listTypes, 'note'],
        attributes: {
          indent: {
            default: null,
            parseHTML: (element: HTMLElement) => parseIndent(element.getAttribute('data-indent')),
            renderHTML: (attributes: Record<string, unknown>) => {
              if (attributes.indent == null) return {};
              const cm = Number(attributes.indent);
              return {
                'data-indent': String(cm),
                // Plus the section inset, which .tiptap's own padding can't draw, and a
                // boxed paragraph's hang (editor.css).
                style: `margin-inline-start: calc(var(--sec-inset-start, 0px) + ${cm}cm + var(--box-hang, 0px)); --ind: ${cm}cm`,
              };
            },
          },
          // Left indent in characters of the paragraph style's size (w:leftChars, ODF's
          // `ic`; `--char-unit`, styleSheet.ts); excludes `indent`.
          indentChars: {
            default: null,
            parseHTML: (element: HTMLElement) => parseIndent(element.getAttribute('data-indent-chars')),
            renderHTML: (attributes: Record<string, unknown>) => {
              if (attributes.indentChars == null) return {};
              const n = Number(attributes.indentChars);
              const ind = `calc(${n} * var(--char-unit, 1em))`;
              return { 'data-indent-chars': String(n), style: `margin-inline-start: calc(var(--sec-inset-start, 0px) + ${ind} + var(--box-hang, 0px)); --ind: ${ind}` };
            },
          },
          // Right indent in characters, the mirror of `indentChars`.
          indentRightChars: {
            default: null,
            parseHTML: (element: HTMLElement) => parseIndent(element.getAttribute('data-indent-right-chars')),
            renderHTML: (attributes: Record<string, unknown>) => {
              if (attributes.indentRightChars == null) return {};
              const n = Number(attributes.indentRightChars);
              return { 'data-indent-right-chars': String(n), style: `margin-inline-end: calc(var(--sec-inset-end, 0px) + ${n} * var(--char-unit, 1em) + var(--box-end, 0px)); --ind-r: calc(${n} * var(--char-unit, 1em))` };
            },
          },
          // Right indent in cm (fo:margin-right / w:ind w:right), the mirror of `indent`.
          indentRight: {
            default: null,
            parseHTML: (element: HTMLElement) => parseIndent(element.getAttribute('data-indent-right')),
            renderHTML: (attributes: Record<string, unknown>) => {
              if (attributes.indentRight == null) return {};
              const cm = Number(attributes.indentRight);
              return {
                'data-indent-right': String(cm),
                style: `margin-inline-end: calc(var(--sec-inset-end, 0px) + ${cm}cm + var(--box-end, 0px)); --ind-r: ${cm}cm`,
              };
            },
          },
          // First-line indent in cm; negative is a hanging indent. Independent of
          // `indent`, which is the whole block's left margin.
          indentFirst: {
            default: null,
            parseHTML: (element: HTMLElement) => parseIndent(element.getAttribute('data-indent-first')),
            renderHTML: (attributes: Record<string, unknown>) => {
              if (attributes.indentFirst == null) return {};
              const cm = Number(attributes.indentFirst);
              return {
                'data-indent-first': String(cm),
                // --indent-first lets a heading's number hang by this paragraph's indent.
                style: `text-indent: ${cm}cm; --indent-first: ${cm}cm`,
              };
            },
          },
          // First-line indent in characters of the paragraph style's size (w:firstLineChars,
          // ODF's `ic`), the unit East Asian text indents by; excludes `indentFirst`.
          indentFirstChars: {
            default: null,
            parseHTML: (element: HTMLElement) => parseIndent(element.getAttribute('data-indent-first-chars')),
            renderHTML: (attributes: Record<string, unknown>) => {
              if (attributes.indentFirstChars == null) return {};
              const n = Number(attributes.indentFirstChars);
              return { 'data-indent-first-chars': String(n), style: `text-indent: calc(${n} * var(--char-unit, 1em)); --indent-first: calc(${n} * var(--char-unit, 1em))` };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    const types = this.options.types as string[];
    const listTypes = this.options.listTypes as string[];

    // Rewrite one indent on every paragraph/heading in the selection, its cm and character
    // form excluding each other. `next` gets the cm the block is drawn with, so a step keeps each
    // block's offset. List-item paragraphs take only a right indent (lists indent by nesting).
    type IndentAttr = 'indent' | 'indentChars' | 'indentRight' | 'indentRightChars' | 'indentFirst' | 'indentFirstChars';
    const write = (attr: IndentAttr, next: (current: number) => number) =>
      ({ state, tr, dispatch }: CommandProps) => {
        let changed = false;
        for (const { node, pos } of selectedBlocks(state)) {
          if (!types.includes(node.type.name)) continue;
          if (placeIn(state.doc, pos).parent.type.name === 'listItem' && attr !== 'indentRight' && attr !== 'indentRightChars') continue;
          const cm = attr.replace('Chars', '') as 'indent' | 'indentRight' | 'indentFirst';
          const lent = blockStyleOf(node).para[cm] ?? 0;
          const own = node.attrs[cm] ?? node.attrs[`${cm}Chars`];
          const value = next(own == null ? lent : cmOrChars(node.attrs[cm], node.attrs[`${cm}Chars`], parseFloat(blockFontSize(node))));
          // 0 is stored, in cm, only where it takes the style's indent away.
          const attrs = { [cm]: null, [`${cm}Chars`]: null, ...(value ? { [attr]: value } : { [cm]: lent ? 0 : null }) };
          if (Object.entries(attrs).every(([k, v]) => (node.attrs[k] ?? null) === v)) continue;
          // The ribbon only asks whether anything would change.
          if (!dispatch) return true;
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
          changed = true;
        }
        if (changed) dispatch?.(tr);
        return changed;
      };

    const step = (delta: number) => write('indent', (current) => clampIndent(current + delta));

    // Step the innermost list ancestor's indent (shifts the whole list as a block).
    const stepList = (delta: number) => ({ state, tr, dispatch }: CommandProps) => {
      const { $from } = state.selection;
      for (let d = $from.depth; d > 0; d--) {
        const node = $from.node(d);
        if (!listTypes.includes(node.type.name)) continue;
        const current = typeof node.attrs.indent === 'number' ? node.attrs.indent : 0;
        const next = clampIndent(current + delta);
        const value = next > 0 ? next : null;
        if (value === (node.attrs.indent ?? null)) return false;
        if (dispatch) {
          tr.setNodeMarkup($from.before(d), undefined, { ...node.attrs, indent: value });
          dispatch(tr);
        }
        return true;
      }
      return false;
    };

    return {
      indentMore: () => step(INDENT_STEP_CM),
      indentLess: () => step(-INDENT_STEP_CM),
      // Absolute, as the ruler drags them; the buttons above step relatively.
      setIndent: (cm: number) => write('indent', () => clampIndent(cm)),
      setIndentChars: (n: number) => write('indentChars', () => clampFirstChars(Math.max(0, n))),
      setIndentRight: (cm: number) => write('indentRight', () => clampIndent(cm)),
      setIndentRightChars: (n: number) => write('indentRightChars', () => clampFirstChars(Math.max(0, n))),
      setIndentFirst: (cm: number) => write('indentFirst', () => clampFirst(cm)),
      setIndentFirstChars: (n: number) => write('indentFirstChars', () => clampFirstChars(n)),
      indentListMore: () => stepList(INDENT_STEP_CM),
      indentListLess: () => stepList(-INDENT_STEP_CM),
      indentListForward: () => ({ state, chain, commands }) => {
        const ctx = listContext(state);
        // A selected cell without a list, beside one with.
        if (!ctx.inList) return commands.indentMore();
        if (ctx.wholeList && !ctx.nested) return commands.indentListMore();
        const beforeDepth0 = innermostList(state.selection.$from)?.depth0 ?? -1;
        return chain()
          .sinkListItem('listItem')
          .command(({ tr }) => { stampRememberedStyle(tr, beforeDepth0); return true; })
          .run();
      },
      indentListBackward: () => ({ state, commands }) => {
        const ctx = listContext(state);
        if (!ctx.inList) return commands.indentLess();
        // A sub-list's item moves up a level whatever its list's indent, as in LibreOffice.
        if (ctx.nested) return commands.liftListItem('listItem');
        return ctx.listIndent > 0 && commands.indentListLess();
      },
      unsetIndent: () => ({ commands }) =>
        [...types, ...listTypes].map((type) => commands.resetAttributes(type, 'indent')).some((r) => r),
    };
  },

  // In a list: Tab/Shift-Tab call indentListForward/Backward, but Tab within the text
  // (`tabTypes`) inserts \t. Outside a list: Tab inserts \t, Shift-Tab steps paragraph indent.
  // In a table cell: returns false so Table's own Tab navigates between cells.
  // A selected object (picture, formula, frame, field) stays: Tab is no text. A table
  // selected whole takes neither key, where the cell keys would add a row.
  // A list indents by nesting, so an item's paragraph carries no left or first-line
  // indent of its own (wrapping or pasting one in is the door this closes). The right
  // indent is the paragraph's in both formats and LibreOffice applies it in a list.
  addProseMirrorPlugins() {
    const inCell = () => this.editor.isActive('tableCell') || this.editor.isActive('tableHeader');
    const sel = () => this.editor.state.selection;
    const wholeTable = () => sel() instanceof NodeSelection && (sel() as NodeSelection).node.type.spec.tableRole === 'table';
    const keys = shortcutKeymap(this.editor, {
      indentMore: () => {
        if (wholeTable()) return true;
        if (inCell()) return false;
        if (listContext(this.editor.state).inList && !tabTypes(this.editor.state)) {
          this.editor.commands.indentListForward();
          return true;
        }
        if (!(sel() instanceof NodeSelection)) this.editor.commands.insertContent('\t');
        return true;
      },
      indentLess: () => {
        if (wholeTable()) return true;
        if (inCell()) return false;
        if (listContext(this.editor.state).inList) {
          this.editor.commands.indentListBackward();
          return true;
        }
        this.editor.commands.indentLess();
        return true;
      },
    });
    const attrs = ['indent', 'indentChars', 'indentFirst', 'indentFirstChars'] as const;
    const { listTypes } = this.options;
    return [keys, new Plugin({
      appendTransaction: (trs, _old, state) => {
        if (!trs.some((t) => t.docChanged)) return null;
        const tr = state.tr;
        state.doc.descendants((node, pos, parent) => {
          // A run holds no indent; skip the text of every block, but walk into an inline
          // frame — a list inside a text box is a list all the same.
          if (node.isInline && node.isAtom) return false;
          // A sub-list keeps its indent: the step past the level above it.
          if (parent?.type.name !== 'listItem' || listTypes.includes(node.type.name) || attrs.every((a) => node.attrs[a] == null)) return;
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: null, indentChars: null, indentFirst: null, indentFirstChars: null });
        });
        return tr.steps.length ? tr : null;
      },
    })];
  },
});
