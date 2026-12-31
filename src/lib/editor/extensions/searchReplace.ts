// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { Node as PmNode, Schema } from '@tiptap/pm/model';
import { blockStyleName } from './paragraphStyle';
import { markupView } from '../../storage/markup.svelte';
import { highlightPlugin } from './highlights';
import { HIDDEN_SHOWN, hiddenTextShown, paraHides, runHidden } from './hiddenText';
import { scrollPosIntoView } from './overlay';
import { headingOf, type StyleSheet } from '../../styles/styleSheet';
import { styleSheet } from '../../styles/sheet.svelte';
import { MultiRangeSelection } from '../multiSelection';
import { Fragment, Slice } from '@tiptap/pm/model';
import { EDITING, trackedReplace } from './trackChanges';
import { caseLike } from '../../utils/textCase';
import { formatFeatures, normalizeFeatures, parseFeatures, type FeatureMap } from '../../utils/fontFeatures';

// Find & Replace: highlights all matches (CSS highlights, highlights.ts), navigates and
// replaces via commands.
// Pure editor feature — never touches the document model beyond the actual replacements.

// What a search asks of a match beyond its text, and what a replacement applies to it —
// both dialogs search and replace formatting on its own (LibreOffice's Format… and its
// Paragraph Styles box). With no search term the formatting *is* the search.
export type FormatSpec = {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  style?: string;
  /** A character style the run carries (the `charStyle` mark). */
  charStyle?: string;
  /** The three TextStyle attrs, the rest of what LibreOffice's Format… dialog sets. */
  font?: string;
  sizePt?: number;
  color?: string;
  /** OpenType features in the stored spelling (`smcp`, `-liga`), utils/fontFeatures.ts. */
  features?: string;
};

export const FORMAT_MARKS = ['bold', 'italic', 'underline'] as const;

const markNames = (f?: FormatSpec): string[] => FORMAT_MARKS.filter((m) => f?.[m]);

// The TextStyle attrs a spec asks for, in the attr names the mark carries them under.
function textStyleAttrs(f?: FormatSpec): Record<string, string> {
  const out: Record<string, string> = {};
  if (f?.font) out.fontFamily = f.font;
  if (f?.sizePt) out.fontSize = `${f.sizePt}pt`;
  if (f?.color) out.color = f.color;
  return out;
}

export const hasFormat = (f?: FormatSpec): boolean => !!f && (!!f.style || runFormat(f));

// What narrows a search to runs, as against the paragraph style, which takes whole blocks.
const runFormat = (f?: FormatSpec): boolean =>
  !!f && (!!f.charStyle || !!normalizeFeatures(f.features) || markNames(f).length > 0 || Object.keys(textStyleAttrs(f)).length > 0);

// A feature the run does not name is the font's default: on for these, as text draws them.
const ON_BY_DEFAULT = new Set(['liga', 'clig', 'calt']);
const featureOf = (run: FeatureMap, tag: string) => run.get(tag) ?? (ON_BY_DEFAULT.has(tag) ? 1 : 0);
// One of a pair of number forms replaces the other, as the Character dialog's choice does.
const RIVAL: Record<string, string> = { lnum: 'onum', onum: 'lnum', pnum: 'tnum', tnum: 'pnum' };
function withFeatures(own: unknown, want: string): string | null {
  const m = parseFeatures(own);
  for (const [tag, v] of parseFeatures(want)) {
    if (v && RIVAL[tag]) m.delete(RIVAL[tag]);
    m.set(tag, v);
  }
  return formatFeatures(m);
}

const ptOf = (v: unknown): number | null => {
  const m = /^(-?[\d.]+)\s*(pt|px)?$/.exec(String(v ?? '').trim());
  if (!m) return null;
  const n = parseFloat(m[1]);
  return Number.isFinite(n) ? (m[2] === 'px' ? (n * 72) / 96 : n) : null;
};

const sameColor = (a: unknown, b: string): boolean =>
  String(a ?? '').trim().toLowerCase() === b.trim().toLowerCase();

// Whether one run carries everything the spec asks of it: the marks, and the TextStyle
// attrs compared by value rather than by string (12pt and 12.0pt are one size).
function runMatches(marks: readonly { type: { name: string }; attrs: Record<string, unknown> }[], f: FormatSpec, wanted: string[]): boolean {
  if (!wanted.every((m) => marks.some((k) => k.type.name === m))) return false;
  if (f.charStyle && !marks.some((m) => m.type.name === 'charStyle' && m.attrs.name === f.charStyle)) return false;
  const ts = marks.find((m) => m.type.name === 'textStyle')?.attrs ?? {};
  // A font matches either half of the run's pair.
  if (f.font && ![ts.fontFamily, ts.fontFamilyAsian].some((v) => String(v ?? '').toLowerCase() === f.font!.toLowerCase())) return false;
  if (f.sizePt) {
    const pt = ptOf(ts.fontSize);
    if (pt == null || Math.abs(pt - f.sizePt) > 0.01) return false;
  }
  if (f.color && !sameColor(ts.color, f.color)) return false;
  if (f.features) {
    const run = parseFeatures(ts.fontFeatures);
    for (const [tag, v] of parseFeatures(f.features)) if (featureOf(run, tag) !== v) return false;
  }
  return true;
}

export interface SearchOptions {
  term: string;
  matchCase: boolean;
  wholeWord: boolean;
  useRegex: boolean;
  format?: FormatSpec;
  /** Search only the text selected when this was first set (kept, mapped, while it stays on). */
  inSelection?: boolean;
}
// `groups` is the match's captures, so a regex replacement can expand $1…$9 (LibreOffice's
// syntax; Word has no such thing).
export interface Match { from: number; to: number; groups: string[] }
interface SearchState extends SearchOptions {
  matches: Match[];
  current: number; // index into matches, or -1
  scope: { from: number; to: number } | null;
  deco: DecorationSet;
  currentDeco: DecorationSet;
}

export const searchKey = new PluginKey<SearchState>('searchReplace');
const SET_SEARCH = 'searchReplace/setSearch';
const SET_CURRENT = 'searchReplace/setCurrent';

// Word's special characters, typed in both fields or picked from the bar's menu: ^p a paragraph
// mark, ^l a line break, ^t a tab, ^^ a caret. A pattern takes them too, so an anchor before
// one of those letters is written ^[p].
export const PARA_MARK = '\u2029';
export const LINE_BREAK = '\u000b';
export function expandSpecials(s: string): string {
  return s.replace(/\^([plt^])/g, (_, k: string) => ({ p: PARA_MARK, l: LINE_BREAK, t: '\t', '^': '^' })[k]!);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// What a plain search looks through, as both word processors' Arabic find options do by
// default: harakat, Quranic marks and tatweel are skipped and the alef forms are one letter,
// in the term and in the text alike. A pattern is matched as typed.
const ARABIC_SKIPPED = /[\u0640\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]/;
const ALEF_FORMS = /[\u0622\u0623\u0625\u0671]/g;
export const searchSkips = (ch: string): boolean => ARABIC_SKIPPED.test(ch);
export const foldSearchText = (s: string): string =>
  [...s].filter((c) => !searchSkips(c)).join('').replace(ALEF_FORMS, '\u0627');

// A term of marks alone is searched for as it is.
const folds = (o: SearchOptions): boolean => !o.useRegex && !!foldSearchText(o.term);

export function buildSearchRegex(term: string, matchCase: boolean, wholeWord: boolean, useRegex = false): RegExp | null {
  if (!term) return null;
  // A user pattern is wrapped, not escaped — the whole-word guard then bounds it.
  const pat = useRegex ? (wholeWord ? `(?:${term})` : term) : escapeRegExp(foldSearchText(term) || term);
  const flags = (matchCase ? 'g' : 'gi') + (useRegex ? 'm' : '');
  if (!wholeWord) { try { return new RegExp(pat, flags); } catch { return null; } }
  // \b is ASCII-defined and bounds no Cyrillic or accented word; the lookarounds are its
  // Unicode equivalent (a combining mark continues a word), which needs the u flag.
  try { return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_])${pat}(?![\\p{L}\\p{M}\\p{N}_])`, flags + 'u'); }
  catch {
    try { return new RegExp(`\\b${pat}\\b`, flags); } catch { return null; }
  }
}

// $1…$9 and $& in a replacement, filled from one match's captures. Anything the pattern
// did not capture expands to nothing, as it does in LibreOffice.
export function expandGroups(text: string, groups: string[]): string {
  return text.replace(/\$([1-9]|&)/g, (_, k: string) => (k === '&' ? groups[0] : groups[Number(k)]) ?? '');
}

// All [start, end) char ranges of a global regex in `text`, with each match's captures
// (skips zero-width matches).
export function regexRanges(text: string, re: RegExp): [number, number, string[]][] {
  const out: [number, number, string[]][] = [];
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) { re.lastIndex++; continue; }
    out.push([m.index, m.index + m[0].length, [...m]]);
  }
  return out;
}

// Matches mapped to doc positions. Every textblock is searched on its own concatenated text,
// so matches span runs/marks; only a term holding a paragraph mark (^p) is matched over the
// whole text, the blocks joined by PARA_MARK. A format narrows a text search to the runs
// carrying it; without a term, those runs (or, for a style alone, whole paragraphs) match.
function findMatches(doc: PmNode, re: RegExp | null, format?: FormatSpec, fold = false, crossing = false): Match[] {
  if (!re && !hasFormat(format)) return [];
  const blocks: [node: PmNode, pos: number][] = [];
  doc.descendants((node, pos) => {
    if (node.isTextblock) blocks.push([node, pos]);
    return !node.isTextblock;
  });
  if (crossing) return matchesIn(blocks, re, format, fold, true);
  const known = foundIn(JSON.stringify([re?.source, re?.flags, format, fold, markupView().hideInsertions, hiddenTextShown()]), styleSheet());
  return blocks.flatMap(([node, pos]) => {
    let own = known.get(node);
    if (!own) known.set(node, (own = matchesIn([[node, 0]], re, format, fold, false)));
    return own.map((m) => ({ ...m, from: m.from + pos, to: m.to + pos }));
  });
}

// The last search's matches per block, from the block's own start: a key typed while a search
// stands reads the edited block alone. What a block finds hangs on the search, the view and
// the styles (which hide text), so another of these starts anew.
let found: { search: string; sheet: StyleSheet; blocks: WeakMap<PmNode, Match[]> } | null = null;
function foundIn(search: string, sheet: StyleSheet): WeakMap<PmNode, Match[]> {
  if (found?.search !== search || found.sheet !== sheet) found = { search, sheet, blocks: new WeakMap() };
  return found.blocks;
}

function matchesIn(blocks: [node: PmNode, pos: number][], re: RegExp | null, format: FormatSpec | undefined, fold: boolean, crossing: boolean): Match[] {
  const wanted = markNames(format);
  // Struck text is no text to find or replace, unless the view shows the original.
  const unread = markupView().hideInsertions ? 'insertion' : 'deletion';
  // Hidden text is found only while the formatting marks show it (hiddenText.ts).
  const skipHidden = !hiddenTextShown();
  const matches: Match[] = [];
  let text = '';
  const map: number[] = []; // map[i] = doc position of char i
  const ends: number[] = []; // ends[i] = doc position after char i and the marks it carries
  const ok: boolean[] = []; // ok[i] = char i carries every mark the search asks for
  const run = (s: number, e: number) => {
    const part = text.slice(s, e);
    for (const [a, b, groups] of regexRanges(part, re!)) {
      if (ok.slice(s + a, s + b).some((v) => !v)) continue;
      matches.push({ from: map[s + a], to: ends[s + b - 1], groups });
    }
  };
  let prevEnd = -1;
  for (const [node, pos] of blocks) {
    const styled = !format?.style || blockStyleName(node) === format.style;
    if (!styled && !crossing) continue;
    // The paragraph mark between this block and the one before: from its end to this start.
    if (crossing && prevEnd >= 0) { text += PARA_MARK; map.push(prevEnd); ends.push(pos + 1); ok.push(true); }
    prevEnd = pos + 1 + node.content.size;
    const start = text.length;
    const para = skipHidden && paraHides(node);
    node.forEach((child, offset) => {
      if (child.marks.some((m) => m.type.name === unread)) return;
      if (skipHidden && runHidden(child.marks, para)) return;
      const marked = styled && (!format || runMatches(child.marks, format, wanted));
      if (child.isText) {
        const t = child.text ?? '';
        for (let k = 0; k < t.length; k++) {
          const at = pos + 1 + offset + k;
          // A skipped mark belongs to the letter before it, so a match takes it along.
          if (fold && searchSkips(t[k])) { if (ends.length > start) ends[ends.length - 1] = at + 1; continue; }
          text += fold ? t[k].replace(ALEF_FORMS, '\u0627') : t[k]; map.push(at); ends.push(at + 1); ok.push(marked);
        }
      } else {
        // A line break is ^l; any other inline atom (picture, field) one non-matching slot.
        const br = child.type.name === 'hardBreak';
        text += br ? LINE_BREAK : '\uffff';
        map.push(pos + 1 + offset);
        ends.push(pos + 2 + offset);
        ok.push(br && marked);
      }
    });
    if (crossing) continue;
    if (re) run(start, text.length);
    else if (runFormat(format)) {
      for (let i = start; i < ok.length; i++) {
        if (!ok[i]) continue;
        let j = i;
        while (j < ok.length && ok[j]) j++;
        matches.push({ from: map[i], to: ends[j - 1], groups: [text.slice(i, j)] });
        i = j;
      }
    } else {
      // Style alone: the paragraph itself is the match, empty ones included.
      matches.push({ from: pos + 1, to: pos + 1 + node.content.size, groups: [text.slice(start)] });
    }
  }
  if (crossing && re) run(0, text.length);
  return matches;
}

// The search the options ask for, limited to the scope when there is one.
function search(doc: PmNode, o: SearchOptions, scope: { from: number; to: number } | null): Match[] {
  const term = expandSpecials(o.term);
  const found = findMatches(doc, buildSearchRegex(term, o.matchCase, o.wholeWord, o.useRegex), o.format, folds(o), term.includes(PARA_MARK));
  return scope ? found.filter((m) => m.from >= scope.from && m.to <= scope.to) : found;
}

/** Every match of a search in `doc`, as the plugin finds them (a header or footer's). */
export const searchDoc = (doc: PmNode, o: SearchOptions): Match[] => search(doc, o, null);

// A replacement's own formatting, applied over the range it landed in.
export function applyFormat(tr: Transaction, schema: Schema, from: number, to: number, fmt: FormatSpec, sheet: StyleSheet): void {
  for (const name of markNames(fmt)) {
    const type = schema.marks[name];
    if (type) tr.addMark(from, to, type.create());
  }
  // TextStyle carries font, size and colour together, and a mark of one type replaces
  // the mark of that type whole — so each run's own attrs are the base of the new one.
  const patch = textStyleAttrs(fmt);
  const feats = normalizeFeatures(fmt.features);
  const ts = schema.marks.textStyle;
  if (ts && (Object.keys(patch).length || feats)) {
    const runs: { from: number; to: number; attrs: Record<string, unknown> }[] = [];
    tr.doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isText) return true;
      const own = node.marks.find((m) => m.type === ts)?.attrs ?? {};
      runs.push({
        from: Math.max(pos, from),
        to: Math.min(pos + node.nodeSize, to),
        attrs: { ...own, ...patch, ...(feats ? { fontFeatures: withFeatures(own.fontFeatures, feats) } : {}) },
      });
      return false;
    });
    for (const run of runs) if (run.to > run.from) tr.addMark(run.from, run.to, ts.create(run.attrs));
  }
  if (!fmt.style) return;
  // A heading style also switches the node type, as setParagraphStyle does; anything
  // else turns a heading back into a paragraph.
  const made = headingOf(sheet, fmt.style);
  const type = made && schema.nodes.heading ? schema.nodes.heading : schema.nodes.paragraph;
  const blocks: { pos: number; node: PmNode }[] = [];
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true;
    if (node.type.name === 'paragraph' || node.type.name === 'heading') blocks.push({ pos, node });
    return false;
  });
  for (const b of blocks) {
    tr.setNodeMarkup(b.pos, type, { ...b.node.attrs, styleName: fmt.style, ...made });
  }
}

function buildDeco(doc: PmNode, matches: Match[]): DecorationSet {
  if (!matches.length) return DecorationSet.empty;
  return DecorationSet.create(doc, matches.map((m) => Decoration.inline(m.from, m.to, { class: 'search-match' })));
}

function currentDeco(doc: PmNode, matches: Match[], current: number): DecorationSet {
  const m = matches[current];
  return m ? DecorationSet.create(doc, [Decoration.inline(m.from, m.to, { class: 'search-match-current' })]) : DecorationSet.empty;
}

// First match at/after the cursor (wraps to the first match), or -1 when none.
function pickCurrent(matches: Match[], selFrom: number): number {
  if (!matches.length) return -1;
  const i = matches.findIndex(m => m.from >= selFrom);
  return i === -1 ? 0 : i;
}

const EMPTY: SearchState = { term: '', matchCase: false, wholeWord: false, useRegex: false, format: {}, matches: [], current: -1, scope: null, deco: DecorationSet.empty, currentDeco: DecorationSet.empty };

// Match count + current index for the toolbar UI (FindReplaceBar.svelte).
export function getSearchState(state: EditorState): { count: number; current: number; term: string } {
  const s = searchKey.getState(state);
  return { count: s?.matches.length ?? 0, current: s?.current ?? -1, term: s?.term ?? '' };
}

// Every match's range and the current one, for the navigator's results list.
export function searchMatches(state: EditorState): { matches: readonly { from: number; to: number }[]; current: number } {
  const s = searchKey.getState(state);
  return { matches: s?.matches ?? [], current: s?.current ?? -1 };
}

// ProseMirror scrolls a selection into view only while the editor owns the DOM selection,
// and the find bar keeps the focus in its input — so the match is scrolled here.
function scrollTo(view: EditorView, pos: number): void {
  scrollPosIntoView(view, Math.min(pos, view.state.doc.content.size));
}

function moveCurrent(state: EditorState, dispatch: ((tr: Transaction) => void) | undefined, view: EditorView, dir: 1 | -1): boolean {
  const s = searchKey.getState(state);
  if (!s || !s.matches.length) return false;
  const n = s.matches.length;
  return goToMatch(state, dispatch, view, s.current < 0 ? (dir > 0 ? 0 : n - 1) : (s.current + dir + n) % n);
}

function goToMatch(state: EditorState, dispatch: ((tr: Transaction) => void) | undefined, view: EditorView, idx: number): boolean {
  const m = searchKey.getState(state)?.matches[idx];
  if (!m) return false;
  if (dispatch) {
    const tr = state.tr.setMeta(SET_CURRENT, idx);
    tr.setSelection(TextSelection.create(tr.doc, m.from, m.to));
    tr.scrollIntoView();
    dispatch(tr);
    scrollTo(view, m.from);
  }
  return true;
}

// One match rewritten in `tr`, returning the position the replacement ends at. An empty
// replacement text with a format keeps the text: that is how both dialogs reformat a
// document without retyping it. With an `author` the replacement is recorded as theirs
// (a closed header or footer, which has no recording plugin of its own).
function replaceOne(
  tr: Transaction,
  doc: PmNode,
  m: Match,
  text: string,
  search: Pick<SearchOptions, 'term' | 'matchCase' | 'useRegex'>,
  format: FormatSpec | undefined,
  sheet: StyleSheet,
  author?: string,
): number {
  const schema = doc.type.schema;
  const expanded = expandSpecials(text);
  // Found in other capitals than those searched for, the replacement takes them, as in Word.
  const found = doc.textBetween(m.from, m.to);
  const out = search.useRegex ? expandGroups(expanded, m.groups)
    : search.matchCase || !found || found === search.term ? expanded
    : caseLike(found, expanded, (doc.resolve(m.from).parent.attrs.lang as string | null) ?? undefined);
  // The match as it stands in `tr` (an earlier replacement may have split blocks before it).
  let from = tr.mapping.map(m.from, 1);
  let to = tr.mapping.map(m.to, -1);
  if (out || !hasFormat(format)) {
    // Marks of the first matched char (resolving at m.from would read the
    // boundary before the match, i.e. the preceding run's formatting).
    const marks = doc.resolve(Math.min(m.from + 1, m.to)).marks();
    if (author) {
      const start = tr.steps.length;
      trackedReplace(tr, from, to, out ? replacementSlice(schema, out, marks) : null, author);
      const map = tr.mapping.slice(start);
      [from, to] = [map.map(to, -1), map.map(to, 1)];
    } else {
      tr.delete(from, to);
      to = insertSpecial(tr, schema, from, out, marks);
    }
  }
  if (format) applyFormat(tr, schema, from, to, format, sheet);
  return to;
}

// The replacement as a slice: text and line breaks, a paragraph mark closing one block
// and opening the next.
function replacementSlice(schema: Schema, out: string, marks: readonly import('@tiptap/pm/model').Mark[]): Slice {
  const line = (s: string) => s.split(/(\u000b)/).flatMap((p) =>
    p === LINE_BREAK ? (schema.nodes.hardBreak ? [schema.nodes.hardBreak.create()] : []) : p ? [schema.text(p, marks)] : []);
  const paras = out.split(PARA_MARK);
  if (paras.length === 1) return new Slice(Fragment.from(line(out)), 0, 0);
  return new Slice(Fragment.from(paras.map((p) => schema.nodes.paragraph.create(null, line(p)))), 1, 1);
}

/** Every match replaced in `tr` from the last one back, recorded as `author`'s if one is given. */
export function replaceMatches(tr: Transaction, doc: PmNode, matches: readonly Match[], text: string, search: Pick<SearchOptions, 'term' | 'matchCase' | 'useRegex'>, format: FormatSpec | undefined, sheet: StyleSheet, author?: string): void {
  for (let i = matches.length - 1; i >= 0; i--) replaceOne(tr, doc, matches[i], text, search, format, sheet, author);
}

// Text with paragraph marks and line breaks inserted at `pos`: a mark splits the block, a line
// break is a hardBreak. Returns the position after it.
function insertSpecial(tr: Transaction, schema: Schema, pos: number, out: string, marks: readonly import('@tiptap/pm/model').Mark[]): number {
  for (const piece of out.split(/(\u2029|\u000b)/)) {
    if (piece === PARA_MARK) { tr.split(pos); pos += 2; }
    else if (piece === LINE_BREAK) {
      const br = schema.nodes.hardBreak;
      if (br) { tr.insert(pos, br.create()); pos += 1; }
    } else if (piece) { tr.insert(pos, schema.text(piece, marks)); pos += piece.length; }
  }
  return pos;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    searchReplace: {
      setSearch: (opts: SearchOptions) => ReturnType;
      findNext: () => ReturnType;
      findPrevious: () => ReturnType;
      goToMatch: (index: number) => ReturnType;
      selectAllMatches: () => ReturnType;
      scrollToCurrent: () => ReturnType;
      replaceCurrent: (text: string, format?: FormatSpec) => ReturnType;
      replaceAll: (text: string, format?: FormatSpec) => ReturnType;
      clearSearch: () => ReturnType;
    };
  }
}

export const SearchReplace = Extension.create<{ sheet: () => StyleSheet }>({
  name: 'searchReplace',

  addOptions() {
    return { sheet: () => ({ paragraph: {}, character: {}, table: {}, list: {} }) };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<SearchState>({
        key: searchKey,
        state: {
          init: () => EMPTY,
          apply(tr: Transaction, old: SearchState, _oldState: EditorState, newState: EditorState): SearchState {
            const set = tr.getMeta(SET_SEARCH) as SearchOptions | undefined;
            if (set) {
              // The scope is the selection when "in selection" is switched on, kept after that.
              const sel = newState.selection;
              const scope = !set.inSelection ? null : old.scope ?? (sel.empty ? null : { from: sel.from, to: sel.to });
              const matches = search(newState.doc, set, scope);
              const current = pickCurrent(matches, newState.selection.from);
              return { ...set, scope, matches, current, deco: buildDeco(newState.doc, matches), currentDeco: currentDeco(newState.doc, matches, current) };
            }
            const cur = tr.getMeta(SET_CURRENT) as number | undefined;
            if (cur !== undefined) return { ...old, current: cur, currentDeco: currentDeco(newState.doc, old.matches, cur) };
            if ((tr.docChanged || tr.getMeta(HIDDEN_SHOWN)) && (old.term || hasFormat(old.format))) {
              const scope = old.scope && { from: tr.mapping.map(old.scope.from, -1), to: tr.mapping.map(old.scope.to, 1) };
              const matches = search(newState.doc, old, scope);
              const current = pickCurrent(matches, newState.selection.from);
              return { ...old, scope, matches, current, deco: buildDeco(newState.doc, matches), currentDeco: currentDeco(newState.doc, matches, current) };
            }
            if (tr.docChanged && old.scope) return { ...old, scope: { from: tr.mapping.map(old.scope.from, -1), to: tr.mapping.map(old.scope.to, 1) } };
            return old;
          },
        },
      }),
      highlightPlugin('search-match', (state) => searchKey.getState(state)?.deco),
      highlightPlugin('search-match-current', (state) => searchKey.getState(state)?.currentDeco, 1),
      // Select All's ranges, whose DOM selection is hidden (multiSelection.ts).
      highlightPlugin('search-selected', (state) => {
        const sel = state.selection;
        return sel instanceof MultiRangeSelection
          ? DecorationSet.create(state.doc, sel.ranges.map((r) => Decoration.inline(r.$from.pos, r.$to.pos, { class: 'search-selected' })))
          : null;
      }, 2),
    ];
  },

  addCommands() {
    return {
      setSearch: (opts: SearchOptions) => ({ state, dispatch }) => {
        if (dispatch) dispatch(state.tr.setMeta(SET_SEARCH, opts));
        return true;
      },
      findNext: () => ({ state, dispatch, view }) => moveCurrent(state, dispatch, view, 1),
      findPrevious: () => ({ state, dispatch, view }) => moveCurrent(state, dispatch, view, -1),
      goToMatch: (index: number) => ({ state, dispatch, view }) => goToMatch(state, dispatch, view, index),
      // Every match selected at once, so a format applied next lands on each of them.
      selectAllMatches: () => ({ state, dispatch, view }) => {
        const s = searchKey.getState(state);
        const sel = s && MultiRangeSelection.of(state.doc, s.matches.map((m) => [m.from, m.to] as const));
        if (!sel) return false;
        if (dispatch) {
          dispatch(state.tr.setSelection(sel));
          scrollTo(view, sel.from);
        }
        return true;
      },
      scrollToCurrent: () => ({ state, dispatch, view }) => {
        const s = searchKey.getState(state);
        if (!s || s.current < 0) return false;
        const m = s.matches[s.current];
        if (dispatch) {
          dispatch(state.tr.setSelection(TextSelection.create(state.doc, m.from, m.to)).scrollIntoView());
          scrollTo(view, m.from);
        }
        return true;
      },
      replaceCurrent: (text: string, format?: FormatSpec) => ({ state, dispatch, view }) => {
        const s = searchKey.getState(state);
        if (!s || s.current < 0 || !s.matches.length) return false;
        const m = s.matches[s.current];
        if (dispatch) {
          const tr = state.tr;
          const end = replaceOne(tr, state.doc, m, text, s, format, this.options.sheet());
          // Land the cursor after the replacement so the recompute picks the next match.
          tr.setSelection(TextSelection.create(tr.doc, end));
          tr.scrollIntoView();
          dispatch(tr.setMeta(EDITING, true));
          scrollTo(view, end);
        }
        return true;
      },
      replaceAll: (text: string, format?: FormatSpec) => ({ state, dispatch }) => {
        const s = searchKey.getState(state);
        if (!s || !s.matches.length) return false;
        if (dispatch) {
          const tr = state.tr;
          // Reverse order so earlier positions stay valid as we splice.
          replaceMatches(tr, state.doc, s.matches, text, s, format, this.options.sheet());
          dispatch(tr.setMeta(EDITING, true));
        }
        return true;
      },
      clearSearch: () => ({ state, dispatch }) => {
        const s = searchKey.getState(state);
        if (dispatch) dispatch(state.tr.setMeta(SET_SEARCH, { term: '', inSelection: false, matchCase: s?.matchCase ?? false, wholeWord: s?.wholeWord ?? false, useRegex: s?.useRegex ?? false }));
        return true;
      },
    };
  },
});
