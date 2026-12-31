// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import type { Command, EditorState, Transaction } from '@tiptap/pm/state';
import { repeatWith } from './repeat';
import type { Mark, MarkType, Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { blockStyleOf, charStyleText, currentSheet } from './extensions/paragraphStyle';
import { HEADER_SHADE } from './extensions/tableHeaderRow';
import { regionText } from '../styles/tableStyles';
import { styleLine, type TextProps } from '../styles/styleSheet';
import { AUTO_COLOR } from '../utils/color';
import { emptyMarkOf, emptyPieces, markEmptyPieces } from './emptyMark';
import { placeIn } from './selectedBlocks';

// Bold, italic, underline, strikethrough, super-/subscript and letter case toggled as both
// word processors do: on text its style already draws the property, the toggle turns it off
// with the run's off (fontWeight/fontStyle 'normal', noUnderline/noStrike, textPosition 0,
// caps false) instead of adding a mark, and turning it on again drops the off. Every run of
// the selection is judged by what it shows (its own mark, its off, else its styles), so the
// buttons' active state and the toggle agree. One transaction, so one undo step.

export type FormatKind = 'bold' | 'italic' | 'underline' | 'strike' | 'superscript' | 'subscript' | 'uppercase' | 'smallCaps';

type Spec = {
  mark?: string; // the mark that turns it on, where the style does not
  attr: string; // the textStyle attr holding the run's own state
  off: unknown; // the attr's value for off
  ownOn: (ts: Record<string, unknown>) => boolean; // the attr alone turns it on (caps)
  ownOff: (ts: Record<string, unknown>) => boolean;
  style: (t: TextProps) => boolean | undefined;
};

const BOLD_WEIGHT = /^(bold(er)?|[6-9]00)$/;
const line = (v: unknown) => (v == null ? undefined : !!styleLine(v));
const raised = (v: TextProps['vertAlign'], want: string) => (v == null ? undefined : v === want);
const caps = (mode: string): Spec => ({
  attr: 'caps', off: false, ownOn: (ts) => ts.caps === mode, ownOff: (ts) => ts.caps != null && ts.caps !== mode,
  style: (t) => (t.caps == null ? undefined : t.caps === mode),
});
const SPECS: Record<FormatKind, Spec> = {
  bold: { mark: 'bold', attr: 'fontWeight', off: 'normal', ownOn: (ts) => BOLD_WEIGHT.test(String(ts.fontWeight ?? '')),
    ownOff: (ts) => ts.fontWeight === 'normal' || ts.fontWeight === '400', style: (t) => t.bold },
  italic: { mark: 'italic', attr: 'fontStyle', off: 'normal', ownOn: () => false, ownOff: (ts) => ts.fontStyle === 'normal', style: (t) => t.italic },
  underline: { mark: 'underline', attr: 'noUnderline', off: true, ownOn: () => false, ownOff: (ts) => ts.noUnderline === true, style: (t) => line(t.underline) },
  strike: { mark: 'strike', attr: 'noStrike', off: true, ownOn: () => false, ownOff: (ts) => ts.noStrike === true, style: (t) => line(t.strike) },
  // A run's own raise puts it on the line its style would raise (runBox.ts).
  superscript: { mark: 'superscript', attr: 'textPosition', off: 0, ownOn: () => false, ownOff: (ts) => ts.textPosition != null, style: (t) => raised(t.vertAlign, 'superscript') },
  subscript: { mark: 'subscript', attr: 'textPosition', off: 0, ownOn: () => false, ownOff: (ts) => ts.textPosition != null, style: (t) => raised(t.vertAlign, 'subscript') },
  uppercase: caps('uppercase'),
  smallCaps: caps('smallCaps'),
};

export const tsOf = (marks: readonly Mark[]) => marks.find((m) => m.type.name === 'textStyle')?.attrs ?? {};

// What the styles under a run give it: its character style, its paragraph style, then the
// table region; a heading and a header-shaded cell draw bold by default.
// `char` is the character style's own layer, which a block's direct font and size sit under.
export function styleLayers(marks: readonly Mark[], $pos: ResolvedPos): { layers: TextProps[]; shaded: boolean; char: TextProps | null } {
  const cs = marks.find((m) => m.type.name === 'charStyle')?.attrs.name;
  const layers: TextProps[] = [];
  const char = typeof cs === 'string' && cs ? charStyleText(cs) : null;
  if (char) layers.push(char);
  if ($pos.parent.isTextblock) layers.push(blockStyleOf($pos.parent).text);
  let regions: unknown = null, shaded = false;
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d), role = node.type.spec.tableRole;
    if (role === 'cell' || role === 'header_cell') {
      if (regions == null) { regions = node.attrs.region; shaded = node.attrs.backgroundColor === HEADER_SHADE; }
    } else if (role === 'table') {
      layers.push(regionText(currentSheet().table?.[node.attrs.tableStyle as string], regions));
      break;
    }
  }
  return { layers, shaded, char };
}

function styleOn(spec: Spec, kind: FormatKind, marks: readonly Mark[], $pos: ResolvedPos): boolean {
  const { layers, shaded } = styleLayers(marks, $pos);
  for (const t of layers) {
    const v = spec.style(t);
    if (v != null) return v;
  }
  return kind === 'bold' && ($pos.parent.type.name === 'heading' || shaded);
}

function shows(spec: Spec, kind: FormatKind, marks: readonly Mark[], $pos: ResolvedPos): boolean {
  if (spec.mark && marks.some((m) => m.type.name === spec.mark)) return true;
  const ts = tsOf(marks);
  if (spec.ownOn(ts)) return true;
  if (spec.ownOff(ts)) return false;
  return styleOn(spec, kind, marks, $pos);
}

// The marks a run gets for the target state; null leaves them as they are.
function nextMarks(state: { schema: EditorState['schema'] }, spec: Spec, kind: FormatKind, marks: readonly Mark[], $pos: ResolvedPos, on: boolean): readonly Mark[] {
  const { schema } = state;
  const tsType = schema.marks.textStyle as MarkType | undefined;
  const markType = spec.mark ? schema.marks[spec.mark] : undefined;
  const drawn = styleOn(spec, kind, marks, $pos);
  let out = marks;
  if (markType && (!on || drawn)) out = markType.removeFromSet(out);
  const ts = { ...tsOf(out) };
  let attr: unknown;
  if (spec.mark) {
    // A custom raise stays where superscript is switched on over a style that draws it.
    const keep = (kind === 'superscript' || kind === 'subscript') && on && ts.textPosition !== 0 && ts.textPosition != null;
    attr = keep ? ts.textPosition : !on && drawn ? spec.off : null;
    if (markType && on && (!drawn || keep)) out = markType.create().addToSet(out);
  } else attr = on ? (drawn ? null : kind) : drawn ? spec.off : null;
  if (kind === 'bold' && on && BOLD_WEIGHT.test(String(ts.fontWeight ?? ''))) attr = ts.fontWeight;
  if (tsType && ts[spec.attr] !== attr && (attr != null || ts[spec.attr] != null)) {
    ts[spec.attr] = attr;
    const blank = Object.entries(ts).every(([k, v]) => v === (tsType.spec.attrs?.[k] as { default?: unknown } | undefined)?.default || v == null);
    out = tsType.removeFromSet(out);
    if (!blank) out = tsType.create(ts).addToSet(out);
  }
  return out;
}

export type Piece = { from: number; to: number; node: PMNode; $pos: ResolvedPos };

// The inline leaves of the selection that can carry the format (its mark or textStyle).
export function pieces(state: EditorState | Transaction, spec: { mark?: string }): Piece[] {
  const { doc, selection } = state;
  const out: Piece[] = [];
  const types = [spec.mark && doc.type.schema.marks[spec.mark], doc.type.schema.marks.textStyle].filter(Boolean) as MarkType[];
  for (const r of selection.ranges) {
    doc.nodesBetween(r.$from.pos, r.$to.pos, (node, pos, parent) => {
      if (!node.isInline || !node.isLeaf || !parent || !types.some((t) => parent.type.allowsMarkType(t))) return true;
      const from = Math.max(pos, r.$from.pos), to = Math.min(pos + node.nodeSize, r.$to.pos);
      if (from < to) out.push({ from, to, node, $pos: placeIn(doc, from) });
      return false;
    });
  }
  return out;
}

export const caretMarks = (state: EditorState | Transaction) =>
  ('storedMarks' in state ? state.storedMarks : null) ?? state.selection.$from.marks();

// Whether the whole selection (or the caret) shows the format.
export function formatActive(state: EditorState, kind: FormatKind): boolean {
  const spec = SPECS[kind];
  if (state.selection.empty) return shows(spec, kind, caretMarks(state), state.selection.$from);
  const all = runsOf(state, spec);
  return all.length > 0 && all.every((p) => shows(spec, kind, p.marks, p.$pos));
}

/** Whether the selection shows the format, undefined where only some of it does. */
export function shownFormat(state: EditorState | Transaction, kind: FormatKind): boolean | undefined {
  const spec = SPECS[kind];
  if (state.selection.empty) return shows(spec, kind, caretMarks(state), state.selection.$from);
  const seen = new Set(runsOf(state, spec).map((p) => shows(spec, kind, p.marks, p.$pos)));
  return seen.size > 1 ? undefined : [...seen][0] ?? false;
}

/** Switches a format on or off over the whole selection, whatever it shows. */
export function setFormat(state: EditorState, tr: Transaction, kind: FormatKind, on: boolean): boolean {
  if (shownFormat(tr, kind) === undefined) toggleIn(state, tr, kind, () => {});
  return shownFormat(tr, kind) === on || toggleIn(state, tr, kind, () => {});
}

// Each run of a range selection by its marks, the empty blocks' paragraph marks among them.
export function runsOf(state: EditorState | Transaction, spec: { mark?: string }): { marks: readonly Mark[]; $pos: ResolvedPos }[] {
  return [...pieces(state, spec).map((p) => ({ marks: p.node.marks, $pos: p.$pos })),
    ...emptyPieces(state).map((p) => ({ marks: emptyMarkOf(p.node), $pos: p.$pos }))];
}

// The font colour or highlight a run shows: its own (an automatic colour and a cleared
// highlight are none), else its styles'. null where none, '' where the selection disagrees.
function colorShown(kind: 'color' | 'highlight', marks: readonly Mark[], $pos: ResolvedPos): string | null {
  const own = kind === 'color' ? tsOf(marks).color : marks.find((m) => m.type.name === 'highlight')?.attrs.color;
  const v = own ?? styleLayers(marks, $pos).layers.find((t) => t[kind] != null)?.[kind];
  return typeof v === 'string' && v !== AUTO_COLOR && v !== 'transparent' ? v : null;
}
export function shownColor(state: EditorState, kind: 'color' | 'highlight'): string | null {
  if (state.selection.empty) return colorShown(kind, caretMarks(state), state.selection.$from);
  const seen = new Set(runsOf(state, COLOR_SPEC).map((p) => colorShown(kind, p.marks, p.$pos)));
  return seen.size > 1 ? '' : [...seen][0] ?? null;
}
const COLOR_SPEC = { mark: 'highlight' } as Spec;

export const toggleFormat = (kind: FormatKind): Command => (state, dispatch) => toggleIn(state, state.tr, kind, dispatch);

// TipTap's command shape: the chain's transaction, so it composes with focus() and others.
export function toggleIn(state: EditorState, tr: Transaction, kind: FormatKind, dispatch?: (tr: Transaction) => void): boolean {
  const spec = SPECS[kind];
  if (tr.selection.empty) {
    const { $from } = tr.selection;
    const marks = tr.storedMarks ?? $from.marks();
    if (!dispatch) return true;
    tr.setStoredMarks(nextMarks(state, spec, kind, marks, $from, !shows(spec, kind, marks, $from)));
    dispatch(repeatWith(tr, again(kind)));
    return true;
  }
  const list = pieces(tr, spec);
  const all = runsOf(tr, spec);
  if (!all.length) return false;
  if (!dispatch) return true;
  const on = !all.every((p) => shows(spec, kind, p.marks, p.$pos));
  for (const p of list) {
    setMarks(tr, p, nextMarks(state, spec, kind, p.node.marks, p.$pos, on));
  }
  markEmptyPieces(tr, (marks, $pos) => nextMarks(state, spec, kind, marks, $pos, on));
  dispatch(repeatWith(tr, again(kind)).scrollIntoView());
  return true;
}

// A piece's marks become `next`. A mark of the same type is replaced by addMark, so repeat
// (F4) reads only what changed.
export function setMarks(tr: Transaction, p: Piece, next: readonly Mark[]): void {
  for (const m of p.node.marks) if (!m.isInSet(next) && !next.some((n) => n.type === m.type)) tr.removeMark(p.from, p.to, m);
  for (const m of next) if (!m.isInSet(p.node.marks)) tr.addMark(p.from, p.to, m);
}

// Repeat (F4) toggles again on the new selection, judging it afresh, rather than replaying
// the marks this toggle happened to set.
const again = (kind: FormatKind) => (editor: Editor) =>
  editor.chain().focus().command(({ state, tr, dispatch }) => toggleIn(state, tr, kind, dispatch ? () => {} : undefined)).run();
