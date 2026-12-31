// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// LibreOffice as the fuzz's second reader: each seed's ODT re-saved by soffice, and its
// DOCX converted to ODT, both read back and held against what went out. Where LibreOffice
// understands a file differently from our importer, one of the two is wrong.
import { describe, it, expect } from 'vitest';
import { execFileSync, execSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildOdt } from '../src/lib/export/odt';
import { buildDocx } from '../src/lib/export/docx';
import { edgeInsets, innerStrokeCm, insideStroke, TEXTBOX_PADDING_CM, WORD_STROKE_SHARE } from '../src/lib/editor/extensions/textBox';
import { importOdt } from '../src/lib/import/odt';
import { importRtf } from '../src/lib/import/rtf';
import { getSchema } from '@tiptap/core';
import { extensions } from '../src/lib/editor/extensions';
import { normalize, smallestStrut, stripFontHoist, unhoist, odtEffectFallback, stripShapeGrowth, wordLetters } from './normalize';
import { controlText } from '../src/lib/editor/extensions/contentControl';
import { mulberry32 } from './fuzzDoc';
import { genCase, exportArgs, expectedOptions, declaredEmpty, unhidden, importedOptions, diffLoose, omit, DOCX_LOSSY, docWideOddEven, ownSize, odtLinks, odtOpeners, relink, type FuzzOptions } from './fuzzOptions';

type N = any;
type Fmt = 'odt' | 'docx';

const schema = getSchema(extensions);
const SEEDS = Number(process.env.LO_SEEDS ?? 10); // LO_SEEDS=100 for a wide sweep
const ONLY = process.env.LO_ONLY?.split(',').map(Number); // LO_ONLY=23,26: just those seeds
const DUMP = process.env.LO_DUMP; // a path: every diff of every seed, for triage
const SOFFICE = (() => { try { execSync('command -v soffice', { stdio: 'ignore' }); return true; } catch { return false; } })();

// What LibreOffice's DOCX reader has no place for beyond Word's own list: fold marks are
// our construct, and heading numbering comes back as list styles on the heading styles.
// Neither keeps a section's vertical alignment.
const LOSSY: Record<Fmt, string[]> = { odt: ['sections.*.vAlign'], docx: [...DOCX_LOSSY, 'foldMarks', 'outline', 'spacingAtPageStart', 'sections.*.vAlign'] };

// One soffice call per batch: a cold start costs seconds, a document milliseconds. Its
// own profile, so a LibreOffice the user has open does not swallow the call.
function convertAll(files: string[], outDir: string, to = 'odt'): void {
  mkdirSync(outDir, { recursive: true });
  execFileSync('soffice', ['--headless', '--norestore', `-env:UserInstallation=file://${join(outDir, '..', 'profile')}`,
    '--convert-to', to, '--outdir', outDir, ...files], { stdio: 'pipe', timeout: 900_000 });
}

// The words of every text block in order, nested lists and tables as their path. What the
// comparison leaves out: a text box's text (LibreOffice's RTF loses a group's, among others), struck text
// (recorded changes are accepted), a field's or formula's own node (its result is text there),
// columns (sections merge) and empty blocks (LibreOffice ends a table's document with one).
function rtfBlocks(n: N, out: string[] = [], path = ''): string[] {
  const text = (x: N): string => (x.type === 'text' ? ((x.marks ?? []).some((m: N) => m.type === 'deletion') ? '' : x.text)
    : x.type === 'textBox' ? ' ' : (x.content ?? []).map(text).join(' '));
  for (const c of n.content ?? []) {
    const words = text(c).replace(/\s+/g, ' ').trim();
    // A formula cell shows the value LibreOffice recomputes.
    if (c.type === 'tableCell' && c.attrs?.formula) out.push(`${path}tableCell/p:*`);
    else if (c.type === 'paragraph' || c.type === 'heading') { if (words) out.push(`${path}${c.type === 'heading' ? `h${c.attrs.level}` : 'p'}:${words}`); }
    else if (c.type !== 'text' && c.content) rtfBlocks(c, out, c.type === 'columns' || c.type === 'column' ? path : `${path}${c.type === 'tableHeader' ? 'tableCell' : c.type}/`);
  }
  return out;
}
// Each source block's words appear in its RTF twin in order; a field adds its result to them.
const sameBlock = (a: string, b: string) => {
  const [ka, ta] = [a.slice(0, a.indexOf(':')), a.slice(a.indexOf(':') + 1)];
  if (ka !== b.slice(0, b.indexOf(':'))) return false;
  if (ta === '*') return true;
  const words = b.slice(b.indexOf(':') + 1).split(' ');
  let j = 0;
  return ta.split(' ').every((w) => { while (j < words.length && !words[j].includes(w)) j++; return j++ < words.length; });
};

// LibreOffice's own reading: pictures re-encoded, sizes rounded through cm, a width on
// every column, a hyperlink in its Internet Link style, a comment dated by its own clock;
// from DOCX an index mark is dropped, a list style "WWNum", a lone operator quoted text.
function loNoise(node: N, fmt: Fmt): N {
  const a = node.attrs ?? {};
  for (const [k, v] of Object.entries(a)) {
    if (k === 'src') a.src = 'IMG';
    // Some builds (26.8.1) re-encode a picture as their own SVM metafile, which we keep.
    else if (k === 'original' && typeof v === 'string' && v.startsWith('data:image/x-svm')) delete a[k];
    else if ((k === 'width' || k === 'height' || k === 'rowHeight') && typeof v === 'number') a[k] = Math.round(v / 3) * 3;
    else if (k === 'colwidth' || (k === 'wrapOffsetY' && v === 0)) delete a[k];
    else if ((k === 'marginLeft' || k === 'marginRight') && typeof v === 'number') { if (Math.abs(v) < 0.05) delete a[k]; else a[k] = Math.round(v * 10) / 10; }
    else if ((k === 'bulletChar' || k === 'textVertical' || k === 'alt') && fmt === 'docx') delete a[k];
    else if (k === 'textPosition' && typeof v === 'number') a[k] = Math.round(v * 2) / 2;
    // A frame's gap goes through twips (0.5cm back as 0.499); from DOCX a stroked shape's
    // comes back less some of its line, by no rule a reader could invert.
    else if (k === 'wrapDist' && typeof v === 'string') {
      if (fmt === 'docx' && a.strokeColor) delete a[k];
      else a[k] = v.split('/').map((x) => String(Math.round(Number(x) * 100) / 100)).join('/');
    }
    // 24.2 stores a shape's line width in 1/100 mm and hands 2pt back as 2.02.
    else if (k === 'strokeWidthPt' && typeof v === 'number') a[k] = Math.round(v * 4) / 4;
    else if ((k.startsWith('border') || k === 'textBorder') && typeof v === 'string') a[k] = v.replace(/^([\d.]+)pt/, (_m, w) => `${Math.round(Number(w) * 4) / 4}pt`);
    // A picture bullet's size goes through 1/100 mm.
    else if (k === 'bulletImage' && v) a[k] = { ...(v as N), width: Math.round((v as N).width), height: Math.round((v as N).height) };
    // An index entry's cross-reference rides our own namespace, which LibreOffice drops.
    else if (k === 'seeAlso' && fmt === 'odt') delete a[k];
    // Its DOCX reader keeps no field lock, and counts a drop cap of a word in letters.
    else if (k === 'locked' && fmt === 'docx') delete a[k];
    // Nor a table's alternative text and a cell's text options (probed).
    else if ((k === 'altTitle' || k === 'altText' || k === 'noWrap' || k === 'fitText') && fmt === 'docx') delete a[k];
    else if (k === 'dropCap' && fmt === 'docx' && (v as N)?.length === 0) {
      const word = /^\s*\S+/u.exec(node.content?.[0]?.text ?? '');
      a[k] = { ...(v as N), length: word ? [...word[0]].length : 0 };
    }
    // a lasting autofit rides our own namespace; its DOCX reader keeps no diagonal line or
    // picture transparency (not even its own), reads every box as growing and a plain cell
    // without a number format (Word has none); a shadow's offset comes back through 1/100 mm
    else if (k === 'autofit' || (fmt === 'docx' && (k === 'diagonalDown' || k === 'diagonalUp' || k === 'fixedHeight'
      || (k === 'opacity' && node.type === 'image') || (k === 'cellFormat' && !a.formula)))) delete a[k];
    else if (k === 'shadow' && v && typeof v === 'object') a[k] = { ...(v as N), x: Math.round((v as N).x * 4) / 4, y: Math.round((v as N).y * 4) / 4 };
    else if (k === 'latex' && fmt === 'docx') a.latex = String(v).replace(/\\text\{(.)\}/g, '$1');
    else if ((k === 'listStyleName' || k === 'listStyleType') && fmt === 'docx') delete a[k];
    else if ((k === 'styleName' || k === 'name') && typeof v === 'string') a[k] = v.replace(/ \(WW\)$/, '');
  }
  // Its DOCX reader repeats no header that is the whole table, keeping its rows together instead.
  if (fmt === 'docx' && node.type === 'table' && a.repeatHeader && (node.content ?? []).length <= (a.repeatHeader === true ? 1 : Number(a.repeatHeader))) {
    delete a.repeatHeader; a.keepRows = true;
  }
  // A note's label and a citation's fields are recomputed on its side; a table style is
  // its look baked into the cells there, so a styled table compares by its text alone.
  if (node.type === 'noteRef' || node.type === 'note') delete a.text;
  // A note's text opens with the tab LibreOffice's DOCX reader puts after the number; a
  // figure or table index is a paragraph to it.
  if (node.type === 'note' && fmt === 'docx') {
    // A custom mark comes back as the note's first run, in the symbol style.
    if (node.content?.[0]?.marks?.some((m: N) => /Symbol$/.test(m.attrs?.name ?? ''))) node.content.shift();
    // The tab is a run of its own where the text beside it carries a mark of its own
    // (a bookmark opens after it), so the emptied run goes with it.
    if (node.content?.[0]?.text) {
      node.content[0].text = node.content[0].text.replace(/^\t/, '');
      if (!node.content[0].text) node.content.shift();
    }
  }
  // Its DOCX reader spells a heading paragraph's zero spacing out.
  if (fmt === 'docx' && node.type === 'paragraph') { if (a.spaceAfter === 0) delete a.spaceAfter; if (a.spaceBefore === 0) delete a.spaceBefore; }
  // A column break is a w:br opening the paragraph: Word sets the space above on the line
  // before it, so the reader zeroes it, and the column top shows none either way (the editor
  // truncates a margin there).
  if (fmt === 'docx' && a.breakBefore === 'column') delete a.spaceBefore;
  // A columns section ends in the empty paragraph carrying its w:sectPr, and its reader
  // folds that terminator into the block before it — which loses its own space below
  // (measured: w:after="240" comes back fo:margin-bottom="0cm").
  if (fmt === 'docx' && node.type === 'columns') {
    const last = node.content?.[node.content.length - 1];
    if (last?.attrs) delete last.attrs.spaceAfter;
  }
  // Its DOCX reader makes a vertically flipped picture a drawing shape, flipped left to
  // right and turned half round: the same picture, so both compare in that form.
  if (fmt === 'docx' && node.type === 'image' && a.flipV) {
    delete a.flipV;
    if (a.flipH) delete a.flipH; else a.flipH = true;
    const rot = ((a.rotation ?? 0) + 180) % 360;
    if (rot) a.rotation = rot; else delete a.rotation;
  }
  if (node.type === 'table') canonicalGrid(node);
  if (node.type === 'tableOfContents' && fmt === 'docx' && ['tables', 'figures'].includes(a.index)) { node.attrs = undefined; delete node.content; node.type = 'paragraph'; }
  if (node.type === 'bibliographyEntry' && fmt === 'docx') node.attrs = {};
  // Word centres a display formula's paragraph; LibreOffice reads that as its alignment.
  if (fmt === 'docx' && node.type === 'paragraph' && node.content?.length === 1 && node.content[0].type === 'formula' && node.content[0].attrs?.display && a.textAlign === 'center') delete a.textAlign;
  // LibreOffice typesets a formula on load and stores the box that took in its frame, and
  // draws every formula object at full size and with its own spacing, which a re-saved one then reads as.
  if (node.type === 'formula') { delete a.width; delete a.height; delete a.drop; delete a.displayStyle; delete a.spacing; }
  if (node.attrs && !Object.keys(a).length) delete node.attrs;
  // A comment's date comes back in LibreOffice's local time; a tracked deletion wears
  // its review look (strike, underline) as formatting; a run in a character style has
  // that style's font written out beside it.
  for (const m of node.marks ?? []) {
    if (m.type === 'comment' && m.attrs) delete m.attrs.date;
    // A style name LibreOffice's DOCX reader reserves for a Word name comes back "… (WW)".
    if (m.type === 'charStyle' && m.attrs?.name) m.attrs.name = m.attrs.name.replace(/ \(WW\)$/, '');
  }
  // A tracked deletion comes back in the look of the run beside it; a raised run's
  // percentage is rounded on the way.
  if (node.marks?.some((m: N) => m.type === 'deletion' || m.type === 'insertion')) {
    node.marks = node.marks.filter((m: N) => ['deletion', 'insertion', 'link'].includes(m.type));
  }
  for (const m of node.marks ?? []) if (typeof m.attrs?.textPosition === 'number') m.attrs.textPosition = Math.round(m.attrs.textPosition * 2) / 2;
  // A run's box width goes through twips or 1/100 mm.
  for (const m of node.marks ?? []) if (typeof m.attrs?.textBorder === 'string') m.attrs.textBorder = m.attrs.textBorder.replace(/^([\d.]+)pt/, (_m: string, w: string) => `${Math.round(Number(w) * 4) / 4}pt`);
  if (node.marks?.some((m: N) => m.type === 'charStyle')) for (const m of node.marks) if (m.type === 'textStyle' && m.attrs) delete m.attrs.fontFamily;
  if (node.marks) {
    node.marks = node.marks.filter((m: N) => m.type !== 'textStyle' || Object.keys(m.attrs ?? {}).length);
    if (!node.marks.length) delete node.marks;
  }
  if (node.marks?.some((m: N) => m.type === 'link')) {
    node.marks = node.marks.filter((m: N) => m.type !== 'underline');
    for (const m of node.marks) if (m.type === 'textStyle' && m.attrs) delete m.attrs.color;
    node.marks = node.marks.filter((m: N) => m.type !== 'textStyle' || Object.keys(m.attrs ?? {}).length);
    if (!node.marks.length) delete node.marks;
  }
  // A paragraph in a text box loses its own field and rule lines on the way.
  if (node.type === 'textBox') for (const p of node.content ?? []) for (const k of Object.keys(p.attrs ?? {})) if (k === 'backgroundColor' || k.startsWith('border')) delete p.attrs[k];
  // A drawing shape's text (any box but a plain frame) is LibreOffice's own, poorer than
  // a frame's: character styles turn direct, bookmarks and fields go, the language is
  // spelled out, a ruby is its base text, a tracked deletion is carried out and trailing
  // empty paragraphs go but one. Only its words compare; fuzz-roundtrip checks the rest
  // through our reader. A preset's path is left out by normalize, so it names a shape too.
  if (fmt === 'odt' && node.type === 'textBox' && ((node.attrs?.shapeKind ?? 'textbox') !== 'textbox' || node.attrs?.shapePath || node.attrs?.shapePreset)) {
    const words = (n: N): string => n.type === 'text' ? (n.marks?.some((m: N) => m.type === 'deletion') ? '' : n.text)
      : n.type === 'ruby' ? n.attrs.base : (n.content ?? []).map(words).join('');
    node.content = (node.content ?? []).map((b: N) => ({ type: 'paragraph', ...(words(b) ? { content: [{ type: 'text', text: words(b) }] } : {}) }));
    while (node.content.length > 1 && !node.content[node.content.length - 1].content) node.content.pop();
  }
  if (node.content) {
    // Its DOCX reader drops an index mark; beside a ruby it moves one and flattens the
    // ruby to its base text, so both compare as that.
    const ruby = node.content.some((c: N) => c.type === 'ruby'), mark = node.content.some((c: N) => c.type === 'indexEntry');
    node.content = node.content.filter((c: N) => !((fmt === 'docx' || ruby) && c.type === 'indexEntry'))
      .map((c: N) => (fmt === 'odt' && ruby && mark && c.type === 'ruby' ? { type: 'text', text: c.attrs.base } : loNoise(c, fmt)));
    // Its DOCX reader puts a drop cap's page break on an empty paragraph of its own.
    if (fmt === 'docx') node.content = node.content.filter((c: N, i: number) => {
      const next = node.content[i + 1];
      if (c.type !== 'paragraph' || c.content || c.attrs?.breakBefore !== 'page' || Object.keys(c.attrs).length > 1 || !next?.attrs?.dropCap) return true;
      next.attrs.breakBefore = 'page';
      return false;
    });
    // A document may not end on a table in Writer, so one gets a paragraph after it
    // (ahead of the notes, which the model keeps last).
    const end = node.content.length - (node.content[node.content.length - 1]?.type === 'noteSection' ? 2 : 1);
    const last = node.content[end], prev = node.content[end - 1];
    if (node.type === 'doc' && last?.type === 'paragraph' && !last.content && !last.attrs && prev?.type === 'table') node.content.splice(end, 1);
    if (!node.content.length) delete node.content;
  }
  return node;
}
// A Writer table is rows of cells with no column grid: a grid line no cell edge meets does
// not exist there, so a span across it comes back one column less, its width kept (probed,
// from ODT and DOCX). Both sides compare with such lines taken out.
function canonicalGrid(table: N): void {
  const rows: N[] = table.content ?? [];
  const taken: Set<number>[] = rows.map(() => new Set());
  const edges = new Set<number>(), placed: { cell: N; at: number }[] = [];
  rows.forEach((row, ri) => {
    let col = 0;
    for (const cell of row.content ?? []) {
      while (taken[ri].has(col)) col++;
      const cs = cell.attrs?.colspan ?? 1, rs = cell.attrs?.rowspan ?? 1;
      for (let r = ri; r < Math.min(ri + rs, rows.length); r++) for (let c = col; c < col + cs; c++) taken[r].add(c);
      edges.add(col).add(col + cs);
      placed.push({ cell, at: col });
      col += cs;
    }
  });
  for (const { cell, at } of placed) {
    const cs = cell.attrs?.colspan ?? 1;
    let n = 1;
    for (let k = at + 1; k < at + cs; k++) if (edges.has(k)) n++;
    if (n === cs) continue;
    if (n > 1) cell.attrs.colspan = n; else delete cell.attrs.colspan;
  }
}

// LibreOffice's DOCX reader makes every numbering a named list style ("WWNum1"), whose
// levels hold a list's start and label text: a list compares with those taken onto it.
function foldListStyles(node: N, list: Record<string, N>, style: N = null, depth = 0): N {
  if (isList(node)) {
    style = depth === 0 ? list[node.attrs?.listStyleName] ?? null : style;
    const level = style && !style.multilevel ? style.levels?.[depth] : null;
    if (level?.kind === 'number' && node.type === 'orderedList') {
      const a = (node.attrs ??= {});
      if (a.start == null && level.startAt != null) a.start = level.startAt;
      if (a.numPrefix == null && a.numSuffix == null) {
        if (level.numPrefix != null) a.numPrefix = level.numPrefix;
        if (level.numSuffix != null) a.numSuffix = level.numSuffix;
      }
    }
    depth++;
  }
  for (const c of node.content ?? []) foldListStyles(c, list, style, depth);
  return node;
}

// A table style is its look baked into the cells on LibreOffice's side, and a formula
// cell shows the value it recomputes in its locale's format: the authored document's
// styled tables compare by their text alone, its formula cells by nothing.
type Marked = { styled: Set<number>; formulas: Set<string> };
function markedTables(doc: N): Marked {
  const styled = new Set<number>(), formulas = new Set<string>();
  (doc.content ?? []).forEach((b: N, i: number) => {
    if (b.type !== 'table') return;
    if (b.attrs?.tableStyle) styled.add(i);
    b.content?.forEach((row: N, r: number) => row.content?.forEach((cell: N, c: number) => { if (cell.attrs?.formula) formulas.add(`${i}/${r}/${c}`); }));
  });
  return { styled, formulas };
}
function bareTables(doc: N, marked: Marked, fmt: Fmt): N {
  doc.content?.forEach((b: N, i: number) => {
    if (b.type !== 'table') return;
    if (marked.styled.has(i)) {
      delete b.attrs?.tableStyle; delete b.attrs?.tableLook;
      (function bare(n: N) { delete n.marks; if (n.attrs) { delete n.attrs.region; if (!Object.keys(n.attrs).length) delete n.attrs; } for (const c of n.content ?? []) bare(c); })(b);
    }
    b.content?.forEach((row: N, r: number) => row.content?.forEach((cell: N, c: number) => {
      if (!marked.formulas.has(`${i}/${r}/${c}`)) return;
      delete cell.content;
      if (fmt === 'docx' && cell.attrs) { delete cell.attrs.formula; delete cell.attrs.cellFormat; if (!Object.keys(cell.attrs).length) delete cell.attrs; }
    }));
  });
  return doc;
}
// Via DOCX a caption's chapter number (STYLEREF \s before the SEQ) is not read: the
// separator stays as text, the counter counts on without a chapter.
function loSeqChapters(node: N): N {
  if (!node.content) return node;
  node.content = node.content.flatMap((c: N) => {
    if (c.type !== 'sequenceField' || !c.attrs?.chapterLevel) return [loSeqChapters(c)];
    const { chapterLevel: _l, chapter: _c, chapterSep, ...attrs } = c.attrs;
    const sep = chapterSep ?? '.';
    return [...(sep ? [{ type: 'text', text: sep, ...(c.marks ? { marks: c.marks } : {}) }] : []), { ...c, attrs }];
  });
  return node;
}
// A form control in a box is drawing text to LibreOffice, which keeps only its text there;
// via DOCX it renames the bookmark Word puts round a legacy field ("Text1 Copy 1"), as
// its fieldmark takes the name.
function loControls(node: N, fmt: Fmt, inBox = false): N {
  if (!node.content) return node;
  node.content = node.content.map((c: N) => {
    if (c.type === 'contentControl' && inBox && fmt === 'odt') return { type: 'text', text: controlText(c.attrs ?? {}), ...(c.marks ? { marks: c.marks } : {}) };
    if (c.type === 'contentControl' && fmt === 'docx' && c.marks) c.marks = c.marks.filter((m: N) => !(m.type === 'bookmark' && / Copy \d+$/.test(m.attrs?.name)));
    return loControls(c, fmt, inBox || c.type === 'textBox');
  });
  return node;
}
// LibreOffice takes a DOCX inset over as it is and counts it from the box's edge, Word from
// the stroke's inner side: there the text stands half a stroke closer to the edge.
function edgeCounted(node: N): N {
  const a = node.attrs;
  if (node.type === 'textBox' && innerStrokeCm(a) > 0) {
    const { side, top, bottom } = edgeInsets(a, WORD_STROKE_SHARE), read = (cm: number) => insideStroke(a, cm);
    const own = (cm: number, or: number) => (Math.abs(cm - or) > 0.01 ? cm : undefined);
    Object.assign(a, { paddingCm: own(read(side), TEXTBOX_PADDING_CM), paddingTopCm: own(read(top), read(side)), paddingBottomCm: own(read(bottom), read(side)) });
  }
  for (const c of node.content ?? []) edgeCounted(c);
  return node;
}
// Writer groups no embedded object: from our ODT a grouped chart is its picture alone and a
// grouped box keeps a fixed height. Via DOCX WordArt gains the inset LibreOffice gives fontwork
// Via DOCX, too, a chart in a group after another chart confuses LibreOffice (26.2, a bug):
// its ODT names the group's chart object for an earlier chart as well and leaves another's
// out, so with any grouped picture the charts compare as their pictures' alt text alone.
const hasGroupedPicture = (n: N): boolean => (n.type === 'frameGroup' && (n.content ?? []).some((c: N) => c.type === 'image'))
  || (n.content ?? []).some(hasGroupedPicture);
function loObjects(node: N, fmt: Fmt, inGroup = false, chartsAsPictures = fmt === 'docx' && hasGroupedPicture(node)): N {
  if (chartsAsPictures && node.type === 'image' && node.attrs) for (const k of ['chart', 'src', 'object']) delete node.attrs[k];
  if (fmt === 'odt' && inGroup && node.attrs) {
    if (node.type === 'image') for (const k of ['chart', 'alt', 'src', 'object']) delete node.attrs[k];
    if (node.type === 'textBox') delete node.attrs.fixedHeight;
  }
  if (fmt === 'docx' && node.type === 'textBox' && node.attrs?.textWarp) {
    delete node.attrs.paddingCm;
    // and fontwork text, which it never hyphenates, says so
    for (const p of node.content ?? []) if (p.attrs) delete p.attrs.noHyphenation;
  }
  for (const c of node.content ?? []) loObjects(c, fmt, inGroup || node.type === 'frameGroup', chartsAsPictures);
  return node;
}
// What LibreOffice does not read from a DOCX: Word's OpenType features (w14 ligatures,
// number forms, stylistic sets; it keeps them for DOCX alone, as it does w14 effects) and
// an INCLUDETEXT field, which stays an unhandled field holding the source's text, no section.
function loDocxReads(node: N): N {
  if (node.attrs?.linkSource) delete node.attrs.linkSource;
  if (node.marks) {
    for (const m of node.marks) if (m.type === 'textStyle' && m.attrs?.fontFeatures) delete m.attrs.fontFeatures;
    node.marks = node.marks.filter((m: N) => m.type !== 'textStyle' || Object.values(m.attrs ?? {}).some((v) => v != null));
    if (!node.marks.length) delete node.marks;
  }
  for (const c of node.content ?? []) loDocxReads(c);
  return node;
}
const loContent = (doc: N, fmt: Fmt, marked: Marked) => bareTables(loNoise(loObjects(stripShapeGrowth(stripFontHoist(normalize(unhoist(loControls(fmt === 'docx' ? loSeqChapters(loDocxReads(structuredClone(doc))) : structuredClone(doc), fmt))))), fmt), fmt), marked, fmt);

// The canonical options as LibreOffice hands them back: a chapter field's cached name is
// recomputed (and via DOCX, a STYLEREF field is not read at all).
function loOptions(canon: N, fmt: Fmt, opts: FuzzOptions, authored: boolean): N {
  // Via DOCX a zone's runs come back in the look LibreOffice gives fields and headings,
  // so there a zone compares by its text and fields alone.
  const zoneFix = (zone: N): void => {
    // A zone's lists and tables read back as the body's do.
    if (zone?.content) zone.content = zone.content.map((b: N) => loNoise(b, fmt));
    for (const p of zone?.content ?? []) {
      // the space between a chapter's number and name is a run of its own there
      if (fmt === 'docx') p.content = p.content?.map((c: N) => (c.type === 'chapterField' && c.attrs?.display === 'number-and-name' ? { type: 'text', text: ' ' } : c))
        .filter((c: N) => c.type !== 'chapterField').map((c: N) => (c.type === 'text' ? { type: 'text', text: c.text } : { type: c.type }))
        .reduce((out: N[], c: N) => { const last = out[out.length - 1]; if (last?.type === 'text' && c.type === 'text') last.text += c.text; else out.push(c); return out; }, []);
      for (const c of p.content ?? []) if (c.type === 'chapterField') delete c.attrs.text;
      if (p.content && !p.content.length) delete p.content;
    }
  };
  // A style naming itself as next names the default; a rule's width is rounded through cm.
  for (const [name, st] of Object.entries(canon.styles ?? {}) as [string, N][]) {
    if (!st) continue;
    if (st.next === name) st.next = null;
    for (const [k, v] of Object.entries(st.para ?? {})) if (k.startsWith('border') && typeof v === 'string') st.para[k] = (v as string).replace(/^([\d.]+)pt/, (_m, w) => `${Math.round(Number(w) * 4) / 4}pt`);
  }
  for (const s of canon.sections) {
    // Via DOCX the fold marks lose their name and come back as the plain lines they are
    // drawn with, in the header's first paragraph: a header holding nothing else is none.
    if (fmt === 'docx' && !authored && opts.foldMarks) {
      for (const k of ['header', 'headerFirst', 'headerEven']) {
        const first = s[k]?.content?.[0];
        if (first?.content) first.content = first.content.filter((c: N) => c.type !== 'textBox');
        if (first?.content && !first.content.length) delete first.content;
        const kept = (s[k]?.content ?? []).filter((p: N, i: number) => i > 0 || p.content || p.attrs);
        if (s[k] && !kept.length) s[k] = null;
      }
      if (!s.header && !s.headerFirst && !s.headerEven) s.headerDist = null;
    }
    for (const k of ['header', 'footer', 'headerFirst', 'footerFirst', 'headerEven', 'footerEven']) zoneFix(s[k]);
  }
  // Custom properties come back sorted by name.
  if (canon.props?.custom) canon.props.custom = [...canon.props.custom].sort((x: N, y: N) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
    const out = fmt === 'docx' && authored ? relink(docWideOddEven(canon)) : canon;
  // A linked section's first page with none before it to inherit: its DOCX reader shows the
  // running zone there (Word's own reading is unprobed).
  if (fmt === 'docx' && authored) {
    for (const s of out.sections) for (const z of ['header', 'footer']) {
      if (s[`${z}Linked`] && s.differentFirstPage && s[`${z}First`] == null) s[`${z}First`] = s[z];
    }
  }
  // Odd/even is document-wide in DOCX, but a section with no zone at all has nothing to
  // tell the two pages apart, so LibreOffice writes none back for it.
  const zones = ['header', 'footer', 'headerFirst', 'footerFirst', 'headerEven', 'footerEven'];
  if (fmt === 'docx') for (const s of out.sections) if (zones.every((k) => !s[k])) s.differentOddEven = false;
  return out;
}

// LibreOffice's DOCX import drops the variable from an IF field's condition (declared or
// not; probed with 26.2): conditional text comes back a foreign field. Its bug, not copied.
function noConditions(node: N): N {
  if (node.content) node.content = node.content.filter((c: N) => c.type !== 'conditionalText'
    && !(c.type === 'foreignField' && String(c.attrs?.code ?? '').includes('conditional-text'))).map(noConditions);
  return node;
}

// Every leaf that differs, for the LO_DUMP triage file (firstDiff stops at the first).
function allDiffs(a: N, b: N, path = '$', out: string[] = []): string[] {
  if (out.length >= 12 || (a == null && b == null)) return out;
  if (typeof a === 'number' && typeof b === 'number') { if (Math.abs(a - b) > 0.02) out.push(`${path}: ${a} vs ${b}`); return out; }
  if (typeof a !== typeof b || a == null || b == null || typeof a !== 'object') {
    if (!Object.is(a, b)) out.push(`${path}: ${JSON.stringify(a)?.slice(0, 300)} vs ${JSON.stringify(b)?.slice(0, 300)}`);
    return out;
  }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) allDiffs(a[k], b[k], `${path}.${k}`, out);
  return out;
}

// Writer joins two tables that touch, as its DOCX reader finds ours; that reader also
// swallows the blocks after an index field with no entries, and restructures a list in a
// table cell, a floating picture in a list item and a list three deep: nothing to compare.
const adjacentTables = (doc: N) => (doc.content ?? []).some((b: N, i: number) => b.type === 'table' && doc.content[i + 1]?.type === 'table');
const emptyIndex = (doc: N) => (doc.content ?? []).some((b: N) => b.type === 'tableOfContents' && !(b.attrs?.entries ?? []).length);
const has = (n: N, test: (x: N) => boolean): boolean => test(n) || (n.content ?? []).some((c: N) => has(c, test));
const listInCell = (doc: N) => has(doc, (n) => n.type === 'tableCell' && has(n, (x) => /List$/.test(x.type)));
const floating = (n: N) => has(n, (x) => x.type === 'image' && x.attrs?.wrap && x.attrs.wrap !== 'inline');
const floatInList = (doc: N) => has(doc, (n) => n.type === 'listItem' && floating(n))
  || (doc.content ?? []).some((b: N, i: number) => isList(b) && doc.content[i + 1] && floating(doc.content[i + 1]));
const isList = (n: N) => /List$/.test(n.type);
const deepList = (doc: N) => has(doc, (n) => isList(n) && (n.content ?? []).some((li: N) => (li.content ?? []).some((x: N) => isList(x) && (x.content ?? []).some((li2: N) => (li2.content ?? []).some(isList)))));
// It also moves the paragraphs before a drop cap in a table cell into the next cell.
const capInCell = (doc: N) => has(doc, (n) => n.type === 'tableCell' && has(n, (x) => !!x.attrs?.dropCap));
// Its DOCX reader folds a continuous section into the one before (its page style changes
// only at a page break), with the zones and setup the section brought.
const continuousSection = (doc: N) => (doc.content ?? []).some((b: N) => b.attrs?.sectionBreak && b.attrs.breakBefore !== 'page');
const hardForDocx = (doc: N) => adjacentTables(doc) || emptyIndex(doc) || listInCell(doc) || floatInList(doc) || deepList(doc) || capInCell(doc) || continuousSection(doc);

describe.skipIf(!SOFFICE)('fuzz through LibreOffice (needs soffice on PATH)', () => {
  const work = mkdtempSync(join(tmpdir(), 'lo-fuzz-'));
  const cases = (ONLY ?? Array.from({ length: SEEDS }, (_, i) => i + 1)).map((seed) => ({ seed, ...genCase(mulberry32(seed)) }));
  const dump: string[] = [];

  for (const [fmt, build] of [['odt', buildOdt], ['docx', buildDocx]] as const) {
    it(`${cases.length} seeds as ${fmt.toUpperCase()}: LibreOffice reads them as they were written`, async () => {
      const dir = join(work, fmt);
      mkdirSync(dir, { recursive: true });
      const files: string[] = [];
      for (const c of cases) {
        const f = join(dir, `seed-${c.seed}.${fmt}`);
        writeFileSync(f, await build(c.doc, ...exportArgs(c.opts)));
        files.push(f);
      }
      convertAll(files, join(dir, 'out'));
      for (const c of cases) {
        const f = join(dir, 'out', `seed-${c.seed}.odt`);
        if (!existsSync(f)) { expect.soft(f, `seed ${c.seed}: LibreOffice wrote no file`).toBe(''); continue; }
        const res = importOdt(new Uint8Array(readFileSync(f)));
        const marked = markedTables(c.doc);
        const read = fmt === 'docx' ? noConditions(res.content) : res.content;
        const got = loContent(foldListStyles(read, res.styles?.list ?? {}), fmt, marked);
        const held = fmt === 'docx' ? edgeCounted(noConditions(unhidden(structuredClone(c.doc)))) : structuredClone(c.doc);
        const want = odtOpeners(loContent(smallestStrut(odtEffectFallback(held, fmt === 'odt'), ownSize(c.opts.styles)), fmt, marked), got);
        const skipContent = fmt === 'docx' && hardForDocx(c.doc);
        // Loose on numbers: a size or padding comes back a thousandth off through cm.
        const diff = skipContent ? null : diffLoose(want, got);
        expect.soft(diff, `seed ${c.seed}: content via ${fmt}`).toBeNull();
        // LibreOffice's own file holds no link: a section whose zones equal the previous one's reads as linked
        const exp = odtLinks(omit(loOptions(declaredEmpty(expectedOptions(c.opts), c.doc, fmt), fmt, c.opts, true), LOSSY[fmt]));
        const imp = omit(loOptions(importedOptions(res, c.opts), fmt, c.opts, false), LOSSY[fmt]);
        // A file naming no language gets LibreOffice's own; via DOCX a page-number start
        // needs a leading paragraph to ride on.
        if (exp.language == null) { delete exp.language; delete imp.language; }
        if (fmt === 'docx' && continuousSection(c.doc)) { delete exp.sections; delete imp.sections; }
        if (fmt === 'docx' && !['paragraph', 'heading'].includes(c.doc.content?.[0]?.type)) { delete exp.pageNumberStart; delete imp.pageNumberStart; }
        const optDiff = diffLoose(fmt === 'docx' ? wordLetters(exp) : exp, imp);
        expect.soft(optDiff, `seed ${c.seed}: options via ${fmt}`).toBeNull();
        if (DUMP) dump.push(`## seed ${c.seed} ${fmt}: warnings=${JSON.stringify(res.warnings)}`,
          ...(skipContent ? ['  C (not compared)'] : allDiffs(want, got).map((d) => `  C ${d}`)), ...allDiffs(exp, imp).map((d) => `  O ${d}`));
      }
      if (DUMP) writeFileSync(DUMP, dump.join('\n') + '\n');
    }, 900_000);
  }

  it(`${cases.length} seeds as LibreOffice's RTF: our RTF reader keeps every block's words`, async () => {
    const dir = join(work, 'rtf');
    mkdirSync(dir, { recursive: true });
    const files: string[] = [];
    for (const c of cases) {
      const f = join(dir, `seed-${c.seed}.odt`);
      writeFileSync(f, await buildOdt(c.doc, ...exportArgs(c.opts)));
      files.push(f);
    }
    convertAll(files, join(dir, 'out'), 'rtf');
    for (const c of cases) {
      const f = join(dir, 'out', `seed-${c.seed}.rtf`);
      if (!existsSync(f)) { expect.soft(f, `seed ${c.seed}: LibreOffice wrote no RTF`).toBe(''); continue; }
      const res = importRtf(new Uint8Array(readFileSync(f)));
      expect.soft(() => schema.nodeFromJSON(res.content).check(), `seed ${c.seed}: RTF schema`).not.toThrow();
      const want = rtfBlocks(c.doc), got = rtfBlocks(res.content);
      // In order; a block of fields alone has words only on the RTF side.
      let j = 0;
      const bad = want.find((w) => { while (j < got.length && !sameBlock(w, got[j])) j++; return j++ >= got.length; });
      expect.soft(bad ?? null, `seed ${c.seed}: RTF blocks`).toBeNull();
    }
  }, 900_000);
});
