// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { CommandProps } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';
import { borderPads, borderValue, cssBorder, padOn, paintedRulePx, parseBorderAttr, rulePad, type BorderSpec } from './tableCellBorders';
import { normalizeColor } from '../../utils/color';
import { blockStyleName, blockStyleOf } from './paragraphStyle';
import { blockDecorations, type BlockDeco } from '../blockDecorations';
import { SHEET_CHANGED } from './listMarker';

// Paragraph/heading background ("colored field") + borders ("rule line"), as in
// Word/LibreOffice letterheads. Border attrs share table cells' canonical
// `'<W>pt <line> #RRGGBB'`; null = the style's own rule, if it draws one, 'none' takes it away.

export type ParaBorderPreset = 'all' | 'top' | 'bottom' | 'left' | 'right';
export const PARA_BORDER_PRESETS: ParaBorderPreset[] = ['all', 'top', 'bottom', 'left', 'right'];

const BORDER_SIDES = ['borderTop', 'borderRight', 'borderBottom', 'borderLeft'] as const;
type Side = (typeof BORDER_SIDES)[number];

const SIDE_META: Record<Side, { data: string; css: string }> = {
  borderTop: { data: 'data-pborder-top', css: 'border-top' },
  borderRight: { data: 'data-pborder-right', css: 'border-right' },
  borderBottom: { data: 'data-pborder-bottom', css: 'border-bottom' },
  borderLeft: { data: 'data-pborder-left', css: 'border-left' },
};

const PRESET_SIDES: Record<ParaBorderPreset, Side[]> = {
  all: ['borderTop', 'borderRight', 'borderBottom', 'borderLeft'],
  top: ['borderTop'],
  bottom: ['borderBottom'],
  left: ['borderLeft'],
  right: ['borderRight'],
};

// Canonical attr value for a paragraph border; null spec = remove the border. Unlike the
// table version, the 0.5pt-black default is NOT collapsed (a chosen paragraph rule renders).
export function paraBorderValue(spec: BorderSpec): string | null {
  return spec ? borderValue(spec.widthPt, spec.color, spec.line) : null;
}

// The fill a block's style gives it: 'transparent' on the block takes it away.
const styleFill = (node: PMNode): boolean => (normalizeColor(blockStyleOf(node).para.backgroundColor) ?? 'transparent') !== 'transparent';

// The rule a side shows: the block's own or its style's; null where none is drawn.
function shownRule(node: PMNode, side: Side): Exclude<ReturnType<typeof parseBorderAttr>, 'none'> {
  const b = parseBorderAttr((node.attrs[side] ?? blockStyleOf(node).para[side]) as string | null);
  return b === 'none' ? null : b;
}

const BOX_ATTRS = ['backgroundColor', ...BORDER_SIDES, 'borderPadding', 'borderJoin'] as const;

/** Enter carries a block's lines and shading on, as both word processors do; a block opened
 *  in another style (the text after a ruled heading) starts without them. */
export function boxAfterSplit(tr: Transaction, before: PMNode): void {
  const { $from } = tr.selection, { attrs } = $from.parent;
  if (!$from.depth || blockStyleName($from.parent) === blockStyleName(before) || !BOX_ATTRS.some((k) => attrs[k] != null)) return;
  tr.setNodeMarkup($from.before(), undefined, { ...attrs, ...Object.fromEntries(BOX_ATTRS.map((k) => [k, null])) });
}

export const HORIZONTAL_LINE = '0.5pt solid #000000';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    paragraphBox: {
      setParagraphBackground: (color: string | null) => ReturnType;
      setParagraphBorders: (preset: ParaBorderPreset, spec: BorderSpec) => ReturnType;
      /** Whether the selected paragraphs keep their lines towards like neighbours, or share one box. */
      setLinesBetween: (on: boolean) => ReturnType;
      /** An empty paragraph ruled below, after the caret's paragraph (LibreOffice's Horizontal Line). */
      insertHorizontalLine: () => ReturnType;
    };
  }
}

// The paragraph/heading textblocks the selection covers (the caret's own block when empty).
function selectedBlocks(state: EditorState): { pos: number; node: PMNode }[] {
  const out: { pos: number; node: PMNode }[] = [];
  const seen = new Set<number>();
  for (const { $from, $to } of state.selection.ranges) state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
    if ((node.type.name !== 'paragraph' && node.type.name !== 'heading') || seen.has(pos)) return;
    seen.add(pos);
    out.push({ pos, node });
  });
  if (out.length === 0) {
    const { $from } = state.selection;
    const parent = $from.parent;
    if (parent.type.name === 'paragraph' || parent.type.name === 'heading') {
      out.push({ pos: $from.before(), node: parent });
    }
  }
  return out;
}

export const ParagraphBox = Extension.create({
  name: 'paragraphBox',

  addOptions() {
    return { types: ['paragraph', 'heading'] as string[] };
  },

  addGlobalAttributes() {
    return [
      {
        types: [...this.options.types, 'note'],
        attributes: {
          backgroundColor: {
            default: null,
            parseHTML: (element: HTMLElement) => normalizeColor(element.getAttribute('data-bg')) ?? null,
            renderHTML: (attributes: Record<string, unknown>) => {
              const c = normalizeColor(attributes.backgroundColor);
              if (!c) return {};
              return { 'data-bg': c, style: `background-color: ${c}` };
            },
          },
          ...Object.fromEntries(
            BORDER_SIDES.map((side) => [
              side,
              {
                default: null,
                parseHTML: (element: HTMLElement) => element.getAttribute(SIDE_META[side].data),
                renderHTML: (attributes: Record<string, unknown>) => {
                  const v = attributes[side] as string | null;
                  if (!v) return {};
                  const css = cssBorder(v);
                  if (!css) return {};
                  const name = side.slice(6).toLowerCase();
                  if (css === 'none') return { [SIDE_META[side].data]: 'none', style: `${SIDE_META[side].css}: none${name === 'bottom' ? '' : `; --pad-${name}: 0px`}${/left|right/.test(name) ? `; --rule-${name}: 0px` : ''}` };
                  const own = side === 'borderLeft' ? `; --rule-left: ${paintedRulePx(v)}px` : side === 'borderRight' ? `; --rule-right: ${paintedRulePx(v)}px` : '';
                  return { [SIDE_META[side].data]: v, style: `${SIDE_META[side].css}: ${css}${own}` };
                },
              },
            ]),
          ),
          // pt between the text and its rules (w:pBdr w:space, fo:padding-*), on the ruled
          // sides only; none is no gap, as in both file formats. borderPads reads the value.
          borderPadding: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              const v = element.getAttribute('data-pborder-pad') ?? '', pads = borderPads(v);
              if (!Number.isFinite(parseFloat(v))) return null;
              return pads.every((p) => p === pads[0]) ? pads[0] : pads.join(' ');
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const pad = attributes.borderPadding as number | string | null;
              if (!borderPads(pad).some(Boolean)) return {};
              const ruled = (side: Side) => {
                const b = parseBorderAttr(attributes[side] as string | null);
                return !!b && b !== 'none';
              };
              const css: string[] = [];
              if (ruled('borderLeft')) css.push(`--pad-left: ${padOn(pad, 'borderLeft')}pt`);
              if (ruled('borderRight')) css.push(`--pad-right: ${padOn(pad, 'borderRight')}pt`);
              for (const side of ['borderTop', 'borderBottom'] as const) {
                if (!ruled(side)) continue;
                const gap = rulePad(padOn(pad, side), attributes[side] as string);
                css.push(`padding-${side.slice(6).toLowerCase()}: ${gap}`);
                if (side === 'borderTop') css.push(`--pad-top: ${gap}`);
              }
              return { 'data-pborder-pad': String(pad), style: css.join('; ') };
            },
          },
          // false: the block never merges its rules with a like neighbour (ODF style:join-border;
          // DOCX w:between, whose groups LibreOffice draws this way); true: it does, whatever its
          // style says; null follows the style.
          borderJoin: {
            default: null,
            parseHTML: (element: HTMLElement) => ({ false: false, true: true } as Record<string, boolean>)[element.getAttribute('data-border-join') ?? ''] ?? null,
            renderHTML: (attributes: Record<string, unknown>) => (typeof attributes.borderJoin === 'boolean' ? { 'data-border-join': String(attributes.borderJoin) } : {}),
          },
        },
      },
    ];
  },

  // Consecutive blocks with the same rules and indents form one box, as in both word
  // processors: the rule and gap between them are drawn only above the first and below
  // the last (LibreOffice's "merge with next paragraph", on by default).
  addProseMirrorPlugins() {
    const types = new Set(this.options.types as string[]);
    let inner = new WeakMap<PMNode, BlockDeco[]>();
    return [
      new Plugin({
        key: new PluginKey('paragraphBoxJoin'),
        state: {
          init: (_, state) => joinDecorations(state.doc, types, inner),
          apply: (tr, set) => {
            const restyled = tr.getMeta(SHEET_CHANGED);
            if (restyled) inner = new WeakMap();
            return tr.docChanged || restyled ? joinDecorations(tr.doc, types, inner) : set;
          },
        },
        props: { decorations(state) { return this.getState(state); } },
      }),
    ];
  },

  addCommands() {
    return {
      setParagraphBackground:
        (color: string | null) =>
        ({ state, tr, dispatch }: CommandProps): boolean => {
          const blocks = selectedBlocks(state);
          if (!blocks.length) return false;
          if (dispatch) {
            for (const { pos, node } of blocks) {
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, backgroundColor: color ?? (styleFill(node) ? 'transparent' : null) });
            }
            dispatch(tr);
          }
          return true;
        },
      setParagraphBorders:
        (preset: ParaBorderPreset, spec: BorderSpec) =>
        ({ state, tr, dispatch }: CommandProps): boolean => {
          const blocks = selectedBlocks(state);
          if (!blocks.length) return false;
          const value = paraBorderValue(spec);
          const patch: Partial<Record<Side, string | null>> = {};
          if (dispatch) {
            // A rule drawn here keeps the text a point off it, written to the file as the gap.
            const pad = value ? { borderPadding: 1 } : {};
            for (const { pos, node } of blocks) {
              for (const side of PRESET_SIDES[preset]) patch[side] = value ?? (parseBorderAttr(blockStyleOf(node).para[side]) ? 'none' : null);
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...patch, ...(node.attrs.borderPadding == null ? pad : {}) });
            }
            dispatch(tr);
          }
          return true;
        },
      setLinesBetween:
        (on: boolean) =>
        ({ state, tr, dispatch }: CommandProps): boolean => {
          const blocks = selectedBlocks(state).filter(({ node }) => ruledAcross(node));
          if (!blocks.length) return false;
          if (dispatch) {
            // Only a word against the style's is the block's own.
            for (const { pos, node } of blocks) {
              const styled = blockStyleOf(node).para.borderJoin !== false;
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, borderJoin: styled === !on ? null : !on });
            }
            dispatch(tr);
          }
          return true;
        },
      // The same line the `---` AutoCorrect draws. An empty paragraph at the caret takes the
      // rule itself; else a ruled paragraph goes after the caret's, and the caret below it.
      insertHorizontalLine:
        () =>
        ({ state, tr, dispatch }: CommandProps): boolean => {
          const { $from, empty } = state.selection;
          const para = $from.parent;
          if (!empty || para.type.name !== 'paragraph') return false;
          const rule = { borderBottom: HORIZONTAL_LINE, borderPadding: 1 };
          const type = state.schema.nodes.paragraph;
          if (!dispatch) return true;
          if (!para.content.size) {
            tr.setNodeMarkup($from.before(), undefined, { ...para.attrs, ...rule });
            tr.insert($from.after(), type.create());
          } else {
            tr.insert($from.after(), [type.create(rule), type.create()]);
          }
          // Both inserts land at the paragraph's end, so the new empty one opens there or 2 later.
          const caret = $from.after() + (para.content.size ? 3 : 1);
          dispatch(tr.setSelection(TextSelection.create(tr.doc, caret)).scrollIntoView());
          return true;
        },
    };
  },
});

const JOIN_KEYS = [...BORDER_SIDES, 'borderPadding', 'indent', 'indentRight'] as const;
const shownAttr = (node: PMNode, key: (typeof JOIN_KEYS)[number]) => node.attrs[key] ?? blockStyleOf(node).para[key] ?? null;
// Whether a block's rules merge with a like neighbour's: its own word, else its style's.
const joinsRules = (node: PMNode) => (node.attrs.borderJoin ?? blockStyleOf(node).para.borderJoin) !== false;
const ruledAcross = (node: PMNode) => !!(shownRule(node, 'borderTop') || shownRule(node, 'borderBottom'));

/** Whether the selected paragraphs keep the lines between them; null where none has a line above or below. */
export function linesBetween(state: EditorState): boolean | null {
  const blocks = selectedBlocks(state).filter(({ node }) => ruledAcross(node));
  return blocks.length ? blocks.every(({ node }) => !joinsRules(node)) : null;
}

// The blocks joined here: with rules of their own, or joined against their style's word. The
// sheet joins the others (styleSheet.ts).
const ruledBlock = (node: PMNode) => (BORDER_SIDES.some((s) => node.attrs[s]) || node.attrs.borderJoin === true)
  && BORDER_SIDES.some((s) => (shownAttr(node, s) ?? 'none') !== 'none') && joinsRules(node);

// The joins among a parent's children, positions counted from `start`.
function joinsIn(parent: PMNode, start: number, types: Set<string>, out: BlockDeco[], deep: boolean): void {
  let prev: { node: PMNode; pos: number } | null = null;
  parent.forEach((node, offset) => {
    const pos = start + offset;
    const cur = types.has(node.type.name) && ruledBlock(node) ? { node, pos } : null;
    const last = prev;
    if (cur && last && JOIN_KEYS.every((k) => shownAttr(last.node, k) === shownAttr(cur.node, k))) {
      out.push({ from: last.pos, to: last.pos + last.node.nodeSize, attrs: { 'data-pjoin-next': '' } });
      out.push({ from: pos, to: pos + node.nodeSize, attrs: { 'data-pjoin-prev': '' } });
    }
    prev = cur;
    if (deep && !node.isTextblock && !node.isLeaf) joinsIn(node, pos + 1, types, out, true);
  });
}

// Joins below the top level are a block's own and kept per block in `inner`; those
// between the top-level blocks are read on every change.
function joinDecorations(doc: PMNode, types: Set<string>, inner: WeakMap<PMNode, BlockDeco[]>): DecorationSet {
  const top: BlockDeco[] = [];
  joinsIn(doc, 0, types, top, false);
  const decos = blockDecorations(doc, inner, (block) => {
    const own: BlockDeco[] = [];
    if (!block.isTextblock && !block.isLeaf) joinsIn(block, 1, types, own, true);
    return own;
  });
  for (const d of top) decos.push(Decoration.node(d.from, d.to, d.attrs));
  return decos.length ? DecorationSet.create(doc, decos) : DecorationSet.empty;
}

// Active states for the paragraph border picker: a preset is active when every
// covered block renders exactly the pen border on every side the preset targets. `none`
// is active when every covered block is borderless. null when no block is selected.
export function activeParagraphBorderPresets(
  state: EditorState,
  pen: Exclude<BorderSpec, null>,
): Record<ParaBorderPreset | 'none', boolean> | null {
  const blocks = selectedBlocks(state);
  if (!blocks.length) return null;

  const matchesPen = (node: PMNode, side: Side) => {
    const b = shownRule(node, side);
    return b !== null && Math.abs(b.widthPt - pen.widthPt) < 0.01 && b.color === pen.color.toUpperCase()
      && b.line === (pen.line ?? 'solid');
  };

  const out = {} as Record<ParaBorderPreset | 'none', boolean>;
  for (const preset of PARA_BORDER_PRESETS) {
    out[preset] = blocks.every(({ node }) => PRESET_SIDES[preset].every((s) => matchesPen(node, s)));
  }
  out.none = blocks.every(({ node }) => BORDER_SIDES.every((s) => !shownRule(node, s)));
  return out;
}
