// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Shared round-trip comparison: reduce editor JSON to a canonical shape (defaults
// dropped, marks sorted, adjacent identical runs merged) and report the first diff.
import { MAX_HEADING_LEVEL } from '../src/lib/styles/headings';
import { wrapGap } from '../src/lib/editor/extensions/image';
import { FONTLESS_INLINE } from '../src/lib/import/odt';
import { childCycle, defaultOrderedTypeAt, ROOT_ORDERED_CYCLE, type OrderedCycle } from '../src/lib/utils/orderedListTypes';
import { unzipSync, strFromU8 } from 'fflate';

type N = any;

const ORDERED_DEFAULTS: Record<string, unknown> = {
  textAlign: 'left', lineHeight: null, spaceBefore: null, spaceAfter: null,
  listStyleType: 'decimal', start: 1, rowHeight: null, colspan: 1, rowspan: 1,
  type: null, level: undefined, rotation: 0, wrap: 'inline',
  shapeKind: 'textbox', fillColor: '#FFFFFF', strokeColor: '#000000', strokeWidthPt: 1,
  fixed: false, locked: false, key1: '',
  joinPrev: false, // pageBreaks.ts's split marker; the export merges the halves
  marginLeft: 0, marginRight: 0, marginTop: 0, marginBottom: 0, // a table's, once a command has touched them
  alt: '', inFront: false, paddingCm: 0.15, flipV: false, flipH: false, textVertical: false, textVAlign: 'top', // the editor's own picture and box defaults
  wrapFromPage: false,
  cantSplit: false, fixedHeight: false, // tableRow.ts and textBox.ts defaults
  continueNumbering: false, // orderedList.ts
  wrapFromBody: false, wrapFromCarrier: false,
  // index attrs the DOCX TOC field has no switch for come back at their defaults
  maxLevel: MAX_HEADING_LEVEL, minLevel: 1, outline: true, leader: '.', citationStyle: 'key',
};

// Schema defaults whose attr name other node types use with another default: the editor
// spells them out, both importers leave them out.
const TYPE_DEFAULTS: Record<string, Record<string, unknown>> = {
  columns: { separator: false },
  tableOfContents: { pageNumbers: true, links: true },
  sequenceField: { format: '1', chapterLevel: 0, chapterSep: '.', chapter: '' },
  crossRef: { kind: 'bookmark', link: true },
  indexEntry: { key1: '', key2: '', seeAlso: '' },
  contentControl: { kind: 'text', alias: '', tag: '', placeholder: '', text: '', checked: false, checkedChar: '☒',
    uncheckedChar: '☐', items: [], date: '', dateFormat: '', dateLang: '', legacy: false, legacyProps: {}, docxSdt: '' },
  chapterField: { display: 'name' },
};

// Inline atoms that carry no mark into either file (see normalize below).
const MARKLESS_ATOMS = new Set(['formula', 'image', 'hardBreak']);

// Mark-attr defaults dropped like ORDERED_DEFAULTS is for node attrs.
const MARK_DEFAULTS: Record<string, unknown> = {
  plain: false, // link.ts default; the DOCX importer writes it out explicitly
  target: '_blank', rel: 'noopener noreferrer nofollow', // link.ts defaults, which no file carries
};

// Note, comment and revision ids are importer-generated (ftn1/footnote1/…, c1 vs w0,
// Word's numeric w:id); remap them to their order of appearance so only the pairing is
// compared, not the naming scheme. Sequence numbers are recounted the way the editor
// does on load (per category, document order) — the DOCX field carries no cached rank.
function canonNoteIds(doc: N): void {
  const map = new Map<string, string>();
  const comments = new Map<string, string>();
  const revs = new Map<string, string>();
  const seq: Record<string, number> = {};
  (function walk(n: N) {
    if ((n.type === 'noteRef' || n.type === 'note') && n.attrs?.id != null) {
      if (!map.has(n.attrs.id)) map.set(n.attrs.id, `n${map.size + 1}`);
      n.attrs = { ...n.attrs, id: map.get(n.attrs.id) };
    }
    if (n.type === 'sequenceField' && n.attrs) {
      const c = String(n.attrs.category ?? 'figure');
      seq[c] = (seq[c] ?? 0) + 1;
      n.attrs = { ...n.attrs, number: seq[c] };
    }
    for (const m of n.marks ?? []) {
      if (m.type === 'comment' && m.attrs?.id != null) {
        if (!comments.has(m.attrs.id)) comments.set(m.attrs.id, `c${comments.size + 1}`);
        m.attrs = { ...m.attrs, id: comments.get(m.attrs.id) };
      }
      if ((m.type === 'insertion' || m.type === 'deletion') && m.attrs?.id != null) {
        if (!revs.has(m.attrs.id)) revs.set(m.attrs.id, `rv${revs.size + 1}`);
        m.attrs = { ...m.attrs, id: revs.get(m.attrs.id) };
      }
    }
    for (const c of n.content ?? []) walk(c);
  })(doc);
}

// A frame's stacking rank compares as its place in the stack: LibreOffice numbers every
// object afresh on save, ties in document order, which is how the editor breaks them.
// An inline frame overlaps nothing, and DOCX gives it no rank at all. What a group or a box
// holds stacks within it, as one frame among the others.
let frameRanks = new WeakMap<object, number>();
function canonFrameOrder(doc: N): void {
  frameRanks = new WeakMap();
  const z = (n: N) => Number(n.attrs?.zIndex) || 0;
  (function rank(holder: N) {
    const frames: N[] = [];
    (function walk(n: N) {
      for (const c of n.content ?? []) {
        const frame = c.type === 'image' || c.type === 'textBox' || c.type === 'frameGroup';
        if (frame && (c.attrs?.wrap ?? 'inline') !== 'inline') frames.push(c);
        if (frame) rank(c); else walk(c);
      }
    })(holder);
    frames.map((n, i) => ({ n, i })).sort((a, b) => z(a.n) - z(b.n) || a.i - b.i)
      .forEach(({ n }, k) => frameRanks.set(n, k));
  })(doc);
}

const toSecond = (date: N): N => {
  const t = typeof date === 'string' ? Date.parse(date) : NaN;
  return Number.isNaN(t) ? date : Math.floor(t / 1000);
};

export function normalize(node: N): N {
  if (node.type === 'doc') { canonNoteIds(node); canonFrameOrder(node); }
  const out: N = { type: node.type };
  if (node.text != null) out.text = node.text;
  // An inline atom wears the marks of the run around it — a formula's font, a picture's
  // or a line break's inherited comment. None of them paints, and no file carries them.
  if (node.marks?.length && !MARKLESS_ATOMS.has(node.type)) {
    const marks = node.marks
      .map((m: N) => {
        const mm: N = { type: m.type };
        // An empty string is the picker's "unset" (a font family, say) — no value at all,
        // and an empty list (a comment with no replies) is the same nothing.
        const attrs = Object.fromEntries(Object.entries(m.attrs ?? {})
          .filter(([k, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length) && MARK_DEFAULTS[k] !== v)
          .map(([k, v]) => [k, typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : v]));
        // ODF keeps the authored (naive local) comment/revision date, DOCX re-serializes
        // the same instant as UTC — compare the instant, to the second, as files keep it.
        if ((m.type === 'comment' || m.type === 'insertion' || m.type === 'deletion')
            && typeof attrs.date === 'string') attrs.date = toSecond(attrs.date);
        if (m.type === 'comment' && Array.isArray(attrs.replies)) attrs.replies = attrs.replies.map((r: N) => ({ ...r, date: toSecond(r.date) }));
        if (Object.keys(attrs).length) mm.attrs = attrs;
        return mm;
      })
      .filter((m: N) => m.type !== 'textStyle' || m.attrs) // a textStyle with nothing left says nothing
      .sort((a: N, b: N) => a.type.localeCompare(b.type));
    if (marks.length) out.marks = marks;
  }
  const attrs: N = {};
  // An auto date/time field re-evaluates on load (the DOCX importer stamps "now"), so
  // its cached value is presentational; a citation's text label is derived the same way,
  // as a preset box's outline and text area are, from its preset and size.
  const volatileKey = (k: string) =>
    (node.type === 'dateTimeField' && k === 'value' && node.attrs?.fixed !== true)
    || (node.type === 'bibliographyEntry' && k === 'text')
    // a document information field's cached text: LibreOffice refills it from the properties
    || (node.type === 'docInfoField' && k === 'text')
    || (node.type === 'textBox' && node.attrs?.shapePreset && (k === 'shapePath' || k === 'shapeTextArea'))
    // an editable chart's picture is drawn from its table, and its file parts written from it
    || (node.type === 'image' && node.attrs?.chart && (k === 'src' || k === 'object'));
  for (const [k, v] of Object.entries(node.attrs ?? {})) {
    if (v == null) continue;
    if (k in ORDERED_DEFAULTS && ORDERED_DEFAULTS[k] === v) continue;
    const typeDefault = TYPE_DEFAULTS[node.type]?.[k];
    if (typeDefault === v || (typeof v === 'object' && JSON.stringify(typeDefault) === JSON.stringify(v))) continue;
    if (volatileKey(k)) continue;
    if (k === 'zIndex') continue;
    // A list starting at 1 has nothing to count on from, and no style means no space to undo.
    if (k === 'numberingId') continue; // a file's own name for a numbering
    if (k === 'continueNumbering' && (node.attrs?.start ?? 1) === 1) continue;
    if ((k === 'spaceBefore' || k === 'spaceAfter') && v === 0 && node.type === 'paragraph' && !node.attrs?.styleName) continue;
    // An index with no cached row and one never generated both generate on mount.
    if (node.type === 'tableOfContents' && k === 'entries' && Array.isArray(v) && !v.length) continue;
    // What a block does anyway: a heading keeps with the next one, a paragraph needs not.
    if (k === 'keepNext' && v === (node.type === 'heading')) continue;
    if (k === 'colwidth') { attrs.colwidth = 'CW'; continue; } // ratios compared separately
    // A frame's gap as drawn: the text's side beside a side wrap, above and below for
    // every mode that wraps; zero is no gap at all.
    if (k === 'wrapDist') {
      const g = wrapGap(v), w = node.attrs?.wrap;
      const sides = w === 'left' ? [g.top, g.bottom, g.right] : w === 'right' ? [g.top, g.bottom, g.left] : w === 'topBottom' ? [g.top, g.bottom] : [];
      if (sides.some((x) => x > 0)) attrs.wrapDist = sides.join('/');
      continue;
    }
    // The DOCX importer keeps the OMML serializer's trailing space on purpose
    // (re-serialize-to-itself); the ODT annotation is the authored string. Same formula.
    if (k === 'latex') { attrs.latex = String(v).trim(); continue; }
    attrs[k] = v;
  }
  // An import states a wrapped frame's place at its paragraph's top, which the editor leaves out.
  if (attrs.wrapOffsetY === 0 && /^(left|right|topBottom)$/.test(attrs.wrap) && !attrs.wrapFromPage && !attrs.wrapFromBody) delete attrs.wrapOffsetY;
  if (node.attrs?.level != null) attrs.level = node.attrs.level;
  if (frameRanks.get(node)) attrs.zIndex = frameRanks.get(node);
  if (Object.keys(attrs).length) out.attrs = attrs;
  if (node.content?.length) {
    // merge adjacent identical text nodes so run-splitting differences don't matter
    const kids: N[] = [];
    // A file's side-wrapped or band picture or box counts from its paragraph's top wherever its
    // anchor stands in the text, so an import leads the block with it, sides first, then bands
    // top to bottom (sinkOffsetFrames, as an edit does: leadBandsPlugin).
    const placed = (c: N) => (c.type === 'image' || c.type === 'textBox')
      && !c.attrs?.wrapFromPage && !c.attrs?.wrapFromBody && typeof c.attrs?.anchorPage !== 'number';
    const rank = (c: N) => !placed(c) ? Infinity : c.attrs?.wrap === 'left' || c.attrs?.wrap === 'right' ? -Infinity
      : c.attrs?.wrap === 'topBottom' ? c.attrs.wrapOffsetY ?? 0 : Infinity;
    for (const c of node.content.map(normalize).sort((a: N, b: N) => rank(a) - rank(b) || 0)) {
      const prev = kids[kids.length - 1];
      if (prev && prev.type === 'text' && c.type === 'text' &&
          JSON.stringify(prev.marks ?? null) === JSON.stringify(c.marks ?? null)) {
        prev.text += c.text;
      } else kids.push(c);
    }
    out.content = kids;
  }
  return out;
}

export function firstDiff(a: N, b: N, path = '$'): string | null {
  if (typeof a !== typeof b) return `${path}: type ${typeof a} vs ${typeof b}`;
  if (typeof a !== 'object' || a === null || b === null) {
    return Object.is(a, b) ? null : `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const d = firstDiff(a[k], b[k], `${path}.${k}`);
    if (d) return d;
  }
  return null;
}

// A block's own font pushed down onto its runs, so a hoisted font and a run-level one
// compare as the same document.
export function unhoist(node: any): any {
  const { fontSize, fontFamily } = node.attrs ?? {};
  if ((fontSize || fontFamily) && node.content) {
    // Its page fields and other atoms too, which render in the block's font as well; a box or
    // a picture shows no font of the line it stands in.
    for (const c of node.content) {
      if (FONTLESS_INLINE.has(c.type)) continue;
      const ts = (c.marks ??= []).find((m: any) => m.type === 'textStyle')
        ?? (c.marks.push({ type: 'textStyle', attrs: {} }), c.marks[c.marks.length - 1]);
      ts.attrs = { ...(fontSize ? { fontSize } : {}), ...(fontFamily ? { fontFamily } : {}), ...ts.attrs };
    }
  }
  for (const c of node.content ?? []) unhoist(c);
  return node;
}

// A .docx box is as tall as its text (a:spAutoFit) or as its extent: a least height is written
// as the one or the other, and which one is the layout's to say. DOCX legs compare a plain
// box without its height, any other without the flag.
export function stripBoxGrowth(node: any): any {
  const a = node?.type === 'textBox' ? node.attrs : null;
  if (a) {
    if (a.shownHeight) a.height = a.shownHeight;
    delete a.shownHeight;
    delete a.fixedHeight;
    if (!a.shapePath && (a.shapeKind ?? 'textbox') === 'textbox' && !a.textWarp && !a.rotation && !a.textVertical) delete a.height;
    if (!Object.keys(a).length) delete node.attrs;
  }
  for (const c of node?.content ?? []) stripBoxGrowth(c);
  return node;
}

// Word has no number format for a plain cell, only a formula field's picture: a .docx
// keeps such a cell's text alone. DOCX legs compare without it.
export function stripPlainCellFormat(node: any): any {
  if (node?.attrs?.cellFormat && !node.attrs.formula) {
    delete node.attrs.cellFormat;
    if (!Object.keys(node.attrs).length) delete node.attrs;
  }
  for (const c of node?.content ?? []) stripPlainCellFormat(c);
  return node;
}

// ODF says whether a drawn shape grows only for a plain rectangle: any other outline is
// written and read back growing (LibreOffice grows none, and writes a zero minimum on all).
export function stripShapeGrowth(node: any): any {
  const a = node?.attrs;
  if (node?.type === 'textBox' && a?.fixedHeight && (a.shapePath || a.shapePreset || (a.shapeKind && a.shapeKind !== 'textbox'))) {
    delete a.fixedHeight;
  }
  for (const c of node?.content ?? []) stripShapeGrowth(c);
  return node;
}

// Text runs of several sizes come back with their smallest as the block's size (the line
// strut both word processors use), and the runs and fields that rendered at the block's
// own size `natural` (null: leave the block) stating it as a mark.
const FONTLESS = new Set(['hardBreak', 'image', 'textBox', 'formula', 'indexEntry']);
export function smallestStrut(node: any, natural: (block: any) => string | null): any {
  const size = (n: any): string | undefined => n.marks?.find((m: any) => m.type === 'textStyle')?.attrs?.fontSize;
  const own = node.type === 'paragraph' || node.type === 'heading' ? natural(node) : null;
  const texts = own ? (node.content ?? []).filter((c: any) => c.type === 'text') : [];
  const pts = texts.map((c: any) => parseFloat(size(c) ?? own));
  if (own && pts.some((p: number) => Math.abs(p - pts[0]) > 0.05)) {
    const least = Math.min(...pts);
    if (Math.abs(least - parseFloat(own)) > 0.05) {
      node.attrs = { ...node.attrs, fontSize: `${least}pt` };
      for (const c of node.content) {
        if (FONTLESS.has(c.type) || size(c)) continue;
        const ts = (c.marks ??= []).find((m: any) => m.type === 'textStyle');
        if (ts) ts.attrs = { ...ts.attrs, fontSize: own };
        else c.marks.push({ type: 'textStyle', attrs: { fontSize: own } });
      }
    }
  }
  for (const c of node.content ?? []) smallestStrut(c, natural);
  return node;
}

// A paragraph whose runs share one font legitimately comes back with that font also
// on its attrs (the empty-line-height feature hoists it); ignore it on both sides.
export function stripFontHoist(node: any): any {
  if (node.content?.length && node.attrs) {
    const { fontSize, fontFamily, ...rest } = node.attrs;
    node.attrs = Object.keys(rest).length ? rest : undefined;
    if (!node.attrs) delete node.attrs;
    // A field keeps the style's font against a hoist as a mark of its own (applyUniformRunFont),
    // dropped here; one without a mark renders the hoisted font, spelled out as its own.
    for (const c of node.content) {
      if (c.type === 'text' || FONTLESS_INLINE.has(c.type)) continue;
      const ts = (c.marks ??= []).find((m: any) => m.type === 'textStyle')
        ?? (c.marks.push({ type: 'textStyle', attrs: {} }), c.marks[c.marks.length - 1]);
      ts.attrs = { ...ts.attrs };
      for (const [k, v] of Object.entries({ fontSize, fontFamily })) {
        if (v && ts.attrs[k] == null) ts.attrs[k] = v;
        else if (v && ts.attrs[k] !== v) delete ts.attrs[k];
      }
      if (!Object.keys(ts.attrs).length) c.marks = c.marks.filter((m: any) => m !== ts);
      if (!c.marks.length) delete c.marks;
    }
  }
  for (const c of node.content ?? []) stripFontHoist(c);
  return node;
}

// ODF has no coloured outline, shadow or glow: the export falls back to the plain shadow
// and drops the rest (textEffects.ts effectsToOdf). ODT legs compare through the fallback;
// LibreOffice writes a DOCX's w14 effects into no ODT at all (plainShadow false).
// WordArt (a warped box) is fontwork there, whose shape stroke keeps its letters' outline.
export function odtEffectFallback(node: any, plainShadow = true, fontwork = false): any {
  for (const c of node?.content ?? []) odtEffectFallback(c, plainShadow, fontwork || (node.type === 'textBox' && !!node.attrs?.textWarp));
  // Runs left alike by it read back as one.
  if (node?.content) {
    node.content = node.content.reduce((out: any[], c: any) => {
      const prev = out[out.length - 1];
      if (prev?.type === 'text' && c.type === 'text' && JSON.stringify(prev.marks ?? []) === JSON.stringify(c.marks ?? [])) prev.text += c.text;
      else out.push(c);
      return out;
    }, []);
  }
  // A paragraph mark's own run falls back as a text's does.
  if (node?.attrs?.markRun) node.attrs = { ...node.attrs, markRun: odtEffectFallback({ marks: structuredClone(node.attrs.markRun) }, plainShadow).marks ?? null };
  if (!node?.marks) return node;
  for (const m of node.marks) {
    if (m.type !== 'textStyle' || !m.attrs) continue;
    if (m.attrs.textShadow && plainShadow) m.attrs.shadow = true;
    for (const k of ['textShadow', 'textOutline', 'textGlow', 'textFxRaw']) if (!(fontwork && k === 'textOutline')) delete m.attrs[k];
  }
  // An attr left at null is a run's font its style states already: it keeps the block's out (unhoist).
  node.marks = node.marks.filter((m: any) => m.type !== 'textStyle' || Object.keys(m.attrs ?? {}).length);
  if (!node.marks.length) delete node.marks;
  return node;
}

// The text each parametrised effect covers, in document order: what a DOCX keeps of the
// effects the ODT leg compares through odtEffectFallback.
export function effectRuns(node: any): [string, string][] {
  const out: [string, string][] = [];
  const walk = (n: any) => {
    if (n?.type === 'text') {
      const a = n.marks?.find((m: any) => m.type === 'textStyle')?.attrs ?? {};
      const fx = ['textOutline', 'textShadow', 'textGlow', 'textFxRaw'].filter((k) => a[k] != null);
      const key = fx.length ? JSON.stringify(Object.fromEntries(fx.map((k) => [k, a[k]]))) : '';
      const last = out[out.length - 1];
      if (last && last[1] === key) last[0] += n.text;
      else out.push([n.text, key]);
    }
    for (const c of n?.content ?? []) walk(c);
  };
  walk(node);
  return out.filter(([, key]) => key);
}

// The export passes carry what odf-kit and the docx library cannot write through
// private-use sentinels (U+E000–U+E0FF); one left in any written part is a pass that
// missed its node's container. Symbol-font glyphs sit at U+F0xx and stay allowed.
// A DOCX drawing id (wp:docPr) given twice across the package's parts.
export function doubleDrawingIds(bytes: Uint8Array): string[] {
  const seen = new Set<string>(), out: string[] = [];
  for (const [path, data] of Object.entries(unzipSync(bytes))) {
    if (!/^word\/[^/]*\.xml$/.test(path)) continue;
    for (const m of strFromU8(data).matchAll(/<wp:docPr\b[^>]*?\sid="(\d+)"/g)) {
      if (seen.has(m[1])) out.push(`${path}: ${m[1]}`);
      seen.add(m[1]);
    }
  }
  return out;
}

export function leftoverSentinels(bytes: Uint8Array): string[] {
  const out: string[] = [];
  for (const [path, data] of Object.entries(unzipSync(bytes))) {
    if (!/\.(xml|rels)$/.test(path)) continue;
    const hit = /.{0,60}[\uE000-\uE0FF].{0,60}/.exec(strFromU8(data));
    if (hit) out.push(`${path}: ${hit[0]}`);
  }
  return out;
}

// Every XML part of a written package is well-formed, every prefix in it declared where it
// stands: an element's or attribute's, one mc:Ignorable names, one that leads a formula.
export function faultyParts(bytes: Uint8Array): string[] {
  const out: string[] = [];
  for (const [path, data] of Object.entries(unzipSync(bytes))) {
    if (!/\.(xml|rels|rdf)$/.test(path)) continue;
    const doc = new DOMParser().parseFromString(strFromU8(data), 'application/xml');
    const error = doc.getElementsByTagName('parsererror')[0];
    if (error) { out.push(`${path}: ${error.textContent?.slice(0, 160)}`); continue; }
    for (const el of doc.getElementsByTagName('*')) {
      for (const { localName, value } of el.attributes) {
        const named = localName === 'Ignorable' || localName === 'Requires' ? value.split(/\s+/)
          : /^(formula|condition)$/.test(localName) ? [/^([a-z]\w*):(?!:)/.exec(value)?.[1] ?? ''] : [];
        for (const prefix of named) if (prefix && !el.lookupNamespaceURI(prefix)) out.push(`${path}: ${localName}="${value}"`);
      }
    }
  }
  return [...new Set(out)];
}

// Word has one letter format, which repeats the letter past z (aa, bb): every plain one (aa, ab)
// comes back from DOCX and RTF as it, a list on the default cycle by name.
export function wordLetters<T>(value: T, cycle: OrderedCycle = ROOT_ORDERED_CYCLE, key = '', chain = false): T {
  if (typeof value === 'string') {
    if (/^(lower|upper)-alpha(-paren)?$/.test(value)) return value.replace('alpha', 'alpha-sync') as T;
    return (/format$/i.test(key) && /^[aA]$/.test(value) ? value + value : value) as T;
  }
  if (Array.isArray(value)) return value.map((v) => wordLetters(v, cycle, key, chain)) as T;
  if (!value || typeof value !== 'object') return value;
  const node = value as N, list = /^(ordered|bullet|task)List$/.test(node.type), ordered = node.type === 'orderedList', named = node.attrs?.listStyleType;
  // A level of a chain (1.1) or a named list style without a type of its own is not on the cycle.
  const inChain = list ? named === 'multilevel' || !!node.attrs?.listStyleName || (chain && !named) : chain && node.type !== 'tableCell';
  const own = ordered ? named ?? (chain || inChain ? 'decimal' : defaultOrderedTypeAt(cycle)) : null;
  const inner = list ? childCycle(cycle, inChain ? 'multilevel' : own, ordered) : node.type === 'tableCell' ? ROOT_ORDERED_CYCLE : cycle;
  const out = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, wordLetters(v, inner, k, inChain)])) as N;
  // A caption's format is its field's, which the import reads apart from the lists'.
  if (node.type && node.attrs?.format && !/^page(Number|Count)$/.test(node.type)) out.attrs = { ...out.attrs, format: node.attrs.format };
  if (own && !named && /alpha/.test(own)) out.attrs = { ...out.attrs, listStyleType: own.replace('alpha', 'alpha-sync') };
  return out as T;
}
