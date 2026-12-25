// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { CommandProps } from '@tiptap/core';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { Mark, MarkType, ResolvedPos } from '@tiptap/pm/model';
import { caretMarks, pieces, runsOf, setMarks, styleLayers, tsOf } from './styleToggle';
import { markEmptyPieces } from './emptyMark';
import { lineMarkAttrs, markLine, styleLine, type StyleLine, type TextProps } from '../styles/styleSheet';
import { hasTextEffect, runKerns, type LineStyle, type TextEffectAttrs } from './extensions/textEffects';
import { sizeOf } from '../utils/selectionFormat';
import { changedFeatures, formatFeatures, normalizeFeatures, parseFeatures } from '../utils/fontFeatures';

// The Character dialog's and the ribbon menus' run properties, shown as the text shows them
// (the run's own value, else its character style's, paragraph style's or table region's) and
// set likewise: a value its styles already draw drops the run's own, and switching off what
// only a style draws writes the run's off. Same rule as the toggles in styleToggle.ts.

// textStyle attr -> its TextProps key and the value that draws nothing (also the run's off).
const PROPS = {
  caps: { key: 'caps', none: false },
  hidden: { key: 'hidden', none: false },
  outline: { key: 'outline', none: false },
  shadow: { key: 'shadow', none: false },
  relief: { key: 'relief', none: 'none' },
  textOutline: { key: 'textOutline', none: false },
  textShadow: { key: 'textShadow', none: false },
  textGlow: { key: 'textGlow', none: false },
  emphasis: { key: 'emphasis', none: false },
  letterSpacing: { key: 'letterSpacingPt', none: 0 },
  textScale: { key: 'textScale', none: 100 },
  textBorder: { key: 'textBorder', none: 'none' },
  textBorderPadding: { key: 'textBorderPadding', none: 0 },
  // A raise in pt; a style's super- or subscript shows as that word (the run's 0 takes it off).
  textPosition: { key: 'textPosition', none: 0 },
  // Kerning is on unless switched off; a run's own reads with its starting size (runKerns).
  kerning: { key: 'kerning', none: true },
} satisfies Record<string, { key: keyof TextProps; none: unknown }>;
export type RunProp = keyof typeof PROPS;

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// false, null, 'none' and the like all draw nothing.
const norm = (prop: RunProp, v: unknown) => (v == null || (v === false && PROPS[prop].none !== true) || v === PROPS[prop].none ? PROPS[prop].none : v);

function drawn(prop: RunProp, marks: readonly Mark[], $pos: ResolvedPos): unknown {
  for (const t of styleLayers(marks, $pos).layers) {
    const v = t[PROPS[prop].key];
    if (v != null) return norm(prop, v);
    if (prop === 'textPosition' && t.vertAlign) return t.vertAlign === 'baseline' ? 0 : t.vertAlign;
  }
  return PROPS[prop].none;
}
function runShows(prop: RunProp, marks: readonly Mark[], $pos: ResolvedPos): unknown {
  const own = prop === 'kerning' ? runKerns(tsOf(marks)) : tsOf(marks)[prop];
  return own != null ? norm(prop, own) : drawn(prop, marks, $pos);
}

// One value per run of the selection (or the caret's), and the one they agree on.
function across<T>(state: EditorState, mark: string | undefined, read: (marks: readonly Mark[], $pos: ResolvedPos) => T): T[] {
  if (state.selection.empty) return [read(caretMarks(state), state.selection.$from)];
  return runsOf(state, { mark }).map((p) => read(p.marks, p.$pos));
}
function agreed<T>(values: T[]): T | undefined {
  return values.length && values.every((v) => same(v, values[0])) ? values[0] : undefined;
}

/** What the selection shows of a run property: its value (the `none` of PROPS where nothing
 *  is drawn), undefined where the runs differ. */
export function shownRun(state: EditorState, prop: RunProp): unknown {
  return agreed(across(state, undefined, (marks, $pos) => runShows(prop, marks, $pos)));
}

type RunValues = Partial<Record<RunProp, unknown>>;
/** A run as `setShown` and `shownOf` read it: its properties as drawn, and its size in pt. */
export type ShownRun = { get: (prop: RunProp) => unknown; sizePt: number };
const runOf = (marks: readonly Mark[], $pos: ResolvedPos): ShownRun =>
  ({ get: (prop) => runShows(prop, marks, $pos), sizePt: parseFloat(sizeOf(marks, $pos)) });

/** What `read` finds in every run of the selection, undefined where the runs differ. */
export const shownOf = <T>(state: EditorState, read: (run: ShownRun) => T): T | undefined =>
  agreed(across(state, undefined, (marks, $pos) => read(runOf(marks, $pos))));

/** Every run property at once, each undefined where the runs differ. */
export function shownRunAll(state: EditorState): Partial<Record<RunProp, unknown>> {
  return Object.fromEntries((Object.keys(PROPS) as RunProp[]).map((p) => [p, shownRun(state, p)]));
}

const EFFECTS = ['outline', 'shadow', 'relief', 'textOutline', 'textShadow', 'textGlow', 'hidden', 'emphasis'] as const;
const effectsOf = (marks: readonly Mark[], $pos: ResolvedPos) =>
  Object.fromEntries(EFFECTS.map((p) => [p, runShows(p, marks, $pos)])) as TextEffectAttrs;

/** Whether every run of the selection shows a text effect: the effects button's state. */
export function shownEffect(state: EditorState): boolean {
  const all = across(state, undefined, (marks, $pos) => hasTextEffect(effectsOf(marks, $pos)));
  return all.length > 0 && all.every(Boolean);
}

/** The effects the selection shows, for the effects menu: each null where none is drawn
 *  or the runs differ. */
export function shownEffects(state: EditorState): TextEffectAttrs & { hidden?: boolean | null; emphasis?: unknown } {
  return Object.fromEntries(EFFECTS.map((p) => {
    const v = shownRun(state, p);
    return [p, v === undefined || v === PROPS[p].none ? null : v];
  }));
}

// The run's marks with its textStyle attrs changed; an emptied textStyle goes.
function withTs(tr: Transaction, marks: readonly Mark[], attrs: Record<string, unknown>): readonly Mark[] {
  const type = tr.doc.type.schema.marks.textStyle as MarkType | undefined;
  if (!type) return marks;
  const ts = { ...tsOf(marks), ...attrs };
  const blank = Object.entries(ts).every(([k, v]) => v == null || v === (type.spec.attrs?.[k] as { default?: unknown } | undefined)?.default);
  const out = type.removeFromSet(marks);
  return blank ? out : type.create(ts).addToSet(out);
}

function eachRun(tr: Transaction, mark: string | undefined, next: (marks: readonly Mark[], $pos: ResolvedPos) => readonly Mark[]): boolean {
  if (tr.selection.empty) {
    tr.setStoredMarks(next(caretMarks(tr), tr.selection.$from));
    return true;
  }
  const list = pieces(tr, { mark });
  for (const p of list) setMarks(tr, p, next(p.node.marks, p.$pos));
  return list.length + markEmptyPieces(tr, next) > 0;
}

/** Sets run properties as the text should show them: the run keeps a value only where its
 *  styles draw another one, the `none` of PROPS (or null) switching off what they draw.
 *  A function answers for each run from what that one shows. */
export const setShown = (attrs: RunValues | ((run: ShownRun) => RunValues)) => ({ tr, dispatch }: CommandProps): boolean => {
  if (!dispatch) return true;
  const of = (marks: readonly Mark[], $pos: ResolvedPos) => (typeof attrs === 'function' ? attrs(runOf(marks, $pos)) : attrs);
  return eachRun(tr, undefined, (marks, $pos) => withTs(tr, marks, Object.fromEntries(Object.entries(of(marks, $pos)).map(([k, v]) => {
    const prop = k as RunProp, want = norm(prop, v);
    return [prop, same(want, drawn(prop, marks, $pos)) ? null : want];
  }))));
};

// ---- OpenType features: a run's set replaces its style's whole (font-features.md), so a
// change starts from the set the run shows and keeps the others of each run.
function styleFeatures(marks: readonly Mark[], $pos: ResolvedPos): string | null {
  for (const t of styleLayers(marks, $pos).layers) if (t.fontFeatures) return normalizeFeatures(t.fontFeatures);
  return null;
}
const featuresShown = (marks: readonly Mark[], $pos: ResolvedPos) => {
  const own = tsOf(marks).fontFeatures;
  return own != null ? normalizeFeatures(own) : styleFeatures(marks, $pos);
};

/** Each feature tag the selection's runs show, with its value, or undefined where they
 *  differ; a tag no run sets is left out. */
export function shownFeatures(state: EditorState): Map<string, number | undefined> {
  const sets = across(state, undefined, (marks, $pos) => parseFeatures(featuresShown(marks, $pos)));
  const out = new Map<string, number | undefined>();
  for (const tag of new Set(sets.flatMap((m) => [...m.keys()]))) {
    out.set(tag, agreed(sets.map((m) => m.get(tag) ?? null)) ?? undefined);
  }
  return out;
}

/** Sets features (null: the font's default) on every run, keeping each run's others; a set
 *  equal to its styles' drops the run's own. `change` null clears the run's whole set. */
export const setShownFeatures = (change: Record<string, number | null> | null) => ({ tr, dispatch }: CommandProps): boolean => {
  if (!dispatch) return true;
  return eachRun(tr, undefined, (marks, $pos) => {
    return withTs(tr, marks, { fontFeatures: change ? changedFeatures(featuresShown(marks, $pos), change, styleFeatures(marks, $pos)) : null });
  });
};

// ---- Underline: a run's own mark replaces its style's whole line in both formats.

function styleUnderline(marks: readonly Mark[], $pos: ResolvedPos): StyleLine | null {
  for (const t of styleLayers(marks, $pos).layers) if (t.underline != null) return styleLine(t.underline);
  return null;
}
function underlineOf(marks: readonly Mark[], $pos: ResolvedPos): StyleLine | null {
  const own = marks.find((m) => m.type.name === 'underline');
  if (own) return markLine(own.attrs, 'underline');
  return tsOf(marks).noUnderline === true ? null : styleUnderline(marks, $pos);
}

/** The underline the selection shows: its shape ('none' without a line), colour (null:
 *  the text's) and kinds, each '' (shape, colour) or null (kinds) where the runs differ. */
export type ShownLine = { style: LineStyle | 'none' | ''; color: string | null | ''; bold: boolean | null; words: boolean | null };
export function shownUnderline(state: EditorState): ShownLine {
  const lines = across(state, 'underline', underlineOf);
  const field = <T>(read: (l: StyleLine | null) => T, mixed: T) => { const v = agreed(lines.map(read)); return v === undefined ? mixed : v; };
  return {
    style: field((l) => (l ? l.style ?? 'solid' : 'none'), ''),
    color: field((l) => l?.color ?? null, ''),
    bold: field((l) => !!l?.bold, null),
    words: field((l) => !!l?.words, null),
  };
}

// A run's strikethrough: its own mark's, else none where it switches the style's off, else its style's.
function strikeOf(marks: readonly Mark[], $pos: ResolvedPos): StyleLine | null {
  const own = marks.find((m) => m.type.name === 'strike');
  if (own) return markLine(own.attrs, 'strike');
  if (tsOf(marks).noStrike === true) return null;
  for (const t of styleLayers(marks, $pos).layers) if (t.strike != null) return styleLine(t.strike);
  return null;
}

/** Each line shape of the selection's underline or strikethrough: true where every run shows
 *  it, null (mixed) where some do, false where none does. */
export function shownLineShapes(state: EditorState, kind: 'underline' | 'strike'): Record<LineStyle, boolean | null> {
  const shapes = across(state, kind, kind === 'strike' ? strikeOf : underlineOf).map((l) => (l ? l.style ?? 'solid' : null));
  const of = (s: LineStyle) => (shapes.length && shapes.every((x) => x === s) ? true : shapes.includes(s) ? null : false);
  return { solid: of('solid'), double: of('double'), dotted: of('dotted'), dashed: of('dashed'), wavy: of('wavy') };
}

type LineChange = { lineStyle?: LineStyle | null; lineColor?: string | null; lineBold?: boolean | null; lineWords?: boolean | null };

/** Changes the underline each run shows, starting from that line (its own mark's, else its
 *  style's), so a style's colour and kinds stay unless changed; null takes the line off,
 *  with the run's off where a style draws one. A line equal to the style's drops the mark.
 *  `linedOnly` leaves runs without a line as they are. */
export const setShownUnderline = (change: LineChange | null, linedOnly = false) => ({ tr, dispatch }: CommandProps): boolean => {
  if (!dispatch) return true;
  const type = tr.doc.type.schema.marks.underline as MarkType | undefined;
  if (!type) return false;
  return eachRun(tr, 'underline', (marks, $pos) => {
    if (linedOnly && !underlineOf(marks, $pos)) return marks;
    const style = styleUnderline(marks, $pos);
    let out = type.removeFromSet(marks);
    if (!change) return withTs(tr, out, { noUnderline: style ? true : null });
    const base = underlineOf(marks, $pos) ?? {};
    const attrs: Record<string, unknown> = { ...lineMarkAttrs(base, 'underline'), ...change };
    if (attrs.lineStyle === 'solid') attrs.lineStyle = null;
    for (const k of ['lineBold', 'lineWords']) if (attrs[k] !== true) attrs[k] = null;
    if (!style || !same(markLine(attrs, 'underline'), style)) out = type.create(attrs).addToSet(out);
    return withTs(tr, out, { noUnderline: null });
  });
};
