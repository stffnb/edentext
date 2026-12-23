// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Seeded random-document generator for the fuzz round-trip leg (fuzz-roundtrip.test.ts).
import {
  DEFAULT_TABLE_LOOK, TABLE_REGIONS, builtinTableStyles, resolveTableCell, tableLookAttr,
} from '../src/lib/styles/tableStyles';
import { PICTURE_SHADOW } from '../src/lib/utils/pictureLook';
import { letters } from '../src/lib/editor/extensions/dropCap';
import { chartDataSvgUrl } from '../src/lib/import/chart';
import { CHART_KINDS, DEFAULT_ACCENTS } from '../src/lib/utils/chartData';
import { TEXT_WARPS } from '../src/lib/utils/textWarp';

type N = any;
export type Rng = () => number;
import { conditionalResult, variableMap } from '../src/lib/editor/extensions/userFields';

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = <T,>(r: Rng, arr: readonly T[]): T => arr[Math.floor(r() * arr.length)];
export const int = (r: Rng, min: number, max: number) => min + Math.floor(r() * (max - min + 1));
export const maybe = (r: Rng, p: number) => r() < p;
const GAP4 = { top: 0.25, right: 0.5, bottom: 0.4, left: 0.5 };

// XML-hostile characters, umlauts, an astral-plane glyph, a tab and String.replace's
// own patterns ($1, $&) on purpose.
const WORDS = ['Lorem', 'ipsum', 'Größe', 'fünf', 'a&b', '<tag>', '"quote"', "it's",
  '$1€42$&', '🙂ok', 'x\ty', 'dolor', 'sit'] as const;

// A heading run must not carry marks equal to the heading defaults (bold, italic on
// levels 4/6, Arial, the level's size) — both importers suppress default-equal values,
// so those are lossy by design. Headings get the marks with no heading default.
function marks(r: Rng, heading = false): N[] | undefined {
  const out: N[] = [];
  if (!heading && maybe(r, 0.25)) out.push({ type: 'bold' });
  if (!heading && maybe(r, 0.2)) out.push({ type: 'italic' });
  // A link excludes color/underline effects: the DOCX importer tells an editor link from
  // a styled foreign one by exactly that styling (link.ts `plain`), so it can't survive.
  if (maybe(r, 0.08)) {
    out.push({ type: 'link', attrs: { href: 'https://example.com/x?a=1&b=2' } });
    return out;
  }
  if (maybe(r, 0.1)) {
    const attrs: N = {};
    if (maybe(r, 0.3)) attrs.lineStyle = pick(r, ['dotted', 'double', 'dashed']);
    if (maybe(r, 0.2)) attrs.lineColor = '#FF0000';
    // A user style may underline plainly, and a run repeating exactly that is suppressed
    // on import — under a named style a run underlines only in its own shape or colour.
    const line = Object.keys(attrs).length ? { attrs } : null;
    if (line || !heading) out.push({ type: 'underline', ...(line ?? {}) });
  }
  if (maybe(r, 0.1)) {
    out.push(maybe(r, 0.25) ? { type: 'strike', attrs: { lineStyle: 'double' } } : { type: 'strike' });
  }
  const shifted = maybe(r, 0.08);
  if (shifted) out.push({ type: pick(r, ['superscript', 'subscript']) });
  if (maybe(r, 0.1)) out.push({ type: 'highlight', attrs: { color: pick(r, ['#FFFF00', '#00FF00']) } });
  if (maybe(r, 0.25)) {
    const attrs: N = {};
    if (maybe(r, 0.5)) attrs.color = pick(r, ['#C00000', '#0070C0']);
    if (!heading && maybe(r, 0.4)) attrs.fontFamily = 'Arial';
    if (!heading && maybe(r, 0.4)) attrs.fontSize = pick(r, ['10pt', '14pt', '18pt']);
    if (maybe(r, 0.2)) attrs.caps = pick(r, ['uppercase', 'smallCaps']);
    // sub/superscript and a free raise share ODF's one text-position attribute
    if (!shifted && maybe(r, 0.15)) attrs.textPosition = pick(r, [3, -2]);
    // Drawn from their own stream, so the seeds keep the documents they had. Relief
    // excludes outline and shadow, as the editor's command keeps it.
    if (maybe(fxRng, 0.1)) attrs.relief = pick(fxRng, ['embossed', 'engraved']);
    else {
      if (maybe(fxRng, 0.1)) attrs.outline = true;
      if (maybe(fxRng, 0.1)) attrs.shadow = true;
      // The parametrised ones, from a stream of their own, each excluding its plain twin,
      // over their whole ranges (a file's glow up to 150 pt) in the attrs' 0.01 steps.
      const w = w14Rng, hex = () => `#${Math.floor(w() * 0x1000000).toString(16).padStart(6, '0').toUpperCase()}`;
      const step = (lo: number, hi: number) => Math.round((lo + w() * (hi - lo)) * 100) / 100;
      if (!attrs.outline && maybe(w, 0.08)) attrs.textOutline = { color: hex(), widthPt: step(0.1, 20) };
      if (!attrs.shadow && maybe(w, 0.08)) attrs.textShadow = { color: hex(), alpha: step(0, 1), dxPt: step(-20, 20), dyPt: step(-20, 20), blurPt: step(0, 40) };
      if (maybe(w, 0.08)) attrs.textGlow = { color: hex(), alpha: step(0, 1), radiusPt: step(1, 150) };
    }
    if (Object.keys(attrs).length) out.push({ type: 'textStyle', attrs });
  }
  // The character dialog's further run attrs, from their own stream.
  const extra = charExtras();
  if (extra) {
    const ts = out.find((m) => m.type === 'textStyle');
    if (ts) Object.assign(ts.attrs, extra); else out.push({ type: 'textStyle', attrs: extra });
  }
  if (!heading && maybe(r, 0.06)) {
    const name = pick(r, ['Emphasis', 'Strong Emphasis', 'Source Text']);
    // a direct mark equal to what the style supplies is suppressed on import (same
    // rule as the heading defaults), so it can't ride beside the style
    const redundant = name === 'Emphasis' ? 'italic' : name === 'Strong Emphasis' ? 'bold' : '';
    const i = out.findIndex((m) => m.type === redundant);
    if (i >= 0) out.splice(i, 1);
    out.push({ type: 'charStyle', attrs: { name } });
  }
  return out.length ? out : undefined;
}

function charExtras(): N | null {
  const f = featRng, attrs: N = {};
  if (maybe(f, 0.05)) attrs.textScale = pick(f, [66, 150]);
  if (maybe(f, 0.04)) attrs.letterSpacing = pick(f, [1.5, -0.5]);
  // ODF kerns by default, Word not: only the off state is ever stored (kerning.test.ts).
  if (maybe(f, 0.03)) attrs.kerning = false;
  // the forms Word's w:em has (emphasisToWord)
  if (maybe(f, 0.03)) attrs.emphasis = pick(f, ['dot above', 'circle above', 'dot below']);
  if (maybe(f, 0.03)) { attrs.textBorder = '1pt solid #FF0000'; attrs.textBorderPadding = 1; }
  if (maybe(f, 0.04)) attrs.hidden = true;
  // OpenType features both formats can say (Word spells every ligature state out).
  if (maybe(otfRng, 0.04)) attrs.fontFeatures = pick(otfRng, ['onum&ss01', 'tnum', '-liga&-clig', 'liga&clig&dlig&lnum']);
  return Object.keys(attrs).length ? attrs : null;
}

// A no-break or soft hyphen inside a word (the keys Ctrl+Shift+- and Ctrl+Alt+-).
const hyphens = (text: string) => (maybe(featRng, 0.05)
  ? text.replace(/(\p{L})(\p{L})/u, `$1${pick(featRng, ['\u2011', '\u00AD'])}$2`) : text);

function runs(r: Rng, heading = false): N[] {
  const n = int(r, 1, 4);
  return Array.from({ length: n }, (_, i) => {
    const text = Array.from({ length: int(r, 1, 5) }, () => pick(r, WORDS)).join(' ')
      + (i < n - 1 ? ' ' : '');
    const m = marks(r, heading);
    return { type: 'text', text: hyphens(text), ...(m ? { marks: m } : {}) };
  });
}

// indents=false inside list items: a list paragraph's indent lives in the list style
// and does not round-trip as direct formatting (import/odt.ts skips it there).
// top=false in cells/lists: the page-break sentinel rides top-level blocks only.
function paraAttrs(r: Rng, indents: boolean, top: boolean): N | null {
  const attrs: N = {};
  // The base direction first: the alignment pick must avoid the direction's default
  // edge (rtl right), which both importers suppress as unset.
  if (maybe(r, 0.05)) attrs.dir = 'rtl';
  if (maybe(r, 0.3)) {
    attrs.textAlign = pick(r, attrs.dir ? ['left', 'center', 'justify'] : ['left', 'center', 'right', 'justify']);
  }
  if (maybe(r, 0.2)) attrs.lineHeight = pick(r, ['1.5', '2']);
  else if (maybe(lookRng, 0.06)) attrs.lineHeight = 'min:14pt';
  if (maybe(r, 0.15)) attrs.spaceBefore = pick(r, [6, 12]);
  if (maybe(r, 0.15)) attrs.spaceAfter = pick(r, [12, 18]);
  if (indents && maybe(r, 0.15)) attrs.indent = pick(r, [1.25, 2.5]);
  if (indents && maybe(r, 0.1)) attrs.indentFirst = pick(r, [0.75, -0.75]);
  if (indents && maybe(r, 0.1)) attrs.indentRight = 1.5;
  if (top && maybe(r, 0.05)) attrs.breakBefore = 'page';
  // A section break is a page break as well: naming a master page breaks the page in
  // ODF, and the DOCX sectPr is a nextPage one.
  if (top && maybe(r, 0.06)) {
    attrs.sectionBreak = true;
    // a continuous section opens on the page it falls on
    attrs.breakBefore = maybe(geoRng, 0.3) ? null : 'page';
    if (!attrs.breakBefore) delete attrs.breakBefore;
  }
  // Paragraph box: shading and/or rule lines (ParaStyle carries them into cells/lists).
  if (maybe(r, 0.08)) {
    if (maybe(r, 0.6)) attrs.backgroundColor = pick(r, ['#CCFFFF', '#FFE0E0']);
    if (maybe(r, 0.5)) attrs.borderBottom = '2pt solid #FF0000';
    if (maybe(r, 0.3)) attrs.borderTop = '1pt solid #00B050';
    if (maybe(r, 0.25)) { attrs.borderLeft = '1pt solid #00B050'; attrs.borderRight = '1pt solid #00B050'; }
  }
  // The flow/pagination flags and tab stops ride the top-level PBX spec only.
  if (top && maybe(r, 0.05)) attrs.keepNext = true;
  if (top && maybe(r, 0.05)) attrs.keepLines = true;
  if (top && maybe(r, 0.04)) attrs.widowControl = false;
  // no noHyphenation: without the document-wide hyphenate flag (a buildOdt parameter
  // the round trip doesn't pass) the importers suppress it as meaningless.
  if (top && maybe(r, 0.06)) attrs.tabStops = pick(r, ['6l;12r', '3c.;9r_', '5d']);
  const f = featRng;
  if (!attrs.lineHeight && maybe(f, 0.05)) attrs.lineHeight = pick(f, ['1.15', '0.85', '18pt']);
  // Only a body block keeps the flag (false is the unstyled default); a list, cell or
  // box paragraph's resolves into its spacing on import (styles.md).
  if (top && maybe(f, 0.08)) attrs.contextualSpacing = true;
  if (maybe(f, 0.04)) attrs.dropCap = { lines: pick(f, [2, 3]), length: pick(f, [1, 0]), distance: pick(f, [0, 0.5]), style: null };
  return Object.keys(attrs).length ? attrs : null;
}

// Doc-level state for cross-linked features (bookmark names, comment ids); genDoc resets it.
let bmNames: string[] = [];
let commentSeq = 0;
let revSeq = 0;
let seqCounters: Record<string, number> = {};
let formSeq = 0;
let seqChapters: Record<string, N> = {};
let bibIndex = false;

const LATEX = ['x^{2}+1', '\\frac{a}{b}', '\\sqrt{x+1}', '\\alpha \\cdot \\beta'] as const;

// A bookmark on a run and a reference to one already made. Both ride wherever runs do —
// a heading, a cell, a box, a note's own text — since a target the file loses there is
// exactly what a reference nobody thought of points at.
function bookmark(content: N[]): void {
  if (!content.length) return;
  const name = `bm${bmNames.length + 1}`;
  bmNames.push(name);
  content[0].marks = [...(content[0].marks ?? []), { type: 'bookmark', attrs: { name } }];
}

// kind stays `bookmark`: a sequence or note reference is addressed by the file's own
// name (refIllustration0, ftn1), so it comes back under another one by design — the
// unit legs hold those.
function crossRef(r: Rng): N {
  const format = pick(r, ['text', 'page', 'number', 'number-no-superior', 'number-all-superior', 'direction'] as const);
  const attrs: N = { name: pick(r, bmNames), format,
    text: format === 'page' ? '1' : format === 'direction' ? 'above'
      : format.startsWith('number') ? '1.2' : 'Lorem ipsum' };
  // No `sep`: Word's \d separator has no place in ODF, which joins the levels with the
  // list's own (cross-ref-formats.test.ts holds it through DOCX).
  if (maybe(formRng, 0.2)) attrs.locked = true;
  return { type: 'crossRef', attrs };
}

// An inline form control of every kind, or a legacy form field (text, box, list), which
// both files bookmark under its name. Items' value equals the display for a legacy list:
// a FORMDROPDOWN or an ODF fieldmark keeps one string per entry, and shows one of them.
export function formControl(g: Rng): N {
  const kind = pick(g, ['checkbox', 'dropdown', 'combobox', 'date', 'text'] as const);
  const legacy = kind !== 'combobox' && kind !== 'date' && maybe(g, 0.4);
  const items = [{ display: 'Rot & <a>', value: legacy ? 'Rot & <a>' : 'r' }, { display: 'Grün', value: legacy ? 'Grün' : 'g' }];
  const attrs: N = { kind };
  if (kind === 'checkbox') attrs.checked = maybe(g, 0.5);
  if (kind === 'dropdown' || kind === 'combobox') { attrs.items = items; if (legacy || maybe(g, 0.6)) attrs.text = pick(g, items).display; }
  if (kind === 'combobox' && maybe(g, 0.3)) attrs.text = 'getippt';
  if (kind === 'date') Object.assign(attrs, maybe(g, 0.6) ? { date: '2026-08-16', dateFormat: 'dd.MM.yyyy', dateLang: 'de-DE', text: '16.08.2026' } : { placeholder: 'Datum', dateFormat: 'yyyy-MM-dd' });
  if (kind === 'text') { if (maybe(g, 0.5)) attrs.text = 'Wert "x" & <y>'; if (maybe(g, 0.6)) attrs.placeholder = 'Name'; }
  if (!legacy) {
    if (maybe(g, 0.4)) attrs.alias = 'Titel & <t>';
    if (maybe(g, 0.4)) attrs.tag = 'tag-1';
    return { type: 'contentControl', attrs };
  }
  const tag = `Form${++formSeq}`;
  Object.assign(attrs, { legacy: true, tag });
  if (maybe(g, 0.3)) attrs.alias = 'Hilfe & <s>';
  return { type: 'contentControl', attrs, marks: [{ type: 'bookmark', attrs: { name: tag } }] };
}

function paragraph(r: Rng, indents = true, top = false): N {
  // an empty line; a top-level one may hide its mark, which collapses it (ODF keeps the
  // flag on an empty body paragraph only, formatting.md)
  if (maybe(r, 0.08)) return top && maybe(featRng, 0.3) ? { type: 'paragraph', attrs: { hiddenMark: true } } : { type: 'paragraph' };
  if (maybe(r, 0.03)) { // a display formula owns its line — that is what makes it display
    return { type: 'paragraph',
      content: [{ type: 'formula', attrs: { latex: pick(r, LATEX), display: true } }] };
  }
  const attrs = paraAttrs(r, indents, top);
  const content = runs(r);
  const body: N[] = [];
  for (const run of content) {
    body.push(run);
    if (maybe(r, 0.1)) body.push({ type: 'hardBreak' });
  }
  // A first word of one letter, or one running to the paragraph's end or a line break, is
  // a cap of that many letters: Word's framed letters cannot tell the two apart.
  const word = attrs?.dropCap?.length === 0 ? /^(\s*)(\S+)(\s?)/u.exec(content[0].text) : null;
  if (word && (!word[3] || letters(word[2]).length === 1)) attrs.dropCap.length = letters(word[1] + word[2]).length;
  if (maybe(r, 0.05)) bookmark(content);
  // A field typed into formatted text wears the run's formatting, as the text beside it does.
  const runLook = () => {
    const marks = (content[content.length - 1].marks ?? []).filter((m: N) => /^(bold|italic|underline|strike|textStyle)$/.test(m.type));
    return marks.length ? { marks } : {};
  };
  if (bmNames.length && maybe(r, 0.05)) body.push({ ...crossRef(r), ...runLook() });
  if (maybe(r, 0.05)) {
    content[content.length - 1].marks = [...(content[content.length - 1].marks ?? []),
      { type: 'comment', attrs: { id: `c${++commentSeq}`, author: 'Fuzz Author',
        date: '2026-03-04T05:06:07', text: 'Check & <this> "here"', resolved: maybe(r, 0.3) } }];
  }
  if (maybe(r, 0.06)) {
    const run = content[int(r, 0, content.length - 1)];
    run.marks = [...(run.marks ?? []), { type: pick(r, ['insertion', 'deletion']),
      attrs: { id: `rv${++revSeq}`, author: 'Rev Author', date: '2026-05-06T07:08:09' } }];
  }
  if (maybe(r, 0.04)) {
    const category = pick(r, ['figure', 'table'] as const);
    seqCounters[category] = (seqCounters[category] ?? 0) + 1;
    body.push({ type: 'sequenceField', ...runLook(),
      attrs: { category, format: pick(r, ['1', 'a', 'A', 'i', 'I']), number: seqCounters[category] } });
  }
  if (maybe(r, 0.04)) {
    const attrs: N = { term: 'Größe & <term>', key1: maybe(r, 0.4) ? 'Key "1"' : '' };
    // a sub-entry under the key, or a cross-reference printed in place of the page
    if (attrs.key1 && maybe(featRng, 0.3)) attrs.key2 = 'Sub: <2>';
    if (maybe(featRng, 0.15)) attrs.seeAlso = 'see Lorem';
    body.push({ type: 'indexEntry', attrs });
  }
  // fields limited to the ones Word has a b:Source slot for (DOCX_BIB_FIELD); the rest
  // survive only the ODF leg. text is derived on load — normalize drops it. The type is
  // keyed to the identifier: one identifier is one source record (Word stores it once).
  if (maybe(r, 0.04)) {
    const src = int(r, 1, 3);
    body.push({ type: 'bibliographyEntry', attrs: {
      identifier: `src${src}`, type: ['book', 'article', 'www'][src - 1],
      fields: { author: 'Knuth, Donald', title: 'Art & <of> "CS"', year: '1986' }, text: '' } });
  }
  // fixed=false only: Word has no fixed-date field, the DOCX exporter writes plain text.
  if (maybe(r, 0.04)) {
    const kind = pick(r, ['date', 'time'] as const);
    body.push({ type: 'dateTimeField', attrs: { kind,
      format: kind === 'date' ? pick(r, ['iso', 'dmy_dots', 'mdy_long', 'weekday_dmy'])
        : pick(r, ['hm24', 'hms12']),
      fixed: false, value: '2026-08-16T10:30:00' } });
  }
  if (maybe(lookRng, 0.03)) {
    const f: N = { kind: pick(lookRng, ['author', 'subject', 'title']), text: 'Ann & <Bo>' };
    // the later kinds and the lock (ODF text:fixed, DOCX w:fldLock); no `display`, as
    // Word's FILENAME has no name without its extension
    if (maybe(featRng, 0.4)) f.kind = pick(featRng, ['keywords', 'description', 'fileName']);
    if (maybe(featRng, 0.2)) f.locked = true;
    body.push({ type: 'docInfoField', attrs: f });
  }
  if (maybe(r, 0.04)) body.push({ type: 'ruby', attrs: { base: '漢字', text: 'かんじ' } });
  // label without leading/trailing space: both importers trim the shown text.
  if (maybe(r, 0.04)) {
    body.push({ type: 'placeholderField', attrs: { text: pick(r, ['Empfängername', 'Straße & <Nr>', 'Datum "heute"']) } });
  }
  const g = formRng;
  if (maybe(g, 0.05)) {
    const control = formControl(g);
    // recorded as inserted or struck, as any atom is
    if (maybe(g, 0.25)) control.marks = [...(control.marks ?? []), { type: pick(g, ['insertion', 'deletion']),
      attrs: { id: `rv${++revSeq}`, author: 'Rev Author', date: '2026-05-06T07:08:09' } }];
    body.push(control);
  }
  // a caption of the further categories, its number led by the chapter's
  if (maybe(g, 0.03)) {
    const category = pick(g, ['equation', 'listing', 'Schema'] as const);
    seqCounters[category] = (seqCounters[category] ?? 0) + 1;
    const attrs: N = { category, format: '1', number: seqCounters[category] };
    // ODF declares the chapter level and separator once per counter: a category keeps the first's
    seqChapters[category] ??= maybe(g, 0.4) ? { chapterLevel: 1, chapter: '1', ...(maybe(g, 0.5) ? { chapterSep: '-' } : {}) } : {};
    Object.assign(attrs, seqChapters[category]);
    body.push({ type: 'sequenceField', attrs });
  }
  if (maybe(g, 0.03)) body.push(pick(g, [{ type: 'pageNumber' }, { type: 'pageCount' }, { type: 'pageNumber', attrs: { format: 'I' } }, { type: 'pageCount', attrs: { format: '1' } }]));
  if (maybe(asmRng, 0.08)) body.push({ ...assemblyField(asmRng), ...runLook() });
  // a link to a place in the document: a bookmark, shown under text of its own
  if (bmNames.length && maybe(g, 0.04)) {
    body.push({ type: 'text', text: 'siehe dort', marks: [{ type: 'link', attrs: { href: `#${pick(g, bmNames)}` } }] });
  }
  // display=false only: ODF has no display flag, the importer derives it from the formula
  // owning its line (aloneInParagraph) — a display formula is its own paragraph (genDoc).
  if (maybe(r, 0.05)) {
    body.push({ type: 'formula', attrs: { latex: pick(r, LATEX), display: false } });
  }
  if (maybe(r, 0.06)) {
    const img: N = { src: PNG, width: int(r, 40, 200), height: int(r, 30, 120) };
    if (maybe(r, 0.3)) img.alt = 'a & "b" <c>';
    if (maybe(r, 0.2)) img.rotation = pick(r, [90, 180]);
    // floating at top level only; offsets in whole hundredth-cm (import rounds to 2)
    if (top && maybe(r, 0.25)) {
      img.wrap = pick(r, ['left', 'right', 'topBottom']);
      if (maybe(r, 0.5)) img.wrapOffset = pick(r, [1.5, 2.25]);
      // a gap beside a side wrap: the plain number older documents store, or all four
      // sides (picked without a draw, so the seeds stay the documents they were)
      if (img.wrap !== 'topBottom' && maybe(r, 0.3)) img.wrapDist = img.wrapOffset ? 0.5 : GAP4;
      if (img.wrap !== 'topBottom' && maybe(geoRng, 0.3)) img.wrapSide = pick(geoRng, ['both', 'largest']);
      if (img.wrap === 'topBottom' && maybe(r, 0.3)) img.wrapOffsetY = 1.5;
    }
    pictureLook(img);
    pictureGeometry(img, top);
    body.push({ type: 'image', attrs: img });
  }
  return { type: 'paragraph', ...(attrs ? { attrs } : {}), content: body };
}

// A picture's mirror and look (pictureLook.ts), each on its own stream draw.
function pictureLook(img: N): void {
  const l = lookRng;
  if (maybe(l, 0.15)) img.flipH = true;
  if (maybe(l, 0.15)) img.flipV = true;
  // widths LibreOffice keeps whole (it holds twips and writes cm to three places)
  if (maybe(l, 0.15)) img.border = { widthPt: pick(l, [1.5, 3]), color: '#C00000', dash: maybe(l, 0.5) ? 'dash' : null };
  if (maybe(l, 0.12)) img.opacity = 0.5;
  if (maybe(l, 0.12)) img.brightness = pick(l, [20, -40]);
  if (maybe(l, 0.12)) img.contrast = pick(l, [30, -20]);
  if (maybe(l, 0.12)) img.shadow = PICTURE_SHADOW;
  if (maybe(l, 0.1)) img.colorMode = pick(l, ['greyscale', 'mono', 'watermark']);
}

// A picture's crop, free angle and run-through placement (Position, crop fields), on a
// stream of their own. Crop shares on a hundredth grid; angles whole degrees.
function pictureGeometry(img: N, top: boolean): void {
  const g = geoRng;
  if (maybe(g, 0.15)) {
    img.crop = pick(g, [{ l: 0.1, t: 0, r: 0.2, b: 0 }, { l: 0, t: 0.25, r: 0, b: 0.05 }, { l: 0.05, t: 0.1, r: 0.15, b: 0.2 }]);
    img.src = PNG_1CM; // fo:clip is a length of the picture's own size, kept to 0.01mm
  }
  if (maybe(g, 0.1)) img.rotation = pick(g, [30, 315, 12]);
  // in front of or behind the text, placed by its offsets from the column and paragraph
  if (top && !img.wrap && maybe(g, 0.12)) {
    img.wrap = 'through';
    img.inFront = maybe(g, 0.5);
    img.wrapOffset = pick(g, [1.5, 4.25]);
    img.wrapOffsetY = pick(g, [0.5, 2]);
  }
}

// px multiples of 48 map to whole-hundredth cm and back without rounding drift.
function textBox(r: Rng): N {
  const attrs: N = { width: 48 * int(r, 3, 7), height: 48 * int(r, 2, 4) };
  const outline = maybe(r, 0.5);
  if (outline) {
    // An outline of its own on a quarter grid, which both files keep exactly: shaded
    // faces, a part stroked only and its own text area — or a DrawingML preset.
    attrs.shapePath = 'M 0 25 L 75 25 L 75 100 L 0 100 Z S N M 75 25 L 100 0 L 100 75 L 75 100 Z I S N '
      + 'M 0 25 L 25 0 L 100 0 L 75 25 Z K S N M 0 25 L 25 0 L 100 0 L 100 75 L 75 100 L 0 100 Z F N';
    if (maybe(r, 0.5)) attrs.shapeTextArea = [0, 25, 75, 100];
    if (maybe(r, 0.5)) {
      attrs.shapePreset = pick(r, [{ name: 'cube', adj: { adj: 40000 } }, { name: 'moon', adj: {}, flipH: true },
        { name: 'wedgeRectCallout', adj: {} }, { name: 'smileyFace', adj: { adj: 4000 }, flipV: true }]);
    }
  } else if (maybe(r, 0.3)) attrs.shapeKind = pick(r, ['roundRect', 'ellipse', 'diamond']);
  if (maybe(r, 0.3)) attrs.fillColor = pick(r, ['#FFE0A0', '#DDEEFF']);
  // width only beside a stroke color: with no stroke drawn the width is meaningless
  if (maybe(r, 0.25)) {
    attrs.strokeColor = '#0070C0';
    if (maybe(r, 0.5)) attrs.strokeWidthPt = 2;
  }
  if (maybe(r, 0.12)) attrs.textVertical = true;
  boxLook(attrs);
  // floats like an image; dist beside a side wrap only (as there)
  if (maybe(r, 0.3)) {
    attrs.wrap = pick(r, ['left', 'right', 'topBottom']);
    if (maybe(r, 0.5)) attrs.wrapOffset = pick(r, [1.5, 2.25]);
    if (attrs.wrap !== 'topBottom' && maybe(r, 0.3)) attrs.wrapDist = attrs.wrapOffset ? 0.5 : GAP4;
    if (attrs.wrap !== 'topBottom' && maybe(geoRng, 0.3)) attrs.wrapSide = pick(geoRng, ['both', 'largest']);
    if (attrs.wrap === 'topBottom' && maybe(r, 0.3)) attrs.wrapOffsetY = 1.5;
  }
  const kids = Array.from({ length: int(r, 1, 2) }, () => paragraph(r));
  // Word has no drop cap in a text box: the DOCX leg keeps the letters, not the cap.
  for (const k of kids) if (k.attrs?.dropCap) delete k.attrs.dropCap;
  // A box is inline, so it rides a paragraph of its own.
  return { type: 'paragraph', content: [{ type: 'textBox', attrs, content: kids }] };
}

// A box's look as Shape Format sets it: gradient, transparency, shadow, inner margin,
// grow with text and a dashed outline.
function boxLook(attrs: N): void {
  const g = geoRng;
  if (attrs.fillColor && maybe(g, 0.2)) {
    attrs.fillGradient = { angle: 180, stops: [{ pos: 0, color: attrs.fillColor }, { pos: 1, color: '#FFFFFF' }] };
  }
  if (attrs.fillColor && maybe(g, 0.15)) attrs.fillOpacity = pick(g, [0.5, 0.25]);
  if (maybe(g, 0.15)) attrs.shadow = PICTURE_SHADOW;
  if (maybe(g, 0.15)) attrs.paddingCm = pick(g, [0, 0.5]);
  if (maybe(g, 0.15)) attrs.fixedHeight = true;
  if (attrs.strokeColor && maybe(g, 0.15)) attrs.strokeDash = pick(g, ['dot', 'dash', 'dashDot']);
}

// A generated index. Both importers return an empty entry cache (the node view refills
// it live), no own title and the default leader — so that is what an authored one holds.
function tocBlock(r: Rng): N {
  let kind = pick(r, ['toc', 'toc', 'figures', 'tables', 'alphabetical', 'bibliography'] as const);
  if (kind === 'bibliography' && bibIndex) kind = 'toc';
  // maxLevel rides only the TOC family (ODF text:outline-level, Word's \o range).
  const attrs: N = { entries: [], title: '', index: kind,
    leader: '.', tabPosCm: null, maxLevel: kind === 'toc' ? pick(r, [3, 5, 10]) : 10 };
  // One bibliography per doc with a Word-nameable style: DOCX keeps a single document
  // citation style (b:Sources StyleName), and it has no name for LibreOffice's
  // cite-by-key (the export writes APA for it), so 'key' survives only the ODT leg.
  // the contents' own settings per level and its link switch
  const f = featRng;
  if (kind === 'toc') {
    if (maybe(f, 0.15)) attrs.links = false;
    if (maybe(f, 0.15)) attrs.pagelessLevels = [2, 3];
    if (maybe(f, 0.1)) attrs.pageNumbers = false;
    // per level: leaders, entries without their chapter number, further source styles
    const g = formRng;
    if (maybe(g, 0.15)) attrs.levelLeaders = [null, '-', '_'];
    if (maybe(g, 0.15)) attrs.numberlessLevels = [1];
    if (maybe(g, 0.15)) attrs.sourceStyles = [{ style: 'Quotations', level: 2 }];
  }
  // an index of a caption category other than the family's own
  if (kind === 'figures' && maybe(formRng, 0.25)) attrs.seqCategory = pick(formRng, ['equation', 'listing', 'Schema']);
  if (kind === 'bibliography') {
    bibIndex = true;
    attrs.citationStyle = pick(r, ['numbered', 'apa', 'mla', 'chicago']);
  }
  return { type: 'tableOfContents', attrs };
}

// Two topBottom images set against opposite band ends share the band side by side; only
// such a pair keeps its wrapAlign on import (pairAlignedFrames — a lone aligned frame
// reserves the whole band). No wrapOffset: the export writes the alignment as the x.
function framePair(r: Rng): N {
  const img = (side: string): N => {
    const a: N = { src: PNG, width: int(r, 40, 200), height: int(r, 30, 120),
      wrap: 'topBottom', wrapAlign: side };
    if (maybe(r, 0.3)) a.wrapOffsetY = 1.5;
    return { type: 'image', attrs: a };
  };
  const flip = maybe(r, 0.5);
  // One set below the first line sinks behind the other on import (sinkOffsetFrames).
  const pair = [img(flip ? 'right' : 'left'), img(flip ? 'left' : 'right')];
  return { type: 'paragraph', content: pair.sort((a, b) => (a.attrs.wrapOffsetY ?? 0) - (b.attrs.wrapOffsetY ?? 0)) };
}

// An editable chart as Insert ▸ Chart makes one: the table on the picture drawn from it.
// A pie keeps one series (both formats draw only the first).
function chartImage(r: Rng, attrs: N = {}): N {
  const kind = pick(r, CHART_KINDS);
  const rows = int(r, 1, 4);
  const value = () => (maybe(r, 0.1) ? null : pick(r, [0, 1, 2.5, -3, 0.125, 1234.5, 1e-7]));
  const series = Array.from({ length: kind === 'pie' ? 1 : int(r, 1, 3) }, (_, i) => ({
    name: pick(r, [`Reihe ${i + 1}`, 'a & <b>', 'ערך']), color: DEFAULT_ACCENTS[i], values: Array.from({ length: rows }, value) }));
  const chart = { kind, stacked: kind !== 'pie' && kind !== 'line' && maybe(r, 0.3), title: pick(r, ['', 'Umsatz', 'Größe "x"']),
    legend: maybe(r, 0.6), categories: Array.from({ length: rows }, (_, i) => pick(r, [`K${i + 1}`, '', 'Süd'])), series };
  // narrower than the narrowest column, where an inline picture is fitted on import
  const [width, height] = [48 * int(r, 3, 5), 48 * int(r, 2, 4)];
  return { type: 'image', attrs: { src: chartDataSvgUrl(chart, width, height), width, height, alt: chart.title || 'Chart', chart, ...attrs } };
}

// WordArt: a warped box of fixed height, its letters bold and coloured.
function wordArtBox(r: Rng): N {
  const attrs: N = { width: 48 * int(r, 4, 8), height: 48 * int(r, 1, 3), fixedHeight: true, textWarp: pick(r, Object.keys(TEXT_WARPS)) };
  const style: N = { color: pick(r, ['#4472C4', '#C00000']), fontSize: pick(r, ['24pt', '36pt']) };
  if (maybe(r, 0.5)) style.textOutline = { color: '#1F3864', widthPt: 0.75 };
  return { type: 'textBox', attrs, content: [{ type: 'paragraph', attrs: { textAlign: 'center' },
    content: [{ type: 'text', text: pick(r, ['WordArt', 'Größe', 'שלום']), marks: [{ type: 'bold' }, { type: 'textStyle', attrs: style }] }] }] };
}

// A drawing object block: a chart or WordArt on its own, in a table cell or a list item,
// or a group of a box and a chart (Layout ▸ Group).
function objectBlock(r: Rng): N {
  const para = (c: N): N => ({ type: 'paragraph', content: [c] });
  const roll = r();
  if (roll < 0.2) {
    const box: N = { type: 'textBox', attrs: { width: 144, height: 96, wrap: 'through', inFront: true, wrapOffset: 0, wrapOffsetY: 0, fillColor: '#DDEEFF' },
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Gruppe' }] }] };
    // the group's frame is its members' bounds (3.81cm = 144px, 1.27cm = 48px)
    const chart = chartImage(r, { wrap: 'through', inFront: true, wrapOffset: 3.81, wrapOffsetY: 1.27 });
    return para({ type: 'frameGroup', attrs: { width: 144 + chart.attrs.width, height: Math.max(96, 48 + chart.attrs.height) }, content: [box, chart] });
  }
  const obj = maybe(r, 0.6) ? chartImage(r) : wordArtBox(r);
  if (roll < 0.6) return para(obj);
  if (roll < 0.8) return { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [para(obj)] }] }] };
  return { type: 'bulletList', content: [{ type: 'listItem', content: [para(obj)] }] };
}

// Drawing objects between the finished blocks, from a stream seeded by the document itself
// so each seed keeps its other blocks. A list goes only where no list or contextual
// spacing beside it would merge or change.
function addObjects(blocks: N[]): void {
  let h = 2166136261;
  for (const ch of JSON.stringify(blocks)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const r = mulberry32(h);
  for (let i = blocks.length; i >= 0; i--) {
    if (!maybe(r, 0.15)) continue;
    let obj = objectBlock(r);
    const near = [blocks[i - 1], blocks[i]];
    if (obj.type === 'bulletList' && near.some((b) => b?.type.endsWith('List') || b?.attrs?.contextualSpacing)) obj = obj.content[0].content[0];
    blocks.splice(i, 0, obj);
  }
}

// Adjacent equal-attr sections merge on export (a columnsFlow page split looks the
// same), so genDoc keeps columns blocks apart like same-type lists.
function columnsBlock(r: Rng): N {
  const attrs: N = { count: int(r, 2, 3), gapCm: pick(r, [0.5, 1]) };
  if (maybe(lookRng, 0.2)) attrs.count = pick(lookRng, [4, 8]);
  if (maybe(lookRng, 0.4)) attrs.separator = true;
  const kids = Array.from({ length: int(r, 1, 3) }, (_, i) => {
    const roll = r();
    if (roll < 0.15) return { type: 'heading', attrs: { level: int(r, 1, 8) }, content: runs(r, true) };
    if (roll < 0.3) return list(r, pick(r, ['bulletList', 'orderedList']), 0);
    const p = paragraph(r); // top=false: breaks, flow flags and tab stops are top-level-only
    // a column or page break, though not opening the section (which it would push to a page)
    if (i > 0 && maybe(lookRng, 0.35)) p.attrs = { ...p.attrs, breakBefore: pick(lookRng, ['column', 'column', 'page']) };
    return p;
  });
  return { type: 'columns', attrs, content: kids };
}

// Built-ins the generator can follow: the node species per depth mirrors the style's
// level kinds, so the import (which derives the species from the style) agrees.
const LIST_STYLE_KINDS: Record<string, readonly ('bulletList' | 'orderedList')[]> = {
  'Outline I.A.1': ['orderedList', 'orderedList', 'orderedList'],
  'Outline A.I.1': ['orderedList', 'orderedList', 'orderedList'],
  'Numbering 1.a.i': ['orderedList', 'orderedList', 'orderedList'],
  'Numbering with Bullets': ['orderedList', 'bulletList', 'bulletList'],
  'Diamond Bullets': ['bulletList', 'bulletList', 'bulletList'],
  'Checklist': ['bulletList', 'bulletList', 'bulletList'],
};

function list(r: Rng, kind: 'bulletList' | 'orderedList', depth: number,
  styleKinds?: readonly ('bulletList' | 'orderedList')[]): N {
  // A named style may govern the tree. It then stays override- and start-free: an
  // override drops the name on export, a start keeps a private DOCX clone without
  // the name (export/CLAUDE.md) — either would diff against the ODT reading.
  let styleName: string | undefined;
  if (depth === 0 && maybe(r, 0.25)) {
    const names = Object.keys(LIST_STYLE_KINDS).filter((n) => LIST_STYLE_KINDS[n][0] === kind);
    styleName = pick(r, names);
    styleKinds = LIST_STYLE_KINDS[styleName];
  }
  const items = Array.from({ length: int(r, 1, 3) }, () => {
    const kids: N[] = [paragraph(r, false)];
    if (depth < 2 && maybe(r, 0.25)) {
      const nested = styleKinds ? styleKinds[depth + 1] : pick(r, ['bulletList', 'orderedList'] as const);
      kids.push(list(r, nested, depth + 1, styleKinds));
    }
    // An item all of whose text hides keeps no line and no label.
    if (maybe(featRng, 0.06)) {
      for (const run of kids[0].content ?? []) {
        if (run.type !== 'text') continue;
        const ts = run.marks?.find((m: N) => m.type === 'textStyle');
        if (ts) ts.attrs.hidden = true; else run.marks = [...(run.marks ?? []), { type: 'textStyle', attrs: { hidden: true } }];
      }
    }
    // An item may open a page or a column, as Ctrl+Enter or Ctrl+Shift+Enter in a list does.
    if (depth === 0 && maybe(lookRng, 0.04)) kids[0].attrs = { ...kids[0].attrs, breakBefore: pick(lookRng, ['page', 'column']) };
    return { type: 'listItem', content: kids };
  });
  // A common marker format also drops the name (the one <text:list> reference carries
  // either it or the named style) — one unformatted lead run breaks the commonality.
  if (styleKinds) {
    const p = items[0].content[0];
    if (p.content?.[0]?.type === 'text') delete p.content[0].marks;
    if (p.attrs) delete p.attrs.fontSize;
  }
  const attrs: N = {};
  if (styleName) attrs.listStyleName = styleName;
  if (!styleKinds) {
    // start only at the top level: applyListStartValues writes text:start-value for
    // top-level lists only, a nested list's start does not round-trip.
    if (kind === 'orderedList' && depth === 0 && maybe(r, 0.2)) attrs.start = 3;
    // Nested lists get only upper-* types: those are never the depth default, which the
    // importers suppress to null (defaultOrderedTypeAt yields lower/decimal forms only).
    if (kind === 'orderedList' && maybe(r, 0.25)) {
      attrs.listStyleType = depth === 0
        ? pick(r, ['lower-alpha', 'upper-roman', 'lower-alpha-paren'])
        : pick(r, ['upper-roman', 'upper-alpha-paren']);
    }
    // Never a depth-default bullet (•/◦/▪), which the importers suppress to null.
    if (kind === 'bulletList' && maybe(r, 0.2)) attrs.bulletChar = pick(r, ['❖', '✓', '➢']);
    // a picture as the bullet, which replaces the char
    if (kind === 'bulletList' && maybe(featRng, 0.12)) { attrs.bulletImage = { src: PNG, width: pick(featRng, [8, 12.5]), height: 8 }; delete attrs.bulletChar; }
    // the text around a number, on the plain decimal form (list-io.test.ts has the rest)
    if (kind === 'orderedList' && depth === 0 && !attrs.listStyleType && maybe(lookRng, 0.2)) {
      Object.assign(attrs, pick(lookRng, [{ numPrefix: 'Step ', numSuffix: ':' }, { numPrefix: '§ ', numSuffix: '' }]));
    }
    // a chain under a list whose own level shows another label
    else if (kind === 'orderedList' && depth === 0 && !attrs.listStyleType && maybe(lookRng, 0.15)) {
      Object.assign(attrs, { listStyleType: 'multilevel' }, pick(lookRng, [{ chainTop: 'upper-roman', numPrefix: 'Article ' }, { chainTop: 'upper-alpha' }, {}]));
    }
  }
  return { type: kind, ...(Object.keys(attrs).length ? { attrs } : {}), content: items };
}

// A tiny valid PNG; only its bytes matter for the round-trip (no image decoding).
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';

// 100 px at 100 px/cm (pHYs): one centimetre square, so a crop share is a whole length.
const PNG_1CM = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAIAAAD/gAIDAAAACXBIWXMAACcQAAAnEAGUaVEZAAAAoUlEQVR42u3QMQ0AAAgDsAmb/yALC3w8TaqgmZajKJAlS5YsWbIUyJIlS5YsWQpkyZIlS5YsBbJkyZIlS5YCWbJkyZIlS4EsWbJkyZKlQJYsWbJkyVIgS5YsWbJkKZAlS5YsWbIUyJIlS5YsWQpkyZIlS5YsBbJkyZIlS5YCWbJkyZIlS4EsWbJkyZKlQJYsWbJkyVIgS5YsWbJkKZAl69sCV9fW0Q6QbmMAAAAASUVORK5CYII=';

// A styled table as the editor authors it: name + look on the table, the style's fill,
// borders and `region` materialized onto the cells (paintTable). Both importers
// re-derive the regions and suppress the baked region text against them.
const TABLE_STYLE_PICK = ['Simple Grid', 'Simple List Shaded', 'Plain Table',
  'Box List Blue', 'Grid Table Accent', 'Academic'] as const;

function styledTable(r: Rng, name: string, cols: number, nRows: number): N {
  const style = builtinTableStyles()[name];
  const look = { ...DEFAULT_TABLE_LOOK, ...(style.look ?? {}) };
  if (maybe(r, 0.3)) look[pick(r, TABLE_REGIONS)] = maybe(r, 0.5);
  const rows = Array.from({ length: nRows }, (_, ri) => ({
    type: 'tableRow',
    content: Array.from({ length: cols }, (_, ci) => {
      const paint = resolveTableCell(style, { row: ri, col: ci, rows: nRows, cols }, look);
      const attrs: N = { colspan: 1, rowspan: 1, colwidth: null };
      if (paint.fill) attrs.backgroundColor = paint.fill;
      for (const [k, v] of Object.entries(paint.borders)) if (v !== null) attrs[k] = v;
      if (paint.regions.length) attrs.region = paint.regions.join(' ');
      // a bold region's runs read like a heading's: bold is the style's, not a mark
      const content = [{ type: 'paragraph', content: runs(r, paint.text.bold === true) }];
      // direct overrides over the paint (cell shading / border picker); never #F2F2F2,
      // that exact shade is HEADER_SHADE, whose bold is presentational
      if (maybe(r, 0.12)) attrs.backgroundColor = pick(r, ['#FFD700', '#E0F0E0']);
      else if (attrs.backgroundColor && maybe(r, 0.08)) delete attrs.backgroundColor; // cleared shading
      if (maybe(r, 0.08)) attrs.borderBottom = pick(r, ['2pt solid #FF0000', '1.5pt double #FF0000', '1pt dashed #FF0000', 'none']);
      return { type: 'tableCell', attrs, content };
    }),
  }));
  return { type: 'table', attrs: { tableStyle: name, tableLook: tableLookAttr(look) }, content: rows };
}

function table(r: Rng): N {
  const cols = int(r, 1, 3);
  const nRows = int(r, 1, 3);
  if (maybe(r, 0.18)) return styledTable(r, pick(r, TABLE_STYLE_PICK), cols, nRows);
  // vertical merge: cell (0,0) spans rows 0-1, so row 1 starts one cell short.
  // cols >= 2 keeps row 1 non-empty — a row of only covered cells is not a document
  // the editor can author (the importer clamps such a file's spans instead).
  const vMerge = cols >= 2 && nRows >= 2 && maybe(r, 0.15);
  const rows = Array.from({ length: nRows }, (_, ri) => {
    // one two-column merge per row at most (never beside the vertical merge),
    // so the grid stays consistent
    const merge = cols >= 2 && maybe(r, 0.15) && !(vMerge && ri <= 1);
    const skip = vMerge && ri === 1 ? 1 : 0;
    const cells = Array.from({ length: (merge ? cols - 1 : cols) - skip }, (_, i) => {
      const attrs: N = { colspan: merge && i === 0 ? 2 : 1,
        rowspan: vMerge && ri === 0 && i === 0 ? 2 : 1, colwidth: null };
      // not #F2F2F2: that exact shade is HEADER_SHADE, whose bold is presentational
      if (maybe(r, 0.15)) attrs.backgroundColor = pick(r, ['#FFFF00', '#DDEEFF']);
      if (maybe(r, 0.1)) attrs.verticalAlign = pick(r, ['middle', 'bottom']);
      if (maybe(r, 0.1)) attrs.borderBottom = pick(r, ['2pt solid #FF0000', 'none']);
      if (maybe(r, 0.06)) attrs.borderTop = '0.5pt solid #000080';
      // never the table's first cell: ODF has no table-level cell margin, so the
      // importer reads the first cell's padding as the table's
      if ((ri > 0 || i > 0) && maybe(r, 0.06)) attrs.cellPadding = [0, 0.5, 0, 0.5];
      // the DOCX leg swaps the first paragraph for the field and caches its flat
      // text, so a formula cell holds one plain run that reads as a number
      if (maybe(r, 0.06)) {
        attrs.formula = pick(r, ['SUM(A1:A2)', 'A1*2', '2+3']);
        if (maybe(r, 0.4)) attrs.cellFormat = pick(r, ['int', 'dec2', 'percent']);
        return { type: 'tableCell', attrs,
          content: [{ type: 'paragraph', content: [{ type: 'text', text: String(int(r, 1, 99)) }] }] };
      }
      cellLook(attrs);
      if (maybe(geoRng, 0.06)) {
        // a number format on a plain number cell (Table Properties' Number format), its
        // text as the format shows the value in any language the case picks
        attrs.cellFormat = pick(geoRng, ['int', 'percent']);
        const n = int(geoRng, 1, 999);
        return { type: 'tableCell', attrs,
          content: [{ type: 'paragraph', content: [{ type: 'text', text: attrs.cellFormat === 'percent' ? `${n}%` : String(n) }] }] };
      }
      return { type: 'tableCell', attrs, content: [paragraph(r)] };
    });
    const rowAttrs: N | null = maybe(r, 0.1) ? { rowHeight: pick(r, [40, 64]) } : null;
    if (rowAttrs && maybe(geoRng, 0.4)) rowAttrs.fixedHeight = true;
    return { type: 'tableRow', ...(rowAttrs ? { attrs: rowAttrs } : {}), content: cells };
  });
  const attrs: N = {};
  if (maybe(r, 0.12)) attrs.marginLeft = pick(r, [1.5, 2.25]);
  if (maybe(r, 0.12)) attrs.marginRight = 1.5;
  if (maybe(r, 0.1)) attrs.cellPadding = [0.1, 0.3, 0.1, 0.3];
  if (maybe(geoRng, 0.12)) attrs.autofit = pick(geoRng, ['content', 'window']);
  // fitting the window takes the table to the column's edges (measureAutofit)
  if (attrs.autofit === 'window') { delete attrs.marginLeft; delete attrs.marginRight; }
  // leading rows repeated on every page: true for one, a count for more (headerRows.ts)
  // (a row property only: their cells stay plain cells, as both importers read them)
  if (!vMerge && maybe(lookRng, 0.15)) {
    attrs.repeatHeader = nRows >= 2 && maybe(lookRng, 0.5) ? 2 : true;
  }
  if (maybe(lookRng, 0.15)) Object.assign(attrs, { altTitle: 'Numbers & names', altText: 'One row "each" <year>' });
  if (maybe(lookRng, 0.15)) for (const cell of rows[0]?.content ?? []) Object.assign(cell.attrs ??= {}, pick(lookRng, [{ noWrap: true }, { fitText: true }, { noWrap: true, fitText: true }]));
  return { type: 'table', ...(Object.keys(attrs).length ? { attrs } : {}), content: rows };
}

// A cell's diagonal lines and a side in another line style (Table Properties ▸ Borders).
function cellLook(attrs: N): void {
  const g = geoRng;
  if (maybe(g, 0.06)) attrs.diagonalDown = '0.5pt solid #000000';
  if (maybe(g, 0.04)) attrs.diagonalUp = '1pt dashed #FF0000';
  if (maybe(g, 0.08)) attrs.borderLeft = pick(g, ['1pt dotted #0070C0', '2.25pt double #000000', '1.5pt dashed #00B050']);
}

// Roman labels for endnotes match the importer's default numbering.
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v'] as const;

// `styleNames` are the sheet's user styles; a styled block may name one of them.
let fxRng: Rng = mulberry32(1);
let w14Rng: Rng = mulberry32(1);
// Attrs added after the seeds were fixed draw from here, so every seed keeps its document.
let lookRng: Rng = mulberry32(1);
let featRng: Rng = mulberry32(1);
let noteRng: Rng = mulberry32(1);
// Form controls, fields, captions and in-document links: a stream of their own again.
let formRng: Rng = mulberry32(1);
// Document assembly (mail merge, user variables, conditional text, hidden paragraphs,
// linked sections): a stream of its own, so the older seeds stay the documents they were.
let asmRng: Rng = mulberry32(1);
// The user variables the fields read; genCase sets them as the document's properties.
export let asmVars: { name: string; value: string }[] = [];
const ASM_VARS = [{ name: 'client', value: 'Ann & <Bo> "x"' }, { name: 'count', value: '3' }, { name: 'Total_2', value: '-1.5' }];
// Conditions over the first n variables, each spelled as the editor writes it; `extra` is
// never declared (a save declares it empty).
const ASM_CONDS: [string, number][] = [['count > 2', 2], ['client == "Ann & <Bo> \"x\""', 1], ['count >= 3 and Total_2 < 0', 3],
  ['not (count == 3)', 2], ['client != "z" or count < 1', 2], ['extra > 2', 0], ['extra == "" or count > 2', 2]];

// A merge field, a variable's value or conditional text, as a run of text could hold.
function assemblyField(a: Rng): N {
  const roll = a();
  if (roll < 0.35 || !asmVars.length) return { type: 'mergeField', attrs: { name: pick(a, ['Name', 'First Name', 'Straße', 'e"mail']) } };
  if (roll < 0.65) {
    const v = pick(a, asmVars);
    return { type: 'variableField', attrs: { name: v.name, text: v.value } };
  }
  const condition = pick(a, ASM_CONDS.filter(([, n]) => n <= asmVars.length))[0];
  const attrs = { condition, then: pick(a, ['ja & <ok>', 'Sehr geehrte "Frau"']), else: pick(a, ['nein', '']) };
  return { type: 'conditionalText', attrs: { ...attrs, text: conditionalResult(attrs, variableMap(asmVars)) } };
}

// A paragraph a condition hides (ODF only) and a run of blocks linked to another file.
const LINK_CARRIER = /^(paragraph|heading|table|bulletList|orderedList)$/;
function assemblyBlocks(a: Rng, blocks: N[]): void {
  const paras = blocks.filter((b) => b.type === 'paragraph' && b.content?.length);
  undeclaredConditions(paras);
  if (paras.length && asmVars.length && maybe(a, 0.2)) {
    const condition = pick(a, ASM_CONDS.filter(([, n]) => n <= asmVars.length))[0];
    pick(a, paras).content.unshift({ type: 'hiddenParagraph', attrs: { condition } });
  }
  if (!maybe(a, 0.12)) return;
  const start = int(a, 0, blocks.length - 1);
  const href = pick(a, ['Teil A.odt', '../shared/part & "b" 100%.docx', 'C:\\Docs\\Kapitel 2.odt']);
  const run: N[] = [];
  for (let i = start; i < Math.min(blocks.length, start + int(a, 1, 3)) && LINK_CARRIER.test(blocks[i].type); i++) run.push(blocks[i]);
  // Word's INCLUDETEXT opens and closes in a paragraph: a table can only be inside the run.
  while (run[0]?.type === 'table') run.shift();
  while (run[run.length - 1]?.type === 'table') run.pop();
  for (const b of run) b.attrs = { ...b.attrs, linkSource: href };
}

// Conditions over `extra`, which no document declares (a save declares it empty): a stream
// of their own, keyed by the document's shape so the older seeds keep their other content.
function undeclaredConditions(paras: N[]): void {
  const u = mulberry32(7741 + paras.length * 131 + paras.reduce((n, p) => n + p.content.length, 0));
  if (!paras.length || !maybe(u, 0.2)) return;
  const cond = pick(u, ASM_CONDS.filter(([c, n]) => c.includes('extra') && n <= asmVars.length))[0];
  if (maybe(u, 0.5)) { pick(u, paras).content.unshift({ type: 'hiddenParagraph', attrs: { condition: cond } }); return; }
  const attrs = { condition: cond, then: 'ja', else: 'nein & <x>' };
  pick(u, paras).content.push({ type: 'conditionalText', attrs: { ...attrs, text: conditionalResult(attrs, variableMap(asmVars)) } });
}

// The feature stream where genDoc left it: options drawn after the seeds were fixed.
export const featureRng = (): Rng => featRng;
// Frame geometry, box and table looks, section starts: drawn after lookRng's attrs.
let geoRng: Rng = mulberry32(1);
// OpenType features: their own stream, added late.
let otfRng: Rng = mulberry32(1);

export function genDoc(r: Rng, styleNames: string[] = []): N {
  fxRng = mulberry32(7919);
  w14Rng = mulberry32(104729);
  lookRng = mulberry32(15485863);
  featRng = mulberry32(32452843);
  noteRng = mulberry32(141650939);
  geoRng = mulberry32(67867967);
  formRng = mulberry32(86028121);
  otfRng = mulberry32(49979687);
  asmRng = mulberry32(49979693);
  asmVars = maybe(asmRng, 0.3) ? ASM_VARS.slice(0, int(asmRng, 1, 3)) : [];
  bmNames = [];
  commentSeq = 0;
  revSeq = 0;
  seqCounters = {};
  formSeq = 0;
  seqChapters = {};
  bibIndex = false;
  const blocks: N[] = [];
  const notes: N[] = [];
  let prev = '';
  // A note paragraph's own format (utils/noteParagraph.ts), on some; off the shared stream.
  const noteFormat = () => (maybe(noteRng, 0.4) ? {
    ...(maybe(noteRng, 0.5) ? { textAlign: pick(noteRng, ['center', 'right', 'justify']) } : {}),
    ...(maybe(noteRng, 0.5) ? { indent: 1.5, indentFirst: pick(noteRng, [-1, 0, 0.5]) } : {}),
    ...(maybe(noteRng, 0.5) ? { spaceBefore: 6, spaceAfter: 3, lineHeight: '1.5' } : {}),
    ...(maybe(noteRng, 0.3) ? { tabStops: '3l;8r.' } : {}),
  } : {});
  const noteRef = (kind: 'footnote' | 'endnote'): N => {
    const n = notes.filter(x => x.attrs.kind === kind).length + 1;
    const label = maybe(r, 0.15) ? '*' : null;
    const text = label ?? (kind === 'footnote' ? String(n) : ROMAN[n - 1]);
    const id = `${kind[0]}${n}`;
    const body: N[] = [{ type: 'text', text: `Note body ${id}` }];
    if (maybe(r, 0.15)) bookmark(body);
    if (maybe(formRng, 0.1)) body.push({ type: 'text', text: ' ' }, formControl(formRng));
    notes.push({ type: 'note', attrs: { id, kind, label, text, ...noteFormat() }, content: body });
    // a note of several paragraphs: further `note` blocks of its id
    if (maybe(featRng, 0.2)) notes.push({ type: 'note', attrs: { id, kind, label: null, text: '', ...noteFormat() }, content: [{ type: 'text', text: `More of ${id}` }] });
    return { type: 'noteRef', attrs: { id, kind, text } };
  };
  for (let i = int(r, 1, 6); i > 0; i--) {
    const roll = r();
    let block: N;
    if (roll < 0.45) {
      // Title/Subtitle centre + size and Quotations' indent live in the style, and a
      // direct value equal to the style's own is suppressed on import — a styled
      // block carries heading-safe runs and no paragraph attrs of its own.
      block = maybe(r, styleNames.length ? 0.15 : 0.07)
        ? { type: 'paragraph', attrs: { styleName: pick(r, ['Title', 'Subtitle', 'Quotations', 'Caption', ...styleNames]) },
            content: runs(r, true) }
        : paragraph(r, true, true);
      // body text in a heading style (outline level "body text")
      if (block.attrs?.styleName && maybe(featRng, 0.15)) block.attrs.styleName = `Heading ${int(featRng, 1, 3)}`;
      // not beside a lone display formula: company would cost it its own line (= display)
      if (block.content && block.content[0]?.type !== 'formula' && maybe(r, 0.15)) {
        // ahead of a trailing sunk frame: a topBottom image set below the paragraph
        // top sinks behind the text on import (sinkOffsetFrames)
        const c = block.content;
        const last = c[c.length - 1];
        const at = last?.type === 'image' && last.attrs?.wrap === 'topBottom'
          && last.attrs?.wrapOffsetY > 0 ? c.length - 1 : c.length;
        c.splice(at, 0, noteRef(pick(r, ['footnote', 'endnote'])));
      }
    }
    else if (roll < 0.55) {
      block = { type: 'heading', attrs: { level: int(r, 1, 8) }, content: runs(r, true) };
      // an outline level given to a body paragraph: a heading in that paragraph's style
      // (setOutlineLevel: it lets the page end after it, as the body text did)
      if (maybe(featRng, 0.12)) Object.assign(block.attrs, { styleName: pick(featRng, ['Standard', 'Quotations', ...styleNames]), keepNext: false });
      if (maybe(r, 0.12)) bookmark(block.content);
    }
    else if (roll < 0.72) block = list(r, pick(r, ['bulletList', 'orderedList']), 0);
    else if (roll < 0.77) block = textBox(r);
    else if (roll < 0.84) block = columnsBlock(r);
    else if (roll < 0.87) block = tocBlock(r);
    else if (roll < 0.9) block = framePair(r);
    else block = table(r);
    // adjacent same-type lists merge on import (and columns fragments on export);
    // keep them apart so identity holds
    if ((block.type.endsWith('List') || block.type === 'columns') && block.type === prev) {
      blocks.push({ type: 'paragraph' });
    }
    // Beside a list item of its style a contextual block's DOCX side resolves to 0, as Word
    // draws it, where the editor keeps it (paragraphStyle.ts compares body siblings only).
    const before = blocks[blocks.length - 1];
    if (block.type.endsWith('List') && before?.attrs?.contextualSpacing) delete before.attrs.contextualSpacing;
    if (prev.endsWith('List') && block.attrs?.contextualSpacing) delete block.attrs.contextualSpacing;
    blocks.push(block);
    prev = block.type;
  }
  addObjects(blocks);
  // The first block opens section 1 as it is; only a later one can start another.
  if (blocks[0]?.attrs?.sectionBreak) delete blocks[0].attrs.sectionBreak;
  assemblyBlocks(asmRng, blocks);
  if (notes.length) blocks.push({ type: 'noteSection', content: notes });
  return { type: 'doc', content: blocks };
}
