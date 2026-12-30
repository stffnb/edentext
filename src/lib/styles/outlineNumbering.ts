// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Chapter numbering: the automatic label in front of every heading, LibreOffice's
// Tools ▸ Heading Numbering and Word's multilevel list bound to the heading styles.
// One definition per document, level 1 first (ODF text:outline-style).

import { chainLevels, chainOf, chainParts, ownChain, type OrderedTypeDef } from '../utils/orderedListTypes';
import type { TextProps } from './styleSheet';
import { isSymbolFont } from '../utils/symbolFonts';
import { levelCentred, restartLevel } from '../utils/docxLevel';

// The list formats, CJK ones included: WPS numbers chapters 一、二、三 by default.
export type OutlineFormat = Exclude<OrderedTypeDef['numFormat'], ''>;

export type OutlineLevel = {
  // 'none' = this level is unnumbered, which is how both products switch a level off.
  format: OutlineFormat | 'none';
  prefix: string;
  suffix: string;
  // How many levels the label shows: 1 → "2", 3 → "2.1.4" (ODF text:display-levels). 0 → no
  // number, the label being the prefix and suffix; a level with a format still counts.
  displayLevels: number;
  // Which levels those are and what stands between them, where not the last ones with dots.
  numChain?: string;
  start: number;
  // Every number of this level's label in digits, whatever its level counts in (w:isLgl).
  legal?: boolean;
  // On the first level of a further list: the name of its ODF list style.
  listName?: string;
  // The character style the label takes, where the file names one.
  charStyle?: string | null;
  // That style resolved, plus Word's w:lvl/w:rPr, which names no style: a chapter
  // number is often set in a size and colour of its own.
  labelText?: TextProps | null;
  // Where the two products put label and title, cm from the text margin: the
  // paragraph's indent, its first line relative to that (negative hangs the label
  // out of it) and the stop the label's tab runs to.
  indentCm?: number;
  firstIndentCm?: number;
  tabCm?: number | null;
  // The label ends where a left one starts (w:lvlJc); a centred one rides in `docx` (labelAlignOf).
  labelAlign?: 'right';
  // What the DOCX level said that nothing here shows (utils/docxLevel.ts).
  docx?: string;
};

// Past the chapters' ten levels, ten more for each further list that headings count in by their
// style ("Appendix A", "A.1"): level 11 is the first level of the first such list.
export type OutlineNumbering = OutlineLevel[];

export const MAX_OUTLINE_LEVELS = 10;
/** Further lists beside the chapters': a level stays a number of two digits. */
export const MAX_FURTHER_LISTS = 8;

/** The levels before the list a level belongs to: 0 for the chapters' own ten. */
export const listBase = (level: number): number => Math.floor((level - 1) / MAX_OUTLINE_LEVELS) * MAX_OUTLINE_LEVELS;

/** The numbering list by list, the chapters' first; a list without a label is null. */
export function outlineLists(outline: OutlineNumbering | null | undefined): (OutlineNumbering | null)[] {
  const lists = Array.from({ length: Math.max(1, Math.ceil((outline?.length ?? 0) / MAX_OUTLINE_LEVELS)) }, (_, i) =>
    (outline ?? []).slice(i * MAX_OUTLINE_LEVELS, (i + 1) * MAX_OUTLINE_LEVELS));
  return lists.map((l) => (outlineIsEmpty(l) ? null : l));
}

/** The reverse of `outlineLists`; null where nothing is numbered. */
export function joinOutline(lists: (OutlineNumbering | null)[]): OutlineNumbering | null {
  const out = lists.flatMap((l) => Array.from({ length: MAX_OUTLINE_LEVELS }, (_, i) => l?.[i] ?? { ...DEFAULT_OUTLINE_LEVEL }));
  while (out.length && !showsLabel(out[out.length - 1])) out.pop();
  return out.length ? out : null;
}

/** The numbering with the list `level` belongs to replaced, the others as they were. */
export function withOutlineList(outline: OutlineNumbering | null | undefined, list: OutlineNumbering | null, level = 1): OutlineNumbering | null {
  const lists = outlineLists(outline);
  lists[listBase(level) / MAX_OUTLINE_LEVELS] = list;
  return joinOutline(Array.from(lists, (l) => l ?? null));
}

export const DEFAULT_OUTLINE_LEVEL: OutlineLevel = {
  format: 'none', prefix: '', suffix: '', displayLevels: 1, start: 1,
};

// 1 / 1.1 / 1.1.1: every level decimal, showing its parents, a space before the title.
export function decimalOutline(): OutlineNumbering {
  return Array.from({ length: MAX_OUTLINE_LEVELS }, (_, i) => ({
    format: '1', prefix: '', suffix: ' ', displayLevels: i + 1, start: 1,
  }));
}

// I. / A. / 1. / a) / (1) / (a) / (i): the classic outline, each level on its own.
const OUTLINE_LEVELS: [OutlineFormat, string, string][] = [
  ['I', '', '.'], ['A', '', '.'], ['1', '', '.'], ['a', '', ')'], ['1', '(', ')'], ['a', '(', ')'], ['i', '(', ')'],
];
export function romanOutline(): OutlineNumbering {
  return Array.from({ length: MAX_OUTLINE_LEVELS }, (_, i) => {
    const [format, prefix, suffix] = OUTLINE_LEVELS[Math.min(i, OUTLINE_LEVELS.length - 1)];
    return { format, prefix, suffix: `${suffix} `, displayLevels: 1, start: 1 };
  });
}

// "Chapter 1" / 第1章 on the top level only; the words come from the UI language.
export function chapterOutline({ before, after }: { before: string; after: string }): OutlineNumbering {
  return [{ format: '1', prefix: before, suffix: `${after} `, displayLevels: 1, start: 1 }];
}

export function outlineLevelAt(outline: OutlineNumbering | null | undefined, level: number): OutlineLevel | null {
  const l = outline?.[level - 1];
  return l && showsLabel(l) ? l : null;
}

/** Whether a level sets a label, if only a fixed text, and its place in front of the title. */
export const showsLabel = (l: OutlineLevel | null | undefined): boolean => !!l && (l.format !== 'none' || l.displayLevels === 0);

/** Whether a level's label is a bullet: one sign in place of a number. Contents entries,
 *  references and chapter fields leave it out, as they do a list's. */
export function isBulletLabel(l: OutlineLevel | null | undefined): boolean {
  if (!l || l.format !== 'none' || l.displayLevels !== 0) return false;
  const sign = (l.prefix + l.suffix).trim();
  return [...sign.replace(/\ufe0f/g, '')].length === 1 && !/[\p{L}\p{N}]/u.test(sign);
}

/** A bullet level as the label it draws, without the symbol font its sign needed. */
export function bulletLabel(sign: string, labelText: TextProps | null): Pick<OutlineLevel, 'format' | 'prefix' | 'displayLevels' | 'labelText'> {
  const { fontFamily, ...rest } = labelText ?? {};
  const text = isSymbolFont(fontFamily) ? rest : labelText ?? {};
  return { format: 'none', prefix: sign, displayLevels: 0, labelText: Object.keys(text).length ? text : undefined };
}

/** Which part of the label stands at the level's first line, where not its start. */
export const labelAlignOf = (l: OutlineLevel | null | undefined): 'right' | 'center' | null =>
  l?.labelAlign ?? (levelCentred(l?.docx) ? 'center' : null);
/** The same as drawn: a centred label whose text follows it without a tab stands as a left one. */
export const drawnLabelAlign = (l: OutlineLevel | null | undefined): 'right' | 'center' | null =>
  l?.labelAlign ?? (l?.tabCm != null && l.tabCm > (l.indentCm ?? 0) + (l.firstIndentCm ?? 0) ? labelAlignOf(l) : null);

/** The level a heading counts on: its own, `numLevel` where it states another; 0 = unnumbered. */
export function numberingLevel(attrs: Record<string, unknown> | null | undefined): number {
  const own = attrs?.numLevel;
  return typeof own === 'number' ? own : Math.min(MAX_OUTLINE_LEVELS, Math.max(1, Number(attrs?.level) || 1));
}

/** What a heading put on another level (`by` levels down) keeps of its `numLevel`: that it has
 *  no number, or its place in a further list, where that has the level. */
export function keptNumLevel(attrs: Record<string, unknown>, by = 0, outline?: OutlineNumbering | null): number | null {
  const own = attrs.numLevel;
  if (typeof own !== 'number' || (own > 0 && own <= MAX_OUTLINE_LEVELS)) return null;
  return !own || (listBase(own + by) === listBase(own) && outlineLevelAt(outline, own + by)) ? own && own + by : null;
}

/** The attribute an importer sets on a heading of `level` that counts on `counts`. */
export const numLevelFor = (outline: OutlineNumbering | null | undefined, level: number, counts: number): number | null =>
  (counts === level || (!counts && !outlineLevelAt(outline, level)) ? null : counts);

export function outlineIsEmpty(outline: OutlineNumbering | null | undefined): boolean {
  return !outline?.some(showsLabel);
}

// The lists' counter styles (editor.css), plus capitals for upper Cyrillic chapters.
export const CSS_STYLE: Record<OutlineFormat, string> = {
  '1': 'decimal', a: 'lower-alpha', A: 'upper-alpha', i: 'lower-roman', I: 'upper-roman',
  '一, 二, 三, ...': 'simp-chinese-informal', '壹, 贰, 叁, ...': 'simp-chinese-formal',
  '甲, 乙, 丙, ...': 'edt-stem', '①, ②, ③, ...': 'edt-circled',
  'ア, イ, ウ, ...': 'edt-aiueo', 'イ, ロ, ハ, ...': 'edt-iroha',
  '가, 나, 다, ...': 'edt-hangul', 'ㄱ, ㄴ, ㄷ, ...': 'edt-hangul-consonant',
  '일, 이, 삼, ...': 'edt-korean-counting', '하나, 둘, 셋, ...': 'edt-korean-legal',
  '01, 02, 03, ...': 'decimal-leading-zero', '001, 002, 003, ...': 'edt-zero-3',
  '0001, 0002, 0003, ...': 'edt-zero-4', '00001, 00002, 00003, ...': 'edt-zero-5',
  aa: 'edt-alpha-sync', AA: 'edt-upper-alpha-sync',
  '١, ٢, ٣, ...': 'arabic-indic', 'أ, ب, ت, ...': 'edt-arabic-alpha', 'ا, ب, ج, ...': 'edt-arabic-abjad',
  'а, б, .., аа, аб, ... (ru)': 'edt-cyrillic', 'А, Б, .., Аа, Аб, ... (ru)': 'edt-upper-cyrillic',
  'а, б, .., аа, бб, ... (ru)': 'edt-cyrillic-sync', 'А, Б, .., Аа, Бб, ... (ru)': 'edt-upper-cyrillic-sync',
};

// The levels a numbered level's label shows; one switched off in the middle of a chain
// contributes nothing, as in both products — "1..3" is never rendered.
function shownLevels<T>(outline: OutlineNumbering, level: number, own: OutlineLevel, at: (l: number, format: OutlineFormat) => T): (T | string)[] {
  const base = listBase(level), depth = level - base;
  return chainParts(ownChain(own.numChain, depth) ?? chainOf(Math.max(1, depth - Math.max(1, own.displayLevels) + 1), depth), (l) => {
    const format = outline[base + l - 1]?.format;
    return !format || format === 'none' ? null : at(base + l, own.legal ? '1' : format);
  });
}

/** What a file's label text makes of a level: how many levels it shows, and which where
 *  those are not simply the last ones numbered. `above`: the levels read before it. */
export function chainLook(chain: string | null, level: number, above: OutlineNumbering): Pick<OutlineLevel, 'displayLevels' | 'numChain'> {
  const own = ownChain(chain, level);
  const levels = chainLevels(chain ?? '');
  if (!own) return { displayLevels: Math.max(1, levels.length) };
  const from = Math.min(...levels);
  const numbered = Array.from({ length: level - from + 1 }, (_, i) => from + i).filter((l) => l === level || above[l - 1]?.format !== 'none');
  return own === chainOf(from, level) || own === numbered.map((l) => `%${l}%`).join('.')
    ? { displayLevels: level - from + 1 } : { displayLevels: levels.length, numChain: own };
}

const COUNTER = (level: number, boxed = false) => `edt-${boxed ? 'box-' : ''}outline-${level}`;
const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

// A heading in a list item (it shows the list's label) is not part of the chapter count, one
// in a table cell is. The headings in text boxes have a count of their own, as in LibreOffice.
/** A text box, on the live page and in the vector PDF's. */
export const TEXT_BOX = ':is(.textbox-node, [data-textbox])';
// The headings counting on a level; the attribute adds nothing to the selector's weight.
const HEADINGS = Array.from({ length: MAX_OUTLINE_LEVELS }, (_, i) => `h${i + 1}`).join(', ');
const counting = (level: number) => (level > MAX_OUTLINE_LEVELS ? `:is(${HEADINGS}):where([data-num-level="${level}"])`
  : `:is(h${level}:where(:not([data-num-level])), :is(${HEADINGS}):where([data-num-level="${level}"]))`);
const LOOSE = `:not(:is(li, ${TEXT_BOX}) *)`;
// A list item around the box says nothing about the headings in it.
const BOXED = `:not(${TEXT_BOX} li *)`;

// The label a heading shows, as the parts of a CSS `content` value. The parent levels a
// display-levels chain shows are joined by '.', or as the level itself says. What follows
// it is the level's tab or the suffix's own space; without either, nothing, as in both files.
function labelContent(outline: OutlineNumbering, level: number, boxed: boolean): string | null {
  const own = outlineLevelAt(outline, level);
  if (!own) return null;
  // No-break spaces: a trailing one hangs at the end of the label's box and would take
  // the gap the file puts between label and title out of the measurement.
  const gap = (s: string) => quote(s.replace(/ /g, '\u00a0'));
  if (own.displayLevels === 0) return gap(own.prefix + own.suffix);
  const parts = shownLevels(outline, level, own, (l, format) => ({ counter: `counter(${COUNTER(l, boxed)}, ${CSS_STYLE[format]})` }))
    .map((p) => (typeof p === 'string' ? gap(p) : p.counter));
  if (!parts.length) return null;
  return [own.prefix ? gap(own.prefix) : '', ...parts, gap(own.suffix || (own.tabCm != null && !drawnLabelAlign(own) ? ' ' : ''))]
    .filter(Boolean).join(' ');
}

// Whether a heading of `by` restarts the deeper level `l`: one may count on over it (w:lvlRestart).
const restartedBy = (outline: OutlineNumbering, l: number, by: number): boolean =>
  listBase(l) === listBase(by) && by - listBase(by) <= restartLevel(outline[l - 1]?.docx, l - listBase(l));

/** Counts a heading of `level` in `counts`, the number in force per level, and returns the
 *  levels above it that no heading had yet: each stands at its start from here on, and the
 *  next heading there counts on (5 → 5.1.1 → 5.2). */
export function countHeading(outline: OutlineNumbering, counts: number[], level: number): number[] {
  const start = (l: number) => outline[l - 1]?.start ?? 1;
  const opened: number[] = [];
  for (let l = listBase(level) + 1; l < level; l++) if (counts[l - 1] == null) { counts[l - 1] = start(l); opened.push(l); }
  counts[level - 1] = counts[level - 1] == null ? start(level) : counts[level - 1] + 1;
  for (let l = level + 1; l <= counts.length; l++) if (restartedBy(outline, l, level)) delete counts[l - 1];
  return opened;
}

/** `numLevelFor` each heading of a Word-like file, where one without a number stands outside
 *  the count: on a level without labels it says so only where counting it would show. */
export function numLevelsFor(outline: OutlineNumbering | null | undefined, headings: { level: number; counts: number }[]): (number | null)[] {
  const force: number[] = [];
  return headings.map(({ level, counts }) => {
    if (!outline) return null;
    if (counts) { countHeading(outline, force, counts); return numLevelFor(outline, level, counts); }
    if (outlineLevelAt(outline, level)) return 0;
    const after = [...force], opened = countHeading(outline, after, level);
    return opened.some((l) => outlineLevelAt(outline, l)) || force.some((n, i) => i >= level && n != null && after[i] == null) ? 0 : null;
  });
}

/** The property a heading that skips levels carries them in. */
export const openedProperty = (boxed: boolean) => `--${boxed ? 'box-' : ''}outline-opened`;

/** The levels `countHeading` opened, as the `counter-set` pairs the page's rule takes in. */
export function openedCounters(outline: OutlineNumbering, opened: number[], boxed: boolean): string {
  return opened.filter((l) => outline[l - 1] && outline[l - 1].format !== 'none').map((l) => `${COUNTER(l, boxed)} ${outline[l - 1].start ?? 1}`).join(' ');
}

// The plain-text label — what the contents entry and the chapter field show, where the
// browser's counters are not available. `counts` holds the number in force per level.
export function outlineLabel(
  outline: OutlineNumbering | null | undefined, level: number, counts: readonly number[],
  ordinal: (n: number, format: OutlineFormat) => string,
): string {
  if (!outline) return '';
  const own = outlineLevelAt(outline, level);
  if (!own) return '';
  if (own.displayLevels === 0) return own.prefix + own.suffix;
  const parts = shownLevels(outline, level, own, (l, format) => ordinal(counts[l - 1] ?? outline[l - 1].start, format));
  if (!parts.length) return '';
  return `${own.prefix}${parts.join('')}${own.suffix || (own.tabCm != null ? ' ' : '')}`;
}

/** What stands for the tab after a level's label where label and title run on as text. */
export const tabGap = (l: OutlineLevel | null | undefined): string => (l?.tabCm != null && !/\s$/.test(l.suffix || ' ') ? ' ' : '');

/** A level's edit in the dialog. A number chosen for a level without one gets a space after
 *  it, as does a text set after that space and a label losing its tab. */
export function editedLevel(level: OutlineLevel, patch: Partial<OutlineLevel>): OutlineLevel {
  const next = { ...level, ...patch };
  for (const key of Object.keys(patch) as (keyof OutlineLevel)[]) if (patch[key] === undefined) delete next[key];
  if (!('start' in patch)) delete next.docx;
  const first = !showsLabel(level) && showsLabel(next) && !next.suffix;
  const afterSpace = level.suffix === ' ' && !!patch.suffix?.trim();
  if (next.tabCm == null && (first || level.tabCm != null || afterSpace)) next.suffix = `${afterSpace ? next.suffix.trim() : next.suffix.trimEnd()} `;
  return next;
}

const cm = (v: number) => `${Math.round(v * 1000) / 1000}cm`;

// The counters that draw the labels. A heading increments its own level and resets every
// deeper one it restarts, which is what makes 2.1.4 restart at every new chapter.
export function outlineCss(
  outline: OutlineNumbering | null | undefined,
  labelDecls: (t: TextProps) => string[] = () => [],
): string {
  if (outlineIsEmpty(outline)) return '';
  const levels = outline!;
  const rules: string[] = [];
  const resets = [false, true].flatMap((boxed) => levels
    .map((l, i) => (l.format === 'none' ? '' : `${COUNTER(i + 1, boxed)} ${Math.max(0, (l.start ?? 1) - 1)}`)))
    .filter(Boolean).join(' ');
  if (resets) rules.push(`.paper .tiptap {\n  counter-reset: ${resets};\n}`);
  for (let level = 1; level <= levels.length; level++) {
    const own = levels[level - 1];
    if (!own || !showsLabel(own)) continue;
    const head = `.paper .tiptap ${counting(level)}${LOOSE}`, drawn = `.paper .tiptap ${TEXT_BOX} ${counting(level)}${BOXED}`;
    for (const boxed of [false, true]) {
      const deeper = levels
        .map((l, i) => (i + 1 > level && l.format !== 'none' && restartedBy(levels, i + 1, level) ? `${COUNTER(i + 1, boxed)} ${Math.max(0, (l.start ?? 1) - 1)}` : ''))
        .filter(Boolean).join(' ');
      // counter-set, not -reset: a reset on a later sibling opens a counter of its own that
      // the headings after it do not increment (probed in Chromium), a set rewinds theirs.
      const count = own.format === 'none' ? [] : [`counter-increment: ${COUNTER(level, boxed)}`];
      // Before them the levels a heading skips (outline.ts puts the property on it).
      if (level - listBase(level) > 1 && own.format !== 'none') count.push(`counter-set: var(${openedProperty(boxed)}${deeper ? ',' : ', none'}) ${deeper}`.trimEnd());
      else if (deeper) count.push(`counter-set: ${deeper}`);
      if (count.length) rules.push(`${boxed ? drawn : head} {\n  ${count.join(';\n  ')};\n}`);
    }
    const block: string[] = [];
    // The label hangs out of the paragraph's indent, so a title that wraps lines up
    // under itself — plus the section inset, which .tiptap's padding can't draw.
    const indent = own.indentCm ?? 0;
    const first = own.firstIndentCm ?? 0;
    if (indent) block.push(`margin-inline-start: calc(var(--sec-inset-start, 0px) + ${cm(indent)} + var(--box-hang, 0px))`, `--ind: ${cm(indent)}`);
    if (first) block.push(`text-indent: ${cm(first)}`, `--indent-first: ${cm(first)}`);
    if (block.length) rules.push(`${head}, ${drawn} {\n  ${block.join(';\n  ')};\n}`);

    const [content, boxContent] = [false, true].map((boxed) => labelContent(levels, level, boxed));
    if (!content) continue;
    // An inline block, so a label set larger than its heading grows the line the way
    // both products grow it; its min width is the tab the label is followed by, which
    // a label wider than the stop simply overruns.
    // text-indent inherits, and an inline block applies it to its own first line: the
    // hanging indent below would shrink the label's box by exactly what it hangs it out.
    // So does text-align, which would move the label within its room in a centred line.
    const label = [`content: ${content}`, 'white-space: pre', 'display: inline-block', 'text-indent: 0', 'text-align: start'];
    // A tab running to the level's indent runs to the paragraph's own instead, so the
    // label fills whatever first line hangs out of it, a heading's direct one included.
    if (own.tabCm != null && own.tabCm === indent) label.push(`min-width: calc(-1 * var(--indent-first, ${cm(first)}))`);
    else if ((own.tabCm ?? 0) - (indent + first) > 0) label.push(`min-width: ${cm(own.tabCm! - indent - first)}`);
    // Aligned, the label is a box of no width it runs out of, the way to the tab a margin.
    const align = drawnLabelAlign(own);
    if (align) {
      const way = label.findIndex((d) => d.startsWith('min-width: '));
      const gap = way < 0 ? null : label.splice(way, 1)[0].slice('min-width: '.length);
      label.push('display: inline-flex', `justify-content: ${align === 'right' ? 'flex-end' : 'center'}`, 'width: 0', ...(gap ? [`margin-inline-end: max(0cm, ${gap})`] : []));
    }
    label.push(...labelDecls(own.labelText ?? {}));
    rules.push(`${head}::before, ${drawn}::before {\n  ${label.join(';\n  ')};\n}`);
    if (boxContent !== content) rules.push(`${drawn}::before {\n  content: ${boxContent};\n}`);
  }
  return rules.join('\n\n');
}
